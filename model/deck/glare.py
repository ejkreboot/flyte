"""
Glareshield control module, the face: the grey section plates and every control on them, placed from the
to-scale drawing (s = metres right of the centreline, v = up the face from its mid-line). The module's
body, the hood over it and the brow under it are in dash.py.

Outboard panel | display control panel + radio tuning unit | flight control panel | DCP + RTU | outboard panel.
The two DCP + RTU units are the same part (the first officer's is a translated copy, not a mirror image).
"""
from .core import *
from .shape import *

MATDEF.setdefault("glare_plate", (0x4f5154, 0.5, 0, 0.15, 0.4))   # the module's paint: darker than the pedestal's grey
MATDEF.setdefault("glare_lcd", (0x040505, 0.55, 0))                # unlit LCD glass: as black as the screen drawn on it
MATDEF.setdefault("glare_cap", (0x5a5e63, 0.55, 0))                # smooth mid-grey end caps of the plain knobs
MATDEF.setdefault("glare_knob", (0x131416, 0.5, 0, 0.15, 0.5))     # knob bodies: satin black, duller than the shared knob plastic

F = MFs                      # the plates' surface: all the hardware stands on it
PT = 0.003                   # plate thickness (MFs is this far off the module body)
GAP, EDGE = 0.0012, 0.0015   # half the dark seam between two plates; inset of the plates from the face outline
INK = "knob_white"           # engraved white linework
KNOB = "glare_knob"
UNIT_L, UNIT_R = MOD_SECTIONS["dcp_l"][0], MOD_SECTIONS["dcp_r"][0]   # left edge of each DCP + RTU unit

# ---------------------------------------------------------------- linework
def stroke(pts, w=0.0007, closed=False, lift=0.0003, t=None):
    """Engraved line: a flat mitred strip along a polyline on the face."""
    b = tbm(); P = [Vector(p) for p in pts]; n = len(P); L, Rt = [], []
    for i in range(n):
        a = P[i - 1] if (closed or i > 0) else None
        c = P[(i + 1) % n] if (closed or i < n - 1) else None
        t1 = (P[i] - a).normalized() if a is not None else (c - P[i]).normalized()
        t2 = (c - P[i]).normalized() if c is not None else t1
        tm = (t1 + t2).normalized(); k = (w / 2) / max(0.5, math.sqrt(max(0.0, (1 + t1.dot(t2)) / 2)))
        o = Vector((-tm.y, tm.x)) * k
        L.append(b.verts.new(F @ Vector((P[i].x + o.x, P[i].y + o.y, lift)))); Rt.append(b.verts.new(F @ Vector((P[i].x - o.x, P[i].y - o.y, lift))))
    for i in range(n if closed else n - 1):
        j = (i + 1) % n; b.faces.new((Rt[i], Rt[j], L[j], L[i]))
    (t or D).add(b, INK)
def arc(u, v, r, a0, a1, n=10):
    """Points of an arc about (u, v) from a0 to a1 degrees (anticlockwise from the viewer's right)."""
    return [(u + r * math.cos(R(a0 + (a1 - a0) * k / n)), v + r * math.sin(R(a0 + (a1 - a0) * k / n))) for k in range(n + 1)]
def outline(u, v, w, h, r=0.002): stroke(prof_rrect(w, h, r, 2, u, v), closed=True)
def rule(u0, v0, u1, v1, w=0.0007): stroke([(u0, v0), (u1, v1)], w)
def lab(text, u, v, w, hc=0.0036, c="w", s="t", z=0.0):
    """Legend centred at (u, v): w = width of the lettering, hc = height of its capitals (per line)."""
    n = text.count("\n") + 1
    decal(text, w * 1.08, n * hc / 0.6, P_(F, u, v, z), c, s)

# ---------------------------------------------------------------- hardware
def gkey(u, v, w, h, lg=None, d=0.0028, hc=0.0034, hid=None, g=None):
    """Black push key with rounded corners and a white legend."""
    if hid: hot(hid, P_(F, u, v, 0), "key", w, h, lg, g)
    D.add(g_prism(prof_rrect(w, h, 0.0022, 2, u, v), d, F @ Matrix.Translation((0, 0, d)), bev=0.0007, seg=1), "black_plastic")
    if lg: lab(lg, u, v, w * 0.80, hc if "\n" not in lg else hc * 0.80, z=d)
def lamp(u, v, lit=False, r=0.0015, hid=None, g="FCP"):
    if hid: hot(hid, P_(F, u, v, 0), "lamp", 0.006, 0.006, hid.split(".")[-1], g)
    D.add(g_cyl(r, r, 0.0008, P_(F, u, v, 0.0004), seg=8), "led_green" if lit else "ind_bar")
def fluted(u, v, z0, z1, r0, r1, n, A=None):
    """Knurled, slightly tapered barrel standing on the face from height z0 to z1 (A: frame of the knob's centre on the face, if not F's)."""
    ring = lambda r, z: [(P_(F, u, v, z) if A is None else A @ M_at(0, 0, z)) @ Vector(((r if k % 2 == 0 else r * 0.91) * math.cos(math.pi * k / n), (r if k % 2 == 0 else r * 0.91) * math.sin(math.pi * k / n), 0)) for k in range(2 * n)]
    return g_loft([ring(r0, z0), ring(r1, z1)])
def gknob(u, v, r, h, r2=None, h2=0.0, text=None, n=22, cap="key_cap", idx=None, hid=None, g=None, kind=None, nm=None):
    """Knurled black knob, optionally with a taller, narrower inner knob. text = (word over the top, word under the
    bottom) engraved round its smooth cap; idx = angle of the white index pip on the outer ring's shoulder.
    With an id, the inner barrel and the cap are the moving node mv.<id>."""
    if hid: hot(hid, P_(F, u, v, 0), kind or ("knob2" if r2 else "knob"), 2 * r, 2 * r, nm, g)
    D.add(fluted(u, v, 0, h, r, r * 0.95, n), KNOB); rt, z = r * 0.95, h
    if r2:
        D.add(g_cyl(rt * 0.96, r2 * 1.04, 0.0016, P_(F, u, v, z + 0.0008), seg=n), KNOB)
        if idx is not None:
            rm = 0.5 * (rt * 0.96 + r2 * 1.04) + 0.0008; sl = math.atan2(0.0016, rt * 0.96 - r2 * 1.04)
            D.add(g_box(0.0013, 0.0030, 0.0004, P_(F, u, v, z + 0.0008, rz=R(idx - 90)) @ M_at(0, rm, -0.0001, rx=-sl), bev=0, seg=1), INK)
        n2 = max(12, round(n * 0.75)); tg, A = D, None
        if hid and MV: A = P_(F, u, v, 0); tg = mvpart(hid, A)
        tg.add(fluted(u, v, z, z + h2, r2, r2 * 0.97, n2, A=Matrix() if A is not None else None), KNOB); rt, z = r2 * 0.97, z + h2
        tg.add(g_cyl(rt * 0.95, rt * 0.84, 0.0016, (M_at(0, 0, z + 0.0008) if A is not None else P_(F, u, v, z + 0.0008)), seg=n), cap)
    else:
        D.add(g_cyl(rt * 0.95, rt * 0.84, 0.0016, P_(F, u, v, z + 0.0008), seg=n), cap)
    if not text: return
    hc, rl = rt * 0.25, rt * 0.60                                # capital height; radius the letters sit on
    for word, a0, sg in ((text[0], 90, -1), (text[1], 270, 1)):  # letter by letter, feet toward the bottom of the cap
        step = min(math.degrees(hc / rl), 140.0 / max(1, len(word) - 1))
        for k, ch in enumerate(word):
            a = a0 + sg * (k - (len(word) - 1) / 2) * step
            decal(ch, hc * 1.15, hc / 0.6, P_(F, u + rl * math.cos(R(a)), v + rl * math.sin(R(a)), z + 0.0016, rz=R(a - a0)))
def pointer_knob(u, v, r, ang, hid=None, g=None, nm=None):
    """Small brightness knob: a round base under a pointer bar with a white index line, pointing at `ang` degrees.
    With an id, the bar is the moving node mv.<id> (its frame carries the rotation to `ang`)."""
    D.add(g_cyl(r, r * 0.92, 0.004, P_(F, u, v, 0.002), seg=14), KNOB)
    B = P_(F, u, v, 0, rz=R(ang - 90)); tg = D
    if hid:
        hot(hid, P_(F, u, v, 0), "knob", 2.6 * r, 2.6 * r, nm, g)
        if MV: tg = mvpart(hid, B); B = Matrix()
    tg.add(g_box(r * 0.95, r * 2.1, 0.0055, B @ Matrix.Translation((0, 0, 0.0068)), bev=0.0012, seg=1), KNOB)
    tg.add(g_box(0.0008, r * 1.0, 0.0004, B @ Matrix.Translation((0, r * 0.5, 0.0097)), bev=0, seg=1), INK)
def bezel(u, v, w, h, wi, hi, d=0.0042, mat="black_plastic", glass=True):
    """Raised frame w x h round an opening wi x hi (chamfered outside, sloping into the opening), with a glossy floor for the glass."""
    ring = lambda a, b, r, z: [F @ Vector((x, y, z)) for x, y in prof_rrect(a, b, r, 2, u, v)]
    D.add(g_loft([ring(w, h, 0.0016, 0), ring(w, h, 0.0016, d - 0.0007), ring(w - 0.0014, h - 0.0014, 0.0012, d),
                  ring(wi + 0.0014, hi + 0.0014, 0.0010, d), ring(wi, hi, 0.0006, 0.0008)]), mat)
    if glass: D.add(g_box(wi, hi, 0.0004, P_(F, u, v, 0.0010), bev=0, seg=1), "display_bezel")

def plates():
    """Mid-grey section plates standing proud of the dark body; the gaps between them read as seams."""
    S.add(g_prism(MOD_POLY, 0.0005, MF @ Matrix.Translation((0, 0, 0.0005))), "glareshield")   # black in the seams and round the edge
    lo, hi = -FH + EDGE, FH - EDGE
    for a, b in ((MOD_SECTIONS["fcp"]), (UNIT_L, MOD_SECTIONS["rtu_l"][1]), (UNIT_R, MOD_SECTIONS["rtu_r"][1])):
        plate(MF, 0, 0, 0, 0, "glare_plate", d=PT, poly=[(a + GAP, lo), (b - GAP, lo), (b - GAP, hi), (a + GAP, hi)])
    # tapered outboard plates: both curved edges inset, out to a blunt point just short of the tip
    s0, s1 = MOD_SECTIONS["out_r"][0] + GAP, MT - 0.006
    st = [s0 + (s1 - s0) * k / 30 for k in range(31)]
    for side in (-1, 1):
        poly = [(s, mbot(s) + EDGE) for s in st] + [(MT - 0.0035, 0.5 * (mtop(s1) + mbot(s1)))] + [(s, mtop(s) - EDGE) for s in reversed(st)]
        plate(MF, 0, 0, 0, 0, "glare_plate", d=PT, poly=poly if side > 0 else [(-s, v) for s, v in reversed(poly)])

def fcp():
    """Flight control panel: four readouts over their knobs, mode keys with lamps, the autopilot column in the middle."""
    for i, u in enumerate((-0.1315, -0.0562, 0.0561, 0.1312)):
        bezel(u, 0.0287, 0.0680, 0.0228, 0.0576, 0.0168)
        screen("fcp_ro_%d" % (i + 1), 0.0556, 0.0165, P_(F, u, 0.0287, 0.0013))          # 256 x 76 px canvas
    for u in (-0.0937, -0.0171, 0.0170, 0.0937): rule(u, 0.0186, u, -0.0392, 0.0010)   # dividers between the groups
    # speed
    gknob(-0.1279, -0.0046, 0.01405, 0.013, 0.0085, 0.026, ("PUSH", "IAS-MACH"), idx=104, hid="fcp.spd", g="FCP", nm="SPD")
    lab("SPD", -0.1272, 0.0131, 0.0100); lab("FMS", -0.1465, 0.0107, 0.0104); lab("MAN", -0.1063, 0.0107, 0.0104)
    rule(-0.1400, 0.0107, -0.1345, 0.0107); rule(-0.1200, 0.0107, -0.1128, 0.0107)
    # heading and lateral modes
    gknob(-0.0443, -0.0033, 0.01145, 0.010, 0.0085, 0.017, ("PUSH", "SYNC"), hid="fcp.hdg", g="FCP", kind="knob", nm="HDG")
    lab("HDG", -0.0417, 0.0114, 0.0118)
    stroke(arc(-0.0443, -0.0033, 0.0150, 140, 220, 8)); stroke(arc(-0.0443, -0.0033, 0.0150, -40, 40, 8))
    for u, v, t, i in ((-0.0805, 0.0042, "HDG", "HDG"), (-0.0805, -0.0170, "NAV", "NAV"), (-0.0805, -0.0384, "APPR", "APPR"), (-0.0561, -0.0384, "B/C", "BC"), (-0.0339, -0.0384, "1/2\nBANK", "BANK"),
                       (0.0318, 0.0042, "FLC", "FLC"), (0.0318, -0.0170, "ALT", "ALT"), (0.0318, -0.0384, "VNAV", "VNAV"), (0.1070, 0.0042, "VS", "VS")):
        gkey(u, v, 0.0160, 0.0115, t, hid="fcp." + i, g="FCP"); lamp(u, v + 0.0092, hid="lamp.fcp." + i)
    # autopilot column: lamps either side of each key, green arrows beside CPL, the guarded key under its red frame
    for v, t in ((0.0285, "AP"), (0.0077, "YD"), (-0.0132, "CPL")):
        gkey(0.0001, v, 0.0163, 0.0118, t, hid="fcp." + t, g="FCP")
        if t != "CPL": lamp(-0.0123, v, lit=(t == "YD"), hid="lamp.fcp.%s_L" % t); lamp(0.0115, v, hid="lamp.fcp.%s_R" % t)
    for sg, mat in ((-1, "led_green"), (1, "ind_bar")):
        hot("lamp.fcp.CPL_" + "LR"[sg > 0], P_(F, sg * 0.0121, -0.0141, 0), "lamp", 0.006, 0.006, "CPL", "FCP")
        D.add(g_prism([(sg * 0.0144, -0.0141), (sg * 0.0098, -0.0119), (sg * 0.0098, -0.0163)], 0.0008, F @ Matrix.Translation((0, 0, 0.0008))), mat)
    gkey(0.0008, -0.0392, 0.0172, 0.0122, "EDM", d=0.0026, hid="fcp.EDM", g="FCP")
    bezel(0.0008, -0.0392, 0.0238, 0.0200, 0.0180, 0.0130, d=0.0052, mat="switch_red", glass=False)
    for u in (-0.0078, 0.0094): D.add(g_box(0.0040, 0.0044, 0.0040, P_(F, u, -0.0268, 0.0020), bev=0.0008, seg=1), "switch_red")   # hinge lugs
    D.add(g_cyl(0.0011, 0.0011, 0.0132, P_(F, 0.0008, -0.0262, 0.0026, ry=R(90)), seg=8), "satin_metal")
    # altitude and vertical modes
    gknob(0.0703, -0.0046, 0.0147, 0.013, 0.0085, 0.026, ("PUSH", "CNCL"), idx=104, hid="fcp.alt", g="FCP", nm="ALT")
    lab("ALT", 0.0732, 0.0133, 0.0104); lab("FT", 0.0536, 0.0114, 0.0059, 0.0032); lab("M", 0.0856, 0.0114, 0.0039, 0.0032)
    rule(0.0575, 0.0114, 0.0640, 0.0114); rule(0.0775, 0.0114, 0.0828, 0.0114)
    # vertical speed: thumbwheel in a slot between two bracket arcs, panel brightness knob
    D.add(g_box(0.0130, 0.0410, 0.0020, P_(F, 0.1264, -0.0202, 0.0010), bev=0.0008, seg=1), "black_plastic")
    RW, ZC, NR = 0.047, 0.0425, 19                                  # wheel radius, depth of its axle, ribs showing
    hot("fcp.vs", P_(F, 0.1264, -0.0202, 0), "wheel", 0.013, 0.041, "VS", "FCP")
    th = math.asin(0.0190 / RW)
    prof = [((RW if k % 2 else RW * 0.98) * math.sin(-th + th * k / NR), (RW if k % 2 else RW * 0.98) * math.cos(-th + th * k / NR) - ZC) for k in range(2 * NR + 1)]
    D.add(g_prism(prof, 0.0092, P_(F, 0.1264 + 0.0046, -0.0202, 0) @ Matrix(((0, 0, 1, 0), (1, 0, 0, 0), (0, 1, 0, 0), (0, 0, 0, 1)))), KNOB)
    stroke(arc(0.1264, -0.0202, 0.0140, 125, 235, 10)); stroke(arc(0.1264, -0.0202, 0.0140, -55, 55, 10))
    lab("DN", 0.1268, 0.0030, 0.0078); lab("UP", 0.1268, -0.0440, 0.0078)
    pointer_knob(0.1598, 0.0019, 0.0056, -55, hid="fcp.brt", g="FCP", nm="BRT")
    stroke(arc(0.1598, 0.0019, 0.0088, 40, 225, 10)); rule(0.1528, -0.0051, 0.1512, -0.0067)
    lab("BRT", 0.1666, 0.0127, 0.0085)
    # flight director keys, each in a white box
    for u in (-0.1607, 0.1604):
        gkey(u, -0.0352, 0.0150, 0.0112, "FD", hid="fcp.FD_" + "LR"[u > 0], g="FCP"); outline(u, -0.0352, 0.0195, 0.0156, 0.0012)

def unit(o, tag):
    """Display control panel and radio tuning unit; o = s of the unit's left edge."""
    # display control panel: three bracketed pairs of keys, a rule, the baro knob
    for v, title, names in ((0.0370, "NAV SRC", ("NAV", "FMS")), (0.0183, "PFD", ("FULL/\nHALF", "MAP")), (-0.0001, "RANGE", ("-", "+"))):
        decal(title, 0.0350, 0.0050, P_(F, o + 0.0333, v + 0.0088, 0), "w", "title")
        for k, t in enumerate(names): gkey(o + 0.0231 + k * 0.0209, v, 0.0163, 0.0120, t, hc=0.0044 if len(t) == 1 else 0.0032, hid="dcp.%s.%s" % (tag, {"-": "RNG_DN", "+": "RNG_UP"}.get(t, slug(t))), g="DCP " + tag.upper())
    rule(o + 0.0120, -0.0089, o + 0.0544, -0.0089)
    lab("BARO", o + 0.0332, -0.0131, 0.0144); lab("IN", o + 0.0214, -0.0172, 0.0052, 0.0032); lab("HPA", o + 0.0469, -0.0172, 0.0091, 0.0032)
    stroke([(o + 0.0250, -0.0172), (o + 0.0282, -0.0172), (o + 0.0282, -0.0192)]); stroke([(o + 0.0412, -0.0172), (o + 0.0384, -0.0172), (o + 0.0384, -0.0192)])
    gknob(o + 0.0335, -0.0330, 0.0124, 0.016, 0.0084, 0.025, ("PUSH", "STD"), idx=104, hid="dcp.%s.baro" % tag, g="DCP " + tag.upper(), nm="BARO")
    stroke(arc(o + 0.0335, -0.0330, 0.0153, 140, 205, 8)); stroke(arc(o + 0.0335, -0.0330, 0.0153, -25, 40, 8))
    rule(o + 0.0561, 0.0440, o + 0.0561, -0.0448, 0.0010)                              # DCP | RTU
    # radio tuning unit: LCD between two columns of line-select keys (white dot, tick toward the glass)
    D.add(g_prism(prof_rrect(0.0803, 0.0814, 0.0033, 3, o + 0.1205, 0.0), 0.002, F @ Matrix.Translation((0, 0, 0.002)), bev=0.0006, seg=1), "glare_lcd")
    # 288 x 192 px canvas (3:2) on a nearly square glass: set high, so its three rows sit beside the upper three pairs of keys
    screen("screen_rmu_" + tag, 0.0768, 0.0512, P_(F, o + 0.1205, 0.0065, 0.0023))
    for uk, vs, u0, u1, lc in ((0.0662, (0.0268, 0.0089, -0.0089, -0.0269), 0.0733, 0.0787, "L"), (0.1769, (0.0268, 0.0090, -0.0090), 0.1626, 0.1698, "R")):
        for ik, v in enumerate(vs):
            hot("rtu.%s.%s%d" % (tag, lc, ik + 1), P_(F, o + uk, v, 0), "key", 0.0111, 0.0078, "%s%d" % (lc, ik + 1), "RTU " + tag.upper())
            D.add(g_box(0.0111, 0.0078, 0.0022, P_(F, o + uk, v, 0.0011), bev=0.0008, seg=1), "black_plastic")
            D.add(g_cyl(0.0019, 0.0019, 0.0006, P_(F, o + uk, v, 0.0025), seg=10), INK)
            rule(o + u0, v, o + u1, v)
    for v, t in ((0.0272, "TUNE/\nMENU"), (0.0094, "IDENT"), (-0.0085, "1/2")): gkey(o + 0.1952, v, 0.0168, 0.0119, t, hc=0.0032, hid="rtu.%s.%s" % (tag, slug(t)), g="RTU " + tag.upper())
    pointer_knob(o + 0.1814, 0.0385, 0.0052, 120, hid="rtu.%s.brt" % tag, g="RTU " + tag.upper(), nm="BRT")
    stroke(arc(o + 0.1814, 0.0385, 0.0075, 95, 215, 8))
    lab("BRT", o + 0.1896, 0.0456, 0.0078, 0.0030); lab("OFF", o + 0.1693, 0.0352, 0.0078, 0.0030); rule(o + 0.1652, 0.0330, o + 0.1734, 0.0330, 0.0005)
    lab("TUNE/DATA", o + 0.1828, -0.0184, 0.0287)
    gknob(o + 0.1827, -0.0327, 0.0101, 0.015, 0.0078, 0.023, cap="glare_cap", hid="rtu.%s.tune" % tag, g="RTU " + tag.upper(), nm="TUNE/DATA")
    stroke(arc(o + 0.1827, -0.0327, 0.0128, 125, 215, 8)); stroke(arc(o + 0.1827, -0.0327, 0.0128, -50, 35, 8))

def outboard(side, lw, lc):
    """Tapered outboard panel: master warning / caution lamp, roll-spoiler switchlight; the captain also has the HUD and EVS knobs."""
    U = lambda u: side * u
    # master warning (red, upper half) over master caution (amber, lower half) in one square lens
    um, vm = U(0.4253), -0.0144
    outline(um, vm, 0.0340, 0.0340, 0.0030)
    bezel(um, vm, 0.0318, 0.0318, 0.0246, 0.0246, d=0.0048)
    sd = "lr"[side > 0]
    hot("mwc." + sd, P_(F, um, vm, 0), "key", 0.0318, 0.0318, "MASTER WARNING/CAUTION", "OUTBOARD " + sd.upper())
    hot("rspl." + sd, P_(F, U(0.4626), -0.0108, 0), "pb", 0.0248, 0.0248, "ROLL SPLRS", "OUTBOARD " + sd.upper(), top="ROLL", bot="SPLRS", tc="a", bc="w", **{"def": 0})
    lw.add(g_box(0.0240, 0.0119, 0.0040, P_(F, um, vm + 0.00605, 0.0020), bev=0.0006, seg=1), "lamp_warn")
    lc.add(g_box(0.0240, 0.0119, 0.0040, P_(F, um, vm - 0.00605, 0.0020), bev=0.0006, seg=1), "lamp_caut")
    lab("WARNING", um, vm + 0.00605, 0.0190, 0.0030, "k", z=0.0040); lab("CAUTION", um, vm - 0.00605, 0.0190, 0.0030, "k", z=0.0040)
    lab("MASTER\nWARNING/CAUTION", um, 0.0121, 0.0353, 0.0030)
    D.add(g_box(0.0440, 0.0066, 0.0008, P_(F, U(0.4300), -0.0392, 0.0004), bev=0.0003, seg=1), "glare_plate")   # nameplate, left blank
    # roll spoilers: a dark lens split in two
    ur, vr = U(0.4626), -0.0108
    outline(ur, vr, 0.0268, 0.0268, 0.0026)
    bezel(ur, vr, 0.0248, 0.0248, 0.0206, 0.0212, d=0.0040)
    for dv in (-1, 1): D.add(g_box(0.0200, 0.0100, 0.0030, P_(F, ur, vr + dv * 0.0052, 0.0015), bev=0.0006, seg=1), "korry_cap")
    lab("ROLL SPLRS", ur, 0.0104, 0.0222); lab("PLT CONT" if side < 0 else "CPLT CONT", ur, -0.0311, 0.0176 if side < 0 else 0.0202)
    if side > 0: return
    # head-up display and enhanced-vision knobs: black cone, grey cap, scale arc open at the bottom
    for u, nm, lo, hi, fn, wf in ((-0.4968, "HUD", "DIM", "BRT", "PUSH/MODE", 0.0222), (-0.5363, "EVS", "MIN", "MAX", "PUSH/EVS CAL", 0.0261)):
        v = -0.0085
        hot(nm.lower() + ".knob", P_(F, u, v, 0), "knob", 0.0215, 0.0215, nm, "OUTBOARD L")
        D.add(g_cyl(0.01075, 0.0102, 0.004, P_(F, u, v, 0.002), seg=20), KNOB)
        D.add(g_cyl(0.0100, 0.0080, 0.017, P_(F, u, v, 0.0125), seg=20), KNOB)
        D.add(g_cyl(0.0072, 0.0068, 0.005, P_(F, u, v, 0.0235), seg=18, bev=0.0006), "glare_cap")
        decal("", 0.0274, 0.0274, P_(F, u, v, 0), "w", "arc")
        lab(nm, u, 0.0101, 0.0091); lab(fn, u, -0.0272, wf)
        lab(lo, u - 0.0126, -0.0208, 0.0065, 0.0026); lab(hi, u + 0.0132, -0.0208, 0.0065, 0.0026)

def build():
    plates()
    fcp()
    unit(UNIT_L, "l"); unit(UNIT_R, "r")
    lw, lc = part("lamp_master_warn"), part("lamp_master_caut")      # lit by the sim through their materials
    for side in (-1, 1): outboard(side, lw, lc)
