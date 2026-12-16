"""
Dash structure: the hood over the glareshield with its rolled rim and swept horns, the pad on each horn off the
module's tip, the control module's body, the tan brow under it, the overhang that runs from the brow down to the
panel top (a dark cove over the displays, a tan leather pad over each wing), the panel's centre and wing faces and
the trim under them (a tan piping over a dark lip under the centre face, a tan roll under each wing).
The module's and panel's hardware is added by the glare and panel zones.
"""
from .core import *
from .shape import *

# stations along the dash line (path distance from the centreline), denser round the module tip and along the horn
PS = [0.0, 0.12, 0.24, 0.34, 0.40, 0.447, 0.48, 0.51, 0.535, 0.555, 0.57, 0.585, MT, 0.609, 0.618, 0.636, 0.655, COVE_P, 0.70, 0.715, 0.73, 0.75, 0.78, 0.82, 0.86, 0.89, 0.92, 0.95, P_POST]
def signed(ps): return [-p for p in reversed(ps[1:])] + list(ps)
def sd(P): return (1 if P >= 0 else -1), abs(P)
def mix(a, b, t): t = min(1.0, max(0.0, t)); t = t * t * (3 - 2 * t); return a + (b - a) * t
def curve(tab, x):
    """Smooth curve through a table of (x, y): cubic between the points, flat beyond the ends."""
    if x <= tab[0][0]: return tab[0][1]
    if x >= tab[-1][0]: return tab[-1][1]
    i = max(k for k in range(len(tab) - 1) if tab[k][0] <= x)
    sl = lambda k: (tab[min(k + 1, len(tab) - 1)][1] - tab[max(k - 1, 0)][1]) / (tab[min(k + 1, len(tab) - 1)][0] - tab[max(k - 1, 0)][0])
    (x0, y0), (x1, y1) = tab[i], tab[i + 1]; h = x1 - x0; t = (x - x0) / h; t2, t3 = t * t, t * t * t
    return (2 * t3 - 3 * t2 + 1) * y0 + (t3 - 2 * t2 + t) * h * sl(i) + (-2 * t3 + 3 * t2) * y1 + (t3 - t2) * h * sl(i + 1)

# ================================================================ hood, and the pad on each horn
# Off each tip of the module the horn carries a raised pad: its rounded nose wraps the tip from the brow up, its top
# edge then runs out along the horn a little under the rim, leaving a slot between pad and rim that closes some 12 cm
# out; from there the pad lies under the rim roll and fades into the horn's face.
NOSE_P, SLOT_P, LIP_P = 0.617, 0.722, 0.585        # where the nose reaches the pad's top line, where the slot closes, where the lip leaves the module
_NOSE = [(0.565, tan_y(0.565)), (0.5765, -0.1530), (0.585, -0.1465), (0.593, -0.1375), (MT, -0.1275), (0.610, -0.1213), (NOSE_P, rim_y(NOSE_P) - 0.029)]
def pad_top(p):
    """Top edge of the horn pad: round the module's tip (clear of its lower edge), then under the rim."""
    if p < NOSE_P: return max(curve(_NOSE, p), tan_y(p))
    e = 0.022 + 0.007 * min(1.0, max(0.0, (0.70 - p) / 0.083)) ** 1.5
    return rim_y(p) - mix(e, 0.011, (p - (SLOT_P - 0.008)) / 0.016)
def lip_y(p):
    """Lower edge of the dark lip under the rim roll: it hangs over the module's top edge, and off the tip it carries
    on as the bead over the slot, then as the underside of the rim roll."""
    yr = rim_y(p)
    if p <= LIP_P: return min(mod_top_y(p) + 0.002, yr - 0.014)
    pp = max(p, NOSE_P)                  # from just short of the tip it leaves the module's falling edge and runs straight on
    return mix(lip_y(LIP_P), yr - max(0.013, rim_y(pp) - pad_top(pp) - 0.0065), (p - LIP_P) / (NOSE_P - LIP_P))

def hood_ring(P):
    side, p = sd(P)
    yr, yt, yl = rim_y(p), tan_y(p), lip_y(p)
    dpt = max(hood_depth(p), 0.025); u = dash_path(p)[0] + dpt * dash_path(p)[3][0]; yw = min(ws_y(u), yr - 0.006)
    A = lambda a, y: dash_pt(side, p, a, y)
    return [A(dpt + 0.012, yw), A(0.55 * dpt + 0.012, yr - 0.003 + 0.25 * (yw - yr + 0.012)), A(face_a(yr) + 0.006, yr), A(face_a(yr - 0.004) - 0.006, yr - 0.004),
            A(face_a(yr - 0.009) - 0.011, yr - 0.009), A(face_a(yl) - 0.012, yl + 0.003), A(face_a(yl) - 0.008, yl), A(face_a(yl) + 0.003, yl - 0.001),
            A(face_a(yt) + 0.003, yt - 0.008), A(face_a(yt) + 0.06, yt + 0.004), A(dpt + 0.012, yw - 0.05)]

PAD_PS = [0.565, 0.569, 0.573, 0.579, 0.586, 0.594, MT, 0.609, NOSE_P, 0.63, 0.65, 0.675, 0.70, SLOT_P - 0.008, SLOT_P - 0.003, SLOT_P + 0.002, SLOT_P + 0.008, 0.745, 0.765, 0.79, 0.815]
def pad_ring(side, p):
    """Section of the horn pad: a slab standing proud of the horn's face from the brow up to pad_top, its edges rounded.
    It grows out of the face round the nose and sinks back into it outboard."""
    yT, yB = pad_top(p), tan_y(p) + 0.0005
    k = mix(0.0, 1.0, (p - PAD_PS[0]) / 0.014) * mix(1.0, 0.0, (p - 0.735) / 0.08)
    d = 0.015 * k - 0.004                                            # stand-off from the face plane (the horn's face lies 3 mm behind it)
    r = max(0.0, min(0.005, 0.45 * (yT - yB), 0.012 * k)); rb = 0.6 * r
    A = lambda a, y: dash_pt(side, p, face_a(y) + a, y)
    return [A(0.004, yT), A(-d + r, yT), A(-d + 0.29 * r, yT - 0.29 * r), A(-d, yT - r),
            A(-d, yB + rb), A(-d + 0.29 * rb, yB + 0.29 * rb), A(-d + rb, yB), A(0.004, yB)]

# ================================================================ brow and overhang
def brow_h(p): return mix(0.013, BROW_H, (p - 0.61) / 0.09)       # the brow is a thin piping under the module, fuller along the horns
def brow_ring(P):
    side, p = sd(P); h = brow_h(p); ym = tan_y(p) - h / 2
    return [dash_pt(side, p, face_a(ym) - 0.003 + da, ym + dy) for da, dy in prof_rrect(0.019, h, 0.006, 3)]

_n1, _n2 = MP.to_3x3() @ Vector((0, 0, 1)), MPW(1).to_3x3() @ Vector((0, 0, 1))
KM = math.tan(_n1.angle(_n2) / 2) * math.sqrt(1 + PK * PK)      # how far from the mitre seam a point lifted by 1 off either face meets its twin
def lift_pt(side, q, v, lift):
    """panel_pt for points standing off the face: held clear of the mitre at the hinge, where the two faces' offsets cross."""
    s, k = PH + PK * v, KM * lift
    if q <= s: return MP @ Vector((side * min(q, s - k), v, lift))
    return MPW(side) @ Vector((side * max(q - PH, -PK * v + k), v, lift))
def hinge_pt(side, v, lift):
    """The point lifted off both faces at the hinge (where an edge running along the panel turns the corner)."""
    return MP @ Vector((side * (PH + PK * v - KM * lift), v, lift))

Q_DIP = 0.600   # the cove's lip runs level to here (the outboard edge of the outer display unit), then drops to the wing's
def lip_top(q):
    """Height on the panel where the overhang lands (its lip hangs 12 mm lower): level over the displays, dropping to the
    wing's top edge just inboard of the hinge, then along the wing's top edge."""
    return mix(P_TOP, wing_top(0), (q - Q_DIP) / 0.018) if q <= PH else wing_top(q - PH)

# The tan pad over each wing is one smooth padded surface: a soft roll at the top (it takes over from the brow, which
# runs on hidden inside it) and a gently swelling face from the roll down to the lip. It carries straight on past the
# window post into the side wall, so its end is never seen.
_BULGE = [(0.0, 0.0), (0.18, 0.010), (0.36, 0.013), (0.62, 0.008), (0.85, 0.004), (1.0, 0.0)]
# the roll's top and shoulder as offsets from the brow's (da, dy): just inside the brow where the pad begins, a millimetre outside it once the pad has swelled
_ROLL0 = [(0.006, -0.0005), (-0.0060, -0.0005), (-0.0103, -0.0022), (-0.0120, -0.0060)]
_ROLL1 = [(0.006, 0.0005), (-0.0075, 0.0005), (-0.0118, -0.0013), (-0.0135, -0.0055)]

def out_n(side, p, A, B):
    t = dash_path(p)[2]; n = (B - A).cross(Vector((side * t[0], 0.0, t[1])))
    if n.length < 1e-6: return Vector((0, -1, 0))
    n.normalize(); return -n if n.y > 0 else n
def over_base(side, p):
    """Brow edge (behind the brow's foot), front of the lip and outward normal of the overhang's flat section at station p."""
    q = q_of(p); yb = tan_y(p) - brow_h(p) + 0.006
    A, B = dash_pt(side, p, face_a(yb) + 0.004, yb), lift_pt(side, q, lip_top(q) - 0.004, 0.016)
    return A, B, out_n(side, p, A, B)
def lip_pts(side, p):
    q = q_of(p); v = lip_top(q)
    return [lift_pt(side, q, v - 0.004, 0.016), lift_pt(side, q, v - 0.012, 0.012), panel_pt(side, q, v - 0.012, 0.0), panel_pt(side, q, v + 0.035, -0.012)]
def split_p(f):
    """The dark cove gives way to the tan pad along this line (station against the fraction down the section): it lands
    on the panel at COVE_P, leans a little inboard on the way up and rounds into the brow's lower edge."""
    return COVE_P - 0.004 * (1 - f) - 0.011 * max(0.0, 1 - f / 0.17) ** 2 - 0.014 * max(0.0, 1 - f / 0.07) ** 1.5
def leaned(P, lean): return lambda f: P + lean * (split_p(f) - COVE_P)

def over_ring(P, cove=True, lean=0.0):
    """Section of the overhang at station P: from the brow edge down the surface to the front of the lip, the corner
    under the lip, and back. cove: the dark cove's flat section; otherwise the tan pad's. lean: 1 on the line where
    the two meet (split_p), 0 for a section straight across."""
    side, p = sd(P)
    if not cove: return tan_ring(side, p, lean)
    pf = leaned(p, lean); A = over_base(side, pf(0.0))[0]
    return [A] + [(lambda a, b, n: a.lerp(b, f))(*over_base(side, pf(f))) for f in (0.02, 0.05, 0.09, 0.15, 0.25, 0.5, 0.75)] + lip_pts(side, p) + \
           [dash_pt(side, pf(0.0), face_a(A.y) + 0.039, A.y + 0.012)]

PAD_GROW = 0.034
def pad_w(P): return mix(0.0, 1.0, (P - COVE_P) / PAD_GROW)          # the pad swells out of the cove's section over its first few cm
def pad_foot(side, p, w):
    """Where the pad's surface starts under its roll: on the brow's front."""
    yt, h = tan_y(p), brow_h(p)
    return dash_pt(side, p, face_a(yt - h / 2) - 0.0120 - 0.0015 * w, yt - h + 0.006)
def pad_pt(side, p, f, w=1.0):
    """Point on the tan pad at station p, fraction f from the foot of its roll to the lip; w = 0 on the line where it
    leaves the cove (there it lies in the cove's section, and turns back under the brow from its foot)."""
    F = pad_foot(side, p, w)
    if f <= 0: return F
    A, B, _ = over_base(side, p); n = out_n(side, p, F, B)
    k = 1 - mix(0.0, 1.0, f / 0.22)                                  # under the roll the surface first carries straight on down, then turns toward the lip
    X = (F.lerp(B, f) + n * curve(_BULGE, f)).lerp(F - Vector((0, 1, 0)) * (f * (B - F).length), k)
    return A.lerp(B, f).lerp(X, w)
PAD_F = (0.0, 0.02, 0.05, 0.09, 0.15, 0.24, 0.35, 0.48, 0.62, 0.76, 0.89)
def tan_ring(side, P, lean=0.0):
    w = pad_w(P); pf = leaned(P, lean); p0 = pf(0.0)
    yt = tan_y(p0); fa = face_a(yt - brow_h(p0) / 2)
    roll = [dash_pt(side, p0, fa + a0 + (a1 - a0) * w, yt + y0 + (y1 - y0) * w) for (a0, y0), (a1, y1) in zip(_ROLL0, _ROLL1)]
    return roll + [pad_pt(side, pf(f), f, w) for f in PAD_F] + lip_pts(side, P) + [dash_pt(side, p0, fa + 0.030, yt - 0.004)]
GLOW_STRETCH = 2.2      # a true mirror would show only the top 6 cm of the displays; the cove is satin, so it gathers light from further down
def glow_map(b):
    """Writes the cove's reflection UVs (see shape.py): for each vertex, where the ray from the eye, mirrored in the
    surface, meets the centre panel face."""
    b.normal_update(); uv = b.loops.layers.uv["UVMap"]; Mi = MP.inverted(); nP = MP.to_3x3() @ Vector((0, 0, 1)); oP = MP.translation; at = {}
    for v in b.verts:
        n = v.normal.copy(); X = v.co
        if n.dot(EYE - X) < 0: n = -n
        d = (X - EYE).normalized(); r = d - 2 * d.dot(n) * n; den = r.dot(nP)
        t = (oP - X).dot(nP) / den if abs(den) > 1e-6 else -1.0
        if t <= 0: at[v.index] = (0.5, 1.5); continue                 # mirrors nothing on the panel: off the picture's top
        H = Mi @ (X + r * t); vl = (Mi @ X).y                         # stretch about the height of the point itself
        at[v.index] = glow_uv(H.x, vl - GLOW_STRETCH * (vl - H.y))
    for f in b.faces:
        for l in f.loops: l[uv].uv = at[l.vert.index]
    return b
def g_loft1(rings):
    """g_loft closed at its last ring only (the first is left open: it lies inside another part)."""
    b = g_loft(rings, cap=False); b.verts.ensure_lookup_table(); m = len(rings[0])
    b.faces.new(b.verts[-m:]); bmesh.ops.recalc_face_normals(b, faces=b.faces[:])
    return b

COVE_PS = [p for p in PS if p < 0.63] + [0.6333, 0.640, 0.646, 0.652, 0.658, 0.668]      # the last six shape the lip's drop to the wing
LEAN_PS = [(COVE_P, 1.0), (COVE_P + 0.004, 1.0), (COVE_P + 0.008, 1.0), (COVE_P + 0.012, 1.0), (COVE_P + 0.017, 1.0), (COVE_P + 0.023, 0.7), (COVE_P + 0.030, 0.35)]     # tan sections fanning out from the split
TAN_PS = [0.72, 0.735, 0.755, 0.78, 0.81, 0.84, 0.87, 0.90, 0.93, 0.95, P_POST, 0.99, 1.02, 1.06]      # the last three are inside the side wall
BROW_PS = [p for p in PS if p < P_POST] + [P_POST, 1.0, 1.03]         # the brow runs on into the wall with the pad

def corner(a, p, c, r, n=5):
    """Rounds the corner at p of the outline a-p-c: returns the arc's points."""
    a, p, c = Vector(a), Vector(p), Vector(c); d1, d2 = a - p, c - p
    s, e = p + d1.normalized() * min(r, d1.length * 0.45), p + d2.normalized() * min(r, d2.length * 0.45)
    return [tuple((1 - t) ** 2 * s + 2 * (1 - t) * t * p + t * t * e) for t in [k / n for k in range(n + 1)]]
def g_vsweep(path, profs, up=(0, 1, 0)):
    """g_sweep with a profile for each point of the path (all of the same length)."""
    return g_loft([[p + N * a + B * c for a, c in prof] for (p, N, B), prof in zip(frames(path, up, False), profs)])

def build():
    # ---- hood: top, rolled rim, lip and the dark face of the horns; the pad on each horn
    S.add(g_loft([hood_ring(P) for P in signed(PS)]), "glareshield")
    for side in (-1, 1):
        S.add(g_loft([pad_ring(side, p) for p in PAD_PS], cap=False), "glareshield")
    # ---- tan brow under the module, running out along the horns
    S.add(g_loft([brow_ring(P) for P in signed(BROW_PS)]), "leather_trim")
    # ---- overhang: dark cove above the displays, tan over the wings; the two meet along split_p
    S.add(glow_map(g_loft([over_ring(-COVE_P, True, 1.0)] + [over_ring(P, True) for P in signed(COVE_PS)] + [over_ring(COVE_P, True, 1.0)])), "cove_gloss", keep_uv=True)
    for side in (-1, 1):
        S.add(g_loft1([tan_ring(side, p, lean) for p, lean in LEAN_PS] + [tan_ring(side, p) for p in TAN_PS]), "leather_trim")

    # ---- module body: one flat face tapering to a tip each side
    S.add(g_prism(MOD_POLY, 0.045, MF), "panel_grey_dk")

    # ---- panel: centre face and the wings
    D_PAN = 0.05
    xp = lambda v: PH + PK * v
    lo, hi = P_BOT, P_TOP + 0.02
    S.add(g_prism([(-xp(lo), lo), (xp(lo), lo), (xp(hi), hi), (-xp(hi), hi)], D_PAN, MP), "panel_grey")
    for side in (-1, 1):
        vt, vb = wing_top(0) + 0.02, wing_bot(0)
        t0, b0 = (-PK * vt - 0.0006, vt), (-PK * vb - 0.0006, vb)      # on the mitre seam, a hair into the centre slab
        t1, b1 = (WLEN, wing_top(WLEN) + 0.02), (WLEN, wing_bot(WLEN))
        poly = [t0] + corner(t0, t1, b1, 0.07) + corner(t1, b1, b0, 0.03) + [b0]
        if side < 0: poly = [(-x, v) for x, v in reversed(poly)]
        S.add(g_prism(poly, D_PAN, MPW(side)), "panel_grey")
        # ---- trim under the panel. Centre face, from the pedestal to the hinge: a thin tan piping under the bottom edge
        #      with a dark padded lip beneath it. Wing: a tan roll, which runs at full size to the hinge (the wing's bottom
        #      edge is 12 mm higher than the centre face's) and there narrows into the piping; the dark lip ends behind it.
        QS, XS = (0.20, 0.35, 0.50, PH - 0.03), (0.05, 0.15, 0.25, 0.35, WLEN - 0.03)
        pip, rol = (0.012, 0.008, 0.003), (0.022, 0.020, 0.008)
        prof = lambda t: prof_rrect(*[a + (b - a) * t for a, b in zip(pip, rol)], 3)
        cen = [panel_pt(side, q, P_BOT + 0.004, 0.006) for q in QS]; wng = [panel_pt(side, PH + x, wing_bot(x) - 0.003, 0.008) for x in XS]
        vh = wing_bot(0.02) - 0.003; H = hinge_pt(side, vh, 0.008)      # the roll's centre line at the hinge
        nose = panel_pt(side, PH - 0.03, (P_BOT + 0.004 + vh) / 2, 0.007)
        arc = [Vector(p) for p in corner(nose, H, wng[0], 0.012, 2)]
        path = cen[:3] + [panel_pt(side, PH - 0.045, P_BOT + 0.004, 0.006), nose] + arc + wng
        profs = [prof(0)] * 4 + [prof(0.5)] + [prof(1)] * (len(arc) + len(wng))
        if side < 0: path.reverse(); profs.reverse()
        S.add(g_vsweep(path, profs), "leather_trim")
        cen = [panel_pt(side, q, P_BOT - 0.006, 0.008) for q in QS]; end = panel_pt(side, PH + 0.05, wing_bot(0.05) - 0.006, 0.004)
        arc = [Vector(p) for p in corner(cen[-1], hinge_pt(side, P_BOT - 0.004, 0.007), end, 0.02, 3)]
        prof = lambda t: prof_rrect(0.022 - 0.008 * t, 0.012 - 0.004 * t, 0.005 - 0.002 * t, 3)
        path, profs = cen + arc + [end], [prof(0)] * len(cen) + [prof((k + 1) / (len(arc) + 1)) for k in range(len(arc))] + [prof(1)]
        if side < 0: path.reverse(); profs.reverse()
        S.add(g_vsweep(path, profs), "post_charcoal")
