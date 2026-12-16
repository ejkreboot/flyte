"""
Main instrument panel hardware, on the faces dash.py provides (centre face MP, wings MPW(side)):
three display units, the standby column (standby instrument, TAWS switches, airspeed placard) and the gear column
(gear handle and lamps, steering / horn switches, autobrake) between them, the wings' air vents, stall-pusher
plates and circuit-breaker control units, plus the light-sensor pods and the wash light under the cove.
Positions on the centre face are from the flattened drawing (u right of the centreline, v up from the display
centres); the wings are measured off the photo (x from the hinge, y up the face).
"""
from .core import *
from .shape import *

MATDEF.setdefault("panel_bezel", (0x45484d, 0.5, 0))     # display-unit frames and placards: a shade lighter than the panel face

# ---------------------------------------------------------------- local helpers
def skin(rings, M=None):
    """Skins counter-clockwise rings into an open shell, keeping the winding (bottom-up-and-inward = outward normals)."""
    b = tbm(); RV = [[b.verts.new(Vector(p)) for p in ring] for ring in rings]; m = len(rings[0])
    for r0, r1 in zip(RV, RV[1:]):
        for j in range(m): b.faces.new((r0[j], r0[(j + 1) % m], r1[(j + 1) % m], r1[j]))
    if M is not None: bmesh.ops.transform(b, matrix=M, verts=b.verts[:])
    return b
def frame(M, w, h, r, ow, oh, orr, d, rec, oc=(0.0, 0.0), ch=0.001, n=3):
    """Raised bezel w x h (corner radius r; n = 1 chamfers) standing d proud of the face, around an opening
    ow x oh centred at oc whose floor lies rec below the top. The floor itself is added by the caller."""
    ring = lambda ww, hh, rr, z, c=(0.0, 0.0): [(x, y, z) for x, y in prof_rrect(ww, hh, rr, n, c[0], c[1])]
    k = 0.0005
    return skin([ring(w, h, r, 0.0), ring(w, h, r, d - ch), ring(w - 2 * ch, h - 2 * ch, max(r - ch, ch), d),
                 ring(ow + 2 * k, oh + 2 * k, orr + k, d, oc), ring(ow, oh, orr, d - k, oc), ring(ow, oh, orr, d - rec, oc)], M)
def lathe(prof, M, seg=24):
    """Turns a profile [(r, z), ...] about local Z; list it from the outer edge inward so the faces look out along +Z."""
    return skin([[(r * math.cos(2 * math.pi * k / seg), r * math.sin(2 * math.pi * k / seg), z) for k in range(seg)] for r, z in prof], M)
def outline(M, u, v, w, h, r=0.004, t=0.0007, z=0.0):
    """Thin white line painted round a control: a flat rounded-rectangle ring."""
    ring = lambda k: [(x, y, 0.0) for x, y in prof_rrect(w - 2 * k, h - 2 * k, max(r - k, 0.0005), 3)]
    D.add(skin([ring(0.0), ring(t)], P_(M, u, v, z + 0.0003)), "knob_white")
def lab(M, u, v, w, h, text, z=0.0, c="w", s="t", dens=None):
    decal(text, w, h, P_(M, u, v, z), c, s, dens=dens)
def screw(M, u, v, z=0.0, r=0.0026):
    D.add(g_cyl(r, r * 0.7, 0.0008, P_(M, u, v, z + 0.0003), seg=10), "black_plastic")
def fastener(M, u, v, z=0.0, r=0.0043, a=None, h=0.0012):
    """Quarter-turn panel fastener: dark dished head with a slot (turned by a degrees; by default it varies with the position)."""
    a = (u * 9871 + v * 6113) % 3.14 if a is None else R(a)
    D.add(g_cyl(r, r * 0.8, h, P_(M, u, v, z + h / 2), seg=12), "black_plastic")
    D.add(g_box(r * 1.25, r * 0.22, 0.0003, P_(M, u, v, z + h + 0.0001, rz=a), bev=0, seg=1), "key_cap")
def subpanel(M, u, v, w, h, mat, d):
    """Sub-panel or placard standing d proud, with the dark seam that shows round it."""
    S.add(g_box(w + 0.0018, h + 0.0018, 0.0006, P_(M, u, v, 0.0003), bev=0, seg=1), "rubber")
    plate(M, u, v, w, h, mat, d=d)
def rule(M, u, v, w, z=0.0, t=0.0005):
    D.add(g_box(w, t, 0.0003, P_(M, u, v, z + 0.0001), bev=0, seg=1), "knob_white")
def mark(M, poly, u, v, z=0.0):
    """Flat white symbol (arrow, triangle) painted on a surface."""
    D.add(g_prism(poly, 0.0003, P_(M, u, v, z + 0.0003)), "knob_white")
def switchlight(M, u, v, s=0.0235, top=None, hid=None, g=None, nm=None):
    """Square lit push-button with the white outline painted round it; `top` is the legend on the lens (dark when off)."""
    outline(M, u, v, s, s, r=0.003, t=0.0007)
    korry(M, u, v, s=s - 0.0054, top=top, tc="w", hid=hid, g=g, nm=nm)
ARROW = [(-0.0026, -0.0033), (0.0026, -0.0033), (0.0026, -0.0004), (0.0052, -0.0004), (0.0, 0.0033), (-0.0052, -0.0004), (-0.0026, -0.0004)]
TRI = [(-0.0026, -0.0016), (0.0026, -0.0016), (0.0, 0.0018)]
def flip(poly): return [(-x, -y) for x, y in poly]

# The overhang's section comes from the dash zone (a ring from the brow edge down the cove to the lip and back);
# the fallback repeats the three points of the cove's outline used here (brow edge, front of the lip, corner under
# the lip), so this zone still builds if that module changes.
def over_ring_fallback(P, cove):
    side, p = (1 if P >= 0 else -1), abs(P); q = q_of(p); v = top_v(q)
    f = min(1.0, max(0.0, (p - 0.36) / 0.2)); bh = 0.013 + (BROW_H - 0.013) * f * f * (3 - 2 * f)      # the brow: thin piping under the module, fuller outboard
    yb = tan_y(p) - bh + 0.006
    return [dash_pt(side, p, face_a(yb) + 0.004, yb), panel_pt(side, q, v - 0.004, 0.016), panel_pt(side, q, v - 0.012, 0.012)]
try:
    from .dash import over_ring
except Exception:
    over_ring = over_ring_fallback
def cove_edges(P):
    """-> (brow edge, front of the lip, corner under the lip) of the dark cove at dash station P, in the sim frame."""
    ring = [Vector(p) for p in over_ring(P, True)]; loc = [MP.inverted() @ p for p in ring]
    iu = min((i for i in range(1, len(ring)) if loc[i].z > 0.004), key=lambda i: loc[i].y)     # lowest point that stands proud of the face
    return ring[0], ring[iu - 1], ring[iu]

# ---------------------------------------------------------------- centre face
D_UNIT, D_SUB, D_PLAC = 0.006, 0.004, 0.002      # how far the display units, sub-panels and placards stand proud of the face

def display_unit(name, u):
    hot("pnl.du." + name.split("_")[1], P_(MP, u - 0.002, -0.1330, D_UNIT + 0.0014), "key", 0.0156, 0.0118, "DU " + name.split("_")[1].upper(), "MAIN PANEL")
    """Display unit: bezel frame, recessed glass with its black mask, and the bar of soft keys under the glass."""
    ow, oh = DISP_W + 0.0045, DISP_H + 0.0045
    S.add(frame(P_(MP, u, BEZ_DV, 0), BEZ_W, BEZ_H, 0.006, ow, oh, 0.0025, D_UNIT, 0.003, oc=(0, -BEZ_DV)), "panel_bezel")
    S.add(g_box(ow, oh, 0.001, P_(MP, u, 0, D_UNIT - 0.0035), bev=0, seg=1), "display_bezel")
    screen(name, DISP_W, DISP_H, P_(MP, u, 0, D_UNIT - 0.0026))
    for x0, x1 in ((-0.1535, -0.0135), (0.0095, 0.1515)):      # each bar: a dark outline round a strip in the bezel's colour
        D.add(g_box(x1 - x0, 0.0076, 0.0008, P_(MP, u + (x0 + x1) / 2, -0.1357, D_UNIT), bev=0, seg=1), "black_plastic")
        D.add(g_box(x1 - x0 - 0.0014, 0.0062, 0.0008, P_(MP, u + (x0 + x1) / 2, -0.1357, D_UNIT + 0.0002), bev=0.0003, seg=1), "panel_bezel")
    D.add(g_box(0.0170, 0.0132, 0.0008, P_(MP, u - 0.002, -0.1330, D_UNIT), bev=0, seg=1), "black_plastic")      # the key between the bars
    key(MP, u - 0.002, -0.1330, 0.0156, 0.0118, d=D_UNIT + 0.0014, mat="panel_bezel")

def standby_column():
    cu = -0.2159
    # ---- standby instrument: mounting flange with a screw in each corner, dark body with cut corners standing on it,
    #      square glass, keys on the bezel, baro knob at the corner
    cv = 0.0883; Mi = P_(MP, 0, 0, 0.012)
    plate(MP, cu, cv, 0.0857, 0.0862, "panel_grey_dk", d=0.0045)
    S.add(frame(P_(MP, cu, cv, 0), 0.0845, 0.0850, 0.0120, 0.064, 0.065, 0.002, 0.012, 0.003, ch=0.0015, n=1), "panel_grey_dk")
    S.add(g_box(0.064, 0.065, 0.001, P_(MP, cu, cv, 0.0085), bev=0, seg=1), "display_bezel")
    screen("screen_isi", 0.060, 0.060, P_(MP, cu, cv + 0.0003, 0.0094))
    for du in (-0.0385, 0.0385):
        for dv in (-0.039, 0.039): fastener(MP, cu + du, cv + dv, 0.0045, r=0.0027)
    key(Mi, -0.2522, 0.1011, 0.0072, 0.0165, "+", d=0.002, dens=7000, hid="isi.PLUS", g="STANDBY", nm="ISI +"); key(Mi, -0.2522, 0.0750, 0.0072, 0.0165, "-", d=0.002, dens=7000, hid="isi.MINUS", g="STANDBY", nm="ISI -")
    key(Mi, -0.1978, 0.1247, 0.0124, 0.0062, "STD", d=0.0018, dens=7000, hid="isi.STD", g="STANDBY")      # on the top bezel
    key(Mi, -0.2314, 0.0508, 0.0163, 0.0068, "CAGE", d=0.0018, dens=7000, hid="isi.CAGE", g="STANDBY")
    lab(Mi, -0.2030, 0.0508, 0.0125, 0.0045, "BARO", dens=7000)
    knob(Mi, -0.1872, 0.0575, r=0.0075, h=0.009, skirt=False, hid="isi.knob", g="STANDBY", nm="BARO")
    # ---- terrain-warning switch panel
    Ms = P_(MP, 0, 0, D_SUB)
    subpanel(MP, cu, 0.0034, 0.0857, 0.0764, "panel_grey", D_SUB)
    lab(Ms, cu, 0.0372, 0.060, 0.0058, "TAWS", s="title")
    for du in (-0.0387, 0.0387):
        for v in (0.0278, -0.0203): fastener(Ms, cu + du, v)
    for u, v, t in ((-0.2347, 0.0151, "GS"), (-0.1968, 0.0151, "FLAPS"), (-0.2347, -0.0146, "TERRAIN")):
        switchlight(Ms, u, v, 0.0235, hid="pnl.taws." + t, g="TAWS", nm=t)
        lab(Ms, u, v + 0.0150, 0.026, 0.0050, t, dens=6000)
    # ---- airspeed-limits placard
    Mp = P_(MP, 0, 0, D_PLAC)
    subpanel(MP, cu, -0.0896, 0.0857, 0.1072, "panel_bezel", D_PLAC)
    lab(Mp, cu, -0.0458, 0.078, 0.0060, "AIRSPEED LIMITS - IAS (KTS)")
    lab(Mp, cu, -0.0645, 0.080, 0.0180, ["VA (SEA LEVEL) .................. 227", "VLO (L/G EXT & RET) ......... 200", "VLE (L/G EXTENDED) ......... 250"], dens=4500)
    rule(Mp, cu, -0.0760, 0.076)
    lab(Mp, cu, -0.0905, 0.080, 0.0240, ["VFE (SLATS OUT, 0 FLAPS) ..... 225", "VFE (SLATS OUT, 6 FLAPS) ..... 210", "VFE (SLATS OUT, 16 FLAPS) ... 210", "VFE (SLATS OUT, 30 FLAPS) ... 185"], dens=4500)
    rule(Mp, cu, -0.1205, 0.076)
    lab(Mp, cu, -0.1290, 0.078, 0.0062, "CREW LIFE VEST UNDER SEAT")

def gear_column():
    cu = 0.2160; Ms = P_(MP, 0, 0, D_SUB)
    subpanel(MP, cu, 0.0171, 0.0853, 0.2286, "panel_grey", D_SUB)
    lab(Ms, cu, 0.1262, 0.078, 0.0058, "GEAR AND BRAKES", s="title")      # along the top edge, above the top fasteners
    for du in (-0.0385, 0.0385):
        for v in (0.1176, 0.0217, -0.0831): fastener(Ms, cu + du, v)
    # ---- top row: nose-wheel steering toggle (red boot), horn-mute switchlight, brake-overheat reset button
    D.add(g_cyl(0.0068, 0.0068, 0.0006, P_(Ms, 0.1895, 0.0896, 0.0003), seg=16), "knob_white")
    D.add(g_cyl(0.0058, 0.0036, 0.006, P_(Ms, 0.1895, 0.0896, 0.003), seg=12), "switch_red")
    toggle(P_(Ms, 0, 0, 0.001), 0.1895, 0.0896, up=True, hid="pnl.nose_steer", g="GEAR AND BRAKES", nm="NOSE STEER")
    lab(Ms, 0.1895, 0.1058, 0.020, 0.0092, ["NOSE", "STEER"], dens=6000)
    lab(Ms, 0.1990, 0.0975, 0.009, 0.0036, "ARM", dens=7000); lab(Ms, 0.1990, 0.0822, 0.009, 0.0036, "OFF", dens=7000)
    switchlight(Ms, cu, 0.0911, 0.0235, hid="pnl.horn", g="GEAR AND BRAKES", nm="HORN")
    lab(Ms, cu, 0.1070, 0.016, 0.0046, "HORN", dens=6000)
    hot("pnl.btms_reset", P_(Ms, 0.2428, 0.0913, 0), "key", 0.015, 0.015, "BTMS OVHT WARN RESET", "GEAR AND BRAKES")
    D.add(g_cyl(0.0075, 0.0075, 0.0006, P_(Ms, 0.2428, 0.0913, 0.0003), seg=18), "knob_white")
    D.add(g_cyl(0.0067, 0.0067, 0.0012, P_(Ms, 0.2428, 0.0913, 0.0007), seg=18), "black_plastic")
    D.add(g_cyl(0.0045, 0.0042, 0.003, P_(Ms, 0.2428, 0.0913, 0.0025), seg=14, bev=0.0006), "knob_black")
    lab(Ms, 0.2420, 0.1058, 0.028, 0.0092, ["BTMS OVHT", "WARN RESET"], dens=6000)
    # ---- landing gear: legend, the three position lamps, the lever in its slot, UP / DN arrows
    lab(Ms, cu, 0.0729, 0.030, 0.0050, "LDG GEAR", dens=6000)
    lamps = part("lamp_gear")
    for u in (0.2000, 0.2160, 0.2320):
        D.add(g_box(0.0112, 0.0056, 0.0010, P_(Ms, u, 0.0646, 0.0005), bev=0.0004, seg=1), "black_plastic")
        lamps.add(g_box(0.0096, 0.0040, 0.0008, P_(Ms, u, 0.0646, 0.0011), bev=0.0003, seg=1), "lamp_green")
    pv = 0.0270      # pivot: the sim swings the lever 30 deg up or down from here, so the slot reaches further down for the wheel
    D.add(g_box(0.0165, 0.068, 0.0018, P_(Ms, 0.2162, pv - 0.004, 0.0009), bev=0.0008, seg=1), "black_plastic")
    D.add(g_box(0.0085, 0.060, 0.0004, P_(Ms, 0.2162, pv - 0.004, 0.0019), bev=0, seg=1), "rubber")
    # moving node: origin on the pivot at the panel face, lever along local +Z, rest rotation = the panel's tilt
    gh = part("gear_handle", loc=tuple(MP @ Vector((0.2162, pv, D_SUB))), rot=(R(-P_TILT), 0, 0))
    gh.add(g_box(0.0085, 0.0115, 0.040, M_at(0, 0, 0.019), bev=0.002, seg=1), "knob_black")
    gh.add(g_cyl(0.0030, 0.0030, 0.0060, M_at(-0.0068, 0.0015, 0.027, ry=R(90)), seg=10), "satin_metal")                 # lock-release trigger
    for sx in (-1, 1):                                                                                                    # side plates
        gh.add(g_cyl(0.0158, 0.0158, 0.0034, M_at(sx * 0.0080, 0, 0.047, ry=R(90)), seg=18, bev=0.0010), "knob_black")
    gh.add(g_fluted(0.0142, 0.0126, M_at(-0.0063, 0, 0.047, ry=R(90)), n=14, fd=0.07), "chrome")                          # wheel-shaped grip, treaded
    mark(Ms, ARROW, 0.2345, 0.0348); lab(Ms, 0.2345, 0.0412, 0.010, 0.0040, "UP", dens=7000)
    mark(Ms, flip(ARROW), 0.2345, 0.0036); lab(Ms, 0.2345, -0.0030, 0.010, 0.0040, "DN", dens=7000)
    # ---- down-lock release: red button in a dark well
    D.add(g_box(0.0143, 0.0190, 0.0016, P_(Ms, 0.1978, -0.0068, 0.0008), bev=0.004, seg=2), "black_plastic")
    hot("pnl.dn_lock_rel", P_(Ms, 0.1978, -0.0052, 0), "key", 0.0104, 0.0104, "DN LOCK RELEASE", "GEAR AND BRAKES")
    D.add(g_cyl(0.0052, 0.0048, 0.0035, P_(Ms, 0.1978, -0.0052, 0.0030), seg=14, bev=0.0008), "switch_red")
    lab(Ms, 0.1968, 0.0072, 0.021, 0.0078, ["DN LOCK", "RELEASE"], dens=6000)
    # ---- autobrake selector
    lab(Ms, cu, -0.0388, 0.034, 0.0050, "AUTOBRAKE", dens=6000)
    selector(Ms, 0.2159, -0.0652, r=0.0148, hid="pnl.autobrake", g="GEAR AND BRAKES", ticks=("OFF", "LO", "MED", "HI"), de=0, nm="AUTOBRAKE")
    for t, u, v in (("OFF", 0.2159, -0.0440), ("LO", 0.2282, -0.0496), ("MED", 0.2385, -0.0558), ("HI", 0.2372, -0.0655)):
        lab(Ms, u, v, 0.0095, 0.0036, t, dens=7000)
    # ---- placard under the sub-panel
    Mp = P_(MP, 0, 0, D_PLAC)
    plate(MP, cu, -0.1205, 0.0853, 0.0454, "panel_bezel", d=D_PLAC)
    lab(Mp, cu, -0.1118, 0.074, 0.0105, ["STATIC GROUND OPERATION", "PROHIBITED BETWEEN 66-80% N1"])
    rule(Mp, cu, -0.1232, 0.076)
    lab(Mp, cu, -0.1300, 0.078, 0.0062, "CREW LIFE VEST UNDER SEAT")

def cove_details():
    """Light-sensor pods on the cove above the two columns, and the blue wash light tucked under the lip."""
    for P, x0 in ((-0.2159, 0.005), (0.2160, 0.0)):      # in the photo the captain-side pod sits a little inboard of its column's centre
        A, B, _ = cove_edges(P)
        t = (A - B).normalized(); X = Vector((1, 0, 0)); n = X.cross(t)         # up the cove, across it, out of it
        f = lambda x, s, h: B + X * (x0 + x) + t * s + n * h
        # a low pad: wider at the foot, top corners rounded, its face a little proud of the cove
        # (s is measured up the cove from the front of the lip: the pads reach right down to the lip)
        foot = prof_fillet([(-0.046, 0.001), (0.046, 0.001), (0.0415, 0.0355), (-0.0415, 0.0355)], 0.007, 2)
        face = prof_fillet([(-0.044, 0.004), (0.044, 0.004), (0.0395, 0.0325), (-0.0395, 0.0325)], 0.005, 2)
        S.add(g_loft([[f(x, s, -0.002) for x, s in foot], [f(x, s, 0.006) for x, s in foot], [f(x, s, 0.009) for x, s in face]]), "panel_grey_dk")
    # wash light: a strip let into the underside of the lip, facing down the panel. It shows only 0.3 mm below the lip and
    # sits against the face, well behind the lip's front corner, so neither seat has a line of sight to it; a small
    # return just in front of it (0.7 mm deep, still behind the lip's corner as the pilots see it) also hides it from
    # a camera at panel height, so that only its glow on the top of the panel shows.
    U = MP.inverted() @ cove_edges(0.0)[2]
    D.add(g_box(1.20, 0.0016, 0.0030, P_(MP, 0, U.y + 0.0005, 0.0035), bev=0, seg=1), "led_strip")
    D.add(g_box(1.21, 0.0020, 0.0026, P_(MP, 0, U.y + 0.0003, 0.0067), bev=0, seg=1), "glareshield")

# ---------------------------------------------------------------- wings
def vent(W, x, y):
    """Eyeball air vent: polished flange, dark stepped throat with two bright rings, ball with its centre cap."""
    M = P_(W, x, y, 0)
    D.add(lathe([(0.0340, 0.0), (0.0340, 0.0032), (0.0333, 0.0048), (0.0320, 0.0055), (0.0306, 0.0052), (0.0298, 0.0042)], M, seg=32), "satin_metal")
    D.add(lathe([(0.0298, 0.0042), (0.0282, 0.0040), (0.0282, 0.0030), (0.0261, 0.0028), (0.0261, 0.0018), (0.0240, 0.0016), (0.0240, 0.0006),
                 (0.0200, 0.0006)], M, seg=32), "key_cap")
    for r, z in ((0.0290, 0.0041), (0.0271, 0.0029), (0.0250, 0.0017)):       # the throat's turned steps catch the light along their edges
        D.add(lathe([(r + 0.0005, z + 0.0002), (r - 0.0005, z + 0.0001)], M, seg=32), "satin_metal")
    D.add(g_sphere(0.0212, M @ Matrix.Translation((0, 0, 0.0005)) @ Matrix.Diagonal((1, 1, 0.19, 1)), u=20, v=8), "vent_black")
    D.add(g_cyl(0.0044, 0.0038, 0.0012, P_(M, 0, 0, 0.0048), seg=14), "black_plastic")

def stall_plate(W, side):
    """STALL PUSHER switch plate: toggle outboard, two small lamp lenses at the inboard lower corner."""
    d = 0.003; Wp = P_(W, 0, 0, d); cx, cy, w, h = side * 0.1970, 0.0617, 0.1650, 0.0560
    plate(W, cx, cy, w, h, "panel_grey_dk", d=d)
    tx, ty = side * 0.2432, 0.0620
    D.add(g_cyl(0.0088, 0.0082, 0.0012, P_(Wp, tx, ty, 0.0006), seg=18), "black_plastic")      # the switch's locking collar
    toggle(P_(Wp, 0, 0, 0.0010), tx, ty, up=True, hid="pnl.stall_pusher." + "lr"[side > 0], g="STALL PUSHER", nm="STALL PUSHER")
    lab(Wp, tx, 0.0832, 0.024, 0.0064, "STALL"); lab(Wp, tx, 0.0757, 0.024, 0.0048, "PUSHER", dens=6000)
    lab(Wp, tx - side * 0.0150, 0.0680, 0.009, 0.0038, "ON", dens=7000); lab(Wp, tx - side * 0.0155, 0.0545, 0.010, 0.0038, "OFF", dens=7000)
    fastener(Wp, side * 0.2735, 0.0455, r=0.0040); fastener(Wp, side * 0.1205, 0.0815, r=0.0040)
    for dx, yy in ((0.1215, 0.0412), (0.1338, 0.0364)):
        D.add(g_cyl(0.0030, 0.0030, 0.0010, P_(Wp, side * dx, yy, 0.0005), seg=10), "satin_metal")
        D.add(g_cyl(0.0022, 0.0018, 0.0010, P_(Wp, side * dx, yy, 0.0013), seg=10), "efb_glass")

def cb_unit(W, cx, tag):
    """Circuit-breaker control unit: dark screen with six line keys each side, a row of page keys, the guarded
    emergency-control key and the brightness keys. Both pilots have the same unit (it is not mirrored)."""
    cy, d = -0.0355, 0.004
    ow, oh, oc = 0.112, 0.086, (0.0, 0.0115)       # the screen opening
    gg = "CB " + tag.upper(); pre = "pnl.cb.%s." % tag
    S.add(frame(P_(W, cx, cy, 0), 0.242, 0.133, 0.004, ow, oh, 0.003, d, 0.0020, oc=oc), "panel_grey_dk")
    S.add(g_box(ow, oh, 0.001, P_(W, cx, cy + oc[1], d - 0.0025), bev=0, seg=1), "display_bezel")
    U = P_(W, cx, cy, d)
    S.add(frame(P_(U, 0, oc[1], -0.0002), ow + 0.0070, oh + 0.0070, 0.0045, ow, oh, 0.003, 0.0016, 0.0016, ch=0.0008), "black_plastic")   # raised rim round the glass, concentric with it
    for sx in (-1, 1):
        for y in (0.0425, 0.0150, -0.0130, -0.0415): fastener(U, sx * 0.1145, y, r=0.0058, h=0.0022)
        D.add(g_box(0.0190, 0.0580, 0.0006, P_(U, sx * 0.0925, 0.0115, 0.0003), bev=0.0003, seg=1), "inset_grey")       # the line keys' strip
        for k in range(6):
            y = 0.0345 - k * 0.0092
            key(U, sx * 0.0925, y, 0.0125, 0.0064, d=0.0028, hid=pre + "LR"[sx > 0] + str(k + 1), g=gg, nm="%s%d" % ("LR"[sx > 0], k + 1))
            D.add(g_box(0.0050, 0.0008, 0.0003, P_(U, sx * 0.0925, y, 0.0029), bev=0, seg=1), "knob_white")
            rule(U, sx * 0.0715, y, 0.0200)
    for k, t in enumerate(("STAT", "SYS", "BUS", ["PREV", "PAGE"], ["NEXT", "PAGE"], "CNTL", "TEST")):
        key(U, -0.0900 + k * 0.0213, -0.0535, 0.0172, 0.0122, t, d=0.003, dens=7000, hid=pre + slug(t), g=gg)
    lab(U, -0.0687, -0.0410, 0.062, 0.0046, "CIRCUIT BREAKER", s="title", dens=6000)
    lab(U, 0.0272, -0.0410, 0.040, 0.0046, "SYSTEM", s="title", dens=6000)
    # guarded emergency-control key: white line round a dark well, red cap
    gx, gy = 0.0710, -0.0530
    outline(U, gx, gy, 0.0295, 0.0225, r=0.0055, t=0.0008)
    D.add(g_box(0.0255, 0.0185, 0.0012, P_(U, gx, gy, 0.0006), bev=0.004, seg=2), "black_plastic")
    key(U, gx, gy, 0.0190, 0.0122, ["EMER", "CNTL"], d=0.0036, mat="switch_red", dens=8000, hid=pre + "EMER_CNTL", g=gg)
    lab(U, gx, -0.0385, 0.010, 0.0036, "BUS", dens=7000); lab(U, 0.0815, -0.0345, 0.010, 0.0036, "BRT", dens=7000)
    for y, poly, bn in ((-0.0300, TRI, "BRT_UP"), (-0.0388, flip(TRI), "BRT_DN")):
        key(U, 0.0945, y, 0.0110, 0.0074, d=0.003, hid=pre + bn, g=gg); mark(U, poly, 0.0945, y, 0.003)

def build():
    for name, u in (("screen_capt", -DISP_PITCH), ("screen_ctr", 0.0), ("screen_fo", DISP_PITCH)): display_unit(name, u)
    standby_column()
    gear_column()
    cove_details()
    for side in (-1, 1):
        W = MPW(side)
        vent(W, (-0.0612, 0.0650)[side > 0], 0.0650)
        stall_plate(W, side)
        cb_unit(W, side * 0.1855, "lr"[side > 0])
