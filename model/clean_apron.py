"""
Paint the real parked aircraft (and their shadows) out of the airport photo, so only the sim's own 3D jets show.

    python3 clean_apron.py [--debug DIR]

Reads ../airport.json and the photo as build_airport.py wrote it (kept as ortho/airport_photo_raw.jpg on the first
run, so running again starts from the original), writes ../airport_photo.jpg. Needs numpy and Pillow.

Where: aprons and taxiways (with a margin), never runways or building footprints.
What: bright, colourless blobs (white fuselages and wings) that survive an opening (so thin painted lines stay),
grown to take in the dark shadow beside them; plus, at every stand whose lead-in corridor is mostly covered by
such a blob, the whole footprint an airliner of that size would cover (grey wings and engines read close to
concrete). The holes are filled from the surrounding pavement (push-pull) with matching grain.
"""
import json, os, sys
import numpy as np
from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
UP = os.path.join(HERE, "..")
RAW = os.path.join(HERE, "ortho", "airport_photo_raw.jpg")
DEBUG = sys.argv[sys.argv.index("--debug") + 1] if "--debug" in sys.argv else None
if not os.path.exists(RAW):
    import shutil; shutil.copyfile(os.path.join(UP, "airport_photo.jpg"), RAW)
A = json.load(open(os.path.join(UP, "airport.json")))
P = A["photo"]
img = np.asarray(Image.open(RAW).convert("RGB")).astype(np.float32) / 255
H, W = img.shape[:2]
mx, my = (P["a1"] - P["a0"]) / W, (P["l1"] - P["l0"]) / H        # metres per pixel
px = lambda p: ((p[0] - P["a0"]) / mx, (p[1] - P["l0"]) / my)


def raster(draw_fn):
    m = Image.new("L", (W, H), 0); draw_fn(ImageDraw.Draw(m)); return np.asarray(m) > 127


def box(a, r):
    """mean over a (2r+1)^2 box, via summed-area tables"""
    s = np.pad(a.astype(np.float64), ((r + 1, r), (r + 1, r)), mode="edge").cumsum(0).cumsum(1)
    return ((s[2 * r + 1:, 2 * r + 1:] - s[:-2 * r - 1, 2 * r + 1:] - s[2 * r + 1:, :-2 * r - 1] + s[:-2 * r - 1, :-2 * r - 1]) / (2 * r + 1) ** 2).astype(np.float32)


dilate = lambda m, r: box(m, r) > 1e-4
erode = lambda m, r: box(m, r) > 1 - 1e-4

# ---- where we may paint ----
def paved(d):
    for ap in A["aprons"]: d.polygon([px(p) for p in ap], fill=255)
    for t in A["taxiways"]: d.line([px(p) for p in t["pts"]], fill=255, width=int((t["w"] + 16) / mx), joint="curve")
def blocked(d):
    for b in A["buildings"]: d.polygon([px(p) for p in b["o"]], fill=255)
    rw = [(0, 0, 3469, "a"), (-2.3, 229.0, 3618, "a"), (1492, -1463.2, 2635, "l"), (1721, -1397.4, 2345, "l")]   # data.js RUNWAYS
    for a, l, ln, dr in rw:
        if dr == "a": d.polygon([px(q) for q in ((a - 30, l - 36), (a + ln + 30, l - 36), (a + ln + 30, l + 36), (a - 30, l + 36))], fill=255)
        else: d.polygon([px(q) for q in ((a - 36, l - 30), (a + 36, l - 30), (a + 36, l + ln + 30), (a - 36, l + ln + 30))], fill=255)
region = raster(paved) & ~raster(blocked)

# ---- white aircraft and their shadows ----
r, g, b = img[..., 0], img[..., 1], img[..., 2]
L = 0.3 * r + 0.59 * g + 0.11 * b
sat = (np.max(img, 2) - np.min(img, 2)) / np.maximum(np.max(img, 2), 1e-3)
w = region.astype(np.float32)
bg = box(L * w, 30) / np.maximum(box(w, 30), 1e-3)                 # local pavement brightness (~75 m box)
bright = region & (L > bg + 0.09) & (sat < 0.16)
bright = dilate(erode(bright, 1), 1) & region                       # opening: thin painted lines drop out
near = dilate(bright, 9)
dark = near & region & (L < bg - 0.07)
mask = dilate(bright | dark, 2) & region

# ---- whole footprints at occupied stands ----
def stand_dirs():
    verts = [p for bd in A["buildings"] if bd["k"] in ("terminal", "hangar") for p in bd["o"]]
    verts += [q for br in A["bridges"] for q in (br[0], br[-1])]
    V = np.array(verts)
    for s in A["stands"]:
        e0, e1 = np.array(s[0]), np.array(s[-1])
        if np.hypot(*(e1 - e0)) < 12: continue
        d0, d1 = ((V - e0) ** 2).sum(1).min(), ((V - e1) ** 2).sum(1).min()
        n, pr = (e0, np.array(s[1])) if d0 < d1 else (e1, np.array(s[-2]))
        u = (n - pr) / (np.hypot(*(n - pr)) or 1)
        yield n, u
occupied, foot = 0, Image.new("L", (W, H), 0)
fd = ImageDraw.Draw(foot)
for n, u in stand_dirs():
    v = np.array([-u[1], u[0]])
    rect = lambda c, half_len, half_w: [px(c + u * half_len + v * half_w), px(c - u * half_len + v * half_w), px(c - u * half_len - v * half_w), px(c + u * half_len - v * half_w)]
    corr = raster(lambda d: d.polygon(rect(n - u * 22, 18, 3), fill=255))
    if corr.sum() == 0: continue
    cover = (bright[corr]).mean()
    if cover < 0.25: continue
    occupied += 1
    long = (bright[raster(lambda d: d.polygon(rect(n - u * 50, 12, 3), fill=255))]).mean() > 0.25
    Lj, span = (66, 62) if long else (40, 37)
    fd.polygon(rect(n - u * (Lj / 2 + 1), Lj / 2 + 3, 5), fill=255)                 # fuselage
    fd.polygon(rect(n - u * (Lj * 0.5), Lj * 0.14, span / 2 + 3), fill=255)        # wings and engines
    fd.polygon(rect(n - u * (Lj * 0.93), Lj * 0.08, span * 0.2 + 2), fill=255)     # tailplane
foot = (np.asarray(foot) > 127) & region
mask = dilate(mask | foot, 1) & region

# ---- fill: push-pull from the surrounding pavement, then matching grain ----
def pushpull(im, known):
    if min(im.shape[:2]) <= 2:
        mean = (im * known[..., None]).sum((0, 1)) / max(known.sum(), 1)
        return np.where(known[..., None], im, mean)
    h2, w2 = (im.shape[0] + 1) // 2, (im.shape[1] + 1) // 2
    pim = np.zeros((h2 * 2, w2 * 2, 3), np.float32); pk = np.zeros((h2 * 2, w2 * 2), np.float32)
    pim[:im.shape[0], :im.shape[1]] = im * known[..., None]; pk[:im.shape[0], :im.shape[1]] = known
    s = pim.reshape(h2, 2, w2, 2, 3).sum((1, 3)); k = pk.reshape(h2, 2, w2, 2).sum((1, 3))
    small = pushpull(s / np.maximum(k, 1e-6)[..., None], k > 0)
    up = np.repeat(np.repeat(small, 2, 0), 2, 1)[:im.shape[0], :im.shape[1]]
    return np.where(known[..., None], im, up)
known = region & ~mask & (L > bg - 0.06) & (L < bg + 0.08)       # plain pavement only: no shadows or bright spots
filled = pushpull(np.where(known[..., None], img, 0), known)
# blur the fill a little (push-pull blocks), then add grain like the pavement's own
sm = np.stack([box(box(filled[..., c], 5), 5) for c in range(3)], -1)
rng = np.random.default_rng(3)
hf = L - box(L, 2)
grain_sd = float(np.std(hf[known])) if known.any() else 0.02
noise = box(rng.normal(0, 1, (H, W)).astype(np.float32), 1) * 3 * grain_sd
fill = np.clip(sm + noise[..., None], 0, 1)
soft = box(dilate(mask, 2).astype(np.float32), 5)                    # feathered edge
soft = np.clip(soft * 1.4, 0, 1)[..., None] * region[..., None]
out = img * (1 - soft) + fill * soft
Image.fromarray((np.clip(out, 0, 1) * 255 + 0.5).astype(np.uint8)).save(os.path.join(UP, "airport_photo.jpg"), quality=88)
print(f"stands occupied in the photo: {occupied}; painted {mask.sum() * mx * my / 1e4:.1f} ha "
      f"({100 * mask.sum() / max(region.sum(), 1):.1f}% of paved apron/taxiway); airport_photo.jpg {os.path.getsize(os.path.join(UP, 'airport_photo.jpg')) // 1024} KB")
if DEBUG:
    os.makedirs(DEBUG, exist_ok=True)
    dbg = img.copy(); dbg[mask] = dbg[mask] * 0.4 + np.array([1, 0, 0.6]) * 0.6; dbg[~region] *= 0.55
    Image.fromarray((dbg * 255).astype(np.uint8)).save(os.path.join(DEBUG, "mask.jpg"), quality=85)
