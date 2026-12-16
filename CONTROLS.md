# Cockpit controls contract

How the buttons, knobs and switches of the 3D flight deck become functional. Four pieces, each owned by one file set:

| Piece | Files | Job |
|---|---|---|
| Model | `model/deck/*.py`, `model/build_cockpit.py`, `model/SPEC.md`, `cockpit.gltf.json`, `cockpit_ao.jpg` | Export where every control is (`scene.extras.controls`) and split the parts that move into `mv.<id>` nodes. |
| Avionics | `avionics.js` (new), `main.js`, `index.html` | All behaviour: FCP selections, autopilot / flight director, radios, display controls, overhead switch states, effects on the sim. |
| Interaction | `cockpit.js` | Picking, hover, click / drag / wheel on the 3D deck, lighting lamps and switchlights, moving `mv.*` nodes, drawing the FCP readouts / RMU / DCP screens by calling `Panel`. |
| Displays | `panel.js` | PFD / ND / HSI show the selected values and modes; new `Panel.rmu`, `Panel.dcp`, `Panel.fcpRo` painters. |

## 1. `scene.extras.controls` (model → sim)

An array, one entry per operable control:

```json
{ "id": "fcp.hdg", "k": "knob", "t": "HDG", "g": "FCP", "p": [x,y,z], "n": [nx,ny,nz], "x": [rx,ry,rz], "w": 0.023, "h": 0.023,
  "ticks": ["OFF","AUTO","ON"], "def": 0 }
```

- `p` centre of the control on its face, `n` face normal (out of the panel), `x` face right axis, all in the sim cockpit frame (same as glTF). `w`, `h` hit size in metres along `x` and `n × x`… i.e. face right / face up. Hit boxes stand `max(w,h)*0.6` proud of the face.
- `k` kind: `key` (momentary push key), `pb` (latching lit switchlight / korry), `tog` (toggle, 2 positions), `sel` (rotary selector with `ticks`), `knob` (continuous rotary, may be pushed), `knob2` (concentric dual: outer + inner, may be pushed), `wheel` (thumbwheel), `rocker` (momentary up/down), `guard` (guarded switch), `lever` (park brake), `lamp` (indicator only, not clickable).
- `t` legend / human name, `g` group title (overhead panel group, "FCP", "DCP L", …).
- `ticks` for `sel`; `def` default: tog 1 = up/on, 0 = down/off; sel index; pb 0/1.
- Lit switchlights (`pb`) also carry `top`/`bot` legends and colours `tc`/`bc` (as in the builder).

### Id rules

Upper-case legends, every run of non-alphanumerics → `_`, trimmed. Fixed ids the sim relies on:

**Glareshield FCP** (one, centred): knobs `fcp.spd` (knob2, push = IAS/MACH), `fcp.hdg` (knob, push = SYNC), `fcp.alt` (knob2: outer 1000 ft, inner 100 ft, push = CNCL), `fcp.vs` (wheel), `fcp.brt` (knob).
Keys `fcp.HDG fcp.NAV fcp.APPR fcp.BC fcp.BANK fcp.FLC fcp.ALT fcp.VNAV fcp.VS fcp.AP fcp.YD fcp.CPL fcp.EDM fcp.FD_L fcp.FD_R`.
Lamps `lamp.fcp.HDG … lamp.fcp.VS` (the one above each mode key), `lamp.fcp.AP_L lamp.fcp.AP_R lamp.fcp.YD_L lamp.fcp.YD_R` (either side), `lamp.fcp.CPL_L lamp.fcp.CPL_R` (the arrows).

**DCP + RTU** (side `l` / `r`): `dcp.l.NAV dcp.l.FMS dcp.l.FULL_HALF dcp.l.MAP dcp.l.RNG_DN dcp.l.RNG_UP`, `dcp.l.baro` (knob2: outer coarse, inner fine, push = STD). `rtu.l.L1..L4` (left line-select keys, top down), `rtu.l.R1..R3`, `rtu.l.TUNE_MENU rtu.l.IDENT rtu.l.1_2`, `rtu.l.brt` (knob), `rtu.l.tune` (knob2 TUNE/DATA).

**Outboard**: `mwc.l mwc.r` (master warning/caution lens, push to reset), `rspl.l rspl.r` (roll spoiler switchlights), `hud.knob evs.knob`.

**Levers (existing nodes, picked by mesh)**: `lever.gear` → `gear_handle`, `lever.flaps` → `flap_lever`, `lever.sb` → `speedbrake`, `lever.thr` → `thrust_L`/`thrust_R`. No entry in `controls` needed.

**Pedestal**: `ped.park` (lever), `ped.trim.AIL_L ped.trim.AIL_R` (rockers), `ped.trim.RUD` (sel NL/0/NR), `ped.trim.CH_1 ped.trim.CH_2` (pb), `ped.trim.PITCH_DISC` (guard), `ped.taws.FLAP_OVRD ped.taws.TERR_INHIB ped.taws.G_S_INHIB ped.taws.GEAR_OVRD` (pb), `ped.eng_run.L ped.eng_run.R` (tog), `ped.rad.COM_1 … ped.rad.ADF` (knob), `ped.aud.<l|r|c>.<LEGEND>` (audio knobs, `pb`-like push/pull), the rest named by the builder under `ped.`.

**Main panel**: `pnl.autobrake` (sel `OFF LO MED HI`), standby `isi.PLUS isi.MINUS isi.STD isi.CAGE isi.knob`, the rest named by the builder under `pnl.`.

**Overhead**: `ovh.<GROUP>.<NAME>`, e.g. `ovh.EXTERIOR_LIGHTS.LDG_L`, `ovh.EXTERIOR_LIGHTS.TAXI`, `ovh.ENGINE_START.IGN`, `ovh.STALL_PROTECTION.PUSHER`.

### Moving nodes

Parts that visibly move are separate nodes named `mv.<id>` (same id as the control): toggle bats, selector pointers, the FCP / DCP / RTU knob caps. Each node's origin is the pivot on the face; its local +Z is the face normal, local +X the face right axis; the geometry is built in its neutral pose (a toggle bat straight out of the face, a selector pointing straight up the face). The sim keeps the node's loaded quaternion as rest and composes: toggles rotate about local X (±22°, + = up/on), selectors and knobs about local Z.

Lamps and switchlight caps stay baked; the sim lights them with small emissive overlays it places from `controls`.

### Yoke-horn switches (not in `controls`)

The wheels move, so their switches have no fixed hit box. `cockpit.js` picks them by their own meshes inside `yoke_wheel_L` / `yoke_wheel_R`, found by material: `key_cap` is the split pitch-trim switch (`yoke.trim`: upper half nose down, lower half nose up, while held) and `switch_red` is AP / trim disconnect (`yoke.disc`). They are handled in `cockpit.js` (`yokeAct`), not by `Avionics.act`. Keep those two materials unique to those parts of the wheel.

The wheel's legend lettering (NOSE ▲ DN, NOSE ▼ UP, MSTR DISC, IC / R/T, FPV / CAGE) and the embossed BOMBARDIER GLOBAL on the hub are drawn by `cockpit.js` (`yokeLegends`) as decals in the wheel's frame. They replace the white bars the model puts at each legend: the four-vertex islands of the wheel's `knob_white` mesh, named by their position (`MARKS` there, matching the legend table in `model/deck/yoke.py`).

### Keyboard shortcuts in tooltips

`main.js` defines `window.shortcutFor(id, hover)`, which returns the key for a deck control (or ""); `cockpit.js` appends it to the tooltip. The HTML buttons get theirs from `BTN_KEYS` in `main.js`. A new keyboard binding needs an entry in both the key handler and one of those maps.

## 2. `window.Avionics` (avionics.js, loaded before cockpit.js and main.js)

```js
Avionics.init(controls)          // cockpit.js passes scene.extras.controls once the model loads (may be called with [] too)
Avionics.act(id, ev)             // ev: {type:"press"|"release"|"turn"|"push", dir:+1|-1, inner:bool, fast:bool}
                                 //   press/release: keys, pb, tog (press flips), guard, lever, rocker (dir = up/down; release stops)
                                 //   turn: knob/knob2/wheel/sel; dir = clockwise +1; inner = inner knob of a knob2
                                 //   push: pushing a knob (SYNC, STD, CNCL, IAS-MACH)
                                 //   lever.* ids: press with dir +1/-1 = one detent down/up (flaps +1 = more flap, gear +1 = down, sb +1 = more, thr dir = +-5 %)
Avionics.describe(id) -> string  // tooltip: "HDG SEL 284°", "LDG L — ON", "COM 1 STBY 118.850"
Avionics.light(id) -> null | {c:"g"|"a"|"w"|"c"|"r", i:0..1, part:"all"|"top"|"bot"}   // for lamp.* and pb / key ids
Avionics.pose(id) -> number      // tog: +1 up / -1 down; sel: tick index; knob/wheel: accumulated detents (for spinning the cap)
Avionics.st                      // the state (read by main.js and cockpit.js), see below
Avionics.update(dt, sim)         // called each frame by main.js (sim = {ac, G, ...})
```

`Avionics.st` (fields the displays need):

```js
{ sel: { spd, mach: false, hdg, alt, vs, crs: 284 },
  ap: false, yd: true, fd: true, bank: false /* 1/2 bank */,
  lat: "ROLL"|"HDG"|"LOC"|"BC"|"TO"|"GA", latArmed: ""|"LOC",
  vert: "PIT"|"ALT"|"ALTS"|"VS"|"FLC"|"VFLC"|"GS"|"TO"|"GA", vertArmed: ""|"GS"|"ALTS"|"GS ALTS",
  apWarn: 0 /* seconds left of the red AP flash after a disconnect */,
  baro: 29.92, baroStd: false, mins: 213,
  range: 10, ndMap: true, half: false, navSrc: "NAV"|"FMS",
  radio: { com1:{act:120.500, sby:118.850}, com2:{...}, nav1:{act:109.55, sby:108.90}, nav2:{...}, adf:{act:350.0}, atc:{code:"2346", mode:"TA/RA"}, page: 1, line: 0 /* selected line for the TUNE knob */ },
  sw: { [id]: value }  /* every generic control's state, from controls[].def */ }
```

## 3. Display data (main.js → panel.js)

`d.sel = Avionics.st.sel`, `d.fma = { at, atColor, lat, latArmed, vert, vertArmed, ap, yd, apWarn, right, rightColor }`, `d.selAlt = sel.alt`, `d.hdgBug = sel.hdg`, `d.vsSel` (set only in VS mode), `d.baro`, `d.baroStd`, `d.mins`, `d.nd.range`, `d.nd.hdgBug`, `d.nd.half`, `d.nd.map`, `d.radio = st.radio`.

`Panel.fcpRo(x, W, H, tag, text, active)` (one 256×76 readout), `Panel.dcp(x, W, H, st)` (192×128), `Panel.rmu(x, W, H, st)` (288×192) are painters cockpit.js calls instead of its own inline drawing.

## Appendix: exported ids (generated by the model build, 524 controls, 56 with an `mv.<id>` node)
Format: `id` kind, legend; `*` = has a moving node `mv.<id>`; sel lists ticks and default; tog default 1 = up.

**pnl.du**: `pnl.du.capt` key "DU CAPT"; `pnl.du.ctr` key "DU CTR"; `pnl.du.fo` key "DU FO"

**isi**: `isi.PLUS` key "ISI +"; `isi.MINUS` key "ISI -"; `isi.STD` key; `isi.CAGE` key; `isi.knob` knob "BARO"

**pnl.taws**: `pnl.taws.GS` pb; `pnl.taws.FLAPS` pb; `pnl.taws.TERRAIN` pb

**pnl.nose_steer**: `pnl.nose_steer`* tog def 1 "NOSE STEER"

**pnl.horn**: `pnl.horn` pb "HORN"

**pnl.btms_reset**: `pnl.btms_reset` key "BTMS OVHT WARN RESET"

**pnl.dn_lock_rel**: `pnl.dn_lock_rel` key "DN LOCK RELEASE"

**pnl.autobrake**: `pnl.autobrake`* sel [OFF/LO/MED/HI] def 0 "AUTOBRAKE"

**pnl.stall_pusher**: `pnl.stall_pusher.l`* tog def 1 "STALL PUSHER"; `pnl.stall_pusher.r`* tog def 1 "STALL PUSHER"

**pnl.cb**: `pnl.cb.l.L1` key; `pnl.cb.l.L2` key; `pnl.cb.l.L3` key; `pnl.cb.l.L4` key; `pnl.cb.l.L5` key; `pnl.cb.l.L6` key; `pnl.cb.l.R1` key; `pnl.cb.l.R2` key; `pnl.cb.l.R3` key; `pnl.cb.l.R4` key; `pnl.cb.l.R5` key; `pnl.cb.l.R6` key; `pnl.cb.l.STAT` key; `pnl.cb.l.SYS` key; `pnl.cb.l.BUS` key; `pnl.cb.l.PREV_PAGE` key "PREV PAGE"; `pnl.cb.l.NEXT_PAGE` key "NEXT PAGE"; `pnl.cb.l.CNTL` key; `pnl.cb.l.TEST` key; `pnl.cb.l.EMER_CNTL` key "EMER CNTL"; `pnl.cb.l.BRT_UP` key; `pnl.cb.l.BRT_DN` key; `pnl.cb.r.L1` key; `pnl.cb.r.L2` key; `pnl.cb.r.L3` key; `pnl.cb.r.L4` key; `pnl.cb.r.L5` key; `pnl.cb.r.L6` key; `pnl.cb.r.R1` key; `pnl.cb.r.R2` key; `pnl.cb.r.R3` key; `pnl.cb.r.R4` key; `pnl.cb.r.R5` key; `pnl.cb.r.R6` key; `pnl.cb.r.STAT` key; `pnl.cb.r.SYS` key; `pnl.cb.r.BUS` key; `pnl.cb.r.PREV_PAGE` key "PREV PAGE"; `pnl.cb.r.NEXT_PAGE` key "NEXT PAGE"; `pnl.cb.r.CNTL` key; `pnl.cb.r.TEST` key; `pnl.cb.r.EMER_CNTL` key "EMER CNTL"; `pnl.cb.r.BRT_UP` key; `pnl.cb.r.BRT_DN` key

**fcp**: `fcp.spd`* knob2 "SPD"; `fcp.hdg`* knob "HDG"; `fcp.HDG` key; `fcp.NAV` key; `fcp.APPR` key; `fcp.BC` key "B/C"; `fcp.BANK` key "1/2 BANK"; `fcp.FLC` key; `fcp.ALT` key; `fcp.VNAV` key; `fcp.VS` key; `fcp.AP` key; `fcp.YD` key; `fcp.CPL` key; `fcp.EDM` key; `fcp.alt`* knob2 "ALT"; `fcp.vs` wheel "VS"; `fcp.brt`* knob "BRT"; `fcp.FD_L` key "FD"; `fcp.FD_R` key "FD"

**lamp**: `lamp.fcp.HDG` lamp; `lamp.fcp.NAV` lamp; `lamp.fcp.APPR` lamp; `lamp.fcp.BC` lamp; `lamp.fcp.BANK` lamp; `lamp.fcp.FLC` lamp; `lamp.fcp.ALT` lamp; `lamp.fcp.VNAV` lamp; `lamp.fcp.VS` lamp; `lamp.fcp.AP_L` lamp; `lamp.fcp.AP_R` lamp; `lamp.fcp.YD_L` lamp; `lamp.fcp.YD_R` lamp; `lamp.fcp.CPL_L` lamp "CPL"; `lamp.fcp.CPL_R` lamp "CPL"

**dcp.l**: `dcp.l.NAV` key; `dcp.l.FMS` key; `dcp.l.FULL_HALF` key "FULL/ HALF"; `dcp.l.MAP` key; `dcp.l.RNG_DN` key "-"; `dcp.l.RNG_UP` key "+"; `dcp.l.baro`* knob2 "BARO"

**rtu.l**: `rtu.l.L1` key; `rtu.l.L2` key; `rtu.l.L3` key; `rtu.l.L4` key; `rtu.l.R1` key; `rtu.l.R2` key; `rtu.l.R3` key; `rtu.l.TUNE_MENU` key "TUNE/ MENU"; `rtu.l.IDENT` key; `rtu.l.1_2` key "1/2"; `rtu.l.brt`* knob "BRT"; `rtu.l.tune`* knob2 "TUNE/DATA"

**dcp.r**: `dcp.r.NAV` key; `dcp.r.FMS` key; `dcp.r.FULL_HALF` key "FULL/ HALF"; `dcp.r.MAP` key; `dcp.r.RNG_DN` key "-"; `dcp.r.RNG_UP` key "+"; `dcp.r.baro`* knob2 "BARO"

**rtu.r**: `rtu.r.L1` key; `rtu.r.L2` key; `rtu.r.L3` key; `rtu.r.L4` key; `rtu.r.R1` key; `rtu.r.R2` key; `rtu.r.R3` key; `rtu.r.TUNE_MENU` key "TUNE/ MENU"; `rtu.r.IDENT` key; `rtu.r.1_2` key "1/2"; `rtu.r.brt`* knob "BRT"; `rtu.r.tune`* knob2 "TUNE/DATA"

**mwc**: `mwc.l` key "MASTER WARNING/CAUTION"; `mwc.r` key "MASTER WARNING/CAUTION"

**rspl**: `rspl.l` pb "ROLL SPLRS"; `rspl.r` pb "ROLL SPLRS"

**hud**: `hud.knob` knob "HUD"

**evs**: `evs.knob` knob "EVS"

**ovh.EXTERIOR_LIGHTS**: `ovh.EXTERIOR_LIGHTS.LDG_L`* tog def 1 "LDG L"; `ovh.EXTERIOR_LIGHTS.LDG_N`* tog def 1 "LDG N"; `ovh.EXTERIOR_LIGHTS.LDG_R`* tog def 1 "LDG R"; `ovh.EXTERIOR_LIGHTS.TAXI`* tog def 1; `ovh.EXTERIOR_LIGHTS.NAV`* tog def 1; `ovh.EXTERIOR_LIGHTS.BCN`* tog def 1; `ovh.EXTERIOR_LIGHTS.STROBE`* tog def 1; `ovh.EXTERIOR_LIGHTS.LOGO`* tog def 1; `ovh.EXTERIOR_LIGHTS.WING`* tog def 1; `ovh.EXTERIOR_LIGHTS.RECOG`* tog def 1; `ovh.EXTERIOR_LIGHTS.TAIL`* tog def 1

**ovh.WIPERS**: `ovh.WIPERS.L_WIPER`* sel [OFF/SLOW/FAST] def 0 "L WIPER"; `ovh.WIPERS.R_WIPER`* sel [OFF/SLOW/FAST] def 0 "R WIPER"; `ovh.WIPERS.WASH_L` pb "WASH L"; `ovh.WIPERS.WASH_R` pb "WASH R"

**ovh.PROBES**: `ovh.PROBES.PROBE_1` pb "PROBE 1"; `ovh.PROBES.PROBE_2` pb "PROBE 2"; `ovh.PROBES.PROBE_3` pb "PROBE 3"; `ovh.PROBES.PROBE_4` pb "PROBE 4"; `ovh.PROBES.TEST`* tog def 1

**ovh.WINDSHIELD_HEAT**: `ovh.WINDSHIELD_HEAT.L_WSHLD` pb "L WSHLD"; `ovh.WINDSHIELD_HEAT.R_WSHLD` pb "R WSHLD"; `ovh.WINDSHIELD_HEAT.L_SIDE` pb "L SIDE"; `ovh.WINDSHIELD_HEAT.R_SIDE` pb "R SIDE"; `ovh.WINDSHIELD_HEAT.DEFOG`* sel [OFF/LO/HI] def 0

**ovh.ELECTRICAL**: `ovh.ELECTRICAL.BATT_1` pb "BATT 1"; `ovh.ELECTRICAL.BATT_2` pb "BATT 2"; `ovh.ELECTRICAL.EXT_AC` pb "EXT AC"; `ovh.ELECTRICAL.APU_GEN` pb "APU GEN"; `ovh.ELECTRICAL.GEN_1` pb "GEN 1"; `ovh.ELECTRICAL.GEN_2` pb "GEN 2"; `ovh.ELECTRICAL.GEN_3` pb "GEN 3"; `ovh.ELECTRICAL.GEN_4` pb "GEN 4"; `ovh.ELECTRICAL.AC_TIE` pb "AC TIE"; `ovh.ELECTRICAL.DC_TIE` pb "DC TIE"; `ovh.ELECTRICAL.ESS` pb; `ovh.ELECTRICAL.SHED` pb

**ovh.AC_POWER**: `ovh.AC_POWER.IDG_1` pb "IDG 1"; `ovh.AC_POWER.IDG_2` pb "IDG 2"; `ovh.AC_POWER.RAT_DEPLOY` guard "RAT DEPLOY"

**ovh.FUEL**: `ovh.FUEL.L_BOOST` pb "L BOOST"; `ovh.FUEL.XFEED` pb; `ovh.FUEL.R_BOOST` pb "R BOOST"; `ovh.FUEL.L_XFER` pb "L XFER"; `ovh.FUEL.AUTO` pb; `ovh.FUEL.R_XFER` pb "R XFER"; `ovh.FUEL.L_TEMP` knob "L TEMP"; `ovh.FUEL.R_TEMP` knob "R TEMP"

**ovh.FUEL_HEAT**: `ovh.FUEL_HEAT.L_HTR`* sel [OFF/AUTO/ON] def 1 "L HTR"; `ovh.FUEL_HEAT.R_HTR`* sel [OFF/AUTO/ON] def 1 "R HTR"; `ovh.FUEL_HEAT.RECIRC` pb; `ovh.FUEL_HEAT.TEST` pb

**ovh.HYDRAULICS**: `ovh.HYDRAULICS.1A` pb; `ovh.HYDRAULICS.2A` pb; `ovh.HYDRAULICS.3A` pb; `ovh.HYDRAULICS.3B` pb; `ovh.HYDRAULICS.1B` pb; `ovh.HYDRAULICS.2B` pb; `ovh.HYDRAULICS.PTU` pb; `ovh.HYDRAULICS.SOV` pb

**ovh.ENGINE_START**: `ovh.ENGINE_START.START_L` pb "START L"; `ovh.ENGINE_START.IGN` pb; `ovh.ENGINE_START.START_R` pb "START R"; `ovh.ENGINE_START.L_RUN`* tog def 1 "L RUN"; `ovh.ENGINE_START.R_RUN`* tog def 1 "R RUN"

**ovh.FIRE_PROTECTION**: `ovh.FIRE_PROTECTION.L_ENG` guard "L ENG"; `ovh.FIRE_PROTECTION.APU` guard; `ovh.FIRE_PROTECTION.R_ENG` guard "R ENG"; `ovh.FIRE_PROTECTION.BTL_1` pb "BTL 1"; `ovh.FIRE_PROTECTION.TEST` pb; `ovh.FIRE_PROTECTION.BTL_2` pb "BTL 2"

**ovh.APU**: `ovh.APU.MASTER` pb; `ovh.APU.START` pb; `ovh.APU.BLEED` pb; `ovh.APU.DOOR`* tog def 1; `ovh.APU.LOAD`* tog def 1

**ovh.ANTI_ICE**: `ovh.ANTI_ICE.WING` pb; `ovh.ANTI_ICE.L_COWL` pb "L COWL"; `ovh.ANTI_ICE.R_COWL` pb "R COWL"; `ovh.ANTI_ICE.MODE`* sel [OFF/AUTO/ON] def 1

**ovh.BLEED_AIR**: `ovh.BLEED_AIR.L_BLEED` pb "L BLEED"; `ovh.BLEED_AIR.ISOL` pb; `ovh.BLEED_AIR.R_BLEED` pb "R BLEED"; `ovh.BLEED_AIR.L_PACK` pb "L PACK"; `ovh.BLEED_AIR.RAM_AIR` pb "RAM AIR"; `ovh.BLEED_AIR.R_PACK` pb "R PACK"

**ovh.AIR_CONDITIONING**: `ovh.AIR_CONDITIONING.CKPT`* sel [C/AUTO/W] def 1; `ovh.AIR_CONDITIONING.FWD`* sel [C/AUTO/W] def 1; `ovh.AIR_CONDITIONING.MID`* sel [C/AUTO/W] def 1; `ovh.AIR_CONDITIONING.AFT`* sel [C/AUTO/W] def 1; `ovh.AIR_CONDITIONING.RECIRC` pb; `ovh.AIR_CONDITIONING.FAN` pb

**ovh.PRESSURIZATION**: `ovh.PRESSURIZATION.LDG_ELEV`* sel [DN/AUTO/UP] def 1 "LDG ELEV"; `ovh.PRESSURIZATION.MAN` pb; `ovh.PRESSURIZATION.DUMP` pb; `ovh.PRESSURIZATION.EMER_DEPRESS` guard "EMER DEPRESS"

**ovh.OXYGEN**: `ovh.OXYGEN.PASS_O2` pb "PASS O2"; `ovh.OXYGEN.CREW_O2` pb "CREW O2"; `ovh.OXYGEN.MASK`* sel [NORM/100%/EMER] def 0

**ovh.AVIONICS**: `ovh.AVIONICS.DU_1` pb "DU 1"; `ovh.AVIONICS.DU_2` pb "DU 2"; `ovh.AVIONICS.DU_3` pb "DU 3"; `ovh.AVIONICS.DU_4` pb "DU 4"; `ovh.AVIONICS.AHRS_1` pb "AHRS 1"; `ovh.AVIONICS.AHRS_2` pb "AHRS 2"; `ovh.AVIONICS.ADC_1` pb "ADC 1"; `ovh.AVIONICS.ADC_2` pb "ADC 2"

**ovh.FLIGHT_CONTROLS**: `ovh.FLIGHT_CONTROLS.SPOILER` pb; `ovh.FLIGHT_CONTROLS.STAB` pb; `ovh.FLIGHT_CONTROLS.RUDDER` pb; `ovh.FLIGHT_CONTROLS.AIL` pb; `ovh.FLIGHT_CONTROLS.ELEV` pb; `ovh.FLIGHT_CONTROLS.FBW` pb

**ovh.CABIN**: `ovh.CABIN.SEAT_BELT`* tog def 1 "SEAT BELT"; `ovh.CABIN.NO_SMOKE`* tog def 1 "NO SMOKE"; `ovh.CABIN.EMER_LTS`* tog def 1 "EMER LTS"; `ovh.CABIN.CALL`* tog def 1

**ovh.COCKPIT_LIGHTS**: `ovh.COCKPIT_LIGHTS.DOME`* sel [OFF/DIM/BRT] def 0; `ovh.COCKPIT_LIGHTS.STORM`* sel [OFF/DIM/BRT] def 0; `ovh.COCKPIT_LIGHTS.FLOOD` knob; `ovh.COCKPIT_LIGHTS.PANEL` knob; `ovh.COCKPIT_LIGHTS.INTEG` knob

**ovh.RECORDERS**: `ovh.RECORDERS.CVR_TEST` pb "CVR TEST"; `ovh.RECORDERS.ERASE` pb; `ovh.RECORDERS.FDR_EVENT`* tog def 1 "FDR EVENT"

**ovh.COMMUNICATIONS**: `ovh.COMMUNICATIONS.SATCOM` pb; `ovh.COMMUNICATIONS.HF_1` pb "HF 1"; `ovh.COMMUNICATIONS.HF_2` pb "HF 2"; `ovh.COMMUNICATIONS.VHF_3` pb "VHF 3"; `ovh.COMMUNICATIONS.CALL` pb; `ovh.COMMUNICATIONS.CHIME` pb

**ovh.WINDOW_HEAT**: `ovh.WINDOW_HEAT.L_SIDE` pb "L SIDE"; `ovh.WINDOW_HEAT.R_SIDE` pb "R SIDE"; `ovh.WINDOW_HEAT.TEST`* tog def 1

**ovh.TCAS**: `ovh.TCAS.MODE`* sel [STBY/TA/TA/RA] def 0; `ovh.TCAS.TEST` pb; `ovh.TCAS.ABV` pb; `ovh.TCAS.BLW` pb

**ovh.STALL_PROTECTION**: `ovh.STALL_PROTECTION.L_SHAKER` pb "L SHAKER"; `ovh.STALL_PROTECTION.R_SHAKER` pb "R SHAKER"; `ovh.STALL_PROTECTION.PUSHER` pb

**ovh.TERRAIN**: `ovh.TERRAIN.TAWS` pb; `ovh.TERRAIN.GS_INHB` pb "GS INHB"; `ovh.TERRAIN.FLAP_OVRD` pb "FLAP OVRD"

**ovh.SERVICES**: `ovh.SERVICES.LAV` pb; `ovh.SERVICES.GALLEY` pb; `ovh.SERVICES.WATER` pb; `ovh.SERVICES.TEST`* tog def 1

**ovh.READING_LIGHT**: `ovh.READING_LIGHT.DIM_L` knob "READING LIGHT L"; `ovh.READING_LIGHT.DIM_R` knob "READING LIGHT R"

**ped.kb**: `ped.kb.l.MSG` key; `ped.kb.l.ROUTE` key; `ped.kb.l.FMS` key; `ped.kb.l.DIR` key; `ped.kb.l.DEP_ARR` key "DEP/ ARR"; `ped.kb.l.CNCL` key; `ped.kb.l.EXEC` key; `ped.kb.l.A` key; `ped.kb.l.B` key; `ped.kb.l.C` key; `ped.kb.l.D` key; `ped.kb.l.E` key; `ped.kb.l.F` key; `ped.kb.l.G` key; `ped.kb.l.1` key; `ped.kb.l.2` key; `ped.kb.l.3` key; `ped.kb.l.H` key; `ped.kb.l.I` key; `ped.kb.l.J` key; `ped.kb.l.K` key; `ped.kb.l.L` key; `ped.kb.l.M` key; `ped.kb.l.N` key; `ped.kb.l.4` key; `ped.kb.l.5` key; `ped.kb.l.6` key; `ped.kb.l.O` key; `ped.kb.l.P` key; `ped.kb.l.Q` key; `ped.kb.l.R` key; `ped.kb.l.S` key; `ped.kb.l.T` key; `ped.kb.l.U` key; `ped.kb.l.7` key; `ped.kb.l.8` key; `ped.kb.l.9` key; `ped.kb.l.V` key; `ped.kb.l.W` key; `ped.kb.l.X` key; `ped.kb.l.Y` key; `ped.kb.l.Z` key; `ped.kb.l.SP` key; `ped.kb.l.SLASH` key "/"; `ped.kb.l.DOT` key "."; `ped.kb.l.0` key; `ped.kb.l.PLUS_MINUS` key "+/-"; `ped.kb.l.ENTER` key; `ped.kb.l.CLR_DEL` key "CLR/ DEL"; `ped.kb.l.MEM` key; `ped.kb.l.CAS` key; `ped.kb.l.CNS` key; `ped.kb.l.CHART` key; `ped.kb.l.ECL` key; `ped.kb.l.PREV` key; `ped.kb.l.NEXT` key; `ped.kb.l.LEFT` key "←"; `ped.kb.l.UP` key "↑"; `ped.kb.l.DOWN` key "↓"; `ped.kb.l.RIGHT` key "→"; `ped.kb.r.MSG` key; `ped.kb.r.ROUTE` key; `ped.kb.r.FMS` key; `ped.kb.r.DIR` key; `ped.kb.r.DEP_ARR` key "DEP/ ARR"; `ped.kb.r.CNCL` key; `ped.kb.r.EXEC` key; `ped.kb.r.A` key; `ped.kb.r.B` key; `ped.kb.r.C` key; `ped.kb.r.D` key; `ped.kb.r.E` key; `ped.kb.r.F` key; `ped.kb.r.G` key; `ped.kb.r.1` key; `ped.kb.r.2` key; `ped.kb.r.3` key; `ped.kb.r.H` key; `ped.kb.r.I` key; `ped.kb.r.J` key; `ped.kb.r.K` key; `ped.kb.r.L` key; `ped.kb.r.M` key; `ped.kb.r.N` key; `ped.kb.r.4` key; `ped.kb.r.5` key; `ped.kb.r.6` key; `ped.kb.r.O` key; `ped.kb.r.P` key; `ped.kb.r.Q` key; `ped.kb.r.R` key; `ped.kb.r.S` key; `ped.kb.r.T` key; `ped.kb.r.U` key; `ped.kb.r.7` key; `ped.kb.r.8` key; `ped.kb.r.9` key; `ped.kb.r.V` key; `ped.kb.r.W` key; `ped.kb.r.X` key; `ped.kb.r.Y` key; `ped.kb.r.Z` key; `ped.kb.r.SP` key; `ped.kb.r.SLASH` key "/"; `ped.kb.r.DOT` key "."; `ped.kb.r.0` key; `ped.kb.r.PLUS_MINUS` key "+/-"; `ped.kb.r.ENTER` key; `ped.kb.r.CLR_DEL` key "CLR/ DEL"; `ped.kb.r.MEM` key; `ped.kb.r.CAS` key; `ped.kb.r.CNS` key; `ped.kb.r.CHART` key; `ped.kb.r.ECL` key; `ped.kb.r.PREV` key; `ped.kb.r.NEXT` key; `ped.kb.r.LEFT` key "←"; `ped.kb.r.UP` key "↑"; `ped.kb.r.DOWN` key "↓"; `ped.kb.r.RIGHT` key "→"

**ped.cur**: `ped.cur.l.stick` knob "CURSOR STICK"; `ped.cur.l.DSPL_L` key "DSPL SEL <"; `ped.cur.l.DSPL_R` key "DSPL SEL >"; `ped.cur.l.SEL_L` key "CURSOR SELECT"; `ped.cur.l.SEL_R` key "CURSOR SELECT"; `ped.cur.r.stick` knob "CURSOR STICK"; `ped.cur.r.DSPL_L` key "DSPL SEL <"; `ped.cur.r.DSPL_R` key "DSPL SEL >"; `ped.cur.r.SEL_L` key "CURSOR SELECT"; `ped.cur.r.SEL_R` key "CURSOR SELECT"

**ped.quad**: `ped.quad.tog`* tog def 1 "QUADRANT TOGGLE"; `ped.quad.EVENT` key

**ped.eng_run**: `ped.eng_run.L`* tog def 0 "ENG RUN L"; `ped.eng_run.R`* tog def 0 "ENG RUN R"

**ped.aud**: `ped.aud.l.VHF_1` knob "VHF 1"; `ped.aud.l.VHF_2` knob "VHF 2"; `ped.aud.l.VHF_3` knob "VHF 3"; `ped.aud.l.HF_1` knob "HF 1"; `ped.aud.l.HF_2` knob "HF 2"; `ped.aud.l.SAT` knob; `ped.aud.l.CAB` knob; `ped.aud.l.NAV_1` knob "NAV 1"; `ped.aud.l.NAV_2` knob "NAV 2"; `ped.aud.l.ADF_1` knob "ADF 1"; `ped.aud.l.ADF_2` knob "ADF 2"; `ped.aud.l.DME_1` knob "DME 1"; `ped.aud.l.DME_2` knob "DME 2"; `ped.aud.l.MKR` knob; `ped.aud.l.INT` knob; `ped.aud.l.PA` knob; `ped.aud.l.SPKR` knob; `ped.aud.l.HDPH` knob; `ped.aud.l.VOX` knob; `ped.aud.l.ID` knob; `ped.aud.l.EMER` knob; `ped.aud.r.VHF_1` knob "VHF 1"; `ped.aud.r.VHF_2` knob "VHF 2"; `ped.aud.r.VHF_3` knob "VHF 3"; `ped.aud.r.HF_1` knob "HF 1"; `ped.aud.r.HF_2` knob "HF 2"; `ped.aud.r.SAT` knob; `ped.aud.r.CAB` knob; `ped.aud.r.NAV_1` knob "NAV 1"; `ped.aud.r.NAV_2` knob "NAV 2"; `ped.aud.r.ADF_1` knob "ADF 1"; `ped.aud.r.ADF_2` knob "ADF 2"; `ped.aud.r.DME_1` knob "DME 1"; `ped.aud.r.DME_2` knob "DME 2"; `ped.aud.r.MKR` knob; `ped.aud.r.INT` knob; `ped.aud.r.PA` knob; `ped.aud.r.SPKR` knob; `ped.aud.r.HDPH` knob; `ped.aud.r.VOX` knob; `ped.aud.r.ID` knob; `ped.aud.r.EMER` knob; `ped.aud.c.VHF_1` knob "VHF 1"; `ped.aud.c.VHF_2` knob "VHF 2"; `ped.aud.c.VHF_3` knob "VHF 3"; `ped.aud.c.HF_1` knob "HF 1"; `ped.aud.c.HF_2` knob "HF 2"; `ped.aud.c.SAT` knob; `ped.aud.c.CAB` knob; `ped.aud.c.NAV_1` knob "NAV 1"; `ped.aud.c.NAV_2` knob "NAV 2"; `ped.aud.c.ADF_1` knob "ADF 1"; `ped.aud.c.ADF_2` knob "ADF 2"; `ped.aud.c.DME_1` knob "DME 1"; `ped.aud.c.DME_2` knob "DME 2"; `ped.aud.c.MKR` knob; `ped.aud.c.INT` knob; `ped.aud.c.PA` knob; `ped.aud.c.SPKR` knob; `ped.aud.c.HDPH` knob; `ped.aud.c.VOX` knob; `ped.aud.c.ID` knob; `ped.aud.c.EMER` knob

**ped.disp**: `ped.disp.PFD` knob; `ped.disp.MFD` knob; `ped.disp.EICAS` knob; `ped.disp.PANEL` knob; `ped.disp.FLOOD` knob; `ped.disp.INTEG` knob

**ped.test**: `ped.test.ADC` key; `ped.test.IRS` key; `ped.test.FMS` key; `ped.test.DCP` key; `ped.test.TEST` key

**ped.rad**: `ped.rad.COM_1` knob "COM 1"; `ped.rad.COM_2` knob "COM 2"; `ped.rad.COM_3` knob "COM 3"; `ped.rad.NAV_1` knob "NAV 1"; `ped.rad.NAV_2` knob "NAV 2"; `ped.rad.ADF` knob

**ped.cabin**: `ped.cabin.CKPT` knob; `ped.cabin.FWD_CAB` knob "FWD CAB"; `ped.cabin.AFT_CAB` knob "AFT CAB"

**ped.emer**: `ped.emer.ELT` pb; `ped.emer.EMER_DEPRESS` guard "EMER DEPRESS"; `ped.emer.CVR_TEST` key "CVR TEST"

**ped.taws**: `ped.taws.FLAP_OVRD` pb "FLAP OVRD"; `ped.taws.TERR_INHIB` pb "TERR INHIB"; `ped.taws.G_S_INHIB` pb "G/S INHIB"; `ped.taws.GEAR_OVRD` pb "GEAR OVRD"

**ped.park**: `ped.park` lever "PARK BRAKE"

**ped.trim**: `ped.trim.AIL_L` rocker "AIL TRIM LWD"; `ped.trim.AIL_R` rocker "AIL TRIM RWD"; `ped.trim.RUD`* sel [NL/0/NR] def 1 "RUD TRIM"; `ped.trim.CH_1` pb "CH 1 OFF"; `ped.trim.CH_2` pb "CH 2 OFF"; `ped.trim.PITCH_DISC` guard "PITCH DISC"

**ped.aft**: `ped.aft.RAT` key; `ped.aft.LG_MAN_REL` key "LG MAN REL"

## HUD combiner (not in controls)

The combiner is the model node `hud_combiner` (see model/SPEC.md); the sim swings it between stowed and down in 1.6 s (`G.hudDown`). Clicking its arm or release housing (`hud.release`, picked from the node's meshes in cockpit.js) or pressing **M** toggles it. Once it is down and locked, cockpit.js draws the symbology into a canvas laid on the plate (`setupHud`, `updateHud`, `drawHud`): horizon with heading marks, pitch ladder, −3° reference line, flight path marker and guidance cue (projected from the eye through the plate each frame, so they stay on the world as the head moves), bank scale, speed and altitude boxes, ground speed, vertical speed, selected speed, modes, radio altitude below 1500 ft, MINIMUMS, and the ILS deviation scales. `hud.knob`: turning it dims (`G.hudBrt`, 0.1–1), pushing it toggles the decluttered mode (`G.hudMode`), which keeps only the horizon, flight path marker, cue, boxes, modes and radio altitude.
