"""
Shared helpers for the flight deck build: materials, mesh primitives, the part list, label decals
and panel hardware (keys, knobs, switches). Zones import everything from here.
"""
import bpy, bmesh, math, os, sys, time
from mathutils import Vector, Matrix

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
def arg(name, default=None):
    return argv[argv.index(name) + 1] if name in argv else default
T0 = time.time()
def log(*a): print("[deck %5.1fs]" % (time.time() - T0), *a, flush=True)

CL = 0.55
def mx(x): return 2 * CL - x
def mirror(p): return Vector((mx(p[0]), p[1], p[2]))
R = math.radians

# ---------------------------------------------------------------- materials
# name: (colour, roughness, metallic, clearcoat, clearcoat roughness)
def lin1(c): return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
def hexlin(h): return tuple(lin1(((h >> s) & 255) / 255) for s in (16, 8, 0))
MATDEF = {
    "leather_trim": (0xb8976d, 0.5, 0, 0.2, 0.45), "leather_seat": (0xb8976d, 0.48, 0, 0.25, 0.4),
    "sidewall_pad": (0xd3cdc2, 0.82, 0), "yoke_leather": (0x232427, 0.55, 0, 0.3, 0.35),
    "panel_grey": (0x3d4045, 0.58, 0), "panel_grey_dk": (0x2a2c30, 0.62, 0), "inset_grey": (0x313337, 0.6, 0),
    "fcp_grey": (0x64676b, 0.45, 0, 0.15, 0.4), "fcp_inset": (0x606368, 0.48, 0),
    "glareshield": (0x141516, 0.95, 0), "cove_gloss": (0x101113, 0.36, 0), "post_charcoal": (0x2b2d30, 0.6, 0), "carpet": (0x2a2b2d, 1.0, 0),
    "carbon": (0x1a1b1d, 0.35, 0, 1.0, 0.05), "chrome": (0xd4d7db, 0.12, 1), "satin_metal": (0xa3a7ac, 0.32, 1),
    "black_plastic": (0x151618, 0.4, 0, 0.25, 0.3), "knob_black": (0x101113, 0.32, 0, 0.5, 0.2),
    "display_bezel": (0x0b0c0d, 0.18, 0, 1.0, 0.05), "rubber": (0x0e0e0f, 0.8, 0),
    "knob_white": (0xe6e4de, 0.4, 0), "switch_red": (0xb3241b, 0.35, 0, 0.5, 0.15), "switch_yellow": (0xe0a800, 0.35, 0, 0.5, 0.15),
    "key_cap": (0x2a2c2f, 0.38, 0, 0.35, 0.25), "korry_cap": (0x0c0d0e, 0.2, 0, 1.0, 0.08), "ind_bar": (0x1c3a26, 0.4, 0),
    "vent_black": (0x1a1b1d, 0.5, 0), "led_green": (0x35ff6a, 0.3, 0),
    "led_strip": (0x9fd0ff, 0.3, 0), "lamp_warn": (0x3a0d0a, 0.3, 0), "lamp_caut": (0x3a2a05, 0.3, 0), "lamp_green": (0x0a2a10, 0.3, 0),
    "labels": (0xffffff, 0.6, 0), "efb_glass": (0x060708, 0.05, 0, 1.0, 0.02),
}
SCREENS = ["screen_capt", "screen_ctr", "screen_fo", "screen_ped", "screen_isi", "screen_dcp_l", "screen_dcp_r", "screen_rmu_l", "screen_rmu_r",
           "fcp_ro_1", "fcp_ro_2", "fcp_ro_3", "fcp_ro_4"]
MATS = {}
def material(name):
    if name in MATS: return MATS[name]
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes.get("Principled BSDF")
    if name in SCREENS:
        b.inputs["Base Color"].default_value = (0, 0, 0, 1); b.inputs["Roughness"].default_value = 0.1
        b.inputs["Emission Color"].default_value = (0.05, 0.12, 0.25, 1); b.inputs["Emission Strength"].default_value = 1.0
    else:
        d = MATDEF[name]
        col, rough, metal = d[:3]
        b.inputs["Base Color"].default_value = (*hexlin(col), 1)
        b.inputs["Roughness"].default_value = rough; b.inputs["Metallic"].default_value = metal
        if len(d) > 3:
            b.inputs["Coat Weight"].default_value = d[3]; b.inputs["Coat Roughness"].default_value = d[4]
        if name in ("led_strip", "led_green"):
            b.inputs["Emission Color"].default_value = (*hexlin(col), 1); b.inputs["Emission Strength"].default_value = 3.0
    MATS[name] = m
    return m

# ---------------------------------------------------------------- geometry helpers (return temp bmeshes)
SCRATCH = bpy.data.meshes.new("_scratch")
def tbm():
    b = bmesh.new(); b.loops.layers.uv.new("UVMap"); return b
def M_at(x, y, z, rx=0, ry=0, rz=0):
    return Matrix.Translation((x, y, z)) @ Matrix.Rotation(rz, 4, "Z") @ Matrix.Rotation(ry, 4, "Y") @ Matrix.Rotation(rx, 4, "X")

def g_box(w, h, d, M=Matrix(), bev=0.003, seg=2):
    b = tbm(); bmesh.ops.create_cube(b, size=1.0, matrix=M @ Matrix.Diagonal((w, h, d, 1)))
    bev = min(bev, w * 0.45, h * 0.45, d * 0.45)
    if bev > 0.0002:
        bmesh.ops.bevel(b, geom=list(b.verts) + list(b.edges), offset=bev, segments=seg, profile=0.5, affect="EDGES", clamp_overlap=True)
    return b
def bevel_sharp(b, off, seg=2, ang=50):
    b.normal_update()
    edges = [e for e in b.edges if len(e.link_faces) == 2 and e.link_faces[0].normal.angle(e.link_faces[1].normal, 0) > R(ang)]
    if edges: bmesh.ops.bevel(b, geom=edges, offset=off, segments=seg, profile=0.5, affect="EDGES", clamp_overlap=True)
    return b
def g_cyl(r1, r2, depth, M=Matrix(), seg=24, bev=0.0):
    b = tbm(); bmesh.ops.create_cone(b, cap_ends=True, cap_tris=False, segments=seg, radius1=r1, radius2=r2, depth=depth, matrix=M)
    if bev > 0: bevel_sharp(b, bev)
    return b
def g_sphere(r, M=Matrix(), u=20, v=12):
    b = tbm(); bmesh.ops.create_uvsphere(b, u_segments=u, v_segments=v, radius=r, matrix=M); return b
def g_quad(w, h, M=Matrix()):
    b = tbm(); uv = b.loops.layers.uv["UVMap"]
    vs = [b.verts.new(M @ Vector(p)) for p in ((-w / 2, -h / 2, 0), (w / 2, -h / 2, 0), (w / 2, h / 2, 0), (-w / 2, h / 2, 0))]
    f = b.faces.new(vs)
    for l, t in zip(f.loops, ((0, 0), (1, 0), (1, 1), (0, 1))): l[uv].uv = t
    return b
def g_prism(poly, depth, M=Matrix(), bev=0.0, seg=2):
    """Extrudes a 2D outline (local XY) from z = 0 back to z = -depth; bevels only the front outline."""
    b = tbm(); n = len(poly)
    top = [b.verts.new((x, y, 0.0)) for x, y in poly]
    bot = [b.verts.new((x, y, -depth)) for x, y in poly]
    b.faces.new(top); b.faces.new(list(reversed(bot)))
    for i in range(n): b.faces.new((top[i], bot[i], bot[(i + 1) % n], top[(i + 1) % n]))
    bmesh.ops.recalc_face_normals(b, faces=b.faces[:])
    if bev > 0:
        ed = [e for e in b.edges if all(v.co.z > -1e-7 for v in e.verts)]
        bmesh.ops.bevel(b, geom=ed, offset=bev, segments=seg, profile=0.5, affect="EDGES", clamp_overlap=True)
    bmesh.ops.transform(b, matrix=M, verts=b.verts[:])
    return b
def g_loft(rings, cap=True):
    """Skins a list of rings (each a closed list of 3D points, all the same length)."""
    b = tbm(); RV = [[b.verts.new(Vector(p)) for p in ring] for ring in rings]; m = len(rings[0])
    for i in range(len(RV) - 1):
        r0, r1 = RV[i], RV[i + 1]
        for j in range(m): b.faces.new((r0[j], r0[(j + 1) % m], r1[(j + 1) % m], r1[j]))
    if cap: b.faces.new(list(reversed(RV[0]))); b.faces.new(RV[-1])
    bmesh.ops.recalc_face_normals(b, faces=b.faces[:])
    return b
def g_fluted(r, h, M=Matrix(), n=20, fd=0.09):
    """Knurled knob body: a star outline with n ridges, standing on local z = 0 up to z = h."""
    poly = [((r if k % 2 == 0 else r * (1 - fd)) * math.cos(math.pi * k / n), (r if k % 2 == 0 else r * (1 - fd)) * math.sin(math.pi * k / n)) for k in range(2 * n)]
    return g_prism(poly, h, M @ Matrix.Translation((0, 0, h)))

def cr(p0, p1, p2, p3, t):
    t2 = t * t; t3 = t2 * t
    return 0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
def smooth(pts, per=8, closed=False):
    P = [Vector(p) for p in pts]; n = len(P); out = []
    g = (lambda i: P[i % n]) if closed else (lambda i: P[max(0, min(n - 1, i))])
    for i in range(n if closed else n - 1):
        for k in range(per): out.append(cr(g(i - 1), g(i), g(i + 1), g(i + 2), k / per))
    if not closed: out.append(P[-1].copy())
    return out
def prof_circle(r, n=16): return [(r * math.cos(2 * math.pi * k / n), r * math.sin(2 * math.pi * k / n)) for k in range(n)]
def prof_fillet(pts, r=0.01, n=4):
    out = []; m = len(pts)
    for i in range(m):
        p = Vector(pts[i]); a = Vector(pts[i - 1]); c = Vector(pts[(i + 1) % m])
        d1 = a - p; d2 = c - p; rr = min(r, d1.length * 0.45, d2.length * 0.45)
        s = p + d1.normalized() * rr; e = p + d2.normalized() * rr
        for k in range(n + 1):
            t = k / n; q = (1 - t) ** 2 * s + 2 * (1 - t) * t * p + t * t * e; out.append((q.x, q.y))
    return out
def prof_rrect(w, h, r, n=4, cx=0.0, cy=0.0):
    return prof_fillet([(cx - w / 2, cy - h / 2), (cx + w / 2, cy - h / 2), (cx + w / 2, cy + h / 2), (cx - w / 2, cy + h / 2)], r, n)
def look_basis(fwd, up=(0, 1, 0)):
    """4x4 rotation whose local -Z points along fwd and local +Y is as close to world `up` as possible (sim frame is Y-up)."""
    f = Vector(fwd).normalized(); r = f.cross(Vector(up))
    if r.length < 1e-6: r = f.cross(Vector((0, 0, 1)))
    r.normalize(); u = r.cross(f)
    return Matrix((r, u, -f)).transposed().to_4x4()
def frames(path, up, closed):
    up = Vector(up); P = [Vector(p) for p in path]; n = len(P); F = []
    for i in range(n):
        t = (P[(i + 1) % n] - P[i - 1]) if closed else (P[min(i + 1, n - 1)] - P[max(i - 1, 0)])
        t.normalize(); N = up.cross(t)
        if N.length < 1e-6: N = Vector((1, 0, 0)).cross(t)
        N.normalize(); F.append((P[i], N, t.cross(N)))
    return F
def g_sweep(path, prof, up=(0, 1, 0), closed=False, cap=True, M=None):
    b = tbm(); rings = []
    for (p, N, B) in frames(path, up, closed):
        rings.append([b.verts.new(p + N * a + B * c) for (a, c) in prof])
    m = len(prof); n = len(rings)
    for i in range(n if closed else n - 1):
        r0, r1 = rings[i], rings[(i + 1) % n]
        for j in range(m): b.faces.new((r0[j], r0[(j + 1) % m], r1[(j + 1) % m], r1[j]))
    if cap and not closed:
        b.faces.new(list(reversed(rings[0]))); b.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(b, faces=b.faces[:])
    if M is not None: bmesh.ops.transform(b, matrix=M, verts=b.verts[:])
    return b
def g_torus(R_, r, M=Matrix(), n=32, m=10):
    path = [(R_ * math.cos(2 * math.pi * k / n), R_ * math.sin(2 * math.pi * k / n), 0) for k in range(n)]
    return g_sweep(path, prof_circle(r, m), up=(0, 0, 1), closed=True, M=M)

# ---------------------------------------------------------------- parts
class Part:
    def __init__(self, name, loc=(0, 0, 0), rot=(0, 0, 0), parent=None):
        self.name, self.loc, self.rot, self.parent = name, loc, rot, parent
        self.bm = tbm(); self.mats = []; self.obj = None
    def add(self, b, mat, keep_uv=False):
        if mat not in self.mats: self.mats.append(mat)
        idx = self.mats.index(mat)
        b.normal_update(); uv = b.loops.layers.uv["UVMap"]
        for f in b.faces:
            f.material_index = idx
            if keep_uv: continue
            n = f.normal; ax = max(range(3), key=lambda i: abs(n[i]))
            for l in f.loops:
                c = l.vert.co
                l[uv].uv = (c.z, c.y) if ax == 0 else (c.x, c.z) if ax == 1 else (c.x, c.y)
        b.to_mesh(SCRATCH); b.free(); self.bm.from_mesh(SCRATCH)
        return self
    def build(self):
        me = bpy.data.meshes.new(self.name); self.bm.to_mesh(me); self.bm.free()
        for m in self.mats: me.materials.append(material(m))
        me.shade_smooth(); me.set_sharp_from_angle(angle=R(38))
        ob = bpy.data.objects.new(self.name, me); bpy.context.scene.collection.objects.link(ob)
        ob.location = self.loc; ob.rotation_euler = self.rot
        if self.parent is not None: ob.parent = self.parent.obj
        self.obj = ob
        return ob
PARTS = []
def part(*a, **k):
    p = Part(*a, **k); PARTS.append(p); return p

S = part("deck_static")   # shell: baked AO
D = part("deck_detail")   # small hardware: no lightmap
SCREEN_AT = {}     # name -> (w, h, frame of its centre)
def screen(name, w, h, M):
    SCREEN_AT[name] = (w, h, M.copy()); p = part(name); p.add(g_quad(w, h, M), name, keep_uv=True); return p
def P_(M, x, y, z, rx=0, ry=0, rz=0): return M @ M_at(x, y, z, rx, ry, rz)

# ---------------------------------------------------------------- hotspot registry (scene.extras.controls, see CONTROLS.md)
import re as _re
HOTS = []; HOT_IDS = set()
MV = "--nomv" not in argv           # split the moving parts of controls into their own mv.<id> nodes
def slug(s):
    """Id fragment from a legend: upper case, every run of non-alphanumerics -> '_', trimmed."""
    if isinstance(s, (list, tuple)): s = " ".join(s)
    return _re.sub(r"[^A-Z0-9]+", "_", str(s).upper()).strip("_")
def r4(v): return round(float(v), 4) + 0.0
def human(t):
    if isinstance(t, (list, tuple)): t = " ".join(t)
    return " ".join(str(t).split())
def hot(hid, M, kind, w, h, t=None, g=None, **extra):
    """Registers an operable control. M = frame on its face (plane local XY, normal +Z, right +X)."""
    assert hid not in HOT_IDS, "duplicate control id " + hid
    HOT_IDS.add(hid)
    R3 = M.to_3x3(); n = (R3 @ Vector((0, 0, 1))).normalized(); x = (R3 @ Vector((1, 0, 0))).normalized(); p = M.translation
    e = {"id": hid, "k": kind, "t": human(t) if t is not None else hid.split(".")[-1], "g": g or hid.split(".")[0].upper(),
         "p": [r4(c) for c in p], "n": [r4(c) for c in n], "x": [r4(c) for c in x], "w": r4(w), "h": r4(h)}
    for k, v in extra.items():
        if v is None: continue
        e[k] = list(v) if isinstance(v, tuple) else v
    HOTS.append(e)
    return e
def mvpart(hid, M):
    """Moving node mv.<hid>: origin and orientation of frame M (the pivot); its geometry is added in local coordinates."""
    return part("mv." + hid, loc=tuple(M.translation), rot=tuple(M.to_euler()))

# Label decals. Each is a quad on a surface (local XY plane, facing +Z, text up = +Y) whose UVs point
# at a rectangle of one shared atlas. The text itself is not drawn here: it is exported in the scene's
# extras ("labels") and the sim draws the atlas at load time, so it stays crisp and can be backlit.
ATLAS, DENS, PAD = 2048, 5000, 4          # atlas width in px, px per metre, gap between entries
DENS_OVH = 3600                           # the overhead is further away and has the most labels
DECALS = []
def decal(lines, w, h, M, c="w", s="t", lift=0.0004, dens=None, to=None):
    """to: the part that carries the quad (default the shared static "labels" part); M is then in that part's frame."""
    if isinstance(lines, str): lines = lines.split("\n")
    DECALS.append((lines, w, h, M @ Matrix.Translation((0, 0, lift)), c, s, dens or DENS, to))
def flush_decals():
    lab = part("labels"); items = []; rects = []
    order = sorted(range(len(DECALS)), key=lambda k: -DECALS[k][2] * DECALS[k][6])
    x0 = y0 = rowh = 0
    for k in order:
        lines, w, h, M, c, st, dn, to = DECALS[k]
        wp, hp = max(4, round(w * dn)), max(4, round(h * dn))
        if x0 + wp > ATLAS: x0 = 0; y0 += rowh + PAD; rowh = 0
        rects.append((k, x0, y0, wp, hp)); x0 += wp + PAD; rowh = max(rowh, hp)
    H = 1024
    while H < y0 + rowh: H *= 2
    if H > 4096: raise RuntimeError("label atlas full: %d labels need %d px" % (len(DECALS), y0 + rowh))
    for k, x0, y0, wp, hp in rects:
        lines, w, h, M, c, st, dn, to = DECALS[k]
        items.append({"r": [x0, y0, wp, hp], "t": lines, "c": c, "s": st})
        u0, u1, vt, vb = x0 / ATLAS, (x0 + wp) / ATLAS, 1 - y0 / H, 1 - (y0 + hp) / H
        b = tbm(); uv = b.loops.layers.uv["UVMap"]
        vs = [b.verts.new(M @ Vector(p)) for p in ((-w / 2, -h / 2, 0), (w / 2, -h / 2, 0), (w / 2, h / 2, 0), (-w / 2, h / 2, 0))]
        fc = b.faces.new(vs)
        for l, t in zip(fc.loops, ((u0, vb), (u1, vb), (u1, vt), (u0, vt))): l[uv].uv = t
        (to or lab).add(b, "labels", keep_uv=True)
    log("labels", len(items), "atlas", ATLAS, "x", H, "used rows to", y0 + rowh, "px")
    return {"size": [ATLAS, H], "items": items}

# ---------------------------------------------------------------- panel hardware (frame M: face plane z = 0, normal +Z, text up +Y)
def key(M, u, v, w=0.019, h=0.012, lg=None, lc="w", bar=False, d=0.005, t=None, mat="key_cap", dens=None, hid=None, g=None, kind="key", nm=None):
    if hid: hot(hid, P_(M, u, v, 0), kind, w, h, nm or lg, g)
    t = t or D
    t.add(g_box(w, h, d, P_(M, u, v, d / 2), bev=min(0.0014, w * 0.2, h * 0.2), seg=1), mat)
    if bar: t.add(g_box(w * 0.42, 0.0013, 0.0004, P_(M, u, v + h * 0.30, d + 0.0002), bev=0, seg=1), "ind_bar")
    if lg: decal(lg, w * 0.86, h * (0.42 if bar else 0.62), P_(M, u, v - (h * 0.12 if bar else 0), d), lc, dens=dens)
def keygrid(M, x0, y0, cols, rows, dx, dy, kw=0.022, kh=0.015, kd=0.006, mat="key_cap", target=None, legends=None, lc="w", bar=False, dens=None):
    for i in range(cols):
        for j in range(rows):
            k = j * cols + i
            lg = legends[k] if legends and k < len(legends) else None
            key(M, x0 + i * dx, y0 - j * dy, kw, kh, lg, lc, bar, kd, target, mat, dens)
def knob(M, u, v, r=0.011, h=0.016, dual=False, skirt=True, ptr=False, t=None, hid=None, g=None, nm=None):
    if hid: hot(hid, P_(M, u, v, 0), "knob2" if dual else "knob", 2 * r * (1.45 if skirt else 1.0), 2 * r * (1.45 if skirt else 1.0), nm, g)
    t = t or D; z = 0.0
    if skirt:
        t.add(g_cyl(r * 1.45, r * 1.55, 0.003, P_(M, u, v, 0.0015), seg=28, bev=0.0008), "satin_metal"); z = 0.003
    if dual:
        t.add(g_fluted(r, h * 0.5, P_(M, u, v, z), n=22), "knob_black")
        t.add(g_fluted(r * 0.64, h * 0.5, P_(M, u, v, z + h * 0.5), n=16), "knob_black")
        rt = r * 0.64
    else:
        t.add(g_fluted(r, h, P_(M, u, v, z), n=22), "knob_black"); rt = r
    t.add(g_cyl(rt * 0.88, rt * 0.8, 0.0016, P_(M, u, v, z + h + 0.0008), seg=24), "knob_black")
    if ptr: t.add(g_box(0.0011, rt * 0.8, 0.0005, P_(M, u, v + rt * 0.42, z + h + 0.0017), bev=0, seg=1), "knob_white")
def selector(M, u, v, r=0.011, t=None, hid=None, g=None, ticks=None, de=0, nm=None):
    """Rotary selector: round base with a raised pointer bar. With an id, the bar is the moving node mv.<id> (origin on the face, pointing +Y)."""
    t = t or D
    t.add(g_cyl(r, r * 0.94, 0.005, P_(M, u, v, 0.0025), seg=24, bev=0.001), "knob_black")
    O = P_(M, u, v, 0); tg = t
    if hid:
        hot(hid, O, "sel", 2 * r, 2 * r, nm, g, ticks=ticks, **{"def": de})
        if MV: tg = mvpart(hid, O); O = Matrix()
    tg.add(g_box(r * 0.55, r * 2.2, 0.009, O @ M_at(0, 0, 0.0095), bev=0.0018, seg=2), "knob_black")
    tg.add(g_box(0.0011, r * 0.85, 0.0005, O @ M_at(0, r * 0.6, 0.0142), bev=0, seg=1), "knob_white")
def korry(M, u, v, s=0.016, top=None, tc="a", bot=None, bc="w", t=None, dens=None, hid=None, g=None, nm=None):
    """Square lit push-button: black bezel, glossy recessed cap, two-line legend."""
    if hid: hot(hid, P_(M, u, v, 0), "pb", s + 0.004, s + 0.004, nm or " ".join(x for x in (top, bot) if x), g, top=top, bot=bot, tc=tc if top else None, bc=bc if bot else None, **{"def": 0})
    t = t or D
    t.add(g_box(s + 0.004, s + 0.004, 0.004, P_(M, u, v, 0.002), bev=0.001, seg=1), "black_plastic")
    t.add(g_box(s, s, 0.0035, P_(M, u, v, 0.0052), bev=0.0007, seg=1), "korry_cap")
    if top: decal(top, s * 0.8, s * 0.3, P_(M, u, v + s * 0.2, 0.0072), tc, dens=dens)
    if bot: decal(bot, s * 0.8, s * 0.3, P_(M, u, v - s * 0.2, 0.0072), bc, dens=dens)
def toggle(M, u, v, up=True, t=None, hid=None, g=None, nm=None):
    """Toggle switch. With an id, the bat (lever + ball) is the moving node mv.<id>: origin at its pivot, built straight along +Z."""
    t = t or D
    t.add(g_cyl(0.0052, 0.0052, 0.003, P_(M, u, v, 0.0015), seg=6), "satin_metal")
    t.add(g_cyl(0.003, 0.003, 0.004, P_(M, u, v, 0.005), seg=12), "chrome")
    B = P_(M, u, v, 0.007) @ Matrix.Rotation(R(-20 if up else 20), 4, "X"); tg = t
    if hid:
        hot(hid, P_(M, u, v, 0), "tog", 0.014, 0.022, nm, g, **{"def": 1 if up else 0})
        if MV: tg = mvpart(hid, P_(M, u, v, 0.007)); B = Matrix()
    tg.add(g_cyl(0.0015, 0.0024, 0.015, B @ Matrix.Translation((0, 0, 0.0075)), seg=10), "chrome")
    tg.add(g_sphere(0.0026, B @ Matrix.Translation((0, 0, 0.0155)), u=10, v=6), "chrome")
def guard(M, u, v, col="r", t=None, hid=None, g=None, nm=None):
    """Switch under a closed, coloured flip guard."""
    if hid: hot(hid, P_(M, u, v, 0), "guard", 0.026, 0.03, nm, g, **{"def": 0})
    t = t or D; gm = "switch_red" if col == "r" else "switch_yellow"
    t.add(g_box(0.026, 0.03, 0.003, P_(M, u, v, 0.0015), bev=0.001, seg=1), "black_plastic")
    t.add(g_box(0.02, 0.026, 0.011, P_(M, u, v, 0.0085), bev=0.003, seg=2), gm)
    t.add(g_cyl(0.0022, 0.0022, 0.022, P_(M, u, v + 0.014, 0.004, ry=R(90)), seg=10), "satin_metal")
def rocker(M, u, v, t=None, hid=None, g=None, nm=None):
    if hid: hot(hid, P_(M, u, v, 0), "rocker", 0.014, 0.024, nm, g)
    t = t or D
    t.add(g_box(0.014, 0.024, 0.004, P_(M, u, v, 0.002), bev=0.001, seg=1), "black_plastic")
    t.add(g_box(0.010, 0.02, 0.006, P_(M, u, v, 0.006, rx=R(10)), bev=0.002, seg=2), "knob_black")
def plate(M, u, v, w, h, mat="panel_grey_dk", d=0.003, t=None, poly=None):
    t = t or S
    if poly: t.add(g_prism(poly, d, M @ Matrix.Translation((0, 0, d)), bev=0.0012, seg=1), mat)
    else: t.add(g_box(w, h, d, P_(M, u, v, d / 2), bev=0.0012, seg=1), mat)
