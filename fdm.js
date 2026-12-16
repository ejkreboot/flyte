/*
 * Flight dynamics for a Global 6000-class business jet.
 * 6-DOF rigid body, nondimensional aero derivatives, spooling turbofans, oleo landing gear with
 * tyre friction, brakes, reversers, ground spoilers, stall warning/pusher, ground effect.
 *
 * Body axes (three.js style): X = right wing, Y = up, Z = tail (nose points -Z).
 * Quaternion q [w,x,y,z] rotates body -> world. World: x east, y up, z south.
 * Numbers are approximations from public data; this is a game, not a training device.
 */
(function (root) {
"use strict";
const G = 9.80665, KT = 0.514444, FT = 0.3048, LB = 0.45359237, LBF = 4.448222, D2R = Math.PI / 180, R2D = 180 / Math.PI;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;

// ---------------- vectors / quaternions ----------------
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a) => Math.sqrt(dot(a, a));
function qrot(q, v) {
  const w = q[0], x = q[1], y = q[2], z = q[3];
  const tx = 2 * (y * v[2] - z * v[1]), ty = 2 * (z * v[0] - x * v[2]), tz = 2 * (x * v[1] - y * v[0]);
  return [v[0] + w * tx + (y * tz - z * ty), v[1] + w * ty + (z * tx - x * tz), v[2] + w * tz + (x * ty - y * tx)];
}
const qinv = (q) => [q[0], -q[1], -q[2], -q[3]];
function qmul(a, b) {
  return [a[0] * b[0] - a[1] * b[1] - a[2] * b[2] - a[3] * b[3], a[0] * b[1] + a[1] * b[0] + a[2] * b[3] - a[3] * b[2],
    a[0] * b[2] - a[1] * b[3] + a[2] * b[0] + a[3] * b[1], a[0] * b[3] + a[1] * b[2] - a[2] * b[1] + a[3] * b[0]];
}
const qaxis = (ax, ang) => { const s = Math.sin(ang / 2); return [Math.cos(ang / 2), ax[0] * s, ax[1] * s, ax[2] * s]; };
function qnorm(q) { const l = Math.hypot(q[0], q[1], q[2], q[3]); return [q[0] / l, q[1] / l, q[2] / l, q[3] / l]; }
// heading (true, cw from north), pitch (nose up), roll (right wing down) in radians
function qEuler(hdg, pitch, roll) {
  return qmul(qmul(qaxis([0, 1, 0], -hdg), qaxis([1, 0, 0], pitch)), qaxis([0, 0, 1], -roll));
}
function euler(q) {
  const f = qrot(q, [0, 0, -1]), r = qrot(q, [1, 0, 0]), u = qrot(q, [0, 1, 0]);
  let hdg = Math.atan2(f[0], -f[2]); if (hdg < 0) hdg += 2 * Math.PI;
  return { hdg, pitch: Math.asin(clamp(f[1], -1, 1)), roll: Math.atan2(-r[1], u[1]) };
}

// ---------------- atmosphere ----------------
function atmo(h) {
  const hh = clamp(h, -500, 11000), T = 288.15 - 0.0065 * hh;
  const rho = 1.225 * Math.pow(T / 288.15, 4.2559);
  return { T, rho, a: 20.0468 * Math.sqrt(T) };
}

// ---------------- aircraft ----------------
const AC = {
  name: "Global 6000",
  S: 94.95, b: 28.65, c: 3.6,
  bow: 51200 * LB, mtow: 99500 * LB, mlw: 78600 * LB, mzfw: 62700 * LB,
  T0: 14750 * LBF,                     // static thrust per engine, BR710A2-20
  vmca: 100, vmcg: 96, vmo: 340, mmo: 0.89, vlo: 200, vle: 250,
  flaps: [
    { deg: 0, CL0: 0.22, CLmax: 1.40, dCD: 0.000, dCm: 0.000, vfe: 340 },
    { deg: 6, CL0: 0.40, CLmax: 1.75, dCD: 0.008, dCm: -0.020, vfe: 210 },
    { deg: 16, CL0: 0.55, CLmax: 1.92, dCD: 0.022, dCm: -0.040, vfe: 210 },
    { deg: 30, CL0: 0.78, CLmax: 2.08, dCD: 0.058, dCm: -0.075, vfe: 185 },
  ],
  CLa: 5.2, CD0: 0.0185, e: 0.78,
  Cm0: 0.04, Cma: -1.6, Cmq: -25, Cmde: 0.65, Cmtrim: 0.45,
  Clb: -0.10, Clp: -0.50, Clr: 0.12, Clda: 0.045, Cldr: -0.006,
  Cnb: 0.12, Cnp: -0.04, Cnr: -0.17, Cnda: -0.004, Cndr: 0.075,
  CYb: -0.9, CYdr: -0.12,
  engines: [[-1.6, 1.0, 9.0], [1.6, 1.0, 9.0]],
  gear: [
    { id: "N", p: [0, -2.75, -12.0], k: 115e3, c: 26e3, steer: true },
    { id: "L", p: [-2.1, -2.75, 1.0], k: 560e3, c: 95e3 },
    { id: "R", p: [2.1, -2.75, 1.0], k: 560e3, c: 95e3 },
  ],
  contacts: [
    { id: "tail", p: [0, -0.31, 13] }, { id: "tipL", p: [-14.3, -0.6, 2.5] }, { id: "tipR", p: [14.3, -0.6, 2.5] },
    { id: "nose", p: [0, -1.4, -15.5] }, { id: "belly", p: [0, -1.75, -4] }, { id: "belly2", p: [0, -1.75, 5] },
    { id: "podL", p: [-2.4, -0.1, 9] }, { id: "podR", p: [2.4, -0.1, 9] },
  ],
  eye: [-0.55, 0.45, -13.4],
  n1Max: 95.5, n1Rev: 78,
};
AC.AR = (AC.b * AC.b) / AC.S;
AC.K = 1 / (Math.PI * AC.e * AC.AR);
AC.flaps.forEach((f) => {
  f.aS = (f.CLmax - f.CL0) / AC.CLa + 1.5 * D2R;   // alpha at CLmax
  f.aB = f.aS - 3 * D2R;                           // end of linear range
  f.aSS = f.aS - 4.5 * D2R;                        // stick shaker
  f.aPush = f.aS - 2.0 * D2R;                      // stick pusher
  f.CLss = f.CL0 + AC.CLa * f.aSS;
});

function clCurve(a, f) {
  const CLa = AC.CLa;
  if (a < -0.2) { const base = f.CL0 - CLa * 0.2; const fp = 1.8 * Math.sin(a) * Math.cos(a); const w = clamp((-a - 0.2) / 0.3, 0, 1); return lerp(Math.min(base, base + 1.5 * (a + 0.2)) , fp, w); }
  if (a <= f.aB) return f.CL0 + CLa * a;
  if (a <= f.aS) { const d = a - f.aB; return f.CL0 + CLa * f.aB + CLa * d - (CLa * d * d) / (2 * (f.aS - f.aB)); }
  const d = a - f.aS, ps = Math.max(f.CLmax - 3.0 * d, 0.7 * f.CLmax), fp = 1.8 * Math.sin(a) * Math.cos(a);
  return lerp(ps, fp, clamp((a - 0.44) / 0.25, 0, 1));
}
// flap state interpolated between detents
function flapCfg(deg) {
  const F = AC.flaps;
  if (deg <= 0) return F[0];
  for (let i = 1; i < F.length; i++) if (deg <= F[i].deg) {
    const a = F[i - 1], b = F[i], t = (deg - a.deg) / (b.deg - a.deg);
    const o = {};
    for (const k of ["CL0", "CLmax", "dCD", "dCm", "aS", "aB", "aSS", "aPush", "CLss", "vfe"]) o[k] = lerp(a[k], b[k], t);
    o.deg = deg; return o;
  }
  return F[F.length - 1];
}

// ---------------- engines ----------------
function thrustOf(n1, rho, M) {
  const f = Math.pow(clamp((n1 - 22) / (AC.n1Max - 22), 0, 1), 2.4);
  const lapse = Math.pow(rho / 1.225, 0.75) * (1 - 0.40 * M + 0.2 * M * M);
  return Math.max(0, AC.T0 * lapse * (0.035 * (1 - 1.5 * M) + 0.965 * f));
}
function idleN1(s) { return s.wow ? 24 : (s.flapDeg >= 15 || s.gear > 0.5 ? 33 : 29); }

// ---------------- V speeds (KCAS) ----------------
function vsr(massKg, flapIdx) { return Math.sqrt((2 * massKg * G) / (1.225 * AC.S * AC.flaps[flapIdx].CLmax)) / KT; }
function vspeeds(massKg, headwindKt = 0, gustKt = 0, toFlap = 2) {
  const vref = Math.max(1.23 * vsr(massKg, 3), AC.vmca + 8);
  const add = clamp(Math.max(0, headwindKt) / 2 + Math.max(0, gustKt), 5, 20);
  const v2 = Math.max(1.13 * vsr(massKg, toFlap), 1.1 * AC.vmca);
  const vr = Math.max(v2 - 6, 1.05 * AC.vmca);
  const v1 = Math.max(AC.vmcg + 2, vr - 3);
  return {
    vref: Math.round(vref), vapp: Math.round(vref + add), vga: Math.round(Math.max(1.13 * vsr(massKg, 2), 1.1 * AC.vmca)),
    v1: Math.round(v1), vr: Math.round(vr), v2: Math.round(v2), vfto: Math.round(1.25 * vsr(massKg, 0)),
    vss: (fi) => Math.sqrt((2 * massKg * G) / (1.225 * AC.S * AC.flaps[fi].CLss)) / KT,
  };
}

// ---------------- simulation ----------------
class Aircraft {
  constructor(env) {
    this.env = env;    // { groundAt(x,z)->{h,type}, wind(pos,t)->[x,y,z] }
    this.opts = { autoTrim: true, yawDamper: true, pusher: true };
  }
  reset(init) {
    const m = init.mass;
    this.s = {
      t: 0, pos: init.pos.slice(), vel: init.vel.slice(), q: init.q.slice(), w: [0, 0, 0],
      mass: m, fuel: init.fuel,
      n1: [init.n1, init.n1], rev: [0, 0], lever: init.lever, revCmd: false, revLever: 0,
      flapIdx: init.flapIdx, flapDeg: AC.flaps[init.flapIdx].deg, gearDown: init.gearDown, gear: init.gearDown ? 1 : 0,
      sbCmd: 0, sb: 0, gsArmed: true, gsp: 0, trim: init.trim, elev: init.elev || 0, xfer: 0, xferR: 0, ail: 0, rud: 0, steer: 0,
      brakes: 0, parking: false, wow: !!init.onGround, wowMain: !!init.onGround, airTime: init.onGround ? 0 : 10, mainTime: 0,
      alpha: 0, beta: 0, ias: 0, tas: 0, mach: 0, nz: 1, ny: 0, shaker: false, pusher: false, stalled: false,
      crashed: null, events: [], comp: [0, 0, 0], gearPen: [0, 0, 0], groundType: "", rwy: null, contactIds: {},
    };
    this.inertia();
    this.update(0, null);
  }
  inertia() {
    const m = this.s.mass, L = 30.3;
    this.I = [m * Math.pow((L * 0.38) / 2, 2), m * Math.pow((((AC.b + L) / 2) * 0.46) / 2, 2), m * Math.pow((AC.b * 0.25) / 2, 2)];
  }
  // ctl: pitch(+pull) roll(+right) yaw(+right) lever(0..1) brakes(0..1) trimRate(-1..1) steer(-1..1)
  //      hands (pilot is holding an input) trimLaw ("hold" default, "integrate" for the autopilot and tilt yoke)
  step(dt, ctl) {
    const s = this.s;
    if (s.crashed) return;
    s.t += dt;
    // ---- actuators
    const fTarget = AC.flaps[s.flapIdx].deg;
    s.flapDeg += clamp(fTarget - s.flapDeg, -1.6 * dt, 1.6 * dt);
    s.gear = clamp(s.gear + (s.gearDown ? 1 : -1) * dt / 8, 0, 1);
    s.sb += clamp(s.sbCmd - s.sb, -dt, dt);
    const idleL = ctl.lever < 0.08;
    if (s.gsArmed && s.wowMain && s.mainTime > 0.15 && idleL && s.ias > 30) s.gspCmd = 1;
    if (!idleL || s.ias < 25) s.gspCmd = 0;
    s.gsp += clamp((s.gspCmd || 0) - s.gsp, -dt / 1.5, dt / 1.2);
    s.lever = ctl.lever;
    const wantRev = ctl.rev && s.wowMain && idleL;
    for (let i = 0; i < 2; i++) s.rev[i] = clamp(s.rev[i] + (wantRev ? 1 : -1) * dt / 1.6, 0, 1);
    s.revLever = ctl.revLever || 0;
    // pitch: pilot + pusher
    const f = flapCfg(s.flapDeg);
    s.pusher = this.opts.pusher !== false && !s.wow && s.alpha > f.aPush && s.ias > 60;
    // trim: auto-trim takes over input the pilot holds, while backing the elevator off by the same moment, so the total
    // never grows (see the trim block below); xfer is the share of the pilot's yoke now carried by the stabilizer
    const e = euler(s.q);
    const law = ctl.trimLaw || "hold";
    const atOk = this.opts.autoTrim && !s.wow && s.ra > 50 && !s.pusher;
    if (law !== "hold" || !this.opts.autoTrim) { s.xfer = 0; s.xferR = 0; }
    else if (ctl.hands) {
      // only input held steady for a moment is taken over: quick corrections come back out when released
      s.xferR = 0; s.holdT = Math.abs(ctl.pitch - (s.pHold || 0)) > 0.004 ? 0 : (s.holdT || 0) + dt; s.pHold = ctl.pitch;
      const bankF = clamp((25 - Math.abs(e.roll) * R2D) / 15, 0, 1);   // in a turn the back pressure is not trimmed in
      if (atOk && bankF > 0 && s.holdT > 1.5) {
        const du = (ctl.pitch - s.xfer) * bankF * dt / 3.0, k = AC.Cmde / AC.Cmtrim;
        const t1 = clamp(s.trim + k * du, -1, 1);
        s.xfer += (t1 - s.trim) / k; s.trim = t1;
      }
    } else {
      // hands off: the part already trimmed in stays; the rest returns with the yoke
      if (!s.xferR && Math.abs(ctl.pitch) > 1e-4) s.xferR = clamp(s.xfer / ctl.pitch, 0, 1);
      s.xfer = (s.xferR || 0) * ctl.pitch;
      if (Math.abs(ctl.pitch) < 1e-3) { s.xfer = 0; s.xferR = 0; }
    }
    let pcmd = ctl.pitch - (s.xfer || 0);
    if (s.pusher) pcmd = Math.min(pcmd, -0.6);
    s.elev += clamp(pcmd - s.elev, -2.5 * dt, 2.5 * dt);
    s.ail += clamp(ctl.roll - s.ail, -3 * dt, 3 * dt);
    // yaw damper / turn coordinator
    let yd = 0;
    const p = -s.w[2], q = s.w[0], r = -s.w[1];
    if (this.opts.yawDamper && !s.wow && s.tas > 40) {
      const rDes = (G * Math.sin(e.roll)) / Math.max(s.tas, 40);
      yd = clamp(1.6 * (rDes - r) + 2.2 * s.beta, -0.45, 0.45);
    }
    s.rud += clamp(clamp(ctl.yaw + yd, -1, 1) - s.rud, -2 * dt, 2 * dt);
    s.brakes = Math.max(ctl.brakes, s.parking ? 1 : 0);
    // trim
    // "integrate" (autopilot, tilt yoke): trim follows the elevator and adds to it, the AP's integral term
    if (law === "integrate" && atOk && Math.abs(e.roll) < 0.6) s.trim += 0.55 * s.elev * dt;
    s.trim += (ctl.trimRate || 0) * 0.07 * dt;
    s.trim = clamp(s.trim, -1, 1);
    // engines
    for (let i = 0; i < 2; i++) {
      const idle = idleN1(s);
      let tgt = s.rev[i] > 0.9 ? idle + s.revLever * (AC.n1Rev - idle) : idle + s.lever * (AC.n1Max - idle);
      if (s.rev[i] > 0.05 && s.rev[i] < 0.9) tgt = idle;
      const n = s.n1[i], k = 1 / (0.9 + 3.2 * Math.pow(1 - n / 100, 2));
      s.n1[i] += clamp((tgt - n) * k * dt, -12 * dt, 10 * dt);
    }
    // ---- forces & moments
    this.update(dt, ctl);
  }
  // compute forces; if dt>0 integrate
  update(dt, ctl) {
    const s = this.s, env = this.env, m = s.mass;
    const wind = env.wind ? env.wind(s.pos, s.t, s) : [0, 0, 0];
    const qi = qinv(s.q);
    const va = sub(s.vel, wind), vb = qrot(qi, va);
    const V = Math.max(len(vb), 0.01);
    const at = atmo(s.pos[1]);
    const qd = 0.5 * at.rho * V * V;
    const alpha = Math.atan2(-vb[1], -vb[2]), beta = Math.asin(clamp(vb[0] / V, -1, 1));
    s.alpha = alpha; s.beta = beta; s.tas = V; s.mach = V / at.a;
    s.ias = (V * Math.sqrt(at.rho / 1.225)) / KT;
    const f = flapCfg(s.flapDeg);
    // ground under CG for ground effect / radio altitude
    const gc = env.groundAt(s.pos[0], s.pos[2]);
    s.groundH = gc.h; s.groundType = gc.type;
    const mainZ = qrot(s.q, AC.gear[1].p)[1];
    s.ra = (s.pos[1] + mainZ - gc.h) / FT; // radio altitude at the main wheels, ft
    const hw = Math.max(0.5, s.pos[1] - gc.h - 0.8), hb = hw / AC.b, phi = (16 * hb * hb) / (1 + 16 * hb * hb);
    // coefficients
    const p = -s.w[2], q = s.w[0], r = -s.w[1];
    const V2 = Math.max(V, 15) * 2;
    const ph = (p * AC.b) / V2, qh = (q * AC.c) / V2, rh = (r * AC.b) / V2;
    let CL = clCurve(alpha, f) * (1 + 0.10 * (1 - phi)) + 0.35 * s.elev * 0.25 + 4.0 * qh;
    CL -= 0.12 * s.sb + 0.55 * s.gsp;
    const stallDepth = Math.max(0, alpha - f.aS);
    let CD = AC.CD0 + f.dCD + 0.022 * s.gear + 0.035 * s.sb + 0.08 * s.gsp + AC.K * CL * CL * Math.max(0.35, phi)
      + 1.3 * Math.pow(Math.sin(stallDepth), 2) + Math.max(0, s.mach - 0.8) ** 2 * 1.5;
    const CY = AC.CYb * beta + AC.CYdr * s.rud;
    const ailEff = 1 - 0.5 * clamp(stallDepth / 0.1, 0, 1);
    const Cl = AC.Clb * beta + AC.Clp * ph + (AC.Clr + 0.08 * CL) * rh + AC.Clda * s.ail * ailEff + AC.Cldr * s.rud
      + (stallDepth > 0 ? 0.04 * Math.sin(s.t * 1.7 + 0.5) * clamp(stallDepth / 0.05, 0, 1) : 0);
    const Cn = AC.Cnb * beta + AC.Cnp * ph + AC.Cnr * rh + AC.Cnda * s.ail + AC.Cndr * s.rud;
    const Cm = AC.Cm0 + f.dCm + AC.Cma * alpha + AC.Cmq * qh + AC.Cmde * s.elev + AC.Cmtrim * s.trim
      - 0.006 * s.gear + 0.01 * s.sb - 0.03 * (1 - phi) - 0.25 * stallDepth;
    s.shaker = !s.wow && alpha > f.aSS && V > 25;
    s.stalled = alpha > f.aS && !s.wow;
    s.buffet = clamp((alpha - f.aSS) / (f.aS - f.aSS), 0, 1.5) * (s.wow ? 0 : 1) + 0.25 * s.sb * clamp(s.ias / 250, 0, 1);
    // aero force in body
    const vh = mul(vb, 1 / V);
    const up = [0, 1, 0], ld = sub(up, mul(vh, vh[1])), ll = len(ld) || 1;
    const lift = mul(ld, (CL * qd * AC.S) / ll), drag = mul(vh, -CD * qd * AC.S), side = [CY * qd * AC.S, 0, 0];
    let Fb = add(add(lift, drag), side);
    let Mb = [Cm * qd * AC.S * AC.c, -Cn * qd * AC.S * AC.b, -Cl * qd * AC.S * AC.b];
    // engines
    let ff = 0;
    s.thrust = [0, 0];
    for (let i = 0; i < 2; i++) {
      let T = thrustOf(s.n1[i], at.rho, s.mach);
      if (s.rev[i] > 0.05) T = T * (1 - s.rev[i]) - 0.42 * T * s.rev[i];
      s.thrust[i] = T;
      const fe = [0, 0, -T], pe = AC.engines[i];
      Fb = add(Fb, fe); Mb = add(Mb, cross(pe, fe));
      ff += 280 + 3300 * Math.pow(clamp((s.n1[i] - 22) / 73.5, 0, 1), 2.2); // lb/h
    }
    s.ff = ff;
    // gravity & ground (world)
    let Fw = add(qrot(s.q, Fb), [0, -m * G, 0]);
    let Mw = [0, 0, 0];
    let wowN = 0, wowM = 0;
    const ext = s.gear > 0.98;
    const pts = (ext ? AC.gear : []).concat(AC.contacts);
    const wW = qrot(s.q, s.w);
    for (let gi = 0; gi < pts.length; gi++) {
      const g = pts[gi], isGear = gi < (ext ? 3 : 0);
      const rp = qrot(s.q, g.p), pw = add(s.pos, rp);
      const gr = env.groundAt(pw[0], pw[2]);
      const pen = gr.h - pw[1];
      if (isGear) s.gearPen[gi] = Math.max(0, pen);
      if (pen <= 0) { if (s.contactIds[g.id]) s.contactIds[g.id] = 0; continue; }
      const vp = add(s.vel, cross(wW, rp));
      if (!s.contactIds[g.id]) { s.contactIds[g.id] = 1; this.contact(g.id, isGear, vp, gr, pen); if (s.crashed) return; }
      if (gr.type === "water") { this.crash("Ditched in San Francisco Bay"); return; }
      const k = isGear ? g.k : 2.5e6, c = isGear ? g.c : 3e5;
      let N = k * pen * (1 + 3 * pen) - c * vp[1];
      if (N < 0) N = 0;
      if (isGear && pen > 0.6) { this.crash("Landing gear collapsed (overload)"); return; }
      // wheel frame
      const st = g.steer ? s.steer : 0;
      let fw = qrot(s.q, [Math.sin(st), 0, -Math.cos(st)]); fw = [fw[0], 0, fw[2]];
      const fl = len(fw) || 1; fw = mul(fw, 1 / fl);
      const sw = [-fw[2], 0, fw[0]];
      const vl = dot(vp, fw), vs = dot(vp, sw);
      const surf = gr.type === "runway" || gr.type === "paved" ? 1 : 0.55;
      let Fl, Fs;
      if (isGear) {
        const brk = g.id === "N" ? 0 : s.brakes;
        const mu = 0.018 * (surf < 1 ? 4 : 1) + brk * 0.52 * surf;
        Fl = (-mu * N * vl) / (Math.abs(vl) + 0.4);
        Fs = -0.75 * surf * N * clamp(vs / (0.12 * Math.abs(vl) + 0.35), -1, 1);
      } else {
        Fl = (-0.45 * N * vl) / (Math.abs(vl) + 0.5);
        Fs = (-0.45 * N * vs) / (Math.abs(vs) + 0.5);
      }
      const F = [fw[0] * Fl + sw[0] * Fs, N, fw[2] * Fl + sw[2] * Fs];
      Fw = add(Fw, F); Mw = add(Mw, cross(rp, F));
      if (isGear) { if (g.id === "N") wowN = 1; else wowM++; s.comp[gi] = pen; }
    }
    if (!ext) s.comp = [0, 0, 0];
    const wasAir = !s.wowMain;
    s.wow = wowN || wowM > 0; s.wowMain = wowM > 0;
    if (s.wow) s.airTime = 0; else s.airTime += dt;
    s.mainTime = s.wowMain ? s.mainTime + dt : 0;
    // specific forces for instruments
    const Fbody = qrot(qi, add(Fw, [0, m * G, 0]));
    s.nz = Fbody[1] / (m * G); s.ny = Fbody[0] / (m * G);
    if (!dt) return;
    // ---- integrate (semi-implicit Euler)
    const acc = mul(Fw, 1 / m);
    s.vel = add(s.vel, mul(acc, dt));
    s.pos = add(s.pos, mul(s.vel, dt));
    const Mbody = add(Mb, qrot(qi, Mw));
    const I = this.I, w = s.w;
    const Iw = [I[0] * w[0], I[1] * w[1], I[2] * w[2]], gyro = cross(w, Iw);
    s.w = [w[0] + ((Mbody[0] - gyro[0]) / I[0]) * dt, w[1] + ((Mbody[1] - gyro[1]) / I[1]) * dt, w[2] + ((Mbody[2] - gyro[2]) / I[2]) * dt];
    const wq = [0, s.w[0], s.w[1], s.w[2]], dq = qmul(s.q, wq);
    s.q = qnorm([s.q[0] + 0.5 * dq[0] * dt, s.q[1] + 0.5 * dq[1] * dt, s.q[2] + 0.5 * dq[2] * dt, s.q[3] + 0.5 * dq[3] * dt]);
    // fuel
    const burn = (s.ff / 3600) * LB * dt;
    s.fuel = Math.max(0, s.fuel - burn); s.mass -= burn;
    // nosewheel steering command (tiller + pedals): wide at taxi speed, narrow at speed
    const gs = Math.hypot(s.vel[0], s.vel[2]);
    const maxSt = lerp(60, 7, clamp(gs / 22, 0, 1)) * D2R;
    s.steer += clamp((ctl ? clamp(ctl.steer, -1, 1) : 0) * maxSt - s.steer, -0.8 * dt, 0.8 * dt);
    // structural
    if (s.nz > 3.6 || s.nz < -1.8) this.event("overstress", { nz: s.nz });
    if (s.ias > AC.vmo + 45) this.crash("Structural failure (overspeed)");
  }
  contact(id, isGear, vp, gr, pen) {
    const s = this.s, sink = -vp[1], gsKt = Math.hypot(s.vel[0], s.vel[2]) / KT;
    const e = euler(s.q);
    if (gr.type === "water") return this.crash(isGear ? "Landed in the bay" : "Impact with the water");
    if (isGear) {
      if ((id === "L" || id === "R") && s.airTime > 0.8 && !s.tdRecorded) {
        s.tdRecorded = true;
        this.event("touchdown", { sink: sink / FT * 60, ias: s.ias, pos: s.pos.slice(), pitch: e.pitch * R2D, roll: e.roll * R2D,
          hdg: e.hdg * R2D, vel: s.vel.slice(), surface: gr.type, rwy: gr.rwy ? gr.rwy.id : null, gs: gsKt });
      }
      if (id === "N" && s.airTime > 0.8 && !s.wowMain) this.event("nosefirst", { sink: sink / FT * 60 });
      if (sink > 5.8) return this.crash("Landing gear collapsed — touchdown at " + Math.round(sink / FT * 60) + " fpm");
      if (gr.type === "terrain" && gsKt > 50) return this.crash("Off-airport landing");
      return;
    }
    if (id === "tail") { this.event("tailstrike", { sink: sink / FT * 60, pitch: e.pitch * R2D }); if (sink > 3.5) this.crash("Tail strike — aft fuselage impact"); return; }
    if (id === "tipL" || id === "tipR" || id === "podL" || id === "podR") { this.event("wingstrike", { roll: e.roll * R2D }); if (sink > 1.5 || gsKt > 40) this.crash("Wingtip / engine struck the ground"); return; }
    if (gsKt > 25 || sink > 2) this.crash(s.gear < 0.98 ? "Gear-up landing" : gr.type === "terrain" ? "Controlled flight into terrain" : "Fuselage impact");
  }
  event(type, data) {
    const s = this.s;
    const last = s.events.length && s.events[s.events.length - 1];
    if (last && last.type === type && s.t - last.t < 3 && type !== "touchdown") return;
    s.events.push(Object.assign({ type, t: s.t }, data || {}));
  }
  crash(reason) { if (!this.s.crashed) { this.s.crashed = reason; this.event("crash", { reason }); } }
}

// ---------------- trim solver ----------------
// Steady straight flight: IAS (kt), flight path (deg), returns alpha, trim, n1
function trimFor({ mass, flapIdx, gear, ias, gammaDeg, alt }) {
  const at = atmo(alt), V = (ias * KT) / Math.sqrt(at.rho / 1.225), qd = 0.5 * at.rho * V * V, W = mass * G;
  const f = AC.flaps[flapIdx], gam = gammaDeg * D2R, M = V / at.a;
  let a = 0.05, T = W * 0.1;
  for (let it = 0; it < 60; it++) {
    const CLn = (W * Math.cos(gam) - T * Math.sin(a)) / (qd * AC.S);
    a = (CLn - f.CL0) / AC.CLa;
    const CL = clCurve(a, f);
    const CD = AC.CD0 + f.dCD + 0.022 * gear + AC.K * CL * CL;
    T = (CD * qd * AC.S + W * Math.sin(gam)) / Math.cos(a);
  }
  const Cm = AC.Cm0 + f.dCm + AC.Cma * a - 0.006 * gear;
  const Mthr = (-T * 1.0) / (qd * AC.S * AC.c);
  const trim = -(Cm + Mthr) / AC.Cmtrim;
  // n1 for T/2 per engine
  let lo = 20, hi = 100;
  for (let it = 0; it < 40; it++) { const mid = (lo + hi) / 2; if (thrustOf(mid, at.rho, M) * 2 < T) lo = mid; else hi = mid; }
  return { alpha: a, trim, n1: lo, thrust: T, tas: V };
}

const FDM = { G, KT, FT, LB, LBF, D2R, R2D, AC, Aircraft, atmo, qrot, qinv, qmul, qEuler, euler, flapCfg, clCurve, thrustOf, vspeeds, vsr, trimFor, clamp, lerp, add, sub, mul, dot, cross, len };
if (typeof module !== "undefined" && module.exports) module.exports = FDM; else root.FDM = FDM;
})(typeof window !== "undefined" ? window : globalThis);
