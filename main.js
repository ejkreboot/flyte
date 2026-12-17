/*
 * App: input (tilt yoke / drag yoke / keyboard / gamepad), flight director, autothrottle,
 * callouts + GPWS, sound, SOP prompts, scoring, and the render loop.
 */
(function () {
"use strict";
const { KT, FT, LB, D2R, R2D, AC, clamp, lerp } = FDM;
const Wd = WORLD, $ = (id) => document.getElementById(id);
const isTouch = matchMedia("(pointer:coarse)").matches;

// ---------------- settings ----------------
const DEF = { start: "far", time: "day", weather: "clear", wind: "calm", weight: "70000", ctl: isTouch ? "tilt" : "keys", autoTrim: "1", autoRudder: "1", invert: "", voice: "1", view: "3d", trim: "cream" };
let S = Object.assign({}, DEF);
try { Object.assign(S, JSON.parse(localStorage.getItem("sfo28l.settings") || "{}")); } catch (e) {}
const save = () => { try { localStorage.setItem("sfo28l.settings", JSON.stringify(S)); } catch (e) {} };
const WINDS = { calm: { dir: 0, spd: 0, gust: 0, turb: 0.3 }, w1: { dir: 290, spd: 10, gust: 0, turb: 0.8 }, w2: { dir: 320, spd: 18, gust: 28, turb: 1.6 } };

// ---------------- three ----------------
const viewC = $("view"), frameC = $("frame"), panelC = $("panel");
const renderer = new THREE.WebGLRenderer({ canvas: viewC, antialias: true, logarithmicDepthBuffer: true, powerPreference: "high-performance" });
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isTouch ? 1.5 : 2));
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(40, 2, 0.5, 400000);
let world = null, cockpit = null;
const is3D = () => !!cockpit && S.view !== "glass";
const EYE_UP = 0.06;   // 3D deck: eye this far above the model's design eye point, so the runway clears the glareshield on approach

// ---------------- aircraft ----------------
const G = {
  running: false, paused: true, mode: "approach", wind: WINDS.calm, vs: {}, lever: 0, at: { on: false, mode: "", sel: 0, offT: -99 }, fd: true,
  ldg: false, range: 10, head: { yaw: 0, pitch: 0 }, revDeployed: false, brakeBtn: 0, revBtn: 0, trimBtn: 0, sopOn: false,
  rec: null, hist: [], t: 0, gust: { v: 0, target: 0, timer: 0 }, turbPh: [0, 0, 0, 0, 0, 0].map(() => Math.random() * 100),
  prevRA: 9999, prevBaro: 99999, calls: {}, lastWarn: {}, reportT: 0, shownReport: false,
};
function windAt(pos, t, s) {
  const w = G.wind; if (!w.spd && !w.turb) return [0, 0, 0];
  const agl = Math.max(1, pos[1] - (s && s.groundH !== undefined ? s.groundH : 3));
  const grad = clamp(Math.log(agl / 0.05) / Math.log(10 / 0.05), 0.25, 1.35);
  const spd = (w.spd + (w.gust ? (w.gust - w.spd) * G.gust.v : 0)) * grad * KT;
  const dir = (w.dir + Wd.MAG_VAR) * D2R;
  const P = G.turbPh, sig = w.turb * clamp(agl / 60, 0.25, 1) * (w.spd > 0 ? 1 : 0.6);
  const tx = sig * (Math.sin(t * 0.31 + P[0]) + 0.6 * Math.sin(t * 0.97 + P[1]) + 0.3 * Math.sin(t * 2.3 + P[2]));
  const ty = sig * 0.6 * (Math.sin(t * 0.43 + P[3]) + 0.5 * Math.sin(t * 1.3 + P[4]) + 0.3 * Math.sin(t * 3.1 + P[5]));
  const tz = sig * (Math.sin(t * 0.27 + P[4]) + 0.6 * Math.sin(t * 1.1 + P[0]));
  return [-spd * Math.sin(dir) + tx, ty, spd * Math.cos(dir) + tz];
}
const env = { groundAt: Wd.groundAt, wind: windAt };
const ac = new FDM.Aircraft(env);

function computeVS() {
  const m = +S.weight * LB, w = WINDS[S.wind];
  const rel = (w.dir - 284) * D2R, hw = w.spd * Math.cos(rel), gust = w.gust ? w.gust - w.spd : 0;
  G.vs = FDM.vspeeds(m, hw, gust, 2);
  G.vs.hw = hw; G.vs.xw = w.spd * Math.sin(rel);
}

// ---------------- start positions ----------------
function startFlight(kind) {
  computeVS();
  G.wind = WINDS[S.wind];
  ac.opts.autoTrim = !!S.autoTrim;
  const m = +S.weight * LB, fuel = Math.max(2500, (+S.weight - 54500)) * LB;
  const hdgR = Wd.RWY_HDG * D2R, F = Wd.FWD, R = Wd.RIGHT;
  G.mode = kind === "takeoff" ? "takeoff" : "approach";
  if (kind === "takeoff") {
    const p = Wd.rw(40, 0);
    const toMass = m + 6000 * LB;
    G.vsTO = FDM.vspeeds(toMass, 0, 0, 2);
    const tr = FDM.trimFor({ mass: toMass, flapIdx: 2, gear: 0, ias: G.vsTO.v2 + 10, gammaDeg: 7, alt: 300 });
    ac.reset({ mass: toMass, fuel: fuel + 6000 * LB, pos: [p[0], Wd.RWY_ELEV + 2.6, p[1]], vel: [0, 0, 0], q: FDM.qEuler(hdgR, 0, 0), n1: 24, lever: 0,
      flapIdx: 2, gearDown: true, trim: clamp(tr.trim, -1, 1), onGround: true });
    ac.s.parking = true;
    G.toBand = [ac.s.trim - 0.15, ac.s.trim + 0.15];
    G.lever = 0; G.at = { on: false, mode: "", sel: G.vsTO.v2 + 10, offT: -99 };
    G.ldg = true;
  } else {
    const near = kind === "near";
    const d = (near ? 4 : 10) * 1852;
    const gsAlt = Wd.RWY_ELEV + 2 + (d + Wd.ILS.gsA) * Math.tan(3 * D2R);
    const alt = near ? gsAlt : 3000 * FT;
    const ias = near ? G.vs.vapp : 180, flapIdx = near ? 3 : 1, gear = near ? 1 : 0, gam = near ? -3 : 0;
    const tr = FDM.trimFor({ mass: m, flapIdx, gear, ias, gammaDeg: gam, alt });
    // wind triangle: hold the runway track
    const w = windAt([0, alt, 0], 0, { groundH: 3 }), wpar = w[0] * F[0] + w[2] * F[1], wper = w[0] * R[0] + w[2] * R[1];
    const vh = tr.tas * Math.cos(gam * D2R), wca = Math.asin(clamp(-wper / vh, -0.5, 0.5));
    const hd = hdgR + wca;
    const air = [Math.sin(hd) * vh, tr.tas * Math.sin(gam * D2R), -Math.cos(hd) * vh];
    ac.reset({ mass: m, fuel, pos: [-F[0] * d, alt, -F[1] * d], vel: [air[0] + w[0], air[1], air[2] + w[2]], q: FDM.qEuler(hd, tr.alpha + gam * D2R, 0),
      n1: tr.n1, lever: 0, flapIdx, gearDown: !!gear, trim: tr.trim });
    const idle = flapIdx >= 2 || gear ? 33 : 29;
    G.lever = clamp((tr.n1 - idle) / (AC.n1Max - idle), 0, 1);
    ac.s.lever = G.lever;
    G.toBand = null;
    G.at = { on: false, mode: "", sel: near ? G.vs.vapp : 180, offT: -99 };
    G.ldg = near;
  }
  G.revDeployed = false; G.hist = []; G.calls = {}; G.lastWarn = {}; G.prevRA = 9999; G.prevBaro = 99999; G.t = 0;
  G.rec = newRecord(); G.shownReport = false; G.reportT = 0; G.stopT = 0;
  G.head = { yaw: 0, pitch: 0 }; G.trimBtn = 0;
  Avionics.start(kind === "takeoff" ? "takeoff" : kind === "near" ? "near" : "far", { vapp: G.vs.vapp, v2: G.vsTO ? G.vsTO.v2 : 0, rwyHdg: Wd.RWY_HDG });
  G.ab = { cmd: 0, on: false, decel: 0, vPrev: null, t: 0, i: 0 };
  G.ias0 = ac.s.ias; G.iasTrend = 0; G.vsF = ac.s.vel[1] / FT * 60;
  if (world) world.setEnv(S.time, S.weather);
  if (cockpit) cockpit.setEnv(world);
  Tilt.calibrate(); kbCenter();
  G.running = true; G.paused = false;
  $("menu").hidden = true; $("report").hidden = true;
  if (S.ctl === "tilt" && !Tilt.ok) setTimeout(() => { if (!Tilt.ok && S.ctl === "tilt") toast("Tilt sensor unavailable here, so drag on the view to fly"); }, 1500);
  syncButtons();
}
function newRecord() {
  return { gates: {}, maxGs: 0, maxLoc: 0, spdLo: 0, spdHi: 0, warn: {}, td: null, tdG: 1, roll: { maxLat: 0, excursion: false, stopA: null }, events: [], below1000: false, crash: null, goaround: 0, tailstrike: false, nosefirst: false, trace: [] };
}

// ---------------- input ----------------
const Tilt = {
  ok: false, raw: { r: 0, p: 0 }, r0: 0, p0: 0.5, roll: 0, pitch: 0, last: 0,
  calibrate() { this.r0 = this.raw.r; this.p0 = this.raw.p; },
};
window.addEventListener("deviceorientation", (e) => {
  if (e.beta == null || e.gamma == null) return;
  Tilt.ok = true; Tilt.last = performance.now();
  const b = e.beta * D2R, g = e.gamma * D2R;
  const U = [-Math.sin(g) * Math.cos(b), Math.sin(b), Math.cos(g) * Math.cos(b)];
  const ang = ((screen.orientation && screen.orientation.angle) || window.orientation || 0) * D2R;
  const sx = U[0] * Math.cos(ang) - U[1] * Math.sin(ang), sy = U[0] * Math.sin(ang) + U[1] * Math.cos(ang);
  Tilt.raw.r = Math.asin(clamp(-sx, -1, 1));
  Tilt.raw.p = Math.atan2(U[2], sy);
});
async function askMotion() {
  try {
    if (typeof DeviceOrientationEvent !== "undefined" && typeof DeviceOrientationEvent.requestPermission === "function") {
      const r = await DeviceOrientationEvent.requestPermission(); if (r !== "granted") toast("Motion access denied, so drag on the view to fly");
    }
  } catch (e) {}
}
const expo = (x) => { x = clamp(x, -1, 1); return 0.35 * x + 0.65 * x * x * x; };
const keys = {};
const Drag = { id: null, x0: 0, y0: 0, dx: 0, dy: 0, kind: "" };
const Inp = { pitch: 0, roll: 0, yaw: 0 };
// Keyboard yoke: spring-centred, in detents, like a hand on the wheel. Hold an arrow and the yoke goes to detent 1; let go
// and it springs back to centre. Let go and press again while it is still springing back (KB.GRACE) for one detent more:
// tap-tap-hold is detent 2, tap-tap-tap-hold detent 3. Tapping the opposite arrow while holding takes one detent off.
// A held key is a pull force, so pitch detents are g increments (in a real jet the pull per g hardly changes with speed);
// roll detents are roll rates. Letting go of roll holds the bank; letting go of pitch returns to the trimmed speed.
const KB = { GRACE: 0.35, IN: 7, OUT: 5, NMAX: 3, G: [0, 0.07, 0.2, 0.4], RR: [0, 4, 10, 20] };
const kbAx = () => ({ n: 0, dir: 0, u: 0, last: 0, relT: -9, relDir: 0 });
const KBA = { p: kbAx(), r: kbAx() };
const KB_KEYS = { ArrowDown: ["p", 1], ArrowUp: ["p", -1], ArrowRight: ["r", 1], ArrowLeft: ["r", -1] };
function kbPress(a, d) {
  if (a.dir && a.dir !== d) { a.n = Math.max(1, a.n - 1); return; }        // opposite arrow while holding: one detent off
  if (a.dir === d) return;
  a.n = a.relDir === d && performance.now() / 1000 - a.relT < KB.GRACE ? Math.min(KB.NMAX, a.last + 1) : 1;
  a.dir = d;
}
function kbRelease(a, d) {
  if (a.dir !== d) return;
  a.last = a.n; a.relT = performance.now() / 1000; a.relDir = d; a.dir = 0; a.n = 0;
}
// u: where the yoke is, in detents (signed), moving toward the held detent, springing back when let go
function kbAxis(a, dt) {
  const tgt = a.dir * a.n, out = Math.abs(tgt) < Math.abs(a.u) || tgt * a.u < 0, r = (out ? KB.OUT : KB.IN) * dt;
  a.u += clamp(tgt - a.u, -r, r);
}
const kbLevel = (tab, u) => { const x = Math.min(Math.abs(u), KB.NMAX), i = Math.min(Math.floor(x), KB.NMAX - 1); return Math.sign(u) * (tab[i] + (tab[i + 1] - tab[i]) * (x - i)); };
// yoke deflection for a g increment / roll rate at the present speed (from the flight model's own derivatives)
function kbPitch(u, s) {
  if (!u) return 0;
  const V = Math.max(s.ias, 120) * KT, qS = 0.5 * 1.225 * V * V * AC.S, dCLde = AC.CLa * AC.Cmde / -AC.Cma + 0.0875;
  return (kbLevel(KB.G, u) * s.mass * FDM.G) / qS / dCLde;
}
function kbRoll(u, s) {
  if (!u) return 0;
  const V = Math.max(s.ias, 100) * KT;
  return (kbLevel(KB.RR, u) * D2R * AC.b) / (2 * V) * -AC.Clp / AC.Clda;
}
function kbCenter() { for (const a of [KBA.p, KBA.r]) Object.assign(a, kbAx()); }
const kbHeld = () => !!(KBA.p.dir || KBA.r.dir);
window.addEventListener("blur", () => { for (const k in keys) keys[k] = false; kbCenter(); });

window.addEventListener("keydown", (e) => {
  if (e.repeat && !["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Equal", "Minus", "Home", "End", "PageUp", "PageDown"].includes(e.code)) { if (["Space"].includes(e.code)) e.preventDefault(); return; }
  keys[e.code] = true;
  if (!G.running) return;
  const c = e.code;
  if (c === "Escape") return togglePause();
  if (c === "KeyP" && e.shiftKey) { if (!e.repeat) toggleHold(); return; }   // Shift+P: pause in the cockpit (P alone: parking brake)
  if (G.paused) return;
  if (KB_KEYS[c]) { if (!e.repeat) kbPress(KBA[KB_KEYS[c][0]], KB_KEYS[c][1]); }
  else if (c === "Numpad5") kbCenter();
  else if (c === "KeyG") toggleGear();
  else if (c === "KeyF" || c === "BracketRight") flaps(1);
  else if (c === "KeyV" || c === "BracketLeft") flaps(-1);
  else if (c === "Slash") speedbrake();
  else if (c === "KeyT") toggleAT();
  else if (c === "Enter") toga();
  else if (c === "KeyL") { G.ldg = !G.ldg; syncButtons(); }
  else if (c === "KeyM") { G.hudDown = !G.hudDown; }   // HUD combiner down / stowed (3D cockpit)
  else if (!e.ctrlKey && !e.metaKey && !e.altKey && avKey(c, e)) { syncButtons(); }
  else if (c === "KeyP") { ac.s.parking = !ac.s.parking; }   // (Shift+P is the in-cockpit pause, above)
  else if (c === "KeyC") { Tilt.calibrate(); kbCenter(); G.head = { yaw: 0, pitch: 0 }; }
  else if (c === "KeyO") cycleView();
  if (c.startsWith("Arrow") || c === "Space" || c === "Slash") e.preventDefault();
});
window.addEventListener("keyup", (e) => { keys[e.code] = false; const k = KB_KEYS[e.code]; if (k) kbRelease(KBA[k[0]], k[1]); });

// autoflight keys: A autopilot, H heading, N nav (LOC), Z approach, Y yaw damper, X flight level change, U altitude hold, I vertical speed,
// J/K heading bug -/+ (Shift = 1 deg, else 10), W/S altitude bug +/- (Shift = 100 ft, else 1000), 9/0 speed bug -/+ (Shift = 1 kt, else 10), D autobrake
function avKey(c, e) {
  const A = Avionics, press = (id) => A.act(id, { type: "press" });
  switch (c) {
    case "KeyA": press("fcp.AP"); return true;
    case "KeyH": press("fcp.HDG"); return true;
    case "KeyN": press("fcp.NAV"); return true;
    case "KeyZ": press("fcp.APPR"); return true;
    case "KeyY": press("fcp.YD"); return true;
    case "KeyX": press("fcp.FLC"); return true;
    case "KeyU": press("fcp.ALT"); return true;
    case "KeyI": press("fcp.VS"); return true;
    case "KeyK": case "KeyJ": A.act("fcp.hdg", { type: "turn", dir: c === "KeyK" ? 1 : -1, fast: !e.shiftKey }); return true;
    case "KeyW": case "KeyS": A.act("fcp.alt", { type: "turn", dir: c === "KeyW" ? 1 : -1, inner: e.shiftKey }); return true;
    case "Digit0": case "Digit9": A.act("fcp.spd", { type: "turn", dir: c === "Digit0" ? 1 : -1, inner: e.shiftKey }); return true;
    case "KeyD": press("pnl.autobrake"); toast("Autobrake " + ["OFF", "LO", "MED", "HI"][A.st.sw["pnl.autobrake"] || 0]); return true;
  }
  return false;
}

// pointer: drag yoke or head look on the view
viewC.addEventListener("pointerdown", (e) => {
  if (!G.running || G.paused || Drag.id !== null) return;
  Drag.id = e.pointerId; Drag.x0 = e.clientX; Drag.y0 = e.clientY; Drag.dx = Drag.dy = 0;
  Drag.kind = (S.ctl === "tilt" && Tilt.ok) || e.button === 2 || e.shiftKey ? "look" : "yoke";   // right- or shift-drag looks around on desktop
  Drag.hy = G.head.yaw; Drag.hp = G.head.pitch;
  if (Drag.kind === "yoke") { const d = $("yokeDot"); d.style.display = "block"; d.style.left = e.clientX + "px"; d.style.top = e.clientY + "px"; }
  viewC.setPointerCapture(e.pointerId);
});
viewC.addEventListener("contextmenu", (e) => e.preventDefault());
viewC.addEventListener("pointermove", (e) => {
  if (e.pointerId !== Drag.id) return;
  Drag.dx = e.clientX - Drag.x0; Drag.dy = e.clientY - Drag.y0;
  if (Drag.kind === "look") { G.head.yaw = clamp(Drag.hy - Drag.dx * 0.25, -150, 150); G.head.pitch = clamp(Drag.hp - Drag.dy * 0.2, -45, 70); }
  else { const i = $("yokeDot").firstChild; const r = Math.min(innerWidth, innerHeight) * 0.22; i.style.transform = `translate(${clamp(Drag.dx, -r, r) * 0.25}px,${clamp(Drag.dy, -r, r) * 0.25}px)`; }
});
// show where the keyboard yoke is (reuses the drag-yoke ring, parked low and centered in the view); the ring's ticks are the detents
const KB_PX = 7;
function kbYokeDot() {
  if (Drag.id !== null && Drag.kind === "yoke") return;
  const d = $("yokeDot"), p = KBA.p.u, r = KBA.r.u, on = Math.abs(p) > 0.01 || Math.abs(r) > 0.01;
  if (!on) { if (d.dataset.kb) { d.style.display = "none"; delete d.dataset.kb; d.classList.remove("kb"); } return; }
  d.dataset.kb = "1"; d.classList.add("kb"); d.style.display = "block"; d.style.left = L.W / 2 + "px"; d.style.top = L.vh - 44 + "px";
  d.firstChild.style.transform = `translate(${r * KB_PX}px,${p * KB_PX}px)`;
}
const endDrag = (e) => { if (e.pointerId !== Drag.id) return; Drag.id = null; Drag.dx = Drag.dy = 0; $("yokeDot").style.display = "none"; };
viewC.addEventListener("pointerup", endDrag); viewC.addEventListener("pointercancel", endDrag);

// thrust lever
{
  const lv = $("lever");
  let id = null;
  const set = (e) => { const r = lv.getBoundingClientRect(); const v = 1 - (e.clientY - r.top - 14) / (r.height - 28); setLever(clamp(v, 0, 1), true, true); };
  lv.addEventListener("pointerdown", (e) => { id = e.pointerId; lv.setPointerCapture(id); set(e); e.preventDefault(); });
  lv.addEventListener("pointermove", (e) => { if (e.pointerId === id) set(e); });
  lv.addEventListener("pointerup", () => { id = null; }); lv.addEventListener("pointercancel", () => { id = null; });
}
function setLever(v, pilot, snap) {
  // soft detents (pointer drags only; keyboard/gamepad nudges must be able to leave a detent)
  if (snap) { for (const d of [0.88, 1]) if (Math.abs(v - d) < 0.025) v = d; if (v < 0.03) v = 0; }
  G.lever = v;
  if (pilot && G.at.on && Math.abs(v - G.lever) >= 0) { if (G.at.mode !== "HOLD") atOff("A/T DISCONNECT"); }
  if (pilot && v > 0.1 && G.revDeployed) G.revDeployed = false;
}
function hold(id, on, off) {
  const b = $(id);
  b.addEventListener("pointerdown", (e) => { b.setPointerCapture(e.pointerId); on(); e.preventDefault(); });
  const up = () => off && off();
  b.addEventListener("pointerup", up); b.addEventListener("pointercancel", up); b.addEventListener("lostpointercapture", up);
}
const tap = (id, fn) => $(id).addEventListener("click", fn);
tap("gearBtn", () => toggleGear());
tap("flapUp", () => flaps(-1)); tap("flapDn", () => flaps(1));
tap("sbBtn", () => speedbrake());
tap("ldgBtn", () => { G.ldg = !G.ldg; syncButtons(); });
tap("atBtn", () => toggleAT()); tap("togaBtn", () => toga());
tap("fdBtn", () => { G.fd = !G.fd; syncButtons(); });
tap("apBtn", () => { Avionics.act("fcp.AP", { type: "press" }); syncButtons(); });
tap("viewBtn", cycleView);
tap("calBtn", () => { Tilt.calibrate(); kbCenter(); G.head = { yaw: 0, pitch: 0 }; toast("Yoke centered"); });
tap("rngBtn", () => { Avionics.rangeStep(1, true); G.range = Avionics.st.range; syncButtons(); });
tap("sopBtn", () => { G.sopOn = !G.sopOn; $("sop").style.display = G.sopOn ? "block" : "none"; syncButtons(); });
tap("menuBtn", () => togglePause());
hold("brkBtn", () => { G.brakeBtn = 1; ac.s && (ac.s.parking = false); }, () => { G.brakeBtn = 0; });
hold("revBtn", () => { G.revBtn = 1; if (ac.s.wowMain && G.lever < 0.08) G.revDeployed = true; }, () => { G.revBtn = 0; });
hold("trimUp", () => { G.trimBtn = 1; }, () => { G.trimBtn = 0; });
hold("trimDn", () => { G.trimBtn = -1; }, () => { G.trimBtn = 0; });

// keyboard shortcuts, shown on hover: on the HTML buttons here, and on the 3D flight deck's controls (cockpit.js asks shortcutFor)
const BTN_KEYS = {
  menuBtn: ["MENU", "Esc"], apBtn: ["AUTOPILOT", "A"], viewBtn: ["COCKPIT VIEW", "O"], calBtn: ["CENTER YOKE AND VIEW", "C"],
  gearBtn: ["LANDING GEAR", "G"], ldgBtn: ["LANDING LIGHTS", "L"], flapUp: ["FLAPS UP", "V / ["], flapDn: ["FLAPS DOWN", "F / ]"],
  sbBtn: ["SPEED BRAKE", "/"], trimUp: ["TRIM NOSE UP", "End / ,"], trimDn: ["TRIM NOSE DOWN", "Home / ."], togaBtn: ["TOGA", "Enter"],
  atBtn: ["AUTOTHROTTLE", "T"], revBtn: ["REVERSE THRUST", "R"], brkBtn: ["BRAKES", "Space / B"], lever: ["THRUST LEVERS", "= / −"],
  fdBtn: ["FLIGHT DIRECTOR", ""], sopBtn: ["CHECKLIST", ""], rngBtn: ["MAP RANGE", ""],
};
const DECK_KEYS = {
  "fcp.AP": "A", "fcp.HDG": "H", "fcp.NAV": "N", "fcp.APPR": "Z", "fcp.YD": "Y", "fcp.FLC": "X", "fcp.ALT": "U", "fcp.VS": "I",
  "fcp.hdg": "J / K", "fcp.alt": "S / W", "fcp.spd": "9 / 0", "pnl.autobrake": "D",
  "lever.gear": "G", "lever.flaps": "F / V", "lever.sb": "/", "lever.thr": "= / −", "ped.park": "P", "yoke.disc": "A", "hud.release": "M",
};
window.shortcutFor = (id, h) => {
  if (id === "yoke.trim") return h && h.v >= 0 ? "Home / ." : "End / ,";
  if (/^ovh\.EXTERIOR_LIGHTS\.LDG_/.test(id)) return "L";
  return DECK_KEYS[id] || "";
};
{
  const tip = document.createElement("div"); tip.id = "ktip"; document.body.appendChild(tip);
  let cur = null;
  const hide = () => { cur = null; tip.style.display = "none"; };
  for (const id in BTN_KEYS) {
    const el = $(id); if (!el) continue;
    const [label, key] = BTN_KEYS[id];
    el.addEventListener("pointerenter", (e) => {
      if (e.pointerType !== "mouse") return;
      cur = el; tip.textContent = key ? label + " (" + key + ")" : label;
      tip.style.display = "block";
      const r = el.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight;
      // beside the side strips, below the top bar
      let x = r.left + r.width / 2 - w / 2, y = r.bottom + 6;
      if (el.closest("#left")) { x = r.right + 8; y = r.top + r.height / 2 - h / 2; }
      else if (el.closest("#right")) { x = r.left - w - 8; y = r.top + r.height / 2 - h / 2; }
      tip.style.left = clamp(x, 4, innerWidth - w - 4) + "px"; tip.style.top = clamp(y, 4, innerHeight - h - 4) + "px";
    });
    el.addEventListener("pointerleave", () => { if (cur === el) hide(); });
  }
}

function toggleGear() {
  const s = ac.s; if (!s) return;
  if (s.wow && s.gearDown) { toast("Gear lever locked on the ground"); return; }
  s.gearDown = !s.gearDown; sound.click(); syncButtons();
  if (!s.gearDown && s.ias > AC.vlo) G.rec.warn["Gear retracted above VLO"] = 1;
  if (s.gearDown && s.ias > AC.vlo) G.rec.warn["Gear extended above VLO (200)"] = 1;
}
function flaps(dir) {
  const s = ac.s; if (!s) return;
  const n = clamp(s.flapIdx + dir, 0, 3);
  if (n === s.flapIdx) return;
  s.flapIdx = n; sound.click(); syncButtons();
  if (dir > 0 && s.ias > AC.flaps[n].vfe) G.rec.warn["Flaps " + AC.flaps[n].deg + " selected above VFE"] = 1;
}
function speedbrake() { const s = ac.s; s.sbCmd = s.sbCmd >= 0.99 ? 0 : s.sbCmd >= 0.49 ? 1 : 0.5; sound.click(); syncButtons(); }
function toggleAT() {
  if (G.at.on) return atOff("A/T OFF");
  if (ac.s.wow && G.mode !== "takeoff") return;
  G.at.on = true; G.at.mode = ac.s.wow ? "TO" : "SPD";
  if (!ac.s.wow) G.at.sel = Avionics.spdTarget(ac.s);
  if (ac.s.wow) ac.s.parking = false;
  syncButtons();
}
function atOff(why) { if (!G.at.on) return; G.at.on = false; G.at.mode = ""; G.at.offT = G.t; sound.atDisc(); syncButtons(); }
function toga() {
  const s = ac.s;
  if (s.wow && G.mode === "takeoff" && s.ias < 40) { G.at.on = true; G.at.mode = "TO"; s.parking = false; syncButtons(); return; }
  G.at.on = true; G.at.mode = "GA"; G.revDeployed = false; s.sbCmd = 0;
  Avionics.toga(); G.ab && (G.ab.on = false); Avionics.setAutobrake(0);
  if (!s.wow || s.ias > 60) { G.rec.goaround++; say("Go around, flaps", 2); }
  syncButtons();
}

// gamepad
function pad() {
  const gp = navigator.getGamepads ? Array.from(navigator.getGamepads()).find((g) => g && g.connected) : null;
  if (!gp) return null;
  const ax = (i) => (Math.abs(gp.axes[i] || 0) > 0.06 ? gp.axes[i] : 0), bt = (i) => gp.buttons[i] && gp.buttons[i].pressed, val = (i) => (gp.buttons[i] ? gp.buttons[i].value : 0);
  const prev = G.padPrev || [];
  const edge = (i) => bt(i) && !prev[i];
  if (edge(2)) flaps(1); if (edge(3)) flaps(-1); if (edge(8)) toggleGear(); if (edge(9)) togglePause();
  G.padPrev = gp.buttons.map((b) => b.pressed);
  return { roll: ax(0), pitch: ax(1), thr: val(7) - val(6), yaw: (bt(5) ? 1 : 0) - (bt(4) ? 1 : 0), brake: bt(0), rev: bt(1), trim: (bt(13) ? 1 : 0) - (bt(12) ? 1 : 0) };
}

function gatherControls(dt) {
  const s = ac.s;
  // keyboard yoke: spring-centred detents (see KB)
  kbAxis(KBA.p, dt); kbAxis(KBA.r, dt);
  let pitch = kbPitch(KBA.p.u, s), roll = kbRoll(KBA.r.u, s), yaw = (keys.KeyE ? 1 : 0) - (keys.KeyQ ? 1 : 0);
  let hands = kbHeld(), trimLaw = "hold";
  // tilt
  if (S.ctl === "tilt" && Tilt.ok) {
    const tr = expo((Tilt.raw.r - Tilt.r0) / (28 * D2R)), tp = expo(-(Tilt.raw.p - Tilt.p0) / (20 * D2R)) * (S.invert ? -1 : 1);
    Tilt.roll += (tr - Tilt.roll) * Math.min(1, dt * 14); Tilt.pitch += (tp - Tilt.pitch) * Math.min(1, dt * 14);
    roll += Tilt.roll; pitch += Tilt.pitch;
    trimLaw = "integrate";   // a tilted phone has no "let go": trim keeps following the elevator
  }
  // drag yoke
  if (Drag.id !== null && Drag.kind === "yoke") {
    const r = Math.min(innerWidth, innerHeight) * 0.22;
    roll += expo(Drag.dx / r); pitch += expo(Drag.dy / r) * (S.invert ? -1 : 1);
    hands = true;
  }
  // throttle keys
  const kt = (keys.Equal || keys.NumpadAdd || keys.PageUp ? 1 : 0) - (keys.Minus || keys.NumpadSubtract || keys.PageDown ? 1 : 0);
  const gp = pad();
  let thr = kt;
  let brakes = Math.max(G.brakeBtn, keys.Space || keys.KeyB ? 1 : 0), revHold = G.revBtn || keys.KeyR;
  let trim = G.trimBtn + ((keys.End || keys.Comma) ? 1 : 0) - ((keys.Home || keys.Period) ? 1 : 0);
  if (gp) { roll += gp.roll; pitch += gp.pitch * (S.invert ? -1 : 1); thr += gp.thr; yaw += gp.yaw; if (gp.brake) brakes = 1; if (gp.rev) revHold = true; trim += gp.trim; if (gp.roll || gp.pitch) hands = true; }
  G.pilotIn = { pitch: clamp(pitch, -1, 1), roll: clamp(roll, -1, 1) };   // what the pilot's hands are doing, for AP override
  roll += Avionics.out.ailBias; yaw += Avionics.out.rudBias; trim += Avionics.out.trimRate;
  if (thr) setLever(clamp(G.lever + thr * 0.5 * dt, 0, 1), true);
  if (revHold && s.wowMain && G.lever < 0.08) G.revDeployed = true;
  if (G.revDeployed && !revHold && s.wow && Math.hypot(s.vel[0], s.vel[2]) / KT < 30) G.revDeployed = false;
  if (!s.wowMain && G.revDeployed) G.revDeployed = false;
  const pilotBrake = brakes;
  brakes = Math.max(brakes, autobrake(dt, pilotBrake));
  if (pilotBrake) s.parking = false;
  // auto rudder: decrab in the flare, steer with the yoke on the ground
  let steer = yaw;
  if (s.wow) steer += roll * 0.8;
  if (S.autoRudder && !s.wow && s.ra < 45 && s.gearDown) {
    const err = angDiff(Wd.RWY_HDG, FDM.euler(s.q).hdg * R2D);
    yaw += clamp(err * 0.09 * clamp((45 - s.ra) / 25, 0, 1), -0.8, 0.8);
  }
  if (S.autoRudder && s.wow) yaw += roll * 0.6;
  return { pitch: clamp(pitch, -1, 1), roll: clamp(roll, -1, 1), yaw: clamp(yaw, -1, 1), lever: G.lever, brakes, rev: G.revDeployed, revLever: revHold ? 1 : 0, trimRate: clamp(trim, -1, 1), steer: clamp(steer, -1, 1), hands, trimLaw };
}
// autobrake: after main-gear touchdown with idle thrust, hold a deceleration of ~0.15 / 0.25 / 0.35 g; pilot braking or thrust disarms
function autobrake(dt, pilotBrake) {
  const s = ac.s, ab = G.ab || (G.ab = { cmd: 0, on: false, i: 0, decel: 0, vPrev: null, t: 0 });
  const lvl = [0, 0.15, 0.25, 0.35][Avionics.st.sw["pnl.autobrake"] || 0], gs = Math.hypot(s.vel[0], s.vel[2]);
  const dis = lvl && s.wowMain && (pilotBrake > 0.2 || (G.lever > 0.5 && (ab.on || s.mainTime > 1.5)));
  if (dis) { Avionics.setAutobrake(0); toast("Autobrake disarmed"); }
  if (!lvl || dis || (!s.wowMain && ab.on) || !s.wowMain) {
    if (lvl && !s.wowMain && ab.on) Avionics.setAutobrake(0);
    ab.on = false; ab.cmd = 0; ab.i = 0; ab.t = 0; ab.vPrev = null; return 0;
  }
  if (!ab.on) { if (s.wowMain && s.mainTime > 0.3 && G.lever < 0.08 && gs / KT > 30) { ab.on = true; ab.t = 0; ab.i = 0; ab.vPrev = gs; ab.decel = 0; } else return 0; }
  ab.t += dt;
  if (dt > 0 && ab.vPrev !== null) ab.decel += (Math.max(0, (ab.vPrev - gs) / dt) - ab.decel) * Math.min(1, dt * 2.5);
  ab.vPrev = gs;
  if (ab.t > 1) ab.i = clamp(ab.i + (lvl * 9.80665 - ab.decel) * 0.08 * dt, -0.5, 0.5);
  ab.cmd = clamp(((lvl / 0.5) + ab.i) * Math.min(1, ab.t / 1.2), 0, 1);
  return ab.cmd;
}
const angDiff = (a, b) => ((a - b + 540) % 360) - 180;
const trackTrue = () => { const v = ac.s.vel; let t = Math.atan2(v[0], -v[2]) * R2D; return (t + 360) % 360; };

// ---------------- autothrottle & flight director ----------------
function autothrottle(dt) {
  const s = ac.s, at = G.at;
  if (!at.on) return;
  const acc = (s.ias - G.ias0) / Math.max(dt, 1e-3);
  if (at.mode === "TO") { G.lever = Math.min(1, G.lever + dt * 0.6); if (s.ias > 60) at.mode = "HOLD"; return; }
  if (at.mode === "HOLD") { if (s.ra > 400) { at.mode = "SPD"; Avionics.setSpd(Math.max(G.vsTO ? G.vsTO.v2 + 10 : 160, Math.round(s.ias))); at.sel = Avionics.spdTarget(s); } return; }
  if (at.mode === "GA") { G.lever = Math.min(1, G.lever + dt * 0.8); if (s.ra > 1500) { at.mode = "SPD"; Avionics.setSpd(Math.round(s.ias)); at.sel = Avionics.spdTarget(s); } return; }
  if (at.mode === "SPD" && s.gearDown && s.flapIdx >= 2 && s.ra < 30 && G.mode === "approach") at.mode = "RETARD";
  if (at.mode === "RETARD") { G.lever = Math.max(0, G.lever - dt * 0.35); if (s.wowMain && s.mainTime > 1) atOff(); return; }
  G.lever = Avionics.atLaw(at.mode, G.lever, at.sel, s.ias, acc, dt);
}
// ---------------- ILS ----------------
function ilsData() { return Avionics.ils(ac.s, Wd); }

// ---------------- sound ----------------
const sound = (() => {
  let ctx = null, n = {};
  const mkNoise = () => { const b = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; const s = ctx.createBufferSource(); s.buffer = b; s.loop = true; s.start(); return s; };
  function init() {
    if (ctx) { if (ctx.state === "suspended") ctx.resume(); return; }
    try { ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return; }
    const master = ctx.createGain(); master.gain.value = 0.7; master.connect(ctx.destination); n.master = master;
    const chain = (src, type, f, q) => { const fl = ctx.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q || 0.7; const g = ctx.createGain(); g.gain.value = 0; src.connect(fl); fl.connect(g); g.connect(master); return { f: fl, g }; };
    n.eng = chain(mkNoise(), "bandpass", 500, 0.6);
    n.rum = chain(mkNoise(), "lowpass", 140, 0.7);
    n.wind = chain(mkNoise(), "bandpass", 900, 0.5);
    const o1 = ctx.createOscillator(); o1.type = "sawtooth"; o1.start(); n.whine = chain(o1, "lowpass", 2400, 0.5); n.o1 = o1;
    const o2 = ctx.createOscillator(); o2.type = "sawtooth"; o2.start(); n.whine2 = chain(o2, "lowpass", 2400, 0.5); n.o2 = o2;
    const sh = ctx.createOscillator(); sh.type = "square"; sh.frequency.value = 24; sh.start(); n.shaker = chain(sh, "lowpass", 300, 0.7);
  }
  const set = (p, v) => p && p.setTargetAtTime(v, ctx.currentTime, 0.08);
  function update(s) {
    if (!ctx || !n.eng) return;
    const n1 = (s.n1[0] + s.n1[1]) / 2, gs = Math.hypot(s.vel[0], s.vel[2]);
    set(n.eng.g.gain, 0.05 + Math.pow(n1 / 100, 2) * 0.35); set(n.eng.f.frequency, 250 + n1 * 9);
    set(n.whine.g.gain, 0.01 + Math.pow(n1 / 100, 3) * 0.035); set(n.o1.frequency, 90 + n1 * 14); set(n.o2.frequency, 92 + s.n1[1] * 14.1);
    set(n.whine2.g.gain, 0.008 + Math.pow(n1 / 100, 3) * 0.025);
    set(n.wind.g.gain, Math.min(0.45, Math.pow(s.ias / 250, 2) * 0.3 + s.gear * 0.04 * s.ias / 200 + s.sb * 0.05)); set(n.wind.f.frequency, 400 + s.ias * 5);
    set(n.rum.g.gain, s.wow ? Math.min(0.6, gs / 50) * 0.6 : 0);
    set(n.shaker.g.gain, s.shaker ? 0.35 : 0);
  }
  function blip(f, dur, vol, type, at) {
    if (!ctx) return; const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime + (at || 0);
    o.type = type || "sine"; o.frequency.value = f; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(n.master); o.start(t); o.stop(t + dur + 0.05);
  }
  function thump(v) {
    if (!ctx) return; const b = ctx.createBuffer(1, ctx.sampleRate * 0.4, ctx.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (ctx.sampleRate * 0.06));
    const s = ctx.createBufferSource(); s.buffer = b; const f = ctx.createBiquadFilter(); f.type = "lowpass"; f.frequency.value = 220; const g = ctx.createGain(); g.gain.value = Math.min(1.5, v);
    s.connect(f); f.connect(g); g.connect(n.master); s.start();
  }
  return { init, update, thump, click: () => blip(1400, 0.05, 0.15, "square"), chime: () => { blip(880, 0.5, 0.2); blip(660, 0.6, 0.2, "sine", 0.25); },
    atDisc: () => { blip(1050, 0.12, 0.18, "triangle"); blip(1050, 0.12, 0.18, "triangle", 0.18); blip(1050, 0.12, 0.18, "triangle", 0.36); },
    clack: () => blip(2200, 0.03, 0.25, "square"),
    // autopilot disconnect: an original rising three-tone warble, repeated (long) or played once (short)
    apDisc: (long) => { const n = long ? 5 : 2; for (let c = 0; c < n; c++) { const t0 = c * 0.42; blip(784, 0.11, 0.17, "triangle", t0); blip(988, 0.11, 0.17, "triangle", t0 + 0.12); blip(1319, 0.2, 0.2, "triangle", t0 + 0.24); } }, ctx: () => ctx };
})();
let voices = [];
function pickVoice() { try { voices = speechSynthesis.getVoices(); } catch (e) {} }
if (window.speechSynthesis) { pickVoice(); speechSynthesis.onvoiceschanged = pickVoice; }
// recorded cockpit voices: one sprite (voice.mp3) with start/length per phrase in voice.json (model/build_voice.py);
// the aircraft's alerts and the pilot monitoring's callouts. Browser speech covers anything missing.
const VOX = { clips: null, data: null, buf: null, src: null, decoding: false };
fetch("voice.json").then((r) => (r.ok ? r.json() : null)).then((j) => { if (j) VOX.clips = j.clips; }).catch(() => {});
VOX.data = fetch("voice.mp3").then((r) => (r.ok ? r.arrayBuffer() : null)).catch(() => null);
function decodeVoice() {   // needs the audio context, so it runs after the first tap
  const ctx = sound.ctx(); if (!ctx || VOX.buf || VOX.decoding) return;
  VOX.decoding = true;
  VOX.data.then((ab) => { if (ab) ctx.decodeAudioData(ab, (b) => { VOX.buf = b; }, () => {}); });
}
let speakPri = 0, speakUntil = 0;
function say(text, pri) {
  pri = pri || 1;
  if (!S.voice) return;
  const now = performance.now();
  if (now < speakUntil && pri < speakPri) return;
  const ctx = sound.ctx(), clip = VOX.buf && VOX.clips && VOX.clips[text];
  if (VOX.src) { try { VOX.src.stop(); } catch (e) {} VOX.src = null; }
  if (clip && ctx) {
    const src = ctx.createBufferSource(), g = ctx.createGain(); g.gain.value = 1.0;
    src.buffer = VOX.buf; src.connect(g); g.connect(ctx.destination); src.start(0, clip[0], clip[1]);
    VOX.src = src; src.onended = () => { if (VOX.src === src) VOX.src = null; };
    speakPri = pri; speakUntil = now + clip[1] * 1000;
    return;
  }
  if (!window.speechSynthesis) return;
  if (now < speakUntil && pri >= speakPri) speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  const v = voices.find((v) => /en[-_]US/i.test(v.lang) && /male|daniel|alex|fred|google us/i.test(v.name)) || voices.find((v) => /^en/i.test(v.lang));
  if (v) u.voice = v;
  u.rate = 1.12; u.pitch = pri >= 3 ? 0.8 : 0.95; u.volume = 1;
  speechSynthesis.speak(u);
  speakPri = pri; speakUntil = now + 300 + text.length * 70;
}

// ---------------- callouts, GPWS, SOP ----------------
function once(key, fn) { if (!G.calls[key]) { G.calls[key] = 1; fn(); } }
function warnEvery(key, sec, fn) { const t = G.lastWarn[key] || -99; if (G.t - t > sec) { G.lastWarn[key] = G.t; fn(); } }
function logWarn(k) { G.rec.warn[k] = (G.rec.warn[k] || 0) + 1; }

function callouts(d, ils) {
  const s = ac.s, ra = s.ra, baro = d.baroAlt, desc = s.vel[1] < -0.5;
  // radio altitude callouts
  if (!s.wow && desc) {
    for (const [th, w] of [[1000, "One thousand"], [500, "Five hundred"], [100, "One hundred"], [50, "Fifty"], [40, "Forty"], [30, "Thirty"], [20, "Twenty"], [10, "Ten"]])
      if (G.prevRA > th && ra <= th) { say(w, th <= 50 ? 2 : 1); if (th <= 100) G.calls["ra" + th] = 1; }
    if (G.prevBaro > d.mins + 100 && baro <= d.mins + 100) say("Approaching minimums", 1);
    if (G.prevBaro > d.mins && baro <= d.mins) say("Minimums", 2);
  }
  G.prevRA = ra; G.prevBaro = baro;
  if (s.wow || G.mode === "takeoff" && s.ra < 50) { /* fall through for takeoff calls */ }
  // GPWS
  const vs = d.vs;
  if (!s.wow && ra < 2450 && ra > 30) {
    if (-vs > 2200 + ra * 1.2 && ra < 2000) { warnEvery("pullup", 1.6, () => say("Pull up", 3)); logWarn("PULL UP"); }
    else if (-vs > 1500 + ra * 0.9) { warnEvery("sink", 2.2, () => say("Sink rate", 3)); logWarn("SINK RATE"); }
  }
  if (!Avionics.on("ped.taws.GEAR_OVRD") && !s.wow && ra < 500 && ra > 20 && !s.gearDown && s.ias < 190 && desc) { warnEvery("tlg", 2.5, () => say("Too low, gear", 3)); logWarn("TOO LOW GEAR"); }
  else if (!Avionics.on("ped.taws.FLAP_OVRD") && !s.wow && ra < 245 && ra > 20 && s.flapIdx < 2 && desc && s.gearDown) { warnEvery("tlf", 2.5, () => say("Too low, flaps", 3)); logWarn("TOO LOW FLAPS"); }
  if (!Avionics.on("ped.taws.G_S_INHIB") && !s.wow && ils.gsValid && ra < 1000 && ra > 30 && ils.gsDots < -1.3 && desc && G.mode === "approach") { warnEvery("gs", 3, () => say("Glideslope", 2)); logWarn("GLIDESLOPE"); }
  if (!s.wow && Math.abs(d.roll) > 35) { warnEvery("bank", 2.5, () => say("Bank angle", 3)); logWarn("BANK ANGLE"); }
  if (s.shaker) logWarn("STALL WARNING");
  if (s.pusher) logWarn("STICK PUSHER");
  if (s.ias > d.vmax + 3) { warnEvery("clack", 0.12, () => sound.clack()); logWarn("OVERSPEED"); }
  // approach PM calls
  if (G.mode === "approach" && !s.wow) {
    if (ils.gsValid && Math.abs(ils.gsDots) < 2.2) once("gsalive", () => say("Glideslope alive"));
    if (ils.valid && Math.abs(ils.loc) < 2.2) once("localive", () => {});
    const afe = baro - 10;
    if (afe <= 1000 && afe > 600 && desc && !G.rec.gates[1000]) { G.rec.gates[1000] = gate(d, ils); setTimeout(() => say(G.rec.gates[1000].stable ? "Stable" : "Not stable", 1), 900); }
    if (afe <= 500 && afe > 200 && desc && !G.rec.gates[500]) { G.rec.gates[500] = gate(d, ils); }
    if (afe < 1000 && ra > 50) {
      G.rec.below1000 = true;
      if (ils.gsValid) G.rec.maxGs = Math.max(G.rec.maxGs, Math.abs(ils.gsDots));
      if (ils.valid) G.rec.maxLoc = Math.max(G.rec.maxLoc, Math.abs(ils.loc));
      const dv = s.ias - G.vs.vapp; G.rec.spdLo = Math.min(G.rec.spdLo, dv); G.rec.spdHi = Math.max(G.rec.spdHi, dv);
    }
  }
  // takeoff PM calls
  if (G.mode === "takeoff") {
    const v = G.vsTO;
    if (s.wow && G.lever > 0.8 && s.ias > 40) once("thrust", () => say("Thrust set"));
    if (s.wow && s.ias >= 80) once("80", () => say("Eighty knots"));
    if (s.ias >= v.v1 - 2) once("v1", () => say("V one", 2));
    if (s.ias >= v.vr - 1) once("vr", () => say("Rotate", 2));
    if (!s.wow && s.ias >= v.v2) once("v2", () => say("V two"));
    if (!s.wow && s.ra > 40 && d.vs > 300) once("pos", () => say("Positive rate"));
    if (s.wow && G.lever > 0.7 && (s.flapIdx === 0 || s.flapIdx === 3 || s.sb > 0.05 || (G.toBand && (s.trim < G.toBand[0] || s.trim > G.toBand[1])))) warnEvery("ntoc", 2.5, () => say("No takeoff configuration", 3));
  }
  // rollout calls
  if (s.wowMain && s.mainTime > 0.3 && G.rec.td) {
    if (s.gsp > 0.9) once("splr", () => say("Spoilers deployed"));
    if (s.rev[0] > 0.95 && s.rev[1] > 0.95) once("rev", () => say("Two reversers"));
    if (s.ias < 62 && G.revDeployed) once("60", () => say("Sixty knots"));
  }
}
function gate(d, ils) {
  const s = ac.s, v = G.vs, c = [];
  const spdOk = s.ias >= v.vapp - 5 && s.ias <= v.vapp + 10;
  c.push(["Speed " + Math.round(s.ias) + " (Vapp " + v.vapp + ")", spdOk]);
  c.push(["Gear down", s.gearDown && s.gear > 0.98]);
  c.push(["Flaps 30", s.flapIdx === 3 && s.flapDeg > 29]);
  c.push(["Sink " + Math.round(-d.vs) + " fpm", -d.vs <= 1000]);
  c.push(["On glideslope (" + (ils.gsValid ? ils.gsDots.toFixed(1) : "–") + " dot)", ils.gsValid && Math.abs(ils.gsDots) <= 1]);
  c.push(["On localizer (" + (ils.valid ? ils.loc.toFixed(1) : "–") + " dot)", ils.valid && Math.abs(ils.loc) <= 1]);
  c.push(["Thrust spooled", (s.n1[0] + s.n1[1]) / 2 > 40]);
  c.push(["Speed brake stowed", s.sb < 0.05]);
  return { items: c, stable: c.every((x) => x[1]) };
}
function sopHints(d, ils) {
  const s = ac.s, v = G.vs;
  if (s.crashed) return "";
  if (G.mode === "takeoff") {
    if (s.wow && s.ias < 5 && G.lever < 0.5) return s.parking ? "Before takeoff: flaps 16 · trim in green · thrust to TO/GA" : "Thrust levers to TO/GA (or TOGA for A/T)";
    if (s.wow) return s.ias < G.vsTO.vr ? "V1 " + G.vsTO.v1 + " · Rotate at " + G.vsTO.vr : "Rotate to 10–12° nose up";
    if (s.gearDown && s.ra > 35 && d.vs > 300) return "Positive rate: gear up";
    if (s.flapIdx > 0 && s.ra > 400) return "Accelerate, flaps up on schedule (VFTO " + G.vsTO.vfto + ")";
    return "Climb, then fly a circuit back to 28L";
  }
  if (s.wow) {
    if (!G.rec.td) return "";
    const gs = Math.hypot(s.vel[0], s.vel[2]) / KT;
    if (gs > 70) return "Reverse thrust (hold REV) · brakes as needed · track centerline";
    if (gs > 25) return "Reverse idle by 60 kt · keep braking";
    return gs > 3 ? "Slow to taxi speed" : "Stopped";
  }
  if (Avionics.st.vert === "GA") return "Go-around: pitch 10°, positive rate → gear up, flaps 16";
  if (s.ra < 60) return "Thrust idle · flare ~2–3° · hold centerline";
  if (s.ra < 200) return "Continue: Vapp " + v.vapp + " · on glidepath";
  if (s.flapIdx < 2 && ils.distThr < 9) return "Slow below 210 · flaps 16";
  if (!s.gearDown && (ils.gsValid && ils.gsDots > -2.2 || ils.distThr < 7)) return "Glideslope alive: gear down";
  if (!G.ldg && s.gearDown) return "Landing lights on";
  if (s.gearDown && s.flapIdx < 3) return "Below 185: flaps 30, then slow to Vapp " + v.vapp;
  if (s.ias > v.vapp + 12) return "Reduce to Vapp " + v.vapp + (G.at.on ? "" : " (A/T helps)");
  if (s.sb > 0.05 && ils.distThr < 6) return "Speed brake: stow it";
  if (Avionics.st.vert === "ALT" && ils.gsValid && Avionics.st.vertArmed.includes("GS")) return "Hold 3000 ft, intercept glideslope from below";
  return "Stabilized by 1000 ft · fly the FD / PAPI (2 white, 2 red)";
}
function sopCard(d) {
  const s = ac.s, v = G.vs;
  const row = (k, ok, val) => `<div><span>${k}</span><span class="${ok ? "ok" : "no"}">${val}</span></div>`;
  if (G.mode === "takeoff") {
    const tb = G.toBand;
    $("sop").innerHTML = "<b>Before takeoff</b>" + row("Flaps", s.flapIdx === 1 || s.flapIdx === 2, s.flapIdx ? AC.flaps[s.flapIdx].deg : "UP") + row("Stab trim", tb && s.trim >= tb[0] && s.trim <= tb[1], "green band")
      + row("Spoilers", s.sb < 0.05, s.sb < 0.05 ? "RET" : "EXT") + row("V1 / VR / V2", true, `${G.vsTO.v1}/${G.vsTO.vr}/${G.vsTO.v2}`) + row("Lights", G.ldg, G.ldg ? "ON" : "OFF");
    return;
  }
  $("sop").innerHTML = "<b>Landing checklist</b>" + row("Gear", s.gearDown && s.gear > 0.98, s.gear > 0.98 ? "DOWN 3 GRN" : s.gearDown ? "TRANSIT" : "UP")
    + row("Flaps", s.flapIdx === 3, AC.flaps[s.flapIdx].deg) + row("Ground spoilers", s.gsArmed, s.gsArmed ? "ARMED" : "OFF") + row("Speed brake", s.sb < 0.05, s.sb < 0.05 ? "RET" : "EXT")
    + row("Landing lights", G.ldg, G.ldg ? "ON" : "OFF") + row("Vref / Vapp", true, v.vref + " / " + v.vapp) + row("Minimums", true, "213 ft baro");
}
function casList(d) {
  const s = ac.s, out = [];
  if (s.crashed) out.push({ t: "CRASH", c: "r" });
  if (s.shaker || s.stalled) out.push({ t: "STALL", c: "r" });
  if (s.ias > d.vmax + 3) out.push({ t: "OVERSPEED", c: "r" });
  if (!s.wow && s.ra < 800 && s.gear < 0.98 && (s.flapIdx >= 2 || G.lever < 0.15)) out.push({ t: "CONFIG GEAR", c: "r" });
  if (s.wow && G.mode === "takeoff" && G.lever > 0.6 && (s.flapIdx === 0 || s.flapIdx === 3 || s.sb > 0.05 || (G.toBand && (s.trim < G.toBand[0] || s.trim > G.toBand[1])))) out.push({ t: "NO TAKEOFF CONFIG", c: "r" });
  if (s.flapDeg > 1 && s.ias > AC.flaps[s.flapIdx].vfe + 4) out.push({ t: "FLAPS OVERSPEED", c: "a" });
  if (s.gear > 0.02 && s.ias > AC.vle + 3) out.push({ t: "GEAR OVERSPEED", c: "a" });
  if (s.sb > 0.05 && (s.ra < 1000 || G.lever > 0.7) && !s.wow) out.push({ t: "SPOILERS", c: "a" });
  if (G.ab && G.ab.on) out.push({ t: "AUTOBRAKE", c: "g" });
  if (G.t - G.at.offT < 6) out.push({ t: "AUTOTHROTTLE OFF", c: "a" });
  if (s.parking) out.push({ t: "PARKING BRAKE ON", c: s.wow && G.lever > 0.3 ? "a" : "c" });
  if (s.rev[0] > 0.05) out.push({ t: s.rev[0] > 0.95 ? "L-R REV DEPLOYED" : "L-R REV UNLOCKED", c: s.rev[0] > 0.95 ? "g" : "a" });
  if (s.gsp > 0.5) out.push({ t: "GROUND SPOILERS", c: "g" });
  if (s.fuel < 1500 * LB) out.push({ t: "FUEL LO", c: "a" });
  return out;
}

// ---------------- scoring ----------------
function onEvents() {
  const s = ac.s;
  while (s.events.length > (G.evDone || 0)) {
    const e = s.events[G.evDone || 0]; G.evDone = (G.evDone || 0) + 1;
    if (e.type === "touchdown") {
      const r = Wd.toRw(e.pos[0], e.pos[2]);
      const trk = Math.atan2(e.vel[0], -e.vel[2]) * R2D;
      G.rec.td = { sink: e.sink, ias: e.ias, a: r[0], l: r[1], pitch: e.pitch, roll: e.roll, crab: angDiff(e.hdg, trk), rwy: e.rwy, surface: e.surface, vref: G.vs.vref, t: s.t };
      G.rec.tdG = 1;
      sound.thump(0.3 + Math.min(1.2, e.sink / 400));
      G.shake = Math.min(1.5, 0.3 + e.sink / 500);
      if (navigator.vibrate) try { navigator.vibrate(Math.min(200, 30 + e.sink / 4)); } catch (er) {}
      if (G.mode === "takeoff") G.mode = "approach";
    } else if (e.type === "tailstrike") { G.rec.tailstrike = true; logWarn("TAIL STRIKE"); }
    else if (e.type === "wingstrike") { logWarn("WINGTIP STRIKE"); }
    else if (e.type === "nosefirst") { G.rec.nosefirst = true; }
    else if (e.type === "overstress") { logWarn("OVERSTRESS"); }
    else if (e.type === "crash") { G.rec.crash = e.reason; sound.thump(2); if (navigator.vibrate) try { navigator.vibrate([200, 80, 300]); } catch (er) {} }
  }
}
function score() {
  const R = G.rec, v = G.vs, lines = [];
  let pts = 0;
  const td = R.td;
  const H = (t) => lines.push({ h: t });
  const L = (k, val, cls) => lines.push({ k, val, cls });
  if (R.crash) return { grade: "X", title: R.crash, sub: "Aircraft destroyed", lines: crashLines() };
  // approach
  H("Approach");
  let ap = 0;
  for (const g of [1000, 500]) {
    const gt = R.gates[g];
    if (!gt) { L(g + " ft gate", "not flown", "meh"); continue; }
    const fails = gt.items.filter((x) => !x[1]);
    L(g + " ft gate", gt.stable ? "stable" : "unstable: " + fails.map((f) => f[0].split(" (")[0]).join(", "), gt.stable ? "good" : "bad");
    ap += g === 1000 ? Math.max(0, 15 - fails.length * 4) : Math.max(0, 10 - fails.length * 4);
  }
  if (R.below1000) {
    const gsP = R.maxGs < 0.5 ? 5 : R.maxGs < 1 ? 3 : 0, lcP = R.maxLoc < 0.5 ? 5 : R.maxLoc < 1 ? 3 : 0; ap += gsP + lcP;
    L("Max glideslope deviation", R.maxGs.toFixed(1) + " dot", R.maxGs < 0.5 ? "good" : R.maxGs < 1 ? "meh" : "bad");
    L("Max localizer deviation", R.maxLoc.toFixed(1) + " dot", R.maxLoc < 0.5 ? "good" : R.maxLoc < 1 ? "meh" : "bad");
    L("Speed vs Vapp below 1000 ft", (R.spdLo >= 0 ? "+" : "") + Math.round(R.spdLo) + " / +" + Math.round(R.spdHi) + " kt", R.spdLo > -5 && R.spdHi < 10 ? "good" : "meh");
  }
  pts += ap;
  // touchdown
  H("Touchdown");
  if (td) {
    const sink = td.sink, sinkP = sink < 240 ? 15 : sink < 360 ? 12 : sink < 480 ? 8 : sink < 600 ? 4 : 0;
    L("Sink rate", Math.round(sink) + " fpm · " + (sink < 120 ? "greaser" : sink < 240 ? "smooth" : sink < 360 ? "firm" : sink < 600 ? "hard" : "very hard: inspection"), sink < 360 ? "good" : sink < 600 ? "meh" : "bad");
    const aft = td.a / FT, onRw = td.rwy === "28L";
    const zoneP = !onRw ? 0 : aft >= 800 && aft <= 2000 ? 10 : aft >= 400 && aft <= 3000 ? 5 : 0;
    L("Touchdown point", onRw ? Math.round(aft) + " ft past threshold" : td.rwy ? "runway " + td.rwy + " (not 28L)" : "off the runway", zoneP === 10 ? "good" : zoneP ? "meh" : "bad");
    const cl = Math.abs(td.l / FT), clP = cl < 10 ? 8 : cl < 25 ? 5 : cl < 50 ? 2 : 0;
    L("Centerline", Math.round(cl) + " ft " + (td.l > 0 ? "right" : "left"), cl < 10 ? "good" : cl < 25 ? "meh" : "bad");
    const dv = td.ias - td.vref, spP = dv >= -5 && dv <= 5 ? 6 : dv >= -10 && dv <= 10 ? 3 : 0;
    L("Speed at touchdown", Math.round(td.ias) + " kt (Vref " + td.vref + (dv >= 0 ? " +" : " ") + Math.round(dv) + ")", spP === 6 ? "good" : spP ? "meh" : "bad");
    let atP = 6; if (td.pitch < 1 || td.pitch > 8) atP -= 3; if (Math.abs(td.roll) > 3) atP -= 2; if (Math.abs(td.crab) > 5) atP -= 2;
    L("Pitch / bank / crab", td.pitch.toFixed(1) + "° / " + td.roll.toFixed(1) + "° / " + td.crab.toFixed(0) + "°", atP >= 5 ? "good" : atP >= 3 ? "meh" : "bad");
    if (R.nosefirst) { L("Nose gear first", "yes", "bad"); atP = 0; }
    pts += sinkP + zoneP + clP + spP + Math.max(0, atP);
  } else L("Touchdown", "none", "bad");
  // rollout
  H("Rollout");
  if (td) {
    const ex = R.roll.excursion; L("Stayed on the runway", ex ? "no" : "yes", ex ? "bad" : "good");
    const ml = Math.abs(R.roll.maxLat / FT); L("Max centerline deviation", Math.round(ml) + " ft", ml < 20 ? "good" : ml < 40 ? "meh" : "bad");
    if (R.roll.stopA != null) { const rem = (3469 - R.roll.stopA) / FT; L("Stopped with", Math.round(rem) + " ft remaining", rem > 1500 ? "good" : rem > 0 ? "meh" : "bad"); pts += rem > 0 ? 5 : 0; }
    pts += (ex ? 0 : 10) + (ml < 20 ? 5 : ml < 40 ? 2 : 0);
  }
  // penalties
  const W = Object.keys(R.warn);
  if (W.length) { H("Warnings & SOP"); for (const k of W) L(k, R.warn[k] > 1 && !/selected|retracted|extended/.test(k) ? "triggered" : "yes", "bad"); }
  let pen = 0;
  for (const k of W) pen += /TAIL|WINGTIP|PULL UP|STICK PUSHER/.test(k) ? 25 : /STALL|OVERSTRESS/.test(k) ? 12 : 5;
  if (td && td.sink >= 600) pen += 15;
  if (R.goaround) L("Go-arounds", String(R.goaround), "meh");
  pts = Math.max(0, Math.round(pts - pen));
  const grade = pts >= 90 ? "A" : pts >= 80 ? "B" : pts >= 70 ? "C" : pts >= 60 ? "D" : "F";
  const title = td ? (td.sink < 120 ? "Greaser!" : grade === "A" ? "Textbook" : grade === "B" ? "Nice landing" : grade === "C" ? "Safe, with notes" : "Room to improve") : "No landing";
  return { grade, pts, title, sub: pts + " / 100 points · " + (S.time === "night" ? "night" : S.time === "golden" ? "golden hour" : "day") + (S.weather === "marine" ? ", marine layer" : "") + (S.wind !== "calm" ? ", wind " + WINDS[S.wind].dir + "°/" + WINDS[S.wind].spd + (WINDS[S.wind].gust ? "G" + WINDS[S.wind].gust : "") : ""), lines };
}
function crashLines() {
  const R = G.rec, out = [{ h: "What happened" }];
  if (R.td) out.push({ k: "Touchdown sink", val: Math.round(R.td.sink) + " fpm", cls: "bad" });
  for (const k of Object.keys(R.warn)) out.push({ k, val: "yes", cls: "bad" });
  out.push({ k: "Tip", val: "fly stable at Vapp, ~700 fpm, flare at 30 ft", cls: "" });
  return out;
}
function showReport() {
  const r = score();
  G.paused = true; G.shownReport = true;
  $("rGrade").textContent = r.grade === "X" ? "✕" : r.grade; $("rGrade").className = "grade " + r.grade;
  $("rTitle").textContent = r.title; $("rSub").textContent = r.sub || "";
  const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  $("rRows").innerHTML = r.lines.map((l) => (l.h ? `<h3>${esc(l.h)}</h3>` : `<div><span>${esc(l.k)}</span><span class="${l.cls || ""}">${esc(l.val)}</span></div>`)).join("");
  if (r.grade !== "X") { try { const best = JSON.parse(localStorage.getItem("sfo28l.best") || "0"); if (r.pts > best) { localStorage.setItem("sfo28l.best", JSON.stringify(r.pts)); $("rSub").textContent += " · new personal best"; } } catch (e) {} }
  $("report").hidden = false;
  requestAnimationFrame(drawProfile);
}
function drawProfile() {
  const c = $("prof"), r = c.getBoundingClientRect(), dpr = Math.min(2, devicePixelRatio || 1);
  c.width = r.width * dpr; c.height = r.height * dpr;
  const x = c.getContext("2d"); x.scale(dpr, dpr);
  const W = r.width, H = r.height, tr = G.rec.trace.filter((p) => p.d <= 10.5);
  x.fillStyle = "#0b0f14"; x.fillRect(0, 0, W, H);
  const maxD = Math.max(2, Math.min(10, Math.ceil(Math.max(...tr.map((p) => p.d), 2)))), maxA = Math.max(600, Math.ceil(maxD * 330 / 500) * 500);
  const px = (d) => 36 + (1 - (d + 0.6) / (maxD + 0.6)) * (W - 46), py = (a) => H - 22 - (a / maxA) * (H - 34);
  x.font = "12px Barlow Semi Condensed, sans-serif"; x.fillStyle = "#93a0ab"; x.textAlign = "center";
  for (let d = 0; d <= maxD; d += maxD > 5 ? 2 : 1) { x.fillText(d + " nm", px(d), H - 6); }
  x.textAlign = "left"; x.fillText(maxA + " ft", 2, py(maxA) + 4);
  x.strokeStyle = "#ff55f0"; x.setLineDash([6, 4]); x.lineWidth = 1.5; x.beginPath(); x.moveTo(px(maxD), py((maxD * 1852 + 320) * Math.tan(3 * D2R) / FT)); x.lineTo(px(-0.17), py(0)); x.stroke(); x.setLineDash([]);
  x.fillStyle = "#e6e6e6"; x.fillRect(px(0), py(0) - 1, px(-0.6) - px(0), 3);
  x.strokeStyle = "#3ef07a"; x.lineWidth = 2.2; x.beginPath();
  tr.forEach((p, i) => (i ? x.lineTo(px(p.d), py(p.alt)) : x.moveTo(px(p.d), py(p.alt)))); x.stroke();
  x.fillStyle = "#93a0ab"; x.fillText("Your path vs 3° glideslope (magenta)", 40, 14);
}

// ---------------- UI sync ----------------
function syncButtons() {
  const s = ac.s; if (!s) return;
  $("gearTxt").textContent = s.gearDown ? "DOWN" : "UP";
  const lts = $("gearBtn").querySelectorAll("i"); const st = s.gear > 0.98 ? "g" : s.gear > 0.02 ? "r" : "";
  lts.forEach((i) => (i.className = st));
  $("ldgBtn").classList.toggle("on", G.ldg);
  $("sbBtn").classList.toggle("warn", s.sbCmd > 0);
  $("sbBtn").querySelector("small").textContent = s.sbCmd > 0 ? Math.round(s.sbCmd * 100) + "%" : "BRK";
  $("atBtn").classList.toggle("on", G.at.on);
  $("fdBtn").classList.toggle("on", G.fd);
  $("apBtn").classList.toggle("on", Avionics.st.ap); $("apBtn").classList.toggle("warn", !Avionics.st.ap && Avionics.st.apWarn > 0);
  $("rngBtn").textContent = "Map " + G.range;
  $("sopBtn").classList.toggle("on", G.sopOn);
  $("revBtn").classList.toggle("on", G.revDeployed);
  $("lever").classList.toggle("at", G.at.on);
  $("calBtn").style.display = S.ctl === "tilt" ? "" : "none";
}
let toastT = 0;
function toast(msg) { const t = $("toast"); t.textContent = msg; t.style.opacity = 1; clearTimeout(toastT); toastT = setTimeout(() => (t.style.opacity = 0), 3200); }
// Shift+P: freeze the flight where it is, staying in the cockpit (no menu); Shift+P again, or Resume from the menu, carries on
function toggleHold() {
  if (!G.running || !$("report").hidden) return;
  if (G.paused && !G.hold) return;                 // the menu is up: Resume there
  G.hold = !G.hold; G.paused = G.hold;
  $("holdBanner").hidden = !G.hold;
  if (G.hold) kbCenter();
}
function togglePause() {
  if (!G.running) return;
  if (!$("report").hidden) return;
  if (G.hold) { G.hold = false; $("holdBanner").hidden = true; G.paused = false; }   // from the in-cockpit pause to the menu
  G.paused = !G.paused;
  $("menu").hidden = !G.paused;
  $("flyBtn").textContent = G.paused ? "Resume" : "Fly";
  G.resumable = G.paused;
}

// ---------------- menu ----------------
function buildMenu() {
  document.querySelectorAll(".seg").forEach((seg) => {
    const k = seg.dataset.k;
    const btns = seg.querySelectorAll("button");
    const toggle = btns.length === 1;
    const sync = () => btns.forEach((b) => b.setAttribute("aria-pressed", toggle ? String(!!S[k]) : String(S[k] === b.dataset.v)));
    btns.forEach((b) => b.addEventListener("click", () => { S[k] = toggle ? (S[k] ? "" : "1") : b.dataset.v; save(); sync(); G.resumable = false; $("flyBtn").textContent = "Fly"; vcard(); if (world && (k === "time" || k === "weather")) { world.setEnv(S.time, S.weather); if (cockpit) cockpit.setEnv(world); } if (k === "view") resize(); if (k === "trim" && cockpit) cockpit.setTrim(S.trim); }));
    sync();
  });
  vcard();
}
function vcard() {
  computeVS();
  const v = G.vs, w = WINDS[S.wind];
  $("vcard").innerHTML = [["VREF", v.vref, "flaps 30"], ["VAPP", v.vapp, w.spd ? "+½ HW + gust" : "Vref + 5"], ["VGA", v.vga, "flaps 16"], ["VFE 30", 185, "VLO 200"]]
    .map((r) => `<div><b>${r[1]}</b><span>${r[0]} · ${r[2]}</span></div>`).join("");
}
$("flyBtn").addEventListener("click", async () => {
  sound.init(); decodeVoice();
  if (window.speechSynthesis) try { speechSynthesis.speak(new SpeechSynthesisUtterance("")); } catch (e) {}
  if (S.ctl === "tilt") await askMotion();
  if (isTouch && document.documentElement.requestFullscreen && !document.fullscreenElement) {
    try { await document.documentElement.requestFullscreen({ navigationUI: "hide" }); if (screen.orientation && screen.orientation.lock) await screen.orientation.lock("landscape"); } catch (e) {}
  }
  if (G.resumable) { G.paused = false; $("menu").hidden = true; G.resumable = false; Tilt.calibrate(); return; }
  setTimeout(() => startFlight(S.start), 80);
});
$("againBtn").addEventListener("click", () => startFlight(S.start));
$("toBtn").addEventListener("click", () => startFlight("takeoff"));
$("setBtn").addEventListener("click", () => { $("report").hidden = true; $("menu").hidden = false; G.resumable = false; $("flyBtn").textContent = "Fly"; });
document.addEventListener("visibilitychange", () => { if (document.hidden && G.running && !G.paused) togglePause(); });

// ---------------- layout ----------------
let L = {}, frameDirty = true;
function resize() {
  const W = innerWidth, H = innerHeight;
  const v3 = is3D();
  const ph = v3 ? 0 : Math.round(clamp(H * (H < 520 ? 0.43 : 0.4), 150, 430));
  panelC.style.display = frameC.style.display = v3 ? "none" : "";
  const lw = $("left").offsetWidth, rw = $("right").offsetWidth;
  L = { W, H, ph, vh: H - ph, lw, rw };
  renderer.setSize(W, L.vh);
  frameC.width = W * Math.min(2, devicePixelRatio || 1); frameC.height = L.vh * Math.min(2, devicePixelRatio || 1); frameC.style.width = W + "px"; frameC.style.height = L.vh + "px";
  const pw = W - lw - rw, dpr = Math.min(2, devicePixelRatio || 1);
  panelC.style.left = lw + "px"; panelC.style.width = pw + "px"; panelC.style.height = ph + "px";
  panelC.width = pw * dpr; panelC.height = ph * dpr;
  L.pw = pw; L.dpr = dpr;
  $("lever").style.height = Math.max(150, Math.min(H - 16, v3 ? H * 0.62 : ph + L.vh * 0.45)) + "px";
  $("right").style.alignItems = "flex-end";
  $("lever").parentElement.style.alignItems = "flex-end";
  $("clbDet").style.top = (14 + (1 - 0.88) * (parseFloat($("lever").style.height) - 28)) + "px";
  const aspect = W / L.vh, hfov = aspect > 2.2 ? 74 : 68;
  camera.aspect = aspect;
  L.fovGlass = clamp(2 * Math.atan(Math.tan((hfov * D2R) / 2) / aspect) * R2D, 22, 60);
  if (!v3) camera.fov = L.fovGlass;
  camera.updateProjectionMatrix();
  syncView();
  $("sop").style.left = (lw + 8) + "px";
  frameDirty = true;
}
// view: 3D cockpit looking at the panel, 3D cockpit looking out, or the flat glass panel
function syncView() { const b = $("viewBtn"); if (b) b.textContent = !is3D() ? "View: glass" : G.look === "out" ? "View: out" : "View: panel"; }
function cycleView() {
  if (!is3D()) { S.view = "3d"; G.look = "panel"; }
  else if (G.look !== "out") G.look = "out";
  else { S.view = "glass"; G.look = "panel"; }
  save(); resize();
  document.querySelectorAll('.seg[data-k="view"] button').forEach((b) => b.setAttribute("aria-pressed", String(S.view === b.dataset.v)));
}
window.addEventListener("resize", resize);
window.addEventListener("orientationchange", () => setTimeout(resize, 200));

function drawFrame() {
  const x = frameC.getContext("2d"), dpr = frameC.width / L.W, W = L.W, H = L.vh;
  x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, W, H);
  const tanH = Math.tan((camera.fov * D2R) / 2) * camera.aspect;
  const xAt = (deg) => W / 2 + (Math.tan(deg * D2R) / tanH) * (W / 2);
  const post = (deg, w, lean) => {
    const xc = xAt(deg); if (xc < -40 || xc > W + 40) return;
    const g = x.createLinearGradient(xc - w, 0, xc + w, 0); g.addColorStop(0, "#14171b"); g.addColorStop(0.5, "#2a2f35"); g.addColorStop(1, "#101215");
    x.fillStyle = g; x.beginPath(); x.moveTo(xc - w + lean, 0); x.lineTo(xc + w + lean, 0); x.lineTo(xc + w * 1.4, H); x.lineTo(xc - w * 1.4, H); x.closePath(); x.fill();
  };
  post(36, Math.max(5, W * 0.008), W * 0.03);        // centre post and the captain's window post, where the deck model has them
  post(-29, Math.max(10, W * 0.018), W * 0.012);
  // top frame
  const g = x.createLinearGradient(0, 0, 0, H * 0.09); g.addColorStop(0, "#0e1013"); g.addColorStop(1, "rgba(30,34,39,0)");
  x.fillStyle = g; x.fillRect(0, 0, W, H * 0.09);
  // glareshield
  const gh = Math.max(14, H * 0.07);
  x.fillStyle = "#15181c"; x.beginPath(); x.moveTo(0, H); x.lineTo(0, H - gh * 0.6); x.quadraticCurveTo(W / 2, H - gh * 1.5, W, H - gh * 0.6); x.lineTo(W, H); x.closePath(); x.fill();
  x.strokeStyle = "rgba(255,255,255,0.06)"; x.lineWidth = 1; x.beginPath(); x.moveTo(0, H - gh * 0.6); x.quadraticCurveTo(W / 2, H - gh * 1.5, W, H - gh * 0.6); x.stroke();
  frameDirty = false;
}

// ---------------- main loop ----------------
const qLookC = new THREE.Quaternion();
const qT = new THREE.Quaternion(), qLook = new THREE.Quaternion(), eLook = new THREE.Euler(0, 0, 0, "YXZ");
let last = performance.now(), acc = 0, frameN = 0, panelData = null;
function frame(now, manual) {
  if (!manual) requestAnimationFrame(frame);
  let dt = Math.max(0, Math.min(0.05, (now - last) / 1000)); last = Math.max(last, now);
  if (!world) return;
  const s = ac.s;
  if (G.running && !G.paused && s && !s.crashed) {
    const ctl = gatherControls(dt);
    G.ctl = ctl;
    kbYokeDot();
    G.ias0 = s.ias;
    // autoflight: modes + control laws, then the AP (if on) replaces the pitch / roll stick
    { const ep = FDM.euler(s.q), ip = ilsData(); Avionics.update(dt, { ac, G, ils: ip, e: ep, trk: trackTrue(), alt: Avionics.indicated(s.pos[1] / FT), pilot: G.pilotIn, cas: G.cas || [], Wd, vr: G.vsTO ? G.vsTO.vr : 120 }); }
    if (Avionics.out.ap) { ctl.pitch = Avionics.out.pitch; ctl.roll = Avionics.out.roll; ctl.hands = false; ctl.trimLaw = "integrate"; }
    autothrottle(dt);
    ctl.lever = G.lever;
    // gusts
    const w = G.wind; if (w.gust) { G.gust.timer -= dt; if (G.gust.timer <= 0) { G.gust.target = Math.random() < 0.5 ? Math.random() : 0; G.gust.timer = 2 + Math.random() * 5; } G.gust.v += (G.gust.target - G.gust.v) * Math.min(1, dt * 0.9); }
    if (ctl.lever > 0.3 && s.parking && s.wow && G.mode === "takeoff") s.parking = false;
    acc += dt;
    const h = 1 / 240;
    while (acc >= h) { ac.step(h, ctl); acc -= h; if (s.crashed) break; }
    G.t += dt;
    onEvents();
    if (G.rec.td && s.t - G.rec.td.t < 0.6) G.rec.tdG = Math.max(G.rec.tdG, s.nz);
    // rollout tracking
    if (G.rec.td && s.wow) {
      const r = Wd.toRw(s.pos[0], s.pos[2]), gs = Math.hypot(s.vel[0], s.vel[2]) / KT;
      if (r[0] > 0 && r[0] < 3469) G.rec.roll.maxLat = Math.max(Math.abs(G.rec.roll.maxLat), Math.abs(r[1])) * Math.sign(r[1] || 1);
      if (s.groundType !== "runway" && gs > 15) G.rec.roll.excursion = true;
      if (gs < 3) { G.stopT += dt; if (G.rec.roll.stopA == null) G.rec.roll.stopA = r[0]; } else G.stopT = 0;
      if (G.stopT > 1.5 && !G.shownReport && G.mode === "approach") showReport();
    }
    if (!s.wow && G.rec.td && s.airTime > 3 && G.mode === "approach" && s.ra > 50) { G.rec = Object.assign(newRecord(), { goaround: G.rec.goaround + 1, trace: G.rec.trace }); G.calls = {}; }
  }
  if (s && s.crashed && !G.shownReport) { G.reportT += dt; if (G.reportT > 1.8) showReport(); }
  // the scenery is lit in linear light and goes through the same filmic output as the flight deck
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.outputEncoding = THREE.sRGBEncoding; renderer.toneMappingExposure = world ? world.exposure : 1;
  if (!s) { renderer.render(scene, camera); return; }
  // instruments
  const e = FDM.euler(s.q), ils = ilsData();
  const gsKt = Math.hypot(s.vel[0], s.vel[2]) / KT;
  G.vsF += ((s.vel[1] / FT) * 60 - G.vsF) * Math.min(1, dt * 3);
  G.iasTrend += (((s.ias - (G.iasPrev || s.ias)) / Math.max(dt, 1e-3)) * 10 - G.iasTrend) * Math.min(1, dt * 1.5); G.iasPrev = s.ias;
  const fcfg = FDM.flapCfg(s.flapDeg);
  const vss = Math.sqrt((2 * s.mass * FDM.G) / (1.225 * AC.S * fcfg.CLss)) / KT;
  const vmax = Math.min(AC.vmo, s.flapDeg > 0.5 ? AC.flaps[Math.max(1, AC.flaps.findIndex((f) => f.deg >= s.flapDeg - 0.5))].vfe : 999, s.gear > 0.02 ? AC.vle : 999);
  const baroAlt = Avionics.indicated(s.pos[1] / FT);
  if (!(G.running && !G.paused && !s.crashed)) Avionics.update(0, { ac, G, ils, e, trk: trackTrue(), alt: baroAlt, pilot: { pitch: 0, roll: 0 }, cas: G.cas || [], Wd, vr: G.vsTO ? G.vsTO.vr : 120 });
  const AV = Avionics.st;
  const hdgMag = (((e.hdg * R2D - Wd.MAG_VAR) % 360) + 360) % 360, trkT = trackTrue();
  const d = {
    pitch: e.pitch * R2D, roll: e.roll * R2D, hdg: hdgMag, trk: (trkT - Wd.MAG_VAR + 360) % 360, crs: 284, ias: s.ias, iasTrend: G.iasTrend, mach: s.mach,
    baroAlt, vs: G.vsF, ra: Math.max(0, s.ra), ny: s.ny, mins: AV.mins, fieldElev: 10, selAlt: AV.sel.alt, sel: AV.sel, hdgBug: AV.sel.hdg, vsSel: AV.vert === "VS" ? AV.sel.vs : undefined, baro: AV.baro, baroStd: AV.baroStd, radio: AV.radio, blink: (G.t * 2) % 1 < 0.5,
    minsAlert: !s.wow && baroAlt < 213 && baroAlt > 60 && G.mode === "approach",
    vss: s.wow ? 0 : vss, vamber: vss * 1.08, vmax,
    bugs: G.mode === "takeoff" && G.vsTO ? { mode: "to", v1: G.vsTO.v1, vr: G.vsTO.vr, v2: G.vsTO.v2, vfto: G.vsTO.vfto, sel: Avionics.spdTarget(s) } : { vref: G.vs.vref, vapp: G.vs.vapp, sel: Avionics.spdTarget(s) },
    ils: { valid: ils.valid, gsValid: ils.gsValid, loc: ils.loc, gs: ils.gsDots, dme: ils.dme },
    fpv: gsKt > 30 ? { x: clamp(angDiff(trkT, e.hdg * R2D), -12, 12), y: Math.atan2(s.vel[1], Math.max(1, Math.hypot(s.vel[0], s.vel[2]))) * R2D } : null,
  };
  d.fd = { on: Avionics.out.fd.on, p: Avionics.out.fd.p, r: Avionics.out.fd.r };
  d.fma = { at: G.at.on ? G.at.mode : "", atColor: G.at.on ? "#3ef07a" : "#ffbf1f", lat: G.fd || AV.ap ? AV.lat : "", latArmed: G.fd || AV.ap ? AV.latArmed : "", vert: G.fd || AV.ap ? AV.vert : "", vertArmed: G.fd || AV.ap ? AV.vertArmed : "",
    ap: AV.ap, yd: AV.yd, apWarn: AV.apWarn, right: S.autoTrim ? "AUTOTRIM" : "", rightColor: "#36dcff" };
  if (G.t - G.at.offT < 6 && !G.at.on) d.fma.at = d.blink ? "A/T" : "";
  d.nd = { x: s.pos[0], z: s.pos[2], hdgTrue: e.hdg * R2D, trkTrue: trkT, hdgMag, range: AV.range, hdgBug: AV.sel.hdg, half: AV.half, map: AV.ndMap, gs: gsKt, tas: s.tas / KT, windDir: G.wind.dir, windSpd: G.wind.spd + (G.wind.gust ? (G.wind.gust - G.wind.spd) * G.gust.v : 0),
    distThr: ils.distThr + (ils.a > 0 ? 0 : 0), altAfe: baroAlt - 10, hist: G.hist };
  d.eicas = { n1: s.n1, n1cmd: [0, 1].map((i) => (s.rev[i] > 0.9 ? 0 : 29 + G.lever * (AC.n1Max - 29))), ff: [s.ff / 2, s.ff / 2], fuel: s.fuel / LB, gw: s.mass / LB, flapDeg: s.flapDeg, flapIdxDeg: AC.flaps[s.flapIdx].deg,
    flapMoving: Math.abs(s.flapDeg - AC.flaps[s.flapIdx].deg) > 0.2, gear: s.gear, trim: s.trim, toBand: G.mode === "takeoff" ? G.toBand : null, sb: s.sb, gsp: s.gsp, gsArmed: s.gsArmed, sbWarn: s.ra < 1000, rev: s.rev, cas: casList(d), autoTrim: !!S.autoTrim };
  G.cas = d.eicas.cas;
  panelData = d;
  if (G.running && !G.paused) {
    callouts(d, ils);
    // trace
    G.traceT = (G.traceT || 0) + dt;
    if (G.traceT > 0.5) { G.traceT = 0; if (ils.a < 200 && ils.distThr < 12) { const p = { d: ils.distThr, alt: baroAlt - 10 }; G.rec.trace.push(p); G.hist.push([p.d, p.alt]); if (G.hist.length > 400) G.hist.shift(); } }
    $("prompt").textContent = sopHints(d, ils);
    if (G.sopOn && frameN % 15 === 0) sopCard(d);
    if (frameN % 20 === 0) syncButtons();
  }
  sound.update(s);
  // camera
  const eye = FDM.qrot(s.q, AC.eye);
  camera.position.set(s.pos[0] + eye[0], s.pos[1] + eye[1], s.pos[2] + eye[2]);
  qT.set(s.q[1], s.q[2], s.q[3], s.q[0]);
  if (Drag.id === null || Drag.kind !== "look") { G.head.yaw *= 1 - Math.min(1, dt * 2.5); G.head.pitch *= 1 - Math.min(1, dt * 2.5); }
  G.shake = Math.max(0, (G.shake || 0) - dt * 3);
  const gsm = Math.hypot(s.vel[0], s.vel[2]);
  const rumble = (s.wow ? Math.min(1, gsm / 60) * 0.12 : 0) + s.buffet * 0.35 + G.shake * 0.8 + (s.stalled ? 0.4 : 0);
  const rn = () => (Math.random() - 0.5) * rumble * D2R;
  const v3 = is3D();
  const pT = v3 ? (G.look === "out" ? -2 : -12) : -5;
  const fT = v3 ? Math.min(G.look === "out" ? 38 : 50, 2 * Math.atan(Math.tan(48 * D2R) / camera.aspect) * R2D) : L.fovGlass;
  const kk = Math.min(1, dt * 5);
  G.camPitch = G.camPitch === undefined ? pT : G.camPitch + (pT - G.camPitch) * kk;
  const nf = G.camFov === undefined || !G.camFovInit ? fT : G.camFov + (fT - G.camFov) * kk; G.camFovInit = true;
  if (Math.abs(nf - camera.fov) > 0.01) { camera.fov = nf; camera.updateProjectionMatrix(); }
  G.camFov = nf;
  // head moves with load factor (bounces on touchdown)
  G.headY = (G.headY || 0) + ((-clamp((s.nz || 1) - 1, -1.5, 2.5) * 0.014) - (G.headY || 0)) * Math.min(1, dt * 9);
  const headOff = [0, G.headY + (v3 ? EYE_UP : 0), 0], hw = FDM.qrot(s.q, headOff);
  camera.position.x += hw[0]; camera.position.y += hw[1]; camera.position.z += hw[2];
  eLook.set((G.camPitch + G.head.pitch) * D2R + rn(), G.head.yaw * D2R + rn(), rn());
  qLook.setFromEuler(eLook);
  camera.quaternion.copy(qT).multiply(qLook);
  if (s.shaker && navigator.vibrate && navigator.userActivation && navigator.userActivation.hasBeenActive && frameN % 12 === 0) try { navigator.vibrate(60); } catch (er) {}
  // world
  const fwd = FDM.qrot(s.q, [0, -0.06, -1]);
  world.update(dt, camera, { pos: new THREE.Vector3(s.pos[0] + fwd[0] * 14, s.pos[1] - 1.5, s.pos[2] + fwd[2] * 14), fwd: new THREE.Vector3(s.pos[0] + fwd[0] * 300, s.pos[1] + fwd[1] * 300 - 4, s.pos[2] + fwd[2] * 300) }, G.ldg);
  renderer.render(scene, camera);
  frameN++;
  if (v3) {
    const cas = d.eicas.cas || [];
    const ctl = G.ctl || { pitch: 0, roll: 0 };
    cockpit.update(dt, {
      q: s.q, d, t: G.t, lightDir: world.lightDir, sunI: world.sun.intensity, sunColor: world.sun.color, skyScale: world.sun.intensity / Math.max(0.01, world.P.sunI),
      pitch: ctl.pitch || 0, roll: ctl.roll || 0, lever: G.lever, rev: G.revDeployed, flapIdx: s.flapIdx, sb: s.sb, gear: s.gear, gearDown: s.gearDown,
      warn: AV.warnLamp, caution: AV.cautionLamp, av: AV,
      fcp: Object.assign({}, AV, { spd: AV.sel.spd, hdg: AV.sel.hdg, alt: AV.sel.alt, crs: AV.sel.crs, vs: AV.sel.vs, st: AV,
        on: { at: G.at.on, nav: AV.nav, apr: AV.appr, hdg: AV.lat === "HDG", fd: G.fd, alt: AV.vert === "ALT" || AV.vert === "ALTS" || AV.vert === "VALT", ap: AV.ap, yd: AV.yd, vs: AV.vert === "VS", flc: AV.vert === "FLC" || AV.vert === "VFLC", vnav: AV.vnav, bank: AV.bank } }),
    });
    cockpit.setView(camera.fov, camera.aspect);
    cockpit.render(qLookC.copy(qLook), headOff);
  } else if (frameDirty) drawFrame();
  // flat glass panel at ~30 Hz on touch devices
  if (!v3 && (!isTouch || frameN % 2 === 0)) {
    const x = panelC.getContext("2d"); x.setTransform(L.dpr, 0, 0, L.dpr, 0, 0);
    Panel.draw(x, L.pw, L.ph, d, { WORLD: Wd, terrain: true });
  }
  // lever knob
  const lv = $("lever"), lh = lv.clientHeight, kn = $("knob");
  kn.style.top = (14 + (1 - G.lever) * (lh - 28)) + "px";
  kn.textContent = G.revDeployed ? "REV" : Math.round(((s.n1[0] + s.n1[1]) / 2)) + "%";
}

// ---------------- boot ----------------
Avionics.bind({
  flaps, toggleGear, speedbrake, setLever, getLever: () => G.lever, toast, apDisc: (long) => sound.apDisc(long), kbCenter,
  sbStep: (dir) => { const s = ac.s; if (!s) return; s.sbCmd = clamp(Math.round((s.sbCmd + dir * 0.5) * 2) / 2, 0, 1); sound.click(); syncButtons(); },
});
function boot() {
  const steps = [
    () => { $("loadTxt").textContent = "Loading the terrain and aerial photos…"; return Promise.all([Wd.loadTerrain("terrain.png"), Wd.loadImagery("ortho_far.jpg", "ortho_near.jpg", "lights.png"), Wd.loadAirport("airport.json").then(() => Ground.load(isTouch)), Wd.loadSkyline("skyline.json"), window.AirportOSM ? Jets.load("airliners.gltf.json") : false]); },
    () => { $("loadTxt").textContent = "Building the Bay…"; },
    () => { world = new World(scene, (t) => ($("loadTxt").textContent = "Building " + t + "…")); world.setEnv(S.time, S.weather); },
    () => { $("loadTxt").textContent = "Building the flight deck…"; },
    () => { cockpit = new Cockpit(renderer, { mobile: isTouch }); cockpit.setEnv(world); cockpit.setTrim(S.trim); $("loadTxt").textContent = "Loading the flight deck model…"; },
    () => cockpit.loadModel("cockpit.gltf.json", "cockpit_ao.jpg"),
    () => { buildMenu(); resize(); computeVS(); startFlight(S.start); G.paused = true; G.running = true; $("menu").hidden = false; $("loading").style.display = "none"; },
  ];
  let i = 0; const next = () => { const r = steps[i++](), go = () => { if (i < steps.length) setTimeout(next, 30); }; if (r && r.then) r.then(go, go); else go(); };
  next();
  requestAnimationFrame(frame);
}
window.__sim = { G, ac, S, kb: KBA, renderer, camera, scene, VOX, say, sound, get world() { return world; }, get cockpit() { return cockpit; }, get panelData() { return panelData; }, get L() { return L; }, tick(n, dtms) { let t = last; for (let i = 0; i < n; i++) { t += dtms || 16.7; frame(t, true); } } };
boot();
})();
