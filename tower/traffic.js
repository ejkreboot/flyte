/*
 * Traffic simulation for the SFO tower sim: aircraft state machines, ground movement along the taxi graph,
 * approaches, landings, take-offs, the spawner, the safety monitor (incursions, separation, collisions)
 * and scoring. Radio traffic goes out through SIM.radio (radio.js); this file never touches the DOM.
 */
(function (root) {
"use strict";
const F = root.FIELD, PH = root.PHRASES;
const NM = 1852, KT = 0.514444, FT = 0.3048, D2R = Math.PI / 180;
const rnd = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[(Math.random() * arr.length) | 0];
const TAN3 = Math.tan(3 * D2R);
const TOUCH = 380;                                   // touchdown point, metres past the threshold

const RATES = { light: { arr: 22, dep: 18 }, moderate: { arr: 34, dep: 28 }, busy: { arr: 46, dep: 40 } };
const PEN = { incursion: 400, nearmiss: 500, los: 250, wake: 150, goaround: 150, gaSafety: 100, lateHandoff: 80, collision: 2000 };

const SIM = {
  t: 0, ac: [], id: 1, radio: null, cfg: null, over: false,
  stats: null, events: [], alerts: [],
};
root.SIM = SIM;

// ---------- setup ----------
SIM.start = function (cfg) {
  SIM.cfg = cfg; SIM.t = 0; SIM.ac = []; SIM.events = []; SIM.alerts = []; SIM.over = false; SIM.id = 1;
  SIM.stats = { dep: 0, arr: 0, ga: 0, incursion: 0, nearmiss: 0, los: 0, wake: 0, late: 0, delay: 0, maxWait: 0, collision: 0, penalty: 0, score: 0 };
  SIM.rates = RATES[cfg.traffic] || RATES.moderate;
  SIM.wind = { dir: Math.round(rnd(280, 305)), spd: Math.round(rnd(8, 17)), gust: 0 };
  if (Math.random() < 0.3) SIM.wind.gust = SIM.wind.spd + Math.round(rnd(7, 11));
  SIM.atis = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"[(Math.random() * 20) | 0];
  SIM.clock0 = (16 * 3600) + ((Math.random() * 4) | 0) * 900;
  for (const st of F.standList) { st.busy = null; st.res = null; }
  SIM.lastArr = { "28L": -999, "28R": -999 }; SIM.lastDepRoll = {};
  SIM.nextArr = 25; SIM.nextDep = 12;
  // parked aircraft at roughly half the gates
  for (const st of F.standList) if (Math.random() < 0.55) parkAt(st, makeFlight(st.area));
  // a few arrivals already on final, spaced out
  spawnArrival("28L", 7.5); spawnArrival("28R", 9.5);
};

function weightedAirline(area) {
  const opts = PH.AIRLINES.filter((a) => !area || a.areas.includes(area));
  const list = opts.length ? opts : PH.AIRLINES;
  let w = list.reduce((s, a) => s + a.w, 0), r = Math.random() * w;
  for (const a of list) { r -= a.w; if (r <= 0) return a; }
  return list[0];
}
function makeFlight(area) {
  const al = weightedAirline(area);
  const type = pick(al.fleet), T = PH.TYPES[type];
  let num;
  do { num = al.icao === "SKW" ? Math.round(rnd(5000, 5999)) : T.wake === "M" ? Math.round(rnd(100, 2499)) : Math.round(rnd(1, 99)) * (Math.random() < 0.5 ? 1 : 10) + (Math.random() < 0.3 ? 800 : 0); }
  while (SIM.ac.some((a) => a.icao === al.icao && a.num === num));
  return { icao: al.icao, tel: al.tel, tel_key: PH.AIRLINES.find((a) => a.tel === al.tel).icao, num, type, T,
    wake: T.wake, span: T.span, len: T.len, halfLen: T.len / 2, cs: al.icao + num, areas: al.areas, voice: (Math.random() * 1000) | 0 };
}
function newAc(fl, kind) {
  const ac = Object.assign({ id: SIM.id++, kind, x: 0, y: 0, hdg: 0, gs: 0, alt: 0, vs: 0, airborne: false, freq: "GND",
    phase: "", mv: null, req: null, clr: {}, holdPos: false, wait: 0, flags: {}, born: SIM.t }, fl);
  SIM.ac.push(ac); return ac;
}
function parkAt(st, fl) {
  const ac = newAc(fl, "dep");
  const p = F.standPark(st, ac.halfLen);
  ac.x = p.x; ac.y = p.y; ac.hdg = p.hdg; ac.stand = st.name; ac.phase = "parked"; st.busy = ac.id;
  ac.callAt = Infinity;
  return ac;
}

// ---------- spawner ----------
function spawnArrival(rwy, dNm) {
  const fl = makeFlight(null);
  const ac = newAc(fl, "arr");
  const r = F.rw[rwy];
  ac.rwy = rwy; ac.phase = "final"; ac.freq = "APP"; ac.airborne = true;
  ac.d = dNm * NM; ac.hdg = r.hdg;
  ac.gs = (dNm > 5 ? 170 : ac.T.vapp + 10) * KT;
  ac.x = r.thr.x - r.ux * ac.d; ac.y = r.thr.y - r.uy * ac.d; ac.alt = (ac.d * TAN3) / FT + 50;
  ac.callD = rnd(8.2, 10) * NM;
  if (dNm < 9) { ac.callD = ac.d + 1; }
  // gate: one free in the airline's areas
  const free = F.standList.filter((s) => !s.busy && !s.res);
  const mine = free.filter((s) => fl.areas.includes(s.area));
  const st = pick(mine.length ? mine : free);
  if (st) { st.res = ac.id; ac.gate = st.name; }
  SIM.lastArr[rwy] = SIM.t;
  return ac;
}
function spawnTick() {
  const busyFinal = (rwy) => SIM.ac.filter((a) => a.kind === "arr" && a.rwy === rwy && a.phase === "final");
  if (SIM.t >= SIM.nextArr) {
    const cands = ["28L", "28R"].map((rwy) => {
      const last = busyFinal(rwy).reduce((m, a) => Math.max(m, a.d), -1);
      return { rwy, room: 12 * NM - last };
    }).filter((c) => c.room > 3.2 * NM).sort((a, b) => b.room - a.room);
    if (cands.length) {
      spawnArrival(cands[0].rwy, 12);
      SIM.nextArr = SIM.t + (3600 / SIM.rates.arr) * rnd(0.65, 1.35);
    } else SIM.nextArr = SIM.t + 10;
  }
  if (SIM.t >= SIM.nextDep) {
    const parked = SIM.ac.filter((a) => a.kind === "dep" && a.phase === "parked" && a.callAt === Infinity && (!a.parkedAt || SIM.t - a.parkedAt > 1500));
    if (parked.length) {
      const ac = pick(parked); ac.callAt = SIM.t + rnd(0, 6);
      const r = Math.random();
      ac.rwy = ac.wake === "H" || ac.wake === "J" ? (r < 0.6 ? "28L" : "01R") : r < 0.62 ? "01R" : "01L";
      ac.sid = ac.rwy.startsWith("28") ? pick([300, 310]) : pick([95, 110, 290]);
    }
    SIM.nextDep = SIM.t + (3600 / SIM.rates.dep) * rnd(0.6, 1.4);
  }
  // turnaround: arrivals parked for a while become departures again (only matters in long shifts)
}

// ---------- radio helpers ----------
function call(ac, msg, req, opt = {}) {
  if (ac.calling && !opt.force) return;
  ac.calling = true;
  const ph = ac.phase, fq = ac.freq;
  // a queued call that events have overtaken is dropped (the pilot would not make it any more)
  const valid = opt.force ? null : () => !ac.gone && ac.phase === ph && ac.freq === fq && !ac.pending;
  SIM.radio.transmit(msg, { ac, valid, onStart: () => { if (req) ac.req = { type: req, t0: SIM.t, rep: ac.req && ac.req.type === req ? ac.req.rep + 1 : 0 }; }, onEnd: () => { ac.calling = false; } });
}
function issue(ac, atc, rb, effect, delay = [0.4, 1.2]) {
  ac.req = null;
  ac.pending = (ac.pending || 0) + 1;
  SIM.radio.transmit(atc, { ac, prio: true, onEnd: () => {
    SIM.radio.transmit(rb, { ac, prio: true, gap: rnd(delay[0], delay[1]), onStart: () => { ac.pending--; if (effect) effect(); } });
  } });
  if (SIM.onIssue) SIM.onIssue(ac);
}
SIM.issue = issue;

function event(kind, text, pts, ac) {
  const e = { t: SIM.t, kind, text, pts: pts || 0, ac: ac && ac.cs };
  SIM.events.push(e);
  if (pts < 0) SIM.stats.penalty -= pts;
  if (SIM.onEvent) SIM.onEvent(e);
}
function alert(key, msg, text, ac) {
  if (SIM.alerts.some((a) => a.key === key && SIM.t - a.t < 25)) return;
  SIM.alerts.push({ key, t: SIM.t, text, ac: ac && ac.id });
  SIM.radio.alert(msg);
  if (SIM.onAlert) SIM.onAlert(text);
}

// ---------- geometry helpers ----------
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
function inZone(ac, pair, inset = 8) { return F.segDist(ac, F.pairs[pair]) < F.holdDist - inset; }
function zonePairs(ac) { return F.zonesAt(ac, 8); }
SIM.onRunway = function (ac, des) { return !ac.airborne && inZone(ac, F.rw[des].pair); };

// ---------- movement on the taxi graph ----------
// mv = { path, s, back (pushback), holds, endS, vmax, onEnd }
function setMove(ac, path, opt = {}) {
  ac.mv = { path, s: 0, back: !!opt.back, holds: opt.holds || [], endS: opt.endS ?? path.len, vmax: opt.vmax || (ac.wake === "M" ? 9 : 8),
    onEnd: opt.onEnd, tug: !!opt.tug, done: false, blockT: 0 };
}
function nextHold(ac) {
  const m = ac.mv; if (!m) return null;
  for (const h of m.holds) if (!h.cleared && h.s - ac.halfLen - 3 > m.s - 2) return h;
  return null;
}
SIM.nextHold = nextHold;
function holdStopS(ac, h) { return h.s - ac.halfLen - 3; }

// traffic on our path ahead: distance along the path to the first point another ground aircraft occupies
function blocker(ac) {
  const m = ac.mv, near = [];
  for (const o of SIM.ac) {
    if (o === ac || o.airborne || o.phase === "parked" || o.gone || o.gs > 22) continue;
    if (dist(o, ac) < 260) near.push(o);
  }
  if (!near.length) return null;
  const look = Math.min(160, (m.back ? m.endS : m.path.len) - m.s + ac.halfLen);
  for (let d = ac.halfLen * 0.6; d <= look; d += 5) {
    const p = F.at(m.path, m.s + (d));
    for (const o of near) {
      const r = (o.span * 0.35 + ac.span * 0.15) + 4;
      if (dist(p, o) < Math.max(r, o.halfLen * 0.8)) {
        // ignore an aircraft that is behind us (we can see it only because the path curls back)
        const fx = Math.sin(ac.hdg * D2R) * (m.back ? -1 : 1), fy = Math.cos(ac.hdg * D2R) * (m.back ? -1 : 1);
        if ((o.x - ac.x) * fx + (o.y - ac.y) * fy < 0) continue;
        return { o, d: d - ac.halfLen - o.halfLen * 0.5 };
      }
    }
  }
  return null;
}

function moveGround(ac, dt) {
  const m = ac.mv;
  if (m.tug) {               // tug swings the nose to the taxi heading before the aircraft moves off
    const want = F.at(m.path, Math.min(m.path.len, 12)).hdg, d = F.angDiff(ac.hdg, want);
    if (Math.abs(d) > 3) { ac.hdg = (ac.hdg + Math.sign(d) * Math.min(Math.abs(d), 9 * dt) + 360) % 360; ac.gs = 0; return; }
    m.tug = false;
  }
  let stopS = m.endS;
  const h = nextHold(ac);
  if (h) stopS = Math.min(stopS, holdStopS(ac, h));
  if (ac.holdPos) stopS = Math.min(stopS, m.s + ac.gs * ac.gs / 2.4);
  let vmax = m.back ? 1.6 : m.vmax;
  if (!m.back) {
    const turn = F.turnAhead(m.path, m.s, 40);
    if (turn > 70) vmax = Math.min(vmax, 3.2); else if (turn > 30) vmax = Math.min(vmax, 5);
  }
  const rem = stopS - m.s;
  let vt = Math.min(vmax, Math.sqrt(2 * 0.9 * Math.max(0, rem - 0.3)));
  let b = blocker(ac);
  if (!b) {
    const fx = Math.sin(ac.hdg * D2R) * (m.back ? -1 : 1), fy = Math.cos(ac.hdg * D2R) * (m.back ? -1 : 1);
    for (const o of SIM.ac) {
      if (o === ac || o.airborne || o.phase === "parked" || o.gone || o.gs > 22) continue;
      const dx = o.x - ac.x, dy = o.y - ac.y, dd = Math.hypot(dx, dy);
      if (dd < ac.halfLen + o.halfLen * 0.7 + 12 && (dx * fx + dy * fy) / (dd || 1) > 0.45) { b = { o, d: 0 }; break; }
    }
  }
  ac.blockedBy = null;
  if (b) {
    const gap = b.d - 10;
    vt = Math.min(vt, Math.sqrt(2 * 0.9 * Math.max(0, gap)));
    if (gap < 25) ac.blockedBy = b.o.id;
  }
  const a = vt > ac.gs ? 0.5 : -Math.min(2.5, Math.max(0.8, (ac.gs * ac.gs) / (2 * Math.max(0.5, rem))));
  ac.gs = Math.max(0, Math.min(vt > ac.gs ? vt : Infinity, ac.gs + a * dt));
  if (vt <= 0.05 && ac.gs < 0.3) ac.gs = 0;
  m.s = Math.min(m.endS, m.s + ac.gs * dt);
  const p = F.at(m.path, m.s);
  ac.x = p.x; ac.y = p.y;
  const want = m.back ? (p.hdg + 180) % 360 : p.hdg;
  const dh = F.angDiff(ac.hdg, want);
  ac.hdg = (ac.hdg + Math.sign(dh) * Math.min(Math.abs(dh), Math.max(30, ac.gs * 12) * dt) + 360) % 360;
  // dead-lock bookkeeping
  if (ac.gs < 0.2 && b && b.o.blockedBy === ac.id) m.blockT += dt; else m.blockT = 0;
  if (m.blockT > 12 && !ac.flags.blockCall) { ac.flags.blockCall = true; call(ac, PH.PILOT.blocked(ac), "blocked"); }
  if (m.s >= m.endS - 0.6 && ac.gs < 0.6 && !m.done && !ac.holdPos) { m.s = m.endS; m.done = true; ac.gs = 0; if (m.onEnd) m.onEnd(); }
}

// ---------- commands ----------
// Taxi route options from the aircraft's present position to a runway or its gate.
SIM.taxiOptions = function (ac, rwy) {
  let start, first = { x: ac.x, y: ac.y }, opt = {};
  let goal, standName = null;
  if (ac.kind === "dep") goal = F.entryNode(rwy || ac.rwy);
  else { standName = ac.gate; goal = F.stands[ac.gate].nodes[0]; opt.stand = ac.gate; }
  if (ac.stand) opt.fromStand = ac.stand;
  if (ac.phase === "taxiReq") start = { node: ac.pushX, hdg: null };
  else if (ac.mv && ac.mv.path && !ac.mv.back) {
    // continue from the next node ahead on the present path
    const m = ac.mv, p = F.at(m.path, m.s), pts = m.path.pts;
    let i = p.i + 1; while (i < pts.length && pts[i].n == null) i++;
    let j = p.i; while (j >= 0 && pts[j].n == null) j--;
    if (i < pts.length && j >= 0 && ac.gs > 0.5) start = { from: pts[j].n, to: pts[i].n };
    else start = { node: nearestNode(ac), hdg: ac.gs > 0.5 ? ac.hdg : null };
    if (ac.phase === "clear" && ac.exitFrom != null) start = { from: ac.exitFrom, to: ac.exitTo };
  } else start = { node: nearestNode(ac), hdg: null };
  // avoid taxiing head-on into traffic already routed the other way along the same taxiway
  const used = new Map();
  for (const o of SIM.ac) {
    if (o === ac || o.gone || !o.mv || o.mv.back || o.mv.done || o.airborne) continue;
    const pts = o.mv.path.pts, i0 = F.at(o.mv.path, o.mv.s).i;
    let prev = null;
    for (let i = i0; i < pts.length; i++) { const n = pts[i].n; if (n == null) continue; if (prev != null) used.set(prev + ">" + n, 1); prev = n; }
  }
  opt.against = (a, b, e) => (used.has(b + ">" + a) ? 250 + e.len * 2 : used.has(a + ">" + b) ? 0 : 0);
  const opts = F.routeOptions(start, goal, opt, 3);
  return opts.map((o) => {
    const path = F.makePath(first, o.nodes);
    const holds = F.findHolds(path);
    let endS = path.len;
    if (ac.kind === "arr") endS = Math.max(0, path.len - (ac.halfLen + 4));
    return { via: o.via, len: o.len, path, holds, endS, rwy: rwy || ac.rwy, gate: standName };
  });
};
function nearestNode(ac) {
  let best = 0, bd = Infinity;
  F.nodes.forEach((p, i) => { if (!F.adj[i].some((e) => e.kind === "t" || e.kind === "l")) return; const d = Math.hypot(p.x - ac.x, p.y - ac.y); if (d < bd) { bd = d; best = i; } });
  return best;
}

// Commands available for an aircraft right now: [{ id, label, hot }]
SIM.commands = function (ac) {
  const c = [], req = ac.req ? ac.req.type : null, P = ac.phase;
  const add = (id, label, hot, extra) => c.push({ id, label, hot: !!hot, ...extra });
  if (ac.gone || ac.pending) return c;
  if (ac.freq === "GND") {
    if (ac.kind === "dep" && (P === "pushReq" || P === "pushHold")) { add("push", "Pushback approved", req === "push"); if (P === "pushReq") add("holdGate", "Hold · expect delay"); }
    if (ac.kind === "dep" && (P === "taxiReq" || P === "taxi")) add("taxi", P === "taxi" ? "Re-route…" : "Taxi to runway…", req === "taxi");
    if (ac.kind === "arr" && (P === "clear" || P === "taxi")) add("taxi", P === "taxi" ? "Re-route…" : `Taxi to gate ${ac.gate}…`, req === "taxiIn");
  }
  if ((ac.freq === "GND" || ac.freq === "TWR") && P === "taxi") {
    const h = nextHold(ac);
    if (h && !h.lineup && h.s - ac.mv.s < 900) add("cross", "Cross " + h.say.map(PH.rwTxt).join(" & "), req === "cross");
    if (ac.holdPos) add("cont", "Continue taxi", req === "blocked"); else add("hold", "Hold position", req === "blocked");
  }
  if (ac.kind === "dep" && ac.freq === "GND" && (P === "taxi" || P === "holdShort")) add("toTower", "Contact tower", req === "handoff");
  if (ac.kind === "dep" && ac.freq === "TWR") {
    const h = nextHold(ac);
    const nearLineup = (P === "holdShort") || (P === "taxi" && h && h.lineup && h.s - ac.mv.s < 400);
    if (nearLineup || P === "lined") {
      if (!ac.clr.luaw && P !== "lined") add("luaw", "Line up and wait");
      if (!ac.clr.to) add("cto", "Cleared for takeoff", req === "depClr");
      if (P !== "lined" && (ac.clr.luaw || ac.clr.to)) add("holdShort", "Hold short " + PH.rwTxt(ac.rwy));
    }
    if ((P === "lined" || P === "lineup") && ac.clr.to && !ac.rolling) add("cancelTo", "Cancel takeoff clearance");
    if (P === "climb") add("toDep", "Contact departure", req === "handoffDep");
  }
  if (ac.kind === "arr" && ac.freq === "TWR") {
    if (P === "final") {
      if (!ac.clr.land) { add("ctl", "Cleared to land " + PH.rwTxt(ac.rwy), req === "land"); if (!ac.clr.cont) add("contApp", "Continue"); }
      add("ga", "Go around");
    }
    if (P === "rollout" || P === "exiting" || P === "clear") add("toGnd", "Contact ground", req === "handoffArr");
  }
  return c;
};

SIM.run = function (ac, id, arg) {
  const A = PH.ATC, R = PH.RB;
  switch (id) {
    case "push": {
      issue(ac, A.push(ac), R.push(ac), () => setTimeout0(rnd(3, 7), () => startPush(ac)));
      break;
    }
    case "holdGate": issue(ac, A.holdGate(ac), R.holdPos(ac), () => { ac.phase = "pushHold"; ac.reCall = SIM.t + rnd(90, 150); }); break;
    case "taxi": {
      const o = arg; if (!o) return;
      const hs = o.holds.find((h) => !h.lineup && !h.cleared);
      const msg = ac.kind === "dep" ? A.taxiRwy(ac, o.rwy, o.via, hs && hs.say[0]) : A.taxiGate(ac, o.gate, o.via, hs && hs.say[0]);
      const rb = ac.kind === "dep" ? R.taxiRwy(ac, o.rwy, o.via, hs && hs.say[0]) : R.taxiGate(ac, o.gate, o.via, hs && hs.say[0]);
      issue(ac, msg, rb, () => startTaxi(ac, o));
      break;
    }
    case "cross": {
      const h = nextHold(ac); if (!h) return;
      issue(ac, A.cross(ac, h.say), R.cross(ac, h.say), () => { h.cleared = true; h.clearedAt = SIM.t; });
      break;
    }
    case "hold": issue(ac, A.holdPos(ac), R.holdPos(ac), () => { ac.holdPos = true; }); break;
    case "cont": issue(ac, A.contTaxi(ac), R.contTaxi(ac), () => { ac.holdPos = false; ac.flags.blockCall = false; }); break;
    case "toTower": issue(ac, A.toTower(ac), R.toTower(ac), () => { ac.freq = "TWR"; ac.flags.towerCallAt = SIM.t + rnd(3, 6); }); break;
    case "luaw": issue(ac, A.luaw(ac, ac.rwy), R.luaw(ac, ac.rwy), () => { ac.clr.luaw = true; clearLineupHold(ac); }); break;
    case "cto": issue(ac, A.cto(ac, ac.rwy, SIM.wind), R.cto(ac, ac.rwy), () => { ac.clr.to = true; ac.clr.luaw = true; ac.toAt = SIM.t + rnd(3, 6); clearLineupHold(ac); }); break;
    case "holdShort": issue(ac, A.holdShort(ac, ac.rwy), R.holdShort(ac, ac.rwy), () => { ac.clr.to = false; ac.clr.luaw = false; const h = ac.mv && ac.mv.holds.find((x) => x.lineup); if (h && h.s - ac.halfLen - 3 > ac.mv.s + ac.gs * ac.gs / 2) h.cleared = false; }); break;
    case "cancelTo": issue(ac, A.cancelTo(ac), R.cancelTo(ac), () => { if (!ac.rolling) ac.clr.to = false; }); break;
    case "toDep": issue(ac, A.toDeparture(ac), R.toDeparture(ac), () => { handedDep(ac); }); break;
    case "ctl": issue(ac, A.ctl(ac, ac.rwy, SIM.wind), R.ctl(ac, ac.rwy), () => { ac.clr.land = true; }); break;
    case "contApp": issue(ac, A.cont(ac, arrNumber(ac)), R.cont(ac), () => { ac.clr.cont = true; ac.reCallD = rnd(2.3, 3.2) * NM; }); break;
    case "ga": issue(ac, A.ga(ac), R.ga(ac), () => goAround(ac, "atc")); break;
    case "toGnd": issue(ac, A.toGround(ac), R.toGround(ac), () => { ac.freq = "GND"; ac.flags.gndCallAt = SIM.t + rnd(3, 6); }); break;
  }
};
function arrNumber(ac) {
  return 1 + SIM.ac.filter((a) => a.kind === "arr" && a.phase === "final" && a.rwy === ac.rwy && a.d < ac.d).length;
}
const timers = [];
function setTimeout0(sec, fn) { timers.push({ t: SIM.t + sec, fn }); }

function clearLineupHold(ac) {
  if (!ac.mv) return;
  for (const h of ac.mv.holds) if (h.lineup) h.cleared = true;
  if (ac.phase === "holdShort") { ac.phase = "taxi"; }
}

function startPush(ac) {
  const st = F.stands[ac.stand];
  const pp = F.pushPath(st, ac.halfLen);
  ac.pushX = pp.X;
  ac.phase = "pushing";
  setMove(ac, pp.path, { back: true, onEnd: () => {
    ac.phase = "pushed"; ac.gs = 0; st.busy = null;
    setTimeout0(rnd(12, 30), () => { if (ac.phase === "pushed") { ac.phase = "taxiReq"; call(ac, PH.PILOT.taxiReq(ac), "taxi"); } });
  } });
  ac.mv.endS = pp.path.len;
}
function startTaxi(ac, o) {
  const wasPushed = ac.phase === "taxiReq";
  ac.holdPos = false; ac.flags.blockCall = false;
  // keep crossing clearances already given for the same runway pair
  setMove(ac, o.path, { holds: o.holds, endS: o.endS, tug: wasPushed, onEnd: () => taxiEnd(ac) });
  ac.route = o;
  if (ac.kind === "dep") { ac.rwy = o.rwy; if (ac.clr.luaw || ac.clr.to) clearLineupHold(ac); }
  ac.phase = "taxi";
}
function taxiEnd(ac) {
  if (ac.kind === "arr") {
    ac.phase = "parked"; ac.gone = false; ac.gs = 0;
    const st = F.stands[ac.gate]; if (st) { st.busy = ac.id; st.res = null; }
    ac.stand = ac.gate; ac.parkedAt = SIM.t;
    SIM.stats.arr++; event("good", `${ac.cs} on blocks at ${ac.gate}`, 100, ac);
    // turnaround: becomes a departure later
    ac.kind = "dep"; ac.callAt = Infinity; ac.freq = "GND"; ac.req = null; ac.clr = {}; ac.mv = null; ac.route = null; ac.flags = {};
    ac.done = true;
  } else {
    // reached the runway entry node: line up
    ac.phase = "lineup";
  }
}
function handedDep(ac) {
  if (ac.freq === "DEP") return;
  ac.freq = "DEP"; ac.req = null;
  SIM.stats.dep++; event("good", `${ac.cs} handed to departure`, 100, ac);
}

function goAround(ac, why) {
  if (ac.phase !== "final") return;
  ac.phase = "ga"; ac.clr = {}; ac.req = null; ac.gaT = SIM.t;
  SIM.stats.ga++;
  if (why === "noclr") event("bad", `${ac.cs} went around: no landing clearance`, -PEN.goaround, ac);
  else if (why === "occupied") event("bad", `${ac.cs} went around: runway ${PH.rwTxt(ac.rwy)} occupied`, -PEN.gaSafety, ac);
  else event("info", `${ac.cs} going around`, 0, ac);
  if (ac.gate && F.stands[ac.gate]) F.stands[ac.gate].res = null;
}

// ---------- per-aircraft update ----------
function updateArrival(ac, dt) {
  const r = F.rw[ac.rwy];
  if (ac.phase === "final") {
    // speed: slow to approach speed inside 5 nm, match a slower aircraft ahead on the same final
    let tgt = ac.d > 5 * NM ? 170 * KT : ac.T.vapp * KT;
    const ahead = SIM.ac.filter((a) => a !== ac && a.kind === "arr" && a.phase === "final" && a.rwy === ac.rwy && a.d < ac.d);
    const lead = ahead.sort((a, b) => b.d - a.d)[0];
    if (lead && ac.d - lead.d < 3 * NM) tgt = Math.min(tgt, lead.gs - 2);
    ac.gs += Math.max(-0.8 * dt, Math.min(0.5 * dt, tgt - ac.gs));
    ac.d -= ac.gs * dt;
    ac.x = r.thr.x - r.ux * ac.d; ac.y = r.thr.y - r.uy * ac.d; ac.hdg = r.hdg;
    ac.alt = Math.max(0, (Math.max(ac.d, -TOUCH) * TAN3) / FT + 50 * Math.max(0, Math.min(1, (ac.d + TOUCH) / TOUCH)));
    if (ac.freq === "APP" && ac.d < ac.callD) { ac.freq = "TWR"; call(ac, PH.PILOT.final(ac, Math.max(2, Math.round(ac.d / NM)), ac.rwy, true), "land"); }
    if (ac.freq === "TWR" && !ac.clr.land && ac.clr.cont && ac.reCallD && ac.d < ac.reCallD) { ac.reCallD = 0; call(ac, PH.PILOT.final(ac, Math.max(2, Math.round(ac.d / NM)), ac.rwy, false), "land"); }
    if (ac.freq === "TWR" && !ac.clr.land && !ac.clr.cont && ac.req && ac.req.type === "land" && SIM.t - ac.req.t0 > 45 && ac.d > 2.2 * NM && !ac.flags.nudged) {
      ac.flags.nudged = true; call(ac, PH.PILOT.final(ac, Math.max(2, Math.round(ac.d / NM)), ac.rwy, false), "land");
    }
    // safety alert for the controller: cleared to land onto an occupied runway
    if (ac.clr.land && ac.d < 1.6 * NM && ac.d > 0) {
      const occ = occupants(ac.rwy, ac);
      if (occ.length) alert("occ" + ac.rwy, PH.ALERT.occupied(ac.rwy), `Runway ${PH.rwTxt(ac.rwy)} occupied — ${ac.cs} on short final`, ac);
    }
    if (ac.d < 0.6 * NM && ac.d > 0.3 * NM && !ac.clr.land && !ac.pending) {
      goAround(ac, "noclr"); call(ac, PH.PILOT.goingAround(ac, false), null, { force: true }); return;
    }
    if (SIM.cfg.assist && ac.clr.land && ac.d < 0.45 * NM && ac.d > 0.2 * NM && occupants(ac.rwy, ac).length) {
      goAround(ac, "occupied"); call(ac, PH.PILOT.goingAround(ac, true), null, { force: true }); return;
    }
    if (ac.d <= -TOUCH) touchdown(ac);
  } else if (ac.phase === "ga") {
    ac.gs = Math.min(185 * KT, ac.gs + 1.2 * dt);
    ac.alt = Math.min(2000, ac.alt + 1500 / 60 * dt);
    if (ac.alt > 900 && !ac.flags.gaTurn) ac.flags.gaTurn = true;
    if (ac.flags.gaTurn) ac.hdg = (ac.hdg - Math.min(3 * dt, Math.abs(F.angDiff(260, ac.hdg)) ) * Math.sign(F.angDiff(260, ac.hdg)) + 360) % 360;
    fly(ac, dt);
    if (SIM.t - ac.gaT > 75) {
      ac.gone = true;
      // re-sequenced: back on final in a few minutes
      setTimeout0(rnd(240, 360), () => {
        const rw = ac.rwy, a2 = spawnArrival(rw, 12);
        Object.assign(a2, { icao: ac.icao, tel: ac.tel, tel_key: ac.tel_key, num: ac.num, cs: ac.cs, type: ac.type, T: ac.T, wake: ac.wake, span: ac.span, len: ac.len, halfLen: ac.halfLen, voice: ac.voice, flags: { repeat: true } });
      });
    }
  } else if (ac.phase === "rollout") {
    const v0 = ac.gs;
    const vx = ac.exit ? (ac.exit.fast ? 12 : 7) : 6;
    const sToExit = ac.exit ? ac.exit.s - ac.s : Infinity;
    let a = -ac.decel;
    if (ac.gs <= vx + 0.3) a = Math.min(0, -(ac.gs * ac.gs - vx * vx) / (2 * Math.max(1, sToExit)));
    const vStop = Math.sqrt(Math.max(0, vx * vx + 2 * ac.decel * Math.max(0, sToExit)));
    if (ac.gs > vStop) a = Math.min(a, -2.8);
    ac.gs = Math.max(vx, ac.gs + a * dt);
    ac.s += (v0 + ac.gs) / 2 * dt;
    ac.x = r.thr.x + r.ux * ac.s; ac.y = r.thr.y + r.uy * ac.s; ac.hdg = r.hdg;
    if (ac.exit && ac.s >= ac.exit.s) {
      const xp = F.exitPath(ac.rwy, ac.exit, ac.halfLen);
      ac.exitFrom = xp.from; ac.exitTo = xp.to; ac.exitName = ac.exit.name;
      ac.phase = "exiting";
      setMove(ac, xp.path, { endS: xp.stop, vmax: Math.max(5, ac.gs), onEnd: () => cleared(ac) });
    } else if (!ac.exit && ac.s > r.len - 100) { ac.gs = 0; ac.phase = "clear"; }
  } else if (ac.phase === "exiting") {
    ac.mv.vmax = Math.max(4, ac.mv.vmax - 0.6 * dt);
    moveGround(ac, dt);
  } else if (ac.phase === "clear") {
    if (ac.freq === "TWR" && !ac.flags.clearCall && SIM.t - ac.clearT > rnd(8, 14)) { ac.flags.clearCall = true; call(ac, PH.PILOT.clearRwy(ac, ac.rwy), "handoffArr"); }
    if (ac.freq === "GND" && ac.flags.gndCallAt && SIM.t > ac.flags.gndCallAt) {
      ac.flags.gndCallAt = 0;
      const others = Object.keys(F.pairs).filter((k) => k !== F.rw[ac.rwy].pair && F.segDist(ac, F.pairs[k]) < F.holdDist + ac.halfLen + 40);
      call(ac, PH.PILOT.arrGround(ac, ac.rwy, ac.exitName, others.length ? F.pairs[others[0]].say : null, ac.gate), "taxiIn");
    }
  } else if (ac.phase === "taxi") {
    if (ac.freq === "TWR" && !ac.flags.clearCall) { ac.flags.clearCall = true; }
    groundTaxiCalls(ac);
    moveGround(ac, dt);
  }
}
function cleared(ac) {
  ac.phase = "clear"; ac.gs = 0; ac.clearT = SIM.t;
  if (ac.freq === "GND") ac.flags.gndCallAt = SIM.t + rnd(2, 5);
}
function touchdown(ac) {
  const r = F.rw[ac.rwy];
  ac.phase = "rollout"; ac.airborne = false; ac.alt = 0; ac.s = TOUCH;
  ac.decel = (ac.wake === "M" ? 1.9 : 1.6) * rnd(0.85, 1.15);
  const vtd = ac.gs;
  const exits = F.exits[ac.rwy];
  const choose = (left) => exits.find((e) => e.left === left && e.s >= TOUCH + (vtd * vtd - (e.fast ? 144 : 49)) / (2 * ac.decel) + 40);
  ac.exit = choose(true) || choose(false) || null;
  // runway incursion check: anything else on this runway that should not be there
  const occ = occupants(ac.rwy, ac);
  if (occ.length) {
    SIM.stats.incursion++;
    event("bad", `Runway incursion: ${ac.cs} landed ${PH.rwTxt(ac.rwy)} with ${occ[0].cs} on the runway`, -PEN.incursion, ac);
    alert("inc" + ac.id, PH.ALERT.occupied(ac.rwy), `Runway incursion ${PH.rwTxt(ac.rwy)}`, ac);
  }
}
// aircraft on a runway (or in its protected zone) that conflict with `ac` landing on / departing from it
function occupants(rwy, ac) {
  const r = F.rw[rwy], pr = r.pair, out = [];
  const sAc = ac.phase === "final" ? -ac.d : F.alongRw(ac, rwy);
  for (const o of SIM.ac) {
    if (o === ac || o.gone || o.phase === "parked") continue;
    if (o.airborne) continue;
    if (!inZone(o, pr, 10)) continue;
    // a preceding aircraft well down the runway and moving away is acceptable (anticipated separation)
    const so = F.alongRw(o, rwy);
    const sameDir = Math.abs(F.angDiff(o.hdg, r.hdg)) < 30;
    if (sameDir && (o.phase === "rollout" || o.phase === "roll") && so - Math.max(TOUCH, sAc) > 1400) continue;
    out.push(o);
  }
  return out;
}
SIM.occupants = occupants;

function groundTaxiCalls(ac) {
  const m = ac.mv; if (!m) return;
  const h = nextHold(ac);
  if (h && !h.lineup && ac.gs < 0.2 && Math.abs(m.s - holdStopS(ac, h)) < 3) {
    if (!h.called) { h.called = SIM.t + rnd(2, 4); }
    if (h.called > 0 && SIM.t > h.called && ac.freq !== "DEP") {
      h.called = -1;
      const at = (ac.route && nearName(ac)) || null;
      call(ac, PH.PILOT.holdingShort(ac, ac.freq, h.say[0], at), "cross");
    }
  }
}
function nearName(ac) {
  let best = null, bd = 40;
  for (const e of F.E) {
    if (e.kind !== "t" || !e.name) continue;
    const a = F.nodes[e.u], b = F.nodes[e.v];
    const dx = b.x - a.x, dy = b.y - a.y, L2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((ac.x - a.x) * dx + (ac.y - a.y) * dy) / L2));
    const d = Math.hypot(a.x + dx * t - ac.x, a.y + dy * t - ac.y);
    if (d < bd) { bd = d; best = e.name; }
  }
  return best;
}

function updateDeparture(ac, dt) {
  const P = ac.phase;
  if (P === "parked") {
    if (SIM.t >= ac.callAt) { ac.phase = "pushReq"; ac.callAt = Infinity; call(ac, PH.PILOT.pushReq(ac, ac.stand, SIM.atis), "push"); }
  } else if (P === "pushHold") {
    if (SIM.t > ac.reCall) { ac.phase = "pushReq"; call(ac, PH.PILOT.pushReq(ac, ac.stand, SIM.atis), "push"); }
  } else if (P === "pushing") moveGround(ac, dt);
  else if (P === "taxi") {
    groundTaxiCalls(ac);
    moveGround(ac, dt);
    const h = nextHold(ac);
    if (h && h.lineup && ac.gs < 0.2 && Math.abs(ac.mv.s - holdStopS(ac, h)) < 3) {
      ac.phase = "holdShort"; ac.holdT = SIM.t;
      if (ac.freq === "TWR") ac.flags.towerCallAt = SIM.t + rnd(2, 4);
      else ac.flags.gndHoldCall = SIM.t + rnd(10, 16);
    }
  } else if (P === "holdShort") {
    if (ac.freq === "GND" && ac.flags.gndHoldCall && SIM.t > ac.flags.gndHoldCall) { ac.flags.gndHoldCall = 0; call(ac, PH.PILOT.holdingShort(ac, "GND", ac.rwy, null), "handoff"); }
    if (ac.freq === "TWR" && ac.flags.towerCallAt && SIM.t > ac.flags.towerCallAt) { ac.flags.towerCallAt = 0; call(ac, PH.PILOT.readyDep(ac, ac.rwy), "depClr"); }
  } else if (P === "lineup") {
    // swing onto the centreline heading
    const r = F.rw[ac.rwy], d = F.angDiff(ac.hdg, r.hdg);
    ac.gs = 0;
    if (Math.abs(d) > 1) ac.hdg = (ac.hdg + Math.sign(d) * Math.min(Math.abs(d), 10 * dt) + 360) % 360;
    else { ac.hdg = r.hdg; ac.phase = "lined"; ac.linedT = SIM.t; if (ac.clr.to && (!ac.toAt || ac.toAt < SIM.t + 2)) ac.toAt = SIM.t + rnd(1, 3); }
  } else if (P === "lined") {
    if (ac.clr.to && SIM.t >= ac.toAt) startRoll(ac);
  } else if (P === "roll") {
    const r = F.rw[ac.rwy];
    ac.gs += (ac.wake === "M" ? 2.0 : 1.55) * dt;
    ac.s += ac.gs * dt;
    ac.x = r.thr.x + r.ux * ac.s; ac.y = r.thr.y + r.uy * ac.s; ac.hdg = r.hdg;
    if (ac.gs >= ac.T.vr * KT) { ac.phase = "climb"; ac.airborne = true; ac.vs = (ac.wake === "M" ? 2400 : 1900) / 60; ac.liftT = SIM.t; }
  } else if (P === "climb") {
    ac.gs = Math.min((ac.alt > 2500 ? 250 : 190) * KT, ac.gs + 1.0 * dt);
    ac.alt += ac.vs * dt;
    const r = F.rw[ac.rwy], fromThr = Math.hypot(ac.x - r.thr.x, ac.y - r.thr.y);
    if (ac.alt > 1200 && fromThr > 2.2 * NM) {
      const d = F.angDiff(ac.hdg, ac.sid);
      ac.hdg = (ac.hdg + Math.sign(d) * Math.min(Math.abs(d), 2.5 * dt) + 360) % 360;
    }
    fly(ac, dt);
    if (ac.freq === "TWR" && fromThr > 4.5 * NM && !ac.flags.fcReq) {
      ac.flags.fcReq = true; SIM.stats.late++;
      event("bad", `${ac.cs} not switched to departure`, -PEN.lateHandoff, ac);
      call(ac, PH.PILOT.freqChange(ac), "handoffDep");
    }
    if (fromThr > 7.5 * NM && ac.freq === "TWR") { ac.freq = "DEP"; ac.req = null; }
    if (fromThr > 13 * NM) ac.gone = true;
  }
}
function startRoll(ac) {
  const r = F.rw[ac.rwy];
  ac.phase = "roll"; ac.rolling = true; ac.s = F.alongRw(ac, ac.rwy); ac.gs = 0.5;
  // incursion: something else on this runway
  const occ = occupants(ac.rwy, ac);
  if (occ.length) {
    SIM.stats.incursion++;
    event("bad", `Runway incursion: ${ac.cs} started takeoff on ${PH.rwTxt(ac.rwy)} with ${occ[0].cs} on the runway`, -PEN.incursion, ac);
    alert("inc" + ac.id, PH.ALERT.occupied(ac.rwy), `Runway incursion ${PH.rwTxt(ac.rwy)}`, ac);
  }
  // an arrival about to land on this runway
  const arr = SIM.ac.find((a) => a.kind === "arr" && a.phase === "final" && a.rwy === ac.rwy && a.d < 1.5 * NM);
  if (arr) {
    SIM.stats.incursion++;
    event("bad", `Takeoff ahead of ${arr.cs} on ${(arr.d / NM).toFixed(1)} mile final`, -PEN.incursion, ac);
    alert("dep" + ac.id, PH.ALERT.conflict(ac.rwy), `Runway ${PH.rwTxt(ac.rwy)} conflict`, ac);
  }
  // wake turbulence: lighter aircraft rolling within 2 minutes of a heavy from the same runway
  const last = SIM.lastDepRoll[ac.rwy];
  if (last && (last.wake === "H" || last.wake === "J") && ac.wake === "M" && SIM.t - last.t < 110) {
    SIM.stats.wake++; event("bad", `Wake turbulence: ${ac.cs} departed ${Math.round(SIM.t - last.t)} s behind a heavy`, -PEN.wake, ac);
  }
  SIM.lastDepRoll[ac.rwy] = { t: SIM.t, wake: ac.wake };
}
function fly(ac, dt) {
  ac.x += Math.sin(ac.hdg * D2R) * ac.gs * dt;
  ac.y += Math.cos(ac.hdg * D2R) * ac.gs * dt;
}

// ---------- safety monitor ----------
const pairFlag = new Map();
function safety() {
  const L = SIM.ac.filter((a) => !a.gone && a.phase !== "parked");
  for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) {
    const a = L[i], b = L[j];
    const d = dist(a, b);
    if (d > 4000) continue;
    const key = a.id < b.id ? a.id + ":" + b.id : b.id + ":" + a.id;
    const lowA = !a.airborne || a.alt < 120, lowB = !b.airborne || b.alt < 120;
    if (lowA && lowB) {
      const ra = Math.max(a.span, a.len) * 0.32, rb = Math.max(b.span, b.len) * 0.32;
      // only runway operations (take-off, landing) can collide: taxiing pilots keep their own spacing
      const f = a.gs > 15 ? a : b.gs > 15 ? b : null;
      if (!f) continue;
      const o = f === a ? b : a;
      if (d < ra + rb) { collide(a, b); return; }
      if (d < ra + rb + 110 && !pairFlag.get(key + "nm") && f.rwy) {
        // near miss: the other aircraft is on the same runway strip, or also at speed on a crossing runway
        const pr = F.rw[f.rwy].pair;
        const onStrip = inZone(o, pr, 25) && Math.abs(F.angDiff(a.hdg, b.hdg)) > 20;
        if (onStrip || (o.gs > 15 && Math.abs(F.angDiff(a.hdg, b.hdg)) > 20)) {
          pairFlag.set(key + "nm", true); SIM.stats.nearmiss++;
          event("bad", `Near collision: ${a.cs} and ${b.cs} (${Math.round(d)} m)`, -PEN.nearmiss, a);
          alert("nm" + key, PH.ALERT.conflict(f.rwy), "Near collision", a);
        }
      }
    }
    // airborne separation inside the tower's airspace
    if (a.airborne && b.airborne && a.alt > 300 && b.alt > 300) {
      const v = Math.abs(a.alt - b.alt);
      if (d < 1600 && v < 700 && !pairFlag.get(key + "los")) {
        const parallel = a.rwy && b.rwy && a.rwy !== b.rwy && a.rwy.slice(0, 2) === b.rwy.slice(0, 2) && d > 250;
        if (!parallel) { pairFlag.set(key + "los", true); SIM.stats.los++; event("bad", `Loss of separation: ${a.cs} and ${b.cs}`, -PEN.los, a); }
      }
    }
  }
  // predicted runway-intersection conflicts (01s x 28s): alert the controller
  const fastOps = L.filter((a) => (a.phase === "roll" || a.phase === "rollout" || (a.phase === "final" && a.d < 1.2 * NM && a.clr.land) || (a.phase === "lined" && a.clr.to)));
  for (let i = 0; i < fastOps.length; i++) for (let j = i + 1; j < fastOps.length; j++) {
    const a = fastOps[i], b = fastOps[j];
    if (!a.rwy || !b.rwy || a.rwy.slice(0, 2) === b.rwy.slice(0, 2)) continue;
    const ta = timeToCross(a, b.rwy), tb = timeToCross(b, a.rwy);
    if (ta != null && tb != null && Math.abs(ta - tb) < 14 && Math.max(ta, tb) < 40)
      alert("x" + Math.min(a.id, b.id) + ":" + Math.max(a.id, b.id), PH.ALERT.conflict(a.rwy), `Intersection conflict: ${a.cs} / ${b.cs}`, a);
  }
}
function timeToCross(ac, otherRwy) {           // seconds until `ac` reaches the centreline of another runway
  const pr = F.pairs[F.rw[otherRwy].pair];
  const hx = Math.sin(ac.hdg * D2R), hy = Math.cos(ac.hdg * D2R);
  // intersection of ac's track with the runway line
  const den = hx * pr.uy - hy * pr.ux; if (Math.abs(den) < 0.1) return null;
  const dx = pr.a.x - ac.x, dy = pr.a.y - ac.y;
  const t = (dx * pr.uy - dy * pr.ux) / den;          // metres along ac's track
  const u = (dx * hy - dy * hx) / den;
  if (t < -40 || -u < -50 || -u > pr.len + 50) return null;
  const v = Math.max(ac.gs, ac.phase === "lined" ? 25 : 3);
  return Math.max(0, t) / v;
}
function collide(a, b) {
  SIM.stats.collision++;
  event("crash", `Collision: ${a.cs} and ${b.cs}`, -PEN.collision, a);
  SIM.radio.alert(PH.ALERT.collision());
  a.crashed = b.crashed = true; a.gs = b.gs = 0;
  SIM.over = "collision";
}

// ---------- main step ----------
let safetyT = 0, delayT = 0;
SIM.step = function (dt) {
  if (SIM.over) return;
  SIM.t += dt;
  for (let i = timers.length - 1; i >= 0; i--) if (SIM.t >= timers[i].t) { const f = timers[i].fn; timers.splice(i, 1); f(); }
  spawnTick();
  for (const ac of SIM.ac) {
    if (ac.gone || ac.crashed) continue;
    if (ac.kind === "arr") updateArrival(ac, dt);
    else updateDeparture(ac, dt);
  }
  safetyT += dt; if (safetyT > 0.25) { safetyT = 0; safety(); }
  // delays: pending requests the controller has not answered
  delayT += dt;
  if (delayT >= 1) {
    for (const ac of SIM.ac) {
      if (ac.gone || !ac.req || ac.pending) continue;
      const w = SIM.t - ac.req.t0;
      if (w > 25) { SIM.stats.delay += delayT; ac.wait += delayT; SIM.stats.maxWait = Math.max(SIM.stats.maxWait, w); }
      // pilots repeat an unanswered call
      if (w > 75 && !ac.calling && ac.req.type !== "land" && ac.req.rep < 2) {
        const again = { push: () => PH.PILOT.pushReq(ac, ac.stand, SIM.atis), taxi: () => PH.PILOT.taxiReq(ac), depClr: () => PH.PILOT.readyDep(ac, ac.rwy),
          handoffArr: () => PH.PILOT.clearRwy(ac, ac.rwy), handoff: () => PH.PILOT.holdingShort(ac, "GND", ac.rwy, null) }[ac.req.type];
        if (again) { ac.req.t0 = SIM.t - 25; call(ac, again(), ac.req.type); }
      }
    }
    delayT = 0;
  }
  SIM.ac = SIM.ac.filter((a) => !a.gone || SIM.t - (a.goneT || (a.goneT = SIM.t)) < 1);
  SIM.stats.score = Math.round((SIM.stats.dep + SIM.stats.arr) * 100 - SIM.stats.penalty - SIM.stats.delay / 3);
  if (SIM.t >= SIM.cfg.shift * 60 && !SIM.over) SIM.over = "shift";
};

SIM.clock = function () {
  const s = Math.floor(SIM.clock0 + SIM.t) % 86400;
  const p = (n) => String(n).padStart(2, "0");
  return `${p((s / 3600) | 0)}:${p(((s / 60) | 0) % 60)}:${p(s % 60)}`;
};
SIM.status = function (ac) {        // short state text for strips
  const P = ac.phase, h = ac.mv ? nextHold(ac) : null;
  if (ac.kind === "arr" || ac.phase === "final") {
    if (P === "final") return ac.freq === "APP" ? `${(ac.d / NM).toFixed(1)} nm · approach` : `${(ac.d / NM).toFixed(1)} nm final · ${ac.clr.land ? "cleared to land" : ac.clr.cont ? "continue" : "no clearance"}`;
    if (P === "ga") return "going around";
    if (P === "rollout") return "landing roll";
    if (P === "exiting") return "exiting " + (ac.exitName || "");
    if (P === "clear") return ac.freq === "TWR" ? "clear of runway · on tower" : "clear · awaiting taxi";
  }
  switch (P) {
    case "parked": return ac.done ? "on blocks" : "at gate";
    case "pushReq": return "ready to push";
    case "pushHold": return "holding at gate";
    case "pushing": return "pushing back";
    case "pushed": return "starting engines";
    case "taxiReq": return "ready to taxi";
    case "taxi": {
      if (ac.holdPos) return "holding position";
      if (ac.blockedBy) return "waiting for traffic";
      if (h && !h.lineup && ac.gs < 0.3) return "holding short " + h.say.map(PH.rwTxt).join("/");
      return "taxi " + (ac.route && ac.route.via.length ? "via " + ac.route.via.join(" ") : "");
    }
    case "holdShort": return "holding short " + PH.rwTxt(ac.rwy);
    case "lineup": return "lining up";
    case "lined": return ac.clr.to ? "takeoff roll" : "line up and wait";
    case "roll": return "takeoff roll";
    case "climb": return `${Math.round(ac.alt / 100) * 100} ft · ${ac.freq === "TWR" ? "on tower" : "departure"}`;
  }
  return P;
};
SIM.NM = NM; SIM.KT = KT;
})(typeof window !== "undefined" ? window : globalThis);
