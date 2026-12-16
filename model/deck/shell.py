"""
Shell: the windshield frame (padded centre post, padded corner posts with their feet on the horns, header trim),
the stowed sun visors and their clips, side-window frames and sills, the side walls down to the floor with the tan
fairing round the ends of the panel wings, the nose closure under the hood, the ceiling liner, the captain's HUD
combiner, and the window panes for the sim's glare layer.
Authored in half-widths (u, y, z) from the centreline and placed with sx(side, p), so both sides are mirror images.
"""
from .core import *
from .shape import *

MATDEF.setdefault("shell_hud_glass", (0x5d5563, 0.06, 0))     # combiner plate; made see-through in hud()
MATDEF.setdefault("shell_hud_edge", (0x7d8a8c, 0.15, 0))      # its ground edge

HDR_UP = 0.008                      # the header trim's lower edge sits this far above header(u); the stowed visors hang below it
SW_AFT = 0.45                       # aft edge of the side window
YK, YM, YF = -0.44, -0.64, -1.12    # wall heights: knee (where the lean from the sill ends), tan/dark split, floor
WALL_T = 0.03                       # wall and liner thickness (outward)
LIN_U = 0.352                       # inner edge of the ceiling liner, a hair inside the overhead's footprint
COLLAR_X = 0.345                    # the dark face of a panel wing ends here (from its hinge); outboard the tan fairing covers it
Y = Vector((0, 1, 0))

def lerp(a, b, t): return a + (b - a) * t
def sstep(t): t = min(1.0, max(0.0, t)); return t * t * (3 - 2 * t)
def at_z(tab, z):
    """(u, y) of a (u, y, z) polyline at z, clamped to its ends."""
    if z <= tab[0][2]: return tab[0][0], tab[0][1]
    for a, b in zip(tab, tab[1:]):
        if z <= b[2]:
            t = (z - a[2]) / (b[2] - a[2]); return lerp(a[0], b[0], t), lerp(a[1], b[1], t)
    return tab[-1][0], tab[-1][1]
_SILL = [tuple(p) for p in smooth(SILL, 6)]
def sill(z):                        # sill line; forward of the post it carries on straight (buried in the horn)
    if z < SILL[0][2]:
        k = (z - SILL[0][2]) / (SILL[1][2] - SILL[0][2])
        return Vector((lerp(SILL[0][0], SILL[1][0], k), lerp(SILL[0][1], SILL[1][1], k), z))
    u, y = at_z(_SILL, z); return Vector((u, y, z))
def stop(z): u, y = at_z(SIDE_TOP, z); return Vector((u, y, z))      # top of the side window
def ovh_y(z): return interp([(OVH_A[1], OVH_A[0]), (OVH_K[1], OVH_K[0]), (OVH_B[1], OVH_B[0])], z)   # overhead underside
def hdr(u): h = header(u); h.y += HDR_UP; return h

# window surfaces: s runs along the opening, t from its lower edge (0) to its upper edge (1)
def ws_pt(s, t):                    # windshield: s from the centreline (0) to the corner post (1)
    ub = s * POST_B.x
    return Vector((ub, ws_y(ub), ws_z(ub))).lerp(hdr(s * POST_T.x), t)
def sw_pt(s, t):                    # side window: s from the corner post (0) aft to SW_AFT (1)
    return sill(lerp(POST_B.z, SW_AFT, s)).lerp(stop(lerp(POST_T.z, SW_AFT, s)), t)
def s_normal(f, s, t, e=0.01):      # unit normal of a window surface, pointing into the cabin
    n = (f(s + e, t) - f(s - e, t)).cross(f(s, t + e) - f(s, t - e)).normalized()
    return n if n.dot(Vector((0.2, 0.0, 0.0)) - f(s, t)) > 0 else -n
def lifted(f, s, t, d): return f(s, t) + s_normal(f, min(max(s, 0.02), 0.98), min(max(t, 0.02), 0.98)) * d

def tube(side, path, prof, W, cap=True):
    """Sweeps a profile along a (u, y, z) path: profile x runs along W (made square to the path), profile y along path x W.
    prof may be a function of the station index, for parts that flare."""
    P = [Vector(p) for p in path]; W = Vector(W); rings = []
    for k, p in enumerate(P):
        t = (P[min(k + 1, len(P) - 1)] - P[max(k - 1, 0)]).normalized()
        A = (W - t * t.dot(W)).normalized(); B = t.cross(A)
        rings.append([sx(side, p + A * a + B * c) for a, c in (prof(k) if callable(prof) else prof)])
    return g_loft(rings, cap)
def uloft(side, rings, cap=True): return g_loft([[sx(side, p) for p in r] for r in rings], cap)
def scaled(prof, k): return [(a * k, c * k) for a, c in prof]
def bez(s, p, e, n=4):
    """2D curve from s to e, pulled toward the corner p."""
    s, p, e = Vector(s), Vector(p), Vector(e)
    return [tuple((1 - t) ** 2 * s + 2 * (1 - t) * t * p + t * t * e) for t in [k / n for k in range(n + 1)]]
def arc(a, p, c, r, n=4):
    """Rounds the corner at p of the 2D outline a-p-c: the arc's points."""
    a, p, c = Vector(a), Vector(p), Vector(c); d1, d2 = a - p, c - p
    return bez(p + d1.normalized() * min(r, d1.length * 0.48), p, p + d2.normalized() * min(r, d2.length * 0.48), n)

def gasket(side, f, sb, st, tr, size, rad, lift, fw=0.035, n=4):
    """Window seal with rounded corners: a flat ring on the surface f round the opening that spans s = sb[0]..sb[1] along
    its lower edge, st[0]..st[1] along its upper edge and t = tr[0]..tr[1]. size = the opening in metres (for round corners)."""
    w, h = size
    inner = [(x / w, y / h) for x, y in prof_rrect(w, h, rad, n, w / 2, h / 2)]
    outer = [(x / w, y / h) for x, y in prof_rrect(w + 2 * fw, h + 2 * fw, 0.012, n, w / 2, h / 2)]
    def P(ab, d):
        a, b = ab; t = lerp(tr[0], tr[1], b)
        return sx(side, lifted(f, lerp(lerp(sb[0], st[0], b), lerp(sb[1], st[1], b), a), t, d))
    rings = [[P(i, lift[1]), P(o, lift[1]), P(o, lift[0]), P(i, lift[0])] for i, o in zip(inner, outer)]
    b = g_loft(rings + [rings[0]], cap=False)
    bmesh.ops.remove_doubles(b, verts=b.verts[:], dist=1e-5); bmesh.ops.recalc_face_normals(b, faces=b.faces[:])
    return b

# ================================================================ corner posts
# A post is a pad lying on the two glass surfaces where they meet. a = metres along the glass from the corner line
# POST_B..POST_T (negative: across the windshield, positive: aft along the side window), t = height (0 base, 1 header).
POST_H = POST_T.y - POST_B.y
def _along(f, s0, s1, t, a):        # the s at which f(s, t) is a (plan distance) from f(s0, t), searching toward s1
    o = f(s0, t); lo, hi = s0, s1
    for _ in range(24):
        m = (lo + hi) / 2; d = f(m, t) - o
        if math.hypot(d.x, d.z) < a: lo = m
        else: hi = m
    return lo
def post_surf(a, t):
    """-> (point on the glass, unit normal into the cabin). Below the base (t < 0) the post drops straight down past the horn's end."""
    tt = max(t, 0.0); drop = Y * (min(t, 0.0) * POST_H); tn = min(max(tt, 0.03), 0.97)
    nw, ns = s_normal(ws_pt, 0.97, tn), s_normal(sw_pt, 0.03, tn)
    n = nw.lerp(ns, sstep((a + 0.022) / 0.044)).normalized()       # turns smoothly round the corner, so the pad's face does not fold
    if a < 0: return ws_pt(_along(ws_pt, 1.0, 0.4, tt, -a), tt) + drop, n
    return sw_pt(_along(sw_pt, 0.0, 0.5, tt, a), tt) + drop, n
# inboard edge of the pad: a short rounded boot on the hood at the base, slim above mid-height. Below the base the
# footprint stays the same, so the boot's skirt drops straight into the hood.
_PA0 = [(-0.25, -0.125), (0.0, -0.125), (0.02, -0.110), (0.04, -0.097), (0.08, -0.072), (0.115, -0.058), (0.20, -0.046), (0.33, -0.032), (0.50, -0.020),
        (0.62, -0.016), (0.92, -0.016), (1.0, -0.030), (1.08, -0.038)]
# aft edge: it must stay aft of the side-window seal's forward edge (see windows()), or daylight shows between them
_PA1 = [(-0.25, 0.070), (0.0, 0.070), (0.12, 0.054), (0.30, 0.046), (0.85, 0.046), (1.0, 0.064), (1.08, 0.070)]
_PDP = [(-0.25, 0.046), (0.0, 0.046), (0.2, 0.036), (0.85, 0.036), (1.0, 0.046), (1.08, 0.046)]
def _round(x): x = min(1.0, max(0.0, x)); return math.sqrt(1 - (1 - x) ** 2)
def post_ring(t):
    a0, a1, dep = interp(_PA0, t), interp(_PA1, t), interp(_PDP, t)
    ac, ae = max(a0 + 0.03, -0.03), a1 - 0.03                        # the pad is full depth between these
    cap = 0.020 + 1.2 * max(0.0, t) * POST_H                         # the boot is low where it lies on the hood
    front = [lerp(a0, ac, x) for x in (0, 0.1, 0.3, 0.6, 1.0)] + [(ac + ae) / 2] + [lerp(a1, ae, x) for x in (1.0, 0.6, 0.3, 0.1, 0)]
    ring = []
    for a in front:
        d = dep * _round(min((a - a0) / (ac - a0), (a1 - a) / (a1 - ae)))
        if a < -0.006: d = min(d, cap * _round((a - a0) / 0.045))   # and rounds off to nothing at its tip
        P, n = post_surf(a, t); ring.append(P + n * d)
    for a, d in ((a1, -0.014), ((a0 + a1) / 2, -0.022), (a0, -0.014)):      # back, outside the glass line
        P, n = post_surf(a, t); ring.append(P + n * d)
    return ring
SEAL_W = 0.012                      # the glass seal shows this far beyond the pad's inboard edge
# stations: the post ends just below its base, inside the sill roll and the horn's end (the tan wall runs on beneath it)
PT = (-0.07, -0.02, 0.0, 0.02, 0.04, 0.08, 0.115, 0.20, 0.33, 0.50, 0.70, 0.88, 1.0, 1.07)
def corner_post(side):
    S.add(uloft(side, [post_ring(t) for t in PT]), "post_charcoal")
    # glass seal beside the pad, on the windshield; it runs out under the pad's edge where the boot begins
    def seal(t):
        k = sstep((t - 0.02) / 0.12); a = interp(_PA0, t); w = lerp(-0.004, SEAL_W, k); up = lerp(-0.002, 0.003, k)   # width and height both die away into the boot
        (P0, n0), (P1, n1) = post_surf(a - w, t), post_surf(a + 0.012, t)
        return [P0 + n0 * up, P1 + n1 * up, P1 - n1 * 0.008, P0 - n0 * 0.008]
    S.add(uloft(side, [seal(t) for t in (0.02, 0.04, 0.06, 0.08, 0.10, 0.14) + PT[7:]]), "rubber")

# ================================================================ header trim, visors, centre post
def beam_frame(u):
    """Header station u: lower edge H, horizontal direction e into the cabin, height h of the trim's visible face, and
    the face's upper edge L (where the liner starts)."""
    H = hdr(u); g = H - ws_pt(min(u / POST_T.x, 1.0), 0.0); e = Vector((g.x, 0, g.z)).normalized()
    h = 0.017 + 0.034 * min(1.0, max(0.0, (u - 0.55) / 0.19))        # deepens toward the post top
    return H, e, h, H + e * 0.03 + Y * h
def header_beam(side):
    rings = []
    for u in (0.0, 0.12, 0.24, 0.33, 0.37, 0.44, 0.51, 0.55, 0.60, 0.65, 0.70, 0.74, 0.775, 0.80):
        H, e, h, L = beam_frame(min(u, POST_T.x))
        if u > POST_T.x: H, L = H + Vector((u - POST_T.x, 0, 0)), L + Vector((u - POST_T.x, 0, 0))
        # rolled lower edge; the forward face rises away from the glass so that it is not seen through it from below
        rings.append([H + e * 0.010 + Y * 0.003, H, H - e * 0.010 + Y * 0.004, H - e * 0.035 + Y * 0.024, H - e * 0.035 + Y * (h + 0.05), H + e * 0.034 + Y * (h + 0.05), L])
    S.add(uloft(side, rings), "post_charcoal")

def visor(side):
    # ---- stowed sun visor: a dark leather roll under the outboard half of the header, its inboard end rounded off
    us = (0.560, 0.563, 0.570, 0.585, 0.63, 0.68, 0.73, 0.77, 0.80); ks = (0.35, 0.7, 0.92, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0)
    path = []
    for u in us:
        H, e, h, L = beam_frame(min(u, POST_T.x)); path.append(H + e * 0.024 - Y * 0.001 + Vector((max(0.0, u - POST_T.x), 0, 0)))
    pr = prof_rrect(0.036, 0.028, 0.012, 3)
    S.add(tube(side, path, lambda k: scaled(pr, ks[k]), Y), "yoke_leather")
    # ---- its clip on the rail: a black T hanging from the trim just inboard of the roll
    u = 0.525; H, e, h, L = beam_frame(u); p = sx(side, H + e * 0.014)
    ry = -side * math.atan(2 * (POST_T.z - HDR_C.z) * u / POST_T.x ** 2)
    D.add(g_box(0.014, 0.030, 0.010, M_at(p.x, p.y - 0.010, p.z, ry=ry), bev=0.002, seg=1), "black_plastic")
    D.add(g_box(0.056, 0.008, 0.013, M_at(p.x, p.y - 0.026, p.z, ry=ry), bev=0.002, seg=1), "black_plastic")

def centre_post():
    base, top = Vector((0, ws_y(0), ws_z(0))), hdr(0)
    # a padded shaft about 12 cm wide with near-parallel sides; the stub under the overhead's lip takes it over at the top
    ts = (-0.10, 0.0, 0.45, 0.62, 0.75, 0.86, 0.95, 1.04)
    wid = (0.118, 0.118, 0.118, 0.118, 0.116, 0.112, 0.110, 0.110)
    dep = (0.052, 0.052, 0.052, 0.050, 0.046, 0.040, 0.036, 0.036)
    prof = lambda k: prof_rrect(wid[k], dep[k], 0.018, 3, 0.0, 0.012 - dep[k] / 2)    # stands on the cabin side of the glass line
    S.add(tube(1, [base.lerp(top, t) for t in ts], prof, (1, 0, 0)), "post_charcoal")
    S.add(tube(1, [base.lerp(top, t) for t in (-0.06, 0.5, 1.0)], [(-0.065, 0.003), (0.065, 0.003), (0.065, 0.012), (-0.065, 0.012)], (1, 0, 0)), "rubber")   # seals
    # eye locator on the post's cabin face: three small white balls on a black bracket
    t = (top - base).normalized(); n = Vector((0, -t.z, t.y)); F = sx(1, base.lerp(top, 0.62) + n * 0.038)
    M = Matrix.Translation(F) @ Matrix((Vector((1, 0, 0)), t, n)).transposed().to_4x4()
    D.add(g_box(0.100, 0.009, 0.007, M @ Matrix.Translation((0, 0, 0.003)), bev=0.002, seg=1), "black_plastic")
    for dx, dy, dz in ((-0.043, 0.0, 0.008), (0.0, -0.006, 0.011), (0.043, 0.0, 0.008)):
        D.add(g_sphere(0.0045, M @ Matrix.Translation((dx, dy, dz)), u=10, v=6), "knob_white")

# ================================================================ side windows
def windows(side):
    # ---- side-window seal with rounded corners. Its forward member starts under the corner pad's aft edge (the seal's
    #      outer edge is 3.5 cm forward of the opening), so post and seal read as one member with no daylight between
    S.add(gasket(side, sw_pt, (0.078, 0.965), (0.060, 0.965), (0.035, 0.945), (0.90, 0.40), 0.065, (-0.030, -0.014)), "rubber")
    # ---- panes for the glare layer: three facets round the curved windshield, two along the side window. Their edges
    #      are buried behind the posts and the header trim (the panes lie just outside the glass line).
    q = lambda f, pts, d: WINDOWS.append([list(sx(side, lifted(f, s, t, d))) for s, t in pts])
    cuts = [(0.020, 0.045), (0.34, 0.34), (0.64, 0.66), (0.982, 0.980)]             # (s at the base, s at the header)
    for (b0, t0), (b1, t1) in zip(cuts, cuts[1:]):
        q(ws_pt, [(b1, -0.01), (b0, -0.01), (t0, 1.02), (t1, 1.02)], -0.004)       # base-outboard, base-inboard, top-inboard, top-outboard
    for s0, s1 in ((0.055, 0.5), (0.5, 0.985)):
        q(sw_pt, [(s0, 0.015), (s1, 0.015), (s1, 0.97), (s0, 0.97)], -0.022)

ZS = (-0.585, -0.545, -0.50, -0.45, -0.40, -0.31, -0.22, -0.11, 0.0, 0.2, 0.45, 0.7, 0.97)
def side_frames(side):
    # ---- sill roll: carries the horn's dark top aft under the side window
    S.add(tube(side, [sill(z) for z in ZS], prof_rrect(0.058, 0.05, 0.017, 3, 0.019, -0.028), (1, 0, 0)), "post_charcoal")
    # ---- tan piping under it: the brow of the dash carried aft along the top of the wall
    #      (it starts inside the end of the brow on the horn and turns onto the wall under the post's foot)
    ym = tan_y(P_POST) - BROW_H / 2; E = dash_pt(1, P_POST, face_a(ym) - 0.003, ym) - Vector((CL, 0, 0)); tg = dash_path(P_POST)[2]
    pts = [E + Vector((tg[0], 0, tg[1])) * 0.02] + [sill(z) + Vector((-0.005, -0.060, 0)) for z in (-0.49, -0.45, -0.40, -0.31, -0.22, -0.11, 0.0, 0.2, 0.45, 0.7, 0.97)]
    path = [pts[0]] + [Vector(q) for q in smooth([tuple(q) for q in pts[:5]], 3)][1:-1] + pts[4:]
    S.add(tube(side, path, lambda k: scaled(prof_circle(0.011, 10), min(1.0, 0.6 + 0.08 * k)), (1, 0, 0)), "leather_trim")
    # ---- padded roll above the side window: as deep as the header trim at the post, slimmer aft
    zt = (-0.47, -0.40, -0.31, -0.19, -0.05, 0.15, 0.45, 0.7, 0.97)
    def roll(k):
        hgt = 0.05 + 0.03 * (1 - sstep((zt[k] + 0.47) / 0.30))
        return prof_rrect(0.052, hgt, 0.019, 3, -0.004, hgt / 2 - 0.022)
    S.add(tube(side, [stop(z) for z in zt], roll, (1, 0, 0)), "post_charcoal")
    # ---- aft frame post and the padded panel behind it
    S.add(tube(side, [sill(SW_AFT) - Y * 0.03, stop(SW_AFT) + Y * 0.02], prof_rrect(0.08, 0.062, 0.02, 3, 0.0, -0.012), (0, 0, 1)), "post_charcoal")
    off = lambda p, d: p + Vector((d, 0, 0))
    S.add(uloft(side, [[off(sill(z), 0.012) - Y * 0.02, off(stop(z), 0.012) + Y * 0.01, off(stop(z), 0.012 + WALL_T) + Y * 0.01, off(sill(z), 0.012 + WALL_T) - Y * 0.02]
                       for z in (SW_AFT, 0.7, 0.97)]), "sidewall_pad")

# ================================================================ side walls, the nose closure, the fairing at the wing ends
def out_dir(p):                     # outward in plan: straight out beside the seats, turning forward round the nose
    d = Vector((p[0], 0, min(0.0, p[2] + 0.55))); return d.normalized() if d.length > 1e-6 else Vector((0, 0, -1))
def walls(side):
    # stations: (point under the windshield base or sill, wall point at knee height). The lower wall follows uw(z) and
    # closes across the nose at z = -1.0; the upper part leans in from it to the glass line.
    ZN = -1.0
    st = [(Vector((u, ws_y(u) - 0.035, ws_z(u))), k) for u, k in ((0.0, (0.0, ZN)), (0.22, (0.27, ZN)), (0.42, (0.54, ZN)), (0.55, (uw(ZN), ZN)),
                                                                   (0.68, (uw(-0.90), -0.90)), (0.78, (uw(-0.78), -0.78)), (0.85, (uw(-0.66), -0.66)))]
    nose = len(st)
    for z in ZS:
        s = sill(z); st.append((Vector((s.x - 0.004, s.y - 0.045, z)), (uw(z), z)))
    def ring(T, k, y0, y1, top):
        K = Vector((k[0], 0, k[1])); o = out_dir(K) * WALL_T; a, b = K + Y * y0, K + Y * y1
        return ([T, a, b, b + o, a + o, T + out_dir(T) * WALL_T] if top else [a, b, b + o, a + o])
    S.add(uloft(side, [ring(T, k, YK, YM, True) for T, k in st[:nose + 1]]), "carpet")          # nose, hidden under the hood
    S.add(uloft(side, [ring(T, k, YK, YM, True) for T, k in st[nose:]]), "leather_trim")       # tan wall under the sill
    S.add(uloft(side, [ring(T, k, YM, YF, False) for T, k in st]), "carpet")                   # dark kick wall

# ================================================================ ceiling
NI = 5
LIN_E = OVH_HW + 0.034              # where the liner comes out of the overhead housing's side (the housing is up to 0.39 wide)
def liner_row0(f):                  # front edge, tucked into the header trim
    H, e, h, L = beam_frame(lerp(LIN_U, POST_T.x + 0.002, f)); return L - e * 0.012 - Y * 0.004
def liner_row(z, f):
    a, b = Vector((LIN_U, ovh_y(z) + 0.04, z)), stop(z) + Vector((-0.005, 0.008, 0))
    return a.lerp(b, f) + Y * 0.012 * math.sin(math.pi * f)
def ceiling(side):
    # Each row runs from the overhead out to the top of the side window. Its first point is hidden inside the housing,
    # 4 cm above the overhead's underside; the second is where the liner comes out of the housing's side, so the
    # housing's carbon side rail stays uncovered.
    fs = [k / NI for k in range(1, NI + 1)]
    def front():
        P = liner_row0((LIN_E - LIN_U) / (POST_T.x + 0.002 - LIN_U))
        return [Vector((LIN_U, ovh_y(P.z) + 0.04, P.z)), P] + [liner_row0(f) for f in fs]
    def row(z):
        fe = (LIN_E - LIN_U) / (liner_row(z, 1.0).x - LIN_U)
        return [liner_row(z, 0.0), liner_row(z, fe)] + [liner_row(z, f) for f in fs]
    rows = [front(), None, row(-0.19), row(0.2), row(0.6), row(0.97)]
    rows[1] = [a.lerp(b, 0.5) for a, b in zip(rows[0], rows[2])]
    lips = (0.003, 0.018, 0.034, 0.034, 0.034, 0.034)      # the liner's inner edge drops to the overhead's side
    rings = []
    for row, lip in zip(rows, lips):
        p0 = row[0]; inb = Vector((p0.x - 0.022, p0.y, p0.z))
        rings.append([inb - Y * lip, p0 - Y * lip] + row + [p + Y * WALL_T for p in reversed(row[1:])] + [inb + Y * WALL_T])
    S.add(uloft(side, rings), "sidewall_pad")

# ================================================================ HUD combiner (captain's side only)
# The combiner, its arm, the release housing and the link swing up and aft about the pivot drum on the overhead's side.
# They are one node, hud_combiner, with its origin on the drum's axis and the geometry in the DOWN pose (in front of the
# pilot's eyes, as in the reference photo); the node turns about its local X by -HUD_STOW degrees: 0 = down, 108 = folded
# up under the ceiling liner, which is how the deck is built by default. The sim swings it between the two (scene extras
# "hud": pivot, stow angle). The drum and its bracket stay put.
HUD_STOW = float(arg("--hud", "108"))
HUD_PIVOT = Vector((0.150, 0.215, -0.395))
HUD_EXTRA = {}
def hud():
    GW, GH = 0.278, 0.143
    dc = HUD_PIVOT
    hp = part("hud_combiner", loc=tuple(dc), rot=(-R(HUD_STOW), 0, 0))
    L = Matrix.Translation(-dc)                             # deck frame (down pose) -> the node's frame
    def swing(b): b.transform(L); return b
    def DA(b, m): return hp.add(swing(b), m)
    # the plate leans a little, top away from the pilot. Its centre sits about 3 deg below the line of sight of the sim's eye
    # (which is EYE_UP = 0.06 m above the design eye, see main.js), so the glass covers roughly +6 to -13 deg: like a real HUD's
    # field of view it is set low, where the approach symbology lives (the flight path marker on a 3 deg glideslope rides
    # about 5 deg below the nose)
    MG = M_at(0.020, 0.036, -0.410, rx=R(-10))
    # outline: generous corners outboard and below, a tight one under the arm
    w, h = GW / 2, GH / 2
    out = arc((0, -h), (w, -h), (w, h), 0.066, 6) + arc((w, -h), (w, h), (-w, h), 0.028, 4) + arc((w, h), (-w, h), (-w, -h), 0.070, 6) + arc((-w, h), (-w, -h), (w, -h), 0.058, 6)
    m = material("shell_hud_glass")                         # nearly clear, so the sim's forward view looks through it
    m.node_tree.nodes["Principled BSDF"].inputs["Alpha"].default_value = 0.10
    if hasattr(m, "surface_render_method"): m.surface_render_method = "BLENDED"
    else: m.blend_method = "BLEND"
    part("hud_glass", parent=hp).add(swing(g_prism(out, 0.004, MG)), "shell_hud_glass")
    DA(g_sweep([(x, y, -0.002) for x, y in out], prof_rrect(0.0024, 0.0044, 0.0008, 1), up=(0, 0, 1), closed=True, M=MG), "shell_hud_edge")
    # where the sim draws the symbology: the plate's centre and axes (down pose, deck frame) and its outline in plate coordinates
    HUD_EXTRA.update({"pivot": [round(c, 4) for c in dc], "stow": HUD_STOW,
        "plate": {"M": [round(v, 5) for row in MG for v in row], "outline": [[round(x, 4), round(y, 4)] for x, y in out]}})
    # arm: along the top edge, round the corner and half way down the inboard edge
    T, Rt, GR = h + 0.004, w + 0.004, 0.034
    path = [(-0.045, T, 0), (0.02, T, 0), (w - GR, T, 0)] + \
           [(w - GR + (GR + 0.004) * math.sin(R(a)), h - GR + (GR + 0.004) * math.cos(R(a)), 0) for a in (22.5, 45, 67.5)] + [(Rt, h - GR, 0), (Rt, -0.006, 0)]
    DA(g_sweep(path, prof_rrect(0.014, 0.013, 0.004, 2), up=(0, 0, 1), M=MG @ Matrix.Translation((0, 0, -0.002))), "black_plastic")
    # release housing above the corner, the link and the pivot drum on the overhead's side
    hc = MG @ Vector((w + 0.004, T + 0.028, 0.004))
    DA(g_box(0.03, 0.03, 0.018, M_at(hc.x - 0.012, hc.y - 0.02, hc.z), bev=0.004, seg=1), "black_plastic")
    DA(g_cyl(0.025, 0.025, 0.074, M_at(hc.x, hc.y, hc.z, ry=R(90)), seg=20, bev=0.003), "black_plastic")
    DA(g_cyl(0.007, 0.007, 0.002, M_at(hc.x + 0.038, hc.y + 0.002, hc.z + 0.004, ry=R(90)), seg=12), "satin_metal")
    DA(g_sweep([hc + Vector((0.004, 0.01, 0.0)), dc], prof_rrect(0.036, 0.026, 0.008, 2), up=(0, 0, 1)), "black_plastic")
    D.add(g_cyl(0.033, 0.033, 0.07, M_at(dc.x, dc.y, dc.z, ry=R(90)), seg=20, bev=0.004), "black_plastic")
    D.add(g_box(0.06, 0.07, 0.05, M_at(dc.x + 0.02, dc.y + 0.045, dc.z + 0.01), bev=0.006, seg=1), "black_plastic")
    MB = M_at(hc.x - 0.012, hc.y, hc.z + 0.025)
    DA(g_box(0.036, 0.021, 0.006, MB, bev=0.0015, seg=1), "knob_black")
    decal("PUSH", 0.030, 0.011, L @ MB @ Matrix.Translation((0, 0, 0.003)), to=hp)

def build():
    for side in (-1, 1):
        corner_post(side); header_beam(side); windows(side); side_frames(side); walls(side); ceiling(side); visor(side)
    centre_post()
    hud()
    S.add(g_box(2.3, 0.02, 1.66, M_at(CL, 0.62, 0.16), bev=0), "post_charcoal")     # outer roof: keeps daylight out above the liner
    # liner panel between the two side liners, from the overhead's aft end to the aft wall
    S.add(g_box(0.67, 0.03, 0.375, M_at(CL, 0.515, 0.7725), bev=0), "sidewall_pad")
