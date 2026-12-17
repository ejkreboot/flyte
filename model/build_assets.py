"""
Turn the source pictures into the textures the sim ships, in ../tex/. Needs numpy and Pillow.
  gen/*.png (gen_assets.py, AI-generated)      -> wall_<kind>.jpg + wall_<kind>_e.jpg (lit windows), houses.jpg (atlas), trees.webp (atlas)
  materials/*.jpg (fetch_sources.py, CC0)      -> detail.jpg (R turf, G asphalt, B concrete: tone around mid grey), rock.jpg
  python3 build_assets.py
"""
import os
import numpy as np
from PIL import Image, ImageFilter
from naip import box, pushpull
HERE = os.path.dirname(os.path.abspath(__file__)); UP = os.path.join(HERE, "..", "tex"); os.makedirs(UP, exist_ok=True)
rng = np.random.default_rng(5)
def gen(n): return Image.open(os.path.join(HERE, "gen", n + ".png")).convert("RGB").resize((1024, 1024), Image.LANCZOS)
def mat(n): return np.asarray(Image.open(os.path.join(HERE, "materials", n + ".jpg")).convert("RGB").resize((1024, 1024), Image.LANCZOS)).astype(np.float32) / 255
def save(a, n, q=86): Image.fromarray((np.clip(a, 0, 1) * 255 + .5).astype(np.uint8)).save(os.path.join(UP, n), quality=q, subsampling=0); print(n, os.path.getsize(os.path.join(UP, n)) >> 10, "KB")

# crop (fractions of the picture, on bay boundaries so it tiles), output size, window grid (bays, floors), share of windows lit at night
WALLS = {
 "terminal": ((.037, 0, .968, 1), (1024, 1024), (8, 4), .85), "hangar": ((0, 0, 1, 1), (1024, 1024), (4, 2), .5),
 "garage": ((0, 0, 1, 1), (512, 512), (2, 4), 1), "office": ((0, 0, 1, 1), (1024, 1024), (4, 4), .4),
 "industrial": ((0, .065, 1, 1), (1024, 1024), (4, 2), .4), "industrial2": ((0, .505, 1, 1), (1024, 512), (2, 1), .4),
 "glass": ((0, 0, 1, 1), (1024, 1024), (16, 10), .35), "stone": ((0, 0, 1, 1), (1024, 1024), (8, 8), .35),
 "ribbon": ((0, 0, 1, 1), (1024, 1024), (16, 9), .4), "brick": ((0, 0, 1, 1), (1024, 1024), (10, 6), .35),
 "apartment": ((0, .01, 1, .5), (1024, 512), (4, 3), .4),
}
for n, (c, size, grid, lit) in WALLS.items():
    im = gen(n).crop(tuple(int(v * 1024) for v in c)).resize(size, Image.LANCZOS); a = np.asarray(im).astype(np.float32) / 255
    # large-scale tone out, so repeats do not show as stripes
    L = a.mean(2); low = np.asarray(Image.fromarray(L).resize((4, 4), Image.BOX).resize(size, Image.BICUBIC)); a = a * (1 + .7 * (L.mean() / np.maximum(low, .05) - 1))[..., None]
    save(a, f"wall_{n}.jpg")
    L = box(a.mean(2), 2); hi = np.percentile(L, 80)
    win = np.clip((hi * .72 - L) / (hi * .18), 0, 1) if n not in ("terminal", "glass") else np.clip((a[..., 2] - a[..., 0] - .03) / .06, 0, 1)
    on = (rng.random(grid[::-1]) < lit) * rng.uniform(.5, 1, grid[::-1])
    t = rng.random(grid[::-1])[..., None]; warm = (np.array([1, .78, .5]) * (1 - t) + np.array([.95, .95, .9]) * t) * on[..., None]      # lamp colours, warm to neutral
    e = np.asarray(Image.fromarray((warm * 255).astype(np.uint8)).resize(size, Image.NEAREST)).astype(np.float32) / 255
    save(e * win[..., None] * (.6 + .8 * a), f"wall_{n}_e.jpg", 78)

# houses: 4 x 3 cells of 256 x 256: two rows of fronts, one row of side walls (plain, with windows)
at = Image.new("RGB", (1024, 768))
ha, hb, hs = gen("houses_a"), gen("houses_b"), gen("houses_side")
for i in range(4):
    at.paste(ha.crop((i * 256 + 4, 514, i * 256 + 252, 1022)).resize((256, 256), Image.LANCZOS), (i * 256, 0))
    x, y = (i % 2) * 512, (40, 296)[i // 2]                       # four ranch houses, two to a strip
    at.paste(hb.crop((x + 4, y, x + 508, y + 212)).resize((256, 256), Image.LANCZOS), (i * 256, 256))
    s = hs.crop((110, 250, 930, 800)).resize((256, 256), Image.LANCZOS)
    tint = np.array([[1, .97, .9], [.93, .95, 1], [.95, 1, .95], [1, .93, .86]][i]); at.paste(Image.fromarray((np.asarray(s) * tint).astype(np.uint8)), (i * 256, 512))
save(np.asarray(at).astype(np.float32) / 255, "houses.jpg", 88)

# trees: magenta keyed out, colour bled under the edges, cropped to the plant, 3 x 2 cells of 512
TR = ["tree_euc", "tree_oak", "tree_cypress", "tree_pine", "tree_street", "shrub"]; out = np.zeros((1024, 1536, 4), np.float32)
for k, n in enumerate(TR):
    a = np.asarray(gen(n)).astype(np.float32) / 255; key = np.minimum(a[..., 0], a[..., 2]) - a[..., 1]
    al = np.clip((.42 - key) / .3, 0, 1)
    ys, xs = np.where(al > .5); x0, x1, y0, y1 = xs.min(), xs.max() + 1, ys.min(), ys.max() + 1
    a, al = a[y0:y1, x0:x1], al[y0:y1, x0:x1]
    col = pushpull(a, al > .98); spill = np.maximum(np.minimum(col[..., 0], col[..., 2]) - col[..., 1], 0); col = col - spill[..., None] * np.array([1, 0, 1])
    sz = (496, 504); r = lambda c: np.asarray(Image.fromarray(c.astype(np.float32)).resize(sz, Image.LANCZOS))
    cy, cx = (k // 3) * 512 + 8, (k % 3) * 512 + 8
    cell = out[cy - 8:cy + 504, cx - 8:cx + 504]; cell[..., :3] = np.mean(col[al > .98], 0)
    for c in range(3): cell[8:512, 8:504, c] = r(col[..., c])
    cell[8:512, 8:504, 3] = np.clip(r(al), 0, 1); print(n, "aspect w/h %.2f" % ((x1 - x0) / (y1 - y0)), "mean", np.round(np.mean(col[al > .98], 0), 2))
Image.fromarray((np.clip(out, 0, 1) * 255 + .5).astype(np.uint8)).save(os.path.join(UP, "trees.webp"), quality=88, exact=True)

# surface detail: scan luminance with the relief of its normal map lit from one side, large-scale tone removed
def tone(n, relief, r, gain):
    d = mat(n + "_diff") @ np.array([.3, .59, .11]); m = mat(n + "_nor") * 2 - 1
    t = d / d.mean() * (1 + relief * (m[..., 0] * .7 + m[..., 1] * .7)); pad = np.pad(t, r * 2, mode="wrap"); t = t / box(box(pad, r), r)[r * 2:-r * 2, r * 2:-r * 2]
    return np.clip(.5 + (t - 1) * .5 * gain, 0, 1)
turf = tone("withered_grass", .8, 120, 1.0); asp = tone("asphalt_pit_lane", .7, 120, .8) * .7 + tone("asphalt_02", .5, 120, .8) * .3
conc = tone("concrete_floor_worn_001", .5, 120, 1.2) * .5 + tone("dirty_concrete", .5, 120, .9) * .5
save(np.stack([turf, asp, conc], -1), "detail.jpg", 90); print("detail sd", turf.std(), asp.std(), conc.std())
rk = mat("gray_rocks_diff"); nr = mat("gray_rocks_nor") * 2 - 1; save(rk * (1 + .6 * nr[..., 1:2]), "rock.jpg")
