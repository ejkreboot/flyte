"""
Builds the flight deck model from SPEC.md and exports it for the sim.

    blender -b --factory-startup --python build_cockpit.py -- [--out ../cockpit.gltf.json] [--bake] [--preview DIR] [--samples N] [--shots eye,ref,pov,ped,ovh,up,photo] [--cam name:x,y,z:lx,ly,lz:fov] [--zones dash,panel,...] [--tolerant] [--noblend]

Everything is authored in the sim's cockpit frame (x right, y up, -z forward, origin at the
captain's eye) and exported with export_yup=False, so glTF coordinates equal sim coordinates.
The big shell surfaces are one mesh ("deck_static") with a second UV set ("lightmap") for baked
ambient occlusion. Small hardware (keys, knobs, switches) is a second mesh ("deck_detail") without
a lightmap, so the shell keeps its lightmap resolution. Moving parts, screens and lamps are separate
named nodes (see SPEC.md). The scene extras carry the label atlas ("labels") and the window panes
("windows") the sim lays its glare layer on.

The geometry lives in the deck/ package: core.py (helpers, materials, hardware), shape.py (the frames
and curves the zones share) and one module per zone, each with a build() that adds to the parts.
"""
import bpy, os, sys, time, importlib

HERE = os.path.dirname(os.path.abspath(__file__))
sys.dont_write_bytecode = True
sys.path.insert(0, HERE)
bpy.ops.wm.read_factory_settings(use_empty=True)   # before deck.core, which creates meshes as it loads
from deck.core import *
from deck.shape import WINDOWS, MP, GLOW_X, glow_uv

OUT = os.path.abspath(arg("--out", os.path.join(HERE, "..", "cockpit.gltf.json")))
PREVIEW = arg("--preview")
BAKE = "--bake" in argv
SAMPLES = int(arg("--samples", "64"))

ZONES = ["dash", "panel", "glare", "shell", "overhead", "pedestal", "cabin", "yoke"]
for z in (arg("--zones").split(",") if arg("--zones") else ZONES):
    try:
        importlib.import_module("deck." + z).build(); log("zone", z)
    except Exception:
        if "--tolerant" not in argv: raise      # --tolerant: preview what does build while a zone is being worked on
        import traceback; traceback.print_exc(); log("ZONE FAILED:", z)

# ================================================================ build objects
LABELS = flush_decals()
for p in PARTS:
    if p.parent is None: p.build()
for p in PARTS:
    if p.parent is not None: p.build()
static = S.obj
tri = lambda o: sum(len(pg.vertices) - 2 for pg in o.data.polygons)
log("controls", len(HOTS), "mv nodes", sum(p.name.startswith("mv.") for p in PARTS))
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
    res = int(arg("--bakeres", "4096"))     # at 2048 the creases where leather parts meet blur into blotches on the tan walls
    img = bpy.data.images.new("deck_ao", res, res, alpha=False, float_buffer=False)
    nodes = []
    for m in static.data.materials:
        nt = m.node_tree; n = nt.nodes.new("ShaderNodeTexImage"); n.image = img; nt.nodes.active = n; nodes.append((nt, n))
    hidden = [p.obj for p in PARTS if p is not S and p is not D and not p.name.startswith("mv.")]   # mv.* parts are hardware split from D: they still shade the shell
    for o in hidden: o.hide_render = True
    world.light_settings.distance = 0.35
    sc.cycles.samples = int(arg("--bakesamples", "256"))
    me.uv_layers.active = me.uv_layers["lightmap"]
    bpy.context.view_layer.objects.active = static
    for o in bpy.context.view_layer.objects: o.select_set(o is static)
    log("baking AO", res)
    bpy.ops.object.bake(type="AO", margin=12, use_clear=True, uv_layer="lightmap")
    # Parts are pushed into one another, so each has a buried stretch that bakes pure black. Where a part emerges, that
    # black meets the lit surface along a line that cuts across the texels, and it shows as a ragged fringe. The buried
    # texels are never seen, so the lit values are spread a few texels into them and the fringe goes.
    import numpy as np
    px = np.empty(res * res * 4, dtype=np.float32); img.pixels.foreach_get(px); px = px.reshape(res, res, 4); a = px[..., 0].copy()
    for _ in range(max(3, res // 400)):
        dark = a < 0.03; tot = np.zeros_like(a); cnt = np.zeros_like(a)
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                if dx or dy:
                    sh = np.roll(np.roll(a, dy, 0), dx, 1); ok = sh >= 0.03; tot += np.where(ok, sh, 0.0); cnt += ok
        fill = dark & (cnt > 0); a[fill] = tot[fill] / cnt[fill]
    # The islands are small (a texel is several millimetres on the deck), so a shadow's edge steps from texel to texel and
    # the darkest creases are noisy. A light blur, well inside the bake margin, turns both into soft contact shadows.
    for _ in range(2 if res >= 4096 else 1):
        for ax in (0, 1):
            a = (np.roll(a, -2, ax) + np.roll(a, 2, ax) + 4 * (np.roll(a, -1, ax) + np.roll(a, 1, ax)) + 6 * a) / 16
    px[..., 0] = px[..., 1] = px[..., 2] = a; img.pixels.foreach_set(px.ravel()); img.update()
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
    try:
        from deck.shell import HUD_EXTRA
        if HUD_EXTRA: ex["hud"] = HUD_EXTRA      # HUD combiner: pivot, stow angle, plate frame and outline (see deck/shell.py)
    except ImportError: pass
    # where each display on the centre panel face lies in the cove's glow picture: [left, top, right, bottom], 0..1 from the top left
    glow = {}; Mi = MP.inverted()
    for name, (w, h, M) in SCREEN_AT.items():
        c = Mi @ M.translation
        if abs(c.z) < 0.03 and abs(c.x) < GLOW_X and (M.to_3x3() @ Vector((0, 0, 1))).dot(MP.to_3x3() @ Vector((0, 0, 1))) > 0.99:
            (u0, v0), (u1, v1) = glow_uv(c.x - w / 2, c.y - h / 2), glow_uv(c.x + w / 2, c.y + h / 2)
            glow[name] = [round(u0, 4), round(1 - v1, 4), round(u1, 4), round(1 - v0, 4)]
    ex["glow"] = glow
    # every operable control (see CONTROLS.md); ids must be unique and every mv.<id> node needs its control
    ids = [c["id"] for c in HOTS]
    dup = sorted({i for i in ids if ids.count(i) > 1})
    if dup: raise RuntimeError("duplicate control ids: %s" % dup)
    orphan = [p.name for p in PARTS if p.name.startswith("mv.") and p.name[3:] not in set(ids)]
    if orphan: raise RuntimeError("mv nodes without a control: %s" % orphan)
    ex["controls"] = HOTS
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
    if "pov" in which: shot("pov", (0, 0.06, 0), rot=(R(-12), 0, 0), fov=79)       # the sim's "panel" view on a 16:9 screen
    if "out" in which: shot("out", (0, 0.06, 0), rot=(R(-2), 0, 0), fov=63)        # the sim's "out" view
    if "left" in which: shot("left", (0, 0.06, 0), rot=(R(-14), R(38), 0), fov=79)  # looking toward the captain's side wall
    if "right" in which: shot("right", (0, 0.06, 0), rot=(R(-14), R(-42), 0), fov=79)  # looking across at the centre and first officer
    # reference cameras: views solved from the photos in refs/ (see refcams.json), for compare_ref.py
    rc_path = os.path.join(HERE, "refcams.json")
    if os.path.exists(rc_path):
        import json
        for rc in json.load(open(rc_path))["cameras"]:
            if rc["name"] not in which: continue
            cam = bpy.data.objects.new(rc["name"], bpy.data.cameras.new(rc["name"])); sc.collection.objects.link(cam)
            w, h = rc["size"]; cam.data.sensor_fit = "HORIZONTAL"; cam.data.sensor_width = 36.0
            cam.data.lens = rc["f_px"] * 36.0 / w; cam.data.clip_start = 0.01
            cam.data.shift_x = -(rc["c"][0] - w / 2) / w; cam.data.shift_y = (rc["c"][1] - h / 2) / w
            ax = [Vector(v) for v in rc["axes"]]     # the camera's right, down and forward directions in the sim frame
            cam.matrix_world = Matrix.Translation(rc["pos"]) @ Matrix((ax[0], -ax[1], -ax[2])).transposed().to_4x4()
            sc.render.resolution_x, sc.render.resolution_y = w, h
            sc.camera = cam; sc.render.filepath = os.path.join(PREVIEW, rc["name"] + ".png")
            bpy.ops.render.render(write_still=True); log("rendered", rc["name"])
        sc.render.resolution_x, sc.render.resolution_y = 1280, 720
    if "ref" in which: shot("ref", (CL, 0.24, 0.80), look=(CL, -0.30, -0.70), fov=84)
    if "ped" in which: shot("ped", (CL - 0.2, 0.1, 0.1), look=(CL, -0.6, -0.4), fov=70)
    if "gs" in which: shot("gs", (CL - 0.15, 0.02, -0.15), look=(CL, -0.16, -0.70), fov=70)
    if "side" in which: shot("side", (CL + 0.9, -0.05, -0.45), look=(CL, -0.20, -0.75), fov=70)
    if "ovh" in which: shot("ovh", (0.15, -0.05, 0.25), look=(CL, 0.37, -0.25), fov=80)
    if "up" in which: shot("up", (0.0, 0.0, 0.0), rot=(R(40), 0, 0), fov=90)
    # ad-hoc views: --cam "name:x,y,z:lookx,looky,lookz:fov[;name2:...]" (sim frame, horizontal fov in degrees)
    for spec in (arg("--cam", "") or "").split(";"):
        if not spec.strip(): continue
        nm, loc, look, fov = spec.split(":")
        shot(nm, tuple(float(v) for v in loc.split(",")), look=tuple(float(v) for v in look.split(",")), fov=float(fov))
log("done")
