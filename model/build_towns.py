"""
Bake the towns and trees round SFO for ground.js, into ../tex/. Needs numpy and Pillow; run after build_ground.py mid.
  towns.bin   small houses, 16 bytes each, little endian: u16 x, z (of 65535 across the mid square), u16 w, d (cm),
              u16 heading of the front (of 65536), u8 wall column 0-3 + 4 * row + 16 * roof (0 flat, 1 hip), u8 wall height (dm), u8 roof r, g, b, u8 0
  towns.json  larger buildings: [kind, height m, x0, z0, dx, dz, ... (dm, relative)]; OpenStreetMap contributors, ODbL
  trees.bin   6 bytes each: u16 x, z, u8 height (dm / 1.5), u8 sprite 0-5; from NAIP's infrared band
"""
import json, math, os, struct
import numpy as np
from PIL import Image, ImageDraw
from naip import *
from fetch_naip import O_LAT, O_LON, MLAT, MLON
HERE = os.path.dirname(os.path.abspath(__file__)); UP = os.path.join(HERE, ".."); TEX = os.path.join(UP, "tex")
x0, z0, size = json.load(open(os.path.join(TEX, "ground.json")))["mid"]
photo = np.asarray(Image.open(os.path.join(TEX, "mid.webp")).convert("RGB")); water = np.asarray(Image.open(os.path.join(TEX, "mid_mask.png"))) > 127
B = [(a * HS + l * HC, -a * HC + l * HS) for a, l in json.load(open(os.path.join(UP, "airport.json")))["boundary"]]
im = Image.new("L", (2048, 2048)); ImageDraw.Draw(im).polygon([((x - x0) / size * 2048, (z - z0) / size * 2048) for x, z in B], fill=1); apt = np.asarray(im) > 0
at = lambda m, x, z: m[min(max(int((z - z0) / size * m.shape[0]), 0), m.shape[0] - 1), min(max(int((x - x0) / size * m.shape[1]), 0), m.shape[1] - 1)]
rng = np.random.default_rng(11)
def num(v):
    try: return float(str(v).split(";")[0].replace("m", "").strip())
    except Exception: return None
def rect(p):
    """smallest rectangle along one of the outline's edges: centre, unit axis, size along it, size across it"""
    best = None
    for k in range(len(p)):
        e = p[(k + 1) % len(p)] - p[k]; L = np.hypot(*e)
        if L < .5: continue
        u = e / L; v = np.array([-u[1], u[0]]); a, b = p @ u, p @ v; s = (np.ptp(a), np.ptp(b))
        if best is None or s[0] * s[1] < best[0]: best = (s[0] * s[1], u * (a.min() + a.max()) / 2 + v * (b.min() + b.max()) / 2, u, s)
    return best
houses, big, used = [], [], Image.new("L", (4096, 4096)); ud = ImageDraw.Draw(used)
fn = os.path.join(HERE, "osm", "towns.json")
for e in json.load(open(fn))["elements"] if os.path.exists(fn) else []:
    g = e.get("geometry"); t = e.get("tags", {})
    if not g or len(g) < 4: continue
    p = np.array([((q["lon"] - O_LON) * MLON, -(q["lat"] - O_LAT) * MLAT) for q in g[:-1]]); c = p.mean(0)
    if not (x0 < c[0] < x0 + size and z0 < c[1] < z0 + size) or at(apt, *c) or at(water, *c): continue
    lv, h = num(t.get("building:levels")), num(t.get("height"))
    if (h or 0) >= 30 or (lv or 0) >= 10: continue                                  # in skyline.json
    xs, ys = p[:, 0], p[:, 1]; area = abs(np.dot(xs, np.roll(ys, 1)) - np.dot(ys, np.roll(xs, 1))) / 2
    if area < 25: continue
    ud.polygon([((x - x0) / size * 4096, (z - z0) / size * 4096) for x, z in p], fill=1)
    k = t.get("building", "yes"); R = rect(p)
    if area < 420 and k not in ("industrial", "warehouse", "commercial", "retail", "school", "apartments") and R:
        _, c, u, (la, lb) = R
        if not (x0 < c[0] < x0 + size and z0 < c[1] < z0 + size): continue
        if la < lb: u, la, lb = np.array([-u[1], u[0]]), lb, la                     # la long, along u
        two = lb < 10.5 and la / lb > 1.3 or (lv or 0) >= 2; v = np.array([-u[1], u[0]]) * (1 if rng.random() < .5 else -1)
        n, w, d = (u * (1 if rng.random() < .5 else -1), lb, la) if two and lb < 10.5 else (v, la, lb)   # facing, width of the front, depth
        ph = photo[min(int((c[1] - z0) / size * 4096), 4095), min(int((c[0] - x0) / size * 4096), 4095)]
        wall = h * .8 if h else (lv * 2.9 if lv else (6.0 if two else 3.1)) ; wall = min(max(wall + rng.uniform(-.3, .3), 2.7), 12)
        houses.append(struct.pack("<HHHHHBBBBBB", int((c[0] - x0) / size * 65535), int((c[1] - z0) / size * 65535), int(min(w, 600) * 100), int(min(d, 600) * 100),
            int(math.atan2(n[0], n[1]) / (2 * math.pi) * 65536) % 65536, int(rng.integers(4)) + 4 * (0 if two else 1) + 16 * (0 if two and rng.random() < .6 else 1), int(wall * 10), *[int(v) for v in ph], 0))
    else:
        kind = "apartment" if k in ("apartments", "residential", "dormitory", "house", "hotel") else "office" if k in ("office", "commercial", "hospital", "civic", "public") else ("industrial", "industrial2")[int(rng.random() < .3)]
        if kind.startswith("ind") and (lv or 0) >= 3: kind = "office"
        h = h or (lv * 3.4 if lv else {"apartment": 9.6, "office": 11}.get(kind, 6 + min(area / 1500, 4)))
        q = np.round(p * 10).astype(int)
        if len(q) > 60: q = q[::2]
        big.append([kind, round(h, 1), *q[0].tolist(), *(q[1:] - q[:-1]).ravel().tolist()])
open(os.path.join(TEX, "towns.bin"), "wb").write(b"".join(houses)); json.dump({"source": "OpenStreetMap contributors, ODbL 1.0", "b": big}, open(os.path.join(TEX, "towns.json"), "w"), separators=(",", ":"))
print("houses", len(houses), "larger", len(big))

# trees: infrared-bright, dark, textured canopy; one tree per local peak, spaced by its crown
a, _, _, m = mosaic("mid"); f = a.astype(np.float32); N = a.shape[0]
nd = (f[..., 3] - f[..., 0]) / (f[..., 3] + f[..., 0] + 1); L = f[..., :3].mean(2)
score = box(nd, 2); dark = box(L, 2) < 118; print("ndvi pct", np.percentile(nd, [50, 80, 90, 97]))
ok = (score > .02) & dark; busy = np.asarray(used.resize((N, N))) > 0; ok &= ~busy & ~np.asarray(Image.fromarray(water).resize((N, N))); dens = box(ok, 8)
peak = score + rng.random((N, N)).astype(np.float32) * .04; trees = []; step = 6
for j in range(0, N - step, step):
    blk_ok, blk = ok[j:j + step], np.where(ok[j:j + step], peak[j:j + step], -9)
    for i in range(0, N - step, step):
        b = blk[:, i:i + step]; k = int(b.argmax())
        if b.flat[k] < -1 or blk_ok[:, i:i + step].mean() < .35: continue
        y, x = j + k // step, i + k % step; d = dens[y, x]
        if rng.random() > (.3 if d > .55 else .7): continue
        X, Z = x0 + (x + .5) * m, z0 + (y + .5) * m
        if at(apt, X, Z): continue
        wood = d > .55; s = int(rng.choice([0, 0, 0, 2, 3, 1])) if wood else int(rng.choice([4, 4, 1, 3, 2, 5]))
        h = rng.uniform(12, 22) if wood else (rng.uniform(1.8, 3.5) if s == 5 else rng.uniform(5, 10))
        trees.append(struct.pack("<HHBB", int((X - x0) / size * 65535), int((Z - z0) / size * 65535), min(255, int(h * 10 / 1.5)), s))
open(os.path.join(TEX, "trees.bin"), "wb").write(b"".join(trees)); print("trees", len(trees))
