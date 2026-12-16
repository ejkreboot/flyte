"""
Bake the Bay Area skyline for the sim from OpenStreetMap.

Input (not shipped, git-ignored): osm/skyline_osm.json, an Overpass API extract over the sim's terrain square
(data (c) OpenStreetMap contributors, ODbL):
  [out:json][bbox:37.13,-123.06,38.21,-121.70];(
    way["building"](if: number(t["height"]) >= 30 || number(t["building:levels"]) >= 10);
    relation["building"](if: number(t["height"]) >= 30 || number(t["building:levels"]) >= 10);
    way["building:part"]["height"]; relation["building:part"]["height"];
    nwr["man_made"~"^(mast|tower|communications_tower|chimney)$"](if: number(t["height"]) >= 50););out geom;

Output: ../skyline.json (ODbL extract), in the sim's world frame (x east, z south, metres from the origin in
data.js): buildings as outline + holes, base and top height, roof shape and height, a facade style, and a
landmark key for the few shapes the sim builds specially; masts as points with heights. Names are dropped.

Where a tall building is mapped as building:parts (towers on podiums, setbacks), the parts are used and the
outline is dropped. Parts shorter than 12 m are kept only inside a kept outline.

Run with any Python 3:  python3 build_skyline.py
"""
import json, math, os

HERE = os.path.dirname(os.path.abspath(__file__))
O_LAT, O_LON = 37.6117118, -122.3583623          # keep in step with data.js
MLAT, MLON = 111132.0, 111320.0 * math.cos(math.radians(O_LAT))
SIZE, CX, CZ = 120000, -2000, -6000
X0, Z0, X1, Z1 = CX - SIZE / 2, CZ - SIZE / 2, CX + SIZE / 2, CZ + SIZE / 2
LEVEL = 3.8
LANDMARK = {431972186: "crown", 24222973: "pyramid", 3829019: "sutro"}   # OSM ids: tapered tower, pyramid, three-legged mast


def xz(lat, lon): return [round((lon - O_LON) * MLON, 1), round(-(lat - O_LAT) * MLAT, 1)]
def pts(geom): return [xz(g["lat"], g["lon"]) for g in geom]
def area(p): return sum(p[i][0] * p[(i + 1) % len(p)][1] - p[(i + 1) % len(p)][0] * p[i][1] for i in range(len(p))) / 2


def simplify(p, tol):
    if len(p) < 3: return p
    (ax, az), (bx, bz) = p[0], p[-1]; dx, dz = bx - ax, bz - az; L = math.hypot(dx, dz) or 1e-9
    d = [abs(dx * (q[1] - az) - dz * (q[0] - ax)) / L for q in p[1:-1]]
    i = max(range(len(d)), key=d.__getitem__)
    if d[i] <= tol: return [p[0], p[-1]]
    return simplify(p[:i + 2], tol)[:-1] + simplify(p[i + 1:], tol)


def ring(p, ccw=True, tol=0.5):
    if len(p) > 1 and p[0] == p[-1]: p = p[:-1]
    if len(p) > 8:
        k = max(range(len(p)), key=lambda i: (p[i][0] - p[0][0]) ** 2 + (p[i][1] - p[0][1]) ** 2)
        p = simplify(p[:k + 1], tol)[:-1] + simplify(p[k:] + [p[0]], tol)[:-1]
    return p if (area(p) > 0) == ccw else p[::-1]


def join(ways):
    ways = [w[:] for w in ways if len(w) > 1]; rings = []
    while ways:
        cur = ways.pop(0); changed = True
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
    if e["type"] == "way":
        g = e.get("geometry") or []
        return [(ring(pts(g)), [])] if len(g) > 3 and g[0] == g[-1] else []
    mem = e.get("members", [])
    outer = join([pts(m["geometry"]) for m in mem if m.get("role") == "outer" and m.get("geometry")])
    inner = join([pts(m["geometry"]) for m in mem if m.get("role") == "inner" and m.get("geometry")])
    res = [(ring(o), []) for o in outer if len(o) > 3]
    for h in inner:
        if res: res[0][1].append(ring(h, ccw=False))
    return res


def num(v):
    if v is None: return None
    try: return float(str(v).split(";")[0].replace("m", "").replace("'", "").strip())
    except ValueError: return None


def inside(x, z, p):
    ins = False; j = len(p) - 1
    for i in range(len(p)):
        if (p[i][1] > z) != (p[j][1] > z) and x < (p[j][0] - p[i][0]) * (z - p[i][1]) / (p[j][1] - p[i][1]) + p[i][0]: ins = not ins
        j = i
    return ins


def centroid(p): return [sum(q[0] for q in p) / len(p), sum(q[1] for q in p) / len(p)]
def hsh(n): return (n * 2654435761) % 4294967296 / 4294967296


E = json.load(open(os.path.join(HERE, "osm", "skyline_osm.json")))["elements"]
outl, parts, masts = [], [], []
for e in E:
    t = e.get("tags", {})
    mm = t.get("man_made") in ("mast", "tower", "communications_tower", "chimney")
    if e["type"] == "node":
        if mm: masts.append(xz(e["lat"], e["lon"]) + [num(t.get("height")) or 50]); continue
    h = num(t.get("height"))
    lv = num(t.get("building:levels"))
    if h is None and lv: h = lv * LEVEL + 2
    if h is None: continue
    b = num(t.get("min_height"))
    if b is None and num(t.get("building:min_level")): b = num(t.get("building:min_level")) * LEVEL
    b = b or 0
    shape = t.get("roof:shape", "flat")
    rh = num(t.get("roof:height")) or 0
    lm = LANDMARK.get(e["id"])
    if mm and not lm and "building" not in t and "building:part" not in t:
        for o, _ in outlines(e): masts.append([round(c, 1) for c in centroid(o)] + [h])
        continue
    for o, holes in outlines(e):
        if len(o) < 3: continue
        c = centroid(o)
        if not (X0 < c[0] < X1 and Z0 < c[1] < Z1): continue
        rec = {"o": o, "x": holes, "h": round(h, 1), "b": round(b, 1), "id": e["id"], "c": c}
        if shape in ("pyramidal", "cone", "dome", "round", "onion"):
            size = math.sqrt(abs(area(o)))
            rec["r"] = "pyr" if shape in ("pyramidal", "cone") else "dome"
            rec["rh"] = round(min(rh or size * (0.35 if rec["r"] == "pyr" else 0.25), h - b), 1)
        if lm: rec["lm"] = lm
        (parts if "building:part" in t and t.get("building:part") != "no" else outl).append(rec)

# parts replace the outlines they sit in
kept_out, used_parts = [], set()
for o in outl:
    inner = [i for i, p in enumerate(parts) if inside(p["c"][0], p["c"][1], o["o"])]
    if inner and not o.get("lm"):
        used_parts.update(inner)
    else:
        kept_out.append(o)
# landmarks are built whole by the sim: drop any parts inside them
lmo = [o["o"] for o in kept_out if o.get("lm")]
drop = {i for i, p in enumerate(parts) if any(inside(p["c"][0], p["c"][1], q) for q in lmo)}
bld = kept_out + [p for i, p in enumerate(parts) if i not in drop and (i in used_parts or p["h"] >= 12)]

# facade style: 0-2 glass curtain walls (blue-grey, green-grey, dark), 3-5 punched windows (stone, concrete, brick)
out = []
for r in bld:
    u = hsh(r["id"])
    tall = r["h"] >= 90
    r["f"] = (int(u * 3) if u < (0.75 if tall else 0.35) else 3 + int(((u * 7) % 1) * 3))
    if r.get("lm") == "crown": r["f"] = 0
    del r["id"], r["c"]
    out.append(r)
masts = [m for m in masts if X0 < m[0] < X1 and Z0 < m[1] < Z1]

res = {"source": "OpenStreetMap contributors, ODbL 1.0 (openstreetmap.org/copyright); extracted for the SFO 28L sim",
       "frame": "x east, z south, metres from 37.6117118 N, 122.3583623 W", "buildings": out, "masts": masts}
path = os.path.join(HERE, "..", "skyline.json")
json.dump(res, open(path, "w"), separators=(",", ":"))
print("buildings", len(out), "(outlines kept", len(kept_out), ", parts", len(out) - len(kept_out), ") masts", len(masts),
      "landmarks", [r["lm"] for r in out if "lm" in r], "roofs", sum(1 for r in out if "r" in r),
      "tallest", sorted(r["h"] for r in out)[-5:], os.path.getsize(path) // 1024, "KB")
