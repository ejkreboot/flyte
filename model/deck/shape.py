"""
The deck's shared shape: the frames and curves every zone builds to (sim frame: x right, y up, -z forward,
origin at the captain's eye, aircraft centreline at x = CL). Lateral positions below are "u" = metres from
the centreline; `side` is -1 for the captain's half and +1 for the first officer's.

Measured from the references (SPEC.md "Reference geometry"): a flattened drawing gives the sizes on the
module and panel faces, a photo taken from the centreline behind the seats gives heights and depths, and a
plan sketch gives the fold angles.

  * main panel: a centre face (three displays) tilted back 16 deg, with a wing each side folded 51 deg aft
    about a vertical hinge at |u| = PH;
  * glareshield control module: one flat face tilted back 13.6 deg, tapering to a tip at |u| = MT;
  * the hood rim runs above the module and, from its tips, sweeps 37 deg aft and down to the window posts
    (the "horns"); a tan brow runs under it, and the surface from the brow down to the panel top overhangs
    the panel: deep over the displays, closing up toward the outboard ends of the wings.
"""
from .core import *

# ================================================================ side walls and sills
def xw(z):      # inboard face of the captain-side LOWER wall (knee height): straight beside the seats, converging toward the nose
    return -0.47 + 0.33 * max(0.0, -0.20 - z)
def uw(z): return CL - xw(z)                 # the same as a half-width from the centreline

# ================================================================ main instrument panel
P_TILT, P_FOLD, PH, WLEN = 16.0, 51.0, 0.632, 0.45
P_ORG = Vector((CL, -0.425, -0.815))         # centre of the middle display
MP = Matrix.Translation(P_ORG) @ Matrix.Rotation(R(-P_TILT), 4, "X")
PK = math.sin(R(P_TILT)) * math.tan(R(P_FOLD / 2))    # mitre: the seam leans outboard by PK per metre of v
def MPW(side):
    """Panel wing frame: origin on the hinge at the height of the display centres, x to the viewer's right
    (the wing spans x = 0..side*WLEN), y up the face, z out of the face."""
    return Matrix.Translation((CL + side * PH, P_ORG.y, P_ORG.z)) @ Matrix.Rotation(R(-side * P_FOLD), 4, "Y") @ Matrix.Rotation(R(-P_TILT), 4, "X")
# displays (active area), centre-to-centre pitch, bezel unit (its centre sits BEZ_DV below the display centre)
DISP_W, DISP_H, DISP_PITCH = 0.307, 0.2303, 0.4319
BEZ_W, BEZ_H, BEZ_DV = 0.3397, 0.2746, -0.0059
P_TOP, P_BOT = 0.151, -0.152                 # where the overhang meets the centre face (its lip hangs 12 mm lower: visible top v = 0.139), and the bottom edge
def wing_top(x):                                 # top and bottom edges of a wing face, x from the hinge: the top drops
    x = abs(x); return 0.128 - 0.11 * min(x, 0.10) - 0.03 * max(0.0, x - 0.10)   # over the first 10 cm, then runs nearly level
def wing_bot(x): return -0.140 + 0.03 * abs(x)
def panel_pt(side, q, v, lift=0.0):
    """Point on the panel at distance q >= 0 along its unfolded face from the centreline, height v on the face."""
    if q <= PH + PK * v: return MP @ Vector((side * q, v, lift))
    return MPW(side) @ Vector((side * max(q - PH, -PK * v), v, lift))
# pedestal display: same unit as the centre display, lying back on the pedestal's nose
PED_ORG, PED_SLOPE = Vector((CL, -0.618, -0.644)), 19.7      # centre of its glass; angle of the face above horizontal
MPD = Matrix.Translation(PED_ORG) @ Matrix.Rotation(R(-(90 - PED_SLOPE)), 4, "X")

# ================================================================ glareshield control module (one flat face)
M_TILT, MT, FH = 13.6, 0.6017, 0.0498
M_ORG = Vector((CL, -0.1275, -0.7446))
MF = Matrix.Translation(M_ORG) @ Matrix.Rotation(R(-M_TILT), 4, "X")
def mod(s, v=0.0, lift=0.0):
    """Frame on the module face at s metres right of the centreline, height v: x right, y up the face, z out."""
    return MF @ Matrix.Translation((s, v, lift))
MFs = MF @ Matrix.Translation((0, 0, 0.003))
# outline of the face: half-height FH along the middle, both edges converging on the tip at |s| = MT
_MTOP = [(0.0, 0.0498), (0.395, 0.0498), (0.4015, 0.0495), (0.408, 0.0492), (0.4211, 0.0478), (0.4341, 0.046), (0.4472, 0.0438), (0.4733, 0.0385),
         (0.4994, 0.0329), (0.5256, 0.0269), (0.5517, 0.0202), (0.5778, 0.0132), (0.5909, 0.0096), (0.5987, 0.0073), (0.6013, 0.0055), (0.6017, 0.0045)]
_MBOT = [(0.0, -0.0498), (0.447, -0.0498), (0.4668, -0.0488), (0.4864, -0.0474), (0.506, -0.0452), (0.5256, -0.0415), (0.5386, -0.0378), (0.5517, -0.0332),
         (0.5647, -0.0273), (0.5778, -0.0195), (0.5856, -0.0134), (0.5935, -0.0062), (0.5987, -0.0003), (0.6013, 0.0031), (0.6017, 0.0045)]
def interp(tab, x):
    if x <= tab[0][0]: return tab[0][1]
    for (x0, y0), (x1, y1) in zip(tab, tab[1:]):
        if x <= x1: return y0 + (y1 - y0) * (x - x0) / (x1 - x0)
    return tab[-1][1]
def mtop(s): return interp(_MTOP, abs(s))
def mbot(s): return interp(_MBOT, abs(s))
MOD_POLY = [(-s, mbot(s)) for s, _ in reversed(_MBOT[1:])] + [(s, mbot(s)) for s, _ in _MBOT[1:-1]] + [(s, mtop(s)) for s, _ in reversed(_MTOP[1:])] + [(-s, mtop(s)) for s, _ in _MTOP[1:-1]]
MOD_SECTIONS = {"fcp": (-0.1799, 0.1799), "rtu_l": (-0.3417, -0.1799), "dcp_l": (-0.3978, -0.3417), "out_l": (-0.6017, -0.3978),
                "dcp_r": (0.1799, 0.2362), "rtu_r": (0.2362, 0.3978), "out_r": (0.3978, 0.6017)}

# ================================================================ the dash line: hood rim, horns and brow
# Plan path of the module face (v = 0) and, from its tip, the horn sweeping H_SWEEP deg aft to the window post;
# p = path distance from the centreline. The corner at the tip is rounded for the padded parts.
H_SWEEP, P_TIP, P_POST = 37.0, MT, 0.97
def dash_path(p, r=0.12):
    """-> (u, z, (tu, tz), (nu, nz)): position, tangent and forward normal of the dash line at path distance p (side +1)."""
    A = R(H_SWEEP); tau = r * math.tan(A / 2)
    if p <= MT - tau: return p, M_ORG.z, (1.0, 0.0), (0.0, -1.0)
    if p >= MT + tau or r <= 0:
        d = p - MT; c, s = math.cos(A), math.sin(A)
        return MT + d * c, M_ORG.z + d * s, (c, s), (s, -c)
    f = A * (p - (MT - tau)) / (2 * tau); c, s = math.cos(f), math.sin(f)
    return MT - tau + r * s, M_ORG.z + r * (1 - c), (c, s), (s, -c)
def dash_pt(side, p, a=0.0, y=0.0, r=0.12):
    """Sim-frame point at path distance p on the dash line, a metres forward of it (negative = toward the pilots), height y."""
    u, z, _, n = dash_path(p, r)
    return Vector((CL + side * (u + a * n[0]), y, z + a * n[1]))
def face_a(y): return (y - M_ORG.y) * math.tan(R(M_TILT))      # how far forward of the dash line the (tilted) module face plane is at height y
_RIM = [(0.0, -0.045), (0.38, -0.047), (0.42, -0.049), (0.457, -0.052), (0.495, -0.0566), (0.533, -0.064), (0.572, -0.074), (0.60, -0.084), (0.668, -0.101),
        (0.732, -0.118), (0.792, -0.133), (0.849, -0.148), (0.902, -0.160), (0.97, -0.174)]
def rim_y(p): return interp(_RIM, abs(p))                      # crest of the hood roll
def mod_top_y(p): return M_ORG.y + mtop(p) * math.cos(R(M_TILT))
def mod_bot_y(p): return M_ORG.y + mbot(p) * math.cos(R(M_TILT))
def tan_y(p):   # top of the tan brow: under the module, up over a hump off its tip, then down along the horn
    a, b, k = mod_bot_y(p) - 0.0015, -0.164 - 0.166 * (abs(p) - 0.608), 400.0
    return -math.log(math.exp(-k * a) + math.exp(-k * b)) / k if abs(p) < MT else b
BROW_H = 0.020  # height of the tan brow roll
COVE_P = 0.68   # the dark cove under the brow ends here; outboard the overhang is tan
def q_of(p):
    """Where the overhang lands on the panel's top edge (distance along the unfolded panel) for a station p on the dash line."""
    if p <= 0.5: return p
    if p <= COVE_P: return 0.5 + (p - 0.5) * (0.635 - 0.5) / (COVE_P - 0.5)
    return 0.635 + (p - COVE_P) * (PH + WLEN - 0.635) / (P_POST - COVE_P)
def top_v(q):
    """Height on the panel where the overhang lands (its lip hangs 12 mm lower): level over the displays, dropping to
    the wing's top edge over the 18 mm outboard of the outer display unit (q = 0.600), then along the wing's top edge."""
    if q > PH: return wing_top(q - PH)
    t = min(1.0, max(0.0, (q - 0.600) / 0.018)); t = t * t * (3 - 2 * t); return P_TOP + (wing_top(0) - P_TOP) * t

# ================================================================ display glow on the cove
# The cove under the glareshield is glossy and mirrors the displays. They are drawn live by the sim, so the mirror image
# is faked: the cove's first UV set says where on the centre panel face each point of it reflects (as seen from EYE), in
# a picture of the face that spans x = -GLOW_X .. GLOW_X about the centreline and v = GLOW_V0 .. GLOW_V1; the sim paints a
# soft copy of its display canvases into that picture ("glow" in the scene extras gives each screen's rectangle in it).
EYE = Vector((0.0, 0.06, 0.0))
GLOW_X, GLOW_V0, GLOW_V1 = 0.72, -0.19, 0.17
def glow_uv(x, v): return ((x + GLOW_X) / (2 * GLOW_X), (v - GLOW_V0) / (GLOW_V1 - GLOW_V0))

# ================================================================ windshield, posts, header, sills (u = half-width from the centreline)
_WS = smooth([(0.0, -0.95, 0), (0.2, -0.935, 0), (0.4, -0.895, 0), (0.55, -0.85, 0), (0.68, -0.775, 0), (0.78, -0.69, 0), (0.85, -0.60, 0), (0.885, -0.545, 0)], 8)
def ws_z(u):                                 # plan of the windshield base (glass meets hood), out to the post
    return interp([(q.x, q.y) for q in _WS], abs(u))
def ws_y(u):                                 # height of the glass base
    return interp([(0.0, -0.057), (0.4, -0.060), (0.6, -0.085), (0.75, -0.125), (0.885, -0.170)], abs(u))
def hood_depth(p, r=0.12):
    """Distance from the dash line forward (along its normal) to the windshield base at path distance p."""
    u, z, _, n = dash_path(p, r); t = 0.0
    while t < 0.4 and abs(u + t * n[0]) < 0.885 and z + t * n[1] > ws_z(u + t * n[0]): t += 0.002
    return t
POST_B = Vector((0.885, -0.170, -0.545))     # window post (between windshield and side window): base and top, as (u, y, z)
POST_T = Vector((0.770, 0.190, -0.450))
HDR_C = Vector((0.0, 0.166, -0.560))         # windshield header (lower edge of the frame over the glass) on the centreline
def header(u):                               # header curve from the centreline to the post top -> (u, y, z)
    t = min(1.0, abs(u) / POST_T.x)
    return Vector((abs(u), HDR_C.y + (POST_T.y - HDR_C.y) * t * t, HDR_C.z + (POST_T.z - HDR_C.z) * t * t))
SILL = [(0.885, -0.170, -0.545), (0.925, -0.175, -0.40), (0.965, -0.180, -0.22), (0.985, -0.180, 0.0), (0.99, -0.180, 0.45), (0.99, -0.180, 0.95)]   # side-window sill, aft from the post
SIDE_TOP = [(0.770, 0.190, -0.450), (0.83, 0.240, -0.10), (0.85, 0.260, 0.40), (0.85, 0.260, 0.95)]                                                # top of the side windows
def sx(side, p):
    """(u, y, z) with u a half-width -> sim-frame Vector on the given side."""
    return Vector((CL + side * p[0], p[1], p[2]))

WINDOWS = []   # window panes for the sim's glare layer (filled by the shell zone)

# ================================================================ overhead, yokes
OVH_HW = 0.36                                # the overhead panel spans |u| <= OVH_HW; the ceiling liner is outboard of it
OVH_A, OVH_K, OVH_B = (0.178, -0.555), (0.400, -0.190), (0.480, 0.600)   # its underside in profile (y, z): front lip at the header, knee, aft end
YOKE_HUB = Vector((0.0, -0.395, -0.580))     # centre of the captain's control-wheel hub (first officer's: mirror())
