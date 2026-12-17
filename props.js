/*
 * Things that stand on and around the airport:
 *   Pier  the approach-light piers of 28L and 28R, laid out from the 2022 aerial photo (walkway left of the centreline, a
 *         stub with a light bar every 100 ft, crossbars, equipment platforms) and styled after cockpit photos
 *   Jets  the parked airliners (airliners.gltf.json, model/build_airliner.py), painted in the shader in fictional
 *         liveries, with the ramp equipment that stands round them
 * Frame: the airport group (x = a along 28L, y up, z = l to its right); a jet's own frame is x forward, z to its right.
 * Depends on THREE (r128), WORLD (data.js) and Ground (ground.js).
 */
(function (root) {
"use strict";
const T = THREE, Wd = WORLD;
let seed = 424243;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

// ---------- coloured boxes and cylinders merged into one geometry ----------
class Kit {
  constructor() { this.p = []; this.n = []; this.c = []; }
  quad(a, b, c, d, n, col) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    if ((uy * vz - uz * vy) * n[0] + (uz * vx - ux * vz) * n[1] + (ux * vy - uy * vx) * n[2] < 0) { const t = b; b = d; d = t; }
    for (const q of [a, b, c, a, c, d]) { this.p.push(q[0], q[1], q[2]); this.n.push(n[0], n[1], n[2]); this.c.push((col >> 16) / 255, (col >> 8 & 255) / 255, (col & 255) / 255); }
  }
  // square bar from p to q, w wide (level) and h deep
  bar(p, q, w, h, col, caps) {
    let d = [q[0] - p[0], q[1] - p[1], q[2] - p[2]]; const L = Math.hypot(...d); if (L < 1e-4) return; d = d.map((x) => x / L);
    let s = Math.abs(d[1]) > 0.999 ? [1, 0, 0] : [-d[2], 0, d[0]]; const m = Math.hypot(...s); s = s.map((x) => x / m);
    const u = [s[1] * d[2] - s[2] * d[1], s[2] * d[0] - s[0] * d[2], s[0] * d[1] - s[1] * d[0]];
    const V = (o, i, j) => [0, 1, 2].map((k) => o[k] + s[k] * i * w / 2 + u[k] * j * h / 2), neg = (a) => a.map((x) => -x);
    this.quad(V(p, 1, -1), V(q, 1, -1), V(q, 1, 1), V(p, 1, 1), s, col); this.quad(V(p, -1, -1), V(q, -1, -1), V(q, -1, 1), V(p, -1, 1), neg(s), col);
    this.quad(V(p, -1, 1), V(q, -1, 1), V(q, 1, 1), V(p, 1, 1), u, col); this.quad(V(p, -1, -1), V(q, -1, -1), V(q, 1, -1), V(p, 1, -1), neg(u), col);
    if (caps) { this.quad(V(p, -1, -1), V(p, 1, -1), V(p, 1, 1), V(p, -1, 1), neg(d), col); this.quad(V(q, -1, -1), V(q, 1, -1), V(q, 1, 1), V(q, -1, 1), d, col); }
  }
  box(x, y, z, sx, sy, sz, col) { this.bar([x - sx / 2, y, z], [x + sx / 2, y, z], sz, sy, col, true); }
  cyl(p, q, r, col, n) {
    n = n || 8; const a = new T.Vector3(...p), b = new T.Vector3(...q), d = b.clone().sub(a).normalize(), u = new T.Vector3(Math.abs(d.y) > 0.9 ? 1 : 0, Math.abs(d.y) > 0.9 ? 0 : 1, 0).cross(d).normalize(), v = d.clone().cross(u);
    const P = (o, t) => o.clone().addScaledVector(u, Math.cos(t) * r).addScaledVector(v, Math.sin(t) * r).toArray();
    for (let i = 0; i < n; i++) {
      const t0 = i / n * 6.28319, t1 = (i + 1) / n * 6.28319, tm = (t0 + t1) / 2, nn = u.clone().multiplyScalar(Math.cos(tm)).addScaledVector(v, Math.sin(tm)).toArray();
      this.quad(P(a, t0), P(b, t0), P(b, t1), P(a, t1), nn, col);
      this.quad(a.toArray(), P(a, t0), P(a, t1), a.toArray(), d.clone().negate().toArray(), col); this.quad(b.toArray(), P(b, t0), P(b, t1), b.toArray(), d.toArray(), col);
    }
  }
  geo() {
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.Float32BufferAttribute(this.p, 3)); g.setAttribute("normal", new T.Float32BufferAttribute(this.n, 3)); g.setAttribute("color", new T.Float32BufferAttribute(this.c, 3));
    return g;
  }
}
const paint = () => new T.MeshLambertMaterial({ vertexColors: true });

// ---------- approach-light piers ----------
const Pier = { LAMP: 4.75, fine: null };
Pier.build = function () {
  const g = new T.Group(), K = new Kit(), F = new Kit(), yD = 3.55;                 // deck level; K: always drawn, F: rails and lamps, near only
  const RED = 0x8a3a32, STEEL = 0x34353a, DECK = 0xa8a297, GREY = 0x8d9092;
  const rail = (a0, l0, a1, l1) => {                                                 // posts, top rail and mid rail
    const L = Math.hypot(a1 - a0, l1 - l0), n = Math.max(1, Math.round(L / 2));
    K.bar([a0, yD + 1.07, l0], [a1, yD + 1.07, l1], 0.08, 0.08, RED); F.bar([a0, yD + 0.55, l0], [a1, yD + 0.55, l1], 0.05, 0.05, RED);
    for (let i = 0; i <= n; i++) { const a = a0 + (a1 - a0) * i / n, l = l0 + (l1 - l0) * i / n; F.bar([a, yD, l], [a, yD + 1.07, l], 0.06, 0.06, RED); }
  };
  const pile = (a, l) => K.cyl([a, -4, l], [a, yD - 0.45, l], 0.2, STEEL, 7);
  const deck = (a0, a1, l0, l1) => {                                                 // slab on two edge beams
    const a = (a0 + a1) / 2, l = (l0 + l1) / 2; K.box(a, yD - 0.06, l, a1 - a0, 0.12, l1 - l0, DECK);
    if (a1 - a0 > l1 - l0) for (const e of [l0 + 0.08, l1 - 0.08]) K.bar([a0, yD - 0.3, e], [a1, yD - 0.3, e], 0.14, 0.36, RED, true);
    else for (const e of [a0 + 0.08, a1 - 0.08]) K.bar([e, yD - 0.3, l0], [e, yD - 0.3, l1], 0.14, 0.36, STEEL, true);
  };
  const lampBar = (a, c, vs) => {                                                    // red frame carrying the lamps, facing the approach
    const v0 = Math.min(...vs) - 0.35, v1 = Math.max(...vs) + 0.35, y = Pier.LAMP;
    for (const h of [0.1, 0.42]) K.bar([a, y - h - 0.12, c + v0], [a, y - h - 0.12, c + v1], 0.09, 0.09, RED, true);
    for (const v of [v0, v1]) F.bar([a, yD, c + v], [a, y - 0.1, c + v], 0.08, 0.08, RED);
    for (const v of vs) { F.cyl([a - 0.16, y, c + v], [a + 0.1, y - 0.02, c + v], 0.11, 0x55585c, 8); F.cyl([a - 0.17, y, c + v], [a - 0.16, y, c + v], 0.095, 0xd8dde0, 8); }
  };
  const five = [-2.1, -1.05, 0, 1.05, 2.1], strips = [];
  for (const r of Wd.RUNWAYS.filter((r) => r.main || r.id === "28R")) {
    const c = r.l, cat2 = !r.main, at = (k) => r.a - 30.48 * k, wl = -3.4, wr = -1.9, shore = -99, end = at(24) - 4;   // walkway edges, left of the centreline
    for (let a = shore; a > end + 1; a -= 15.24) deck(Math.max(end, a - 15.24), a, c + wl, c + wr);
    const bars = cat2 ? [4, 5, 6, 7, 8, 9, 10] : [7, 10];
    // left rail unbroken but for crossbars, right rail open at every stub
    for (let k = 3; k < 24; k++) {
      const hi = k === 3 ? shore : at(k) - 0.8, lo = at(k + 1) + 0.8;
      rail(hi, c + wl + 0.05, bars.includes(k + 1) ? lo : lo - 1.6, c + wl + 0.05); rail(hi, c + wr - 0.05, lo, c + wr - 0.05);
    }
    K.cyl([shore, yD + 0.2, c + wl - 0.12], [end, yD + 0.2, c + wl - 0.12], 0.1, RED, 5); K.cyl([shore, yD - 0.02, c + wl - 0.14], [end, yD - 0.02, c + wl - 0.14], 0.07, GREY, 5);   // conduits
    // bents: a pile under the walkway and one under the light line, braced across
    for (let k = 4; k <= 24; k += 0.5) {
      const a = at(k); pile(a, c + wl + 0.55); pile(a, c + 0.35);
      K.bar([a, yD - 0.62, c + wl - 0.1], [a, yD - 0.62, c + 0.7], 0.3, 0.28, STEEL, true);
      K.bar([a, 0.2, c + wl + 0.55], [a, yD - 0.7, c + 0.35], 0.12, 0.12, STEEL); K.bar([a, yD - 0.7, c + wl + 0.55], [a, 0.2, c + 0.35], 0.12, 0.12, STEEL);
      if (k < 24) K.bar([a, yD - 0.6, c + 0.35], [at(k + 0.5), yD - 0.6, c + 0.35], 0.16, 0.24, STEEL);
    }
    for (let k = 4; k <= 24; k++) {
      const a = at(k), lit = cat2 || (k % 2 === 0 && k <= 14);
      if (bars.includes(k)) {
        const h = cat2 ? (k === 10 ? 17.3 : 16.2) : k === 10 ? 16.2 : 12.5;
        deck(a - 0.75, a + 0.75, c - h, c + h); rail(a - 0.75, c - h, a - 0.75, c + h); rail(a + 0.75, c - h, a + 0.75, c + wl); rail(a + 0.75, c + wr, a + 0.75, c + h); rail(a - 0.75, c - h, a + 0.75, c - h); rail(a - 0.75, c + h, a + 0.75, c + h);
        const n = Math.round(h / 5); for (let i = -n; i <= n; i++) { const l = c + i / n * (h - 1.6); if (Math.abs(l - c + 1.2) > 2.6) pile(a, l); }
        K.box(a + 0.2, yD + 0.6, c + wl - 1, 0.6, 1.2, 1.5, 0x6e211d);                                                 // red equipment cabinet
        if (cat2 && k <= 9) for (const s of [-1, 1]) lampBar(a - 0.85, c, [10.2, 11.2, 12.2].map((v) => s * v));
        if (cat2 && k === 5) for (const s of [-1, 1]) lampBar(a - 0.85, c, [4.6, 5.65, 6.7, 7.75].map((v) => s * v));
        if (k === 10) for (const s of [-1, 1]) lampBar(a - 0.85, c, (cat2 ? [3, 4.5, 6, 7.5, 9, 10.5, 12, 13.5, 15] : [8, 9.05, 10.1, 11.15, 12.2]).map((v) => s * v));
      } else {
        deck(a - 0.75, a + 0.75, c + wr, c + 2.7); rail(a - 0.75, c + wr, a - 0.75, c + 2.7); rail(a + 0.75, c + wr, a + 0.75, c + 2.7); rail(a - 0.75, c + 2.7, a + 0.75, c + 2.7);
      }
      if (lit) lampBar(a - 0.85, c, five);
      if (k >= 10 && (cat2 || (lit && k <= 14))) F.box(a - 0.8, Pier.LAMP + 0.4, c, 0.3, 0.34, 0.4, GREY);              // sequenced flasher
    }
    if (cat2) {                                                                                                         // equipment platform and landing
      deck(-261, -251, c + wr, c + 6.6); for (const a of [-260, -252]) for (const l of [1, 5.8]) pile(a, c + l);
      rail(-261, c + wr, -261, c + 6.6); rail(-251, c + wr, -251, c + 6.6); rail(-261, c + 6.6, -251, c + 6.6);
      K.box(-256.6, yD + 1.3, c + 3.6, 5.2, 2.6, 3, 0xb9b4a8); K.box(-256.6, yD + 2.68, c + 3.6, 5.6, 0.16, 3.4, 0x77736b); K.box(-253.95, yD + 1, c + 3.2, 0.06, 2, 0.9, 0x5b5f63);
      deck(-339, -327, c + wr, c + 0.9); rail(-339, c + 0.9, -327, c + 0.9); K.box(-333, yD + 0.8, c - 0.4, 2.2, 1.6, 1, 0x8f948f);
    }
    strips.push([shore, end, c - 1.3, 4.6]); for (const k of bars) strips.push([at(k) + 1.4, at(k) - 1.8, c, 2 * (cat2 ? 16.2 : k === 10 ? 16.2 : 12.5)]);
  }
  const body = new T.Mesh(K.geo(), paint()), fine = new T.Mesh(F.geo(), paint()); g.add(body, fine); Pier.fine = fine; Pier.group = g;
  // the dark mirror image of the deck on the water
  const S = new Kit(); for (const [a1, a0, l, w] of strips) S.quad([a0, 0, l - w / 2], [a1, 0, l - w / 2], [a1, 0, l + w / 2], [a0, 0, l + w / 2], [0, 1, 0], 0x10181c);
  const sm = paint(); sm.transparent = true; sm.opacity = 0.42; sm.depthWrite = false; sm.polygonOffset = true; sm.polygonOffsetFactor = sm.polygonOffsetUnits = -4;
  const sh = new T.Mesh(S.geo(), sm); sh.position.y = 0.3; sh.renderOrder = 1; g.add(sh);
  return g;
};
const _p = new T.Vector3();
Pier.update = function (cp) { if (Pier.fine) { _p.copy(cp); Pier.group.worldToLocal(_p); Pier.fine.visible = _p.y < 600 && _p.x > -2600 && _p.x < 900 && Math.abs(_p.z) < 1500; } };

// ---------- parked airliners ----------
const Jets = { meshes: null, types: null, sets: [], group: null, gse: null, tick: 0 };
const U = { night: { value: 0 }, hor: { value: new T.Color(0.5, 0.6, 0.7) }, zen: { value: new T.Color(0.05, 0.15, 0.45) } };
Jets.setSky = function (hor, zen, night) { U.hor.value.copy(hor); U.zen.value.copy(zen); U.night.value = night; };
Jets.load = (url) => new Promise((res) => {
  if (!T.GLTFLoader) return res(false);
  new T.GLTFLoader().load(url, (gl) => {
    const m = {}; gl.scene.traverse((o) => { if (o.isMesh) m[o.name] = o.geometry; });
    if (!m.narrow_hi || !m.wide_hi || !m.regional_hi) return res(false);
    Jets.meshes = m; Jets.types = (gl.parser.json.asset.extras || {}).types; res(true);
  }, undefined, () => res(false));
});
// fictional airlines: title, tail, accent, belly, share, painted nacelles, how far the tail colour runs forward
const AIRLINES = [
  ["BAYLINE", 0x12336b, 0x3f8fd6, 0x8f979f, 0.4, 1, 0.80], ["CASCADIA", 0x0e5f5c, 0x9fd3b6, 0xe9ebec, 0.13, 0, 0.82], ["MERIDIAN", 0xa5182a, 0xf0f1f2, 0xbfc4c8, 0.13, 0, 0.86], ["SIERRA", 0xd9661f, 0xf7c64a, 0x2b3f63, 0.1, 1, 0.78],
  ["ALTAIR", 0x23262c, 0xc9a24b, 0xe6e7e8, 0.07, 0, 0.84], ["KESTREL", 0x4b2a6e, 0xd65a8a, 0xd5d7da, 0.06, 1, 0.8], ["TRANSBAY", 0xe9ebec, 0x1d7fc0, 0xdfe2e4, 0.06, 0, 0.9], ["PELICAN", 0x1e8f5a, 0xf3f4f4, 0xaab0b5, 0.05, 0, 0.83],
  ["KorTech", 0x0d1b30, 0x12b8e0, 0x0d1b30, 0, 1, 0.79]];                // flagship: not dealt at random, see Jets.park; large titles and a K on the fin
const KOR = 8, ROWS = 12, FIN = { regional: [5.3, 5, 1.9, 37], narrow: [6, 5.8, 2.2, 36], wide: [9.6, 9, 3.4, 40] };   // fins as in build_airliner.py: height, root and tip chord, sweep
function canvas(w, h) { const c = document.createElement("canvas"); c.width = w; c.height = h; return c; }
let titleTex = null;
function titles() {
  if (titleTex) return titleTex;
  const c = canvas(1024, ROWS * 128), g = c.getContext("2d"); g.fillStyle = "#000"; g.fillRect(0, 0, 1024, ROWS * 128); g.fillStyle = "#fff"; g.textBaseline = "middle";
  AIRLINES.forEach((a, i) => { g.font = (i % 2 && i !== KOR ? "italic " : "") + "bold 104px Arial, Helvetica, sans-serif"; const w = g.measureText(a[0]).width; g.save(); g.translate(8, i * 128 + 66); g.scale(Math.min(1.35, 1000 / w), 1); g.fillText(a[0], 0, 0); g.restore(); });
  // the KorTech emblem in the last two rows: the K's stem in red (painted white), its arms, a chevron, in green (accent)
  g.save(); g.translate(0, (ROWS - 2) * 128); const poly = (f, q) => { g.fillStyle = f; g.beginPath(); q.forEach((p, i) => (i ? g.lineTo(...p) : g.moveTo(...p))); g.closePath(); g.fill(); };
  poly("#f00", [[44, 24], [92, 24], [92, 232], [44, 232]]); poly("#0f0", [[170, 24], [232, 24], [160, 128], [232, 232], [170, 232], [98, 128]]); g.restore();
  titleTex = new T.CanvasTexture(c); titleTex.flipY = false; titleTex.anisotropy = 8; return titleTex;
}
// windows, doors and seams of a fuselage, multiplied over the paint: u = tail 0 .. nose 1, v = round the section from the bottom
function fuselageTex(ty, tn) {
  const L = ty.L, r = ty.r, W = 4096, Hh = 1024, c = canvas(W, Hh), g = c.getContext("2d"), wide = tn === "wide", reg = tn === "regional";
  const X = (s) => (1 - s / L) * W, Yv = (v) => v * Hh, mv = (m) => m / (2 * Math.PI * r) * Hh, mu = (m) => m / L * W;
  g.fillStyle = "#fff"; g.fillRect(0, 0, W, Hh);
  g.fillStyle = "rgba(0,0,0,0.07)"; for (let s = 2.2; s < L * 0.95; s += reg ? 3.1 : 4.2) g.fillRect(X(s), 0, 2, Hh);                           // skin joints
  for (const v of [0.14, 0.22, 0.36, 0.5, 0.64, 0.78, 0.86]) g.fillRect(X(L * 0.86), Yv(v), X(5) - X(L * 0.86), 2);
  const rr = (s, v, w, h, f, round) => { const x = X(s) - mu(w) / 2, y = Yv(v) - mv(h) / 2, R = Math.min(mu(w), mv(h)) * (round || 0.35); g.beginPath(); if (g.roundRect) g.roundRect(x, y, mu(w), mv(h), R); else g.rect(x, y, mu(w), mv(h)); f ? g.fill() : g.stroke(); };
  const doors = wide ? [5.6, L * 0.31, L * 0.56, L * 0.79] : reg ? [4.1, L * 0.79] : [4.4, L * 0.43, L * 0.47, L * 0.84], small = wide || reg ? [] : [1, 2];
  for (const v of [0.3, 0.7]) {
    const up = v < 0.5 ? 1 : -1;
    for (let s = reg ? 5.6 : 6.4; s < L * (reg ? 0.76 : 0.86); s += reg ? 0.79 : 0.53) {
      if (doors.some((d) => Math.abs(s - d) < 0.85)) continue;
      g.fillStyle = "#c3c8cc"; rr(s, v, 0.36, 0.49, 1, 0.45); g.fillStyle = "#1b2026"; rr(s, v, 0.25, 0.36, 1, 0.45);
    }
    g.strokeStyle = "#7d848a"; g.lineWidth = 3;
    doors.forEach((d, i) => { const sm = small.includes(i); rr(d, v - up * mv(sm ? 0.1 : 0.32) / Hh, sm ? 0.55 : 0.95, sm ? 1 : 1.85, 0, 0.18); if (!sm) { g.fillStyle = "#1b2026"; rr(d, v + up * mv(0.12) / Hh, 0.2, 0.3, 1, 0.45); } });
  }
  g.strokeStyle = "#9aa0a5"; g.lineWidth = 3; for (const s of wide ? [L * 0.2, L * 0.7] : [L * 0.27, L * 0.68]) rr(s, 0.815, wide ? 2.7 : reg ? 1 : 1.3, wide ? 1.7 : 1.2, 0, 0.1);    // holds, right side
  g.fillStyle = "#777d82"; for (const v of [0.255, 0.745]) for (const s of [2.4, 2.9]) rr(s, v, 0.1, 0.22, 1, 0.2);                           // probes
  // windscreen: six panes over the upper nose, grey frames between
  const s0 = 3 * r * 0.5, s1 = 3 * r * 0.78;
  for (const [va, vb, k] of [[0.335, 0.395, 1], [0.402, 0.445, 0.5], [0.451, 0.497, 0], [0.503, 0.549, 0], [0.555, 0.598, 0.5], [0.605, 0.665, 1]]) {
    const a = s0 + k * r * 0.2, b = s1 + k * r * 0.42, lo = vb > 0.5 ? vb : va, hi = vb > 0.5 ? va : vb;                  // lower and upper edge
    g.fillStyle = "#8b9095"; g.beginPath(); g.moveTo(X(a - 0.06), Yv(lo)); g.lineTo(X(a + 0.14), Yv(hi)); g.lineTo(X(b + 0.06), Yv(hi)); g.lineTo(X(b + 0.06), Yv(lo)); g.closePath(); g.lineWidth = 5; g.strokeStyle = "#8b9095"; g.stroke();
    g.fillStyle = "#12161a"; g.fill();
  }
  const t = new T.CanvasTexture(c); t.flipY = false; t.anisotropy = 16; return t;
}
const PAINT = `
  float part = floor(vUv.y / 10.0 + 0.001), f = vUv.y - part * 10.0, u = vUv.x, jWin = 0.0, jGloss = 0.75;
  vec4 tx = texture2D(map, vec2(u, clamp(f, 0.0, 1.0))); tx.rgb *= tx.rgb;
  float s = uJet.x * 0.5 - vJ.x, h = (vJ.y - uJet.z) / uJet.y;
  vec3 c = vec3(0.86);
  if (part < 0.5 || part > 8.5) {
    float e = h + 0.46 - 3.4 * smoothstep(0.70, 1.0, s / uJet.x) - (part > 8.5 ? -1.0 : 0.0), q = (s / uJet.x - vLiv.y + 0.05 * h) * 18.0, w = fwidth(e) + 0.004;
    c = mix(vBelly, c, smoothstep(-w, w, e)); c = mix(vAcc, c, smoothstep(0.035, 0.035 + w, abs(e - 0.07)));
    float qw = fwidth(q) + 0.01; c = mix(c, vAcc, smoothstep(-qw, qw, q + 0.55)); c = mix(c, vTail, smoothstep(-qw, qw, q));
    if (part < 0.5) {
      float side = f < 0.5 ? 1.0 : -1.0, kor = step(7.5, vLiv.x), tv = (f < 0.5 ? 0.43 + 0.012 * kor - f : f - 0.57 + 0.012 * kor) / (0.085 + 0.022 * kor), tl = uJet.x * (0.24 + 0.06 * kor), tu = side > 0.0 ? (s - uJet.x * 0.17) / tl : (uJet.x * 0.17 + tl - s) / tl;
      if (tv > 0.0 && tv < 1.0 && tu > 0.0 && tu < 1.0) c = mix(c, vLiv.w > 0.5 ? vAcc : vTail, texture2D(gTitle, vec2(tu, (vLiv.x + tv) / 12.0)).r);
      jWin = step(6.0, s) * smoothstep(0.12, 0.03, tx.r) * step(0.2, f) * step(f, 0.8);
      c *= tx.rgb; jGloss = mix(jGloss, 1.6, smoothstep(0.1, 0.02, tx.r));
    } else c = vBelly;
    c *= 1.0 - 0.18 * smoothstep(-0.3, -1.0, h);
  } else if (part < 2.5) {                                   // wing: slats, flaps, ailerons, spoilers, walkway
    float up = part < 1.5 ? 1.0 : 0.0, l = ln(f, 0.12, 0.002) + ln(f, 0.73 + 0.03 * u, 0.0035) * step(u, 0.97);
    float seg = u < 0.28 ? u / 0.28 : u < 0.68 ? (u - 0.28) / 0.4 : (u - 0.68) / 0.29;
    l += (ln(seg, 0.01, 0.006) + ln(seg, 0.99, 0.006)) * step(0.73, f);
    l += up * step(0.1, u) * step(u, 0.66) * step(0.56, f) * step(f, 0.735) * (ln(f, 0.57, 0.003) + ln(fract(u * 9.0), 0.5, 0.03));
    l += step(f, 0.12) * ln(fract(u * 6.0), 0.5, 0.012);
    l += up * 0.6 * (ln(f, 0.2, 0.003) + ln(f, 0.54, 0.003)) * step(u, 0.6);
    c = mix(vec3(0.62, 0.64, 0.66), vec3(0.80), smoothstep(0.10, 0.12, f)) * (1.0 - 0.55 * min(l, 1.0)); jGloss = mix(0.9, 0.4, step(0.12, f));
    float dirt = texture2D(gDetail, vec2(u * 9.0, f * 0.6)).g; c *= 0.86 + 0.28 * dirt;
  } else if (part < 3.5) { c = vTail; }
  else if (part < 4.5) {                                     // fin: tail colour, two swept bands, rudder
    float b = f * 0.62 - u * 0.8 + 0.18 * sin(u * 3.0 + vLiv.x) + 0.12, w = fwidth(b) + 0.002;
    c = mix(vTail, vAcc, smoothstep(0.10 + w, 0.10, abs(b))); c = mix(c, mix(vTail, vAcc, 0.45), smoothstep(0.03 + w, 0.03, abs(b - 0.19)));
    if (vLiv.x > 7.5) {                                      // KorTech: the K emblem on a plain fin with an accent leading edge
      vec2 k = vec2((uFin.x - vJ.x) * (vJ.z < 0.0 ? 1.0 : -1.0), uFin.y - vJ.y) / uFin.z + 0.5; vec3 em = vec3(0.0);
      if (k.x > 0.0 && k.x < 1.0 && k.y > 0.0 && k.y < 1.0) em = texture2D(gTitle, vec2(k.x * 0.25, (10.0 + 2.0 * k.y) / 12.0)).rgb;
      c = mix(mix(vTail, vAcc, smoothstep(0.17, 0.15, f)), vec3(0.9), em.r); c = mix(c, vAcc, em.g);
    }
    c *= 1.0 - 0.4 * min(1.0, ln(f, 0.68, 0.004) + step(0.68, f) * ln(u, 0.45, 0.004)); c = mix(vec3(0.6), c, smoothstep(0.03, 0.04, f));
  } else if (part < 5.5) { c = mix(vec3(0.62), vec3(0.82), smoothstep(0.06, 0.08, f)) * (1.0 - 0.45 * ln(f, 0.7, 0.004)); jGloss = 0.5; }
  else if (part < 6.5) {                                     // nacelle: bare lip, cowl joints
    c = mix(vec3(0.86), vTail, vLiv.z); c = mix(vec3(0.7), c, smoothstep(0.05, 0.06, u)); c *= 1.0 - 0.4 * min(1.0, ln(u, 0.3, 0.004) + ln(u, 0.66, 0.004) + step(0.3, u) * step(u, 0.66) * ln(f, 0.5, 0.004));
    c *= 1.0 - 0.25 * smoothstep(0.8, 1.0, u);
  } else if (part < 7.5) {                                   // fan face: swept blades
    vec2 d = vec2(u, f) * 2.0 - 1.0; float rr = length(d), an = atan(d.y, d.x) / 6.28318 * 24.0 + rr * 2.2, b = abs(fract(an) - 0.5) * 2.0, aa = clamp(fwidth(an), 0.0, 1.0);
    c = vec3(0.10) + mix(0.30 * smoothstep(0.25, 0.9, b), 0.12, aa) * smoothstep(0.2, 0.4, rr); jGloss = 0.3;
  } else { c = vec3(0.9); jGloss = 0.25; }
  diffuseColor.rgb *= c;`;
const uDetail = { value: null };
function jetMaterial(ty, tn) {
  const fin = FIN[tn];
  const mat = new T.MeshPhongMaterial({ map: fuselageTex(ty, tn), vertexColors: true, specular: 0x555555, shininess: 70, side: T.DoubleSide });
  mat.onBeforeCompile = (sh) => {
    uDetail.value = Ground.tex.detail || null;
    Object.assign(sh.uniforms, { uJet: { value: new T.Vector3(ty.L, ty.r, ty.hc) }, uFin: { value: new T.Vector3(-0.28 * ty.L - fin[0] * 0.5 * Math.tan(fin[3] * Math.PI / 180) - (fin[1] + fin[2]) * 0.27, ty.hc + 0.7 * ty.r + fin[0] * 0.5, (fin[1] + fin[2]) * 0.4) }, gTitle: { value: titles() }, gDetail: uDetail, uNight: U.night, uHor: U.hor, uZen: U.zen });
    const V = "varying vec3 vJ, vTail, vAcc, vBelly; varying vec4 vLiv;\n";
    sh.vertexShader = V + "attribute vec3 aTail, aAcc, aBelly; attribute vec4 aLiv;\n" + sh.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\n vJ = position; vTail = aTail; vAcc = aAcc; vBelly = aBelly; vLiv = aLiv;");
    sh.fragmentShader = V + `uniform vec3 uJet, uFin, uHor, uZen; uniform float uNight; uniform sampler2D gTitle, gDetail;
      float ln(float x, float at, float w) { float fw = fwidth(x) + 1e-6; return clamp(w / fw, 0.0, 1.0) * (1.0 - smoothstep(0.5, 1.0, abs(x - at) / max(w, fw))); }\n` + sh.fragmentShader
      .replace("#include <map_fragment>", PAINT)
      .replace("#include <color_fragment>", "diffuseColor.rgb *= pow(vColor.rgb, vec3(0.6));")          // softened occlusion: the pale ramp bounces light underneath
      .replace("#include <emissivemap_fragment>", "totalEmissiveRadiance += vec3(1.0, 0.78, 0.5) * 0.9 * uNight * jWin * step(0.35, fract(sin(floor(s / 0.53) * 12.99 + vLiv.x * 7.0 + vTail.b * 91.0) * 43758.5));")
      .replace("#include <envmap_fragment>", `
        vec3 vd = normalize(vViewPosition), wr = inverseTransformDirection(reflect(-vd, normal), viewMatrix);          // the sky and the ramp mirrored in the gloss paint
        float fr = 0.04 + 0.96 * pow(1.0 - clamp(dot(vd, normal), 0.0, 1.0), 5.0);
        vec3 refl = mix(uHor, uZen, pow(clamp(wr.y, 0.0, 1.0), 0.45)); refl = mix(refl, uHor * vec3(0.42, 0.40, 0.37), smoothstep(0.03, -0.08, wr.y));
        outgoingLight += refl * min(fr * jGloss, 0.6) * smoothstep(0.15, 0.7, vColor.g);`);
  };
  return mat;
}
Jets.park = function (g, Y, spots) {                                  // spots: { regional|narrow|wide: [[a, l, rotation]] }
  Jets.sets = []; const all = [], show = (tn, n) => (spots[tn] || []).map((s, i) => [Math.hypot(s[0] - 1500, s[1] + 100), i]).sort((p, q) => p[0] - q[0]).slice(0, n).map((x) => x[1]);
  const flag = { regional: [], narrow: show("narrow", 2), wide: show("wide", 1) };          // KorTech's jets stand nearest the runway
  for (const tn of ["regional", "narrow", "wide"]) {
    const sp = spots[tn]; if (!sp || !sp.length) continue;
    const ty = Jets.types[tn], mat = jetMaterial(ty, tn), n = sp.length, lin = (h) => { const c = new T.Color(h).convertSRGBToLinear(); return [c.r, c.g, c.b]; };
    const liv = sp.map((_, me) => { let q = rnd(), i = 0; while (i < KOR - 1 && (q -= AIRLINES[i][4]) > 0) i++; if (flag[tn].includes(me)) i = KOR; const a = AIRLINES[i]; return [...lin(a[1]), ...lin(a[2]), ...lin(a[3]), i, a[6], a[5], i === 6 ? 1 : 0]; });
    const mk = (lod) => {
      const m = new T.InstancedMesh(Jets.meshes[tn + lod], mat, n); m.frustumCulled = false; m.castShadow = m.receiveShadow = true;
      for (const [k, s] of [["aTail", 3], ["aAcc", 3], ["aBelly", 3], ["aLiv", 4]]) m.geometry.setAttribute(k, new T.InstancedBufferAttribute(new Float32Array(n * s), s));
      g.add(m); return m;
    };
    const mats = sp.map((s) => new T.Matrix4().compose(new T.Vector3(s[0], Y, s[1]), new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), s[2]), new T.Vector3(1, 1, 1)));
    Jets.sets.push({ tn, flag: flag[tn], sp, mats, liv, hi: mk("_hi"), lo: mk("_lo"), key: null }); mats.forEach((m) => all.push([m, ty, tn]));
  }
  Jets.group = g; Jets.tick = 0; equip(g, all); Jets.update(null, true);
};
const _v = new T.Vector3();
Jets.update = function (cp, force) {
  if (!Jets.sets.length || (!force && Jets.tick++ % 6)) return;
  if (cp) { _v.copy(cp); Jets.group.worldToLocal(_v); } else _v.set(1e9, 0, 1e9);
  if (Jets.gse && cp) Jets.gse.visible = (_v.x - 2400) ** 2 + (_v.z + 900) ** 2 < 4500 * 4500;
  for (const S of Jets.sets) {
    const near = S.sp.map((s) => (s[0] - _v.x) ** 2 + (s[1] - _v.z) ** 2 + _v.y * _v.y < 650 * 650), key = near.map(Number).join("");
    if (key === S.key) continue; S.key = key;
    const n = [0, 0];
    S.sp.forEach((s, i) => {
      const m = near[i] ? S.hi : S.lo, k = n[+near[i]]++, L = S.liv[i], A = m.geometry.attributes; m.setMatrixAt(k, S.mats[i]);
      A.aTail.setXYZ(k, L[0], L[1], L[2]); A.aAcc.setXYZ(k, L[3], L[4], L[5]); A.aBelly.setXYZ(k, L[6], L[7], L[8]); A.aLiv.setXYZW(k, L[9], L[10], L[11], L[12]);
    });
    for (const [m, c] of [[S.hi, n[1]], [S.lo, n[0]]]) { m.count = c; m.instanceMatrix.needsUpdate = true; for (const a of ["aTail", "aAcc", "aBelly", "aLiv"]) m.geometry.attributes[a].needsUpdate = true; }
  }
};

// ---------- ramp equipment, each about its own origin on the ground, x forward ----------
const DK = 0x24262a, WHT = 0xe4e5e3, YEL = 0xd9a520, GLS = 0x20282e;
function wheels(k, xs, hw, r) { for (const x of xs) for (const s of [-1, 1]) { k.cyl([x, r, s * hw - s * 0.28], [x, r, s * hw], r, DK, 9); k.cyl([x, r, s * hw], [x, r, s * (hw + 0.01)], r * 0.5, 0x8d9092, 7); } }
const GSE = {
  tug(k) { wheels(k, [-1.9, 1.9], 1.35, 0.55); k.box(0, 0.85, 0, 6.2, 0.75, 2.3, WHT); k.box(0, 0.5, 0, 6.3, 0.16, 2.42, YEL); k.box(1.5, 1.65, 0, 1.5, 0.85, 1.9, GLS); k.box(1.5, 2.12, 0, 1.7, 0.1, 2.1, WHT); k.box(1.5, 2.25, 0, 0.2, 0.18, 0.2, 0xe07a1c); k.bar([-3.1, 0.6, 0], [-6.4, 0.55, 0], 0.16, 0.16, YEL, true); },
  beltHi(k) { belt(k, 2.6); }, beltLo(k) { belt(k, 1.7); },
  carts(k) { wheels(k, [-0.75, 0.75], 0.75, 0.32); k.box(0, 0.75, 0, 2.5, 0.5, 1.4, WHT); k.box(-0.3, 1.2, 0, 0.5, 0.5, 1.2, DK); k.box(-0.2, 1.95, 0, 1.6, 0.07, 1.4, WHT); for (const x of [-0.9, 0.5]) for (const z of [-0.6, 0.6]) k.bar([x, 1, z], [x, 1.95, z], 0.06, 0.06, DK);
    for (let i = 0; i < 4; i++) { const x = -3.3 - i * 3.5; wheels(k, [x - 0.9, x + 0.9], 0.72, 0.22); k.box(x, 0.45, 0, 2.8, 0.12, 1.5, 0x7d8286); k.bar([x + 1.4, 0.4, 0], [x + 2.2, 0.4, 0], 0.07, 0.07, DK); k.box(x, 1.85, 0, 2.8, 0.08, 1.5, i % 2 ? 0x2d5f9a : WHT); k.box(x, 1.1, 0.73, 2.8, 0.05, 0.04, DK); for (const e of [-1.36, 1.36]) k.box(x + e, 1.15, 0, 0.06, 1.35, 1.5, 0x9ba0a4);
      const cs = [0x2b3140, 0x6b2f2b, 0x3c4a38, 0x50504f, 0x274a70]; for (let j = 0; j < 5; j++) k.box(x - 0.95 + j * 0.48, 0.78 + (j % 2) * 0.12, (j % 3 - 1) * 0.2, 0.42, 0.55 + (j % 2) * 0.25, 0.8, cs[(i + j) % 5]); } },
  fuel(k) { wheels(k, [-2.6, -1.5, 2.5], 1.25, 0.5); k.box(0, 0.75, 0, 8.2, 0.3, 2.2, DK); k.box(3.1, 1.6, 0, 1.9, 1.7, 2.35, WHT); k.box(3.75, 1.95, 0, 0.66, 0.8, 2.2, GLS); k.cyl([-4, 1.95, 0], [1.8, 1.95, 0], 1.1, WHT, 14); k.box(-1.1, 1.1, 1.14, 2.6, 0.7, 0.12, 0x9ba0a4); k.box(-1.1, 2, 1.1, 3.4, 0.35, 0.1, 0xb02a25); },
  catering(k) { wheels(k, [-2.5, 2.4], 1.2, 0.48); k.box(0, 0.75, 0, 8, 0.28, 2.1, DK); k.box(3, 1.6, 0, 1.8, 1.6, 2.2, WHT); k.box(3.6, 1.95, 0, 0.66, 0.75, 2.1, GLS); for (const z of [-0.9, 0.9]) { k.bar([-2.8, 0.9, z], [0.6, 3, z], 0.16, 0.16, 0x8d9092); k.bar([-2.8, 3, z], [0.6, 0.9, z], 0.16, 0.16, 0x8d9092); } k.box(-1, 4.2, 0, 5.6, 2.3, 2.4, WHT); k.box(-1, 3.5, 0, 5.62, 0.3, 2.42, 0x2d5f9a); k.box(2.5, 3.1, 0, 1.6, 0.1, 2.2, 0x8d9092); },
  loader(k) { wheels(k, [-3, 3], 1.5, 0.42); k.box(0, 0.8, 0, 8.4, 0.5, 3, YEL); for (const z of [-1.3, 1.3]) { k.bar([-3, 1, z], [1, 2.9, z], 0.18, 0.18, DK); k.bar([-3, 2.9, z], [1, 1, z], 0.18, 0.18, DK); } k.box(-0.6, 3, 0, 6.4, 0.25, 3, YEL); k.box(-0.6, 3.15, 0, 6.2, 0.06, 2.6, 0x7d8286); k.box(0.4, 3.95, 0, 1.6, 1.55, 2.4, 0xb9bec2); k.box(3.2, 3.7, 1.2, 0.9, 1.2, 0.7, GLS); },
  ulds(k) { for (let i = 0; i < 4; i++) { const x = -i * 3.6; wheels(k, [x - 0.9, x + 0.9], 0.8, 0.2); k.box(x, 0.45, 0, 3.2, 0.14, 1.7, 0x7d8286); if (i !== 2) { k.box(x, 1.32, 0, 2.2, 1.6, 1.6, i % 2 ? 0xc6cacd : 0xb4babe); k.box(x, 1.4, 0.82, 1.6, 1.1, 0.03, 0x4b6f96); } } },
  gpu(k) { wheels(k, [-0.9, 0.9], 0.8, 0.28); k.box(0, 1, 0, 2.8, 1.15, 1.5, YEL); k.box(0.9, 1.1, 0.76, 0.7, 0.6, 0.04, DK); },
  cone(k) { k.box(0, 0.03, 0, 0.42, 0.06, 0.42, DK); k.bar([0, 0.05, 0], [0, 0.72, 0], 0.2, 0.2, 0xe2561c, true); k.box(0, 0.46, 0, 0.215, 0.12, 0.215, 0xf0f0f0); },
};
function belt(k, y) { wheels(k, [-2.4, 2.2], 0.95, 0.36); k.box(0, 0.65, 0, 6.6, 0.45, 1.8, WHT); k.box(-1.8, 1.15, 0.55, 0.9, 0.7, 0.6, DK); k.bar([-3.8, 0.95, -0.3], [4.4, y, -0.3], 0.9, 0.22, DK, true); k.bar([-3.8, 1.08, -0.3], [4.4, y + 0.13, -0.3], 0.66, 0.06, 0x3c3f43, true); for (const z of [-0.76, 0.16]) k.bar([-3.8, 1.2, z], [4.4, y + 0.25, z], 0.05, 0.1, YEL, true); k.bar([1.6, 0.8, -0.3], [2.2, y - 0.45, -0.3], 0.14, 0.14, 0x8d9092); }
function equip(g, jets) {
  const at = {}, put = (n, jm, x, z, yaw) => (at[n] = at[n] || []).push(jm.clone().multiply(new T.Matrix4().makeRotationY(yaw || 0).setPosition(x, 0, z)));
  for (const [m, t, tn] of jets) {
    const L = t.L, r = t.r, hs = t.span / 2, wide = tn === "wide", j = () => (rnd() - 0.5) * 0.1, right = Math.PI / 2;        // yaw of "right": faces the jet's left side, from its right
    if (rnd() < 0.55) put("tug", m, L / 2 + 5.2, 0, j());
    if (wide) { if (rnd() < 0.75) { put("loader", m, L * 0.3, r + 4.6, right); put("ulds", m, L * 0.3 + 4 + rnd() * 3, r + 12, j()); } if (rnd() < 0.5) { put("loader", m, -L * 0.2, r + 4.6, right); put("ulds", m, -L * 0.2 - 2, r + 11, j()); } }
    else { const b = tn === "regional" ? "beltLo" : "beltHi"; if (rnd() < 0.7) { put(b, m, L * 0.23, r + 3.9, right + j()); put("carts", m, L * 0.23 + 7, r + 9.6, j()); } if (rnd() < 0.6) put(b, m, -L * 0.18, r + 3.9, right + j()); if (rnd() < 0.3) put("carts", m, -L * 0.18 + 3, r + 12.5, j()); }
    if (rnd() < 0.45) put("fuel", m, -L * 0.02 - hs * 0.2, hs * 0.62, j() + (rnd() < 0.5 ? Math.PI : 0));
    if (tn !== "regional" && rnd() < 0.4) put("catering", m, -L * (wide ? 0.29 : 0.34), r + 5.6, right);
    if (rnd() < 0.5) put("gpu", m, L / 2 - 1, r + 3.2, j());
    for (const [x, z] of [[-L * 0.12, hs + 1], [-L * 0.12, -hs - 1], [-L / 2 - 1.5, 0], [L * 0.06, hs * 0.34 + 2.6], [L * 0.06, -hs * 0.34 - 2.6]]) put("cone", m, x, z);
  }
  const G = new T.Group(), mat = paint();
  for (const n in at) { const k = new Kit(); GSE[n](k); const me = new T.InstancedMesh(k.geo(), mat, at[n].length); at[n].forEach((m, i) => me.setMatrixAt(i, m)); me.frustumCulled = false; me.castShadow = me.receiveShadow = true; G.add(me); }
  g.add(G); Jets.gse = G;
}

root.Pier = Pier; root.Jets = Jets;
})(typeof window !== "undefined" ? window : globalThis);
