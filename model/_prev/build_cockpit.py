"""
Builds the flight deck model from SPEC.md and exports it for the sim.

    blender -b --factory-startup --python build_cockpit.py -- [--out ../cockpit.gltf.json] [--bake] [--preview DIR] [--samples N] [--shots eye,ref,pov,ped,ovh,up]

Everything is authored in the sim's cockpit frame (x right, y up, -z forward, origin at the
captain's eye) and exported with export_yup=False, so glTF coordinates equal sim coordinates.
The big shell surfaces are one mesh ("deck_static") with a second UV set ("lightmap") for baked
ambient occlusion. Small hardware (keys, knobs, switches) is a second mesh ("deck_detail") without
a lightmap, so the shell keeps its lightmap resolution. Moving parts, screens and lamps are separate
named nodes (see SPEC.md). The scene extras carry the label atlas ("labels") and the window panes
("windows") the sim lays its glare layer on.
"""
import bpy, bmesh, math, os, sys, time
from mathutils import Vector, Matrix

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
def arg(name, default=None):
    return argv[argv.index(name) + 1] if name in argv else default
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.abspath(arg("--out", os.path.join(HERE, "..", "cockpit.gltf.json")))
PREVIEW = arg("--preview")
BAKE = "--bake" in argv
SAMPLES = int(arg("--samples", "64"))
T0 = time.time()
def log(*a): print("[deck %5.1fs]" % (time.time() - T0), *a, flush=True)

bpy.ops.wm.read_factory_settings(use_empty=True)
CL = 0.55
def mx(x): return 2 * CL - x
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
    "glareshield": (0x141516, 0.95, 0), "post_charcoal": (0x2b2d30, 0.6, 0), "carpet": (0x2a2b2d, 1.0, 0),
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
def screen(name, w, h, M):
    p = part(name); p.add(g_quad(w, h, M), name, keep_uv=True); return p
def P_(M, x, y, z, rx=0, ry=0, rz=0): return M @ M_at(x, y, z, rx, ry, rz)

# Label decals. Each is a quad on a surface (local XY plane, facing +Z, text up = +Y) whose UVs point
# at a rectangle of one shared atlas. The text itself is not drawn here: it is exported in the scene's
# extras ("labels") and the sim draws the atlas at load time, so it stays crisp and can be backlit.
ATLAS, DENS, PAD = 2048, 5000, 4          # atlas width in px, px per metre, gap between entries
DENS_OVH = 3600                           # the overhead is further away and has the most labels
DECALS = []
def decal(lines, w, h, M, c="w", s="t", lift=0.0004, dens=None):
    if isinstance(lines, str): lines = lines.split("\n")
    DECALS.append((lines, w, h, M @ Matrix.Translation((0, 0, lift)), c, s, dens or DENS))
def flush_decals():
    lab = part("labels"); items = []; rects = []
    order = sorted(range(len(DECALS)), key=lambda k: -DECALS[k][2] * DECALS[k][6])
    x0 = y0 = rowh = 0
    for k in order:
        lines, w, h, M, c, st, dn = DECALS[k]
        wp, hp = max(4, round(w * dn)), max(4, round(h * dn))
        if x0 + wp > ATLAS: x0 = 0; y0 += rowh + PAD; rowh = 0
        rects.append((k, x0, y0, wp, hp)); x0 += wp + PAD; rowh = max(rowh, hp)
    H = 1024
    while H < y0 + rowh: H *= 2
    if H > 4096: raise RuntimeError("label atlas full: %d labels need %d px" % (len(DECALS), y0 + rowh))
    for k, x0, y0, wp, hp in rects:
        lines, w, h, M, c, st, dn = DECALS[k]
        items.append({"r": [x0, y0, wp, hp], "t": lines, "c": c, "s": st})
        u0, u1, vt, vb = x0 / ATLAS, (x0 + wp) / ATLAS, 1 - y0 / H, 1 - (y0 + hp) / H
        b = tbm(); uv = b.loops.layers.uv["UVMap"]
        vs = [b.verts.new(M @ Vector(p)) for p in ((-w / 2, -h / 2, 0), (w / 2, -h / 2, 0), (w / 2, h / 2, 0), (-w / 2, h / 2, 0))]
        fc = b.faces.new(vs)
        for l, t in zip(fc.loops, ((u0, vb), (u1, vb), (u1, vt), (u0, vt))): l[uv].uv = t
        lab.add(b, "labels", keep_uv=True)
    log("labels", len(items), "atlas", ATLAS, "x", H, "used rows to", y0 + rowh, "px")
    return {"size": [ATLAS, H], "items": items}

# ---------------------------------------------------------------- panel hardware (frame M: face plane z = 0, normal +Z, text up +Y)
def key(M, u, v, w=0.019, h=0.012, lg=None, lc="w", bar=False, d=0.005, t=None, mat="key_cap", dens=None):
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
def knob(M, u, v, r=0.011, h=0.016, dual=False, skirt=True, ptr=False, t=None):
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
def selector(M, u, v, r=0.011, t=None):
    """Rotary selector: round base with a raised pointer bar."""
    t = t or D
    t.add(g_cyl(r, r * 0.94, 0.005, P_(M, u, v, 0.0025), seg=24, bev=0.001), "knob_black")
    t.add(g_box(r * 0.55, r * 2.2, 0.009, P_(M, u, v, 0.0095), bev=0.0018, seg=2), "knob_black")
    t.add(g_box(0.0011, r * 0.85, 0.0005, P_(M, u, v + r * 0.6, 0.0142), bev=0, seg=1), "knob_white")
def korry(M, u, v, s=0.016, top=None, tc="a", bot=None, bc="w", t=None, dens=None):
    """Square lit push-button: black bezel, glossy recessed cap, two-line legend."""
    t = t or D
    t.add(g_box(s + 0.004, s + 0.004, 0.004, P_(M, u, v, 0.002), bev=0.001, seg=1), "black_plastic")
    t.add(g_box(s, s, 0.0035, P_(M, u, v, 0.0052), bev=0.0007, seg=1), "korry_cap")
    if top: decal(top, s * 0.8, s * 0.3, P_(M, u, v + s * 0.2, 0.0072), tc, dens=dens)
    if bot: decal(bot, s * 0.8, s * 0.3, P_(M, u, v - s * 0.2, 0.0072), bc, dens=dens)
def toggle(M, u, v, up=True, t=None):
    t = t or D
    t.add(g_cyl(0.0052, 0.0052, 0.003, P_(M, u, v, 0.0015), seg=6), "satin_metal")
    t.add(g_cyl(0.003, 0.003, 0.004, P_(M, u, v, 0.005), seg=12), "chrome")
    B = P_(M, u, v, 0.007) @ Matrix.Rotation(R(-20 if up else 20), 4, "X")
    t.add(g_cyl(0.0015, 0.0024, 0.015, B @ Matrix.Translation((0, 0, 0.0075)), seg=10), "chrome")
    t.add(g_sphere(0.0026, B @ Matrix.Translation((0, 0, 0.0155)), u=10, v=6), "chrome")
def guard(M, u, v, col="r", t=None):
    """Switch under a closed, coloured flip guard."""
    t = t or D; gm = "switch_red" if col == "r" else "switch_yellow"
    t.add(g_box(0.026, 0.03, 0.003, P_(M, u, v, 0.0015), bev=0.001, seg=1), "black_plastic")
    t.add(g_box(0.02, 0.026, 0.011, P_(M, u, v, 0.0085), bev=0.003, seg=2), gm)
    t.add(g_cyl(0.0022, 0.0022, 0.022, P_(M, u, v + 0.014, 0.004, ry=R(90)), seg=10), "satin_metal")
def rocker(M, u, v, t=None):
    t = t or D
    t.add(g_box(0.014, 0.024, 0.004, P_(M, u, v, 0.002), bev=0.001, seg=1), "black_plastic")
    t.add(g_box(0.010, 0.02, 0.006, P_(M, u, v, 0.006, rx=R(10)), bev=0.002, seg=2), "knob_black")
def plate(M, u, v, w, h, mat="panel_grey_dk", d=0.003, t=None, poly=None):
    t = t or S
    if poly: t.add(g_prism(poly, d, M @ Matrix.Translation((0, 0, d)), bev=0.0012, seg=1), mat)
    else: t.add(g_box(w, h, d, P_(M, u, v, d / 2), bev=0.0012, seg=1), mat)

# ================================================================ deck shape: a wedge tucked into the nose
def xw(z):      # inboard face of the captain-side wall: straight beside the seats, converging toward the nose
    return -0.47 + 0.33 * max(0.0, -0.20 - z)
def sill(z):    # side-window sill height, rising aft from the windshield corner
    return -0.145 + 0.115 * min(1.0, max(0.0, (z + 0.90) / 0.70))
WS_C, HD_C = Vector((CL, -0.13, -1.12)), Vector((CL, 0.385, -0.58))          # centre post base and top
WS_K, HD_K = Vector((-0.235, -0.145, -0.90)), Vector((-0.425, 0.39, -0.44))  # corner post base and top (captain side)
def mirror(p): return Vector((mx(p[0]), p[1], p[2]))

# ================================================================ main instrument panel (set deeper, under the glareshield)
MP = Matrix.Translation((CL, -0.425, -0.815)) @ Matrix.Rotation(R(-15), 4, "X")
S.add(g_box(1.36, 0.40, 0.05, P_(MP, 0, -0.01, -0.025), bev=0.004), "panel_grey")
for name, u in (("screen_capt", -0.46), ("screen_ctr", 0.0), ("screen_fo", 0.46)):
    S.add(g_box(0.365, 0.285, 0.014, P_(MP, u, 0, 0.007), bev=0.003), "display_bezel")
    screen(name, 0.345, 0.259, P_(MP, u, 0.002, 0.0146))
    decal("BRT", 0.014, 0.004, P_(MP, u + 0.168, -0.137, 0.014), dens=6000)
# blue wash along the top of the panel face, lit from under the glareshield; a light-sensor pod above the standby
S.add(g_box(1.30, 0.003, 0.002, P_(MP, 0, 0.186, 0.001), bev=0, seg=1), "led_strip")
S.add(g_box(0.05, 0.016, 0.03, P_(MP, -0.23, 0.198, 0.006, rx=R(10)), bev=0.004), "black_plastic")
# inboard column: standby instrument, keys, compass card, dimmer
plate(MP, -0.23, -0.005, 0.088, 0.29, "panel_grey_dk")
S.add(g_box(0.092, 0.092, 0.016, P_(MP, -0.23, 0.085, 0.008), bev=0.003), "display_bezel")
screen("screen_isi", 0.078, 0.078, P_(MP, -0.23, 0.085, 0.0165))
decal("STANDBY", 0.05, 0.007, P_(MP, -0.23, 0.137, 0.003))
keygrid(MP, -0.25, 0.02, 2, 3, 0.04, 0.024, kw=0.032, kh=0.017, kd=0.006, legends=["BARO", "STD", "APR", "MENU", "BUG", "RST"])
S.add(g_box(0.07, 0.045, 0.002, P_(MP, -0.23, -0.088, 0.004), bev=0.0005, seg=1), "panel_grey")
decal(["STBY COMPASS", "CORRECTION", "N  0    E +1", "S -1    W  0"], 0.062, 0.036, P_(MP, -0.23, -0.088, 0.005))
knob(MP, -0.248, -0.135, r=0.008, h=0.012, skirt=False); knob(MP, -0.212, -0.135, r=0.008, h=0.012, skirt=False)
decal("DIM", 0.016, 0.0045, P_(MP, -0.248, -0.122, 0.003)); decal("CRS", 0.016, 0.0045, P_(MP, -0.212, -0.122, 0.003))
# gear column: handle, three lights, autobrake selector, keys
plate(MP, 0.23, -0.005, 0.088, 0.29, "panel_grey_dk")
S.add(g_box(0.06, 0.11, 0.004, P_(MP, 0.23, 0.06, 0.005), bev=0.0015), "black_plastic")
gear = part("gear_handle", loc=tuple(MP @ Vector((0.23, 0.07, 0.008))), rot=(R(-15), 0, 0))
gear.add(g_box(0.012, 0.012, 0.06, M_at(0, 0, 0.03), bev=0.003), "chrome")
gear.add(g_cyl(0.024, 0.024, 0.016, M_at(0, 0, 0.062, ry=R(90)), seg=28, bev=0.003), "knob_white")
for i, u in enumerate((0.205, 0.23, 0.255)):
    lp = part("lamp_gear_%d" % (i + 1)); lp.add(g_box(0.014, 0.012, 0.005, P_(MP, u, -0.012, 0.0055), bev=0.0015, seg=1), "lamp_green")
    decal(("NOSE", "LEFT", "RIGHT")[i], 0.022, 0.005, P_(MP, u, -0.0005, 0.003))
decal("LDG GEAR", 0.07, 0.008, P_(MP, 0.23, 0.125, 0.003))
decal("UP", 0.016, 0.007, P_(MP, 0.268, 0.098, 0.003)); decal("DN", 0.016, 0.007, P_(MP, 0.268, 0.022, 0.003))
selector(MP, 0.23, -0.058, r=0.011)
decal("AUTO BRAKE", 0.075, 0.0065, P_(MP, 0.23, -0.035, 0.003))
for k, t in enumerate(("OFF", "LO", "MED", "HI")):
    a = R(-60 + 40 * k); decal(t, 0.016, 0.0045, P_(MP, 0.23 + 0.021 * math.sin(a), -0.058 + 0.021 * math.cos(a), 0.003))
keygrid(MP, 0.205, -0.098, 3, 2, 0.025, 0.022, kw=0.021, kh=0.015, legends=["HORN", "TEST", "EMER", "ANTI", "SKID", "DN LK"], bar=True)

# ---- leather surround: wings outboard of the displays, sweeping back into the side consoles; knee bolsters below
WING = [(-0.11, -0.835), (-0.19, -0.815), (-0.245, -0.765), (-0.285, -0.685), (-0.315, -0.575), (-0.34, -0.465)]
for side in (1, -1):
    X = (lambda x: x) if side > 0 else mx
    wp = smooth([(X(x), -0.40, z) for x, z in WING], 8)
    if side < 0: wp = list(reversed(wp))
    S.add(g_sweep(wp, prof_fillet([(-0.035, -0.18), (0.02, -0.18), (0.02, 0.185), (-0.035, 0.185)], 0.016)), "leather_trim")
    vf = frames(wp if side > 0 else list(reversed(wp)), (0, 1, 0), False)
    def wing_frame(t, dy, out=0.0205):
        p, N, _ = vf[int(t * (len(vf) - 1))]
        N = N if side > 0 else -N
        return Matrix.Translation(p + N * out + Vector((0, dy, 0))) @ look_basis(-N)
    # eyeball vent with a chrome ring
    MV = wing_frame(0.16, 0.10)
    S.add(g_cyl(0.042, 0.044, 0.006, MV @ M_at(0, 0, 0.001), seg=32, bev=0.0015), "inset_grey")
    D.add(g_torus(0.034, 0.0055, MV @ M_at(0, 0, 0.005)), "chrome")
    D.add(g_sphere(0.027, MV @ M_at(0, 0, -0.008)), "vent_black")
    D.add(g_cyl(0.012, 0.012, 0.006, MV @ M_at(0, 0, 0.017), seg=20), "vent_black")
    # dark inset key panel beside the yoke
    MK = wing_frame(0.42, -0.03)
    plate(MK, 0, 0, 0.10, 0.20, "inset_grey", d=0.004)
    decal("CHECKLIST", 0.06, 0.006, P_(MK, 0, 0.09, 0.004))
    keygrid(MK @ Matrix.Translation((0, 0, 0.004)), -0.022, 0.07, 2, 6, 0.044, 0.026, kw=0.036, kh=0.017,
            legends=["CHKL", "NORM", "EMER", "ABN", "DONE", "SKIP", "UP", "DN", "PREV", "NEXT", "CAS", "RCL"], bar=True)
    # outboard panel: audio, clock and a dimmer
    MA = wing_frame(0.74, -0.04)
    plate(MA, 0, 0, 0.09, 0.19, "inset_grey", d=0.004)
    MA4 = MA @ Matrix.Translation((0, 0, 0.004))
    decal("AUDIO", 0.05, 0.006, P_(MA, 0, 0.085, 0.004))
    keygrid(MA4, -0.02, 0.065, 2, 3, 0.04, 0.024, kw=0.032, kh=0.016, legends=["MIC", "HOT", "SPKR", "BOOM", "MASK", "PA"], bar=True)
    D.add(g_box(0.064, 0.024, 0.003, P_(MA4, 0, -0.012, 0.0015), bev=0.001, seg=1), "efb_glass")
    decal("CHR  ET  UTC", 0.05, 0.0055, P_(MA4, 0, -0.03, 0.0005))
    knob(MA4, -0.02, -0.06, r=0.009, h=0.013, skirt=False, ptr=True); knob(MA4, 0.02, -0.06, r=0.009, h=0.013, skirt=False, ptr=True)
    decal("PANEL", 0.022, 0.0045, P_(MA4, -0.02, -0.078, 0.0005)); decal("FLOOD", 0.022, 0.0045, P_(MA4, 0.02, -0.078, 0.0005))
    # knee bolster
    kp = smooth([(X(0.36), -0.60, -0.775), (X(0.10), -0.60, -0.80), (X(-0.10), -0.60, -0.795), (X(-0.22), -0.60, -0.73), (X(-0.29), -0.60, -0.62), (X(-0.33), -0.60, -0.49)], 8)
    if side < 0: kp = list(reversed(kp))
    S.add(g_sweep(kp, prof_fillet([(-0.04, -0.05), (0.05, -0.05), (0.05, 0.03), (-0.04, 0.03)], 0.03, 5)), "yoke_leather")
    # dark knee panel under the bolster, with a louvred air grille beside the pedestal
    S.add(g_box(0.62, 0.50, 0.03, M_at(X(0.04), -0.86, -0.83), bev=0.005), "panel_grey_dk")
    gx = X(0.27)
    S.add(g_box(0.15, 0.26, 0.01, M_at(gx, -0.82, -0.802), bev=0.003), "black_plastic")
    for k in range(11):
        S.add(g_box(0.13, 0.006, 0.018, M_at(gx, -0.705 - k * 0.022, -0.795, rx=R(-35)), bev=0.001, seg=1), "panel_grey")

# ================================================================ glareshield: a dark hood over a long control module whose outboard ends taper to a point
MF = Matrix.Translation((CL, -0.146, -0.672)) @ Matrix.Rotation(R(-20), 4, "X")
# Module half-height FH. Outboard of |u| = U1 both edges converge on a point at (UT, VT), low on the panel:
# the top edge stays high, then curves down steeply; the bottom edge curves gently up.
FH, U1, UT, VT = 0.048, 0.583, 0.80, -0.033
def _tt(u): return min(1.0, max(0.0, (abs(u) - U1) / (UT - U1)))
def ftop(u): return VT + (FH - VT) * (1 - _tt(u) ** 2.6)
def fbot(u): return -FH + (VT + FH) * _tt(u) ** 2
SS = [U1 + (UT - U1) * k / 16 for k in range(17)]
MOD_POLY = ([(-u, fbot(u)) for u in reversed(SS)] + [(u, fbot(u)) for u in SS]
            + [(u, ftop(u)) for u in reversed(SS[:-1])] + [(-u, ftop(u)) for u in SS[:-1]])
HOOD_END, HOOD_TIP = CL - WS_K.x, 0.82   # corner posts at 0.785; the hood runs on to just past the module's point
def hood_sec(d):
    f = min(1.0, d / HOOD_END)
    zws, yws = -1.12 + 0.22 * f, -0.13 - 0.015 * f
    zb, yb = -0.676, -0.198
    yt = max(MF.translation.y + ftop(min(d, UT)) * math.cos(R(20)) + 0.015, yb + 0.012)   # hood top follows the module's top edge
    k = min(1.0, (yt - yb) / 0.112)
    return [(zws + 0.01, yws + 0.004), (zws + 0.45 * (zb - zws), max(yt + 0.006 * k, yws + 0.55 * (yt - yws))), (zb - 0.03 * k, yt),
            (zb + 0.004 * k, yt - 0.011 * k), (zb - 0.004 * k, yt - 0.026 * k), (zb - 0.014 * k, yt - 0.031 * k),
            (zb - 0.014 * k, yb + 0.006 * k), (zb - 0.03 * k, yb), (max(min(zb - 0.06, -0.93), zws + 0.005), yb - 0.004), (zws - 0.005, yws - 0.06)]
DS = [HOOD_TIP, 0.81, 0.79, 0.76, 0.72, 0.68, 0.64, 0.61, 0.585, 0.55, 0.42, 0.28, 0.14, 0.0]
xs = [CL - d for d in DS] + [CL + d for d in reversed(DS[:-1])]
S.add(g_loft([[(x, y, z) for (z, y) in hood_sec(abs(x - CL))] for x in xs]), "glareshield")
S.add(g_box(1.30, 0.012, 0.22, M_at(CL, -0.205, -0.79), bev=0.002), "panel_grey_dk")   # recess ceiling above the displays
# tan leather brow under the module, running full width and dropping into the panel wings
def brow_pt(x):   # just under the module's bottom edge, rising with it toward the point
    v = fbot(x - CL); return (x, MF.translation.y + v * math.cos(R(20)) - 0.009, MF.translation.z - v * math.sin(R(20)) - 0.0034)
BD = [0.80, 0.77, 0.74, 0.70, 0.65, 0.6, 0.3, 0.0]
bp = smooth([(CL - 0.835, -0.245, -0.72)] + [brow_pt(CL - d) for d in BD] + [brow_pt(CL + d) for d in reversed(BD[:-1])] + [(CL + 0.835, -0.245, -0.72)], 6)
S.add(g_sweep(bp, prof_rrect(0.022, 0.016, 0.006)), "leather_trim")

# ---- the module: a dark body with mid-grey section plates; the gaps between plates read as seams
S.add(g_prism(MOD_POLY, 0.07, MF, bev=0.002, seg=1), "panel_grey_dk")
PI = FH - 0.005
plate(MF, 0, 0, 0.598, 2 * PI, "fcp_grey")
for sx in (-1, 1):
    plate(MF, sx * 0.381, 0, 0.154, 2 * PI, "fcp_grey")    # radio tuning unit
    plate(MF, sx * 0.520, 0, 0.116, 2 * PI, "fcp_grey")    # display control panel
    # tapered outboard plate, inset from both curved edges until they meet
    grid = [0.587 + k * 0.004 for k in range(60)]
    grid = [u for u in grid if ftop(u) - 0.006 > fbot(u) + 0.005]
    ue = grid[-1] + 0.002
    plate(MF, 0, 0, 0, 0, "fcp_grey", poly=[(sx * u, fbot(u) + 0.005) for u in grid] + [(sx * ue, 0.5 * (ftop(ue) + fbot(ue)) - 0.0005)]
          + [(sx * u, ftop(u) - 0.006) for u in reversed(grid)])
MFs = MF @ Matrix.Translation((0, 0, 0.003))
def knob2(M, u, v, r, h, top=None, arc=True, dual=False):
    """Glareshield knob: knurled, legend printed on its cap, an engraved scale arc around it."""
    knob(M, u, v, r=r, h=h, dual=dual, skirt=False)
    if top: decal(top, r * (1.25 if dual else 1.55), r * 0.8, P_(M, u, v, h + 0.0017), dens=7000)
    if arc: decal("", r * 3.0, r * 3.0, P_(M, u, v, 0.0), "w", "arc")
def outline(M, u, v, w, h, mat="knob_white", t=0.0008):
    for dx, dy, ww, hh in ((0, h / 2, w, t), (0, -h / 2, w, t), (w / 2, 0, t, h), (-w / 2, 0, t, h)):
        D.add(g_box(ww, hh, 0.0012, P_(M, u + dx, v + dy, 0.0006), bev=0, seg=1), mat)

# flight control panel (centre): four readouts, their knobs, vertical mode-key columns, autopilot keys with green LEDs
for i, x in enumerate((-0.225, -0.08, 0.08, 0.225)):
    D.add(g_box(0.09, 0.033, 0.002, P_(MFs, x, 0.024, 0.001), bev=0.0008, seg=1), "fcp_inset")
    D.add(g_box(0.080, 0.026, 0.004, P_(MFs, x, 0.024, 0.002), bev=0.001), "display_bezel")
    screen("fcp_ro_%d" % (i + 1), 0.074, 0.021, P_(MFs, x, 0.024, 0.0042))
knob2(MFs, -0.225, -0.018, 0.0115, 0.014, "PUSH\nFMS"); decal("SPD", 0.016, 0.005, P_(MFs, -0.225, 0.0035, 0.0))
decal("FMS", 0.016, 0.0045, P_(MFs, -0.258, -0.007, 0.0)); decal("MAN", 0.016, 0.0045, P_(MFs, -0.192, -0.007, 0.0))
knob2(MFs, -0.08, -0.016, 0.0115, 0.014, "PUSH\nSYNC"); decal("HDG", 0.016, 0.005, P_(MFs, -0.08, 0.0055, 0.0))
knob2(MFs, 0.08, -0.016, 0.0125, 0.016, "PUSH\nCNCL", dual=True); decal("ALT", 0.016, 0.005, P_(MFs, 0.08, 0.0055, 0.0))
D.add(g_box(0.03, 0.024, 0.003, P_(MFs, 0.225, -0.018, 0.0015), bev=0.001, seg=1), "black_plastic")   # vertical-speed thumbwheel
D.add(g_fluted(0.011, 0.009, P_(MFs, 0.225 - 0.0045, -0.018, 0.0, ry=R(90)), n=24, fd=0.12), "knob_black")
decal("UP", 0.01, 0.004, P_(MFs, 0.245, -0.008, 0.0)); decal("DN", 0.01, 0.004, P_(MFs, 0.245, -0.028, 0.0)); decal("VS", 0.012, 0.005, P_(MFs, 0.225, 0.0035, 0.0))
FK = dict(w=0.018, h=0.010)
for u, names in ((-0.153, ["HDG", "NAV", "APPR"]), (0.153, ["ALT", "VS", "FLC"])):
    for j, t in enumerate(names): key(MFs, u, 0.026 - j * 0.022, lg=t, **FK); D.add(g_cyl(0.0012, 0.0012, 0.0008, P_(MFs, u, 0.0335 - j * 0.022, 0.0004), seg=8), "led_green")
for u, t in ((-0.106, "B/C"), (-0.054, "1/2\nBANK"), (0.054, "VNAV"), (0.106, "XFR")): key(MFs, u, -0.036, lg=t, **FK)
for j, t in enumerate(("AP", "YD", "CPL")):
    key(MFs, 0.006, 0.028 - j * 0.019, 0.02, 0.011, t)
    D.add(g_cyl(0.0015, 0.0015, 0.0008, P_(MFs, -0.014, 0.028 - j * 0.019, 0.0004), seg=8), "led_green")
key(MFs, 0.006, -0.032, 0.02, 0.011, "EDM"); outline(MFs, 0.006, -0.032, 0.026, 0.017, "switch_red", 0.0015)
for sx in (-1, 1):
    key(MFs, sx * 0.282, 0.022, 0.02, 0.011, "A/T")
    key(MFs, sx * 0.282, -0.026, 0.016, 0.011, "FD"); outline(MFs, sx * 0.282, -0.026, 0.024, 0.019)

# radio tuning unit, display control panel and the tapered outboard panel, mirrored for each pilot
for sx in (-1, 1):
    tag = "l" if sx < 0 else "r"
    U = lambda u: sx * u
    # radio tuning unit: screen, four line-select keys outboard, function keys and two knobs inboard
    D.add(g_box(0.088, 0.070, 0.004, P_(MFs, U(0.381), 0.0, 0.002), bev=0.0012), "display_bezel")
    screen("screen_rmu_" + tag, 0.078, 0.060, P_(MFs, U(0.381), 0.0, 0.0042))
    for j in range(4):
        v = 0.024 - j * 0.016
        key(MFs, U(0.448), v, 0.011, 0.008)
        D.add(g_cyl(0.0016, 0.0016, 0.0008, P_(MFs, U(0.4335), v, 0.0004), seg=10), "knob_white")
    for j, t in enumerate(("TUNE\nMENU", "IDENT", "1/2")): key(MFs, U(0.316), 0.016 - j * 0.019, 0.018, 0.012, t)
    knob(MFs, U(0.316), 0.035, r=0.005, h=0.007, skirt=False, ptr=True); decal("BRT", 0.01, 0.0035, P_(MFs, U(0.33), 0.04, 0.0))
    knob2(MFs, U(0.316), -0.035, 0.0065, 0.009, None, arc=False, dual=True)
    # display control panel: bracketed key groups and the baro knob
    for v, title, names in ((0.026, "NAV SRC", ["NAV", "FMS"]), (0.005, "PFD", ["FULL\nHALF", "MAP"]), (-0.016, "RANGE", ["-", "+"])):
        decal(title, 0.06, 0.0048, P_(MFs, U(0.52), v + 0.0105, 0.0), "w", "title")
        for k, t in enumerate(names): key(MFs, U(0.52) + (k - 0.5) * 0.029, v, 0.022, 0.010, t)
    knob2(MFs, U(0.505), -0.033, 0.0082, 0.012, "PUSH\nSTD", arc=False, dual=True)
    decal(["BARO", "IN  HPA"], 0.024, 0.009, P_(MFs, U(0.538), -0.033, 0.0))
    # outboard, spaced as in the photo: master warning/caution, roll spoilers, HUD and EVS knobs; labels above,
    # functions below. The last 7 cm to the point stay clear.
    MW = P_(MFs, U(0.604), -0.008, 0.0)
    D.add(g_box(0.031, 0.031, 0.004, MW @ M_at(0, 0, 0.002), bev=0.001), "black_plastic")
    lw = part("lamp_master_warn_" + tag.upper()); lw.add(g_box(0.025, 0.0122, 0.004, MW @ M_at(0, 0.0066, 0.005), bev=0.0008, seg=1), "lamp_warn")
    lc = part("lamp_master_caut_" + tag.upper()); lc.add(g_box(0.025, 0.0122, 0.004, MW @ M_at(0, -0.0066, 0.005), bev=0.0008, seg=1), "lamp_caut")
    decal("WARN", 0.016, 0.0045, MW @ M_at(0, 0.0066, 0.0074), "r"); decal("CAUT", 0.016, 0.0045, MW @ M_at(0, -0.0066, 0.0074), "a")
    decal(["MASTER", "WARNING/CAUTION"], 0.034, 0.0075, P_(MFs, U(0.604), 0.0175, 0.0))
    korry(MFs, U(0.640), -0.006, s=0.021, top=None, bot=None)
    decal("ROLL SPLRS", 0.026, 0.004, P_(MFs, U(0.640), 0.0155, 0.0)); decal("PLT CONT" if sx < 0 else "F/O CONT", 0.022, 0.0036, P_(MFs, U(0.640), -0.0255, 0.0))
    for u, r, nm, lo, hi, fn in ((0.676, 0.0115, "HUD", "DIM", "BRT", "PUSH/MODE"), (0.714, 0.0105, "EVS", "MIN", "MAX", "PUSH/EVS CAL")):
        knob2(MFs, U(u), -0.004, r, 0.013)
        decal(nm, 0.012, 0.0035, P_(MFs, U(u), 0.0175, 0.0))
        decal(lo, 0.008, 0.003, P_(MFs, U(u) - r * 1.3, -0.004 - r * 1.35, 0.0)); decal(hi, 0.008, 0.003, P_(MFs, U(u) + r * 1.3, -0.004 - r * 1.35, 0.0))
        decal(fn, 0.026, 0.0035, P_(MFs, U(u), -0.0305, 0.0))

# ================================================================ windshield frame, walls, ceiling, overhead
WINDOWS = []
S.add(g_sweep([WS_C, HD_C], prof_rrect(0.07, 0.06, 0.02), up=(0, 0, 1)), "post_charcoal")
for side in (1, -1):
    X = (lambda x: x) if side > 0 else mx
    M_ = (lambda p: Vector(p)) if side > 0 else mirror
    S.add(g_sweep([M_(WS_K), M_(HD_K)], prof_rrect(0.10, 0.07, 0.025), up=(0, 0, 1)), "post_charcoal")       # corner post
    S.add(g_sweep([M_(HD_K), HD_C], prof_rrect(0.09, 0.12, 0.02, cy=0.025)), "post_charcoal")                # windshield header
    S.add(g_sweep([M_(HD_K + Vector((0, 0, 0.02))), Vector((X(-0.455), 0.39, 0.30))], prof_rrect(0.07, 0.05, 0.015)), "post_charcoal")  # upper window frame
    sp = smooth([(X(xw(z) + 0.012), sill(z) - 0.005, z) for z in (-0.885, -0.75, -0.6, -0.45, -0.3, -0.2, 0.30)], 4)
    S.add(g_sweep(sp, prof_rrect(0.07, 0.04, 0.015)), "post_charcoal")                                         # sill
    S.add(g_sweep([(X(-0.455), -0.05, 0.30), (X(-0.455), 0.41, 0.30)], prof_rrect(0.08, 0.07, 0.02), up=(0, 0, 1)), "post_charcoal")
    # lower side wall (below the sill), following the taper
    zs = (-0.92, -0.85, -0.75, -0.6, -0.45, -0.3, -0.2, 0.0, 0.3, 0.6, 0.95)
    S.add(g_loft([[(X(xw(z)), -1.10, z), (X(xw(z)), sill(z) - 0.012, z), (X(xw(z) - 0.05), sill(z) - 0.012, z), (X(xw(z) - 0.05), -1.10, z)] for z in zs]), "leather_trim")
    # sun visor rail with its T-handle
    S.add(g_sweep([(X(-0.40), 0.355, -0.36), (X(-0.40), 0.355, 0.05)], prof_circle(0.006, 10)), "chrome")
    S.add(g_box(0.012, 0.05, 0.012, M_at(X(-0.40), 0.33, -0.22), bev=0.003), "black_plastic")
    S.add(g_box(0.012, 0.012, 0.07, M_at(X(-0.40), 0.305, -0.22), bev=0.004), "black_plastic")
    S.add(g_box(0.06, 0.14, 1.37, M_at(X(-0.50), 0.46, 0.265), bev=0.01), "sidewall_pad")
    S.add(g_box(0.06, 0.46, 0.65, M_at(X(-0.50), 0.18, 0.63), bev=0.01), "sidewall_pad")
    # window panes for the sim's glare layer: front pane, then side pane
    WINDOWS.append([list(M_(WS_K + Vector((0.02, 0.02, -0.005)))), list(WS_C + Vector((0, 0.02, 0))), list(HD_C + Vector((0, -0.01, 0.01))), list(M_(HD_K + Vector((0.01, -0.01, 0))))])
    WINDOWS.append([[X(xw(-0.86) + 0.004), sill(-0.86) + 0.02, -0.86], [X(-0.462), -0.01, 0.30], [X(-0.462), 0.385, 0.30], [X(-0.432), 0.385, -0.42]])
# ceiling: an arch swept fore-aft
arch = [(a, 0.50 - 0.10 * (a / 1.03) ** 2) for a in [-1.03 + 2.06 * k / 16 for k in range(17)]]
arch = arch + [(a, b + 0.03) for (a, b) in reversed(arch)]
S.add(g_sweep([(CL, 0.0, -0.47), (CL, 0.0, 0.96)], arch), "sidewall_pad")

# overhead panel. Frame MO: local x = right, local y = aft (the "up" of its text when the pilot tips
# their head back), local z = down; its face is the plane y = 0.37 in the cockpit.
MO = Matrix.Translation((CL, 0.37, -0.13)) @ Matrix.Rotation(R(90), 4, "X")
S.add(g_box(0.64, 0.92, 0.06, P_(MO, 0, 0, -0.03), bev=0.006), "panel_grey_dk")
for sx in (-1, 1):  # chrome flood-light eyeballs beside the front of the panel
    D.add(g_cyl(0.026, 0.022, 0.02, P_(MO, sx * 0.355, -0.40, 0.01), seg=24, bev=0.003), "black_plastic")
    D.add(g_torus(0.019, 0.004, P_(MO, sx * 0.355, -0.40, 0.021)), "chrome")
    D.add(g_sphere(0.016, P_(MO, sx * 0.355, -0.40, 0.018)), "chrome")
    D.add(g_cyl(0.011, 0.011, 0.002, P_(MO, sx * 0.355, -0.40, 0.033), seg=20), "knob_white")
def ov_place(kind, u, v, nm, o):
    MOz = MO @ Matrix.Translation((0, 0, 0.004))
    dn = DENS_OVH
    if kind == "pb":
        korry(MOz, u, v, top=o.get("top", "FAIL"), tc=o.get("tc", "a"), bot=o.get("bot", "OFF"), bc=o.get("bc", "w"), dens=dn)
        decal(nm, 0.03, 0.005, P_(MOz, u, v + 0.0145, 0.0), dens=dn)
    elif kind == "tog":
        toggle(MOz, u, v, up=o.get("up", True))
        decal(nm, 0.03, 0.005, P_(MOz, u, v + 0.0135, 0.0), dens=dn)
        decal(o.get("a", "ON"), 0.01, 0.0038, P_(MOz, u + 0.011, v + 0.006, 0.0), dens=dn)
    elif kind == "sel":
        selector(MOz, u, v, r=0.0095)
        decal(nm, 0.03, 0.005, P_(MOz, u, v - 0.0155, 0.0), dens=dn)
        tk = o.get("ticks", ("OFF", "AUTO", "ON"))
        for k, t in enumerate(tk):
            a = R(-60 + 120 * k / max(1, len(tk) - 1))
            decal(t, 0.012, 0.0036, P_(MOz, u + 0.0155 * math.sin(a), v + 0.0155 * math.cos(a), 0.0), dens=dn)
    elif kind == "knob":
        knob(MOz, u, v, r=0.008, h=0.011, dual=True, skirt=False)
        decal(nm, 0.03, 0.005, P_(MOz, u, v - 0.0145, 0.0), dens=dn)
    elif kind == "fire":
        D.add(g_box(0.008, 0.008, 0.012, P_(MOz, u, v, 0.006), bev=0.002), "chrome")
        D.add(g_box(0.036, 0.014, 0.014, P_(MOz, u, v, 0.018), bev=0.003), "switch_red")
        decal(nm, 0.03, 0.007, P_(MOz, u, v, 0.025), dens=dn)
    elif kind == "guard":
        guard(MOz, u, v, o.get("col", "r"))
        decal(nm, 0.034, 0.005, P_(MOz, u, v + 0.0185, 0.0), dens=dn)
CAP_ON = {"top": "", "bot": "ON", "bc": "c"}
OVH = [  # rows front to aft, four columns left to right: (title, [(kind, names, options)])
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
    [("TERRAIN", [("pb", ["TAWS", "GS INHB", "FLAP OVRD"], {"top": "", "bot": "INHB", "bc": "a"})]),
     ("TCAS", [("sel", ["MODE"], {"ticks": ("STBY", "TA", "TA/RA")}), ("pb", ["TEST", "ABV", "BLW"], CAP_ON)]),
     ("STALL PROTECTION", [("pb", ["L SHAKER", "R SHAKER", "PUSHER"], {})]),
     ("SERVICES", [("pb", ["LAV", "GALLEY", "WATER"], {}), ("tog", ["TEST"], {"a": "TEST"})])],
]
for row, cols in enumerate(OVH):
    cv = -0.384 + row * 0.128
    for col, (title, ctrls) in enumerate(cols):
        cu = -0.2325 + col * 0.155
        S.add(g_box(0.15, 0.123, 0.004, P_(MO, cu, cv, 0.002), bev=0.0012, seg=1), "panel_grey")
        decal(title, 0.14, 0.0062, P_(MO, cu, cv + 0.053, 0.004), "w", "title", dens=DENS_OVH)
        DV = {1: [-0.004], 2: [0.020, -0.026], 3: [0.026, -0.008, -0.042]}[len(ctrls)]
        for (kind, names, opt), dv in zip(ctrls, DV):
            n = len(names)
            for k, nm in enumerate(names):
                ov_place(kind, cu - 0.0625 + 0.125 * (k + 0.5) / n, cv + dv, nm, opt)
S.add(g_box(0.07, 0.055, 0.06, M_at(CL, 0.33, -0.54), bev=0.01), "post_charcoal")  # standby compass and its lights
D.add(g_sphere(0.013, M_at(CL, 0.30, -0.555)), "knob_white")
for sx in (-1, 1): D.add(g_sphere(0.009, M_at(CL + sx * 0.05, 0.305, -0.55)), "switch_yellow")

# ================================================================ centre pedestal
S.add(g_box(0.36, 0.50, 0.92, M_at(CL, -0.85, -0.16), bev=0.012, seg=3), "panel_grey")
for sx in (-1, 1):
    S.add(g_sweep([(CL + sx * 0.19, -0.605, -0.58), (CL + sx * 0.19, -0.605, 0.30)], prof_rrect(0.035, 0.05, 0.015)), "leather_trim")
MPD = Matrix.Translation((CL, -0.685, -0.665)) @ Matrix.Rotation(R(-20), 4, "X")
S.add(g_box(0.38, 0.30, 0.15, MPD @ M_at(0, -0.005, -0.075), bev=0.012), "panel_grey")
S.add(g_box(0.38, 0.42, 0.16, M_at(CL, -0.93, -0.69), bev=0.01), "panel_grey")
for sx in (-1, 1):
    S.add(g_box(0.025, 0.31, 0.05, MPD @ M_at(sx * 0.178, -0.005, 0.0), bev=0.008), "leather_trim")
S.add(g_box(0.335, 0.26, 0.016, MPD @ M_at(0, 0, 0.008), bev=0.003), "display_bezel")
screen("screen_ped", 0.315, 0.236, MPD @ M_at(0, 0.002, 0.0166))
TOP = lambda x, y, z: M_at(x, y, z, rx=R(-90))   # flat on the pedestal deck, text reading from the seat
TP = lambda x, z: M_at(x, -0.595, z, rx=R(-90))  # on top of a pedestal sub-panel
def ped_plate(x, z, w, dz, mat="panel_grey_dk"):
    S.add(g_box(w, 0.005, dz, M_at(x, -0.5975, z), bev=0.0012, seg=1), mat)
# A. multifunction keyboards either side of the speed-brake slot
KB = list("1234567") + list("ABCDEFG") + list("HIJKLMN") + list("OPQRSTU") + ["V", "W", "X", "Y", "Z", "CLR", "DEL"]
for sx in (-1, 1):
    ped_plate(CL + sx * 0.097, -0.485, 0.13, 0.125)
    keygrid(TP(CL + sx * 0.097, -0.485), -0.054, 0.04, 7, 5, 0.018, 0.019, kw=0.0145, kh=0.0145, kd=0.005, legends=KB)
    decal("MKP", 0.02, 0.005, TP(CL + sx * 0.097, -0.538))
ped_plate(CL, -0.485, 0.05, 0.125)
# B. thrust quadrant in the centre, speed brake to its left, cursor control panels either side
S.add(g_box(0.084, 0.045, 0.22, M_at(CL, -0.575, -0.31), bev=0.006), "panel_grey_dk")
for dx in (-0.022, 0.022): S.add(g_box(0.007, 0.004, 0.18, M_at(CL + dx, -0.5515, -0.31), bev=0.001, seg=1), "black_plastic")
for i, dx in enumerate((-0.022, 0.022)):
    t = part("thrust_" + ("L" if i == 0 else "R"), loc=(CL + dx, -0.553, -0.30))
    t.add(g_box(0.010, 0.13, 0.018, M_at(0, 0.065, 0), bev=0.003), "satin_metal")
    t.add(g_cyl(0.011, 0.011, 0.036, M_at(dx * 0.4, 0.132, 0, ry=R(90)), seg=20, bev=0.002), "chrome")
    t.add(g_cyl(0.0075, 0.0075, 0.006, M_at(dx * 0.4 + (0.019 if dx > 0 else -0.019), 0.132, 0, ry=R(90)), seg=16), "black_plastic")
S.add(g_box(0.012, 0.004, 0.14, M_at(CL - 0.062, -0.596, -0.30), bev=0.001, seg=1), "black_plastic")
sb = part("speedbrake", loc=(CL - 0.062, -0.595, -0.28))
sb.add(g_box(0.008, 0.15, 0.016, M_at(0, 0.075, 0), bev=0.003), "satin_metal")
sb.add(g_box(0.026, 0.04, 0.022, M_at(0, 0.155, 0), bev=0.006), "knob_black")
decal("THRUST", 0.04, 0.0065, TOP(CL, -0.5525, -0.413))
for z, t in ((-0.385, "TO"), (-0.362, "CLB"), (-0.255, "IDLE"), (-0.232, "REV")): decal(t, 0.02, 0.0055, TOP(CL + 0.056, -0.5966, z))
decal("SPD BRK", 0.03, 0.0055, TOP(CL - 0.062, -0.5966, -0.385))
for z, t in ((-0.34, "RET"), (-0.245, "FULL")): decal(t, 0.018, 0.0045, TOP(CL - 0.081, -0.5966, z))
for sx in (-1, 1):
    cx = CL + sx * 0.12
    ped_plate(cx, -0.31, 0.088, 0.22)
    D.add(g_cyl(0.036, 0.038, 0.01, M_at(cx, -0.590, -0.335, rx=R(90)), seg=32, bev=0.002), "satin_metal")
    D.add(g_cyl(0.012, 0.014, 0.022, M_at(cx, -0.575, -0.335, rx=R(90)), seg=20), "knob_black")
    D.add(g_sphere(0.03, M_at(cx, -0.562, -0.335) @ Matrix.Diagonal((1, 0.62, 1, 1)), u=28, v=14), "knob_black")
    D.add(g_fluted(0.008, 0.016, M_at(cx + sx * 0.036, -0.595, -0.385, ry=R(90)) @ Matrix.Translation((0, 0, -0.008)), n=18), "knob_black")  # scroll wheel
    keygrid(TP(cx, -0.244), -0.026, 0.011, 3, 2, 0.026, 0.022, kw=0.021, kh=0.014, legends=["PFD", "MFD", "CAS", "CHKL", "MENU", "ESC"])
    keygrid(TP(cx, -0.405), -0.013, 0.0, 2, 1, 0.026, 0, kw=0.021, kh=0.014, legends=["SEL", "ENT"])
    decal("CURSOR", 0.03, 0.005, TP(cx, -0.29))
# C. radio and audio panels: lit keys and a row of volume knobs
RAD = ["VHF1", "VHF2", "VHF3", "HF1", "HF2", "SAT", "NAV1", "NAV2", "ADF", "DME", "MKR", "PA", "INT", "CAB", "EMER", "MUTE", "ID", "R/T"]
for sx in (-1, 1):
    cx = CL + sx * 0.089
    ped_plate(cx, -0.11, 0.152, 0.158)
    decal("AUDIO / RADIO", 0.06, 0.0055, TP(cx, -0.182))
    keygrid(TP(cx, -0.11), -0.0575, 0.058, 6, 3, 0.023, 0.022, kw=0.019, kh=0.014, kd=0.005, legends=RAD, bar=True)
    for k in range(5): knob(TP(cx, -0.11), -0.05 + 0.025 * k, -0.018, r=0.0062, h=0.01, skirt=False)
    keygrid(TP(cx, -0.11), -0.051, -0.048, 4, 1, 0.034, 0, kw=0.026, kh=0.013, legends=["XPDR", "TCAS", "STBY", "IDENT"])
# D. trim panel (left) and flap lever (right)
ped_plate(CL - 0.088, 0.075, 0.15, 0.17); ped_plate(CL + 0.088, 0.075, 0.15, 0.17)
MT = TP(CL - 0.088, 0.075)
decal("TRIM", 0.04, 0.006, P_(MT, 0, 0.074, 0.0), "w", "title")
selector(MT, -0.035, 0.02, r=0.016); decal("RUDDER", 0.03, 0.005, P_(MT, -0.035, -0.004, 0.0))
rocker(MT, 0.03, 0.02); decal("AILERON", 0.03, 0.005, P_(MT, 0.03, -0.004, 0.0))
for k, (u, t) in enumerate(((-0.04, "STAB CH 1"), (0.0, "STAB CH 2"), (0.04, "MACH TRIM"))):
    key(MT, u, -0.035, 0.03, 0.016, t, bar=True)
guard(MT, -0.04, -0.064, "r"); decal("STAB DISC", 0.03, 0.005, P_(MT, 0.005, -0.064, 0.0))
S.add(g_box(0.012, 0.004, 0.14, M_at(CL + 0.085, -0.5925, 0.075), bev=0.001, seg=1), "black_plastic")
fl = part("flap_lever", loc=(CL + 0.085, -0.595, 0.075))
fl.add(g_box(0.010, 0.12, 0.018, M_at(0, 0.06, 0), bev=0.003), "satin_metal")
fl.add(g_box(0.05, 0.022, 0.032, M_at(0, 0.125, 0), bev=0.006), "chrome")
decal("FLAPS", 0.03, 0.0065, TOP(CL + 0.13, -0.5945, 0.002))
for z, t in ((0.03, "0"), (0.06, "6"), (0.09, "16"), (0.12, "30")): decal(t, 0.012, 0.0055, TOP(CL + 0.113, -0.5945, z))
keygrid(TP(CL + 0.148, 0.075), 0, 0.05, 1, 4, 0, 0.033, kw=0.02, kh=0.016, legends=["FLAP", "GPWS", "EMER", "ALTN"], bar=True)
# E. cup holders and stowage
for sx in (-1, 1):
    D.add(g_torus(0.04, 0.006, M_at(CL + sx * 0.10, -0.60, 0.24, rx=R(90))), "chrome")
    S.add(g_cyl(0.038, 0.038, 0.01, M_at(CL + sx * 0.10, -0.607, 0.24, rx=R(90)), seg=28), "black_plastic")
S.add(g_box(0.08, 0.05, 0.12, M_at(CL, -0.58, 0.25), bev=0.008), "carbon")

# ================================================================ side consoles, seats, floor, back wall
for side in (1, -1):
    X = (lambda x: x) if side > 0 else mx
    zs = (-0.47, -0.42, -0.3, -0.1, 0.1, 0.40)
    rings = [[(X(-0.215), -1.08, z), (X(-0.215), -0.445, z), (X(-0.23), -0.43, z), (X(xw(z) + 0.002), -0.43, z), (X(xw(z) + 0.002), -1.08, z)] for z in zs]
    S.add(bevel_sharp(g_loft(rings), 0.012, 3), "leather_trim")
    S.add(g_box(0.15, 0.008, 0.20, M_at(X(-0.33), -0.426, -0.12), bev=0.002), "panel_grey_dk")
    D.add(g_torus(0.035, 0.006, M_at(X(-0.30), -0.43, 0.10, rx=R(90))), "chrome")
    S.add(g_cyl(0.033, 0.033, 0.01, M_at(X(-0.30), -0.435, 0.10, rx=R(90)), seg=28), "black_plastic")
    S.add(g_box(0.16, 0.06, 0.12, M_at(X(-0.40), -0.40, 0.28), bev=0.01), "panel_grey_dk")
    x0 = X(0.0)
    S.add(g_box(0.50, 0.13, 0.50, M_at(x0, -0.66, 0.14), bev=0.04, seg=4), "leather_seat")
    S.add(g_box(0.50, 0.70, 0.13, M_at(x0, -0.22, 0.46, rx=R(12)), bev=0.045, seg=4), "leather_seat")
    S.add(g_box(0.52, 0.72, 0.04, M_at(x0, -0.22, 0.54, rx=R(12)), bev=0.015, seg=3), "carbon")
    S.add(g_box(0.30, 0.18, 0.12, M_at(x0, 0.21, 0.55, rx=R(8)), bev=0.04, seg=4), "leather_seat")
    for ax in (-0.29, 0.29):
        S.add(g_box(0.07, 0.06, 0.40, M_at(x0 + ax, -0.45, 0.20), bev=0.02, seg=3), "leather_trim")
S.add(g_cyl(0.05, 0.05, 0.016, M_at(-0.32, -0.41, -0.30, rx=R(75)), seg=32, bev=0.004), "black_plastic")  # tiller
D.add(g_torus(0.05, 0.004, M_at(-0.32, -0.41, -0.30, rx=R(75)) @ Matrix.Translation((0, 0, 0.008))), "satin_metal")
D.add(g_cyl(0.007, 0.007, 0.03, M_at(-0.32, -0.40, -0.30, rx=R(75)) @ Matrix.Translation((0, 0.035, 0.022)), seg=10), "black_plastic")
S.add(g_box(2.10, 0.04, 2.0, M_at(CL, -1.12, -0.10), bev=0.005), "carpet")
S.add(g_box(2.10, 1.65, 0.04, M_at(CL, -0.30, 0.97), bev=0.005), "sidewall_pad")

# ================================================================ control wheels
for side in (1, -1):
    x0 = -0.02 if side > 0 else mx(-0.02)
    tag = "L" if side > 0 else "R"
    col = part("yoke_col_" + tag, loc=(x0, -1.06, -0.60))
    col.add(g_sweep([(0, 0, 0), (0, 0.63, 0.06)], prof_circle(0.026, 16), up=(0, 0, 1)), "black_plastic")
    col.add(g_cyl(0.06, 0.045, 0.06, M_at(0, 0.03, 0, rx=R(90)), seg=24), "rubber")
    wh = part("yoke_wheel_" + tag, loc=(0, 0.64, 0.08), parent=col)
    wh.add(g_cyl(0.062, 0.062, 0.055, Matrix(), seg=40, bev=0.006), "black_plastic")
    wh.add(g_torus(0.062, 0.006, M_at(0, 0, 0.028), n=48), "chrome")
    wh.add(g_cyl(0.05, 0.046, 0.006, M_at(0, 0, 0.03), seg=40), "knob_black")
    wh.add(g_cyl(0.02, 0.02, 0.08, M_at(0, 0, -0.06), seg=16), "black_plastic")
    for s in (-1, 1):
        horn = smooth([(s * 0.05, -0.005, 0), (s * 0.10, -0.035, 0), (s * 0.150, -0.02, 0), (s * 0.172, 0.04, 0), (s * 0.168, 0.12, 0)], 8)
        wh.add(g_sweep(horn, prof_circle(0.017, 14), up=(0, 0, 1)), "yoke_leather")
        wh.add(g_sweep(smooth([(s * 0.172, 0.035, 0), (s * 0.170, 0.08, 0), (s * 0.168, 0.125, 0)], 6), prof_circle(0.022, 16), up=(0, 0, 1)), "rubber")
        wh.add(g_sphere(0.022, M_at(s * 0.168, 0.125, 0)), "rubber")
    wh.add(g_cyl(0.007, 0.007, 0.006, M_at(-0.168, 0.148, 0, rx=R(-90)), seg=16), "switch_red")
    wh.add(g_box(0.012, 0.006, 0.02, M_at(-0.15, 0.142, 0.012), bev=0.001, seg=1), "black_plastic")
    wh.add(g_box(0.010, 0.006, 0.016, M_at(0.15, 0.142, 0.012), bev=0.001, seg=1), "black_plastic")

# ================================================================ build objects
LABELS = flush_decals()
for p in PARTS:
    if p.parent is None: p.build()
for p in PARTS:
    if p.parent is not None: p.build()
static = S.obj
tri = lambda o: sum(len(pg.vertices) - 2 for pg in o.data.polygons)
log("objects", len(PARTS), "static tris ~", tri(static), "detail tris ~", tri(D.obj), "all ~", sum(tri(p.obj) for p in PARTS))

# lightmap UVs for the static mesh
me = static.data
lm = me.uv_layers.new(name="lightmap"); me.uv_layers.active = lm
bpy.context.view_layer.objects.active = static
for o in bpy.context.view_layer.objects: o.select_set(o is static)
bpy.ops.object.mode_set(mode="EDIT"); bpy.ops.mesh.select_all(action="SELECT")
bpy.ops.uv.smart_project(angle_limit=R(60), island_margin=0.003, area_weight=0.0, scale_to_bounds=False)
bpy.ops.object.mode_set(mode="OBJECT")
me.uv_layers.active = me.uv_layers["UVMap"]
log("lightmap uv done")

# ---------------------------------------------------------------- cycles setup
sc = bpy.context.scene
sc.render.engine = "CYCLES"
prefs = bpy.context.preferences.addons["cycles"].preferences
prefs.compute_device_type = "METAL"; prefs.refresh_devices()
for d in prefs.devices: d.use = (d.type == "METAL")
sc.cycles.device = "GPU"
world = bpy.data.worlds.new("sky"); sc.world = world; world.use_nodes = True
bg = world.node_tree.nodes["Background"]; bg.inputs[0].default_value = (0.78, 0.84, 0.92, 1); bg.inputs[1].default_value = 1.6

if BAKE:
    res = int(arg("--bakeres", "2048"))
    img = bpy.data.images.new("deck_ao", res, res, alpha=False, float_buffer=False)
    nodes = []
    for m in static.data.materials:
        nt = m.node_tree; n = nt.nodes.new("ShaderNodeTexImage"); n.image = img; nt.nodes.active = n; nodes.append((nt, n))
    hidden = [p.obj for p in PARTS if p is not S and p is not D]
    for o in hidden: o.hide_render = True
    world.light_settings.distance = 0.35
    sc.cycles.samples = int(arg("--bakesamples", "128"))
    me.uv_layers.active = me.uv_layers["lightmap"]
    bpy.context.view_layer.objects.active = static
    for o in bpy.context.view_layer.objects: o.select_set(o is static)
    log("baking AO", res)
    bpy.ops.object.bake(type="AO", margin=12, use_clear=True, uv_layer="lightmap")
    me.uv_layers.active = me.uv_layers["UVMap"]
    aop = os.path.join(os.path.dirname(OUT), "cockpit_ao.jpg")
    sc.render.image_settings.file_format = "JPEG"; sc.render.image_settings.quality = 88
    img.save_render(aop)
    log("saved", aop, os.path.getsize(aop) // 1024, "KB")
    for nt, n in nodes: nt.nodes.remove(n)
    for o in hidden: o.hide_render = False

# ---------------------------------------------------------------- export
# exported as GLB, then repacked as glTF JSON with an embedded buffer when OUT ends in .json,
# so static hosts that refuse .glb still serve it
os.makedirs(os.path.dirname(OUT), exist_ok=True)
TMP = OUT[:-5] + ".glb" if OUT.endswith(".json") else OUT
bpy.ops.export_scene.gltf(filepath=TMP, export_format="GLB", export_yup=False, export_apply=True, export_texcoords=True,
                          export_normals=True, export_materials="EXPORT", export_cameras=False, export_lights=False,
                          export_animations=False, export_draco_mesh_compression_enable="--draco" in argv)
if TMP != OUT:
    import json, struct, base64
    raw = open(TMP, "rb").read(); os.remove(TMP)
    off, doc, binc = 12, None, b""
    while off < len(raw):
        ln, kind = struct.unpack_from("<II", raw, off); chunk = raw[off + 8: off + 8 + ln]; off += 8 + ln
        if kind == 0x4E4F534A: doc = json.loads(chunk.decode("utf-8"))
        elif kind == 0x004E4942: binc = chunk
    ex = doc["scenes"][doc.get("scene", 0)].setdefault("extras", {})
    ex["labels"] = LABELS
    ex["build"] = int(time.time())
    ex["windows"] = [[[round(c, 4) for c in p] for p in q] for q in WINDOWS]
    doc["buffers"][0]["uri"] = "data:application/octet-stream;base64," + base64.b64encode(binc).decode("ascii")
    with open(OUT, "w") as fh: json.dump(doc, fh, separators=(",", ":"))
log("exported", OUT, os.path.getsize(OUT) // 1024, "KB")
if "--noblend" not in argv: bpy.ops.wm.save_as_mainfile(filepath=os.path.join(HERE, "cockpit.blend"))

# ---------------------------------------------------------------- previews
if PREVIEW:
    os.makedirs(PREVIEW, exist_ok=True)
    # leather grain, fabric and carbon weave for the preview renders only
    for nm, scale, strength in (("leather_trim", 900, 0.15), ("leather_seat", 700, 0.2), ("glareshield", 2500, 0.25), ("sidewall_pad", 500, 0.08), ("carbon", 400, 0.3)):
        m = MATS.get(nm)
        if not m: continue
        nt = m.node_tree
        nz = nt.nodes.new("ShaderNodeTexWave" if nm == "carbon" else "ShaderNodeTexNoise"); nz.inputs["Scale"].default_value = scale
        bp = nt.nodes.new("ShaderNodeBump"); bp.inputs["Strength"].default_value = strength
        nt.links.new(nz.outputs["Fac"], bp.inputs["Height"]); nt.links.new(bp.outputs["Normal"], nt.nodes["Principled BSDF"].inputs["Normal"])
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN")); sc.collection.objects.link(sun)
    sun.data.energy = 3.0; sun.data.angle = R(1.5)
    sun.rotation_euler = look_basis((0.5, -0.75, 0.45)).to_euler()
    sc.cycles.samples = SAMPLES; sc.cycles.use_denoising = True
    for p in PARTS:
        if p.name == "labels": p.obj.hide_render = True
    sc.render.resolution_x, sc.render.resolution_y = 1280, 720
    sc.render.image_settings.file_format = "PNG"
    def shot(name, loc, look=None, rot=None, fov=90):
        cam = bpy.data.objects.new(name, bpy.data.cameras.new(name)); sc.collection.objects.link(cam)
        cam.location = loc; cam.data.sensor_fit = "HORIZONTAL"; cam.data.angle = R(fov); cam.data.clip_start = 0.01
        if look is not None: cam.rotation_euler = look_basis(Vector(look) - Vector(loc)).to_euler()
        else: cam.rotation_euler = rot
        sc.camera = cam; sc.render.filepath = os.path.join(PREVIEW, name + ".png")
        bpy.ops.render.render(write_still=True); log("rendered", name)
    which = (arg("--shots", "eye,ref")).split(",")
    if "eye" in which: shot("eye", (0, 0, 0), rot=(R(-9), 0, 0), fov=90)
    if "pov" in which: shot("pov", (0, 0.06, 0), rot=(R(-12), 0, 0), fov=79)
    if "ref" in which: shot("ref", (CL, 0.24, 0.80), look=(CL, -0.30, -0.70), fov=84)
    if "ped" in which: shot("ped", (CL - 0.2, 0.1, 0.1), look=(CL, -0.6, -0.4), fov=70)
    if "gs" in which: shot("gs", (CL - 0.15, 0.02, -0.15), look=(CL, -0.16, -0.70), fov=70)
    if "side" in which: shot("side", (CL + 0.9, -0.05, -0.45), look=(CL, -0.20, -0.75), fov=70)
    if "ovh" in which: shot("ovh", (0.15, -0.05, 0.25), look=(CL, 0.37, -0.25), fov=80)
    if "up" in which: shot("up", (0.0, 0.0, 0.0), rot=(R(40), 0, 0), fov=90)
log("done")
