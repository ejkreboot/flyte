"""
Control columns and wheels: a "ram's horn" wheel in black leather with pale contrast stitching, on a black
rectangular post that comes up from the floor ahead of the seat.

Nodes (the sim moves them): yoke_col_L / yoke_col_R have their origin on the floor pivot, the post rising along
their local +Y (the node carries the rake), and pitch about X; their children yoke_wheel_L / yoke_wheel_R have
their origin on the hub centre (YOKE_HUB and its mirror), lie in their local XY plane with local +Z aft at the
pilot, and roll about local Z. They carry no second UV set.

The two wheels are mirror images: the trim / disconnect pod is on the OUTBOARD horn of each, the small
push-button pod on the inboard horn. Wheel tables below are in centimetres as (o, y, z): o = outboard of the hub
centre, y = up the wheel plane, z = aft of the hub ring's face; `side` is -1 for the captain's wheel and +1 for
the first officer's. The hub disc is left blank, and the pod legends are plain white marks (label decals
cannot follow a moving part). The sim (cockpit.js yokeLegends) swaps each mark for its lettering, finding the marks as the
four-vertex islands of the wheel's knob_white mesh and naming them by their (o, y) below, and embosses the hub: keep the
marks as single quads in knob_white, and update MARKS there if one moves.
"""
from .core import *
from .shape import *
import numpy as np

MATDEF.setdefault("yoke_stitch", (0xb9bcc0, 0.7, 0))    # contrast stitching

W_TILT = 16.0                 # the wheel plane leans back with the panel
PIVOT_Y = -1.06               # floor pivot of the column
RAKE = 4.05                   # the post leans top-forward
POST_W, POST_D = 0.080, 0.046
POST_AFT = lambda y: -0.672 + 0.0708 * (-0.55 - y)       # sim z of the post's aft face at height y (measured on the photo)
PIVOT_Z = POST_AFT(PIVOT_Y) - POST_D / 2
CM = 0.01
A, F = -1.2, -4.0             # aft and forward faces of the leather bar (cm)
HUB_HW, HUB_BOT, HUB_RC, HUB_TP = 0.060, 0.076, 0.020, 0.006   # hub housing: half-width, chin depth below the centre, chin corner radius, taper of the sides

# The leather is a strap lofted through stations (Lo, Ly, Ro, Ry, zL, zR, rL, rR): L = its outer edge (the stitched
# hem: tight radius rL), R = its inner edge (soft roll rR), zL / zR = height of the aft face at the two edges.
OUT = [  # hub -> bar -> corner -> neck -> the head that curls inboard over the neck
    (3.5, -6.95, 3.5, -3.95, A, A, .35, 1.1), (9.5, -6.95, 9.5, -3.95, A, A, .35, 1.1), (14.5, -6.95, 14.5, -3.95, A, A, .35, 1.1),
    (16.7, -6.95, 16.3, -3.95, A, A, .35, 1.0), (18.1, -6.57, 16.75, -3.85, A, A - .1, .35, .9), (19.12, -5.55, 17.0, -3.65, A, A - .2, .35, .9),
    (19.5, -4.15, 17.1, -3.3, A, A - .3, .35, .8), (19.5, -2.0, 17.1, -2.0, A, A - .4, .35, .8), (19.5, 0.2, 17.1, 0.0, A, A - .4, .35, .8),
    (19.5, 1.6, 17.0, 1.2, A, A - .2, .4, .6), (19.5, 3.0, 16.6, 1.9, A - .1, A + .2, .5, .35), (19.4, 5.0, 15.6, 2.4, A - .3, A + .3, .6, .35),
    (19.1, 7.3, 14.4, 3.05, A - .5, A + .3, .7, .35), (18.5, 9.0, 13.4, 3.6, A - .8, A + .4, .7, .35), (17.3, 9.7, 12.5, 4.15, A - .8, A + .4, .7, .35),
    (15.5, 9.75, 11.6, 4.7, A - .8, A + .4, .7, .35), (13.6, 9.6, 10.7, 5.3, A - .7, A + .4, .7, .35), (11.8, 9.25, 9.9, 5.9, A - .6, A + .3, .6, .35),
    (10.4, 8.75, 9.3, 6.6, A - .5, A + .2, .5, .35), (9.5, 8.2, 8.95, 7.2, A - .6, A, .4, .35), (9.05, 7.85, 8.9, 7.55, A - 1.0, A - .8, .2, .2)]
INB = [  # hub -> bar -> corner -> neck -> the grip with its thumb lobe pointing at the hub
    (-3.5, -6.95, -3.5, -3.95, A, A, .35, 1.1), (-9.0, -6.95, -9.0, -3.95, A, A, .35, 1.1), (-12.8, -6.95, -13.0, -3.95, A, A, .35, 1.1),
    (-14.5, -6.95, -14.3, -3.95, A, A, .35, 1.0), (-15.8, -6.6, -14.7, -3.85, A, A - .1, .35, .9), (-16.75, -5.65, -14.9, -3.65, A, A - .2, .35, .9),
    (-17.1, -4.35, -15.0, -3.3, A, A - .3, .35, .8), (-17.1, -2.2, -15.0, -2.2, A, A - .4, .35, .8), (-17.1, -0.4, -15.0, -0.3, A, A - .4, .35, .8),
    (-17.15, 1.0, -14.75, 1.0, A, A - .4, .4, .8), (-17.2, 2.3, -13.7, 2.2, A - .1, A - .4, .5, .8), (-17.25, 3.5, -12.6, 3.2, A - .2, A - .4, .6, .8),
    (-17.3, 4.7, -11.6, 4.3, A - .3, A - .4, .7, .8), (-17.3, 5.8, -10.95, 5.4, A - .3, A - .4, .7, .6), (-17.3, 6.8, -10.8, 6.2, A - .3, A - .4, .7, .4),
    (-17.25, 7.7, -11.5, 6.95, A - .3, A - .3, .7, .4), (-17.2, 8.6, -12.4, 7.6, A - .3, A - .3, .7, .4), (-17.05, 9.4, -12.85, 8.5, A - .3, A - .3, .7, .4),
    (-16.5, 9.85, -12.95, 9.45, A - .4, A - .4, .5, .4), (-15.9, 9.95, -13.6, 9.75, A - 1.0, A - 1.0, .3, .3)]
# the hem's outer stitch row: along the bar's lower edge, round the corner, up the neck and across to the tip of the horn
HEM_OUT = [(6.4, -6.55), (11, -6.55), (15, -6.55), (16.7, -6.55), (17.9, -6.23), (18.78, -5.35), (19.1, -4.15), (19.1, -1.5), (19.1, 0.7), (18.98, 1.65), (18.5, 2.2),
           (17.6, 2.5), (16.63, 2.79), (14.43, 3.94), (12.23, 5.24), (10.23, 6.64), (9.6, 7.45)]
HEM_INB = [(-6.4, -6.55), (-10, -6.55), (-13, -6.55), (-14.5, -6.55), (-15.6, -6.26), (-16.4, -5.45), (-16.7, -4.35), (-16.7, -2.0), (-16.7, 0.3), (-16.6, 1.1),
           (-16.3, 1.65), (-15.5, 2.65), (-14.4, 3.45), (-13.3, 4.15), (-12.5, 4.95), (-11.9, 5.75), (-11.45, 6.3)]
EDGE_OUT = [(9.45, 7.75), (9.8, 8.05), (10.55, 8.45), (11.9, 8.95), (13.3, 9.3)]       # single rows back from the tips along the upper edges
EDGE_INB = [(-11.3, 6.35), (-11.75, 6.85), (-12.6, 7.45), (-13.05, 8.1)]
TRIM_POD = [(13.5, 9.6, 0.7), (17.6, 9.75, 1.0), (18.7, 9.0, 1.0), (19.4, 6.5, 2.0), (19.5, 3.0, 0.9), (18.5, 2.4, 0.8), (17.2, 3.7, 1.0), (15.0, 6.4, 2.5), (13.8, 8.3, 0.8)]
PUSH_POD = [(-13.0, 9.6, 0.7), (-17.1, 9.8, 0.7), (-17.1, 6.2, 0.7), (-13.4, 5.9, 0.7)]
GUSSET = [(18.6, 1.2, 0.3), (13.9, 1.2, 0.4), (13.5, 1.6, 0.3), (13.5, 3.9, 0.2), (16.6, 2.3, 0.2), (18.6, 1.7, 0.2)]   # web under the head, between it and the neck

def fillet(pts, n=4):
    """Closed outline from corner points (x, y, r): every corner rounded to about radius r."""
    out = []; m = len(pts)
    for i in range(m):
        p, a, c, r = Vector(pts[i][:2]), Vector(pts[i - 1][:2]), Vector(pts[(i + 1) % m][:2]), pts[i][2]
        d1, d2 = a - p, c - p
        tl = min(r / max(math.tan(d1.angle(d2) / 2), 1e-3), d1.length * 0.48, d2.length * 0.48)
        s, e = p + d1.normalized() * tl, p + d2.normalized() * tl
        for k in range(n + 1):
            t = k / n; q = (1 - t) ** 2 * s + 2 * (1 - t) * t * p + t * t * e; out.append((q.x, q.y))
    return out
def xf(b, M): bmesh.ops.transform(b, matrix=M, verts=b.verts[:]); return b

def pad(poly, z_aft, z_fwd, bev=0.005, seg=2, bev_fwd=0.003):
    """Slab with outline `poly` between two z planes, its outline rounded (the hidden forward one only chamfered);
    the aft face gets a thin border ring so the rounding does not shade across it."""
    b = g_prism(poly, z_aft - z_fwd, Matrix.Translation((0, 0, z_aft)))
    def cap(up): b.normal_update(); return [f for f in b.faces if f.normal.z * up > 0.99 and len(f.verts) > 4]
    bmesh.ops.bevel(b, geom=list(cap(1)[0].edges), offset=bev, segments=seg, profile=0.5, affect="EDGES", clamp_overlap=True)
    if bev_fwd: bmesh.ops.bevel(b, geom=list(cap(-1)[0].edges), offset=bev_fwd, segments=1, profile=0.5, affect="EDGES", clamp_overlap=True)
    bmesh.ops.inset_region(b, faces=cap(1), thickness=0.0012, use_even_offset=True)
    return b

def lathe(prof, n=32, caps=(False, False)):
    """Revolves a profile [(r, z), ...] about local Z."""
    b = tbm(); rings = [[b.verts.new((r * math.cos(2 * math.pi * k / n), r * math.sin(2 * math.pi * k / n), z)) for k in range(n)] for r, z in prof]
    for r0, r1 in zip(rings, rings[1:]):
        for j in range(n): b.faces.new((r0[j], r0[(j + 1) % n], r1[(j + 1) % n], r1[j]))
    if caps[0]: b.faces.new(list(reversed(rings[0])))
    if caps[1]: b.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(b, faces=b.faces[:])
    return b

def shield(d=0.0, n=20, nc=4):
    """Outline of the hub housing inset by d: half-round top about the hub centre, sides closing in a little toward a flat chin with rounded corners."""
    r, c, yb = HUB_HW - d, max(HUB_RC - d, 0.003), -(HUB_BOT - d); w = r - HUB_TP
    pts = [(r * math.cos(math.pi * k / n), r * math.sin(math.pi * k / n)) for k in range(n + 1)]
    pts += [(-w + c - c * math.cos(a), yb + c - c * math.sin(a)) for a in [math.pi / 2 * k / nc for k in range(nc + 1)]]
    pts += [(w - c + c * math.sin(a), yb + c - c * math.cos(a)) for a in [math.pi / 2 * k / nc for k in range(nc + 1)]]
    return pts

def stitches(path, nrm, pitch=0.0054, ln=0.0034, w=0.0012, h=0.0004):
    """A row of stitches along a polyline lying on a surface: short flat strips standing h proud of it.
    nrm = the surface normal (one vector, or one per point)."""
    b = tbm(); P = [Vector(p) for p in path]; acc = pitch / 2
    for i in range(len(P) - 1):
        d = P[i + 1] - P[i]; L = d.length
        if L < 1e-7: continue
        t = d / L; n = (nrm[i] if isinstance(nrm, list) else nrm).normalized(); s = n.cross(t).normalized()
        while acc < L:
            c = P[i] + t * acc + n * h; a0, a1 = c - t * ln / 2, c + t * ln / 2
            b.faces.new([b.verts.new(q) for q in (a0 - s * w / 2, a1 - s * w / 2, a1 + s * w / 2, a0 + s * w / 2)])
            acc += pitch
        acc -= L
    return b
def offset(row, d):
    """2D polyline moved d to the left of its direction of travel."""
    out = []
    for i, p in enumerate(row):
        t = (Vector(row[min(i + 1, len(row) - 1)]) - Vector(row[max(i - 1, 0)])).normalized()
        out.append((p[0] - t.y * d, p[1] + t.x * d))
    return out

class Ribbon:
    """The leather strap of one side of the wheel, lofted through the stations of OUT or INB (splined)."""
    ARC_L = [(1 - math.cos(R(a)), 1 - math.sin(R(a))) for a in (0, 45, 90)]         # edge rounding: (inset, drop) in radii
    ARC_R = [(1 - math.cos(R(a)), 1 - math.sin(R(a))) for a in (0, 30, 60, 90)]
    def __init__(self, keys, side, per=2, crown=0.008):
        K = np.array(keys, float); n = len(K); g = lambda i: K[max(0, min(n - 1, i))]
        self.st = [cr(g(i - 1), g(i), g(i + 1), g(i + 2), k / per) for i in range(n - 1) for k in range(per)] + [K[-1]]
        self.side, self.crown = side, crown
        # samples of the aft surface and their normals, for laying stitches and pods on it
        self.G = np.array([[self.pt(s, t * self.sect(s)[2]) for t in np.linspace(0, 1, 25)] for s in self.st])
        N = np.cross(np.gradient(self.G, axis=1), np.gradient(self.G, axis=0)); N /= np.linalg.norm(N, axis=2, keepdims=True)
        N[N[..., 2] < 0] *= -1; self.N = N
    def sect(self, s):
        L, d = s[0:2], s[2:4] - s[0:2]; W = float(np.linalg.norm(d))
        return L, d / W, W, s[4], s[5], min(s[6], 0.45 * W), min(s[7], 0.45 * W)
    def pt(self, s, d):
        """Point of the aft surface at station s, d along the rung from its L edge."""
        L, u, W, zL, zR, rL, rR = self.sect(s); t = d / W
        z = zL + (zR - zL) * t + min(self.crown * W * W, 0.3) * 4 * t * (1 - t)     # the wide heads are puffed more than the bar
        if d < rL: z -= rL - math.sqrt(max(rL * rL - (rL - d) ** 2, 0.0))
        if W - d < rR: z -= rR - math.sqrt(max(rR * rR - (rR - W + d) ** 2, 0.0))
        return (L[0] + u[0] * d, L[1] + u[1] * d, z)
    def mesh(self):
        rings = []
        for s in self.st:
            L, u, W, zL, zR, rL, rR = self.sect(s); c = min(0.4, 0.3 * W); m = W - rL - rR
            ds = [rL * a for a, _ in self.ARC_L] + [rL + m / 3, rL + 2 * m / 3] + [W - rR * a for a, _ in reversed(self.ARC_R)]
            ring = [(L[0] + u[0] * c, L[1] + u[1] * c, F), (L[0], L[1], F + c)] + [self.pt(s, d) for d in ds]
            ring += [(L[0] + u[0] * W, L[1] + u[1] * W, F + c), (L[0] + u[0] * (W - c), L[1] + u[1] * (W - c), F)]
            rings.append([(self.side * o * CM, y * CM, z * CM) for o, y, z in ring])
        return g_loft(rings)
    def drape(self, pts):
        """-> (points, normals) in the wheel frame of the 2D points (o, y) laid on the aft surface."""
        G, N = self.G.reshape(-1, 3), self.N.reshape(-1, 3); P, Q = [], []
        for o, y in pts:
            k = int(np.argmin((G[:, 0] - o) ** 2 + (G[:, 1] - y) ** 2)); g, n = G[k], N[k]
            z = g[2] - (n[0] * (o - g[0]) + n[1] * (y - g[1])) / n[2] if n[2] > 0.4 else g[2]
            P.append(Vector((self.side * o * CM, y * CM, z * CM))); Q.append(Vector((self.side * n[0], n[1], n[2])))
        return P, Q
    def frame(self, o, y, tilt=0.0):
        """Frame lying on the aft surface at (o, y): x along the wheel's x, z out of the leather; tilt leans it back."""
        (p,), (n,) = self.drape([(o, y)]); X = Vector((1, 0, 0)); X = (X - n * X.dot(n)).normalized()
        M = Matrix((X, n.cross(X), n)).transposed().to_4x4(); M.translation = p
        return M @ Matrix.Rotation(R(-tilt), 4, "X")

def wheel(wh, side):
    cm = lambda pts, o0=0.0, y0=0.0: [(side * (o - o0) * CM, (y - y0) * CM) + tuple(v * CM for v in r) for o, y, *r in pts]
    # ---- leather: bar, necks and horns, hemmed with two rows of stitches
    out, inb = Ribbon(OUT, side), Ribbon(INB, side)
    for rb, hem, d, edge in ((out, HEM_OUT, 0.45, EDGE_OUT), (inb, HEM_INB, -0.45, EDGE_INB)):
        wh.add(rb.mesh(), "yoke_leather")
        row, edge = [[(p.x, p.y) for p in smooth([(o, y, 0) for o, y in r], 4)] for r in (hem, edge)]
        for r in (row, offset(row, d), edge): wh.add(stitches(*rb.drape(r)), "yoke_stitch")
    wh.add(pad(fillet(cm(GUSSET), 3), (A - 0.7) * CM, F * CM, bev=0.002, bev_fwd=0), "yoke_leather")

    # ---- hub housing: leather, rolled back from the ring to a stitched seam, then straight walls
    wh.add(g_loft([[(x, y, z) for x, y in shield(d)] for z, d in ((-0.002, 0.0125), (-0.0035, 0.008), (-0.006, 0.004), (-0.009, 0.0013), (-0.0125, 0.0), (-0.058, 0.0))]), "yoke_leather")
    seam = [(HUB_HW - 0.001, -0.047)] + shield(0.001)[:21] + [(-(HUB_HW - 0.001), -0.047)]
    nrm = [Vector((1, 0, 0))] + [Vector((x, y, 0)).normalized() for x, y in seam[1:-1]] + [Vector((-1, 0, 0))]
    wh.add(stitches([(x, y, -0.0125) for x, y in seam], [o * 0.95 + Vector((0, 0, 0.3)) for o in nrm]), "yoke_stitch")
    # chrome ring round a blank, slightly domed dark disc
    wh.add(lathe([(0.0366, -0.003), (0.0372, 0.0008), (0.0384, 0.0016), (0.0432, 0.0016), (0.0445, 0.0006), (0.0448, -0.003)], 32), "chrome")
    wh.add(lathe([(0.0372, 0.0), (0.0345, 0.0012), (0.024, 0.0022), (0.011, 0.0027)], 32, (False, True)), "knob_black")

    # ---- pods: black plates let into the heads of the horns
    def pod(rb, poly, o0, y0, proud, thick, tilt=0.0):
        M = rb.frame(o0, y0, tilt)
        wh.add(xf(pad(fillet(cm(poly, o0, y0), 3), proud, -thick, bev=0.003, bev_fwd=0), M), "black_plastic")
        return lambda o, y, z=0.0, rz=0.0: M @ M_at(side * (o - o0) * CM, (y - y0) * CM, proud + z, rz=side * R(rz))
    def legend(at, marks):                                 # legends as plain white marks
        for o, y, w, rz in marks: wh.add(g_quad(w * CM, 0.0022, at(o, y, 0.0003, rz)), "knob_white")
    # outboard: the split pitch-trim switch (two caps side by side, level with each other: both halves must be pushed
    # together), a small button, the red disconnect button in its collar
    at = pod(out, TRIM_POD, 16.8, 6.5, 0.0035, 0.012)
    for o in (17.3, 15.85):
        wh.add(g_box(0.0130, 0.0135, 0.011, at(o, 8.4, 0.004) @ Matrix.Rotation(R(-14), 4, "X"), bev=0.002, seg=1), "key_cap")
    wh.add(g_cyl(0.0040, 0.0036, 0.005, at(18.55, 9.0, 0.002), seg=10), "knob_black")
    wh.add(g_cyl(0.0088, 0.0080, 0.003, at(17.7, 5.0, 0.001), seg=18), "knob_black")
    wh.add(g_cyl(0.0056, 0.0050, 0.006, at(17.7, 5.0, 0.004), seg=18, bev=0.0012), "switch_red")
    legend(at, ((15.75, 9.4, 0.8, 0), (14.75, 9.4, 0.45, 0), (17.35, 7.25, 0.8, 0), (16.25, 7.25, 0.45, 0), (18.95, 4.9, 0.85, 80), (18.0, 3.55, 0.8, -15)))
    # push-to-talk rocker and its legends on the web under the head
    wh.add(g_box(0.008, 0.016, 0.012, M_at(side * 0.1295, 0.027, (A - 0.9) * CM, rz=side * R(-12)), bev=0.002, seg=1), "knob_black")
    for o, y, w in ((15.3, 1.95, 0.5), (14.8, 1.55, 0.7)): wh.add(g_quad(w * CM, 0.002, M_at(side * o * CM, y * CM, (A - 0.7) * CM + 0.0003, rz=side * R(-8))), "knob_white")
    # inboard: one push-button
    at = pod(inb, PUSH_POD, -15.1, 7.9, 0.004, 0.012, 6.0)
    wh.add(g_cyl(0.0078, 0.0072, 0.003, at(-14.95, 8.25, 0.001), seg=18), "knob_black")
    wh.add(g_cyl(0.0052, 0.0048, 0.005, at(-14.95, 8.25, 0.004), seg=14, bev=0.001), "knob_white")
    legend(at, ((-14.95, 9.25, 0.8, 0), (-14.95, 7.05, 1.1, 0)))

def column(col, side, W, top):
    """The post (up local +Y to `top`), the drum that carries the wheel (W = the wheel's frame in the column's),
    and the floor boot. (The hand microphone is cabin.py's mic_L / mic_R, which ride on the column.)"""
    col.add(g_box(POST_W, top + 0.04, POST_D, Matrix.Translation((0, (top - 0.04) / 2, 0)), bev=0.008, seg=2), "post_charcoal")
    # the drum is nearer level than the wheel's axis: its top shows above the housing
    col.add(xf(lathe([(0.060, -0.030), (0.060, -0.118), (0.054, -0.124)], 28, (False, True)), W @ Matrix.Rotation(R(5), 4, "X")), "rubber")
    col.add(g_box(0.14, 0.08, 0.12, Matrix.Translation((0, 0, 0.004)), bev=0.025, seg=2), "rubber")

def build():
    for side, tag in ((-1, "L"), (1, "R")):
        hub = YOKE_HUB if side < 0 else mirror(YOKE_HUB)
        piv = Vector((hub.x, PIVOT_Y, PIVOT_Z))
        hl = Matrix.Rotation(R(RAKE), 4, "X") @ (hub - piv)          # the hub in the column's (raked) frame
        col = part("yoke_col_" + tag, loc=tuple(piv), rot=(R(-RAKE), 0, 0))
        wh = part("yoke_wheel_" + tag, loc=tuple(hl), rot=(R(RAKE - W_TILT), 0, 0), parent=col)
        column(col, side, Matrix.Translation(hl) @ Matrix.Rotation(R(RAKE - W_TILT), 4, "X"), hl.y - 0.012)
        wheel(wh, side)
