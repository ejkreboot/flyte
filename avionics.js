/*
 * Avionics: flight control panel (FCP) selections, flight director + autopilot modes and control laws,
 * radios (RTU), display controls (DCP), and the generic switch states of the 3D flight deck.
 * Loaded before cockpit.js and main.js. API and state: see CONTROLS.md section 2.
 *
 * The control laws are pure-ish: Avionics.update(dt, sim) reads sim = { ac, G, ils, e, trk, alt, pilot, cas, vr, Wd }
 * and writes Avionics.out = { fd:{on,p,r}, ap, pitch, roll, trimRate, ... } (stick commands when the AP is on).
 * The same code runs under Node (see the harness), so nothing here touches the DOM.
 */
(function (root) {
"use strict";
const D2R = Math.PI / 180, R2D = 180 / Math.PI, FT = 0.3048;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const wrap360 = (x) => ((x % 360) + 360) % 360;
const angDiff = (a, b) => wrap360(a - b + 180) - 180;
const r3 = (x) => Math.round(x * 1000) / 1000;
const ILS_FREQ = 109.55, RANGES = [2, 5, 10, 20, 40];

// ---------------- state ----------------
const st = {
  sel: { spd: 180, mach: false, machV: 0.6, hdg: 284, alt: 3000, vs: 0, crs: 284 },
  ap: false, yd: true, fd: true, bank: false, cpl: 0, nav: false, appr: false, vnav: false,
  lat: "ROLL", latArmed: "", vert: "PIT", vertArmed: "", apWarn: 0,
  baro: 29.92, baroStd: false, mins: 213,
  range: 10, ndMap: true, half: false, navSrc: "NAV",
  radio: {
    com1: { act: 120.5, sby: 118.85 }, com2: { act: 121.8, sby: 119.1 }, nav1: { act: ILS_FREQ, sby: 108.9 }, nav2: { act: 110.3, sby: 108.1 },
    adf: { act: 350.0, sby: 350.0 }, atc: { code: "2346", mode: "TA/RA" }, page: 1, line: 0, ident: 0,
  },
  sw: {}, pos: {}, guard: {},
  trim: { ail: 0, rud: 0, rate: 0, chOk: true },
  warnLamp: false, cautionLamp: false,
};
// internal state (not part of the contract)
const I = {
  gsArm: false, altsArm: false, altCnl: false, altHold: 3000, pitchRef: 0, rollTrk: 0, hdgRef: 0, flcI: 0, acc: 0, lastIas: null,
  locPrev: 99, locLoss: 0, gsLoss: 0, ovrT: 0, engT: 0, sp: 0, sr: 0, ip: 0, capV: 1000, rock: {}, guardT: {}, acked: new Set(),
  ldgG: null, ldgSw: null, parkS: null, parkW: null, fdPrev: true, lastAlt: 3000, land: 0,
};
let defs = {}, hooks = {}, lastSim = null, lastK = null;
const out = { fd: { on: false, p: 0, r: 0 }, ap: false, pitch: 0, roll: 0, trimRate: 0, ailBias: 0, rudBias: 0, bankCmd: 0, pitchErr: 0 };

// controls the sim relies on even if the model export lacks them
const KNOWN = {
  "pnl.autobrake": { k: "sel", ticks: ["OFF", "LO", "MED", "HI"], def: 0, t: "AUTOBRAKE", g: "MAIN PANEL" },
  "ped.park": { k: "lever", def: 0, t: "PARK BRAKE", g: "PEDESTAL" },
  "ped.trim.CH_1": { k: "pb", def: 1, t: "CH 1", g: "TRIM" }, "ped.trim.CH_2": { k: "pb", def: 1, t: "CH 2", g: "TRIM" },
  "ped.trim.RUD": { k: "sel", ticks: ["NL", "0", "NR"], def: 1, t: "RUD", g: "TRIM" },
  "ovh.EXTERIOR_LIGHTS.LDG_L": { k: "tog", def: 0, t: "LDG L", g: "EXTERIOR LIGHTS" }, "ovh.EXTERIOR_LIGHTS.LDG_N": { k: "tog", def: 0, t: "LDG N", g: "EXTERIOR LIGHTS" },
  "ovh.EXTERIOR_LIGHTS.LDG_R": { k: "tog", def: 0, t: "LDG R", g: "EXTERIOR LIGHTS" }, "ovh.EXTERIOR_LIGHTS.TAXI": { k: "tog", def: 0, t: "TAXI", g: "EXTERIOR LIGHTS" },
  "ovh.STALL_PROTECTION.PUSHER": { k: "pb", def: 1, t: "PUSHER", g: "STALL PROTECTION" },
  "ped.taws.G_S_INHIB": { k: "pb", def: 0, t: "G/S INHIB", g: "TAWS" }, "ped.taws.FLAP_OVRD": { k: "pb", def: 0, t: "FLAP OVRD", g: "TAWS" },
  "ped.taws.GEAR_OVRD": { k: "pb", def: 0, t: "GEAR OVRD", g: "TAWS" },
};
const LDG = ["ovh.EXTERIOR_LIGHTS.LDG_L", "ovh.EXTERIOR_LIGHTS.LDG_N", "ovh.EXTERIOR_LIGHTS.LDG_R"];
const defOf = (id) => defs[id] || KNOWN[id] || null;
const sw = (id) => { const v = st.sw[id]; if (v !== undefined) return v; const d = defOf(id); return d && d.def !== undefined ? d.def : 0; };
const swOff = (id) => sw(id) !== (defOf(id) ? defOf(id).def || 0 : 0);   // a "normally on" switch that has been operated

// ---------------- kinematics for the laws ----------------
function kin(sim) {
  const s = sim.ac.s, e = sim.e, v = s.vel, gs = Math.hypot(v[0], v[2]);
  const MV = sim.Wd ? sim.Wd.MAG_VAR : 13.8;
  return {
    s, pitch: e.pitch * R2D, roll: e.roll * R2D, hdgMag: wrap360(e.hdg * R2D - MV), hdgTrue: e.hdg * R2D,
    trk: sim.trk !== undefined ? sim.trk : wrap360(Math.atan2(v[0], -v[2]) * R2D), gs, vsm: v[1], vsF: (v[1] / FT) * 60,
    fpa: Math.atan2(v[1], Math.max(gs, 1)) * R2D, alt: sim.alt !== undefined ? sim.alt : s.pos[1] / FT, MV,
    rwy: sim.Wd ? sim.Wd.RWY_HDG : 297.86,
  };
}

function spdTarget(s) { return st.sel.mach ? (s && s.mach > 0.05 ? st.sel.machV * (s.ias / s.mach) : st.sel.spd) : st.sel.spd; }

// ---------------- mode helpers ----------------
const isFlc = (v) => v === "FLC" || v === "VFLC";
const flcGains = { Ks: 0.22, Ki: 0.035, Ka: 3.0 };
function flcInit(k) {
  if (!k) return;
  const e = k.s.ias - spdTarget(k.s);
  I.flcI = clamp(k.fpa - flcGains.Ks * (e + flcGains.Ka * I.acc), -10, 12);
}
function setVert(v) {
  st.vert = v; I.altCnl = false;
  if (v === "PIT" && lastK) I.pitchRef = Math.round(lastK.pitch * 2) / 2;
  if (isFlc(v)) flcInit(lastK);
  if (v === "ALT" && lastK) I.altHold = Math.round(lastK.alt);
  if (v !== "GS") { /* leaving or never in GS: keep gsArm as the pilot left it */ }
}
function setLat(m) {
  st.lat = m;
  if (m === "ROLL" && lastK) I.rollTrk = lastK.trk;
  if (m === "GA" && lastK) I.hdgRef = lastK.trk;
}
function updArmStr() { st.vertArmed = (I.gsArm ? "GS" : "") + (I.gsArm && I.altsArm ? " " : "") + (I.altsArm ? "ALTS" : ""); }
function ensureFd() {
  if (st.fd) return;
  setFd(true);
}
function setFd(v) {
  st.fd = !!v;
  if (lastSim && lastSim.G) lastSim.G.fd = st.fd;
  fdChanged();
}
function fdChanged() {
  if (I.fdPrev === st.fd) return;
  I.fdPrev = st.fd;
  if (st.fd) { if (!st.lat && !st.vert || (!st.lat && !st.vert)) { st.lat = "ROLL"; st.vert = "PIT"; if (lastK) { I.rollTrk = lastK.trk; I.pitchRef = Math.round(lastK.pitch * 2) / 2; } } }
  else if (!st.ap) { st.lat = ""; st.vert = ""; st.latArmed = ""; st.nav = st.appr = st.vnav = false; I.gsArm = I.altsArm = false; updArmStr(); }
}
function disc(manual, silent) {
  if (!st.ap) return;
  st.ap = false; I.ovrT = 0;
  if (silent) { st.apWarn = 0; return; }
  st.apWarn = manual ? 1.5 : 5;
  if (hooks.apDisc) hooks.apDisc(!manual);
}
function engage() {
  const sm = lastSim, s = sm && sm.ac && sm.ac.s;
  if (!s) return;
  if (s.wow) { if (hooks.toast) hooks.toast("Autopilot cannot engage on the ground"); return; }
  if (s.crashed) return;
  st.apWarn = 0; st.ap = true; ensureFd();
  if (!st.lat) setLat("ROLL");
  if (!st.vert) setVert("PIT");
  I.engT = 0; I.ovrT = 0; I.sp = s.elev; I.sr = s.ail; I.ip = 0;
  if (hooks.kbCenter) hooks.kbCenter();
}

// ---------------- mode key presses ----------------
function key(name) {
  if (!st.fd && !st.ap && ["HDG", "NAV", "APPR", "BC", "FLC", "ALT", "VNAV", "VS"].includes(name)) { setFd(true); }
  const k = lastK;
  switch (name) {
    case "HDG":
      if (st.lat === "HDG") setLat("ROLL"); else setLat("HDG");
      st.latArmed = ""; st.nav = false;
      if (st.appr && st.lat !== "LOC") { st.appr = false; I.gsArm = false; }
      break;
    case "NAV":
      if (st.nav) { st.nav = false; st.latArmed = ""; if (st.lat === "LOC") setLat("HDG"); if (st.appr) { st.appr = false; I.gsArm = false; } break; }
      st.nav = true; st.appr = false; I.gsArm = false; if (st.lat === "BC") setLat("HDG");
      if (st.lat !== "LOC") { st.latArmed = "LOC"; if (!st.lat || st.lat === "ROLL" && false) setLat("ROLL"); }
      break;
    case "APPR":
      if (st.appr) {
        st.appr = false; I.gsArm = false; st.latArmed = "";
        if (st.lat === "LOC") setLat("HDG");
        if (st.vert === "GS") setVert("PIT");
        break;
      }
      st.appr = true; st.nav = false;
      if (st.lat !== "LOC") st.latArmed = "LOC";
      I.gsArm = true;
      break;
    case "BC":
      if (st.lat === "BC") { setLat("ROLL"); break; }
      setLat("BC"); st.latArmed = ""; st.nav = st.appr = false; I.gsArm = false; break;
    case "BANK": st.bank = !st.bank; break;
    case "FLC": st.vnav = false; setVert("FLC"); break;
    case "ALT": if (st.vert === "ALT" || st.vert === "VALT") setVert("PIT"); else { st.vnav = false; setVert("ALT"); } break;
    case "VS":
      if (st.vert === "VS") { setVert("PIT"); break; }
      st.vnav = false; st.sel.vs = k ? clamp(Math.round(k.vsF / 100) * 100, -6000, 6000) : 0; setVert("VS"); break;
    case "VNAV":
      st.vnav = !st.vnav;
      if (st.vnav) setVert("VFLC"); else if (st.vert === "VFLC") setVert("FLC"); else if (st.vert === "VALT") setVert("ALT");
      break;
  }
  if (name !== "BANK" && st.vert !== "GS" && !st.appr) I.gsArm = I.gsArm && st.appr;
  updArmStr();
}

// ---------------- radios ----------------
const LINES = [["com1", "nav1", "atc"], ["com2", "nav2", "adf"]];
function rline() { return LINES[st.radio.page - 1][st.radio.line]; }
function rswap(name) {
  const r = st.radio, o = r[name];
  if (name === "atc") { o.mode = o.mode === "STBY" ? "TA/RA" : "STBY"; return; }
  const t = o.act; o.act = o.sby; o.sby = t;
}
function rtune(name, dir, inner, fast) {
  const o = st.radio[name];
  if (name === "atc") {
    const d = o.code.split("").map(Number);
    const pair = inner ? d[2] * 8 + d[3] : d[0] * 8 + d[1];
    const np = ((pair + dir) % 64 + 64) % 64, a = Math.floor(np / 8), b = np % 8;
    if (inner) o.code = "" + d[0] + d[1] + a + b; else o.code = "" + a + b + d[2] + d[3];
    return;
  }
  const lim = { com1: [118, 136.975, 1, 0.025], com2: [118, 136.975, 1, 0.025], nav1: [108, 117.95, 1, 0.05], nav2: [108, 117.95, 1, 0.05], adf: [190, 1799.5, 10, 0.5] }[name];
  const step = inner ? lim[3] * (fast ? 4 : 1) : lim[2] * (fast ? 5 : 1);
  let v = o.sby + dir * step;
  const span = lim[1] - lim[0] + (name === "adf" ? 0.5 : name.startsWith("nav") ? 0.05 : 0.025);
  if (v > lim[1] + 1e-6) v -= span; else if (v < lim[0] - 1e-6) v += span;
  o.sby = r3(clamp(v, lim[0], lim[1]));
}
const fmtF = (name, v) => (name.startsWith("com") ? v.toFixed(3) : name.startsWith("nav") ? v.toFixed(2) : v.toFixed(1));
const NAMES = { com1: "COM 1", com2: "COM 2", nav1: "NAV 1", nav2: "NAV 2", adf: "ADF", atc: "ATC" };
function rlineText(name) {
  const o = st.radio[name];
  if (name === "atc") return "ATC  " + o.code + "  " + o.mode + (st.radio.ident > 0 ? "  IDENT" : "");
  return NAMES[name] + "  " + fmtF(name, o.act) + " ⇄ " + fmtF(name, o.sby);
}
function rtuAct(m, ev) {
  const key = m[2], t = ev.type;
  if (key === "tune") { if (t === "turn") rtune(rline(), ev.dir || 1, !!ev.inner, !!ev.fast); else if (t === "push") { /* none */ } return; }
  if (key === "brt") { if (t === "turn") st.pos["rtu.brt"] = (st.pos["rtu.brt"] || 0) + (ev.dir || 0); return; }
  if (t !== "press" && t !== "push") return;
  let mm;
  if ((mm = /^L([1-4])$/.exec(key))) {
    const i = +mm[1] - 1; if (i > 2) return;
    if (st.radio.line === i) rswap(rline()); else st.radio.line = i;
  } else if ((mm = /^R([1-3])$/.exec(key))) { const i = +mm[1] - 1; st.radio.line = i; rswap(rline()); }
  else if (key === "1_2" || key === "NEXT") st.radio.page = st.radio.page === 1 ? 2 : 1;
  else if (key === "IDENT") st.radio.ident = 18;
}

// ---------------- act ----------------
const turnCount = (id, ev) => { st.pos[id] = (st.pos[id] || 0) + (ev.dir || 0); };
function fcpAct(id, ev) {
  const t = ev.type, dir = ev.dir || 1, name = id.slice(4), sel = st.sel;
  if (name === "spd") {
    if (t === "turn") {
      turnCount(id, ev);
      if (sel.mach) sel.machV = r3(clamp(sel.machV + dir * (ev.inner ? 0.001 : 0.01) * (ev.fast ? 5 : 1), 0.3, 0.9));
      else sel.spd = Math.round(clamp(sel.spd + dir * (ev.inner ? 1 : 10) * (ev.fast ? 5 : 1), 100, 350));
    } else if (t === "push" || t === "press") {
      const s = lastSim && lastSim.ac && lastSim.ac.s;
      if (!sel.mach) { sel.mach = true; sel.machV = r3(clamp(s && s.mach > 0.05 ? Math.round(s.mach * 100) / 100 : sel.machV, 0.3, 0.9)); }
      else { sel.mach = false; if (s) sel.spd = Math.round(clamp(spdTarget(s), 100, 350)); }
    }
    return;
  }
  if (name === "hdg") {
    if (t === "turn") { turnCount(id, ev); sel.hdg = wrap360(sel.hdg - 1 + dir * (ev.fast ? 10 : 1)) + 1; if (sel.hdg > 360) sel.hdg -= 360; }
    else if (t === "push" || t === "press") { if (lastK) sel.hdg = Math.round(lastK.hdgMag) || 360; }
    return;
  }
  if (name === "alt") {
    if (t === "turn") {
      turnCount(id, ev);
      const n = clamp(sel.alt + dir * (ev.inner ? 100 : 1000), 0, 45000);
      if (n !== sel.alt) { sel.alt = n; I.altCnl = false; }
    } else if (t === "push" || t === "press") { I.altCnl = true; I.altsArm = false; updArmStr(); }
    return;
  }
  if (name === "vs") {
    if (t === "turn") { turnCount(id, ev); if (st.vert === "VS") sel.vs = clamp(sel.vs + dir * 100 * (ev.fast ? 5 : 1), -6000, 6000); }
    return;
  }
  if (name === "brt") { if (t === "turn") turnCount(id, ev); return; }
  if (t !== "press") return;
  switch (name) {
    case "AP": if (st.ap) { disc(true); } else if (st.apWarn > 0) st.apWarn = 0; else engage(); break;
    case "YD": st.yd = !st.yd; break;
    case "CPL": st.cpl = st.cpl ? 0 : 1; break;
    case "FD_L": case "FD_R": setFd(!st.fd); break;
    case "EDM": break;
    default: key(name);
  }
}
function dcpAct(m, ev) {
  const key = m[2], t = ev.type;
  if (key === "baro") {
    if (t === "turn") {
      turnCount("dcp.baro", ev);
      if (st.baroStd) st.baroStd = false;
      st.baro = r3(clamp(st.baro + (ev.dir || 1) * (ev.inner ? 0.01 : 0.1), 28.0, 31.0));
    } else if (t === "push" || t === "press") st.baroStd = !st.baroStd;
    return;
  }
  if (key === "brt") { if (t === "turn") turnCount("dcp.brt", ev); return; }
  if (t !== "press") return;
  switch (key) {
    case "RNG_DN": rangeStep(-1); break;
    case "RNG_UP": rangeStep(1); break;
    case "MAP": st.ndMap = !st.ndMap; break;
    case "FULL_HALF": st.half = !st.half; break;
    case "NAV": st.navSrc = "NAV"; break;
    case "FMS": st.navSrc = "FMS"; break;
  }
}
function rangeStep(d, wrap) {
  let i = RANGES.indexOf(st.range); if (i < 0) i = 2;
  i += d;
  if (wrap) i = (i + RANGES.length) % RANGES.length;
  st.range = RANGES[clamp(i, 0, RANGES.length - 1)];
}
function ackAll() { const c = (lastSim && lastSim.cas) || []; for (const x of c) if (x.c === "r" || x.c === "a") I.acked.add(x.c + x.t); }
function leverAct(id, ev) {
  if (ev.type !== "press" && ev.type !== "turn") return;
  const dir = ev.dir || 1, s = lastSim && lastSim.ac && lastSim.ac.s, h = hooks, n = id.slice(6);
  if (n === "flaps") h.flaps && h.flaps(dir);
  else if (n === "gear") { if (s && h.toggleGear && ((dir > 0) !== !!s.gearDown)) h.toggleGear(); }
  else if (n === "sb") h.sbStep && h.sbStep(dir);
  else if (n === "thr") h.setLever && h.setLever(clamp(h.getLever() + dir * 0.05, 0, 1), true);
}
function genericAct(id, ev) {
  const d = defOf(id); if (!d) { return; }
  const t = ev.type, k = d.k;
  if (k === "rocker") { if (t === "press") I.rock[id] = ev.dir || 1; else if (t === "release") I.rock[id] = 0; return; }
  if (k === "lamp" || k === "key") return;
  if (k === "knob" || k === "knob2" || k === "wheel") { if (t === "turn") turnCount(id, ev); return; }
  if (k === "sel") {
    const n = (d.ticks || []).length || 1;
    let i = sw(id);
    if (t === "turn") i = clamp(i + (ev.dir || 1), 0, n - 1); else if (t === "press") i = (i + 1) % n; else return;
    st.sw[id] = i; return;
  }
  if (k === "guard") {
    if (t !== "press") return;
    if (!st.guard[id]) { st.guard[id] = true; I.guardT[id] = 8; return; }
    st.sw[id] = sw(id) ? 0 : 1; I.guardT[id] = 8; return;
  }
  if (k === "tog") { if (t === "press") st.sw[id] = sw(id) ? 0 : 1; else if (t === "turn") st.sw[id] = (ev.dir || 1) > 0 ? 1 : 0; return; }
  if (t === "press" || t === "push") st.sw[id] = sw(id) ? 0 : 1;   // pb, lever (park brake)
}
function act(id, ev) {
  try {
    ev = ev || {};
    if (id.startsWith("fcp.")) return fcpAct(id, ev);
    let m;
    if ((m = /^dcp\.([lr])\.(.+)$/.exec(id))) return dcpAct(m, ev);
    if ((m = /^rtu\.([lr])\.(.+)$/.exec(id))) return rtuAct(m, ev);
    if (id === "mwc.l" || id === "mwc.r") { if (ev.type === "press" || ev.type === "push") ackAll(); return; }
    if (id.startsWith("lever.")) return leverAct(id, ev);
    return genericAct(id, ev);
  } catch (e) { if (typeof console !== "undefined") console.warn("Avionics.act", id, e); }
}

// ---------------- light / pose ----------------
const G_ = (i) => ({ c: "g", i, part: "all" });
function light(id) {
  const m = /^lamp\.fcp\.(.+)$/.exec(id);
  if (m) {
    const n = m[1];
    switch (n) {
      case "HDG": return st.lat === "HDG" ? G_(1) : null;
      case "NAV": return st.nav ? (st.lat === "LOC" ? G_(1) : st.latArmed ? G_(0.45) : null) : null;
      case "APPR": return st.appr ? (st.lat === "LOC" || st.vert === "GS" ? G_(1) : G_(0.45)) : null;
      case "BC": return st.lat === "BC" ? G_(1) : null;
      case "BANK": return st.bank ? G_(1) : null;
      case "FLC": return isFlc(st.vert) && !st.vnav ? G_(1) : null;
      case "ALT": return st.vert === "ALT" || st.vert === "ALTS" || st.vert === "VALT" ? G_(1) : I.altsArm ? G_(0.45) : null;
      case "VNAV": return st.vnav ? G_(1) : null;
      case "VS": return st.vert === "VS" ? G_(1) : null;
      case "AP_L": case "AP_R": return st.ap ? G_(1) : null;
      case "YD_L": case "YD_R": return st.yd ? G_(1) : null;
      case "CPL_L": return st.cpl === 0 ? G_(1) : null;
      case "CPL_R": return st.cpl === 1 ? G_(1) : null;
    }
    return null;
  }
  const d = defOf(id);
  if (!d || d.k !== "pb") return null;
  const top = (d.top || "").toUpperCase(), bot = (d.bot || "").toUpperCase(), name = (d.t || "").toUpperCase(), on = !!sw(id);
  if (/FAIL/.test(top) || /^OFF$/.test(bot) || /^OFF$/.test(top)) return swOff(id) ? { c: "w", i: 1, part: "bot" } : null;
  if (/_ON$/.test(id) || /^ON$/.test(bot) || /\bON$/.test(name)) return on ? { c: "c", i: 1, part: "bot" } : null;
  return on ? { c: "c", i: 0.9, part: bot ? "bot" : "all" } : null;
}
function pose(id) {
  const d = defOf(id); const k = d && d.k;
  if (k === "tog" || k === "pb" || k === "lever") return sw(id) ? 1 : -1;
  if (k === "guard") return st.guard[id] ? 1 : -1;
  if (k === "sel") return sw(id);
  if (k === "knob" || k === "knob2" || k === "wheel") return st.pos[id] || 0;
  if (!d && st.pos[id] !== undefined) return st.pos[id];
  return 0;
}

// ---------------- describe ----------------
const ONOFF = (v) => (v ? "ON" : "OFF");
function describe(id) {
  try {
    const sel = st.sel, s = lastSim && lastSim.ac && lastSim.ac.s;
    let m;
    if (id.startsWith("lamp.")) { const n = id.slice(5); return n.replace(/^fcp\./, "").replace(/_/g, " ") + " indicator"; }
    if (id.startsWith("fcp.")) {
      const n = id.slice(4);
      const modeTxt = (nm, on) => nm + " — " + (on ? "active" : "off") + (on ? ", press to cancel" : ", press to select");
      switch (n) {
        case "spd": return "SPD " + (sel.mach ? "M" + sel.machV.toFixed(3).slice(1) : sel.spd + " kt") + " — turn outer ±10 / inner ±1 · push IAS/MACH";
        case "hdg": return "HDG " + String(sel.hdg).padStart(3, "0") + "° — push SYNC";
        case "alt": return "ALT " + sel.alt + " ft — outer 1000 / inner 100 · push CNCL";
        case "vs": return st.vert === "VS" ? "VS " + (sel.vs > 0 ? "+" : "") + sel.vs + " fpm — roll wheel" : "VS wheel (active in VS mode)";
        case "brt": return "FCP brightness";
        case "HDG": return modeTxt("HDG", st.lat === "HDG");
        case "NAV": return modeTxt("NAV (LOC)", st.nav);
        case "APPR": return modeTxt("APPR (LOC + GS)", st.appr);
        case "BC": return modeTxt("BC (back course)", st.lat === "BC");
        case "BANK": return "BANK — " + (st.bank ? "1/2 (15°)" : "normal (27°)");
        case "FLC": return modeTxt("FLC (speed on pitch)", isFlc(st.vert) && !st.vnav);
        case "ALT": return modeTxt("ALT hold", st.vert === "ALT" || st.vert === "VALT");
        case "VNAV": return modeTxt("VNAV", st.vnav);
        case "VS": return modeTxt("VS", st.vert === "VS");
        case "AP": return "AUTOPILOT — " + (st.ap ? "engaged, press to disconnect" : "off, press to engage");
        case "YD": return "YAW DAMPER — " + ONOFF(st.yd);
        case "CPL": return "CPL — coupled to " + (st.cpl ? "right" : "left") + " FD";
        case "FD_L": case "FD_R": return "FLIGHT DIRECTOR — " + ONOFF(st.fd);
        case "EDM": return "EDM";
      }
    }
    if ((m = /^dcp\.([lr])\.(.+)$/.exec(id))) {
      const n = m[2];
      switch (n) {
        case "RNG_DN": return "RANGE DOWN (now " + st.range + " NM)";
        case "RNG_UP": return "RANGE UP (now " + st.range + " NM)";
        case "MAP": return "MAP — " + ONOFF(st.ndMap);
        case "FULL_HALF": return "NAV DISPLAY — " + (st.half ? "HALF" : "FULL");
        case "NAV": case "FMS": return "NAV SOURCE — " + st.navSrc + (n === st.navSrc ? " (selected)" : "");
        case "baro": return "BARO " + (st.baroStd ? "STD" : st.baro.toFixed(2) + " IN") + " — outer 0.10 / inner 0.01 · push STD";
        case "brt": return "DCP brightness";
      }
    }
    if ((m = /^rtu\.([lr])\.(.+)$/.exec(id))) {
      const n = m[2], pg = LINES[st.radio.page - 1];
      let mm;
      if ((mm = /^L([1-4])$/.exec(n))) { const nm = pg[+mm[1] - 1]; return nm ? rlineText(nm) + (st.radio.line === +mm[1] - 1 ? "  [selected — press again to swap]" : "") : "RTU line select"; }
      if ((mm = /^R([1-3])$/.exec(n))) return "SWAP " + rlineText(pg[+mm[1] - 1]);
      if (n === "tune") return "TUNE " + NAMES[rline()] + (rline() === "atc" ? " code " + st.radio.atc.code : " STBY " + fmtF(rline(), st.radio[rline()].sby)) + " — outer MHz / inner kHz";
      if (n === "1_2" || n === "NEXT") return "RTU PAGE " + st.radio.page + "/2 — press for page " + (st.radio.page === 1 ? 2 : 1);
      if (n === "IDENT") return st.radio.ident > 0 ? "IDENT sent (" + Math.ceil(st.radio.ident) + " s)" : "IDENT";
      if (n === "TUNE_MENU") return "TUNE MENU";
      if (n === "brt") return "RTU brightness";
    }
    if (id === "mwc.l") return "MASTER WARNING — push to reset";
    if (id === "mwc.r") return "MASTER CAUTION — push to reset";
    if (id === "lever.gear") return "GEAR LEVER — " + (s ? (s.gearDown ? "DOWN" : "UP") : "");
    if (id === "lever.flaps") return "FLAPS — " + (s ? ["0", "6", "16", "30"][s.flapIdx] + "°" : "");
    if (id === "lever.sb") return "SPEED BRAKE — " + (s ? Math.round(s.sbCmd * 100) + "%" : "");
    if (id === "lever.thr") return "THRUST LEVERS" + (s ? " — " + Math.round(s.lever * 100) + "%" : "");
    if (id === "pnl.autobrake") return "AUTOBRAKE: " + (defOf(id).ticks[sw(id)] || sw(id));
    if (id === "ped.park") return "PARKING BRAKE — " + (sw(id) ? "SET" : "RELEASED");
    const d = defOf(id);
    if (!d) return id.replace(/^[a-z]+\./, "").replace(/[._]/g, " ").toUpperCase();
    const head = (d.g ? d.g + " · " : "") + (d.t || id);
    let state = "";
    switch (d.k) {
      case "tog": case "pb": state = ": " + ONOFF(sw(id)); break;
      case "sel": state = ": " + ((d.ticks || [])[sw(id)] !== undefined ? d.ticks[sw(id)] : sw(id)); break;
      case "guard": state = st.guard[id] ? (sw(id) ? ": OPERATED (guard open)" : ": guard open — press to operate") : ": guarded — press to lift guard"; break;
      case "knob": case "knob2": case "wheel": state = " — turn"; break;
      case "rocker": state = " — hold up/down"; break;
    }
    return head + state;
  } catch (e) { return id; }
}

// ---------------- init / bind / start ----------------
function init(controls) {
  defs = {};
  for (const c of controls || []) if (c && c.id) defs[c.id] = c;
  for (const id in defs) {
    if (st.sw[id] !== undefined) continue;
    const d = defs[id];
    if (d.k === "tog" || d.k === "pb" || d.k === "sel" || d.k === "guard" || d.k === "lever") st.sw[id] = d.def || 0;
  }
  for (const id in KNOWN) if (st.sw[id] === undefined) st.sw[id] = KNOWN[id].def || 0;
  I.ldgG = I.parkS = null;   // re-sync the two-way links from the sim next update
}
function bind(h) { hooks = h || {}; }
function start(kind, o) {
  o = o || {};
  st.ap = false; st.apWarn = 0; st.yd = true; st.bank = false; st.vnav = false; st.nav = false; st.appr = false;
  st.latArmed = ""; I.gsArm = I.altsArm = false; I.altCnl = false; I.engT = 0; I.ovrT = 0; I.locPrev = 99; I.locLoss = I.gsLoss = 0; I.land = 0;
  I.acked = new Set(); I.rock = {}; st.trim.ail = 0; st.trim.rud = 0;
  st.sel.hdg = 284; st.sel.alt = 3000; st.sel.vs = 0; st.sel.mach = false; st.sel.crs = 284;
  st.fd = true; I.fdPrev = true;
  st.sw["pnl.autobrake"] = 0;
  I.ip = 0; I.acc = 0; I.lastIas = null; lastK = null;
  if (kind === "takeoff") {
    st.sel.spd = o.v2 ? Math.round(o.v2 + 10) : 160; st.lat = "TO"; st.vert = "TO"; I.hdgRef = o.rwyHdg !== undefined ? o.rwyHdg : 297.86;
    st.baroStd = false; st.baro = 29.92;
  } else if (kind === "near") {
    st.sel.spd = o.vapp || 140; st.lat = "LOC"; st.vert = "GS"; st.appr = true; I.altHold = 3000;
  } else {
    st.sel.spd = o.vapp ? 180 : 180; st.lat = "LOC"; st.vert = "ALT"; st.appr = true; I.gsArm = true; I.altHold = 3000;
  }
  if (kind !== "takeoff") { st.baroStd = false; st.baro = 29.92; }
  updArmStr();
}

// ---------------- ILS geometry (pure) ----------------
function ils(s, Wd) {
  const r = Wd.toRw(s.pos[0], s.pos[2]), a = r[0], l = r[1];
  const locAng = Math.atan2(l, Wd.ILS.locA - a) * R2D;
  const dGs = Wd.ILS.gsA - a, h = s.pos[1] - 2 - Wd.RWY_ELEV;
  const el = Math.atan2(h, dGs) * R2D;
  const dme = Math.hypot(dGs, l, h) / 1852;
  const tuned = Math.abs(st.radio.nav1.act - ILS_FREQ) < 0.004;
  const valid = tuned && a < Wd.ILS.locA - 50 && Math.abs(locAng) < 35 && dme < 25;
  const gsValid = valid && dGs > 150 && Math.abs(locAng) < 8 && el > 0.4 && el < 9;
  const gsAlt = Math.tan(3 * D2R) * dGs;
  return { a, lat: l, loc: -locAng / 0.81, gs: (el - 3) / 0.35, gsDots: (el - 3) / 0.35, gsErr: h - gsAlt, valid, gsValid, tuned, dme, distThr: Math.max(0, -a) / 1852 };
}

// ---------------- A/T speed law (used by main.js's autothrottle and the harness) ----------------
function atLaw(mode, lever, tgt, ias, acc, dt) {
  if (mode === "CLB") return clamp(lever + clamp(0.88 - lever, -0.25 * dt, 0.25 * dt), 0, 0.88);
  if (mode === "IDLE") return clamp(lever + clamp(0 - lever, -0.3 * dt, 0.3 * dt), 0, 0.88);
  return clamp(lever + clamp(0.018 * (tgt - ias) - 0.06 * acc, -0.25, 0.25) * dt, 0, 0.88);
}

// ---------------- control laws ----------------
const KF = 2.5;   // fpa error -> pitch error
function altTargetVs(k, err, kk, lim) { return clamp(err * kk, -lim, lim) * FT / 60; }
function lateral(k, sim) {
  const ils = sim.ils, lim = st.bank ? 15 : 27, s = k.s;
  switch (st.lat) {
    case "HDG": {
      const err = angDiff(st.sel.hdg, k.hdgMag);
      const rate = clamp(err * 0.3, -3, 3) * D2R, V = Math.max(s.tas, 40);
      return clamp(Math.atan(V * rate / 9.80665) * R2D, -lim, lim);
    }
    case "LOC": case "BC": {
      if (!ils.valid) return 0;
      const sgn = st.lat === "BC" ? -1 : 1;
      const base = st.lat === "BC" ? k.rwy + 180 : k.rwy;
      const want = base + clamp(-ils.lat * 0.035 * sgn * (st.lat === "BC" ? -1 : 1) * (st.lat === "BC" ? -1 : 1), -30, 30);
      return clamp(angDiff(want, k.trk) * 2.0, -Math.min(25, lim), Math.min(25, lim));
    }
    case "TO": case "GA": return clamp(angDiff(I.hdgRef, k.trk) * 1.5, -15, 15);
    case "ROLL": {
      if (Math.abs(k.roll) < 6) return clamp(angDiff(I.rollTrk, k.trk) * 1.2, -10, 10);
      I.rollTrk = k.trk; return clamp(k.roll, -lim, lim);
    }
  }
  return 0;
}
function vertical(k, sim, dt) {
  const s = k.s, ils = sim.ils, gs = Math.max(k.gs, 30);
  const fpaOf = (vsmps) => Math.atan2(vsmps, gs) * R2D;
  let fpaCmd = null, pe = 0;
  switch (st.vert) {
    case "ALT": case "VALT": fpaCmd = fpaOf(altTargetVs(k, I.altHold - k.alt, 5, 1500)); break;
    case "ALTS": { const err = st.sel.alt - k.alt, lim = Math.max(500, I.capV * 1.15); fpaCmd = fpaOf(altTargetVs(k, err, 8, lim)); break; }
    case "VS": fpaCmd = fpaOf(st.sel.vs * FT / 60); break;
    case "GS": {
      if (!ils.gsValid) { pe = 0; break; }
      const vsDes = -gs * Math.tan(3 * D2R) - ils.gsErr * 0.15;
      fpaCmd = clamp(fpaOf(vsDes), -7, 3); break;
    }
    case "FLC": case "VFLC": {
      const e = s.ias - spdTarget(s);
      I.flcI = clamp(I.flcI + flcGains.Ki * e * dt, -10, 12);
      fpaCmd = clamp(I.flcI + flcGains.Ks * (e + flcGains.Ka * I.acc), -9, 14); break;
    }
    case "PIT": pe = I.pitchRef - k.pitch; break;
    case "TO": pe = s.wow && s.ias < (sim.vr || 120) ? 0 : 11 - k.pitch; break;
    case "GA": pe = 10 - k.pitch; break;
  }
  if (fpaCmd !== null) pe = (fpaCmd - k.fpa) * KF;
  return clamp(pe, -10 - k.pitch, 18 - k.pitch);
}

function modes(sim, k, dt) {
  const ils = sim.ils, s = k.s;
  // acceleration estimate for FLC / A/T (kt/s)
  if (I.lastIas !== null && dt > 0) I.acc += ((s.ias - I.lastIas) / dt - I.acc) * Math.min(1, dt * 1.5);
  I.lastIas = s.ias;
  // LOC capture
  const la = Math.abs(ils.loc);
  if (st.latArmed === "LOC" && ils.valid && la < 2 && la < I.locPrev - 1e-6) { st.lat = "LOC"; st.latArmed = ""; }
  I.locPrev = ils.valid ? la : 99;
  if ((st.lat === "LOC" || st.lat === "BC") && !ils.valid && dt > 0) {
    I.locLoss += dt;
    if (I.locLoss > 1) { setLat("ROLL"); st.nav = st.appr = false; I.gsArm = false; }
  } else I.locLoss = 0;
  // GS capture / loss
  if (I.gsArm && st.lat === "LOC" && ils.gsValid && Math.abs(ils.gsDots) < 0.3) {
    st.vert = "GS"; I.gsArm = false; I.altsArm = false; I.altCnl = false; st.vnav = false;
  }
  if (st.vert === "GS" && !ils.gsValid && dt > 0) { I.gsLoss += dt; if (I.gsLoss > 1) setVert("PIT"); } else I.gsLoss = 0;
  // altitude capture
  const err = st.sel.alt - k.alt, fam = ["VS", "FLC", "VFLC", "PIT", "TO", "GA"].includes(st.vert);
  let arm = false;
  if (fam && !I.altCnl && !(st.vert === "TO" && s.wow)) {
    if (isFlc(st.vert)) arm = Math.abs(err) > 30;
    else arm = Math.abs(err) > 60 && k.vsF * err > 0 && Math.abs(k.vsF) > 100;
  }
  I.altsArm = arm;
  const dist = clamp(Math.abs(k.vsF) / 8, 40, 600);
  if (arm && Math.abs(err) <= dist) {
    I.capV = Math.max(Math.abs(k.vsF), 300); st.vert = "ALTS"; I.altsArm = false; I.altCnl = false;
  }
  if (st.vert === "ALTS" && Math.abs(err) < 12) { st.vert = st.vnav ? "VALT" : "ALT"; I.altHold = st.sel.alt; }
  if (st.vert === "VALT" && Math.abs(st.sel.alt - I.altHold) >= 100) { setVert("VFLC"); }
  updArmStr();
}

function law(sim, k, dt) {
  const bank = lateral(k, sim), pe = vertical(k, sim, dt);
  return { bank, pe };
}

const gains = { Kp: 0.075, Kq: 0.14, Ki: 0.012, Kr: 0.04, Kd: 0.05, slew: 1.3, lim: 0.4 };
function inner(k, res, dt, autoTrim) {
  const s = k.s, q = s.w[0] * R2D, p = -s.w[2] * R2D, g = gains;
  if (!autoTrim && dt > 0) I.ip = clamp(I.ip + g.Ki * res.pe * dt, -0.3, 0.3); else if (autoTrim) I.ip *= 0.98;
  const tp = clamp(g.Kp * res.pe - g.Kq * q + I.ip, -g.lim, g.lim);
  const tr = clamp(g.Kr * (res.bank - k.roll) - g.Kd * p, -g.lim, g.lim);
  const sl = g.slew * dt;
  I.sp += clamp(tp - I.sp, -sl, sl); I.sr += clamp(tr - I.sr, -sl * 1.5, sl * 1.5);
}

// ---------------- per-frame update ----------------
function update(dt, sim) {
  if (!sim || !sim.ac || !sim.ac.s) return;
  lastSim = sim;
  const s = sim.ac.s, G = sim.G;
  if (!sim.ils || !sim.e) return;
  const k = kin(sim); lastK = k;
  // links with the sim
  if (G) {
    if (G.fd !== st.fd) { st.fd = !!G.fd; fdChanged(); }
    if (G.ldg !== I.ldgG) { for (const id of LDG) st.sw[id] = G.ldg ? 1 : 0; I.ldgG = G.ldg; I.ldgSw = !!G.ldg; }
    else { const any = LDG.some((id) => sw(id)); if (any !== I.ldgSw) { I.ldgSw = any; G.ldg = any; I.ldgG = any; } }
    if (G.range && G.range !== st.range && I.rangeG !== G.range) { /* the HTML button changed it */ st.range = G.range; }
    G.range = st.range; I.rangeG = st.range;
  }
  if (s.parking !== I.parkS) { st.sw["ped.park"] = s.parking ? 1 : 0; I.parkS = s.parking; I.parkW = !!s.parking; }
  else if (!!sw("ped.park") !== I.parkW) { s.parking = !!sw("ped.park"); I.parkS = s.parking; I.parkW = s.parking; }
  sim.ac.opts.yawDamper = !!st.yd;
  sim.ac.opts.pusher = !swOff("ovh.STALL_PROTECTION.PUSHER");
  // timers
  if (dt > 0) {
    st.apWarn = Math.max(0, st.apWarn - dt);
    st.radio.ident = Math.max(0, st.radio.ident - dt);
    for (const id in I.guardT) if (I.guardT[id] > 0) { I.guardT[id] -= dt; if (I.guardT[id] <= 0) st.guard[id] = false; }
    I.engT += dt;
  }
  st.radio.atc.ident = st.radio.ident > 0 ? st.radio.ident : 0;
  // pedestal trims
  const ch = !(swOff("ped.trim.CH_1") && swOff("ped.trim.CH_2"));
  let rate = 0, ail = 0;
  for (const id in I.rock) {
    if (!I.rock[id]) continue;
    if (/AIL/.test(id)) ail += I.rock[id]; else if (/RUD/.test(id)) { /* rudder is a selector */ } else rate += I.rock[id];
  }
  if (dt > 0) st.trim.ail = clamp(st.trim.ail + ail * 0.05 * dt, -0.2, 0.2);
  st.trim.rud = (sw("ped.trim.RUD") - 1) * 0.12; st.trim.chOk = ch;
  out.trimRate = ch ? clamp(rate, -1, 1) : 0; out.ailBias = st.trim.ail; out.rudBias = st.trim.rud;
  // CAS acknowledge
  if (sim.cas) {
    const keys = new Set(); let w = false, c = false;
    for (const x of sim.cas) if (x.c === "r" || x.c === "a") { const kk = x.c + x.t; keys.add(kk); if (!I.acked.has(kk)) { if (x.c === "r") w = true; else c = true; } }
    for (const kk of I.acked) if (!keys.has(kk)) I.acked.delete(kk);
    st.warnLamp = w; st.cautionLamp = c;
  }
  // modes and laws
  const live = !s.crashed;
  if (live) modes(sim, k, dt);
  const res = law(sim, k, dt);
  // flight-director display data
  const fdOn = st.fd && !!(st.lat || st.vert) && !(s.wow && sim.G && sim.G.mode === "approach");
  out.fd.on = fdOn; out.fd.p = clamp(res.pe, -10, 10); out.fd.r = clamp(res.bank - k.roll, -20, 20);
  out.bankCmd = res.bank; out.pitchErr = res.pe;
  // autopilot
  if (st.ap && live) {
    if (dt > 0) {
      const po = sim.pilot ? Math.max(Math.abs(sim.pilot.pitch), Math.abs(sim.pilot.roll)) : 0;
      I.ovrT = po > 0.3 ? I.ovrT + dt : Math.max(0, I.ovrT - dt * 2);
      if (I.ovrT > 0.3 && I.engT > 0.5) disc(false);
      else if (s.shaker || s.pusher || s.stalled) disc(false);
      else if (!s.wow && s.ra < 80 && sim.G && sim.G.mode === "approach") disc(false);
      else if (s.wow && s.airTime === 0 && I.engT > 1) disc(false, true);
    }
  }
  if (st.ap && live) {
    inner(k, res, dt, !!sim.ac.opts.autoTrim);
    out.ap = true; out.pitch = I.sp; out.roll = I.sr;
  } else { out.ap = false; I.sp = s.elev; I.sr = s.ail; }
  // A/T link
  if (G && G.at) {
    const at = G.at;
    if (at.mode === "SPD" || at.mode === "CLB" || at.mode === "IDLE") {
      if (at.on) at.mode = isFlc(st.vert) ? (st.sel.alt > k.alt ? "CLB" : "IDLE") : "SPD";
      at.sel = spdTarget(s);
    }
  }
  I.lastAlt = k.alt;
}

// ---------------- other public helpers ----------------
function setSpd(v) { st.sel.mach = false; st.sel.spd = Math.round(clamp(v, 100, 350)); }
function toga() {
  const sm = lastSim; if (!sm) return;
  if (st.ap) disc(true, true);
  if (!st.fd) setFd(true);
  setLat("GA"); setVert("GA"); st.latArmed = ""; st.nav = st.appr = st.vnav = false; I.gsArm = false; I.altCnl = false; updArmStr();
  if (lastK) I.hdgRef = lastK.trk;
}
function indicated(trueFt) { return trueFt + (st.baroStd ? 0 : (st.baro - 29.92) * 1000); }
function setFdOn(v) { setFd(v); }
function setAutobrake(i) { st.sw["pnl.autobrake"] = i; }
function stdLabel(v) { return v; }

const Avionics = {
  st, out, init, bind, start, act, light, pose, describe, update, ils, atLaw, spdTarget, setSpd, toga, indicated, setFd: setFdOn, setAutobrake,
  rangeStep, engage, disconnect: (m) => disc(m), on: (id) => !!sw(id), off: swOff, gains, flcGains, _I: I, _key: key,
};
if (typeof module !== "undefined" && module.exports) module.exports = Avionics; else root.Avionics = Avionics;
})(typeof window !== "undefined" ? window : globalThis);
