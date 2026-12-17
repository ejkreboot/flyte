/*
 * The Bay Area skyline from OpenStreetMap (skyline.json, ODbL; baked by model/build_skyline.py): every building
 * mapped 30 m or taller (or 10+ floors), using building parts where a tower is mapped in pieces, extruded to its
 * mapped height on the terrain. Walls get one of six generated facades (three curtain-wall glasses, stone,
 * concrete ribbon windows, brick) whose windows light up at night; roofs are flat, pyramid or dome, with
 * rooftop plant on taller towers. Three landmarks are shaped specially: a tapered tower with a lit crown, a
 * pyramid, and a three-legged banded broadcast mast. Other tall masts are banded poles. Everything is in world
 * coordinates. Depends on THREE (r128) and WORLD (data.js); world.js calls Skyline.build().
 */
(function (root) {
"use strict";
const T = THREE, Wd = WORLD;
let seed = 2468013;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
function canvas(w, h) { const c = document.createElement("canvas"); c.width = w; c.height = h; return c; }
function ctex(c) { const t = new T.CanvasTexture(c); t.wrapS = t.wrapT = T.RepeatWrapping; t.anisotropy = 8; return t; }

// ---------- triangles with normals, uvs and a colour; winding fixed to face the normal ----------
class Buf {
  constructor() { this.p = []; this.n = []; this.u = []; this.c = []; }
  tri(a, b, c, n, ua, ub, uc, col) {
    const e1x = b[0] - a[0], e1y = b[1] - a[1], e1z = b[2] - a[2], e2x = c[0] - a[0], e2y = c[1] - a[1], e2z = c[2] - a[2];
    const cx = e1y * e2z - e1z * e2y, cy = e1z * e2x - e1x * e2z, cz = e1x * e2y - e1y * e2x;
    if (cx * n[0] + cy * n[1] + cz * n[2] < 0) { let t = b; b = c; c = t; t = ub; ub = uc; uc = t; }
    this.p.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    for (let i = 0; i < 3; i++) { this.n.push(n[0], n[1], n[2]); this.c.push(col[0], col[1], col[2]); }
    this.u.push(...(ua || Z2), ...(ub || Z2), ...(uc || Z2));
  }
  quad(a, b, c, d, n, ua, ub, uc, ud, col) { this.tri(a, b, c, n, ua, ub, uc, col); this.tri(a, c, d, n, ua, uc, ud, col); }
  // square prism along any 3D axis, cut in pieces of at most `seg` m so colour bands follow height
  strut(A, B, w0, w1, colAt, seg) {
    const d = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], L = Math.hypot(...d); if (L < 0.01) return;
    d[0] /= L; d[1] /= L; d[2] /= L;
    let u = Math.abs(d[1]) > 0.95 ? [1, 0, 0] : [d[2], 0, -d[0]]; const ul = Math.hypot(...u); u = u.map((x) => x / ul);
    const v = [d[1] * u[2] - d[2] * u[1], d[2] * u[0] - d[0] * u[2], d[0] * u[1] - d[1] * u[0]];
    const n = Math.max(1, Math.ceil(L / (seg || 1e9)));
    const ring = (t) => { const w = (w0 + (w1 - w0) * t) / 2, P = [A[0] + d[0] * L * t, A[1] + d[1] * L * t, A[2] + d[2] * L * t];
      return [[1, 1], [-1, 1], [-1, -1], [1, -1]].map(([a, b]) => [P[0] + (u[0] * a + v[0] * b) * w, P[1] + (u[1] * a + v[1] * b) * w, P[2] + (u[2] * a + v[2] * b) * w]); };
    const N = [v, u.map((x) => -x), v.map((x) => -x), u];
    for (let s = 0; s < n; s++) {
      const r0 = ring(s / n), r1 = ring((s + 1) / n), col = colAt(A[1] + (B[1] - A[1]) * (s + 0.5) / n);
      for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; this.quad(r0[i], r0[j], r1[j], r1[i], [(N[i][0] + N[j][0]) / 2, (N[i][1] + N[j][1]) / 2, (N[i][2] + N[j][2]) / 2], null, null, null, null, col); }
    }
  }
  geo() {
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.Float32BufferAttribute(this.p, 3));
    g.setAttribute("normal", new T.Float32BufferAttribute(this.n, 3));
    g.setAttribute("uv", new T.Float32BufferAttribute(this.u, 2));
    g.setAttribute("color", new T.Float32BufferAttribute(this.c, 3));
    return g;
  }
}
const Z2 = [0, 0];

// ---------- facades: a 512 px tile of tw x th metres (6 floors of 3.8 m), day colours and lit windows ----------
const FLOOR = 3.8;
function litWindow(eg, x, y, w, h, warm) {
  eg.fillStyle = warm ? `rgba(255,${214 + rnd() * 34 | 0},${150 + rnd() * 60 | 0},${0.6 + rnd() * 0.35})` : `rgba(${215 + rnd() * 25 | 0},${228 + rnd() * 20 | 0},255,${0.55 + rnd() * 0.35})`;
  eg.fillRect(x, y, w, h);
}
function facade(style) {
  const pw = root.Ground && Ground.walls[["glass", "glass", "glass", "stone", "ribbon", "brick"][style]];
  if (pw) return { tw: pw.tw, th: pw.th, map: pw.map, emi: pw.emi, glass: style <= 2 };
  const S = 512, c = canvas(S, S), g = c.getContext("2d"), e = canvas(S, S), eg = e.getContext("2d");
  eg.fillStyle = "#000"; eg.fillRect(0, 0, S, S);
  const fh = S / 6;                                         // px per floor
  if (style <= 2) {                                         // curtain wall: 16 bays of 1.5 m
    const [top, bot, span] = [["#9db3c4", "#5a7183", "#4a5a68"], ["#93aba3", "#506a62", "#43524d"], ["#4a5664", "#262f3a", "#1f262e"]][style];
    for (let f = 0; f < 6; f++) {
      const y0 = f * fh, gr = g.createLinearGradient(0, y0, 0, y0 + fh); gr.addColorStop(0, top); gr.addColorStop(1, bot);
      g.fillStyle = gr; g.fillRect(0, y0, S, fh);
      for (let b = 0; b < 16; b++) { g.fillStyle = `rgba(${rnd() < 0.5 ? "255,255,255" : "0,0,0"},${rnd() * 0.07})`; g.fillRect(b * 32, y0, 32, fh); }
      g.fillStyle = span; g.fillRect(0, y0 + fh - 18, S, 18);   // spandrel at the slab
      let lit = rnd() < 0.28, warm = rnd() < 0.5;
      for (let b = 0; b < 16; b++) {
        if (rnd() < 0.18) { lit = rnd() < 0.28; warm = rnd() < 0.5; }
        if (lit) litWindow(eg, b * 32 + 2, y0 + 4, 30, fh - 24, warm);
      }
    }
    g.fillStyle = "rgba(225,230,235,0.55)"; for (let x = 0; x < S; x += 32) g.fillRect(x, 0, 2, S);
    return { tw: 24, th: 6 * FLOOR, c, e, glass: true };
  }
  const [wall, win, kind] = [["#d6cdbd", "#38434d", "punch"], ["#b8b7b1", "#323c45", "ribbon"], ["#8a6458", "#2f3338", "brick"]][style - 3];
  g.fillStyle = wall; g.fillRect(0, 0, S, S);
  for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(${rnd() < 0.5 ? "255,255,255" : "0,0,0"},${rnd() * 0.05})`; g.fillRect(rnd() * S, rnd() * S, 2 + rnd() * 6, 2 + rnd() * 6); }
  for (let f = 0; f < 6; f++) {
    const y0 = f * fh;
    let lit = rnd() < 0.3; const on = () => { if (rnd() < 0.3) lit = rnd() < 0.3; return lit; };
    if (kind === "ribbon") {
      g.fillStyle = win; g.fillRect(0, y0 + 18, S, fh - 44);
      g.fillStyle = "rgba(200,200,195,0.8)"; for (let x = 0; x < S; x += 64) g.fillRect(x, y0 + 18, 4, fh - 44);
      for (let b = 0; b < 8; b++) if (on()) litWindow(eg, b * 64 + 4, y0 + 18, 60, fh - 44, rnd() < 0.6);
    } else {                                                // 8 bays of 3 m, punched windows
      for (let b = 0; b < 8; b++) {
        const x = b * 64 + (kind === "brick" ? 18 : 14), w = kind === "brick" ? 28 : 36, y = y0 + 16, h = fh - 36;
        g.fillStyle = win; g.fillRect(x, y, w, h);
        g.fillStyle = kind === "brick" ? "#cfc6b8" : "rgba(0,0,0,0.15)"; g.fillRect(x - 2, y + h, w + 4, 4);
        if (on()) litWindow(eg, x, y, w, h, rnd() < 0.7);
      }
    }
  }
  return { tw: 24, th: 6 * FLOOR, c, e, glass: false };
}
// open lattice crown: white slats, gaps cut out with alpha; glows at night
function crownTex() {
  const S = 256, c = canvas(S, S), g = c.getContext("2d");
  g.clearRect(0, 0, S, S); g.fillStyle = "#e9ecee";
  for (let x = 0; x < S; x += 16) g.fillRect(x, 0, 7, S);
  for (let y = 0; y < S; y += 64) g.fillRect(0, y, S, 6);
  return c;
}

// ---------- outlines ----------
function centroid(p) { let x = 0, z = 0; for (const q of p) { x += q[0]; z += q[1]; } return [x / p.length, z / p.length]; }
function area(p) { let s = 0; for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; s += a[0] * b[1] - b[0] * a[1]; } return s / 2; }
function inside(x, z, p) {
  let ins = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > z) !== (p[j][1] > z) && x < (p[j][0] - p[i][0]) * (z - p[i][1]) / (p[j][1] - p[i][1]) + p[i][0]) ins = !ins;
  return ins;
}
const sc = (p, c, s) => [c[0] + (p[0] - c[0]) * s, c[1] + (p[1] - c[1]) * s];

// walls of one ring between the levels of `prof` ([[y, scale], ...] bottom to top); v counts from the ground g
function walls(B, ring, c, prof, g, tile, uOff, col, vOff) {
  let run = uOff;
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i], q = ring[(i + 1) % ring.length], dx = q[0] - p[0], dz = q[1] - p[1], L = Math.hypot(dx, dz);
    if (L < 0.05) continue;
    const n = [dz / L, 0, -dx / L], u0 = run / tile.tw, u1 = (run + L) / tile.tw; run += L;
    for (let k = 1; k < prof.length; k++) {
      const [y0, s0] = prof[k - 1], [y1, s1] = prof[k];
      const a = sc(p, c, s0), b = sc(q, c, s0), bb = sc(q, c, s1), aa = sc(p, c, s1);
      const v0 = (y0 - g) / tile.th + (vOff || 0), v1 = (y1 - g) / tile.th + (vOff || 0);
      B.quad([a[0], y0, a[1]], [b[0], y0, b[1]], [bb[0], y1, bb[1]], [aa[0], y1, aa[1]], n, [u0, v0], [u1, v0], [u1, v1], [u0, v1], col);
    }
  }
}
function flatRoof(B, o, holes, y, col) {
  const V = (r) => r.map((p) => new T.Vector2(p[0], p[1]));
  let faces; try { faces = T.ShapeUtils.triangulateShape(V(o), holes.map(V)); } catch (err) { return; }
  const all = o.concat(...holes);
  for (const f of faces) B.tri([all[f[0]][0], y, all[f[0]][1]], [all[f[1]][0], y, all[f[1]][1]], [all[f[2]][0], y, all[f[2]][1]], [0, 1, 0], null, null, null, col);
}
// pyramid (k = 1 step) or dome (k = 4 steps) from the wall top y to y + rh
function capRoof(B, o, c, y, rh, dome, col) {
  const steps = dome ? 4 : 1;
  for (let s = 0; s < steps; s++) {
    const t0 = s / steps, t1 = (s + 1) / steps;
    const s0 = dome ? Math.cos(t0 * Math.PI / 2) : 1 - t0, s1 = dome ? Math.cos(t1 * Math.PI / 2) : 1 - t1;
    const y0 = y + rh * (dome ? Math.sin(t0 * Math.PI / 2) : t0), y1 = y + rh * (dome ? Math.sin(t1 * Math.PI / 2) : t1);
    for (let i = 0; i < o.length; i++) {
      const p = o[i], q = o[(i + 1) % o.length], a = sc(p, c, s0), b = sc(q, c, s0), aa = sc(p, c, s1), bb = sc(q, c, s1);
      const e1 = [b[0] - a[0], 0, b[1] - a[1]], e2 = [aa[0] - a[0], y1 - y0, aa[1] - a[1]];
      let n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
      if (n[1] < 0) n = n.map((x) => -x);
      const m = Math.hypot(...n) || 1; n = n.map((x) => x / m);
      if (s1 < 1e-3) B.tri([a[0], y0, a[1]], [b[0], y0, b[1]], [c[0], y1, c[1]], n, null, null, null, col);
      else B.quad([a[0], y0, a[1]], [b[0], y0, b[1]], [bb[0], y1, bb[1]], [aa[0], y1, aa[1]], n, null, null, null, null, col);
    }
  }
}

const RED = 0xff2a1a, BANDR = [0.78, 0.25, 0.16], BANDW = [0.9, 0.89, 0.86];
const band = (step) => (y) => (Math.floor(y / step) % 2 ? BANDR : BANDW);

// three-legged broadcast mast: legs lean in to a waist, out again to two cross-arm levels, antennas on top
function sutro(B, x, g, z, H, light) {
  const k = H / 298, legs = [0, 1, 2].map((i) => (i * 2 * Math.PI) / 3 + 0.4);
  const path = [[26, 0], [9, 160], [15, 230], [15, 258]].map(([r, y]) => [r * k, y * k]);
  const col = band(24 * k);
  const P = (r, y, a) => [x + Math.cos(a) * r, g + y, z + Math.sin(a) * r];
  for (const a of legs) {
    for (let i = 1; i < path.length; i++) B.strut(P(path[i - 1][0], path[i - 1][1], a), P(path[i][0], path[i][1], a), i === 1 ? 4.5 : 3, 3, col, 12);
    B.strut(P(15 * k, 258 * k, a), P(15 * k, H, a), 1.8, 0.8, col, 10);
    light(...P(15 * k, H + 1, a), RED, 7);
    for (const [r, y, out] of [[9, 160, 22], [15, 230, 25]]) B.strut(P(r * k, y * k, a), P(out * k, y * k, a), 2.2, 2.2, () => BANDR);
  }
  for (const [r, y] of [[9, 160], [15, 230], [15, 258], [19, 80]]) for (let i = 0; i < 3; i++) {
    const rr = r * k, yy = y * k, a0 = legs[i], a1 = legs[(i + 1) % 3];
    const rIn = y === 80 ? (26 - (26 - 9) * 80 / 160) * k : rr;
    B.strut(P(rIn, yy, a0), P(rIn, yy, a1), 1.6, 1.6, () => BANDW);
  }
  for (const a of legs) light(...P(22 * k, 161 * k, a), RED, 5);
}
// plain banded lattice mast
function mast(B, x, g, z, h, light) {
  B.strut([x, g, z], [x, g + h, z], Math.max(2.5, h / 60), 0.8, band(Math.max(10, h / 7)), 10);
  light(x, g + h + 1, z, RED, 6);
  if (h > 100) light(x, g + h / 2, z, RED, 4);
}

// ---------- build everything; light(x, y, z, colour, size) adds a night obstruction light ----------
function build(world, group, light) {
  const S = Wd.SKY, styles = [0, 1, 2, 3, 4, 5].map(facade);
  const MB = new Buf(), CB = new Buf();
  // towers of 70 m and more (and the landmarks) are always drawn; lower ones in 10 km chunks drawn within NEAR m
  const CH = 10000, chunks = new Map();
  const chunkFor = (b, c) => {
    const k = b.h >= 70 || b.lm ? "T" : Math.floor(c[0] / CH) + "," + Math.floor(c[1] / CH);
    let ch = chunks.get(k);
    if (!ch) { ch = { WB: styles.map(() => new Buf()), RB: new Buf(), near: k !== "T", x0: 1e9, x1: -1e9, z0: 1e9, z1: -1e9 }; chunks.set(k, ch); }
    return ch;
  };
  const cell = 25, blocked = new Set(), key = (i, j) => i * 100003 + j;
  let skipped = 0;
  const ground = (x, z) => Wd.gridHeight(x, z);
  for (const b of S.buildings) {
    const o = b.o, holes = b.x || [], c = centroid(o);
    if (Wd.inAirport(c[0], c[1])) { skipped++; continue; }
    const g = Math.max(ground(c[0], c[1]), 1.5);
    let gmin = g; for (let i = 0; i < o.length; i += Math.max(1, (o.length / 10) | 0)) gmin = Math.min(gmin, Math.max(ground(o[i][0], o[i][1]), 0));
    const y0 = b.b > 0 ? g + b.b : gmin - 2, top = g + b.h;
    // keep the generated city clear of these footprints
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (const p of o) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[1]); z1 = Math.max(z1, p[1]); }
    for (let i = Math.floor((x0 - 10) / cell); i <= Math.floor((x1 + 10) / cell); i++) for (let j = Math.floor((z0 - 10) / cell); j <= Math.floor((z1 + 10) / cell); j++) blocked.add(key(i, j));

    if (b.lm === "sutro") { sutro(MB, c[0], g, c[1], b.h, light); continue; }
    const ch = chunkFor(b, c), WB = ch.WB, RB = ch.RB;
    ch.x0 = Math.min(ch.x0, x0); ch.x1 = Math.max(ch.x1, x1); ch.z0 = Math.min(ch.z0, z0); ch.z1 = Math.max(ch.z1, z1);
    const st = styles[b.f], tint = 0.86 + rnd() * 0.2, warm = (rnd() - 0.5) * 0.06;
    const col = [tint + warm, tint, tint - warm], uOff = ((rnd() * 16) | 0) * 1.5, vOff = ((rnd() * 6) | 0) / 6;
    const rcol = (() => { const v = 0.42 + rnd() * 0.2; return [v, v, v * 0.98]; })();
    if (b.lm === "crown") {                                  // tapered glass tower, lit lattice crown
      const roofY = g + b.h * 0.91, prof = [[y0, 1], [g + b.h * 0.35, 1], [g + b.h * 0.7, 0.95], [roofY, 0.86]];
      walls(WB[0], o, c, prof, g, st, uOff, [0.95, 0.98, 1.02]);
      const ro = o.map((p) => sc(p, c, 0.86)); flatRoof(RB, ro, [], roofY - 0.5, rcol);
      walls(CB, o, c, [[roofY - 2, 0.86], [top, 0.8]], g, { tw: 8, th: 8 }, 0, [1, 1, 1]);
      light(c[0], top + 2, c[1], RED, 8);
      continue;
    }
    if (b.lm === "pyramid") {                                // slim pyramid in white precast, spire on top
      const sp = g + b.h * 0.82;
      walls(WB[3], o, c, [[y0, 1], [g, 1], [sp, 0.2]], g, st, uOff, [1.08, 1.08, 1.06]);
      capRoof(RB, o.map((p) => sc(p, c, 0.2)), c, sp, top - sp, false, [0.82, 0.82, 0.8]);
      light(c[0], top + 1, c[1], RED, 7);
      continue;
    }
    const wallTop = top - (b.r ? b.rh : 0);
    walls(WB[b.f], o, c, [[y0, 1], [wallTop, 1]], g, st, uOff, col, vOff);
    for (const h of holes) walls(WB[b.f], h, c, [[y0, 1], [wallTop, 1]], g, st, uOff, col, vOff);
    if (b.r) capRoof(RB, o, c, wallTop, b.rh, b.r === "dome", b.r === "dome" ? [0.62, 0.66, 0.62] : rcol);
    else flatRoof(RB, o, holes, wallTop, rcol);
    // rooftop plant on taller flat-roofed buildings, obstruction lights on the tallest
    const A = Math.abs(area(o));
    if (!b.r && b.h >= 50 && A > 300 && inside(c[0], c[1], o)) {
      const s = Math.min(20, Math.max(6, Math.sqrt(A) * 0.3)) / 2, hh = 3 + rnd() * 4, lc = rcol.map((v) => v * 1.15);
      const sq = [[c[0] - s, c[1] - s], [c[0] + s, c[1] - s], [c[0] + s, c[1] + s], [c[0] - s, c[1] + s]];
      walls(RB, sq, c, [[wallTop, 1], [wallTop + hh, 1]], g, { tw: 1, th: 1 }, 0, lc);
      flatRoof(RB, sq, [], wallTop + hh, lc);
    }
    if (b.h >= 120 && b.b === 0) light(c[0], top + 2, c[1], RED, 6);
  }
  for (const m of S.masts) mast(MB, m[0], Math.max(ground(m[0], m[1]), 0), m[1], m[2], light);

  // meshes: per chunk one per facade style plus roofs; masts and crown once
  const night = [], all = [], roofMat = new T.MeshLambertMaterial({ vertexColors: true });
  const mats = styles.map((st) => {
    const map = st.map || ctex(st.c), emissiveMap = st.map ? st.emi : ctex(st.e);
    const mat = st.glass
      ? new T.MeshPhongMaterial({ map, emissiveMap, emissive: 0x000000, vertexColors: true, specular: 0x4a5866, shininess: 45 })
      : new T.MeshLambertMaterial({ map, emissiveMap, emissive: 0x000000, vertexColors: true });
    night.push([mat, 0.75, 0.06]); return mat;
  });
  const near = [];
  for (const ch of chunks.values()) {
    const grp = new T.Group();
    ch.WB.forEach((B, i) => { if (B.p.length) grp.add(new T.Mesh(B.geo(), mats[i])); });
    if (ch.RB.p.length) grp.add(new T.Mesh(ch.RB.geo(), roofMat));
    group.add(grp); all.push(...grp.children);
    if (ch.near) near.push({ grp, x0: ch.x0, x1: ch.x1, z0: ch.z0, z1: ch.z1 });
  }
  const mm = new T.Mesh(MB.geo(), new T.MeshLambertMaterial({ vertexColors: true })); group.add(mm); all.push(mm);
  if (CB.p.length) {
    const ct = ctex(crownTex());
    const cm = new T.MeshLambertMaterial({ map: ct, emissiveMap: ct, emissive: 0x000000, alphaTest: 0.5, side: T.DoubleSide, vertexColors: true });
    const m = new T.Mesh(CB.geo(), cm); group.add(m); all.push(m); night.push([cm, 0.75, 0.1]);
  }
  for (const m of all) { m.matrixAutoUpdate = false; m.updateMatrix(); }
  let tris = 0; for (const m of all) tris += m.geometry.attributes.position.count / 3;
  const NEAR = 14000;
  // show the low-building chunks near the camera
  const update = (cp) => {
    for (const c of near) {
      const dx = Math.max(c.x0 - cp.x, 0, cp.x - c.x1), dz = Math.max(c.z0 - cp.z, 0, cp.z - c.z1);
      c.grp.visible = dx * dx + dz * dz < NEAR * NEAR;
    }
  };
  return { night, tris, skipped, chunks: chunks.size, meshes: all.length, update, blocked: (x, z) => blocked.has(key(Math.floor(x / cell), Math.floor(z / cell))) };
}

root.Skyline = { build };
})(typeof window !== "undefined" ? window : globalThis);
