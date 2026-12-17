"""Shared helpers for the ground bakes: NAIP mosaics (fetch_naip.py) and frames. Needs numpy and Pillow."""
import math, os
import numpy as np
from PIL import Image
from fetch_naip import SETS, OUT
Image.MAX_IMAGE_PIXELS = None
HS, HC = math.sin(math.radians(297.86)), math.cos(math.radians(297.86))      # data.js RWY_TRUE
def mosaic(name):
    """uint8 (H, W, 4) red, green, blue, near-infrared; row 0 north, column 0 west. Returns (array, x0, z0, metres per pixel)."""
    x0, z0, s, nx, nz, px = SETS[name]
    a = np.zeros((nz * px, nx * px, 4), np.uint8)
    for j in range(nz):
        for i in range(nx):
            t = a[j * px:(j + 1) * px, i * px:(i + 1) * px]
            t[..., :3] = np.asarray(Image.open(f"{OUT}/{name}_{j}_{i}_rgb.png").convert("RGB"))
            t[..., 3] = np.asarray(Image.open(f"{OUT}/{name}_{j}_{i}_nir.png").convert("L"))
    return a, x0, z0, s / px
def sample(mos, X, Z):
    a, x0, z0, m = mos; h, w = a.shape[:2]
    fx = np.clip((X - x0) / m - 0.5, 0, w - 1.001).astype(np.float32); fz = np.clip((Z - z0) / m - 0.5, 0, h - 1.001).astype(np.float32)
    i, j = fx.astype(np.int32), fz.astype(np.int32); u, v = (fx - i)[..., None], (fz - j)[..., None]
    return (a[j, i] * (1 - u) + a[j, i + 1] * u) * (1 - v) + (a[j + 1, i] * (1 - u) + a[j + 1, i + 1] * u) * v
def box(a, r):
    """mean over a (2r+1)^2 box"""
    s = np.pad(a.astype(np.float64), ((r + 1, r), (r + 1, r)), mode="edge").cumsum(0).cumsum(1)
    return ((s[2*r+1:, 2*r+1:] - s[:-2*r-1, 2*r+1:] - s[2*r+1:, :-2*r-1] + s[:-2*r-1, :-2*r-1]) / (2*r+1) ** 2).astype(np.float32)
dilate = lambda m, r: box(m, r) > 1e-4
erode = lambda m, r: box(m, r) > 1 - 1e-4
def pushpull(im, known):
    """fill unknown pixels from the known ones around them"""
    if min(im.shape[:2]) <= 2: return np.where(known[..., None], im, (im * known[..., None]).sum((0, 1)) / max(known.sum(), 1))
    h, w = im.shape[:2]; h2, w2 = (h + 1) // 2, (w + 1) // 2
    p = np.zeros((h2 * 2, w2 * 2, im.shape[2]), np.float32); k = np.zeros((h2 * 2, w2 * 2), np.float32)
    p[:h, :w] = im * known[..., None]; k[:h, :w] = known
    s = p.reshape(h2, 2, w2, 2, -1).sum((1, 3)); n = k.reshape(h2, 2, w2, 2).sum((1, 3))
    sm = pushpull(s / np.maximum(n, 1e-6)[..., None], n > 0)
    up = np.asarray([np.asarray(Image.fromarray(sm[..., c].astype(np.float32)).resize((w2 * 2, h2 * 2), Image.BILINEAR)) for c in range(sm.shape[2])]).transpose(1, 2, 0)[:h, :w]
    return np.where(known[..., None], im, up)
