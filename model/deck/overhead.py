"""
Overhead: the carbon housing at the top of the windshield (reading-light plates, eyeball flood lights, the folded
standby compass in its pocket, NO SMOKING sign), the switch panel behind it and the stub down to the centre post.

Built to the profile in shape.py: front lip OVH_A, up the steep front face to the knee OVH_K, then aft at a shallow
slope to OVH_B. Two frames lie on that profile, FR on the front face and MN on the main face: origin on the
centreline at the face's forward end, x right, y up the face (aft), z out of the face (down). Text "up" is +y: it
reads upright for a pilot who looks up and forward at the panel.
The photo shows the housing only on the lowest T_H of the front face; the switch panels start right above it, so
the first rows of switches are on the front face and the rest carry on along the main face. At the aft end the two
outer columns stop short for a carbon corner plate with a big flood light each; the inner columns run on between them.
"""
from .core import *
from .shape import *

T_H = 0.140               # the carbon housing covers the front face from the lip up to here
S_AFT = 0.778             # the switch field ends here on the main face; a carbon cap closes the aft end
HW_IN = 0.350             # half-width of the switch field = inner edge of the carbon side rails
SURF, FLOOR = 0.003, -0.004   # carbon surfaces stand just proud of the profile; the field's floor is let into it (plate faces at 0)
DEPTH = 0.07              # how far the box reaches up behind its underside (hidden by the ceiling liner)
def hw(t):                # outer half-width: flares a little up the housing (measured on the photo: wider than OVH_HW)
    return OVH_HW + 0.012 + 0.018 * min(1.0, max(0.0, t / 0.15))
# the rolled chin under the housing, from the windshield header round to the front face, as (y, z)
CHIN = [(0.235, -0.606), (0.205, -0.603), (0.190, -0.597), (0.1815, -0.587), (0.1785, -0.573), (0.1810, -0.557), (0.1880, -0.5395)]

def face(p, q):
    """Frame on the underside between two profile points (y, z), and the length of that face."""
    d = Vector((0, q[0] - p[0], q[1] - p[1]))
    return Matrix.Translation((CL, p[0], p[1])) @ Matrix.Rotation(R(90) - math.atan2(d.y, d.z), 4, "X"), d.length
def inset(P, d):
    """Moves each point of a closed section [(y, z)] d metres into the section."""
    n = len(P); area = sum(P[i][0] * P[(i + 1) % n][1] - P[(i + 1) % n][0] * P[i][1] for i in range(n)); out = []
    for i in range(n):
        a, p, c = Vector(P[i - 1]), Vector(P[i]), Vector(P[(i + 1) % n])
        e1, e2 = (p - a).normalized(), (c - p).normalized()
        m = Vector((-e1.y, e1.x)) + Vector((-e2.y, e2.x))
        if m.length < 1e-6: m = Vector((-e1.y, e1.x))
        m.normalize(); out.append(tuple(p + m * (d if area > 0 else -d)))
    return out
def lathe(prof, M, seg=20, cap=False):
    """Surface of revolution about the frame's z axis from [(radius, z)]."""
    return g_loft([[M @ Vector((r * math.cos(2 * math.pi * k / seg), r * math.sin(2 * math.pi * k / seg), z)) for k in range(seg)] for r, z in prof], cap=cap)
def disc(r, M, seg=16):
    b = tbm(); b.faces.new([b.verts.new(M @ Vector((r * math.cos(2 * math.pi * k / seg), r * math.sin(2 * math.pi * k / seg), 0))) for k in range(seg)]); return b
def bead(M, pts, sec=(0.005, 0.006), closed=True, sink=0.2):
    """Raised bead along an outline [(x, y)] on a face: sec = (width, height), `sink` of its height let into the face."""
    return g_sweep([M @ Vector((x, y, 0)) for x, y in pts], prof_rrect(sec[0], sec[1], min(sec) * 0.4, 2, cy=sec[1] * (0.5 - sink)),
                   up=tuple(M.to_3x3() @ Vector((0, 0, 1))), closed=closed)
def loop(M, w, h, r, cx=0.0, cy=0.0, sec=(0.005, 0.006), n=3):
    """Raised rim along a rounded rectangle on a face."""
    return bead(M, prof_rrect(w, h, r, n, cx, cy), sec)

def eyeball(M, k=1.0, lean=0.0, tilt=0.0, seg=24):
    """Flood light: polished flange flat on the face, a funnel that narrows out of it and a swivelling eyeball in its mouth."""
    D.add(lathe([(0.0415 * k, 0), (0.0415 * k, 0.002 * k), (0.039 * k, 0.0038 * k), (0.032 * k, 0.0038 * k)], M, seg), "chrome")
    A = M @ Matrix.Rotation(lean, 4, "Y")
    D.add(lathe([(0.035 * k, -0.009 * k), (0.032 * k, 0.002 * k), (0.0265 * k, 0.010 * k), (0.0225 * k, 0.019 * k), (0.0205 * k, 0.027 * k)], A, seg), "satin_metal")
    B = A @ Matrix.Translation((0, 0, 0.029 * k)) @ Matrix.Rotation(tilt, 4, "X")
    D.add(lathe([(0.0185 * k, -0.006 * k), (0.0215 * k, 0.001 * k), (0.0222 * k, 0.008 * k), (0.0215 * k, 0.014 * k), (0.0185 * k, 0.0185 * k), (0.0155 * k, 0.0165 * k)], B, seg), "chrome")
    D.add(disc(0.0156 * k, B @ Matrix.Translation((0, 0, 0.0165 * k)), seg), "efb_glass")

def reading_light(M, side):
    """READING LIGHT plate (frame at its centre): rotary dimmer with a pointer, two lamps above, a push-button below."""
    S.add(g_box(0.066, 0.062, 0.004, P_(M, 0, 0, 0.002), bev=0.0012, seg=1), "panel_grey_dk")
    Mz = M @ Matrix.Translation((0, 0, 0.004))
    hot("ovh.READING_LIGHT.DIM_" + "LR"[side > 0], P_(Mz, 0, -0.011, 0), "knob", 0.026, 0.026, "READING LIGHT " + "LR"[side > 0], "READING LIGHT")
    D.add(g_cyl(0.0128, 0.0122, 0.005, P_(Mz, 0, -0.011, 0.0025), seg=16), "knob_black")
    D.add(g_cyl(0.0115, 0.0100, 0.024, P_(Mz, 0, -0.011, 0.017), seg=16, bev=0.0015), "knob_black")
    D.add(g_box(0.0014, 0.010, 0.0006, P_(Mz, 0, -0.0155, 0.0292), bev=0, seg=1), "knob_white")
    for dx in (-0.011, 0.011): D.add(g_cyl(0.0042, 0.0042, 0.0016, P_(Mz, dx, 0.0245, 0.0008), seg=10), "korry_cap")
    D.add(g_cyl(0.0048, 0.0048, 0.002, P_(Mz, -side * 0.022, -0.021, 0.001), seg=10), "korry_cap")
    decal("READING LIGHT", 0.052, 0.0062, P_(Mz, 0, 0.0155, 0), dens=DENS_F)
    decal([""], 0.040, 0.040, P_(Mz, 0, -0.011, 0), s="arc", dens=DENS_M)
    decal("OFF", 0.010, 0.0038, P_(Mz, -0.024, -0.004, 0), dens=DENS_F)
    decal("BRT", 0.010, 0.0038, P_(Mz, 0.024, -0.004, 0), dens=DENS_F)

# switch hardware: lighter versions of the core parts (there are about 150 controls up here, further from the eye than the panel's)
def pb(M, u, v, s=0.016, top=None, tc="a", bot=None, bc="w", dens=None, hid=None, g=None, nm=None):
    if hid: hot(hid, P_(M, u, v, 0), "pb", s + 0.004, s + 0.004, nm, g, top=top, bot=bot, tc=tc if top else None, bc=bc if bot else None, **{"def": 0})
    D.add(g_box(s + 0.004, s + 0.004, 0.004, P_(M, u, v, 0.002), bev=0), "black_plastic")
    D.add(g_box(s, s, 0.0035, P_(M, u, v, 0.0052), bev=0.0007, seg=1), "korry_cap")
    if top: decal(top, s * 0.8, s * 0.3, P_(M, u, v + s * 0.2, 0.0072), tc, dens=dens)
    if bot: decal(bot, s * 0.8, s * 0.3, P_(M, u, v - s * 0.2, 0.0072), bc, dens=dens)
def tog(M, u, v, up=True, hid=None, g=None, nm=None):
    D.add(g_cyl(0.0052, 0.0052, 0.003, P_(M, u, v, 0.0015), seg=6), "satin_metal")
    B = P_(M, u, v, 0.003) @ Matrix.Rotation(R(-20 if up else 20), 4, "X"); tg = D
    if hid:
        hot(hid, P_(M, u, v, 0), "tog", 0.014, 0.022, nm, g, **{"def": 1 if up else 0})
        if MV: tg = mvpart(hid, P_(M, u, v, 0.003)); B = Matrix()      # the bat is built straight along +Z, pivot at its foot
    tg.add(g_cyl(0.0017, 0.0025, 0.018, B @ Matrix.Translation((0, 0, 0.009)), seg=8), "chrome")
    tg.add(g_sphere(0.0027, B @ Matrix.Translation((0, 0, 0.0185)), u=8, v=5), "chrome")
def sel(M, u, v, r=0.0095, hid=None, g=None, ticks=None, de=0, nm=None):
    D.add(g_cyl(r, r * 0.94, 0.005, P_(M, u, v, 0.0025), seg=16), "knob_black")
    O = P_(M, u, v, 0); tg = D
    if hid:
        hot(hid, O, "sel", 2 * r, 2 * r, nm, g, ticks=ticks, **{"def": de})
        if MV: tg = mvpart(hid, O); O = Matrix()
    tg.add(g_box(r * 0.55, r * 2.2, 0.009, O @ M_at(0, 0, 0.0095), bev=0.0018, seg=1), "knob_black")
    tg.add(g_box(0.0011, r * 0.85, 0.0005, O @ M_at(0, r * 0.6, 0.0142), bev=0, seg=1), "knob_white")
def dual(M, u, v, r=0.008, h=0.011, hid=None, g=None, nm=None):
    if hid: hot(hid, P_(M, u, v, 0), "knob", 2 * r * 1.2, 2 * r * 1.2, nm, g)
    D.add(g_fluted(r, h * 0.5, P_(M, u, v, 0), n=12), "knob_black")
    D.add(g_fluted(r * 0.64, h * 0.5 + 0.001, P_(M, u, v, h * 0.5), n=10), "knob_black")

GRP = ""                  # title of the panel being filled: the group part of the control ids
def place(M, kind, u, v, nm, o, sp, dn, fine):
    """One control of the switch field with its legends (frame on the plate face); fine = the core's fuller hardware."""
    lw = min(0.034, sp * 0.96)
    hid = "ovh.%s.%s" % (slug(GRP), slug(nm)); g = GRP
    if kind == "pb":
        (korry if fine else pb)(M, u, v, top=o.get("top", "FAIL"), tc=o.get("tc", "a"), bot=o.get("bot", "OFF"), bc=o.get("bc", "w"), dens=dn, hid=hid, g=g, nm=nm)
        decal(nm, lw, 0.005, P_(M, u, v + 0.0145, 0.0), dens=dn)
    elif kind == "tog":
        (toggle if fine else tog)(M, u, v, up=o.get("up", True), hid=hid, g=g, nm=nm)
        decal(nm, lw, 0.005, P_(M, u, v + 0.0135, 0.0), dens=dn)
        decal(o.get("a", "ON"), 0.01, 0.0038, P_(M, u + 0.011, v + 0.006, 0.0), dens=dn)
    elif kind == "sel":
        tk = o.get("ticks", ("OFF", "AUTO", "ON"))
        de = o.get("def", next((i for i, t in enumerate(tk) if t in ("AUTO", "NORM")), 0))
        (selector if fine else sel)(M, u, v, r=0.0095, hid=hid, g=g, ticks=tk, de=de, nm=nm)
        decal(nm, lw, 0.005, P_(M, u, v - 0.0155, 0.0), dens=dn)
        for k, t in enumerate(tk):
            a = R(-60 + 120 * k / max(1, len(tk) - 1))
            decal(t, 0.012, 0.0036, P_(M, u + 0.0155 * math.sin(a), v + 0.0155 * math.cos(a), 0.0), dens=dn)
    elif kind == "knob":
        dual(M, u, v, hid=hid, g=g, nm=nm)
        decal(nm, lw, 0.005, P_(M, u, v - 0.0145, 0.0), dens=dn)
    elif kind == "fire":
        hot(hid, P_(M, u, v, 0), "guard", 0.036, 0.014, nm, g, **{"def": 0})
        D.add(g_box(0.008, 0.008, 0.012, P_(M, u, v, 0.006), bev=0.002), "chrome")
        D.add(g_box(0.036, 0.014, 0.014, P_(M, u, v, 0.018), bev=0.003), "switch_red")
        decal(nm, 0.03, 0.007, P_(M, u, v, 0.025), dens=dn)
    elif kind == "guard":
        guard(M, u, v, o.get("col", "r"), hid=hid, g=g, nm=nm)
        decal(nm, 0.036, 0.005, P_(M, u, v + 0.0185, 0.0), dens=dn)

CAP_ON = {"top": "", "bot": "ON", "bc": "c"}
OVH = [  # rows front to aft, four columns left to right: (title, [(kind, names, options)]), the lines of a group aft to front
    [("EXTERIOR LIGHTS", [("tog", ["LDG L", "LDG N", "LDG R", "TAXI"], {}), ("tog", ["NAV", "BCN", "STROBE", "LOGO"], {}), ("tog", ["WING", "RECOG", "TAIL"], {})]),
     ("WIPERS", [("sel", ["L WIPER", "R WIPER"], {"ticks": ("OFF", "SLOW", "FAST")}), ("pb", ["WASH L", "WASH R"], CAP_ON)]),
     ("PROBES", [("pb", ["PROBE 1", "PROBE 2", "PROBE 3", "PROBE 4"], {}), ("tog", ["TEST"], {"a": "TEST"})]),
     ("WINDSHIELD HEAT", [("pb", ["L WSHLD", "R WSHLD", "L SIDE", "R SIDE"], {}), ("sel", ["DEFOG"], {"ticks": ("OFF", "LO", "HI")})])],
    [("ELECTRICAL", [("pb", ["BATT 1", "BATT 2", "EXT AC", "APU GEN"], {}), ("pb", ["GEN 1", "GEN 2", "GEN 3", "GEN 4"], {}), ("pb", ["AC TIE", "DC TIE", "ESS", "SHED"], {"top": "", "bot": "AUTO", "bc": "c"})]),
     ("AC POWER", [("pb", ["IDG 1", "IDG 2"], {"top": "DISC", "bot": ""}), ("guard", ["RAT DEPLOY"], {"col": "r"})]),
     ("FUEL", [("pb", ["L BOOST", "XFEED", "R BOOST"], {}), ("pb", ["L XFER", "AUTO", "R XFER"], {"top": "", "bot": "MAN", "bc": "c"}), ("knob", ["L TEMP", "R TEMP"], {})]),
     ("FUEL HEAT", [("sel", ["L HTR", "R HTR"], {}), ("pb", ["RECIRC", "TEST"], CAP_ON)])],
    [("HYDRAULICS", [("pb", ["1A", "2A", "3A", "3B"], {}), ("pb", ["1B", "2B", "PTU", "SOV"], {"top": "", "bot": "AUTO", "bc": "c"})]),
     ("ENGINE START", [("pb", ["START L", "IGN", "START R"], CAP_ON), ("tog", ["L RUN", "R RUN"], {"a": "RUN"})]),
     ("FIRE PROTECTION", [("fire", ["L ENG", "APU", "R ENG"], {}), ("pb", ["BTL 1", "TEST", "BTL 2"], {"top": "", "bot": "ARM", "bc": "a"})]),
     ("APU", [("pb", ["MASTER", "START", "BLEED"], CAP_ON), ("tog", ["DOOR", "LOAD"], {"a": "AUTO"})])],
    [("ANTI-ICE", [("pb", ["WING", "L COWL", "R COWL"], {}), ("sel", ["MODE"], {"ticks": ("OFF", "AUTO", "ON")})]),
     ("BLEED AIR", [("pb", ["L BLEED", "ISOL", "R BLEED"], {}), ("pb", ["L PACK", "RAM AIR", "R PACK"], {})]),
     ("AIR CONDITIONING", [("sel", ["CKPT", "FWD", "MID", "AFT"], {"ticks": ("C", "AUTO", "W")}), ("pb", ["RECIRC", "FAN"], CAP_ON)]),
     ("PRESSURIZATION", [("sel", ["LDG ELEV"], {"ticks": ("DN", "AUTO", "UP")}), ("pb", ["MAN", "DUMP"], {"top": "", "bot": "ON", "bc": "a"}), ("guard", ["EMER DEPRESS"], {"col": "y"})])],
    [("OXYGEN", [("pb", ["PASS O2", "CREW O2"], CAP_ON), ("sel", ["MASK"], {"ticks": ("NORM", "100%", "EMER")})]),
     ("AVIONICS", [("pb", ["DU 1", "DU 2", "DU 3", "DU 4"], {}), ("pb", ["AHRS 1", "AHRS 2", "ADC 1", "ADC 2"], {})]),
     ("FLIGHT CONTROLS", [("pb", ["SPOILER", "STAB", "RUDDER"], {}), ("pb", ["AIL", "ELEV", "FBW"], {"top": "", "bot": "NORM", "bc": "g"})]),
     ("CABIN", [("tog", ["SEAT BELT", "NO SMOKE"], {}), ("tog", ["EMER LTS", "CALL"], {"a": "ARM"})])],
    [("COCKPIT LIGHTS", [("sel", ["DOME", "STORM"], {"ticks": ("OFF", "DIM", "BRT")}), ("knob", ["FLOOD", "PANEL", "INTEG"], {})]),
     ("RECORDERS", [("pb", ["CVR TEST", "ERASE"], {"top": "", "bot": ""}), ("tog", ["FDR EVENT"], {"a": "MARK"})]),
     ("COMMUNICATIONS", [("pb", ["SATCOM", "HF 1", "HF 2", "VHF 3"], {}), ("pb", ["CALL", "CHIME"], CAP_ON)]),
     ("WINDOW HEAT", [("pb", ["L SIDE", "R SIDE"], {}), ("tog", ["TEST"], {"a": "TEST"})])],
    [None,                # the last two rows: inner columns only, between the corner plates
     ("TCAS", [("sel", ["MODE"], {"ticks": ("STBY", "TA", "TA/RA")}), ("pb", ["TEST", "ABV", "BLW"], CAP_ON)]),
     ("STALL PROTECTION", [("pb", ["L SHAKER", "R SHAKER", "PUSHER"], {})]),
     None],
    [None,
     ("TERRAIN", [("pb", ["TAWS", "GS INHB", "FLAP OVRD"], {"top": "", "bot": "INHB", "bc": "a"})]),
     ("SERVICES", [("pb", ["LAV", "GALLEY", "WATER"], {}), ("tog", ["TEST"], {"a": "TEST"})]),
     None],
]
ROWS_FRONT = 2            # this many rows sit on the front face above the housing, the rest on the main face
CP, PW, SPREAD = 0.170, 0.165, 0.138   # column pitch, plate width, width a line of controls spreads over
RP, RPF = 0.128, 0.140                 # row pitch on the main face and on the front face (plates 5 mm shorter)
DENS_F, DENS_M = 5000, 4200            # label density on the housing and the front-face rows, which the pilots see best, and on the main face

def build():
    FR, LF = face(OVH_A, OVH_K); MN, LM = face(OVH_K, OVH_B)
    KT = math.tan((math.atan2(OVH_K[0] - OVH_A[0], OVH_K[1] - OVH_A[1]) - math.atan2(OVH_B[0] - OVH_K[0], OVH_B[1] - OVH_K[1])) / 2)   # mitre at the knee
    f = lambda t, h=0.0: (*(FR @ Vector((0, t, h))).yz, t)        # section points carry t = distance up the front face, for the flare
    m = lambda s, h=0.0: (*(MN @ Vector((0, s, h))).yz, LF)
    knee = lambda h: f(LF - h * KT, h)

    # ---- the box: a centre part with the switch field let into it, and a carbon rail each side with a rounded outer edge
    def section(field):
        P = [(y, z, 0.0) for y, z in CHIN] + [f(0.045, SURF)]
        if field: P += [f(T_H - 0.004, SURF), f(T_H - 0.001, SURF - 0.002), f(T_H, FLOOR), knee(FLOOR), m(S_AFT, FLOOR), m(S_AFT + 0.001, SURF - 0.002), m(S_AFT + 0.004, SURF)]
        else: P += [knee(SURF)]
        return P + [m(LM, SURF), m(LM, -DEPTH), knee(-DEPTH), f(0.12, -0.09), (0.30, -0.600, 0.0)]
    def ring(P, side, edge, d=0.0):
        """Section P at the lateral station `edge` metres inboard of the flared outer edge (or at |u| = -edge if negative), let in by d."""
        Q = inset([p[:2] for p in P], d) if d else P
        return [Vector((CL + side * (-edge if edge < 0 else hw(p[2]) - edge), q[0], q[1])) for p, q in zip(P, Q)]
    PF, PR = section(True), section(False)
    S.add(g_loft([ring(PF, 1, -HW_IN)[::-1], ring(PF, -1, -HW_IN)[::-1]], cap=False), "carbon")
    for side in (-1, 1):
        S.add(g_loft([ring(PR, side, -HW_IN), ring(PR, side, 0.012), ring(PR, side, 0.0035, 0.0035), ring(PR, side, 0.0, 0.012)]), "carbon")
    # dark floor of the switch field (shows in the gaps between the plates)
    S.add(g_box(2 * HW_IN - 0.002, LF - T_H - 0.004, 0.001, P_(FR, 0, (T_H + LF) / 2, FLOOR + 0.0005), bev=0), "black_plastic")
    S.add(g_box(2 * HW_IN - 0.002, S_AFT - 0.002, 0.001, P_(MN, 0, S_AFT / 2, FLOOR + 0.0005), bev=0), "black_plastic")

    # ---- switch field: plates in four columns, rows from the housing aft
    rows = [(FR, T_H + 0.0035 + RPF * (k + 0.5)) for k in range(ROWS_FRONT)] + [(MN, 0.006 + RP * (k + 0.5)) for k in range(len(OVH) - ROWS_FRONT)]
    for (M, cv), cols in zip(rows, OVH):
        fine = M is FR; dn = DENS_F if fine else DENS_M; PL = (RPF if fine else RP) - 0.005
        for col, panel in enumerate(cols):
            if panel is None: continue
            (title, ctrls), cu = panel, (col - 1.5) * CP
            global GRP; GRP = title
            S.add(g_box(PW, PL, -FLOOR, P_(M, cu, cv, FLOOR / 2), bev=0.0012, seg=1), "panel_grey")
            for sx in (-1, 1):                                                      # quarter-turn fasteners
                for sy in (-1, 1): D.add(g_cyl(0.0032, 0.0032, 0.0012, P_(M, cu + sx * (PW / 2 - 0.006), cv + sy * (PL / 2 - 0.006), 0.0004), seg=6), "knob_black")
            decal(title, 0.15, 0.0062, P_(M, cu, cv + 0.053, 0), "w", "title", dens=dn)
            DV = {1: [-0.004], 2: [0.020, -0.026], 3: [0.026, -0.008, -0.042]}[len(ctrls)]
            for (kind, names, opt), dv in zip(ctrls, DV):
                n = len(names)
                for k, nm in enumerate(names):
                    place(M, kind, cu - SPREAD / 2 + SPREAD * (k + 0.5) / n, cv + dv, nm, opt, SPREAD / n, dn, fine)

    # ---- the housing's face (positions measured on the photo, as u and distance up the face from the lip)
    FS = FR @ Matrix.Translation((0, 0, SURF))
    for side in (-1, 1):
        eyeball(P_(FS, side * 0.193, 0.067, 0), lean=side * R(14), tilt=R(6))       # aimed a little outboard, at its own pilot
        reading_light(P_(FS, side * 0.279, 0.090, 0), side)
    D.add(g_cyl(0.0075, 0.0075, 0.0015, P_(FS, -0.147, 0.092, 0.0007), seg=14), "rubber")     # small sensor beside the captain's light
    # compass pocket: the folded compass's door lies in the housing between two glossy channels that run down from the
    # switch panel and join under it in a ledge on the chin, which carries the lit sign
    side_ch = [(0.0985, T_H - 0.001), (0.0965, 0.075), (0.0945, 0.036), (0.0920, 0.0275), (0.0860, 0.0225)]
    S.add(bead(FS, [(-u, t) for u, t in side_ch] + [(u, t) for u, t in reversed(side_ch)], sec=(0.0075, 0.008), closed=False, sink=0.65), "display_bezel")
    door = [(-0.0825, 0.0265), (0.0825, 0.0265), (0.0885, 0.031), (0.0905, 0.040), (0.0945, T_H - 0.004), (-0.0945, T_H - 0.004), (-0.0905, 0.040), (-0.0885, 0.031)]
    S.add(g_prism(door, 0.007, FS @ Matrix.Translation((0, 0, 0.0015)), bev=0.0008, seg=1), "carbon")
    DS = FS @ Matrix.Translation((0, 0, 0.0015))
    D.add(g_box(0.036, 0.060, 0.0006, P_(DS, -0.047, 0.0775, 0.0003), bev=0), "rubber")       # finger pull: a dished well with a tab in it
    D.add(loop(DS, 0.040, 0.064, 0.007, -0.047, 0.0775, sec=(0.0035, 0.004)), "display_bezel")
    D.add(g_box(0.020, 0.032, 0.003, P_(DS, -0.047, 0.068, 0.0015), bev=0.001, seg=1), "black_plastic")
    D.add(g_box(0.066, 0.017, 0.0008, P_(DS, 0.020, 0.089, 0.0004), bev=0), "satin_metal")
    decal(["STANDBY COMPASS", "PULL DOWN TO OPEN"], 0.062, 0.0135, P_(DS, 0.020, 0.089, 0.0008), "k", dens=DENS_F)
    for side in (-1, 1):                                                                     # the door's hinge brackets, on top of the channels
        tab = [(-0.015, T_H - 0.010), (0.015, T_H - 0.010), (0.0075, T_H + 0.005), (0.0075, T_H + 0.016), (-0.0075, T_H + 0.016), (-0.0075, T_H + 0.005)]
        D.add(g_prism([(side * 0.0985 + x, t) for x, t in tab], 0.017, FS @ Matrix.Translation((0, 0, 0.009)), bev=0.0025, seg=1), "black_plastic")
        D.add(g_cyl(0.0011, 0.0011, 0.022, P_(FS, side * 0.0985, T_H + 0.002, 0.0098, rx=R(90)), seg=6), "chrome")
    SG = P_(FS, 0, 0.0105, 0.003, rx=R(-25))                                                 # lit sign on the ledge under the pocket
    S.add(g_box(0.186, 0.023, 0.008, P_(SG, 0, 0.0005, -0.0025), bev=0.0025, seg=2), "display_bezel")
    D.add(g_box(0.148, 0.014, 0.005, P_(SG, 0, 0, 0.0025), bev=0.001, seg=1), "knob_white")
    decal("NO SMOKING", 0.132, 0.0105, P_(SG, 0, 0, 0.005), "r", dens=DENS_F)
    # stitched seams of the housing's wrap: along its top edge and down each end
    nf = tuple(FS.to_3x3() @ Vector((0, 0, 1))); st = [(-0.0004, -0.0003), (0.0004, -0.0003), (0.0004, 0.0003), (-0.0004, 0.0003)]
    for side in (-1, 1):
        pts = [(0.097, T_H - 0.006), (hw(T_H) - 0.027, T_H - 0.006), (hw(0.03) - 0.027, 0.030)]
        S.add(g_sweep([FS @ Vector((side * x, t, 0.0002)) for x, t in pts], st, up=nf), "fcp_grey")
    # aft corner plates in the outer columns, each with a larger flood light
    s0, s1, u0, u1 = 0.006 + RP * (len(OVH) - ROWS_FRONT - 2) + 0.001, S_AFT + 0.006, CP + 0.0015, HW_IN + 0.003
    for side in (-1, 1):
        S.add(g_box(u1 - u0, s1 - s0, SURF - FLOOR + 0.002, P_(MN, side * (u0 + u1) / 2, (s0 + s1) / 2, (SURF + FLOOR) / 2 - 0.001), bev=0.0015, seg=1), "carbon")
        eyeball(P_(MN, side * (u0 + HW_IN) / 2, (s0 + S_AFT) / 2, SURF), k=1.2, lean=side * R(10), tilt=R(-10))

    # ---- under the lip: the flared top of the windshield centre post, and the two clips of the visor rail
    dp = Vector((0, HDR_C.y - ws_y(0), HDR_C.z - ws_z(0))).normalized()      # the post's line, up and aft
    npost = Vector((0, -dp.z, dp.y))                                           # toward the cabin
    def post_ring(s, w, d=0.040): return [Vector((CL + a, 0.186, -0.572)) - dp * s + npost * b for a, b in prof_rrect(w, d, 0.015, 3)]
    S.add(g_loft([post_ring(s, w) for s, w in ((-0.012, 0.146), (0.022, 0.142), (0.050, 0.126), (0.080, 0.118), (0.120, 0.116))]), "post_charcoal")
    S.add(g_loft([post_ring(s, w, 0.045) for s, w in ((-0.012, 0.150), (0.004, 0.152), (0.012, 0.150))]), "display_bezel")
    for side in (-1, 1):
        x = CL + side * 0.186
        D.add(g_box(0.012, 0.036, 0.008, M_at(x, 0.172, -0.574), bev=0.001, seg=1), "black_plastic")
        D.add(g_box(0.042, 0.008, 0.010, M_at(x, 0.157, -0.574), bev=0.0015, seg=1), "black_plastic")
        D.add(g_box(0.042, 0.007, 0.010, M_at(x, 0.186, -0.574), bev=0.0015, seg=1), "black_plastic")
