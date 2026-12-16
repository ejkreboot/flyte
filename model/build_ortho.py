"""
Bake aerial imagery for the sim.

Reads two exports from the USGS National Map "USGSImageryOnly" service (USDA NAIP and USGS orthoimagery,
public domain) kept in model/ortho/ (not shipped), and writes, re-projected onto the sim's frame:

  ../ortho_far.jpg   2048 x 2048, the whole 120 km terrain square (~59 m per pixel)
  ../ortho_near.jpg  4096 x 4096, the fine-mesh area around SFO and the approach, NEAR below (~12 x 10 m)
  ../lights.png      1024 x 1024 grey, how built-up each ~117 m cell looks (drives night lights and towns)

Image row 0 is north (z smallest), column 0 is west, as the terrain UVs expect. Blank no-data blocks in the
exports (pure white, all over open water) are filled from their surroundings; the sim draws its own water
on top using terrain.png's mask, so only the land matters.

Fetching the sources again (lon/lat boxes, WGS84, square-degree pixels):
  .../USGSImageryOnly/MapServer/export?bbox=-123.06,37.13,-121.70,38.21&bboxSR=4326&imageSR=4326&size=4096,3252&format=jpg&f=image
  .../USGSImageryOnly/MapServer/export?bbox=-122.6072,37.4676,-122.0402,37.8276&bboxSR=4326&imageSR=4326&size=4096,2600&format=jpg&f=image
  (host: https://basemap.nationalmap.gov/arcgis/rest/services). The service widens the lon range a little to
  keep pixels square; the boxes it actually returned are SRC below.

Run with Blender (numpy and the image codecs come with it):
  blender -b --factory-startup --python build_ortho.py
"""
import bpy, numpy as np, os, struct, zlib, time

HERE = os.path.dirname(os.path.abspath(__file__))
SRCDIR = os.path.join(HERE, "ortho")
UP = os.path.join(HERE, "..")

# keep in step with data.js (ORIGIN, GRID) and build_terrain.py
O_LAT, O_LON = 37.6117118, -122.3583623   # 28L threshold (OSM)
MLAT, MLON = 111132.0, 111320.0 * np.cos(np.radians(O_LAT))
SIZE, CX, CZ = 120000, -2000, -6000
X0, Z0 = CX - SIZE / 2, CZ - SIZE / 2
NEAR = (-22000, 28000, -24000, 16000)          # x0, x1, z0, z1: GRID.fx / GRID.fz in data.js

# lon0, lon1, lat0, lat1 as returned by the service
SRC = {
    "overview": (-123.06014760147602, -121.69985239852399, 37.13, 38.21),
    "detail": (-122.60726923076923, -122.04013076923077, 37.4676, 37.8276),
}

t0 = time.time()
def log(*a): print(f"[ortho {time.time() - t0:5.1f}s]", *a, flush=True)


def load(name):
    im = bpy.data.images.load(os.path.join(SRCDIR, name + ".jpg"))
    w, h = im.size
    a = np.empty(w * h * 4, np.float32); im.pixels.foreach_get(a)
    a = a.reshape(h, w, 4)[::-1, :, :3].copy()        # Blender rows run bottom-up
    bpy.data.images.remove(im)
    return a


def fill_holes(a, hole):
    """Push-pull fill: holes take the average of the valid pixels around them, at whatever scale reaches."""
    levels = [(a * ~hole[..., None], (~hole).astype(np.float32))]
    while min(levels[-1][1].shape) > 2:
        c, w = levels[-1]
        h2, w2 = c.shape[0] // 2 * 2, c.shape[1] // 2 * 2
        c = c[:h2, :w2]; w = w[:h2, :w2]
        c = c.reshape(h2 // 2, 2, w2 // 2, 2, 3).sum((1, 3)); w = w.reshape(h2 // 2, 2, w2 // 2, 2).sum((1, 3))
        levels.append((c, w))
    col = levels[-1][0] / np.maximum(levels[-1][1], 1e-6)[..., None]
    for c, w in reversed(levels[:-1]):
        up = np.repeat(np.repeat(col, 2, 0), 2, 1)
        full = np.empty(c.shape, np.float32); full[:] = up[:1, :1].mean((0, 1))
        full[:up.shape[0], :up.shape[1]] = up[:c.shape[0], :c.shape[1]]
        if up.shape[0] < c.shape[0]: full[up.shape[0]:, :up.shape[1]] = up[-1:, :c.shape[1]]
        if up.shape[1] < c.shape[1]: full[:, up.shape[1]:] = full[:, up.shape[1] - 1:up.shape[1]]
        col = np.where((w > 0)[..., None], c / np.maximum(w, 1e-6)[..., None], full)
    return np.where(hole[..., None], col, a)


def clean(a):
    hole = a.min(2) > 0.965                           # no-data blocks are pure white (JPEG takes them to ~250)
    for _ in range(2):                                # and a couple of pixels of ringing round them
        hole = hole | np.roll(hole, 1, 0) | np.roll(hole, -1, 0) | np.roll(hole, 1, 1) | np.roll(hole, -1, 1)
    log("  no-data", f"{hole.mean() * 100:.1f}%")
    return fill_holes(a, hole)


def box2(a):
    h, w = a.shape[0] // 2 * 2, a.shape[1] // 2 * 2
    return a[:h, :w].reshape(h // 2, 2, w // 2, 2, -1).mean((1, 3))


def resample(a, box, x0, x1, z0, z1, W, H):
    """Bilinear sample of a lon/lat image at the pixel centres of a W x H sim-frame raster."""
    lon0, lon1, lat0, lat1 = box
    hh, ww = a.shape[:2]
    x = x0 + (np.arange(W) + 0.5) * (x1 - x0) / W
    z = z0 + (np.arange(H) + 0.5) * (z1 - z0) / H
    sx = ((O_LON + x / MLON) - lon0) / (lon1 - lon0) * ww - 0.5
    sy = (lat1 - (O_LAT - z / MLAT)) / (lat1 - lat0) * hh - 0.5
    sx = np.clip(sx, 0, ww - 1.001); sy = np.clip(sy, 0, hh - 1.001)
    i = sx.astype(int); u = (sx - i)[None, :, None]
    j = sy.astype(int); v = (sy - j)[:, None, None]
    r0 = a[j][:, i] * (1 - u) + a[j][:, i + 1] * u
    r1 = a[j + 1][:, i] * (1 - u) + a[j + 1][:, i + 1] * u
    return r0 * (1 - v) + r1 * v


def save_jpg(path, a, q):
    h, w = a.shape[:2]
    im = bpy.data.images.new("out", w, h, alpha=False)
    px = np.ones((h, w, 4), np.float32); px[..., :3] = np.clip(a, 0, 1)
    im.pixels.foreach_set(px[::-1].ravel())
    im.filepath_raw = path; im.file_format = "JPEG"
    sc = bpy.context.scene; sc.render.image_settings.file_format = "JPEG"; sc.render.image_settings.quality = q
    im.save(filepath=path, quality=q)
    bpy.data.images.remove(im)
    log("wrote", os.path.relpath(path, HERE), w, "x", h, os.path.getsize(path) // 1024, "KB")


def png_grey(path, a):
    hgt, wid = a.shape
    raw = b"".join(b"\x00" + row.tobytes() for row in a)
    def chunk(t, d): return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xffffffff)
    with open(path, "wb") as f:
        f.write(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", wid, hgt, 8, 0, 0, 0, 0))
                + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b""))
    log("wrote", os.path.relpath(path, HERE), wid, "x", hgt, os.path.getsize(path) // 1024, "KB")


def built_up(a):
    """0..1: neutral grey, mid-bright and busy (streets, roofs) rather than tan grass, green or dark forest.
    Measured at ~30 m: towns s 0.07-0.14, b/r 0.84-0.92; dry grass and farms s 0.20-0.22, b/r 0.76-0.80;
    forest g/r 1.11-1.13 and dark."""
    r, g, b = a[..., 0] + 0.01, a[..., 1], a[..., 2]
    mx, mn = a.max(2), a.min(2)
    s = (mx - mn) / (mx + 0.02)
    lum = a.mean(2)
    grey = np.clip((0.175 - s) / 0.05, 0, 1)
    cool = np.clip((b / r - 0.80) / 0.05, 0, 1)
    notgreen = np.clip((1.09 - g / r) / 0.04, 0, 1)
    mid = np.clip((lum - 0.36) / 0.08, 0, 1) * np.clip((0.9 - lum) / 0.1, 0, 1)
    m = sum(np.roll(np.roll(lum, dj, 0), di, 1) for dj in (-1, 0, 1) for di in (-1, 0, 1)) / 9
    busy = np.clip((np.abs(lum - m) - 0.006) / 0.02, 0, 1)
    return grey * cool * notgreen * mid * (0.5 + 0.5 * busy)


log("overview")
ov = clean(load("overview"))
log("detail")
de = clean(load("detail"))

# far: whole square from the overview, pre-shrunk 2x so the 2048 raster isn't aliased
far = resample(box2(ov), SRC["overview"], X0, X0 + SIZE, Z0, Z0 + SIZE, 2048, 2048)
save_jpg(os.path.join(UP, "ortho_far.jpg"), far, 86)

nx0, nx1, nz0, nz1 = NEAR
near = resample(de, SRC["detail"], nx0, nx1, nz0, nz1, 4096, 4096)
save_jpg(os.path.join(UP, "ortho_near.jpg"), near, 84)

# built-up density: classify at the overview's own ~30 m, then average into ~117 m cells
bu = built_up(ov)[..., None]
L = resample(bu, SRC["overview"], X0, X0 + SIZE, Z0, Z0 + SIZE, 4096, 4096)[..., 0]
L = L.reshape(1024, 4, 1024, 4).mean((1, 3))
# no lights on water (terrain.png's mask, 1201 x 1201 at 100 m over the same square)
ter = bpy.data.images.load(os.path.join(UP, "terrain.png")); ter.colorspace_settings.name = "Non-Color"
tw = ter.size[0]; tp = np.empty(tw * tw * 4, np.float32); ter.pixels.foreach_get(tp)
wat = tp.reshape(tw, tw, 4)[::-1, :, 2]
gi = np.clip(((np.arange(1024) + 0.5) / 1024 * (tw - 1)).round().astype(int), 0, tw - 1)
L *= 1 - wat[gi][:, gi]
L = np.clip((L - 0.04) / 0.4, 0, 1) ** 0.8
log("built-up mean", f"{L.mean():.3f}", "cells > 0.5:", f"{(L > 0.5).mean() * 100:.1f}%")
png_grey(os.path.join(UP, "lights.png"), (L * 255).round().astype(np.uint8))
log("done")
