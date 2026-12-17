"""
Bake the ground pictures from NAIP (fetch_naip.py; USDA, public domain) into ../tex/. Needs numpy and Pillow.
  airport.webp, airport_m.webp   SFO in the runway frame of airport.json "photo": 8192 wide (0.6 m), 4096 for phones
  mid.webp        13 km square round SFO with the hills behind it, 4096 x 4096 (3.2 m), north up
  mid_mask.png    2048 x 2048 grey: water in that square (255)
  ground.json     the mid square, and the tint that matches ortho_near / ortho_far to the new pictures
Haze is taken out of the photos, parked and landing aircraft are painted out, and so is the paint on the runways (the
sim draws its own); the rubber, patches and slabs stay.
  python3 build_ground.py [apt] [mid]
"""
import json, os, sys, time
import numpy as np
from PIL import Image
from naip import *
import clean_apron
HERE = os.path.dirname(os.path.abspath(__file__)); UP = os.path.join(HERE, ".."); TEX = os.path.join(UP, "tex")
A = json.load(open(os.path.join(UP, "airport.json"))); P = A["photo"]; t0 = time.time()
log = lambda *a: print(f"[ground {time.time() - t0:5.1f}s]", *a, flush=True)
RWY = [(0, 0, 3469, "a"), (-2.3, 229.0, 3618, "a"), (1492, -1463.2, 2635, "l"), (1721, -1397.4, 2345, "l")]; HALF = 30.5

# haze: each band's air light comes off, then one white level; a little more colour than the flat original
DARK, WHITE = np.array([.245, .305, .345], np.float32), np.array([.875, .885, .895], np.float32)
def grade(c):
    c = np.clip((c[..., :3].astype(np.float32) / 255 - DARK) / (WHITE - DARK), 0, 1) ** .86
    c[..., 1] = np.maximum(c[..., 1], np.minimum(c[..., 0], c[..., 2]) * .995)                                 # no magenta cast in roofs and shadows
    L = (c @ np.array([.3, .59, .11], np.float32))[..., None]
    c = np.clip(L + (c - L) * 1.15, 0, 1) * np.array([1.0, .985, .95], np.float32)
    dry = (np.clip((c[..., 0] - c[..., 2] - .07) / .12, 0, 1) * np.clip((.62 - L[..., 0]) / .2, 0, 1))[..., None]                                       # dry turf: rust -> straw and olive
    return c * (1 - dry * np.array([.075, .0, .03], np.float32))

def airport():
    W, H = 8192, 5486; m = mosaic("apt"); img = np.zeros((H, W, 3), np.float32)
    a = P["a0"] + (np.arange(W) + .5) * (P["a1"] - P["a0"]) / W; l = P["l0"] + (np.arange(H) + .5) * (P["l1"] - P["l0"]) / H
    for j in range(0, H, 512):
        AA, LL = np.meshgrid(a, l[j:j + 512]); img[j:j + 512] = grade(sample(m, AA * HS + LL * HC, -AA * HC + LL * HS))
    del m; log("airport sampled")
    rng = np.random.default_rng(3)
    # parked aircraft, found at half size
    half = np.asarray(Image.fromarray((img * 255).astype(np.uint8)).resize((W // 2, H // 2), Image.BOX)).astype(np.float32) / 255
    soft, fill = clean_apron.clean(half, A); soft = soft[..., 0] if soft.ndim == 3 else soft
    up = lambda x: np.asarray(Image.fromarray(x.astype(np.float32)).resize((W, H), Image.BILINEAR))
    s = up(soft)[..., None]
    for c in range(3): img[..., c] = img[..., c] * (1 - s[..., 0]) + (up(fill[..., c]) + rng.normal(0, .008, (H, W))) * s[..., 0]
    log("apron clean")
    # runways: anything much brighter than the pavement along the same line is paint or an aircraft
    mpp = (P["a1"] - P["a0"]) / W
    for ra, rl, ln, d in RWY:
        if d == "a": x0, x1, y0, y1 = ra - 2, ra + ln + 2, rl - HALF - 4, rl + HALF + 4
        else: x0, x1, y0, y1 = ra - HALF - 4, ra + HALF + 4, rl - 2, rl + ln + 2
        ix = slice(max(0, int((x0 - P["a0"]) / mpp)), int((x1 - P["a0"]) / mpp)); iy = slice(max(0, int((y0 - P["l0"]) / mpp)), int((y1 - P["l0"]) / mpp))
        S = img[iy, ix] if d == "a" else img[iy, ix].transpose(1, 0, 2); S = S.copy(); h, w = S.shape[:2]      # rows across, columns along
        L = S.mean(2); st = 16; n = w // st; win = int(75 / mpp / st)
        small = np.stack([np.percentile(L[:, k * st:(k + 1) * st], 30, axis=1) for k in range(n)], 1)
        base = np.stack([np.percentile(small[:, max(0, k - win):k + win + 1], 35, axis=1) for k in range(n)], 1)
        base = np.asarray(Image.fromarray(base.astype(np.float32)).resize((w, h), Image.BILINEAR))
        loc = np.median(np.where(np.abs(L - base) < .12, L, base)[::4], 0); loc = np.convolve(np.pad(loc, 20, mode="edge"), np.ones(41) / 41, "valid")
        sat = S.max(2) - S.min(2)
        hi = (L > base + .075) | (sat > .17)                                                                   # white, yellow
        yy = (np.arange(h) + .5) * mpp - (HALF + 4); hi |= (np.abs(np.abs(yy) - HALF + .4) < 1.8)[:, None]            # edge lines
        big = erode(hi, 3) & (np.abs(yy) < HALF - 4)[:, None]; hi = dilate(hi, 2) | dilate(dilate(big, 3), 5)
        hi &= (np.abs(yy) < HALF + 3)[:, None]
        # fill: the mean of the clean pavement on the same line within 60 m, with the fine texture of a clean spot further along
        ok = (~hi).astype(np.float32); R = int(60 / mpp)
        run = lambda q, r: (lambda cs: cs[:, 2 * r + 1:] - cs[:, :-2 * r - 1])(np.pad(q, ((0, 0), (r + 1, r))).astype(np.float64).cumsum(1))
        n0 = run(ok, R); line = np.stack([run(S[..., c] * ok, R) for c in range(3)], -1) / np.maximum(n0, 1)[..., None]
        f = pushpull(line.astype(np.float32), n0 > 12); n1 = run(ok, 4); near = np.stack([run(S[..., c] * ok, 4) for c in range(3)], -1) / np.maximum(n1, 1)[..., None]
        fine = np.where(((n1 > 5) & ~hi)[..., None], S - near, 0); todo = hi.copy()
        for sh in (90, -90, 170, -170, 260, -260, 400):
            g, gh = np.roll(fine, sh, 1), np.roll(hi, sh, 1); t = todo & ~gh; f[t] += g[t]; todo &= ~t
        k = np.clip(box(hi, 2) * 1.6, 0, 1)[..., None]
        S = S * (1 - k) + f * k; log("runway", ra, rl, f"{hi.mean():.0%} repainted")
        if d == "a": img[iy, ix] = S
        else: img[iy, ix] = S.transpose(1, 0, 2)
    # water inside the mapped edge of the field becomes the rock of the sea wall (the sim draws the Bay itself)
    from PIL import ImageDraw
    ring = Image.new("L", (W, H)); pts = [((p[0] - P["a0"]) / mpp, (p[1] - P["l0"]) / mpp) for p in A["boundary"]]
    ImageDraw.Draw(ring).line(pts + pts[:1], fill=255, width=int(90 / mpp), joint="curve")
    wet = (np.asarray(ring) > 0) & (img[..., 1] - img[..., 0] > .035) & (img[..., 2] - img[..., 0] > .015) & (img.mean(2) < .5); wet = box(wet, 3) > .5
    wet = np.clip(box(dilate(wet, 5), 2), 0, 1)[..., None]; rk = np.asarray(Image.open(os.path.join(HERE, "materials", "gray_rocks_diff.jpg")).convert("RGB").resize((48, 48), Image.BOX)).astype(np.float32) / 255
    img = img * (1 - wet) + np.tile(rk, (H // 48 + 1, W // 48 + 1, 1))[:H, :W] * .9 * wet; log("sea wall")
    im = Image.fromarray((np.clip(img, 0, 1) * 255 + .5).astype(np.uint8))
    im.save(os.path.join(TEX, "airport.webp"), quality=84, method=5); im.resize((W // 2, H // 2), Image.LANCZOS).save(os.path.join(TEX, "airport_m.webp"), quality=84, method=5)
    log("airport.webp", os.path.getsize(os.path.join(TEX, "airport.webp")) >> 10, "KB")

def mid():
    a, x0, z0, mpp = mosaic("mid"); N = a.shape[0]; size = N * mpp
    img = np.zeros((4096, 4096, 3), np.float32); g8 = np.zeros((N, N, 3), np.uint8)
    for j in range(0, N, 500): g8[j:j + 500] = grade(a[j:j + 500]) * 255 + .5
    im = Image.fromarray(g8).resize((4096, 4096), Image.LANCZOS); im.save(os.path.join(TEX, "mid.webp"), quality=84, method=5); log("mid.webp", os.path.getsize(os.path.join(TEX, "mid.webp")) >> 10, "KB")
    # water: green over infrared, near the elevation model's own water
    s = np.asarray(Image.fromarray(a).resize((2048, 2048), Image.BOX)).astype(np.float32); ndwi = (s[..., 1] - s[..., 3]) / (s[..., 1] + s[..., 3] + 1)
    D = np.asarray(Image.open(os.path.join(UP, "terrain.png")))[..., 2]; gx = x0 + (np.arange(2048) + .5) * size / 2048; gz = z0 + (np.arange(2048) + .5) * size / 2048
    ix = np.clip(np.round((gx + 62000) / 100).astype(int), 0, 1200); iz = np.clip(np.round((gz + 66000) / 100).astype(int), 0, 1200); dem = D[np.ix_(iz, ix)] > 127
    L = s[..., :3].mean(2); smooth = box(np.abs(L - box(L, 1)), 4) < 3.5
    w = box((ndwi > .12) & smooth, 2) > .5; w = (w & dilate(dem, 40)) | (erode(dem, 14) & (box(ndwi > 0, 8) > .5)); w = box(box(w, 2) > .5, 1)
    # the sim's own sea wall stands on the mapped edge of the airport: the strip of photo rock and shallows just outside it is water
    from PIL import ImageDraw
    import math
    h = math.radians(297.86); F = (math.sin(h), -math.cos(h)); R = (math.cos(h), math.sin(h)); px = size / 2048
    pts = [((p[0] * F[0] + p[1] * R[0] - x0) / px, (p[0] * F[1] + p[1] * R[1] - z0) / px) for p in json.load(open(os.path.join(UP, "airport.json")))["boundary"]]
    inside, ring = Image.new("L", (2048, 2048)), Image.new("L", (2048, 2048))
    ImageDraw.Draw(inside).polygon(pts, fill=255); ImageDraw.Draw(ring).line(pts + pts[:1], fill=255, width=int(90 / px), joint="curve")
    shore = (np.asarray(ring) > 0) & (np.asarray(inside) == 0) & dilate(w > .5, 9); w = np.where(shore, 1, w); log("sea wall strip", int(shore.sum()))
    Image.fromarray((w * 255).astype(np.uint8)).save(os.path.join(TEX, "mid_mask.png"), optimize=True); log("water share", w.mean(), "dem", dem.mean())
    # tint for the coarser photos: match mean and spread per band over the land they share
    near = np.asarray(Image.open(os.path.join(UP, "ortho_near.jpg"))).astype(np.float32) / 255; nx = np.clip(((gx + 22000) / 50000 * 4096).astype(int), 0, 4095); nz = np.clip(((gz + 24000) / 40000 * 4096).astype(int), 0, 4095)
    o = np.stack([box(near[np.ix_(nz, nx)][..., c], 3) for c in range(3)], -1); n = np.asarray(im.resize((2048, 2048), Image.BOX)).astype(np.float32) / 255; n = np.stack([box(n[..., c], 3) for c in range(3)], -1)
    land = (w < .1) & ~dilate(w > .5, 8); gain = n[land].std(0) / o[land].std(0); off = n[land].mean(0) - o[land].mean(0) * gain
    json.dump({"mid": [x0, z0, size], "gain": [round(float(v), 3) for v in gain], "off": [round(float(v), 3) for v in off]}, open(os.path.join(TEX, "ground.json"), "w")); log("tint", gain, off)

if __name__ == "__main__":
    for k in sys.argv[1:] or ["apt", "mid"]: {"apt": airport, "mid": mid}[k]()
