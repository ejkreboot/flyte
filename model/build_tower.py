"""
Bake the SFO surface-movement graph for the tower simulator (../tower/field.json).

Input (not shipped, git-ignored): osm/sfo_osm.json, the same Overpass extract build_airport.py reads.
Data (c) OpenStreetMap contributors, ODbL 1.0.

Output frame: metres east (x) and north (y) of runway 28L's threshold, the same origin as data.js.

  nodes    [[x, y], ...]                      graph vertices (index = node id)
  edges    [[u, v, kind, name], ...]          kind: t = taxiway, l = taxilane/unnamed, r = runway, s = stand lead-in
  runways  {"28L": {...}, ...}                one record per landing/take-off direction
  stands   [{name, nodes, area}, ...]          nodes run from the parking spot (nose) out to the taxilane
  holdDist metres from a runway centreline at which aircraft hold short (from OSM holding positions)

Run with plain Python 3:  python3 build_tower.py
"""
import json, math, os, re
from collections import defaultdict

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "..", "tower", "field.json")

O_LAT, O_LON = 37.6117118, -122.3583623          # keep in step with data.js
MLAT, MLON = 111132.0, 111320.0 * math.cos(math.radians(O_LAT))


def en(lat, lon): return ((lon - O_LON) * MLON, (lat - O_LAT) * MLAT)


osm = json.load(open(os.path.join(HERE, "osm", "sfo_osm.json")))["elements"]
coord = {}
ways = []
for e in osm:
    if e["type"] == "node":
        coord[e["id"]] = en(e["lat"], e["lon"])
for e in osm:
    if e["type"] != "way": continue
    t = e.get("tags", {}); k = t.get("aeroway")
    if k not in ("taxiway", "taxilane", "runway", "parking_position"): continue
    for nid, g in zip(e["nodes"], e["geometry"]):
        coord[nid] = en(g["lat"], g["lon"])
    ways.append((k, t.get("ref"), e["nodes"]))

# ---------- graph ----------
adj = defaultdict(dict)            # osm id -> {osm id: (kind, name)}
KIND = {"taxiway": "t", "taxilane": "l", "runway": "r", "parking_position": "s"}
for k, ref, ns in ways:
    kind = KIND[k]
    if kind == "t" and not ref: kind = "l"
    name = ref or ""
    if kind == "r": name = ref.replace(" ", "")
    for a, b in zip(ns, ns[1:]):
        if a == b: continue
        adj[a][b] = (kind, name); adj[b][a] = (kind, name)


def d2(a, b): return math.hypot(a[0] - b[0], a[1] - b[1])


def proj(p, a, b):
    ax, ay = a; bx, by = b; dx, dy = bx - ax, by - ay; L2 = dx * dx + dy * dy or 1e-9
    t = max(0.0, min(1.0, ((p[0] - ax) * dx + (p[1] - ay) * dy) / L2))
    return t, (ax + dx * t, ay + dy * t)


new_id = [-1]


def split_edge(a, b, t):
    kind, name = adj[a][b]
    pa, pb = coord[a], coord[b]
    nid = new_id[0]; new_id[0] -= 1
    coord[nid] = (pa[0] + (pb[0] - pa[0]) * t, pa[1] + (pb[1] - pa[1]) * t)
    del adj[a][b]; del adj[b][a]
    for x in (a, b):
        adj[x][nid] = (kind, name); adj[nid][x] = (kind, name)
    return nid


# Stand lead-in lines that do not touch the taxilane network: join their outer end to the nearest taxi edge.
stand_ways = [(ref, ns) for k, ref, ns in ways if k == "parking_position" and ref]
for ref, ns in stand_ways:
    ends = [ns[0], ns[-1]]
    if any(len(adj[n]) > 1 for n in ends): continue
    best = None
    for end in ends:
        p = coord[end]
        for a in list(adj):
            for b, (kind, _) in adj[a].items():
                if kind not in "tl" or a > b: continue
                t, q = proj(p, coord[a], coord[b])
                dd = d2(p, q)
                if dd < 45 and (best is None or dd < best[0]): best = (dd, end, a, b, t)
    if best:
        dd, end, a, b, t = best
        m = a if t < 0.02 else b if t > 0.98 else split_edge(a, b, t)
        adj[end][m] = ("s", ref); adj[m][end] = ("s", ref)

# keep the largest connected component
seen, comps = set(), []
for s in adj:
    if s in seen: continue
    st, comp = [s], []
    seen.add(s)
    while st:
        x = st.pop(); comp.append(x)
        for y in adj[x]:
            if y not in seen: seen.add(y); st.append(y)
    comps.append(comp)
main = set(max(comps, key=len))

# contract degree-2 nodes along taxiways only where the two edges share kind and name and the bend is small,
# so curves keep their shape but long straight runs become single edges
def bend(a, m, b):
    pa, pm, pb = coord[a], coord[m], coord[b]
    h1 = math.atan2(pm[1] - pa[1], pm[0] - pa[0]); h2 = math.atan2(pb[1] - pm[1], pb[0] - pm[0])
    return abs((h2 - h1 + math.pi) % (2 * math.pi) - math.pi)


changed = True
while changed:
    changed = False
    for m in list(main):
        nb = list(adj[m])
        if len(nb) != 2: continue
        a, b = nb
        if adj[m][a] != adj[m][b] or adj[m][a][0] == "r": continue
        if b in adj[a]: continue
        if bend(a, m, b) > math.radians(4): continue
        kn = adj[m][a]
        del adj[a][m]; del adj[b][m]; del adj[m]; main.discard(m)
        adj[a][b] = kn; adj[b][a] = kn
        changed = True

ids = sorted(main, key=lambda n: (coord[n][0], coord[n][1]))
index = {n: i for i, n in enumerate(ids)}
nodes = [[round(coord[n][0], 1), round(coord[n][1], 1)] for n in ids]
edges = []
for a in ids:
    for b, (kind, name) in adj[a].items():
        if b in index and index[a] < index[b]:
            edges.append([index[a], index[b], kind, name])

# ---------- runways ----------
rw_nodes = defaultdict(set)
for k, ref, ns in ways:
    if k == "runway":
        for n in ns:
            if n in index: rw_nodes[ref.replace(" ", "")].add(n)

runways = {}
for pair, ns in rw_nodes.items():
    lo, hi = pair.split("/")                       # e.g. 10L / 28R
    pts = [coord[n] for n in ns]
    # axis from the two farthest-apart nodes
    best = max(((p, q) for p in pts for q in pts), key=lambda pq: d2(*pq))
    p, q = best
    ux, uy = (q[0] - p[0]) / d2(p, q), (q[1] - p[1]) / d2(p, q)
    order = sorted(ns, key=lambda n: (coord[n][0] - p[0]) * ux + (coord[n][1] - p[1]) * uy)
    a, b = coord[order[0]], coord[order[-1]]
    hdg = (math.degrees(math.atan2(b[0] - a[0], b[1] - a[1])) + 360) % 360     # true heading a -> b
    num = int(re.match(r"\d+", lo).group())
    # the designator whose magnetic heading (true - 13.8) matches a -> b
    mag = (hdg - 13.8 + 360) % 360
    if abs(((mag - num * 10) + 180) % 360 - 180) < 30: d_ab, d_ba = lo, hi
    else: d_ab, d_ba = hi, lo
    chain = [index[n] for n in order]
    for des, ch, start, end in ((d_ab, chain, a, b), (d_ba, chain[::-1], b, a)):
        h = (math.degrees(math.atan2(end[0] - start[0], end[1] - start[1])) + 360) % 360
        runways[des] = {"pair": pair, "chain": ch, "thr": [round(start[0], 1), round(start[1], 1)],
                        "end": [round(end[0], 1), round(end[1], 1)], "hdg": round(h, 2), "len": round(d2(start, end))}

# ---------- holding distance ----------
holds = []
for e in osm:
    if e["type"] == "way" and e.get("tags", {}).get("aeroway") == "holding_position" and \
            e["tags"].get("holding_position:type") == "runway":
        g = e["geometry"]; mid = en(g[len(g) // 2]["lat"], g[len(g) // 2]["lon"])
        dist = min(d2(mid, proj(mid, r["thr"], r["end"])[1]) for r in runways.values())
        holds.append(dist)
holds.sort()
hold_dist = holds[len(holds) // 2] if holds else 80

# ---------- stands ----------
stands = {}
for ref, ns in stand_ways:
    ns = [n for n in ns if n in index]
    if len(ns) < 2: continue
    # outer end = the one joined to the wider network
    if len(adj[ns[0]]) > 1 and len(adj[ns[-1]]) <= 1: ns = ns[::-1]
    elif not (len(adj[ns[-1]]) > 1): continue
    path = [index[n] for n in ns]
    L = sum(d2(coord[a], coord[b]) for a, b in zip(ns, ns[1:]))
    if L < 25: continue
    name = ref.strip().upper()
    if not re.match(r"^[A-G]\d+$", name): continue
    if name in stands and stands[name]["len"] >= L: continue
    stands[name] = {"name": name, "nodes": path, "len": round(L)}

out = {
    "source": "OpenStreetMap contributors, ODbL 1.0 (openstreetmap.org/copyright); baked by model/build_tower.py",
    "frame": "x = metres east, y = metres north of runway 28L threshold",
    "nodes": nodes, "edges": edges, "runways": runways, "holdDist": round(hold_dist, 1),
    "stands": sorted(stands.values(), key=lambda s: (s["name"][0], int(s["name"][1:]))),
}
json.dump(out, open(OUT, "w"), separators=(",", ":"))
print(f"nodes {len(nodes)}  edges {len(edges)}  stands {len(stands)}  hold {hold_dist:.1f} m  "
      f"runways {sorted(runways)}  -> {os.path.relpath(OUT)}")
for d, r in sorted(runways.items()): print(" ", d, r["hdg"], r["len"], r["thr"])
names = sorted({e[3] for e in edges if e[2] == "t"}, key=lambda s: (len(s), s))
print("taxiways:", " ".join(names))
