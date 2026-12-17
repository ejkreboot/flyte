"""
Bake SFO for the sim from OpenStreetMap and a 1 m aerial photo.

Inputs (not shipped, git-ignored):
  osm/sfo_osm.json      Overpass API extract of everything tagged aeroway / building / man_made / highway / railway /
                        landuse / parking inside the SFO aerodrome. Data (c) OpenStreetMap contributors, ODbL.
                        Query: area["iata"="SFO"]["aeroway"="aerodrome"]->.a;(nwr(area.a)["aeroway"];
                        nwr(area.a)["building"];nwr(area.a)["man_made"];way(area.a)["highway"];way(area.a)["railway"];
                        way(area.a)["landuse"];way(area.a)["amenity"="parking"];way["aeroway"="aerodrome"]["iata"="SFO"];);out geom;
  ortho/sfo_photo.jpg   USGS National Map USGSImageryOnly export (USDA NAIP, public domain), 4096 x 3072,
                        bbox -122.405,37.602,-122.353,37.641 (WGS84, square-degree pixels).

Outputs:
  ../airport.json       ODbL extract in the sim's runway frame (a = metres along 28L from its threshold, l = metres
                        right of its centreline): boundary, aprons, taxiways, holding positions, stand lead-in lines,
                        buildings (outline, holes, base and top height, kind), jet bridges, AirTrain guideway, tower,
                        fuel tanks, floodlight masts, and the photo's frame. Names are dropped.
  ../airport_photo.jpg  no longer used by the sim (build_ground.py makes tex/airport.webp instead): the photo resampled into the runway frame: column = a, row = l (row 0 = smallest l).

Run with Blender:  blender -b --factory-startup --python build_airport.py
"""
import bpy, numpy as np, json, math, os, time

HERE = os.path.dirname(os.path.abspath(__file__))
UP = os.path.join(HERE, "..")

# keep in step with data.js: the origin is 28L's threshold (east end of its pavement, from OSM)
O_LAT, O_LON = 37.6117118, -122.3583623
MLAT, MLON = 111132.0, 111320.0 * math.cos(math.radians(O_LAT))
HDG = 297.86
HS, HC = math.sin(math.radians(HDG)), math.cos(math.radians(HDG))
PHOTO_BOX = (-122.405, -122.353, 37.602, 37.641)     # lon0, lon1, lat0, lat1 as returned by the service

t0 = time.time()
SIGNATURE = {14273628: "hall"}   # OSM relation: International Terminal Main Hall (gull-wing roof)

def log(*a): print(f"[airport {time.time() - t0:5.1f}s]", *a, flush=True)


def to_rw(lat, lon):
    x = (lon - O_LON) * MLON; z = -(lat - O_LAT) * MLAT
    return (x * HS - z * HC, x * HC + z * HS)


def r1(v): return round(v, 1)
def pts(geom): return [[r1(c) for c in to_rw(g["lat"], g["lon"])] for g in geom]


def simplify(p, tol):
    """Douglas-Peucker on an open polyline."""
    if len(p) < 3: return p
    a, b = np.array(p[0]), np.array(p[-1]); ab = b - a; L = np.hypot(*ab) or 1e-9
    d = [abs(np.cross(ab, np.array(q) - a)) / L for q in p[1:-1]]
    i = int(np.argmax(d))
    if d[i] <= tol: return [p[0], p[-1]]
    return simplify(p[:i + 2], tol)[:-1] + simplify(p[i + 1:], tol)


def ring(p, tol=0.4):
    """Closed outline without the repeated last point, lightly simplified, counter-clockwise in (a, l)."""
    if len(p) > 1 and p[0] == p[-1]: p = p[:-1]
    if len(p) > 8:                                   # split at the point farthest from the first, simplify both halves
        k = max(range(len(p)), key=lambda i: (p[i][0] - p[0][0]) ** 2 + (p[i][1] - p[0][1]) ** 2)
        p = simplify(p[:k + 1], tol)[:-1] + simplify(p[k:] + [p[0]], tol)[:-1]
    return p if area(p) > 0 else p[::-1]


def area(p):
    return sum(p[i][0] * p[(i + 1) % len(p)][1] - p[(i + 1) % len(p)][0] * p[i][1] for i in range(len(p))) / 2


def join(ways):
    """Join member ways of a multipolygon into closed rings."""
    ways = [w[:] for w in ways if len(w) > 1]; rings = []
    while ways:
        cur = ways.pop(0)
        changed = True
        while cur[0] != cur[-1] and changed:
            changed = False
            for i, w in enumerate(ways):
                if w[0] == cur[-1]: cur += w[1:]
                elif w[-1] == cur[-1]: cur += w[::-1][1:]
                elif w[-1] == cur[0]: cur = w[:-1] + cur
                elif w[0] == cur[0]: cur = w[::-1][:-1] + cur
                else: continue
                ways.pop(i); changed = True; break
        if len(cur) > 3: rings.append(cur)
    return rings


def outlines(e):
    """[(outer, [holes])] for a closed way or a multipolygon relation."""
    if e["type"] == "way":
        g = e.get("geometry") or []
        return [(ring(pts(g)), [])] if len(g) > 3 and g[0] == g[-1] else []
    outer = join([pts(m["geometry"]) for m in e.get("members", []) if m.get("role") == "outer" and m.get("geometry")])
    inner = join([pts(m["geometry"]) for m in e.get("members", []) if m.get("role") == "inner" and m.get("geometry")])
    res = [(ring(o), []) for o in outer]
    for h in inner:
        hr = ring(h)[::-1]                                   # holes clockwise
        if res: res[0][1].append(hr)
    return res


def num(v):
    try: return float(str(v).split(";")[0].replace("m", "").strip())
    except Exception: return None


def kind_of(t):
    b, aw = t.get("building", ""), t.get("aeroway", "")
    if b == "roof": return "roof"
    if aw == "terminal" or b in ("transportation", "train_station"): return "terminal"
    if b == "hangar" or aw == "hangar": return "hangar"
    if b == "parking" or "garage" in t.get("name", "").lower() or "parking" in t.get("name", "").lower(): return "garage"
    if b in ("office", "hotel", "commercial", "retail"): return "office"
    if b in ("industrial", "warehouse", "service", "storage_tank"): return "industrial"
    return "office" if (num(t.get("building:levels")) or 0) >= 4 else "industrial"


DEFAULT_H = {"terminal": 18, "hangar": 24, "garage": 16, "office": 12, "industrial": 9, "roof": 6}
LEVEL_H = {"garage": 3.2, "terminal": 5.0, "hangar": 6.0}

E = json.load(open(os.path.join(HERE, "osm", "sfo_osm.json")))["elements"]
out = {"source": "OpenStreetMap contributors, ODbL 1.0 (openstreetmap.org/copyright); extracted for the SFO 28L sim",
       "frame": "a = metres along runway 28L from its threshold, l = metres right of its centreline",
       "boundary": None, "aprons": [], "taxiways": [], "holds": [], "stands": [], "buildings": [], "bridges": [],
       "airtrain": [], "tower": None, "tanks": [], "masts": []}

for e in E:
    t = e.get("tags", {}); aw = t.get("aeroway"); g = e.get("geometry")
    if aw == "aerodrome" and t.get("iata") == "SFO":
        o = outlines(e)
        if o: out["boundary"] = ring(o[0][0], 3.0)
    elif aw == "apron":
        for o, _ in outlines(e): out["aprons"].append(o)
    elif aw in ("taxiway", "taxilane") and e["type"] == "way" and g:
        out["taxiways"].append({"w": num(t.get("width")) or (23 if aw == "taxiway" else 15), "lane": aw == "taxilane", "pts": simplify(pts(g), 0.3)})
    elif aw == "holding_position" and e["type"] == "way" and g:
        out["holds"].append(pts(g))
    elif aw == "parking_position" and e["type"] == "way" and g:
        out["stands"].append(simplify(pts(g), 0.3))
    elif aw == "jet_bridge" and e["type"] == "way" and g:
        out["bridges"].append(simplify(pts(g), 0.3))
    if t.get("railway") == "monorail" and t.get("bridge") == "yes" and g:
        out["airtrain"].append({"y": min(14, max(6, (num(t.get("layer")) or 3) * 2.4)), "pts": simplify(pts(g), 0.5)})
    if (aw == "tower" or t.get("man_made") == "tower" and "control" in t.get("name", "").lower()) and g:
        o = outlines(e)
        if o:
            p = np.array(o[0][0]); c = p.mean(0)
            out["tower"] = {"a": r1(float(c[0])), "l": r1(float(c[1])), "h": num(t.get("height")) or 67, "r": r1(math.sqrt(abs(area(o[0][0])) / math.pi))}
        continue
    if t.get("man_made") == "storage_tank":
        for o, _ in outlines(e):
            p = np.array(o); c = p.mean(0); r = float(np.hypot(*(p - c).T).mean())
            out["tanks"].append([r1(float(c[0])), r1(float(c[1])), r1(r), num(t.get("height")) or 12])
        continue
    if t.get("man_made") == "mast" and t.get("tower:type") == "lighting" and e["type"] == "node":
        out["masts"].append([r1(c) for c in to_rw(e["lat"], e["lon"])]); continue
    if "building" in t and t.get("building") not in ("construction", "bridge") and aw not in ("jet_bridge",):
        k = kind_of(t)
        h = num(t.get("height"))
        lv = num(t.get("building:levels"))
        if h is None: h = lv * LEVEL_H.get(k, 3.6) if lv else DEFAULT_H[k]
        if k == "garage" and lv: h = max(h, lv * 3.0)          # some garages are tagged lower than their levels
        base = num(t.get("min_height")) or 0
        for o, holes in outlines(e):
            if len(o) >= 3:
                bd = {"k": k, "h": r1(h), "b": r1(base), "o": o, "x": holes}
                if e["id"] in SIGNATURE: bd["lm"] = SIGNATURE[e["id"]]   # given its own shape in airport.js
                out["buildings"].append(bd)

# the photo frame: the boundary's extent plus a margin, ~1.15 m per pixel, at most 4096 wide
bp = np.array(out["boundary"])
a0, l0 = (bp.min(0) - 80).tolist(); a1, l1 = (bp.max(0) + 80).tolist()
mpp = max((a1 - a0), (l1 - l0)) / 4096
W, H = int(math.ceil((a1 - a0) / mpp)), int(math.ceil((l1 - l0) / mpp))
out["photo"] = {"a0": r1(a0), "l0": r1(l0), "a1": r1(a0 + W * mpp), "l1": r1(l0 + H * mpp), "w": W, "h": H}
log(f"frame a {a0:.0f}..{a1:.0f}  l {l0:.0f}..{l1:.0f}  {W} x {H} at {mpp:.2f} m/px")

im = bpy.data.images.load(os.path.join(HERE, "ortho", "sfo_photo.jpg"))
sw, sh = im.size; src = np.empty(sw * sh * 4, np.float32); im.pixels.foreach_get(src)
src = src.reshape(sh, sw, 4)[::-1, :, :3].copy()
A = a0 + (np.arange(W) + 0.5) * mpp
L = l0 + (np.arange(H) + 0.5) * mpp
AA, LL = np.meshgrid(A, L)
X = AA * HS + LL * HC; Z = -AA * HC + LL * HS                   # runway frame -> world (x east, z south)
lon = O_LON + X / MLON; lat = O_LAT - Z / MLAT
lon0, lon1, lat0, lat1 = PHOTO_BOX
fx = np.clip((lon - lon0) / (lon1 - lon0) * sw - 0.5, 0, sw - 1.001); fy = np.clip((lat1 - lat) / (lat1 - lat0) * sh - 0.5, 0, sh - 1.001)
i = fx.astype(int); j = fy.astype(int); u = (fx - i)[..., None]; v = (fy - j)[..., None]
res = (src[j, i] * (1 - u) + src[j, i + 1] * u) * (1 - v) + (src[j + 1, i] * (1 - u) + src[j + 1, i + 1] * u) * v
oim = bpy.data.images.new("ap", W, H, alpha=False)
px = np.ones((H, W, 4), np.float32); px[..., :3] = np.clip(res, 0, 1)
oim.pixels.foreach_set(px[::-1].ravel())
path = os.path.join(UP, "airport_photo.jpg")
oim.filepath_raw = path; oim.file_format = "JPEG"; oim.save(filepath=path, quality=85)
log("wrote airport_photo.jpg", os.path.getsize(path) // 1024, "KB")

# runway centrelines in this frame, for data.js
for e in E:
    t = e.get("tags", {})
    if t.get("aeroway") == "runway" and e["type"] == "way":
        p = pts(e["geometry"]); log("runway", t.get("ref"), p[0], p[-1])

path = os.path.join(UP, "airport.json")
json.dump(out, open(path, "w"), separators=(",", ":"))
log("wrote airport.json", os.path.getsize(path) // 1024, "KB:", {k: len(v) for k, v in out.items() if isinstance(v, list)},
    "tower", out["tower"])
