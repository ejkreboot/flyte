# Flight deck model spec

What the cockpit model has to look like and how the sim will use it, worked out from the reference pictures in `refs/`.

`refs/` holds other people's photos. They are for looking at only. They are git-ignored and must never be deployed, published or used as textures. The model must not carry any manufacturer name, logo or emblem; yoke hubs, bezels and placards stay unbranded.

## Coordinate frame

The model uses the same frame as `cockpit.js`. All numbers below are metres.

- **Origin:** the captain's design eye point.
- **Axes:** x to the right, y up, z toward the tail (forward is −z).
- **Aircraft centreline:** x = +0.55. "u" below means distance from the centreline.
- **Mirroring:** the first officer's side is the captain's side mirrored about the centreline, x′ = 1.10 − x.

| Reference point | Position |
|---|---|
| Captain's eye | (0, 0, 0) |
| First officer's eye | (1.10, 0, 0) |
| Side-wall inner surface beside the seats (knee height) | x = −0.47 and x = 1.57 (deck about 2.05 m wide) |
| Wedge taper | forward of z = −0.20 the lower walls converge 0.33 m per metre |
| Floor | y = −1.10 |
| Centre of the middle display | (0.55, −0.425, −0.815); panel face tilted back 16° |
| Centre of the glareshield control module | (0.55, −0.1275, −0.7446); face tilted back 13.6° |
| Crest of the hood rim over the module | y ≈ −0.045 |
| Pedestal display centre | (0.55, −0.618, −0.644); face 19.7° above horizontal |

## Reference geometry (how the numbers were found)

`deck/shape.py` holds every shared dimension; this is where they come from.

- **`refs/5_poster`** is a flattened, to-scale drawing of the glareshield control module and the main panel. It gives all sizes *on* those faces: the 15.1-inch displays (0.307 × 0.230 active, 0.432 centre to centre), the module (1.203 tip to tip, 0.0995 tall, sections and every control), and the panel's columns.
- **`refs/6_photo`** is a photo taken from the centreline, about 0.53 m behind the eye plane, a little below eye height. Its camera was solved from the three coplanar displays (pinhole, free principal point, 0.35 px rms) and is recorded in `refcams.json`. With it, any feature on a known plane can be measured (`photo_probe.py`), and the model can be rendered from the same spot and laid over the photo (`--shots photo`, then `compare_ref.py`). `refs/7_photo_curves` marks the three curves that matter most: the hood rim, the module's end with the ridge beyond it, and the edge between dark hood and tan leather.
- **`refs/8_plan`** is a plan sketch of the nose with the two control-panel lines. It fixes the fold angles: the hood's horns sweep 37° aft and the panel's wings 51° aft, from about the same half-width, and the two lines close on each other toward the side wall.

What that gives:

- **Main panel:** a flat centre face (|u| ≤ 0.632) tilted back 16°, and a wing each side folded 51° aft about a vertical hinge, 0.45 m long, same tilt. (Checked on the photo: only at 51° does the stall-switch plate on the wing come out as a rectangle.)
- **Control module:** one flat face from tip to tip (|u| ≤ 0.602), tilted back 13.6°, standing 0.07 m aft of the display centres and 0.30 m above them. Its edges are parallel over the middle 0.8 m; outboard, the top edge falls about 13° and the bottom edge curves up to meet it at the tip.
- **Hood:** the rolled rim runs level over the module (y ≈ −0.045), starts to fall over its tapered ends, and from the tips sweeps 37° aft and down along the "horns" to the window posts (y ≈ −0.17 at u ≈ 0.89, z ≈ −0.52). A dark lip hangs over the module's top edge. Off each tip there is a raised dark pad with a rounded nose that wraps the tip and fades out along the horn, with a recessed slot between it and the rim.
- **Brow and overhang:** a tan brow runs under the module (a thin piping at the centre, fuller toward the horns) and out along the horns under the dark band. From the brow the surface drops *forward* to the top of the panel: the glareshield overhangs the displays by about 0.12 m. Over the displays that surface is a dark, glossy cove (material `cove_gloss`) whose lip leaves the top 12 mm of the panel face in shadow; its outboard end is rounded. Over the wings it is tan leather: one smooth padded surface with a soft roll at the top, steepening as horn and wing close on each other at the side wall. The pad and the brow inside it run straight on past the window post into the side wall, so no end is seen; the wall piping grows out of the roll where it meets the wall.
- **Windshield:** the base of the glass is about 0.19 m ahead of the rim on the centreline and wraps round to the window posts at u ≈ 0.89, z ≈ −0.55 (about 30° left of straight ahead from the captain's eye); the header is low: straight ahead, the top of the opening is about 13.5° above the horizon from the sim's eye point.

The deck is a wedge tucked into the nose: side walls, sills, consoles and panel wings all follow the taper.

## How the model is built

`build_cockpit.py` is a driver; the geometry lives in the `deck/` package, one file per zone:

| File | Holds |
|---|---|
| `deck/core.py` | geometry helpers, the material table, parts, label decals, standard hardware (keys, knobs, toggles, switchlights) |
| `deck/shape.py` | the contract: every shared dimension and surface (panel faces, module face, dash line, windshield, overhead profile, yoke hub). Zones import from here. Two deliberate exceptions: `panel.py` takes the overhang's section from `dash.py` (with a fallback), and `cabin.py`'s microphones ride on the columns `yoke.py` builds |
| `deck/dash.py` | the structure: hood, brow, overhang, module body, panel slabs |
| `deck/glare.py` | the control module's face |
| `deck/panel.py` | everything on the main panel and its wings |
| `deck/shell.py` | windshield frame, posts, side windows, walls, ceiling liner, HUD combiner, window panes |
| `deck/overhead.py` | overhead housing and switch panel |
| `deck/pedestal.py` | centre pedestal |
| `deck/cabin.py` | floor, footwells, pedals, side consoles, seats |
| `deck/yoke.py` | control columns and wheels |

Run it with `blender -b --factory-startup --python build_cockpit.py -- [options]`:

| Option | Does |
|---|---|
| (none) | builds everything and writes `../cockpit.gltf.json` and `cockpit.blend` |
| `--bake` | also bakes `../cockpit_ao.jpg` (`--bakeres`, default 4096; `--bakesamples`, default 256). Ship a model and an AO map from the same run: the lightmap layout changes with the geometry |
| `--out FILE` `--noblend` | writes somewhere else and leaves `cockpit.blend` alone (use these for trials) |
| `--zones a,b` `--tolerant` | builds only some zones; carries on past a zone that fails |
| `--preview DIR` `--shots ...` `--samples N` | renders check views: `eye`, `pov` (the sim's panel view), `out`, `left`, `right`, `up`, `ped`, `gs`, `side`, `ovh`, `ref`, and `photo` (the reference camera in `refcams.json`) |
| `--cam "name:x,y,z:lx,ly,lz:hfov;..."` | extra check views from any point |
| `--hud DEG` | how the HUD combiner node is posed in the file: 108 (default) is stowed, 0 is down. It is its own node (`hud_combiner`, pivot on the drum) and the sim swings it |

Checking against the photo: `--shots photo`, then `python3 compare_ref.py RENDER.png refs/6_photo.webp OUT` writes side-by-side, blended and edge overlays. `python3 photo_probe.py px,py --on panel|wingL|wingR|module|ped` turns a photo pixel into a position on that face, and `--proj x,y,z` does the reverse. `photo_probe.py` carries its own copy of the frame constants; keep it in step with `shape.py`.

`_prev/` holds the model, AO map, `.blend` and build script as they were before this rebuild.

## Zones, front to back

### 1. Windshield and frame (`shell.py`)

- A curved two-piece windshield and one side window each side. The glass base wraps from the centreline round to the corner posts; the header is low.
- Posts are dark charcoal padding with a satin finish. The centre post is about 0.12 m wide with near-parallel sides and widens into the overhead. Each corner post is a pad lying on the two glass surfaces where they meet; it ends in a short rounded boot on the hood, and the tan wall and its piping run on beneath it. The pad must reach aft of the side-window seal's forward edge, or daylight shows between them.
- Padded header trim with a stowed sun visor and clips each side; a padded roll over each side window; a light ceiling liner beside the overhead and across the ceiling aft of it. The shell is closed: from the eye, the outside is visible only through the glass.
- Side walls: dark sill with tan piping under it (the dash's brow carried aft), tan leather wall down to a dark kick wall, and a tan fairing round the outboard end of each panel wing.
- **HUD combiner** (captain's side only): a clear plate on an arm that swings about a drum on the overhead's side. It is built **stowed**, folded up and aft under the ceiling liner, clear of every forward view. `--hud 0` builds it down in front of the pilot, as in the reference photo. The plate, its edge, the arm, the release housing and the link are one node, `hud_combiner`, with its origin on the drum's axis and its geometry in the down pose, turned about its local X by `-HUD_STOW`; the drum and bracket stay in `deck_detail`. The plate is centred about 3° below the line of sight of the sim's eye (which sits `EYE_UP` = 6 cm above the design eye). The scene extras `hud` carry the pivot, the stow angle and the plate's frame and outline in the down pose, for the sim's symbology. The PUSH legend on the housing is a quad inside `hud_combiner` (material `labels`), so it swings with it.

### 2. Glareshield (`dash.py`, `glare.py`)

- A dark anti-glare hood between the corner posts, with a rolled rim. See "Reference geometry" for its line.
- Under the brow the glareshield overhangs the displays; the dark cove there carries a cool-white wash light.
- The aft face carries one long, flat control module (1.203 m tip to tip, 0.0995 m tall). Mid-grey plates sit on a dark body, so the gaps read as seams. Left to right:
  - **Outboard panel (tapered):** master warning / caution lens, roll-spoiler switchlight; the captain's also has the HUD and EVS knobs.
  - **Display control + radio tuning unit:** key pairs, BARO knob, a small LCD with line-select keys, TUNE/DATA knob. The first officer's unit is a translated copy, not a mirror.
  - **Flight control panel (centre):** four green readouts with SPD, HDG and ALT knobs, mode keys, AP/YD/CPL column, VS wheel.
  - then the first officer's display control + radio tuning unit and outboard panel.

### 3. Instrument panel (`dash.py`, `panel.py`)

The face is dark mid-grey matte: a flat centre face and a wing each side folded 51° aft. Tan leather surrounds it: the brow above, a padded surface over each wing, and trim underneath (a thin tan piping over a dark padded lip under the centre face, a tan roll under each wing).

| Element | Size (w × h) | Notes |
|---|---|---|
| Three display units | bezel 0.340 × 0.275; active 0.307 × 0.230 | centres at u = −0.432, 0, +0.432; a bar with a centre tab under each screen |
| Standby column | 0.086 wide, between captain and centre units | standby instrument, three terrain-warning switchlights (GS, FLAPS, TERRAIN, as in the photo; the drawing shows a fourth, RUNWAY, which the photographed aircraft does not have), airspeed placard |
| Gear column | 0.085 wide, between centre and first officer units | steering and horn switches, gear handle and lamps, autobrake selector |
| Each wing | 0.45 long | round air vent with a chrome ring, stall-pusher switch plate, circuit-breaker control unit |

### 4. Control wheels (`yoke.py`)

- A black rectangular post comes up from the floor ahead of each seat.
- The wheel is a "ram's horn" in black leather with pale contrast stitching, with a round hub and chrome ring. Hubs are unbranded.
- Hub centre: (0, −0.395, −0.580) for the captain, mirrored for the first officer.
- Each column carries one hand microphone (`mic_L`, `mic_R`, built in `cabin.py`, which ride with the column); its coiled lead loops under it and runs forward into the kick wall.
- Motion: the column pivots at the floor, 7° aft and 2° forward (further forward the wheel meets the trim over the panel wing); the wheel rolls ±70° about its hub.
- From the captain's eye the hub hides about a quarter of the captain's display, as it does in the reference photo.

### 5. Centre pedestal (`pedestal.py`)

- The forward third is one inclined face, 19.7° above horizontal: the fourth display in a narrow neck between two tan rails, then, where the rails flare to full width, two keyboards with the lever quadrant between them and the cursor controls behind.
- Aft of a knee the deck is level: audio and radio panels, brake and flap levers, trim panel, and a stowage box and cup holders at the aft end.

### 6. Footwells, side consoles and seats (`cabin.py`)

- Dark footwells under the panel with rudder pedals on their housing.
- Side consoles in the trim leather at armrest height.
- Two crew seats: leather cushions and bolsters in a carbon shell, headrest, armrests, harness.

### 7. Overhead (`overhead.py`)

- A carbon housing at the top of the windshield: reading-light plates, two eyeball flood lights, the folded standby compass in its pocket, a NO SMOKING sign.
- Behind it the switch panel runs aft over both pilots: toggles, knobs, lit push-buttons, one red and one yellow guard.
- Its underside follows the profile in `shape.py` (`OVH_A`, `OVH_K`, `OVH_B`): a steep front face, then a shallow slope aft. The sim's dome light must stay below it.

## Materials

| Name | Look | Notes |
|---|---|---|
| `leather_trim`, `leather_seat`, `sidewall_pad` | tan leather | the sim recolours these three for the trim setting (tan or cream) |
| `yoke_leather`, `yoke_stitch` | black leather, pale thread | |
| `panel_grey`, `panel_grey_dk`, `inset_grey`, `fcp_grey`, `fcp_inset`, `glare_plate` | panel paints | `glare_plate` is the module's face |
| `glareshield` | near-black fabric | hood and cove |
| `post_charcoal` | charcoal padding | posts, header, sills |
| `carbon` | carbon weave | overhead housing, seat shells; the sim textures it |
| `chrome`, `satin_metal` | metals | vent rings, lever handles, hardware |
| `black_plastic`, `rubber`, `knob_black`, `glare_knob`, `key_cap`, `korry_cap`, `display_bezel`, `panel_bezel` | small parts | |
| `carpet` | dark carpet | floor, kick walls |
| `shell_hud_glass`, `shell_hud_edge` | HUD combiner plate and its ground edge | the plate is nearly clear |

A zone adds a material with `MATDEF.setdefault(name, (hex, roughness, metallic[, coat, coat roughness]))`. The sim clones any name it does not know as a plain physical material. Glossy parts carry a clear coat (`KHR_materials_clearcoat`).

## Live surfaces and moving parts (names the sim looks up)

**Screens** are single-sided quads that face the viewer, with a UV range of 0–1. The sim finds them by **material** name and draws live canvases on them.

| Material | Shows |
|---|---|
| `screen_capt`, `screen_fo` | PFD + map |
| `screen_ctr` | EICAS + systems |
| `screen_ped` | FMS page |
| `screen_isi` | standby instrument |
| `screen_rmu_l`, `screen_rmu_r` | radio tuning pages |
| `fcp_ro_1` … `fcp_ro_4` | the four flight control panel readouts |

**Lamps** are also found by material: `lamp_warn`, `lamp_caut` (the master lens halves, nodes `lamp_master_warn`, `lamp_master_caut`), `lamp_green` (gear lamps, node `lamp_gear`), `cove_gloss` (the cove: the sim lays a faked reflection of the displays on it, see below), `led_strip` (the wash light under the cove and the keyboards' scratchpad windows; the sim drives every material of that name).

**Moving parts** are found by **node** name; each has its origin at its pivot.

| Node | Pivot and rotation |
|---|---|
| `yoke_col_L`, `yoke_col_R` | origin on the floor pivot, post along local +Y; pitch about x (7° aft, 2° forward) |
| `yoke_wheel_L`, `yoke_wheel_R` | children of the columns; origin on the hub, wheel in local XY, local +Z aft; roll about z |
| `thrust_L`, `thrust_R`, `speedbrake`, `flap_lever` | lever up local +Y; rotate about x |
| `gear_handle` | origin on the panel face, handle along local +Z; rotate about x |

**Controls and their moving nodes.** Every operable button, key, knob, switch and the small mode lamps is registered at build time with `hot(id, M, kind, w, h, t, g, **extra)` in `deck/core.py` (the hardware helpers take `hid=` / `g=`; call sites pass the ids) and exported as `scene.extras.controls`, an array of `{id, k, t, g, p, n, x, w, h, [ticks, def, top, bot, tc, bc]}` (the contract and the id rules are in `../CONTROLS.md`). `p` is the centre of the control on its face, `n` the face normal, `x` the face's right axis (all in the sim frame, rounded to 4 decimals); `w`, `h` the hit size along `x` and the face's up axis. The build fails on a duplicate id, and on an `mv.` node with no control. The list of ids is generated at the end of `CONTROLS.md`.

Parts that visibly move are separate nodes named `mv.<id>` (`mvpart()` in `core.py`; their meshes are tiny and are not in `deck_static` or `deck_detail`; `--nomv` keeps them baked for comparison). The node's origin is the pivot and its local +Z is the face normal, +X the face's right axis; the geometry is built in the neutral pose:

| Node | Pivot and neutral pose |
|---|---|
| toggle bats (`mv.ovh.*`, `mv.pnl.nose_steer`, `mv.pnl.stall_pusher.l/r`, `mv.ped.eng_run.L/R`, `mv.ped.quad.tog`) | origin at the foot of the bat (a few mm over the face); the bat (lever and ball) stands straight along +Z. The built-in poses were tilted 20 deg about local x: up = bat leaning toward +Y (rotation about x of -20 deg), down = +20 deg |
| selector pointers (`mv.pnl.autobrake`, `mv.ped.trim.RUD`, `mv.ovh.*` selectors) | origin on the face at the selector's centre; the pointer bar (and its white pip) lie along local +Y, straight up the face. Ticks are listed in the control (`ticks`) |
| FCP / DCP / RTU knob caps (`mv.fcp.spd`, `mv.fcp.hdg`, `mv.fcp.alt`, `mv.dcp.l.baro`, `mv.dcp.r.baro`, `mv.rtu.l.tune`, `mv.rtu.r.tune`) | origin on the face at the knob's centre; the inner barrel and the cap disc, rotationally symmetric about local Z. The outer ring, its index pip and the cap legends stay baked |
| brightness knobs (`mv.fcp.brt`, `mv.rtu.l.brt`, `mv.rtu.r.brt`) | origin on the face; the pointer bar. The node's own rotation carries the knob's built angle (about Z), which is its rest pose |

Lamps and switchlight caps stay baked; the sim lights them with emissive overlays placed from `controls`. For the AO bake the `mv.*` parts are left visible (like `deck_detail`), so the shadows the hardware casts on the shell are unchanged.

**Display reflection in the cove.** The displays are drawn live, so their reflection in the glossy cove is faked. The cove's first UV set says where on the centre panel face each point of it mirrors, as seen from the eye point (`glow_map` in `dash.py`; the picture's extent is `GLOW_X`, `GLOW_V0`, `GLOW_V1` in `shape.py`, and `GLOW_STRETCH` makes it gather light from further down the displays than a true mirror would). The scene extras carry `glow`: for each display on that face, its rectangle in the picture as `[left, top, right, bottom]`, 0..1 from the top left. The sim (`drawGlow` in `cockpit.js`) paints a small, blurred copy of the display canvases into a 48 x 12 px picture a few times a second and uses it as the cove material's emissive map; its strength follows the display brightness.

Numbers in `cockpit.js` and `main.js` that depend on the deck's shape, to revisit if it changes: the dome light and display spill lights (`lights()`), the sky patches of the reflection map (`setEnv`), and the window-post angles of the 2D view (`drawFrame` in `main.js`).

## Delivery and budgets

- One `cockpit.gltf.json` (glTF with an embedded buffer, so any static host serves it), under about 8 MB. It is 7.8 MB now (the controls and the `mv.*` nodes added about 120 KB).
- About 150k triangles at most. It is 116k now.
- Small hardware (keys, knobs, switches) is a separate mesh, `deck_detail`, with no lightmap, so the shell keeps its lightmap resolution.
- The static shell (`deck_static`) has baked ambient occlusion in a second UV set: `cockpit_ao.jpg`, 4096 px, 1.8 MB. After baking, the build spreads lit values a few texels into the pure-black texels of buried surfaces and blurs the map lightly; without that, the line where one part emerges from another shows as a ragged fringe. At 2048 px the creases where leather parts meet blur into blotches on the tan walls. Phones load it at half size. Moving parts and screens are not baked.
- The sim still adds the live sun with shadows and the glare layer. The baked map supplies the soft occlusion that real-time lighting can't.
- Two trim colours: tan and cream. They differ only in the leather material colour, so they are a menu choice.

## Labels

- All panel lettering is decals: `decal(lines, w, h, M, colour, style)` in `deck/core.py` places a quad on a surface (local XY plane, facing +Z, text up = +Y) and reserves a rectangle in a 2048 px atlas (5000 px per metre).
- The text is not baked. The atlas layout goes into the glTF scene extras (`labels`), and `cockpit.js` (`drawLabels`) draws it at load time, so it stays crisp and is backlit at night.
- Colours: `w` white, `a` amber, `r` red, `g` green, `c` cyan, `k` near-black. Styles: `t` text (one or more lines), `title` (section heading with bracket lines), `arc` (a knob's scale arc).
- Overhead text reads with its top toward the tail, as a pilot sees it with their head tipped back. It uses a lower density (3600 px per metre) so it all fits; the atlas grows from 2048 to 4096 px tall if it needs to. It has 858 labels now and uses 1919 of 2048 rows.

## Window panes

- The scene extras also carry `build` (a build time stamp; the sim requests the baked AO map as `cockpit_ao.jpg?v=<build>` and always revalidates the model, so a rebuilt model is never hidden by the browser cache) and `windows`: ten quads, five each side (three facets round the curved windshield, two along the side window). `cockpit.js` lays its glare layer on them, so the glare follows the glass if the shape changes.

## Eye point

- The model's origin is the design eye. The sim views the 3D deck from 6 cm above it (`EYE_UP` in `main.js`),
  so the runway clears the glareshield on approach.

## Terrain (real elevation)

- `build_terrain.py` (run with `blender -b --factory-startup --python build_terrain.py`) reads the USGS 3DEP
  1 arc-second tiles in `model/dem/` (git-ignored, public domain; 4 tiles USGS_1_n38w122/n38w123/n39w122/n39w123
  from prd-tnm.s3.amazonaws.com StagedProducts/Elevation/1) and writes `../terrain.png`.
- terrain.png: 1201 x 1201, 100 m per pixel over the GRID square in data.js. Height = (R*256 + G)/4 - 20 m;
  B = 255 for water. Water is ground at or below 1 m that connects to the Pacific.
- In the sim (`data.js`) the mesh is a rectilinear grid: 100 m cells over x -22..28 km, z -24..16 km
  (approach, SFO, Peninsula), widening to 800 m at the edges (about 343k vertices). The flight model's
  ground query uses the same triangles. The outer 4 km of land sinks to sea level so the edge hides in haze.
- If terrain.png fails to load, the old hand-placed hills and coastline polygons are used instead.

## Aerial imagery

- `build_ortho.py` (run with `blender -b --factory-startup --python build_ortho.py`) reads two exports from the
  USGS National Map USGSImageryOnly service (USDA NAIP / USGS orthoimagery, public domain) kept in `model/ortho/`
  (git-ignored; the export URLs are in the script header) and writes, in the sim frame, north up:
  - `../ortho_far.jpg` 2048 x 2048 over the whole GRID square (~59 m per pixel),
  - `../ortho_near.jpg` 4096 x 4096 over the fine-mesh area x -22..28 km, z -24..16 km (~12 x 10 m),
  - `../lights.png` 1024 x 1024 grey: built-up density, classified from the photo colours (neutral grey,
    mid-bright, busy). It replaces the hand-placed urban ellipses in `urbanAt`, so towns, buildings and night
    lights follow the real cities.
- The no-data blocks in the exports (white, over open water) are filled; the sim draws its own water on top.
- In `world.js` (`imageryMaterial`) the shader blends near over far (2 km fade at the near edge), lays the
  water colour, shallows and specular from terrain.png's mask, and at night multiplies the built-up glow by a
  tiling 600 m street-light pattern, weighted toward bright photo pixels (streets, roofs) rather than trees.
- The airport ground polygon is filled with the near photo turned into the runway frame, with the model's
  runways, taxiways and aprons drawn over it.
- If the photos fail to load, `paintedMaterial` (the generated colours) is used.

## Airport (OpenStreetMap)

- The sim's origin is now runway 28L's threshold as mapped in OpenStreetMap (37.6117118, -122.3583623), heading
  297.86 deg true, so the runways sit on the photo. `build_terrain.py`, `build_ortho.py` and `build_airport.py`
  share these constants with `data.js`; change them together and rebake all three.
- Runway positions in `data.js` come from the OSM centrelines (28R 229 m right of 28L; 01R and 01L cross the
  28s about 1.5 and 1.7 km from the 28L threshold); lengths and widths are the published ones.
- `build_airport.py` (Blender) reads `model/osm/sfo_osm.json` (Overpass extract, query in the script header) and
  `model/ortho/sfo_photo.jpg` (1 m USGS/NAIP export), both git-ignored, and writes:
  - `../airport.json`: boundary, aprons, taxiway centrelines, hold-short lines, stand lead-ins, building outlines
    (with holes) with base/top heights and a kind (terminal, hangar, garage, office, industrial, canopy), jet
    bridges, the elevated AirTrain, the tower, fuel tanks and floodlight masts, all in the runway frame. Names
    are dropped. Heights: OSM height, else levels x 3-6 m by kind, else a default by kind.
    This file is an extract of OpenStreetMap and is licensed under the ODbL 1.0; credit
    "© OpenStreetMap contributors" (shown in the in-game help).
  - `../airport_photo.jpg`: the photo turned into the runway frame, 4096 x 2743 at 1.22 m per pixel.
- `airport.js` builds it: the boundary polygon textured with the photo (plus fine grain, and an apron glow at
  night), yellow centrelines and stand lines (left off the runways), hold-short bars (solid on the taxiway side,
  dashed on the runway side), walls with generated textures per kind and lit windows at night, roofs from the
  photo, jet bridges, the AirTrain guideway on columns, a lathe-built tower with a glass cab, fuel tanks, 70
  floodlight masts, and generic white airliners (two sizes, no markings) on about two thirds of the stands.
  Taxiway edge lights and floodlights are on at dusk and night only.
- `groundAt` uses the OSM boundary, taxiways and aprons for paved vs grass. If airport.json fails to load, the
  older hand-made airport is used.

## Skyline (OpenStreetMap)

- `build_skyline.py` (plain Python) reads `model/osm/skyline_osm.json` (Overpass extract over the whole terrain
  square, query in the script header; git-ignored) and writes `../skyline.json` (~660 KB) in world coordinates:
  every building 30 m+ tall or 10+ floors, plus all building parts that carry a height (towers on podiums,
  setbacks), and masts/towers 50 m+. Where a building is mapped in parts, the parts replace its outline.
  Heights: OSM `height`, else levels x 3.8 m + 2. `min_height` lifts parts off the ground. Pyramid and dome
  roofs keep their shape. Names are dropped; three OSM ids are marked as landmarks (`lm`): a tapered tower with
  an open crown, a slim pyramid, and a three-legged broadcast mast. Each building gets a facade style (`f`):
  0-2 curtain-wall glass (more likely on towers), 3 stone, 4 concrete ribbon windows, 5 brick.
  This file is an extract of OpenStreetMap under the ODbL 1.0, credited in the in-game help.
- `skyline.js` builds it: walls from the outline (and courtyard holes) on the terrain, from 2 m below the lowest
  corner up to the mapped height; generated 512 px facade tiles (6 floors x 24 m) with mullions, spandrels or
  punched windows and a matching night window map (lit in runs along a floor); per-building tint and window
  offsets so neighbours differ; flat roofs triangulated from the outline (holes kept), pyramid and dome caps,
  rooftop plant on flat roofs of 50 m+; red obstruction lights on 120 m+ and on masts (dusk and night only).
  Buildings inside the airport are skipped (the airport model has them), and the generated city boxes keep
  clear of these footprints.
- Drawing: towers of 70 m+, the landmarks and masts are always drawn; lower buildings sit in 10 km chunks
  drawn only within 14 km of the camera. About 91,000 triangles in all; cost measured at 0.1-0.25 ms a frame
  on a desktop GPU. Build time ~40 ms. If skyline.json fails to load, the old generated downtown is used.

## Cockpit voices

- `build_voice.py` records every spoken phrase with OpenAI's gpt-audio through OpenRouter (AI-generated
  voices; not recordings of real people and not copies of any manufacturer's recordings), in two voices:
  the aircraft's automatic alerts and radio-altitude callouts (calm, flat, filtered like a flight-deck speaker)
  and the pilot monitoring's callouts (brisk, filtered like a headset intercom). The API key is read from
  OPENROUTER_API_KEY and never stored. Raw takes are cached in `model/voice/raw/` (git-ignored).
- Each take is checked against the model's transcript, re-recorded if silent, trimmed to its speech with long
  pauses shortened to 0.12 s, coloured with ffmpeg and joined into `../voice.mp3` (one sprite, ~220 KB) with
  `../voice.json` giving each phrase's start and length (with a little lead-in and tail for MP3 timing).
- `main.js` decodes the sprite after the first tap and plays a phrase through Web Audio; a higher-priority call
  cuts in, a lower one waits. Phrases without a clip fall back to the browser's speech synthesis. To add a
  phrase: add it to PHRASES in build_voice.py (keyed exactly as main.js says it) and run the script again.

## Parked airliners and the apron photo

- `build_airliner.py` (Blender) generates two generic twin-engine airliners, no markings and not modelled on any one
  type: a single-aisle (38 m, winglets) and a wide-body (64 m, raked tips), each as a detailed mesh (~3,700-4,200
  triangles: lofted fuselage, airfoil-section wings, tail, nacelles with inlets and exhaust cones, pylons, nose and
  main gear) and a simple one (~650 triangles, no gear). Each part's colour times ambient occlusion (ray cast
  against the jet and the ground in Blender) is baked into vertex colours, so a jet is one draw call. Output
  `../airliners.gltf.json` (~375 KB); `--preview DIR` renders stills.
- The fuselage carries UVs (u = tail to nose, v = round the section from the bottom); `airport.js` paints the
  texture in the browser: grey belly, two window rows, door and over-wing exit outlines, windscreen panes.
- `airport.js` places them at about two thirds of the OSM stands (wide-bodies more likely on long lead-ins), nose
  toward the terminal, as instanced meshes; every sixth frame the jets within 450 m of the camera switch to the
  detailed mesh. 196 jets cost ~0.1-0.16 ms a frame on a desktop GPU. Without the glTF the old box jets are used.
- `clean_apron.py` (numpy, Pillow) runs after `build_airport.py`: it paints the real parked aircraft and their
  shadows out of `../airport_photo.jpg` (white blobs on aprons and taxiways that survive an opening, grown into
  their shadows, plus whole airliner footprints at stands the photo shows occupied; runways and buildings left
  alone), filling from the surrounding plain pavement with matching grain. The original is kept in
  `model/ortho/airport_photo_raw.jpg`, so it can be rerun.
- Close-up ground (`airport.js` shader, WebGL2): fine grain on all paving, and on light (concrete) paving near
  aprons and taxiways 5 m slabs with thin joints and slab-to-slab tone; both fade out by ~0.5 m per pixel so
  nothing shimmers from the air.

## International Terminal main hall

- `build_airport.py` tags OSM relation 14273628 (International Terminal Main Hall) with `"lm": "hall"`; `airport.js`
  (`mainHall`) builds it instead of a flat-roofed box.
- The roof runs along the hall's straight airside wall, 4 m past each end: thin tips (about 24 m) rise to two crests
  (40 m, the OSM height) over the column lines at 45% of the half-length, with a shallow dip (33.5 m) between them.
  The truss is deepest (4.5 m) at the crests and 1 m at the tips; a 1.4 m crown across the width. Its landside edge
  follows the curved kerb front with an 8 m canopy. Smooth top and soffit grids (72 x 10), a metal fascia, and
  procedural cladding in 12 m bands with glazed strips along the hall, as in the photo.
- Walls are floor-to-roof glazing (`facade("hall")`) that rise to the soffit, so their tops follow the wave; the short
  link buildings at the ends keep 18 m flat roofs. The glazing glows at night. About 3,500 extra triangles.
