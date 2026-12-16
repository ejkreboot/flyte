"""
Cabin: floor and aft wall, the dark footwells under the panel (kick wall, soffit, rudder pedals on their housing),
the hand microphones on the control columns, the side consoles and the two crew seats.

Everything that comes in pairs is authored once, for the captain's side, and mirrored for the first officer.
"""
from mathutils import Euler
from mathutils.bvhtree import BVHTree
from .core import *
from .shape import *

FLOOR = -1.10
MIR = Matrix.Translation((2 * CL, 0, 0)) @ Matrix.Diagonal((-1, 1, 1, 1))
def put(t, b, mat, side):
    """Adds a mesh authored for the captain's side (side -1); mirrors it for the first officer (side +1)."""
    if side > 0:
        bmesh.ops.transform(b, matrix=MIR, verts=b.verts[:]); bmesh.ops.reverse_faces(b, faces=b.faces[:])
    t.add(b, mat)
def sxm(side, x): return x if side < 0 else mx(x)

# ================================================================ footwell
KICK_T, KICK_B = (-0.578, -0.90), (FLOOR, -1.14)       # kick wall in profile (y, z): from under the panel forward-down to the floor
PED_XC, PED_DX, PED_Z = 0.03, 0.182, -0.92             # rudder pedals: centre of the pair (a little inboard of the seat), half spacing, depth
PED_Y, PED_TILT = -0.848, -22.0                        # pedal face: centre height; tilt (top away from the pilot)
HOUSE_X, BRK_X = PED_XC + 0.02, PED_XC + 0.035         # centres of the housing between the pedals and of the bracket standing on it

def footwell_shell():
    """What closes the footwells: the kick wall across the nose, a soffit under each side of the panel and dark liners on the walls."""
    a = math.atan2(KICK_T[1] - KICK_B[1], KICK_T[0] - KICK_B[0])
    ln = math.hypot(KICK_T[1] - KICK_B[1], KICK_T[0] - KICK_B[0])
    S.add(g_box(2 * uw(KICK_T[1]) + 0.06, ln + 0.03, 0.02, M_at(CL, (KICK_T[0] + KICK_B[0]) / 2, (KICK_T[1] + KICK_B[1]) / 2 - 0.01, rx=a), bev=0), "carpet")
    for side in (-1, 1):
        # soffit: from behind the roll under the panel forward to the kick wall and out to the side wall (plan outline, captain's side)
        edge = [panel_pt(-1, PH + x, wing_bot(x) - 0.003, -0.022) for x in (0.0, 0.15, 0.30, WLEN)]
        poly = [(CL - 0.19, -0.795)] + [(p.x, p.z) for p in edge] + [(xw(z) - 0.01, z) for z in (edge[-1].z, -0.60, -0.75, KICK_T[1] - 0.02)] + [(CL - 0.19, KICK_T[1] - 0.02)]
        # (a thick slab: its top is inside the panel's slab all along the wing, whose foot rises outboard, so nothing opens behind the roll)
        put(S, g_prism([(x, -z) for x, z in poly], 0.033, M_at(0, KICK_T[0] + 0.033, 0, rx=R(-90))), "carpet", side)
        # wall liner: the footwell's outboard side is dark, whatever the wall behind it
        put(S, g_loft([[(xw(z) + 0.006, FLOOR, z), (xw(z) + 0.006, KICK_T[0] + 0.012, z), (xw(z) - 0.02, KICK_T[0] + 0.012, z), (xw(z) - 0.02, FLOOR, z)]
                       for z in (-0.46, KICK_B[1] - 0.02)]), "carpet", side)
        # heel mat
        put(S, g_box(0.40, 0.006, 0.36, M_at(0.01, FLOOR + 0.002, -0.62), bev=0.002, seg=1), "post_charcoal", side)

def pedal(M, side):
    """Rudder pedal on frame M (x right, y up the face, z toward the pilot): a rimmed plate with three slots over a ribbed tread."""
    A = lambda b, m: put(S, b, m, side)
    A(g_box(0.130, 0.024, 0.014, P_(M, 0, 0.073, 0), bev=0.005, seg=1), "post_charcoal")
    for k in range(4): A(g_box(0.017, 0.064, 0.011, P_(M, (k - 1.5) * 0.0377, 0.032, 0), bev=0.003, seg=1), "post_charcoal")
    A(g_box(0.130, 0.090, 0.016, P_(M, 0, -0.040, 0), bev=0.007, seg=1), "post_charcoal")
    for k in range(4): A(g_box(0.100, 0.006, 0.004, P_(M, 0, -0.016 - 0.017 * k, 0.009), bev=0, seg=1), "rubber")

def pedals(side):
    A = lambda b, m: put(S, b, m, side)
    # housing over the pedal mechanism: a moulded block, crest at pedal-top height, ramping down toward the pilot
    # (the yoke column stands just aft of its toe); behind the column it carries a taller bracket
    prof = [(-0.745, FLOOR), (-0.80, -0.99), (-0.865, -0.82), (-0.892, -0.782), (-0.93, -0.766), (-1.00, -0.77), (-1.03, -0.80), (-1.10, FLOOR)]   # (z, y)
    def ring(x, k): return [(x, FLOOR + (y - FLOOR) * k, -0.92 + (z + 0.92) * k) for z, y in prof]
    A(g_loft([ring(HOUSE_X + dx, k) for dx, k in ((-0.092, 0.93), (-0.078, 1.0), (0.078, 1.0), (0.092, 0.93))]), "post_charcoal")
    A(g_loft([[(BRK_X + a * w, y, z + c * d) for a, c in ((-1, 1), (1, 1), (1, -1), (-1, -1))]
              for y, z, w, d in ((-0.80, -0.875, 0.060, 0.045), (-0.70, -0.835, 0.056, 0.032), (-0.635, -0.82, 0.050, 0.024), (-0.618, -0.82, 0.040, 0.016))]), "post_charcoal")
    for s in (-1, 1):
        x = PED_XC + s * PED_DX
        pedal(M_at(x, PED_Y, PED_Z, rx=R(PED_TILT)), side)
        # each pedal stands on an arm from the floor and is linked into the housing
        A(g_sweep(smooth([(x, PED_Y + 0.05, PED_Z - 0.026), (x, PED_Y - 0.08, PED_Z - 0.02), (x, FLOOR + 0.07, PED_Z - 0.06), (x, FLOOR, PED_Z - 0.10)], 2),
                  prof_rrect(0.036, 0.022, 0.006, 1)), "black_plastic")
        A(g_box(PED_DX, 0.028, 0.028, M_at(PED_XC + s * PED_DX * 0.5, PED_Y + 0.01, PED_Z - 0.035), bev=0.006, seg=1), "black_plastic")

# ================================================================ hand microphones
MIC_Y, MIC_X, COL_AFT = -0.667, -0.004, -0.665         # centre height; offset from the column's axis (- = outboard); the column's aft face when no column is built
# the cord's way from beside the column into the dark (x from the column's axis, y, z): forward under the panel, clear of
# its lower lip even with the column pulled right back, past the bracket and into the kick wall
CORD_FWD = ((0.132, -0.637, -0.705), (0.131, -0.633, -0.76), (0.130, -0.632, -0.84), (0.129, -0.632, -0.92), (0.128, -0.632, -0.99))

def shed(me, H, test):
    """Removes from mesh `me` every separate piece whose bounds (lo, hi), taken through H, pass test(lo, hi)."""
    b = bmesh.new(); b.from_mesh(me); dead = []
    for v in b.verts: v.tag = False
    for v0 in b.verts:
        if v0.tag: continue
        v0.tag = True; isle, todo = [], [v0]
        while todo:
            v = todo.pop(); isle.append(v)
            for e in v.link_edges:
                o = e.other_vert(v)
                if not o.tag: o.tag = True; todo.append(o)
        P = [H @ v.co for v in isle]
        if test(Vector([min(q[i] for q in P) for i in range(3)]), Vector([max(q[i] for q in P) for i in range(3)])): dead += isle
    if dead:
        bmesh.ops.delete(b, geom=dead, context="VERTS"); b.to_mesh(me)
        me.shade_smooth(); me.set_sharp_from_angle(angle=R(38))
    b.free()

class Rider(Part):
    """A part authored in sim coordinates that rides on another zone's moving node when that node exists (it is built
    after it, as its child, so the sim moves both together); without the node it simply stays where it is.
    make(part, probe) adds the geometry; probe(x, y) gives the sim z of the host's aft-most surface there (None if it has none).
    sheds(lo, hi): the rider replaces whatever separate pieces of the host have bounds (sim frame) that pass this test,
    so that host and rider never both carry the same thing."""
    def __init__(self, name, host, make, sheds=None):
        Part.__init__(self, name); self.host, self.make, self.sheds = host, make, sheds
        self.parent = self                      # anything but None: the driver builds parented parts after the others
    def build(self):
        h = next((p for p in PARTS if p.name == self.host and p.obj is not None), None)
        H = Matrix.Translation(h.loc) @ Euler(h.rot).to_matrix().to_4x4() if h else Matrix()
        if h and self.sheds: shed(h.obj.data, H, self.sheds)
        bvh = BVHTree.FromPolygons([H @ v.co for v in h.obj.data.vertices], [tuple(p.vertices) for p in h.obj.data.polygons]) if h else None
        def probe(x, y):
            hit = bvh.ray_cast(Vector((x, y, 0.3)), Vector((0, 0, -1)), 1.5)[0] if bvh else None
            return hit.z if hit is not None else None
        self.make(self, probe)
        bmesh.ops.transform(self.bm, matrix=H.inverted(), verts=self.bm.verts[:])
        self.parent = h
        return Part.build(self)

def coil(path, r=0.0095, pitch=0.010, n=5):
    """Coiled cord along a path, as a ribbed tube."""
    P = [Vector(p) for p in path]; out = [P[0]]
    for a, b in zip(P, P[1:]):                  # resample at half the rib pitch
        while (b - out[-1]).length > pitch / 2: out.append(out[-1] + (b - out[-1]).normalized() * pitch / 2)
    rings = [[p + (N * math.cos(2 * math.pi * j / n) + B * math.sin(2 * math.pi * j / n)) * (r if i % 2 else r * 0.76) for j in range(n)]
             for i, (p, N, B) in enumerate(frames(out, (0.3, 0.2, 1), False))]
    return g_loft(rings)

def mic_on_column(lo, hi): return lo.y > MIC_Y - 0.25 and hi.y < MIC_Y + 0.14     # a piece of the column that lies wholly at the microphone's height
def mic(p, probe, side):
    """Hand microphone hung on the aft face of the yoke column, its press-to-talk paddle on the outboard side. The coiled
    cord runs down across the post, hangs in a loop under the microphone, comes up inboard of the column and goes
    forward into the dark under the panel. All of it rides with the column (the far end slides through the kick wall),
    so nothing parts from or runs into a fixed socket as the column pitches."""
    A = lambda b, m: put(p, b, m, side)
    xc = YOKE_HUB.x                                            # authored in captain's coordinates, like everything here
    hi, lo = (probe(sxm(side, xc), MIC_Y + dy) for dy in (0.09, -0.12))     # the post's bare aft face above and below the microphone
    k = (lo - hi) / 0.21 if hi is not None and lo is not None else 0.0
    aft = lambda y: (hi if hi is not None else COL_AFT) + k * (MIC_Y + 0.09 - y)
    x, za = xc + MIC_X, aft(MIC_Y)
    M = M_at(x, MIC_Y, za + 0.016)
    A(g_box(0.046, 0.050, 0.022, M_at(x + 0.006, MIC_Y + 0.032, za + 0.007), bev=0.008, seg=2), "black_plastic")   # hang-up clip, showing over the head
    A(g_box(0.022, 0.040, 0.018, M_at(x, MIC_Y - 0.005, za + 0.008), bev=0.003, seg=1), "black_plastic")
    half = [(0, 0.048), (0.0145, 0.044), (0.0251, 0.0335), (0.029, 0.019), (0.0275, 0.004), (0.0235, -0.014), (0.0185, -0.033), (0.011, -0.045)]   # round head, narrower chin
    out = smooth([(a, b, 0) for a, b in half + [(0, -0.048)] + [(-a, b) for a, b in reversed(half[1:])]], 2, closed=True)
    A(g_loft([[M @ Vector((q.x * s, q.y * s, z)) for q in out] for z, s in ((0, 0.86), (0.007, 1.0), (0.022, 1.0), (0.027, 0.93), (0.030, 0.80))]), "black_plastic")
    A(g_torus(0.0125, 0.0022, P_(M, 0, 0.019, 0.0298), n=14, m=5), "black_plastic")                           # rim of the grille dish
    A(g_cyl(0.0115, 0.0115, 0.002, P_(M, 0, 0.019, 0.0302), seg=14), "rubber")                                # grille
    # press-to-talk paddle: hinged behind the head, widening down past the chin, ribbed where the thumb lies
    pad = [(-0.020, 0.040), (-0.040, 0.042), (-0.056, -0.025), (-0.064, -0.090), (-0.035, -0.096), (-0.027, -0.03)]
    A(g_prism(pad, 0.007, P_(M, 0, 0, 0.012, ry=R(8)), bev=0.002, seg=1), "black_plastic")                    # (its outboard edge stands a little aft)
    for j in range(4): A(g_box(0.024, 0.0035, 0.003, P_(M, -0.049, -0.060 - 0.008 * j, 0.0195, ry=R(8)), bev=0, seg=1), "rubber")
    # cord: a plain lead out of the chin, then the coil: down across the post, round under the microphone and up beside
    # the column (sim x from the column's axis, height, z off the post's aft face), then forward under the panel into the kick wall
    run = [(xc + dx, y, aft(y) + dz) for dx, y, dz in ((0.007, -0.760, 0.012), (0.0245, -0.798, 0.012), (0.047, -0.828, 0.012), (0.074, -0.851, 0.010),
           (0.1025, -0.851, 0.006), (0.122, -0.829, 0.0), (0.130, -0.789, -0.004), (0.132, -0.740, -0.006), (0.132, -0.690, -0.007), (0.132, -0.652, -0.012))]
    run += [(xc + dx, y, z) for dx, y, z in CORD_FWD]
    A(g_sweep(smooth([(x + 0.003, MIC_Y - 0.040, za + 0.030), (x + 0.005, MIC_Y - 0.060, za + 0.028), (x + 0.009, MIC_Y - 0.080, za + 0.018), run[0]], 3),
              prof_circle(0.0035, 6), up=(1, 0, 0)), "rubber")
    A(coil(smooth(run, 5)), "rubber")

# ================================================================ side consoles
YC = -0.545                                             # console top: level with the foot of the panel wing, whose tan roll runs into it
W_VIS = 0.35                                            # the wing's grey face is seen to end here (from the hinge): outboard of it the wall's leather laps over the panel
def con_in(z): return interp([(-0.60, -0.252), (-0.53, -0.264), (-0.30, -0.294), (-0.10, -0.31), (0.70, -0.31)], z)   # inboard face (captain's x)
def con_skirt(z): return max(FLOOR, YC - 0.03 - 1.1 * max(0.0, z + 0.53) - 22.0 * max(0.0, z + 0.50) ** 2)            # lower edge of the leather on the inboard face
def con_mid(z): return (con_in(z) + xw(z)) / 2
CON_END = 0.62

def corner(a, p, c, r, n=4):
    """Rounds the corner at p of the outline a-p-c: returns the arc's points."""
    a, p, c = Vector(a), Vector(p), Vector(c); d1, d2 = a - p, c - p
    s, e = p + d1.normalized() * min(r, d1.length * 0.45), p + d2.normalized() * min(r, d2.length * 0.45)
    return [tuple((1 - t) ** 2 * s + 2 * (1 - t) * t * p + t * t * e) for t in [k / n for k in range(n + 1)]]
def wing_wrap(side):
    """Leather lapped over the outboard end of the panel wing, enclosing the end of its slab: the grey face ends in a
    round-cornered tongue between the overhang above and the roll below."""
    rt, rb = 0.045, 0.030
    vt, vb = wing_top(W_VIS) - 0.012, wing_bot(W_VIS)                    # the tongue's top (the overhang's lip) and foot (the roll)
    top = lambda x: wing_top(x) - 0.001; bot = lambda x: wing_bot(x) - 0.001
    xo = WLEN + 0.014
    arc = lambda cx, cy, r, a0, a1: [(cx + r * math.cos(R(a0 + (a1 - a0) * k / 4)), cy + r * math.sin(R(a0 + (a1 - a0) * k / 4))) for k in range(5)]
    t0, t1, b1, b0 = (W_VIS - rt, top(W_VIS - rt)), (xo, top(xo)), (xo, bot(xo)), (W_VIS - rb, bot(W_VIS - rb))
    poly = [b0] + arc(W_VIS - rb, vb + rb, rb, -90, 0) + arc(W_VIS - rt, vt - rt, rt, 0, 90) + [t0] + corner(t0, t1, b1, 0.075) + corner(t1, b1, b0, 0.035)
    put(S, g_prism([(-x, v) for x, v in poly], 0.078, MPW(-1) @ Matrix.Translation((0, 0, 0.016)), bev=0.006, seg=2), "leather_trim", side)

def console(side):
    A = lambda b, m, t=S: put(t, b, m, side)
    X = lambda x: sxm(side, x)
    top = lambda x, z, ry=0: M_at(X(x), YC, z, rx=R(-90)) @ Matrix.Rotation(ry, 4, "Z")      # frame on the console top: x right, y forward, z up
    wing_wrap(side)
    # body: tan leather, which at the forward end is only a lip under the panel's roll, over a recessed dark kick
    zs = (-0.535, -0.50, -0.47, -0.44, -0.40, -0.36, -0.30, -0.20, -0.10, 0.20, CON_END)
    A(bevel_sharp(g_loft([[(con_in(z), con_skirt(z), z), (con_in(z), YC, z), (xw(z) - 0.02, YC, z), (xw(z) - 0.02, con_skirt(z), z)] for z in zs]), 0.012, 3), "leather_trim")
    A(g_loft([[(con_in(z) - 0.008, FLOOR, z), (con_in(z) - 0.008, YC - 0.02, z), (xw(z) - 0.02, YC - 0.02, z), (xw(z) - 0.02, FLOOR, z)] for z in (-0.59, -0.45, -0.33)]), "carpet")
    # piping along the inboard face, a hand below the top edge
    A(g_sweep([(con_in(z) + 0.001, YC - 0.075, z) for z in (-0.30, -0.10, 0.20, CON_END - 0.02)], prof_circle(0.005, 6)), "leather_trim")
    # dark working surface let into the top, from the end of the panel wing aft
    zi = (-0.425, -0.30, -0.20, -0.10, 0.20, CON_END - 0.03)
    poly = [(con_in(z) - 0.022, z) for z in zi] + [(xw(z) + 0.012, z) for z in reversed(zi)]
    A(g_prism([(x, -z) for x, z in poly], 0.006, M_at(0, YC + 0.003, 0, rx=R(-90)), bev=0.0015, seg=1), "panel_grey_dk")
    # cup holder
    zc = -0.365; xc = con_mid(zc)
    A(g_cyl(0.036, 0.036, 0.003, M_at(xc, YC + 0.0045, zc, rx=R(90)), seg=20), "rubber")
    A(g_torus(0.039, 0.0055, M_at(xc, YC + 0.005, zc, rx=R(90)), n=20, m=6), "chrome", D)
    # oxygen mask box with its two red release tabs, and a flat stowage lid aft of it
    zo = 0.20; xo = con_mid(zo)
    A(g_box(0.105, 0.024, 0.21, M_at(xo, YC + 0.014, zo), bev=0.005, seg=2), "panel_grey")
    A(g_box(0.088, 0.002, 0.19, M_at(xo, YC + 0.0265, zo), bev=0, seg=1), "inset_grey")
    for dz in (-0.03, 0.03): A(g_box(0.016, 0.007, 0.028, M_at(xo + 0.026, YC + 0.029, zo + 0.045 + dz), bev=0.002, seg=1), "switch_red", D)
    decal("OXY MASK", 0.06, 0.011, P_(top(xo - 0.004 * side, zo - 0.045), 0, 0, 0.0275))
    A(g_box(0.105, 0.005, 0.17, M_at(con_mid(0.45), YC + 0.0075, 0.45), bev=0.002, seg=1), "inset_grey")
    A(g_box(0.03, 0.004, 0.012, M_at(con_mid(0.45), YC + 0.011, 0.38), bev=0.0015, seg=1), "satin_metal", D)
    zt = -0.21; xt = con_mid(zt) - 0.004
    if side < 0:
        # nosewheel tiller (captain only): a D-loop handle on a boss, reaching aft and inboard
        S.add(g_box(0.092, 0.005, 0.115, M_at(xt, YC + 0.0075, zt), bev=0.002, seg=1), "black_plastic")
        D.add(g_cyl(0.024, 0.020, 0.024, M_at(xt, YC + 0.021, zt, rx=R(90)), seg=16, bev=0.003), "black_plastic")
        T = Matrix.Translation((xt, YC + 0.033, zt)) @ Matrix.Rotation(R(-55), 4, "Y") @ Matrix.Rotation(R(18), 4, "Z")
        loop = smooth([T @ Vector((a, 0, b)) for a, b in ((-0.008, -0.016), (0.03, -0.03), (0.075, -0.036), (0.098, 0.0), (0.075, 0.036), (0.03, 0.03), (-0.008, 0.016))], 3, closed=True)
        D.add(g_sweep(loop, prof_circle(0.0065, 6), up=T.col[1].xyz, closed=True), "knob_black")
        decal("NW STEER", 0.05, 0.009, P_(top(xt, zt - 0.047), 0, 0, 0.0105))
    else:
        # first officer: a large flat lid where the captain has the tiller
        A(g_box(0.095, 0.005, 0.15, M_at(xt, YC + 0.0075, zt), bev=0.002, seg=1), "inset_grey")
        A(g_box(0.03, 0.004, 0.012, M_at(xt, YC + 0.011, zt + 0.06), bev=0.0015, seg=1), "satin_metal", D)

# ================================================================ crew seats
HIP = (-0.755, 0.16)                                    # (y, z) where the seat back meets the cushion; the back reclines 12 deg from there
def pillow(M, w, h, zs, r=0.32):
    """Cushion block: round-cornered sections w x h in M's XY plane at the given (z, scale) stations."""
    return g_loft([[M @ Vector((x * k, y * k, z)) for x, y in prof_rrect(w, h, min(w, h) * r, 3)] for z, k in zs])
def seat(side):
    A = lambda b, m, t=S: put(t, b, m, side)
    Y0 = HIP[0]
    MB = M_at(0, Y0, HIP[1], rx=R(12))                  # back frame: y up the back, z aft
    def ring(h, w, t, z0=0.0, r=0.035): return [MB @ Vector((x, h, z0 + z)) for x, z in prof_rrect(w, t, r, 3, cy=t / 2)]
    # cushion on a dark pan, pedestal and floor rails
    A(g_box(0.47, 0.11, 0.50, M_at(0, Y0 - 0.047, -0.05, rx=R(4)), bev=0.04, seg=2), "leather_seat")
    for s in (-1, 1): A(g_box(0.075, 0.075, 0.47, M_at(s * 0.20, Y0 - 0.017, -0.05, rx=R(4)), bev=0.032, seg=2), "leather_seat")    # thigh bolsters
    A(g_box(0.49, 0.09, 0.48, M_at(0, Y0 - 0.132, -0.04, rx=R(4)), bev=0.025, seg=2), "carbon")
    A(g_box(0.32, Y0 - 0.17 - FLOOR - 0.03, 0.34, M_at(0, (Y0 - 0.17 + FLOOR + 0.03) / 2, 0.0), bev=0.02, seg=1), "post_charcoal")
    for s in (-1, 1): A(g_box(0.05, 0.035, 0.85, M_at(s * 0.15, FLOOR + 0.017, 0.12), bev=0.006, seg=1), "panel_grey_dk")
    # back: leather pad in a carbon shell, wide headrest on top
    A(g_loft([ring(0.0, 0.45, 0.10), ring(0.20, 0.47, 0.115), ring(0.45, 0.47, 0.105), ring(0.60, 0.44, 0.09), ring(0.665, 0.37, 0.06, 0.012, 0.028)]), "leather_seat")
    A(g_loft([ring(-0.06, 0.47, 0.04, 0.075, 0.018), ring(0.20, 0.49, 0.04, 0.09, 0.018), ring(0.45, 0.49, 0.04, 0.08, 0.018), ring(0.61, 0.46, 0.035, 0.068, 0.016), ring(0.675, 0.39, 0.03, 0.05, 0.014)]), "carbon")
    for s in (-1, 1): A(g_box(0.08, 0.50, 0.07, MB @ M_at(s * 0.195, 0.30, 0.018), bev=0.032, seg=2), "leather_seat")           # side bolsters
    MH = MB @ Matrix.Translation((0, 0.775, 0))
    A(pillow(MH, 0.35, 0.20, ((-0.012, 0.72), (0.0, 0.92), (0.02, 1.0), (0.062, 1.0), (0.078, 0.94))), "leather_seat")
    A(pillow(MH, 0.36, 0.21, ((0.070, 0.97), (0.086, 1.0), (0.098, 0.93))), "carbon")
    for s in (-1, 1): A(g_cyl(0.008, 0.008, 0.06, MB @ M_at(s * 0.08, 0.675, 0.045, rx=R(90)), seg=8), "satin_metal")           # headrest posts
    # adjuster wheel on the inboard side of the back
    A(g_cyl(0.034, 0.034, 0.03, MB @ M_at(0.248, 0.50, 0.055, ry=R(90)), seg=18, bev=0.004), "black_plastic", D)
    A(g_torus(0.027, 0.004, MB @ M_at(0.264, 0.50, 0.055, ry=R(90)), n=18, m=6), "satin_metal", D)
    # armrests: leather pads on dark arms hinged at the back
    for s in (-1, 1):
        A(g_box(0.058, 0.042, 0.34, M_at(s * 0.272, Y0 + 0.228, -0.01), bev=0.019, seg=3), "leather_seat")
        A(g_box(0.04, 0.03, 0.33, M_at(s * 0.272, Y0 + 0.195, 0.02), bev=0.008, seg=1), "black_plastic")
        A(g_box(0.036, 0.19, 0.055, M_at(s * 0.262, Y0 + 0.105, 0.195, rx=R(12)), bev=0.01, seg=1), "black_plastic")
    # harness: shoulder straps down the back, lap belt and buckle
    for s in (-1, 1):
        A(g_box(0.045, 0.60, 0.004, MB @ M_at(s * 0.078, 0.35, -0.003), bev=0, seg=1), "post_charcoal")
        A(g_box(0.21, 0.004, 0.045, M_at(s * 0.125, Y0 + 0.003, 0.075, rz=R(-s * 3)), bev=0, seg=1), "post_charcoal")
    A(g_cyl(0.027, 0.027, 0.012, M_at(0, Y0 + 0.011, 0.075, rx=R(90)), seg=14, bev=0.002), "satin_metal", D)

def build():
    # ---- floor and aft wall (with the cabin door)
    S.add(g_box(2.10, 0.04, 2.22, M_at(CL, FLOOR - 0.02, -0.14), bev=0.005), "carpet")
    S.add(g_box(2.10, 1.75, 0.04, M_at(CL, -0.25, 0.97), bev=0.005), "sidewall_pad")            # floor to roof: its top is inside the roof slab
    S.add(g_box(0.60, 1.50, 0.02, M_at(CL, -0.35, 0.945), bev=0.006, seg=1), "sidewall_pad")
    for dx in (-0.32, 0.32): S.add(g_box(0.035, 1.55, 0.03, M_at(CL + dx, -0.325, 0.94), bev=0.006, seg=1), "post_charcoal")
    S.add(g_box(0.675, 0.035, 0.03, M_at(CL, 0.433, 0.94), bev=0.006, seg=1), "post_charcoal")
    D.add(g_box(0.10, 0.018, 0.02, M_at(CL + 0.21, -0.35, 0.925), bev=0.005, seg=1), "satin_metal")
    # ---- footwells, consoles, seats
    footwell_shell()
    for side in (-1, 1):
        pedals(side)
        PARTS.append(Rider("mic_" + "LR"[side > 0], "yoke_col_" + "LR"[side > 0], lambda p, probe, side=side: mic(p, probe, side), mic_on_column))
        console(side)
        seat(side)
