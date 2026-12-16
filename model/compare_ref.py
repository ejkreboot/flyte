"""
Lays a preview render of the flight deck over a reference photo, to judge the model's shape by eye.

    python3 compare_ref.py RENDER.png PHOTO.(png|webp) OUT_PREFIX [--crop x0,y0,x1,y1] [--scale S]

Writes OUT_PREFIX_side.png (photo above render), OUT_PREFIX_blend.png (50/50 mix) and
OUT_PREFIX_edges.png (the render's edges drawn in cyan on the photo). The render must come from the
photo's camera (build_cockpit.py --preview DIR --shots photo). Needs numpy and Pillow.
The photos in refs/ are for looking at only; nothing written here is shipped.
"""
import sys
import numpy as np
from PIL import Image

def edges(img, thr=0.10):
    g = np.asarray(img.convert("L"), dtype=np.float32) / 255.0
    gx = np.zeros_like(g); gy = np.zeros_like(g)
    gx[:, 1:-1] = g[:, 2:] - g[:, :-2]; gy[1:-1, :] = g[2:, :] - g[:-2, :]
    m = np.hypot(gx, gy) > thr
    # thicken by one pixel so thin lines survive downscaling
    t = m.copy(); t[1:, :] |= m[:-1, :]; t[:, 1:] |= m[:, :-1]
    return t

def main():
    a = [x for x in sys.argv[1:] if not x.startswith("--")]
    opt = dict(zip(sys.argv[1:], sys.argv[2:]))
    render, photo, out = a[0], a[1], a[2]
    ph = Image.open(photo).convert("RGB"); rd = Image.open(render).convert("RGB")
    if rd.size != ph.size: rd = rd.resize(ph.size, Image.LANCZOS)
    e = edges(rd)
    ov = np.asarray(ph).copy(); ov[e] = (0, 255, 255)
    outs = {"side": None, "blend": Image.blend(ph, rd, 0.5), "edges": Image.fromarray(ov)}
    side = Image.new("RGB", (ph.width, ph.height * 2)); side.paste(ph, (0, 0)); side.paste(rd, (0, ph.height)); outs["side"] = side
    crop = [int(v) for v in opt["--crop"].split(",")] if "--crop" in opt else None
    sc = float(opt.get("--scale", 1))
    for k, im in outs.items():
        if crop:
            if k == "side":
                top = ph.crop(crop); bot = rd.crop(crop); im = Image.new("RGB", (top.width, top.height * 2)); im.paste(top, (0, 0)); im.paste(bot, (0, top.height))
            else: im = im.crop(crop)
        if sc != 1: im = im.resize((round(im.width * sc), round(im.height * sc)), Image.LANCZOS)
        im.save("%s_%s.png" % (out, k))
    print("wrote", out + "_{side,blend,edges}.png")

if __name__ == "__main__":
    main()
