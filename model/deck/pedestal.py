"""
Centre pedestal. Its forward third is one inclined face (the pedestal display's plane, MPD): the display in a
narrow neck between two tan rails, then - where the rails flare out to the full width - the two keyboards
with the lever quadrant between them and the cursor controls behind. Aft of a knee the deck is level and
carries the audio/radio panels, brake and flap levers, trim panel and, at the aft end, the stowage box and
cup holders. Positions on the inclined face were measured off the reference photo (photo_probe.py --on ped).

Everything on the deck is placed with DK(s, u): s = metres aft of the display centre ALONG the surface,
u = metres right of the centreline; its plane (local z = 0) is the top of the inset panels.
"""
from .core import *
from .shape import *

MATDEF.setdefault("ped_shaft", (0x4c4b4a, 0.5, 0.2))     # dark painted lever arms

# ---------------------------------------------------------------- deck profile and outline
_SN, _CS = math.sin(R(PED_SLOPE)), math.cos(R(PED_SLOPE))
Y_AFT = -0.750                                   # level deck aft of the cursor controls
S_KNEE = (PED_ORG.y - Y_AFT) / _SN               # where the inclined face meets it
Z_KNEE = PED_ORG.z + S_KNEE * _CS
S_END = S_KNEE + (0.35 - Z_KNEE)                 # aft end at z = +0.35
S_TOP = -0.138                                   # forward end, tucked under the panel's bottom edge
S_RAIL = -0.124                                  # the rails stop inside the tan roll that runs under the panel
F0, F1 = 0.082, 0.130                            # the rails flare out (an S-curve) between these stations
W_NECK, W_FULL, R_AFT = 0.205, 0.247, 0.05       # half-widths over the rails: beside the display / aft of the flare; aft corner radius
TB = 0.003                                       # the body's own top lies this far under the panel tops
RAIL_W, RAIL_H, RAIL_UP = 0.013, 0.036, 0.008    # tan rail: section, and how far it stands proud of the deck
COL = 0.078                                      # the centre column spans |u| <= COL; a keyboard/side panel column each side
KB_U = 0.156                                     # centre of the side columns

def DK(s, u=0.0, lift=0.0):
    """Frame on the deck: x right, y forward (up the incline), z out of the surface."""
    if s <= S_KNEE: return MPD @ Matrix.Translation((u, -s, lift))
    return M_at(CL + u, Y_AFT + lift, Z_KNEE + (s - S_KNEE), rx=R(-90))
def edge(s):
    """Half-width of the pedestal (outer face of the rails) at station s."""
    if s > S_END - R_AFT: return W_FULL - R_AFT + math.sqrt(max(0.0, R_AFT ** 2 - (s - (S_END - R_AFT)) ** 2))
    t = min(1.0, max(0.0, (s - F0) / (F1 - F0))); return W_NECK + (W_FULL - W_NECK) * t * t * (3 - 2 * t)
_ARC = [S_END - R_AFT + R_AFT * math.sin(R(a)) for a in (15, 30, 45, 60, 75, 90)]
FLARE = [F0 + (F1 - F0) * k / 6 for k in range(7)]
STATIONS = [S_TOP, -0.10, -0.03, 0.04] + FLARE + [0.20, 0.30, S_KNEE - 0.012, S_KNEE, S_KNEE + 0.012, S_KNEE + 0.15, S_KNEE + 0.30, S_KNEE + 0.45, S_END - R_AFT] + _ARC

# ---------------------------------------------------------------- small hardware, cheaper than core's (there are a lot of keys here)
def cap(M, u, v, w=0.0108, h=0.0100, d=0.004, lg=None, n=0, mat="key_cap", ins=0.0009, lc="w", lw=None, lh=None, base=None, hid=None, g=None, nm=None, kind="key"):
    """Key cap: a low frustum standing on the plane, open underneath; n > 0 makes it round with n sides, `base` gives any other outline."""
    if hid: hot(hid, P_(M, u, v, 0), kind, w, w if n else h, nm or lg, g)
    b = tbm()
    if base: pass
    elif n: base = [(w / 2 * math.cos(2 * math.pi * k / n), w / 2 * math.sin(2 * math.pi * k / n)) for k in range(n)]
    else: base = [(-w / 2, -h / 2), (w / 2, -h / 2), (w / 2, h / 2), (-w / 2, h / 2)]
    fx, fy = 1 - 2 * ins / w, 1 - 2 * ins / (w if n else h)
    lo = [b.verts.new((x, y, 0.0)) for x, y in base]; hi = [b.verts.new((x * fx, y * fy, d)) for x, y in base]
    m = len(base)
    for i in range(m): b.faces.new((lo[i], lo[(i + 1) % m], hi[(i + 1) % m], hi[i]))
    b.faces.new(hi)
    bmesh.ops.transform(b, matrix=P_(M, u, v, 0), verts=b.verts[:])
    D.add(b, mat)
    if lg: decal(lg, lw or w * 0.82, lh or (w if n else h) * 0.74, P_(M, u, v, d), lc)
def rknob(M, u, v, r=0.009, h=0.014, lg=None, arc=False, hid=None, g=None):
    """Rotary knob with a skirt and a pointer line; optional legend above it and scale arc round it."""
    if hid: hot(hid, P_(M, u, v, 0), "knob", 2.8 * r, 2.8 * r, lg, g)
    D.add(g_cyl(r * 1.4, r * 1.5, 0.0025, P_(M, u, v, 0.00125), seg=16), "satin_metal")
    D.add(g_fluted(r, h, P_(M, u, v, 0.0025), n=12), "knob_black")
    D.add(g_box(0.0011, r * 0.8, 0.0005, P_(M, u, v + r * 0.45, 0.0025 + h + 0.0002), bev=0, seg=1), "knob_white")
    if arc: decal([""], r * 3.7, r * 3.7, P_(M, u, v, 0), "w", "arc")
    if lg: decal(lg, 0.034, 0.0048 * (lg.count("\n") + 1), P_(M, u, v + r * 1.9 + 0.0035 + 0.0024 * lg.count("\n"), 0))
def pknob(M, u, v, lg=None, hid=None, g=None):
    """Small volume knob of the audio panels."""
    if hid: hot(hid, P_(M, u, v, 0), "knob", 0.0125, 0.0125, lg, g)
    cap(M, u, v, w=0.0125, d=0.013, n=10, mat="knob_black", ins=0.001)
    D.add(g_box(0.0011, 0.005, 0.0004, P_(M, u, v + 0.0026, 0.0132), bev=0, seg=1), "knob_white")
    if lg: decal(lg, 0.0175, 0.0042, P_(M, u, v + 0.0112, 0))
def pl(s0, s1, u0, u1, mat="panel_grey"):
    """Inset panel plate covering s0..s1 x u0..u1 (a hairline gap all round); returns the frame at its centre."""
    S.add(g_box(u1 - u0 - 0.0014, s1 - s0 - 0.0014, TB, DK((s0 + s1) / 2, (u0 + u1) / 2, -TB / 2), bev=0.0008, seg=1), mat)
    for a in (u0 + 0.006, u1 - 0.006):          # quarter-turn fasteners in the corners
        for s in (s0 + 0.006, s1 - 0.006): D.add(g_cyl(0.0026, 0.0026, 0.0012, DK(s, a, 0.0004), seg=6), "black_plastic")
    return DK((s0 + s1) / 2, (u0 + u1) / 2)
def slot(s0, s1, u, w):
    S.add(g_box(w, s1 - s0, 0.0008, DK((s0 + s1) / 2, u, 0.0002), bev=0, seg=1), "rubber")
def cross(s_foot, depth, a):
    """Station where a lever pivoted `depth` under the inclined deck (foot of the perpendicular at s_foot) crosses the surface at sim angle a (deg, + = aft)."""
    return s_foot + depth * math.tan(R(a - PED_SLOPE))

# ---------------------------------------------------------------- body and rails
def body():
    def ring(s):
        e = edge(s) - 0.002; tl, tr = DK(s, -e, -TB).translation, DK(s, e, -TB).translation
        return [(tl.x, -1.13, tl.z), tl, tr, (tr.x, -1.13, tr.z)]
    # forward end carries on into the panel's underside so that no gap shows there
    S.add(g_loft([ring(-0.16)] + [ring(s) for s in STATIONS]), "panel_grey_dk")
    # tan rail: down the captain's side, round the aft end and back up the first officer's side
    off, lift = RAIL_W / 2, RAIL_UP - RAIL_H / 2
    side = [S_RAIL] + [s for s in STATIONS[1:] if s <= S_END - R_AFT + 1e-9]
    arc = [(W_FULL - R_AFT + (R_AFT - off) * math.cos(R(a)), S_END - R_AFT + (R_AFT - off) * math.sin(R(a))) for a in (15, 30, 45, 60, 75, 90)]
    half = [(edge(s) - off, s) for s in side] + arc
    path = [DK(s, -u, lift).translation for u, s in half] + [DK(s, u, lift).translation for u, s in reversed(half)]
    # section (x toward the centreline, y out of the deck): a roll with a piped seam along its outboard shoulder
    w, h, r, g = RAIL_W / 2, RAIL_H / 2, 0.0045, -RAIL_W / 2 + 0.0042
    prof = [(-w, -h), (w, -h), (w, h - r), (w - 0.3 * r, h - 0.3 * r), (w - r, h), (g + 0.0012, h), (g, h - 0.0011), (g - 0.001, h - 0.0002), (-w + 0.0012, h - 0.0012), (-w, h - 0.0035)]
    S.add(g_sweep(path, prof), "leather_trim")

# ---------------------------------------------------------------- display in the neck
def display():
    gw, gh = DISP_W / 2, DISP_H / 2
    top, bot, sd = -S_TOP, -0.1265, BEZ_W / 2          # the keyboards' front ridge covers the unit's lower margin
    S.add(g_box(DISP_W + 0.004, DISP_H + 0.004, 0.002, MPD @ Matrix.Translation((0, 0, -0.0017)), bev=0, seg=1), "display_bezel")
    for x0, x1, y0, y1 in ((-sd, -gw, bot, top), (gw, sd, bot, top), (-gw, gw, gh, top), (-gw, gw, bot, -gh)):
        S.add(g_box(x1 - x0, y1 - y0, 0.0055, MPD @ Matrix.Translation(((x0 + x1) / 2, (y0 + y1) / 2, -0.0003)), bev=0.0012, seg=1), "panel_grey_dk")
    screen("screen_ped", DISP_W, DISP_H, MPD)
    # moulded surround between the unit and the rails, following their flare
    ss = [S_TOP] + [s for s in FLARE if s < -bot] + [-bot]
    for q in (-1, 1):
        poly = [(q * sd, -S_TOP), (q * sd, bot)] + [(q * (edge(s) - RAIL_W + 0.001), -s) for s in reversed(ss)]
        S.add(g_prism(poly if q > 0 else poly[::-1], TB + 0.0015, MPD @ Matrix.Translation((0, 0, 0.0015)), bev=0.001, seg=1), "panel_grey")
    # ridge across the deck between the display and the keyboards
    S.add(g_box(2 * W_FULL - 2 * RAIL_W - 0.002, 0.005, 0.008, DK(0.1288, 0, 0.001), bev=0.0015, seg=1), "panel_grey")

# ---------------------------------------------------------------- keyboards
def kid(ch):
    return {"/": "SLASH", ".": "DOT", "+/-": "PLUS_MINUS", "\u2190": "LEFT", "\u2191": "UP", "\u2193": "DOWN", "\u2192": "RIGHT", "<": "LT", ">": "GT"}.get(ch) or slug(ch)

def keyboard(cu):
    tag = "lr"[cu > 0]; pre = "ped.kb.%s." % tag; gk = "KEYBOARD " + tag.upper()
    KC = lambda lg, **k: dict(hid=pre + kid(lg if isinstance(lg, str) else "".join(lg)), g=gk, **k)
    M = pl(0.1315, 0.2495, cu - COL + 0.0005, cu + COL - 0.0005)
    S.add(g_box(0.086, 0.0065, 0.0008, P_(M, 0.002, 0.0465, 0.0002), bev=0, seg=1), "led_strip")      # scratchpad window
    for k, lg in enumerate(("MSG", "ROUTE", "FMS", "DIR", "DEP/\nARR")): cap(M, -0.0606 + 0.0185 * k, 0.028, 0.0155, 0.0095, lg=lg, **KC(lg))
    cap(M, 0.0455, 0.028, 0.0155, 0.0095, lg="CNCL", **KC("CNCL")); cap(M, 0.0626, 0.028, 0.0155, 0.0095, lg="EXEC", **KC("EXEC"))
    rows = (list("ABCDEFG123"), list("HIJKLMN456"), list("OPQRSTU789"), list("VWXYZ") + ["SP", "/", ".", "0", "+/-"])
    for j, row in enumerate(rows):
        for i, ch in enumerate(row):
            cap(M, -0.0636 + 0.01281 * i, 0.0141 - 0.012 * j, lg=ch, n=10 if i >= 7 else 0, **KC(ch))            # number keys are round
    cap(M, 0.0647, 0.0081, 0.0100, 0.0220, lg=list("ENTER"), lw=0.006, lh=0.019, hid=pre + "ENTER", g=gk, nm="ENTER")
    cap(M, 0.0647, -0.0099, 0.0100, 0.0100, lg="CLR/\nDEL", **KC("CLR/\nDEL")); cap(M, 0.0647, -0.0219, n=10, lg="MEM", **KC("MEM"))
    for u, v, lg in ((-0.045, -0.037, "CAS"), (-0.0265, -0.037, "CNS"), (-0.047, -0.0487, "CHART"), (-0.0285, -0.0487, "ECL"),
                     (0.0315, -0.0428, "PREV"), (0.048, -0.0428, "NEXT")): cap(M, u, v, 0.0155, 0.0095, lg=lg, **KC(lg))
    for u, v, lg in ((-0.0113, -0.0428, "←"), (0.0015, -0.0367, "↑"), (0.0015, -0.0493, "↓"), (0.0143, -0.0428, "→")): cap(M, u, v, 0.0105, 0.0098, lg=lg, **KC(lg))

# ---------------------------------------------------------------- cursor control devices
def cursor(cu, side):
    pre = "ped.cur.%s." % "lr"[side > 0]; gk = "CURSOR " + "LR"[side > 0]
    M = pl(0.2515, S_KNEE - 0.0015, cu - COL + 0.0005, cu + COL - 0.0005)
    hot(pre + "stick", P_(M, -0.025, 0.058, 0), "knob", 0.017, 0.017, "CURSOR STICK", gk)
    D.add(g_cyl(0.0085, 0.0075, 0.004, P_(M, -0.025, 0.058, 0.002), seg=12), "black_plastic")         # joystick
    D.add(g_cyl(0.0052, 0.0044, 0.022, P_(M, -0.025, 0.058, 0.015), seg=10), "knob_black")
    D.add(g_fluted(0.0068, 0.010, P_(M, -0.025, 0.058, 0.024), n=10), "knob_black")
    decal("DSPL SEL", 0.024, 0.0045, P_(M, 0.034, 0.0605, 0))
    w, h = 0.017, 0.0115; arrow = [(-w / 2, 0), (-w / 2 + h / 2, -h / 2), (w / 2, -h / 2), (w / 2, h / 2), (-w / 2 + h / 2, h / 2)]            # pointed keys
    cap(M, 0.0245, 0.051, w, h, lg="<", base=arrow, lw=0.008, hid=pre + "DSPL_L", g=gk, nm="DSPL SEL <"); cap(M, 0.0445, 0.051, w, h, lg=">", base=[(-x, y) for x, y in reversed(arrow)], lw=0.008, hid=pre + "DSPL_R", g=gk, nm="DSPL SEL >")
    dx = side * 0.006                                                                                  # the hand rest sits a little outboard
    S.add(g_box(0.116, 0.090, 0.014, P_(M, dx, -0.003, 0.007), bev=0.006, seg=2), "fcp_inset")         # sculpted base ...
    for q in (-1, 1):                                                                                  # ... with two ribs fanning out aft
        r0 = [(dx + q * 0.030 + a, -0.042, z) for a, z in ((-0.011, 0), (-0.007, 0.013), (0.007, 0.013), (0.011, 0))]
        r1 = [(dx + q * 0.050 + a, -0.066, z) for a, z in ((-0.008, 0), (-0.005, 0.003), (0.005, 0.003), (0.008, 0))]
        S.add(g_loft([[M @ Vector(p) for p in r] for r in (r0, r1)]), "fcp_inset")
    S.add(g_sphere(1.0, P_(M, dx, -0.003, 0.010) @ Matrix.Diagonal((0.047, 0.054, 0.030, 1)), u=28, v=14), "korry_cap")   # glossy palm dome
    for q in (-1, 1): cap(M, dx + q * 0.0525, -0.003, 0.008, 0.022, d=0.016, mat="key_cap", hid=pre + "SEL_" + "LR"[q > 0], g=gk, nm="CURSOR SELECT")              # select buttons at the fingertips

# ---------------------------------------------------------------- lever quadrant between the keyboards
THR_S, THR_H, THR_LEN = 0.262, 0.045, 0.169      # thrust pivots: under this station, this deep; pivot to handle centre
THR_U = (-0.001, 0.064)
SB_S, SB_H, SB_U = 0.306, 0.089, -0.053          # speed-brake pivot
def quadrant():
    # strip above the levers: a toggle and an event-marker button
    M = pl(0.1315, 0.1915, -COL + 0.0005, COL - 0.0005)
    toggle(M, -0.038, 0.005, hid="ped.quad.tog", g="QUADRANT", nm="QUADRANT TOGGLE"); D.add(g_cyl(0.0075, 0.0075, 0.0015, P_(M, -0.038, 0.005, 0.0008), seg=14), "satin_metal")
    hot("ped.quad.EVENT", P_(M, 0.038, 0.0, 0), "key", 0.0125, 0.0125, "EVENT", "QUADRANT")
    D.add(g_cyl(0.0062, 0.0056, 0.005, P_(M, 0.038, 0.0, 0.0025), seg=12), "knob_black"); decal("EVENT", 0.02, 0.0048, P_(M, 0.038, 0.0125, 0))
    # thrust levers: slots sized for the full sweep (+32 reverse .. -30 full), placard between them
    s0, s1 = cross(THR_S, THR_H, -30) - 0.013, cross(THR_S, THR_H, 32) + 0.018
    pl(0.1925, 0.3345, -0.0205, COL - 0.0005)
    for u in THR_U: slot(s0, s1, u, 0.025)
    uc = sum(THR_U) / 2
    S.add(g_box(0.036, s1 - s0 + 0.012, 0.0014, DK((s0 + s1) / 2 + 0.006, uc, 0.0007), bev=0.0006, seg=1), "fcp_inset")       # island between the slots
    w, l, r = 0.033, 0.084, 0.006                                                                      # placard on it, rounded at the forward end
    tab = [(-w / 2, -l / 2), (w / 2, -l / 2)] + [(q * (w / 2 - r) + r * math.cos(R(a)), l / 2 - r + r * math.sin(R(a))) for q, aa in ((1, (0, 30, 60, 90)), (-1, (90, 120, 150, 180))) for a in aa]
    S.add(g_prism(tab, 0.0014, DK(0.2605, uc, 0.0028), bev=0.0008, seg=1), "fcp_grey")
    for q in (-1, 1): D.add(g_cyl(0.0011, 0.0011, 0.0006, DK(0.224, uc + q * 0.007, 0.0029), seg=6), "black_plastic")
    decal("MAX", 0.03, 0.0062, DK(0.2405, uc, 0.0028), "w", "title"); decal("THRUST", 0.03, 0.0062, DK(0.2475, uc, 0.0028))
    for i, (nm, u) in enumerate(zip(("thrust_L", "thrust_R"), THR_U)):
        dx = (uc - u) * 0.09                                                                           # the handles sit slightly inboard of their shafts
        t = part(nm, loc=tuple(DK(THR_S, u, -THR_H).translation))
        t.add(g_box(0.0215, 0.150, 0.011, M_at(0, 0.080, 0), bev=0.002, seg=1), "ped_shaft")
        t.add(g_box(0.016, 0.030, 0.020, M_at(0, 0.040, 0), bev=0.006, seg=2), "rubber")               # boot riding in the slot
        t.add(g_box(0.0125, 0.032, 0.011, M_at(0, 0.064, 0.009, rx=R(8)), bev=0.003, seg=2), "black_plastic")   # latch on the aft face of the arm
        t.add(g_box(0.018, 0.030, 0.005, M_at(0, 0.122, -0.0085), bev=0.0015, seg=1), "black_plastic")  # reverser release on the forward face
        t.add(g_cyl(0.0235, 0.0235, 0.056, M_at(dx, THR_LEN, 0, ry=R(90)), seg=28, bev=0.0035), "chrome")
        t.add(g_cyl(0.0237, 0.0237, 0.0012, M_at(dx, THR_LEN, 0, ry=R(90)), seg=28), "satin_metal")    # seam round the middle of the handle
        t.add(g_cyl(0.0095, 0.0095, 0.004, M_at(dx + (i * 2 - 1) * 0.0295, THR_LEN, 0, ry=R(90)), seg=12), "black_plastic")
    # engine run switches behind the slots
    M = pl(0.3355, S_KNEE - 0.0015, -0.0205, COL - 0.0005)
    decal("L   ENG RUN   R", 0.06, 0.005, P_(M, 0, 0.02, 0)); decal("OFF", 0.016, 0.0042, P_(M, 0, -0.021, 0))
    for u in (-0.0225, 0.0225):
        toggle(M, u, -0.002, up=False, hid="ped.eng_run." + "LR"[u > 0], g="ENG RUN", nm="ENG RUN " + "LR"[u > 0]); D.add(g_cyl(0.0022, 0.0022, 0.03, P_(M, u * 2.05, -0.002, 0.008, rx=R(90)), seg=8), "satin_metal")
    # speed brake: slot with its scale, lever canted toward the captain
    M = pl(0.1925, S_KNEE - 0.0015, -COL + 0.0005, -0.0215)
    c0, c1 = cross(SB_S, SB_H, -12), cross(SB_S, SB_H, 23)
    slot(c0 - 0.016, c1 + 0.016, SB_U, 0.012)
    for k, lg in enumerate(("0", "1/4", "1/2", "3/4", "MAX")):
        s = c0 + (c1 - c0) * k / 4
        decal(lg, 0.012, 0.0048, DK(s, SB_U - 0.0165)); D.add(g_box(0.004, 0.0007, 0.0003, DK(s, SB_U - 0.0085, 0.0002), bev=0, seg=1), "knob_white")
    decal(["↑"] + list("RETRACT"), 0.006, 0.05, DK(c0 + 0.018, SB_U + 0.0165))
    decal("FLIGHT\nSPOILER", 0.034, 0.0105, DK(0.366, -0.0497))
    sb = part("speedbrake", loc=tuple(DK(SB_S, SB_U, -SB_H).translation))
    sb.add(g_box(0.008, 0.116, 0.012, M_at(0, 0.058, 0), bev=0.002, seg=1), "satin_metal")
    G = M_at(0, 0.113, 0, rz=R(19.7))
    sb.add(g_box(0.019, 0.004, 0.027, G @ Matrix.Translation((0, 0.002, 0)), bev=0.0008, seg=1), "chrome")
    sb.add(g_box(0.018, 0.090, 0.026, G @ Matrix.Translation((0, 0.049, 0)), bev=0.003, seg=2), "knob_black")
    sb.add(g_box(0.021, 0.028, 0.029, G @ Matrix.Translation((0, 0.106, 0)), bev=0.004, seg=2), "satin_metal")
    sb.add(g_box(0.012, 0.002, 0.017, G @ Matrix.Translation((0, 0.1202, 0)), bev=0, seg=1), "black_plastic")

# ---------------------------------------------------------------- level deck: audio / radio / trim panels, brake and flap levers
AUDIO = (("VHF 1", "VHF 2", "VHF 3", "HF 1", "HF 2", "SAT", "CAB"), ("NAV 1", "NAV 2", "ADF 1", "ADF 2", "DME 1", "DME 2", "MKR"),
         ("INT", "PA", "SPKR", "HDPH", "VOX", "ID", "EMER"))
def audio(s0, s1, cu, tag):
    M = pl(s0, s1, cu - COL + 0.0005, cu + COL - 0.0005)
    for j, row in enumerate(AUDIO):
        for i, lg in enumerate(row): pknob(M, -0.0585 + 0.0195 * i, 0.021 - 0.027 * j, lg, hid="ped.aud.%s.%s" % (tag, slug(lg)), g="AUDIO " + tag.upper())
    D.add(g_cyl(0.002, 0.002, 0.0012, P_(M, -0.069, 0.044, 0.0006), seg=8), "led_green")

FLAP_S, FLAP_H, FLAP_U = 0.482, 0.090, 0.0525    # flap lever pivot: station, depth under the level deck
def levers(s0, s1):
    """Centre column aft of the quadrant: parking-brake lever in a well, flap lever in its gated slot."""
    uw = 0.027
    M = pl(s0, s1, -COL + 0.0005, uw - 0.0005)
    well = prof_rrect(0.066, 0.150, 0.016, 4, cy=0.012)
    S.add(g_prism(well, 0.0012, M @ Matrix.Translation((0, 0, 0.0012))), "rubber")
    S.add(g_sweep([(x, y, 0.003) for x, y in well], prof_rrect(0.006, 0.006, 0.002, 1), up=(0, 0, 1), closed=True, M=M), "panel_grey")
    hot("ped.park", P_(M, 0, -0.005, 0), "lever", 0.03, 0.105, "PARK BRAKE", "PEDESTAL", **{"def": 0})
    L = P_(M, 0, -0.048, 0, rx=R(-58))                                                                 # lever lying forward out of the well
    D.add(g_cyl(0.013, 0.011, 0.02, L @ Matrix.Translation((0, 0, 0.008)), seg=16), "chrome")
    D.add(g_cyl(0.0085, 0.0085, 0.012, L @ Matrix.Translation((0, 0, 0.024)), seg=14), "switch_red")
    D.add(g_cyl(0.0085, 0.0095, 0.085, L @ Matrix.Translation((0, 0, 0.0725)), seg=14, bev=0.002), "knob_black")
    decal("PARK BRAKE", 0.05, 0.0055, P_(M, 0, -0.078, 0))
    M = pl(s0, s1, uw + 0.0005, COL - 0.0005)
    zs = [FLAP_S + FLAP_H * math.tan(R(a)) for a in (-12, -1, 10, 21)]
    slot(zs[0] - 0.018, zs[-1] + 0.02, FLAP_U + 0.006, 0.012)
    decal("FLAPS", 0.03, 0.006, DK(zs[0] - 0.032, FLAP_U))
    for s, lg in zip(zs, ("0", "6", "16", "30")):
        decal(lg, 0.011, 0.0055, DK(s, FLAP_U - 0.0145)); D.add(g_box(0.005, 0.0008, 0.0003, DK(s, FLAP_U - 0.0045, 0.0002), bev=0, seg=1), "knob_white")
    fl = part("flap_lever", loc=tuple(DK(FLAP_S, FLAP_U + 0.006, -FLAP_H).translation))
    fl.add(g_box(0.007, 0.160, 0.014, M_at(0, 0.080, 0), bev=0.002, seg=1), "satin_metal")
    fl.add(g_box(0.046, 0.020, 0.030, M_at(-0.004, 0.166, 0), bev=0.006, seg=2), "satin_metal")

def side_panels(S4, S5, S6, S7):
    audio(*S4, -KB_U, "l"); audio(*S4, KB_U, "r"); audio(*S6, -KB_U, "c")
    # display / lighting controls (captain's side)
    M = pl(*S5, -KB_U - COL + 0.0005, -KB_U + COL - 0.0005)
    for u, lg in ((-0.046, "PFD"), (0.0, "MFD"), (0.046, "EICAS")): rknob(M, u, 0.033, r=0.0065, h=0.012, lg=lg, hid="ped.disp." + lg, g="DISPLAY / LIGHTING")
    rknob(M, -0.044, -0.011, r=0.0105, h=0.015, lg="PANEL", hid="ped.disp.PANEL", g="DISPLAY / LIGHTING"); rknob(M, 0.044, -0.011, r=0.0105, h=0.015, lg="FLOOD", hid="ped.disp.FLOOD", g="DISPLAY / LIGHTING"); rknob(M, 0.0, -0.011, r=0.0065, h=0.012, lg="INTEG", hid="ped.disp.INTEG", g="DISPLAY / LIGHTING")
    for k, lg in enumerate(("ADC", "IRS", "FMS", "DCP", "TEST")): cap(M, -0.052 + 0.026 * k, -0.042, 0.019, 0.011, lg=lg, hid="ped.test." + lg, g="DISPLAY / LIGHTING")
    # radio tuning (first officer's side): two rows of rotaries and a row of headset jacks
    M = pl(*S5, KB_U - COL + 0.0005, KB_U + COL - 0.0005)
    for j, row in enumerate((("COM 1", "COM 2", "COM 3"), ("NAV 1", "NAV 2", "ADF"))):
        for i, lg in enumerate(row): rknob(M, -0.046 + 0.046 * i, 0.028 - 0.036 * j, r=0.0085, h=0.013, lg=lg, arc=True, hid="ped.rad." + slug(lg), g="RADIO TUNING")
    for i, lg in enumerate(("HDPH", "MIC", "HDPH", "MIC")):
        D.add(g_cyl(0.0068, 0.0068, 0.003, P_(M, -0.051 + 0.034 * i, -0.043, 0.0015), seg=14), "satin_metal")
        D.add(g_cyl(0.0042, 0.0042, 0.0034, P_(M, -0.051 + 0.034 * i, -0.043, 0.0017), seg=10), "rubber")
        decal(lg, 0.02, 0.0042, P_(M, -0.051 + 0.034 * i, -0.0325, 0))
    # cabin temperature and emergency panels behind it
    sm = S6[0] + 0.058
    M = pl(S6[0], sm, KB_U - COL + 0.0005, KB_U + COL - 0.0005)
    for u, lg in ((-0.046, "CKPT"), (0.0, "FWD CAB"), (0.046, "AFT CAB")): rknob(M, u, -0.006, r=0.0085, h=0.013, lg=lg, arc=True, hid="ped.cabin." + slug(lg), g="CABIN TEMP")
    M = pl(sm + 0.002, S7[1], KB_U - COL + 0.0005, KB_U + COL - 0.0005)
    korry(M, -0.04, 0.012, s=0.018, top="ELT", tc="w", bot="ON", bc="a", hid="ped.emer.ELT", g="EMERGENCY", nm="ELT"); guard(M, 0.03, 0.006, "r", hid="ped.emer.EMER_DEPRESS", g="EMERGENCY", nm="EMER DEPRESS"); decal("EMER\nDEPRESS", 0.034, 0.0105, P_(M, 0.03, -0.022, 0))
    hot("ped.emer.CVR_TEST", P_(M, -0.04, -0.036, 0), "key", 0.0104, 0.0104, "CVR TEST", "EMERGENCY")
    decal("CVR TEST", 0.03, 0.0048, P_(M, -0.04, -0.022, 0)); D.add(g_cyl(0.0052, 0.0048, 0.004, P_(M, -0.04, -0.036, 0.002), seg=12), "knob_black")
    # terrain-warning keys (captain's side)
    M = pl(*S7, -KB_U - COL + 0.0005, -KB_U + COL - 0.0005)
    decal("TAWS", 0.05, 0.0055, P_(M, 0, 0.019, 0), "w", "title")
    for k, lg in enumerate(("FLAP\nOVRD", "TERR\nINHIB", "G/S\nINHIB", "GEAR\nOVRD")): key(M, -0.0525 + 0.035 * k, -0.006, 0.026, 0.017, lg, bar=True, hid="ped.taws." + slug(lg), g="TAWS", kind="pb")

def trim(s0, s1):
    M = pl(s0, s1, -COL + 0.0005, COL - 0.0005)
    decal("TRIM", 0.07, 0.006, P_(M, 0, 0.073, 0), "w", "title")
    oval = prof_rrect(0.046, 0.026, 0.0125, 4, cx=-0.036, cy=0.036)                                    # split aileron trim switch in an oval guard ring
    S.add(g_sweep([(x, y, 0.003) for x, y in oval], prof_rrect(0.004, 0.006, 0.0015, 1), up=(0, 0, 1), closed=True, M=M), "satin_metal")
    rocker(M, -0.044, 0.036, hid="ped.trim.AIL_L", g="TRIM", nm="AIL TRIM LWD"); rocker(M, -0.028, 0.036, hid="ped.trim.AIL_R", g="TRIM", nm="AIL TRIM RWD"); decal("AIL", 0.02, 0.005, P_(M, -0.036, 0.015, 0)); decal("LWD        RWD", 0.05, 0.0042, P_(M, -0.036, 0.057, 0))
    selector(M, 0.036, 0.034, r=0.015, hid="ped.trim.RUD", g="TRIM", ticks=("NL", "0", "NR"), de=1, nm="RUD TRIM"); decal("RUD", 0.02, 0.005, P_(M, 0.036, 0.008, 0)); decal("NL            NR", 0.056, 0.0042, P_(M, 0.036, 0.057, 0))
    for u, lg in ((-0.036, "CH 1"), (0.036, "CH 2")): korry(M, u, -0.03, s=0.019, top=lg, tc="w", bot="OFF", bc="a", hid="ped.trim." + slug(lg), g="TRIM")
    decal("STAB TRIM", 0.05, 0.0055, P_(M, 0, -0.008, 0), "w", "title")
    guard(M, 0.0, -0.062, "y", hid="ped.trim.PITCH_DISC", g="TRIM", nm="PITCH DISC"); decal("PITCH DISC", 0.04, 0.005, P_(M, -0.046, -0.062, 0))

# ---------------------------------------------------------------- aft end: leather pads with cup holders, stowage box with the emergency handles
PAD_TOP, CUP_R = 0.022, 0.0365                   # height of the leather pads over the deck; radius of the cup holders
def cup_pad(M, w, l, cy, n=48):
    """Leather pad (rounded rectangle w x l) with a cup holder sunk into it at (0, cy): skinned from the well's mouth across the top and down the sides."""
    def outline(i, z):                           # the pad's outline inset by i, sampled at even angles round the cup so that it skins to the circle
        sd = lambda x, y: math.hypot(max(abs(x) - w / 2 + 0.035, 0), max(abs(y) - l / 2 + 0.035, 0)) - 0.035 + i
        pts = []
        for k in range(n):
            c, s, t0, t1 = math.cos(2 * math.pi * k / n), math.sin(2 * math.pi * k / n), 0.0, w + l
            for _ in range(24):
                t = (t0 + t1) / 2
                if sd(t * c, cy + t * s) < 0: t0 = t
                else: t1 = t
            pts.append(M @ Vector((t0 * c, cy + t0 * s, z)))
        return pts
    circ = lambda r, z: [M @ Vector((r * math.cos(2 * math.pi * k / n), cy + r * math.sin(2 * math.pi * k / n), z)) for k in range(n)]
    S.add(g_loft([circ(CUP_R, PAD_TOP - 0.004), circ(CUP_R + 0.003, PAD_TOP), outline(0.008, PAD_TOP), outline(0.0025, PAD_TOP - 0.0022),
                  outline(0, PAD_TOP - 0.008), outline(0, -TB)], cap=False), "leather_trim")
    S.add(g_loft([circ(CUP_R - 0.002, -0.002), circ(CUP_R, PAD_TOP - 0.004)], cap=False), "rubber")                  # the well and its floor
    S.add(g_cyl(CUP_R - 0.002, CUP_R - 0.002, 0.001, M @ Matrix.Translation((0, cy, -0.0022)), seg=n), "rubber")
    D.add(g_torus(CUP_R + 0.0012, 0.0036, M @ Matrix.Translation((0, cy, PAD_TOP - 0.0006)), n=32, m=8), "chrome")

def aft_end(s0):
    s1 = S_END - RAIL_W - 0.004; sc, ln = (s0 + s1) / 2, s1 - s0
    for q in (-1, 1): cup_pad(DK(sc, q * KB_U), 2 * COL - 0.008, ln, -0.035)
    M = DK(sc, 0)
    S.add(g_box(2 * COL - 0.004, ln, 0.042, P_(M, 0, 0, 0.016), bev=0.008, seg=2), "carbon")
    S.add(g_box(0.13, 0.052, 0.003, P_(M, 0, ln / 2 - 0.036, 0.0375), bev=0.001, seg=1), "panel_grey_dk")
    for u, lg in ((-0.034, "RAT"), (0.034, "LG MAN REL")):
        hot("ped.aft." + slug(lg), P_(M, u, ln / 2 - 0.043, 0.043 + 0.004), "key", 0.036, 0.012, lg, "STOWAGE BOX")
        D.add(g_box(0.036, 0.012, 0.008, P_(M, u, ln / 2 - 0.043, 0.043), bev=0.003, seg=2), "switch_red")
        decal(lg, 0.05, 0.0055, P_(M, u, ln / 2 - 0.024, 0.039), "r")

def build():
    body(); display()
    for q in (-1, 1): keyboard(q * KB_U); cursor(q * KB_U, q)
    quadrant()
    k = S_KNEE + 0.002
    S4, S5, S6, S7 = (k, k + 0.106), (k + 0.108, k + 0.222), (k + 0.224, k + 0.332), (k + 0.334, k + 0.394)
    side_panels(S4, S5, S6, S7); levers(S4[0], S5[1]); trim(S6[0], S7[1]); aft_end(S7[1] + 0.006)
