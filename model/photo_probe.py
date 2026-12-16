"""
Measure on the reference photo with the camera solved in refcams.json and the frames in deck/shape.py.

    python3 photo_probe.py px,py [px,py ...] --on panel|wingL|wingR|module|ped|x=V|y=V|z=V [--cam photo]
        casts a ray through each photo pixel and prints where it meets the named plane: the plane's local
        (x, y) and the sim-frame point. x=/y=/z= are sim-frame axis planes.
    python3 photo_probe.py --proj x,y,z [x,y,z ...]
        prints the photo pixel of each sim-frame point.

Sim frame: x right, y up, -z forward, origin at the captain's eye. Needs numpy only (no Blender).
Keep the frame constants below in step with deck/shape.py.
"""
import json, math, os, sys
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__))
CL = 0.55
P_ORG, P_TILT, P_FOLD, PH = np.array([CL, -0.425, -0.815]), 16.0, 51.0, 0.632
M_ORG, M_TILT = np.array([CL, -0.1275, -0.7446]), 13.6
PED_ORG, PED_SLOPE = np.array([CL, -0.618, -0.644]), 19.7
def rx(d): a = math.radians(d); return np.array([[1, 0, 0], [0, math.cos(a), -math.sin(a)], [0, math.sin(a), math.cos(a)]])
def ry(d): a = math.radians(d); return np.array([[math.cos(a), 0, math.sin(a)], [0, 1, 0], [-math.sin(a), 0, math.cos(a)]])
FRAMES = {
    "panel": (P_ORG, rx(-P_TILT)),
    "wingL": (P_ORG + np.array([-PH, 0, 0]), ry(P_FOLD) @ rx(-P_TILT)),
    "wingR": (P_ORG + np.array([PH, 0, 0]), ry(-P_FOLD) @ rx(-P_TILT)),
    "module": (M_ORG, rx(-M_TILT)),
    "ped": (PED_ORG, rx(-(90 - PED_SLOPE))),
}
def camera(name="photo"):
    for c in json.load(open(os.path.join(HERE, "refcams.json")))["cameras"]:
        if c["name"] == name: return c
    raise SystemExit("no camera " + name)
def ray(c, px, py):
    A = np.array(c["axes"]); d = np.array([(px - c["c"][0]) / c["f_px"], (py - c["c"][1]) / c["f_px"], 1.0])
    return np.array(c["pos"]), A.T @ d
def project(c, P):
    A = np.array(c["axes"]); q = A @ (np.array(P) - np.array(c["pos"]))
    return c["c"][0] + c["f_px"] * q[0] / q[2], c["c"][1] + c["f_px"] * q[1] / q[2]
if __name__ == "__main__":
    a = sys.argv[1:]; cam = camera(a[a.index("--cam") + 1] if "--cam" in a else "photo")
    if "--proj" in a:
        for t in a[a.index("--proj") + 1:]:
            if t.startswith("--"): break
            P = [float(v) for v in t.split(",")]; print("%s -> px %.1f, %.1f" % (t, *project(cam, P)))
        sys.exit()
    on = a[a.index("--on") + 1]
    for t in a:
        if t.startswith("--") or t == on or "," not in t: continue
        px, py = [float(v) for v in t.split(",")]; o, d = ray(cam, px, py)
        if on[1] == "=":
            i = "xyz".index(on[0]); k = (float(on[2:]) - o[i]) / d[i]; P = o + k * d
            print("px %s -> sim (%.4f, %.4f, %.4f)" % (t, *P))
        else:
            fo, M = FRAMES[on]; n = M[:, 2]; k = n @ (fo - o) / (n @ d); P = o + k * d; L = M.T @ (P - fo)
            print("px %s -> %s local (%.4f, %.4f)   sim (%.4f, %.4f, %.4f)" % (t, on, L[0], L[1], *P))
