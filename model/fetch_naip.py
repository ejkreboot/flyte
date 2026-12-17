"""
Fetch USGS NAIP Plus (USDA NAIP, public domain, 0.6 m, red/green/blue/near-infrared) for build_ground.py into
ortho/naip/ (git-ignored). Every tile is an exact lon/lat box, which is an axis-aligned box in the sim frame.
  python3 fetch_naip.py
"""
import math, os, sys, time, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor
HERE = os.path.dirname(os.path.abspath(__file__)); OUT = os.path.join(HERE, "ortho", "naip")
URL = "https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPPlus/ImageServer/exportImage?"
O_LAT, O_LON = 37.6117118, -122.3583623           # keep in step with data.js
MLAT, MLON = 111132.0, 111320.0 * math.cos(math.radians(O_LAT))
# name: x0, z0 (north-west corner, metres), tile size m, tiles across, tiles down, pixels per tile
SETS = {"apt": (-5400, -4500, 1200, 5, 5, 2000), "mid": (-9500, -8500, 3250, 4, 4, 2000)}

def get(job):
    name, x, z, s, px, i, j = job
    for bands, tag in (("0,1,2", "rgb"), ("3", "nir")):
        fn = os.path.join(OUT, f"{name}_{j}_{i}_{tag}.png")
        if os.path.exists(fn): continue
        lon0, lon1 = O_LON + x / MLON, O_LON + (x + s) / MLON
        lat1, lat0 = O_LAT - z / MLAT, O_LAT - (z + s) / MLAT
        q = dict(bbox=f"{lon0},{lat0},{lon1},{lat1}", bboxSR=4326, imageSR=4326, size=f"{px},{px}", format="png",
                 bandIds=bands, interpolation="RSP_BilinearInterpolation", adjustAspectRatio="false", f="image")
        for t in range(5):
            try:
                d = urllib.request.urlopen(URL + urllib.parse.urlencode(q), timeout=180).read()
                assert d[:4] == b"\x89PNG", d[:200]
                open(fn + ".part", "wb").write(d); os.replace(fn + ".part", fn); print(os.path.basename(fn), len(d) >> 10, "KB", flush=True); break
            except Exception as e: print("retry", os.path.basename(fn), e, flush=True); time.sleep(3 * (t + 1))
        else: sys.exit("failed " + fn)

if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    jobs = [(n, x0 + i * s, z0 + j * s, s, px, i, j) for n, (x0, z0, s, nx, nz, px) in SETS.items() for j in range(nz) for i in range(nx)]
    with ThreadPoolExecutor(4) as ex: list(ex.map(get, jobs))
    print("done")
