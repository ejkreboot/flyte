"""
Paint the real parked aircraft (and their shadows) out of the airport photo, so only the sim's own 3D jets show.

Used by build_ground.py on the new airport photo. Needs numpy and Pillow.

Where: aprons and taxiways (with a margin), never runways or building footprints.
What: bright, colourless blobs (white fuselages and wings) that survive an opening (so thin painted lines stay),
grown to take in the dark shadow beside them; plus, at every stand whose lead-in corridor is mostly covered by
such a blob, the whole footprint an airliner of that size would cover (grey wings and engines read close to
concrete). The holes are filled from the surrounding pavement (push-pull) with matching grain.
"""
import json, os, sys
import numpy as np
from PIL import Image, ImageDraw
from naip import box, dilate, erode, pushpull


def clean(img, A):
    """img: float RGB 0..1 in the runway frame, about 1.2 m per pixel. Returns (soft mask, fill) to blend over it."""
    P = A["photo"]
    H, W = img.shape[:2]
    mx, my = (P["a1"] - P["a0"]) / W, (P["l1"] - P["l0"]) / H        # metres per pixel
    px = lambda p: ((p[0] - P["a0"]) / mx, (p[1] - P["l0"]) / my)


    def raster(draw_fn):
        m = Image.new("L", (W, H), 0); draw_fn(ImageDraw.Draw(m)); return np.asarray(m) > 127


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
    print(f"stands occupied in the photo: {occupied}")
    return soft, fill
