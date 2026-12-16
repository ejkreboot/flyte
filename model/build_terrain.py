"""
Bake real elevation for the sim.

Reads the USGS 3DEP 1 arc-second GeoTIFF tiles in model/dem/ (public domain, not shipped) and writes
../terrain.png: a 1201 x 1201 raster at 100 m covering the sim's 120 km terrain square.

  R, G  height above sea level, (R*256 + G) / 4 - 20  metres   (0.25 m steps, -20 .. 16363 m)
  B     255 = water (sea, Bay, salt ponds, flats), 0 = land

Pixel (i, j) is the sample at world x = X0 + i*STEP, z = Z0 + j*STEP (sim frame: x east, z south, metres
from the origin in data.js). Water is everything at or below WATER_MAX metres that connects to the open
ocean, so lakes and reservoirs in the hills stay land-coloured and inland depressions are not flooded.

Run with Blender (its image loader decodes the LZW/float-predictor GeoTIFFs; no extra packages):
  blender -b --factory-startup --python build_terrain.py
"""
import bpy, numpy as np, os, struct, zlib, time

HERE = os.path.dirname(os.path.abspath(__file__))
DEM = os.path.join(HERE, "dem")
OUT = os.path.join(HERE, "..", "terrain.png")
TILES = ["n38w123", "n38w122", "n39w123", "n39w122"]

# keep in step with data.js (ORIGIN, GRID)
O_LAT, O_LON = 37.6117118, -122.3583623   # 28L threshold (OSM)
MLAT, MLON = 111132.0, 111320.0 * np.cos(np.radians(O_LAT))
SIZE, CX, CZ, STEP = 120000, -2000, -6000, 100
X0, Z0 = CX - SIZE // 2, CZ - SIZE // 2
N = SIZE // STEP + 1
WATER_MAX = 1.0

t0 = time.time()
def log(*a): print(f"[terrain {time.time() - t0:5.1f}s]", *a, flush=True)


# ---- GeoTIFF geo-referencing tags (the pixels come from Blender) ----
def geotags(path):
    f = open(path, "rb"); h = f.read(16); bo = "<" if h[:2] == b"II" else ">"
    big = struct.unpack(bo + "H", h[2:4])[0] == 43
    f.seek(struct.unpack(bo + "Q", h[8:16])[0] if big else struct.unpack(bo + "I", h[4:8])[0])
    n = struct.unpack(bo + ("Q" if big else "H"), f.read(8 if big else 2))[0]
    out = {}
    for _ in range(n):
        e = f.read(20 if big else 12)
        tag, typ = struct.unpack(bo + "HH", e[:4])
        cnt = struct.unpack(bo + ("Q" if big else "I"), e[4:12] if big else e[4:8])[0]
        if tag in (33550, 33922) and typ == 12:
            vb = e[12:] if big else e[8:]
            here = f.tell(); f.seek(struct.unpack(bo + ("Q" if big else "I"), vb)[0])
            out[tag] = struct.unpack(bo + "d" * cnt, f.read(8 * cnt)); f.seek(here)
    return out[33922][3], out[33922][4], out[33550][0], out[33550][1]


def load(t):
    p = os.path.join(DEM, f"USGS_1_{t}.tif")
    lon0, lat0, dx, dy = geotags(p)
    im = bpy.data.images.load(p); im.colorspace_settings.name = "Non-Color"
    w, h = im.size
    px = np.empty(w * h * 4, np.float32); im.pixels.foreach_get(px)
    a = px.reshape(h, w, 4)[::-1, :, 0].astype(np.float64)
    a[a < -1000] = np.nan
    bpy.data.images.remove(im)
    log("read", t, w, "x", h)
    return lon0, lat0, dx, dy, a


tiles = [load(t) for t in TILES]


def sample(lat, lon):
    out = np.full(lat.shape, np.nan)
    for lon0, lat0, dx, dy, a in tiles:
        fx = (lon - lon0) / dx - 0.5; fy = (lat0 - lat) / dy - 0.5
        m = (fx >= 0) & (fy >= 0) & (fx < a.shape[1] - 1) & (fy < a.shape[0] - 1) & np.isnan(out)
        if not m.any(): continue
        x, y = fx[m], fy[m]; i = np.floor(x).astype(int); j = np.floor(y).astype(int); u = x - i; v = y - j
        out[m] = a[j, i] * (1 - u) * (1 - v) + a[j, i + 1] * u * (1 - v) + a[j + 1, i] * (1 - u) * v + a[j + 1, i + 1] * u * v
    return out


# ---- heights: each 100 m cell is the mean of a 3x3 set of samples, so 30 m detail does not alias ----
xs = X0 + np.arange(N) * STEP; zs = Z0 + np.arange(N) * STEP
acc = np.zeros((N, N)); cnt = np.zeros((N, N))
for oz in (-STEP / 3, 0, STEP / 3):
    for ox in (-STEP / 3, 0, STEP / 3):
        X, Z = np.meshgrid(xs + ox, zs + oz)
        s = sample(O_LAT - Z / MLAT, O_LON + X / MLON)
        ok = ~np.isnan(s); acc[ok] += s[ok]; cnt[ok] += 1
h = np.where(cnt > 0, acc / np.maximum(cnt, 1), np.nan)
log("heights", np.nanmin(h).round(1), "..", np.nanmax(h).round(1), "m; no data", round(float(np.isnan(h).mean()) * 100, 1), "%")


# ---- water: low cells connected to the open ocean ----
def shift_or(m):
    o = m.copy()
    o[1:] |= m[:-1]; o[:-1] |= m[1:]; o[:, 1:] |= m[:, :-1]; o[:, :-1] |= m[:, 1:]
    return o


low = np.isnan(h) | (h <= WATER_MAX)
water = np.zeros_like(low); water[:, 0] = low[:, 0]          # the west edge is the Pacific
while True:
    nxt = shift_or(water) & low
    for _ in range(40): nxt = shift_or(nxt) & low
    if (nxt == water).all(): break
    water = nxt
# tidy single-cell specks so the shoreline is not ragged
def nb(m): return sum(np.roll(np.roll(m, dj, 0), di, 1).astype(int) for dj in (-1, 0, 1) for di in (-1, 0, 1)) - m
w8 = nb(water)
water = (water & (w8 >= 2)) | (~water & (w8 >= 7))
log("water", round(float(water.mean()) * 100, 1), "% of the square")

# ---- encode ----
hl = np.where(water, 0.0, np.maximum(np.nan_to_num(h, nan=0.0), 0.5))
enc = np.clip(np.round((hl + 20) * 4), 0, 65535).astype(np.uint16)
enc[water] = 0
img = np.zeros((N, N, 3), np.uint8)
img[..., 0] = enc >> 8; img[..., 1] = enc & 255; img[..., 2] = np.where(water, 255, 0)


def png(path, a):
    hgt, wid, ch = a.shape
    raw = bytearray()
    prev = np.zeros(wid * ch, np.int16)
    for row in a.reshape(hgt, wid * ch).astype(np.int16):
        sub = row.copy(); sub[ch:] = (row[ch:] - row[:-ch]) % 256      # filter 1: Sub
        up = (row - prev) % 256                                         # filter 2: Up
        if np.abs(((sub + 128) % 256) - 128).sum() <= np.abs(((up + 128) % 256) - 128).sum():
            raw += b"\x01" + sub.astype(np.uint8).tobytes()
        else:
            raw += b"\x02" + up.astype(np.uint8).tobytes()
        prev = row
    def chunk(t, d): return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xffffffff)
    with open(path, "wb") as f:
        f.write(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", wid, hgt, 8, 2 if ch == 3 else 6, 0, 0, 0))
                + chunk(b"IDAT", zlib.compress(bytes(raw), 9)) + chunk(b"IEND", b""))


png(OUT, img)
log("wrote", os.path.relpath(OUT, HERE), N, "x", N, os.path.getsize(OUT) // 1024, "KB")
