"""
Fetch the other sources for build_ground.py and build_towns.py (all git-ignored):
  materials/   Poly Haven scans (CC0), 2k diffuse and normal maps
  osm/towns.json  building footprints around SFO (OpenStreetMap contributors, ODbL) via the Overpass API
  python3 fetch_sources.py
"""
import json, math, os, urllib.parse, urllib.request
HERE = os.path.dirname(os.path.abspath(__file__))
MATS = ["withered_grass", "asphalt_pit_lane", "asphalt_02", "concrete_floor_worn_001", "dirty_concrete", "gray_rocks"]
UA = {"User-Agent": "flight-sim-asset-fetch/1.0"}
def get(u, data=None, t=400): return urllib.request.urlopen(urllib.request.Request(u, data=data, headers=UA), timeout=t).read()
for m in MATS:
    f = json.loads(get("https://api.polyhaven.com/files/" + m))
    for key, tag in (("Diffuse", "diff"), ("nor_gl", "nor")):
        fn = os.path.join(HERE, "materials", f"{m}_{tag}.jpg")
        if not os.path.exists(fn): open(fn, "wb").write(get(f[key]["2k"]["jpg"]["url"])); print(os.path.basename(fn), os.path.getsize(fn) >> 10, "KB", flush=True)
O_LAT, O_LON = 37.6117118, -122.3583623; MLAT, MLON = 111132.0, 111320.0 * math.cos(math.radians(O_LAT))
X0, Z0, X1, Z1 = -9500, -8500, 3500, 4500          # the "mid" square of fetch_naip.py
import time
MIRRORS = ["https://maps.mail.ru/osm/tools/overpass/api/interpreter", "https://overpass-api.de/api/interpreter", "https://overpass.private.coffee/api/interpreter", "https://overpass.kumi.systems/api/interpreter"]
fn = os.path.join(HERE, "osm", "towns.json")
if not os.path.exists(fn):
    els, N = {}, 4
    for j in range(N):
        for i in range(N):
            xa, xb = X0 + (X1 - X0) * i / N, X0 + (X1 - X0) * (i + 1) / N; za, zb = Z0 + (Z1 - Z0) * j / N, Z0 + (Z1 - Z0) * (j + 1) / N
            bb = f"{O_LAT - zb / MLAT:.5f},{O_LON + xa / MLON:.5f},{O_LAT - za / MLAT:.5f},{O_LON + xb / MLON:.5f}"
            q = f'[out:json][timeout:120];way["building"]({bb});out tags geom qt;'
            part = os.path.join(HERE, "osm", f"towns_{j}_{i}.json")
            for t in range(16):
                try:
                    if os.path.exists(part): d = json.load(open(part)); break
                    d = json.loads(get(MIRRORS[t % len(MIRRORS)], urllib.parse.urlencode({"data": q}).encode(), 180))
                    if "error" in d.get("remark", ""): raise RuntimeError(d["remark"])
                    json.dump(d, open(part, "w"))
                    break
                except Exception as e: print("retry", i, j, e, flush=True); time.sleep(5)
            else: raise SystemExit("Overpass unavailable")
            for e in d["elements"]: els[e["id"]] = e
            print("tile", i, j, len(d["elements"]), flush=True); time.sleep(2)
    json.dump({"elements": list(els.values())}, open(fn, "w")); print("towns.json", len(els), "buildings")
