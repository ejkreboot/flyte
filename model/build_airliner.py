"""
Generic parked airliners for the sim: a regional jet, a twin-engine single-aisle (both with winglets) and a
twin-engine wide-body (raked tips), each at two levels of detail. All white, no markings or liveries, not modelled on any one type.

    blender -b --factory-startup --python build_airliner.py -- [--preview DIR]

Output ../airliners.gltf.json (glTF with an embedded buffer) with a _hi and a _lo mesh per type. Frame: x forward (nose at +x), y left, z up (exported y-up), origin on the ground below mid-fuselage.
Each mesh is one primitive with one material ("narrow" / "wide"): the fuselage carries UVs for a texture drawn in
the browser (u = tail 0 .. nose 1, v = round the section from the bottom, 0.25 left side, 0.5 top, 0.75 right);
every other part has v = 10 * part + a coordinate, see PART, which the paint shader in props.js reads. COLOR_0 holds each part's colour times ambient occlusion
(ray cast against the whole aircraft and the ground), so a single draw call shades the whole jet.
"""
import bpy, bmesh, math, os, sys, json, struct, base64, random
from mathutils import Vector
from mathutils.bvhtree import BVHTree

HERE = os.path.dirname(os.path.abspath(__file__))
argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
def arg(k, d=None): return argv[argv.index(k) + 1] if k in argv else d
OUT = os.path.join(HERE, "..", "airliners.gltf.json")
PREVIEW = arg("--preview")
R = math.radians
random.seed(5)

# ---------------------------------------------------------------- types (metres)
TYPES = {
    "regional": dict(L=31.7, r=1.52, hc=2.95, span=28.6, wle=0.375, cr=5.4, ctip=1.3, sweep=25, dih=5.5, kink=0.36, tc=(0.14, 0.11),
                   tip="winglet", wlh=1.9, eng_y=0.31, eng_R=0.86, eng_L=3.5, stab=(11.2, 3.2, 1.2, 31), fin=(5.3, 5.0, 1.9, 37),
                   nose_s=0.11, main_s=0.53, track=5.9, wheel=(0.48, 0.30), bogie=False),
    "narrow": dict(L=38.0, r=1.97, hc=3.55, span=35.8, wle=0.385, cr=6.9, ctip=1.5, sweep=26, dih=5.5, kink=0.36, tc=(0.15, 0.11),
                   tip="winglet", wlh=2.3, eng_y=0.33, eng_R=1.08, eng_L=4.4, stab=(13.0, 3.7, 1.3, 31), fin=(6.0, 5.8, 2.2, 36),
                   nose_s=0.13, main_s=0.53, track=7.6, wheel=(0.56, 0.36), bogie=False),
    "wide": dict(L=64.0, r=2.98, hc=5.05, span=61.0, wle=0.36, cr=11.5, ctip=2.3, sweep=31, dih=6.0, kink=0.34, tc=(0.14, 0.10),
                 tip="raked", wlh=0.0, eng_y=0.32, eng_R=1.85, eng_L=6.6, stab=(21.5, 6.2, 2.0, 33), fin=(9.6, 9.0, 3.4, 40),
                 nose_s=0.10, main_s=0.52, track=10.8, wheel=(0.66, 0.6), bogie=True),
}
COL = {"white": (0.93, 0.935, 0.94), "wing": (0.78, 0.79, 0.80), "dark": (0.10, 0.10, 0.11), "metal": (0.55, 0.56, 0.58),
       "gear": (0.62, 0.63, 0.64), "tyre": (0.06, 0.06, 0.06), "inlet": (0.72, 0.73, 0.75), "fan": (0.5, 0.5, 0.52)}
PART = {"wing": 10, "wing_low": 20, "winglet": 30, "fin": 40, "stab": 50, "nacelle": 60, "fan": 70, "plain": 80, "belly": 90}
WHITE_UV = (0.5, PART["plain"] + 0.5)
BELLY_UV = (0.5, PART["belly"] + 0.5)


class Part:
    """vertices, faces, per-face-corner uvs and a colour name per face"""
    def __init__(self): self.v, self.f, self.uv, self.c = [], [], [], []
    def add_v(self, p): self.v.append(tuple(p)); return len(self.v) - 1
    def face(self, idx, col, uvs=None): self.f.append(tuple(idx)); self.uv.append(uvs or [WHITE_UV] * len(idx)); self.c.append(col)


# ---------------------------------------------------------------- fuselage
def fuselage(P, t, hi):
    L, r, hc = t["L"], t["r"], t["hc"]
    Ln, Lt = 3.0 * r, 0.27 * L
    def sec(s):   # (zc, half-height, half-width) at distance s from the nose tip
        if s < Ln:
            u = s / Ln; k = math.sqrt(max(0.0, 1 - (1 - u) ** 2.4)); dz = -0.25 * r * (1 - u) ** 2
            return hc + dz, r * k * 1.02, r * k
        if s > L - Lt:
            u = (s - (L - Lt)) / Lt
            top = r * (1 - 0.36 * u ** 1.8); bot = -r + 1.42 * r * u ** 1.25; w = r * (1 - 0.88 * u ** 1.3)
            return hc + (top + bot) / 2, max(0.04, (top - bot) / 2), max(0.04, w)
        return hc, r * 1.02, r
    n_ring = 32 if hi else 10
    if hi: ss = [Ln * (1 - math.cos(i / 10 * math.pi / 2)) for i in range(11)] + [Ln + (L - Lt - Ln) * i / 8 for i in range(1, 9)] + [L - Lt + Lt * i / 12 for i in range(1, 13)]
    else: ss = [0, Ln * 0.25, Ln * 0.6, Ln, L * 0.45, L - Lt, L - Lt * 0.5, L]
    ss[0] = 0.02
    rings = []
    for s in ss:
        zc, hh, hw = sec(s); x = L / 2 - s; ring = []
        for j in range(n_ring + 1):          # duplicate seam column for the uvs
            th = 2 * math.pi * j / n_ring
            ring.append(P.add_v((x, hw * math.sin(th), zc - hh * math.cos(th))))
        rings.append((ring, 1 - s / L))
    for a in range(len(rings) - 1):
        (r0, u0), (r1, u1) = rings[a], rings[a + 1]
        for j in range(n_ring):
            v0, v1 = j / n_ring, (j + 1) / n_ring
            P.face([r0[j], r1[j], r1[j + 1], r0[j + 1]], "white", [(u0, v0), (u1, v0), (u1, v1), (u0, v1)])
    tip = P.add_v((L / 2, 0, sec(0.0)[0]))
    r0 = rings[0][0]
    for j in range(n_ring): P.face([tip, r0[j + 1], r0[j]], "white", [(1.0, (j + .5) / n_ring), (rings[0][1], (j + 1) / n_ring), (rings[0][1], j / n_ring)])
    rl, ul = rings[-1]; end = P.add_v((L / 2 - L, 0, sec(L)[0]))
    for j in range(n_ring): P.face([end, rl[j], rl[j + 1]], "white", [(0.0, .5)] * 3)
    # wing-to-body fairing under the centre section
    xw = L / 2 - t["wle"] * L - t["cr"] * 0.45
    ellipsoid(P, (xw, 0, hc - r * 0.62), (t["cr"] * 0.85, r * 0.92, r * 0.5), "white", 20 if hi else 8, 8 if hi else 3, BELLY_UV)
    if hi:          # aerials along the spine and belly, and the tail cone outlet
        for fs, up in ((0.22, 1), (0.46, 1), (0.6, 1), (0.3, -1), (0.56, -1)):
            x = L / 2 - fs * L; z = hc + up * r * 1.0
            loft(P, [((x, 0, z), 0.42, 0.12, ((-1, 0, 0), (0, 1, 0))), ((x - 0.2, 0, z + up * 0.36), 0.22, 0.12, ((-1, 0, 0), (0, 1, 0)))], 4, "white")
        zc = sec(L)[0]; cyl(P, (L / 2 - L + 0.25, 0, zc), (L / 2 - L - 0.12, 0, zc), 0.16 * r / 2, 10, "dark")
    return sec


def ellipsoid(P, c, rad, col, nu, nv, uv=WHITE_UV):
    rows = []
    for i in range(nv + 1):
        ph = -math.pi / 2 + math.pi * i / nv; row = []
        for j in range(nu):
            th = 2 * math.pi * j / nu
            row.append(P.add_v((c[0] + rad[0] * math.cos(ph) * math.cos(th), c[1] + rad[1] * math.cos(ph) * math.sin(th), c[2] + rad[2] * math.sin(ph))))
        rows.append(row)
    for i in range(nv):
        for j in range(nu): P.face([rows[i][j], rows[i][(j + 1) % nu], rows[i + 1][(j + 1) % nu], rows[i + 1][j]], col, [uv] * 4)


# ---------------------------------------------------------------- lifting surfaces
def airfoil(n, tc, camber=0.02):
    """closed loop, (x along chord 0..1 from LE, z) upper TE->LE then lower LE->TE"""
    xs = [(1 - math.cos(math.pi * i / n)) / 2 for i in range(n + 1)]
    th = lambda x: 5 * tc * (0.2969 * math.sqrt(x) - 0.126 * x - 0.3516 * x * x + 0.2843 * x ** 3 - 0.1036 * x ** 4)
    cz = lambda x: camber * 4 * x * (1 - x)
    up = [(x, cz(x) + th(x)) for x in reversed(xs)]
    lo = [(x, cz(x) - th(x)) for x in xs[1:-1]]
    return up + lo


def loft(P, secs, n, col, cap_tip=True, cap_root=False, part=None, span=None):
    """secs: list of (le_point, chord, tc, axis) where axis = 'h' (chord along -x, thickness z, span y)
    or a frame (chord_dir, thick_dir) for tilted surfaces"""
    loops = []
    for le, c, tc, (cd, td) in secs:
        loop = [P.add_v((le[0] + cd[0] * x * c + td[0] * z * c, le[1] + cd[1] * x * c + td[1] * z * c, le[2] + cd[2] * x * c + td[2] * z * c)) for x, z in airfoil(n, tc)]
        loops.append(loop)
    m = len(loops[0])
    for a in range(len(loops) - 1):
        for j in range(m):
            uvs = None
            if part:                     # u along the span, v = part + chord fraction (the wing's underside is a part of its own)
                xc = [p[0] for p in airfoil(n, 0.1)] + [1.0]
                base = PART["wing_low"] if part == "wing" and j >= n else PART[part]
                f = span or [i / (len(secs) - 1) for i in range(len(secs))]
                uvs = [(f[a], base + xc[j]), (f[a], base + xc[j + 1]), (f[a + 1], base + xc[j + 1]), (f[a + 1], base + xc[j])]
            P.face([loops[a][j], loops[a][(j + 1) % m], loops[a + 1][(j + 1) % m], loops[a + 1][j]], col, uvs)
    if cap_tip: P.face(list(reversed(loops[-1])), col, [(1.0, PART[part] + 0.5)] * m if part else None)
    if cap_root: P.face(loops[0], col)
    return loops


H = ((-1, 0, 0), (0, 0, 1))   # chord toward -x, thickness up


def wing(P, t, side, hi):
    L, r, hc = t["L"], t["r"], t["hc"]
    s2 = t["span"] / 2; yr = r * 0.55; zr = hc - r * 0.62
    xle0 = L / 2 - t["wle"] * L
    sw, dh = math.tan(R(t["sweep"])), math.tan(R(t["dih"]))
    yk = s2 * t["kink"]
    tip_y = s2 - (0.2 if t["tip"] == "winglet" else 0)
    def le(y): return xle0 - (y - yr) * sw
    # chord: trailing edge nearly straight to the kink, swept outboard
    xte0 = xle0 - t["cr"]; xtek = xte0 - (yk - yr) * sw * 0.25
    def chord(y):
        if y <= yk: return le(y) - (xte0 + (xtek - xte0) * (y - yr) / (yk - yr))
        ck = le(yk) - xtek; return ck + (t["ctip"] - ck) * (y - yk) / (tip_y - yk)
    ys = [yr, yk, (yk + tip_y) / 2, tip_y] if hi else [yr, yk, tip_y]
    n = 12 if hi else 4
    secs = []
    for y in ys:
        tc = t["tc"][0] + (t["tc"][1] - t["tc"][0]) * (y - yr) / (tip_y - yr)
        secs.append(((le(y), side * y, zr + (y - yr) * dh), chord(y), tc, H))
    if t["tip"] == "raked":   # extra swept-back tip extension
        y2 = s2; secs[-1] = ((le(tip_y - 3.5) - 1.2, side * (tip_y - 3.5), zr + (tip_y - 3.5 - yr) * dh), chord(tip_y - 3.5) * 0.85, t["tc"][1], H)
        secs.append(((le(tip_y) - 3.6, side * y2, zr + (y2 - yr) * dh + 0.1), t["ctip"] * 0.55, t["tc"][1], H))
    loops = loft(P, secs, n, "wing", cap_tip=t["tip"] != "winglet", part="wing", span=[(s[0][1] * side - yr) / (s2 - yr) for s in secs])
    if hi:          # flap track fairings under the trailing edge
        for fy in ((0.24, 0.45, 0.62) if t["span"] < 50 else (0.2, 0.38, 0.52, 0.66)):
            y = yr + (tip_y - yr) * fy; c = chord(y); x = le(y) - c * 0.86; k = t["cr"] / 6.9
            ellipsoid(P, (x, side * y, zr + (y - yr) * dh - 0.16 * k), (1.35 * k, 0.17 * k, 0.24 * k), "wing", 10, 6)
    if t["tip"] == "winglet":
        le_t, c_t = secs[-1][0], secs[-1][1]
        cant = R(14); h = t["wlh"]
        thick = (0, side * math.cos(cant), -math.sin(cant))     # winglet thickness points outboard
        wl = [(le_t, c_t, 0.10, H)]
        for fr in (0.35, 1.0):
            p = (le_t[0] - 0.9 * c_t * fr - 0.15, le_t[1] + side * (h * math.sin(cant) * fr + 0.15), le_t[2] + h * math.cos(cant) * fr)
            wl.append((p, c_t * (1 - 0.6 * fr), 0.09, ((-1, 0, 0), thick)))
        loft(P, wl, n // 2 if hi else 3, "white", part="winglet")
    return le, chord, zr, dh, yr


def tail(P, t, hi):
    L, r, hc = t["L"], t["r"], t["hc"]
    span, cr, ct, sw = t["stab"]; n = 10 if hi else 4
    xs = L / 2 - L * 0.83; zs = hc + r * 0.28
    for side in (1, -1):
        y0 = r * 0.25; y1 = span / 2
        secs = [((xs, side * y0, zs), cr, 0.11, H), ((xs - (y1 - y0) * math.tan(R(sw)), side * y1, zs + (y1 - y0) * math.tan(R(6))), ct, 0.09, H)]
        loft(P, secs, n, "wing", part="stab")
    h, fcr, fct, fsw = t["fin"]
    xf = L / 2 - L * 0.78; zf = hc + r * 0.7
    V = ((-1, 0, 0), (0, 1, 0))
    secs = [((xf, 0, zf), fcr, 0.11, V), ((xf - h * math.tan(R(fsw)), 0, zf + h), fct, 0.10, V)]
    loft(P, secs, n, "white", part="fin")
    if hi:          # fillet ahead of the fin
        loft(P, [((xf + fcr * 0.55, 0, zf), fcr * 0.7, 0.05, V), ((xf - h * 0.16 * math.tan(R(fsw)) + 0.1, 0, zf + h * 0.16), fcr * 0.3, 0.05, V)], 6, "white", part="fin", span=[0.0, 0.16])


# ---------------------------------------------------------------- engines, pylons, gear
def lathe(P, prof, c, n, cols, part=None):
    """prof: list of (dx, radius) along -x from the inlet; rings revolved around the x axis at centre c"""
    rings = []
    for dx, rr in prof:
        rings.append([P.add_v((c[0] - dx, c[1] + rr * math.sin(2 * math.pi * j / n), c[2] + rr * math.cos(2 * math.pi * j / n))) for j in range(n)])
    for a in range(len(rings) - 1):
        for j in range(n):
            u0, u1, b = prof[a][0] / prof[-1][0], prof[a + 1][0] / prof[-1][0], PART.get(part, 0)
            P.face([rings[a][j], rings[a][(j + 1) % n], rings[a + 1][(j + 1) % n], rings[a + 1][j]], cols[a], [(u0, b + j / n), (u0, b + (j + 1) / n), (u1, b + (j + 1) / n), (u1, b + j / n)] if part else None)
    return rings


def engine(P, t, side, le, chord, zr, dh, yr, hi):
    s2 = t["span"] / 2; y = s2 * t["eng_y"]; Rn, Ln = t["eng_R"], t["eng_L"]
    zw = zr + (y - yr) * dh
    x_in = le(y) + Ln * 0.62; zc = zw - Rn * 1.05
    c = (x_in, side * y, zc); n = 28 if hi else 8
    outer = [(0.0, 0.93 * Rn), (0.05 * Ln, Rn), (0.3 * Ln, Rn * 1.01), (0.7 * Ln, 0.9 * Rn), (Ln, 0.72 * Rn)]
    if not hi: outer = [outer[0], outer[2], outer[4]]
    lathe(P, outer, c, n, ["white"] * (len(outer) - 1), "nacelle")
    lathe(P, [(0.0, 0.93 * Rn), (0.03 * Ln, 0.86 * Rn), (0.16 * Ln, 0.84 * Rn)], c, n, ["inlet", "inlet"])
    fan = [P.add_v((c[0] - 0.16 * Ln, c[1] + 0.84 * Rn * math.sin(2 * math.pi * j / n), c[2] + 0.84 * Rn * math.cos(2 * math.pi * j / n))) for j in range(n)]
    P.face(fan, "fan", [(0.5 + 0.5 * math.sin(2 * math.pi * j / n), PART["fan"] + 0.5 + 0.5 * math.cos(2 * math.pi * j / n)) for j in range(n)])
    if hi: lathe(P, [(0.07 * Ln, 0.01 * Rn), (0.10 * Ln, 0.13 * Rn), (0.16 * Ln, 0.24 * Rn)], c, 14, ["dark", "dark"])       # spinner
    lathe(P, [(Ln, 0.72 * Rn), (Ln * 1.0, 0.55 * Rn), (Ln * 1.12, 0.5 * Rn), (Ln * 1.3, 0.12 * Rn)], c, n, ["dark", "metal", "metal"])
    # pylon from the nacelle top to the wing underside
    pl = [((x_in - 0.25 * Ln, side * y, zc + Rn * 0.85), Ln * 0.95, 0.12, ((-1, 0, 0), (0, 1, 0))),
          ((le(y) + 0.6, side * y, zw - 0.15), chord(y) * 0.75, 0.12, ((-1, 0, 0), (0, 1, 0)))]
    loft(P, pl, 6 if hi else 3, "white", cap_tip=False)


def cyl(P, a, b, rr, n, col, caps=True):
    a, b = Vector(a), Vector(b); d = (b - a).normalized()
    u = d.orthogonal().normalized(); v = d.cross(u)
    ra = [P.add_v(a + (u * math.cos(2 * math.pi * j / n) + v * math.sin(2 * math.pi * j / n)) * rr) for j in range(n)]
    rb = [P.add_v(b + (u * math.cos(2 * math.pi * j / n) + v * math.sin(2 * math.pi * j / n)) * rr) for j in range(n)]
    for j in range(n): P.face([ra[j], ra[(j + 1) % n], rb[(j + 1) % n], rb[j]], col)
    if caps: P.face(list(reversed(ra)), col); P.face(rb, col)


def wheel(P, c, rr, w, n):
    cyl(P, (c[0], c[1] - w / 2, c[2]), (c[0], c[1] + w / 2, c[2]), rr, n, "tyre")
    cyl(P, (c[0], c[1] - w / 2 - 0.01, c[2]), (c[0], c[1] + w / 2 + 0.01, c[2]), rr * 0.55, n, "metal", caps=True)


def gear(P, t, hi):
    L, r, hc = t["L"], t["r"], t["hc"]; n = 12 if hi else 6
    wr, ww = t["wheel"]
    xn = L / 2 - t["nose_s"] * L; nr = wr * 0.62
    cyl(P, (xn, 0, nr), (xn, 0, hc - r * 0.9), 0.12 * r / 2, n, "gear")
    for s in (1, -1): P.face([P.add_v((xn + dx, s * r * 0.24, hc - r * 0.9 - dz)) for dx, dz in ((0.9, 0), (-0.9, 0), (-0.8, 0.5), (0.8, 0.5))], "white")
    for s in (1, -1): wheel(P, (xn, s * 0.32, nr), nr, 0.26, n)
    xm = L / 2 - t["main_s"] * L
    for side in (1, -1):
        y = side * t["track"] / 2
        cyl(P, (xm, y, wr), (xm, y, hc - r * 0.55), 0.13 * r / 2, n, "gear")
        if t["bogie"]:
            cyl(P, (xm - 1.0, y, wr), (xm + 1.0, y, wr), 0.12, n, "gear")
            for dx in (-0.85, 0.85):
                for s in (-1, 1): wheel(P, (xm + dx, y + s * 0.6, wr), wr, ww, n)
        else:
            for s in (-1, 1): wheel(P, (xm, y + s * 0.45, wr), wr, ww * 0.95, n)


# ---------------------------------------------------------------- assemble, shade, occlude
def build(name, t, hi):
    P = Part()
    fuselage(P, t, hi)
    for side in (1, -1):
        le, chord, zr, dh, yr = wing(P, t, side, hi)
        engine(P, t, side, le, chord, zr, dh, yr, hi)
    tail(P, t, hi)
    if hi: gear(P, t, hi)
    me = bpy.data.meshes.new(name); me.from_pydata(P.v, [], P.f); me.update(calc_edges=True)
    uvl = me.uv_layers.new(name="UVMap")
    k = 0
    for poly, uvs in zip(me.polygons, P.uv):
        for li, uv in zip(poly.loop_indices, uvs): uvl.data[li].uv = (uv[0], 1 - uv[1])   # glTF flips v back
    for poly in me.polygons: poly.use_smooth = True
    ob = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(ob)
    return ob, P


def occlusion(ob, P, t, hi):
    me = ob.data
    bm = bmesh.new(); bm.from_mesh(me)
    g = 200.0; gv = [bm.verts.new((x, y, 0)) for x, y in ((-g, -g), (g, -g), (g, g), (-g, g))]; bm.faces.new(gv)
    bm.normal_update(); tree = BVHTree.FromBMesh(bm); bm.free()
    me.calc_loop_triangles() if hasattr(me, "calc_loop_triangles") else None
    # per-face colour onto loops, ambient occlusion per vertex with a face-normal fallback
    nrays = 40 if hi else 24; reach = t["L"] * 0.2
    dirs = []
    for i in range(nrays):   # cosine-weighted hemisphere samples (z up), rotated per vertex
        u1, u2 = (i + 0.5) / nrays, (i * 0.618034) % 1
        rr, ph = math.sqrt(u1), 2 * math.pi * u2
        dirs.append(Vector((rr * math.cos(ph), rr * math.sin(ph), math.sqrt(1 - u1))))
    vn = [v.normal.copy() for v in me.vertices]
    ao = []
    for v in me.vertices:
        n = vn[v.index]
        if n.length < 1e-6: n = Vector((0, 0, 1))
        def occ(nn):
            q = nn.to_track_quat("Z", "Y"); p = v.co + nn * 0.02
            return sum(1 for d in dirs if tree.ray_cast(p, q @ d, reach)[0] is not None) / nrays
        o = occ(n)
        if o > 0.85: o = min(o, occ(-n))          # normal points into the body: look the other way
        ao.append(1 - 0.55 * o ** 1.3)
    ca = me.color_attributes.new("Col", "FLOAT_COLOR", "CORNER")
    for poly, cname in zip(me.polygons, P.c):
        base = COL[cname]
        for li in poly.loop_indices:
            a = ao[me.loops[li].vertex_index]
            ca.data[li].color = (base[0] * a, base[1] * a, base[2] * a, 1.0)
    me.color_attributes.active_color = ca
    try: me.color_attributes.render_color_index = me.color_attributes.active_color_index
    except Exception: pass


def material(name):
    m = bpy.data.materials.new(name); m.use_nodes = True
    nt = m.node_tree; bsdf = nt.nodes["Principled BSDF"]
    vc = nt.nodes.new("ShaderNodeVertexColor"); vc.layer_name = "Col"
    nt.links.new(vc.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.4
    return m


bpy.ops.wm.read_factory_settings(use_empty=True)
objs = []
for tn, t in TYPES.items():
    mat = material(tn)
    for lod in ("hi", "lo"):
        ob, P = build(f"{tn}_{lod}", t, lod == "hi")
        # make every face's normal point away from the part's centre where the loft order left it inward
        bm = bmesh.new(); bm.from_mesh(ob.data); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(ob.data); bm.free()
        occlusion(ob, P, t, lod == "hi")
        ob.data.materials.append(mat)
        objs.append(ob)
        print(f"{ob.name}: {len(ob.data.polygons)} faces, {sum(len(p.vertices) - 2 for p in ob.data.polygons)} tris")

# ---------------------------------------------------------------- export (glTF JSON with embedded buffer)
TMP = OUT[:-5] + ".glb"
kw = dict(filepath=TMP, export_format="GLB", export_yup=True, export_apply=True, export_texcoords=True, export_normals=True,
          export_materials="EXPORT", export_cameras=False, export_lights=False, export_animations=False)
try: bpy.ops.export_scene.gltf(**kw, export_vertex_color="ACTIVE")
except TypeError: bpy.ops.export_scene.gltf(**kw, export_colors=True)
raw = open(TMP, "rb").read(); os.remove(TMP)
off, doc, binc = 12, None, b""
while off < len(raw):
    ln, kind = struct.unpack_from("<II", raw, off); chunk = raw[off + 8: off + 8 + ln]; off += 8 + ln
    if kind == 0x4E4F534A: doc = json.loads(chunk.decode("utf-8"))
    elif kind == 0x004E4942: binc = chunk
doc["buffers"][0]["uri"] = "data:application/octet-stream;base64," + base64.b64encode(binc).decode("ascii")
doc.setdefault("asset", {})["extras"] = {"note": "generic airliners for the SFO sim, no markings", "types": {k: {kk: v[kk] for kk in ("L", "span", "r", "hc")} for k, v in TYPES.items()}}
json.dump(doc, open(OUT, "w"), separators=(",", ":"))
attrs = [list(p["attributes"].keys()) for m in doc["meshes"] for p in m["primitives"]]
print("exported", OUT, os.path.getsize(OUT) // 1024, "KB", attrs)
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(HERE, "airliners.blend"))

# ---------------------------------------------------------------- preview renders
if PREVIEW:
    os.makedirs(PREVIEW, exist_ok=True)
    sc = bpy.context.scene; sc.render.engine = "BLENDER_EEVEE_NEXT" if "BLENDER_EEVEE_NEXT" in [e.identifier for e in bpy.types.RenderSettings.bl_rna.properties["engine"].enum_items] else "BLENDER_EEVEE"
    w = bpy.data.worlds.new("w"); sc.world = w; w.use_nodes = True; w.node_tree.nodes["Background"].inputs["Color"].default_value = (0.55, 0.65, 0.8, 1); w.node_tree.nodes["Background"].inputs["Strength"].default_value = 1.0
    bpy.ops.mesh.primitive_plane_add(size=400); gp = bpy.context.object; gm = bpy.data.materials.new("g"); gm.diffuse_color = (0.4, 0.4, 0.4, 1); gp.data.materials.append(gm)
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN")); sc.collection.objects.link(sun); sun.data.energy = 3; sun.rotation_euler = (R(50), R(10), R(30))
    sc.render.resolution_x, sc.render.resolution_y = 1200, 700; sc.render.image_settings.file_format = "PNG"
    for o in objs: o.hide_render = True
    for name, loc, look in (("narrow_hi", (28, -24, 9), (0, 0, 3)), ("wide_hi", (46, -40, 14), (0, 0, 5)), ("narrow_lo", (28, -24, 9), (0, 0, 3)), ("narrow_hi_front", (30, 8, 4), (0, 0, 3.5))):
        ob = bpy.data.objects[name.replace("_front", "")]
        for o in objs: o.hide_render = o is not ob
        cam = bpy.data.objects.new("cam_" + name, bpy.data.cameras.new("cam_" + name)); sc.collection.objects.link(cam)
        cam.location = loc; d = Vector(look) - Vector(loc); cam.rotation_euler = d.to_track_quat("-Z", "Y").to_euler(); cam.data.lens = 35
        sc.camera = cam; sc.render.filepath = os.path.join(PREVIEW, name + ".png"); bpy.ops.render.render(write_still=True)
    print("previews in", PREVIEW)
