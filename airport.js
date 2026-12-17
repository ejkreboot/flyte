/*
 * SFO from OpenStreetMap (airport.json, ODbL) and the 0.6 m aerial photo (tex/airport.webp, from ground.js, public domain):
 * the ground, taxiway and stand markings, hold-short bars, buildings extruded to their mapped heights with
 * photo roofs and generated walls, jet bridges, the AirTrain guideway, the control tower, fuel tanks,
 * floodlight masts and the stands for the parked airliners (props.js). Everything is in the runway frame of the airport group
 * (x = a along 28L, z = l to its right). Depends on THREE (r128) and WORLD (data.js); world.js calls it.
 */
(function (root) {
"use strict";
const T = THREE, Wd = WORLD;
let seed = 7654321;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
function canvas(w, h) { const c = document.createElement("canvas"); c.width = w; c.height = h; return c; }
function ctex(c, rep) { const t = new T.CanvasTexture(c); if (rep) t.wrapS = t.wrapT = T.RepeatWrapping; t.anisotropy = 8; return t; }

// ---------- geometry builder: triangles with explicit normals, winding fixed to face the normal ----------
class Buf {
  constructor() { this.p = []; this.n = []; this.u = []; }
  tri(a, b, c, n, ua, ub, uc) {
    const e1x = b[0] - a[0], e1y = b[1] - a[1], e1z = b[2] - a[2], e2x = c[0] - a[0], e2y = c[1] - a[1], e2z = c[2] - a[2];
    const cx = e1y * e2z - e1z * e2y, cy = e1z * e2x - e1x * e2z, cz = e1x * e2y - e1y * e2x;
    if (cx * n[0] + cy * n[1] + cz * n[2] < 0) { const t = b; b = c; c = t; const tu = ub; ub = uc; uc = tu; }
    this.p.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    for (let i = 0; i < 3; i++) this.n.push(n[0], n[1], n[2]);
    this.u.push(...(ua || Z2), ...(ub || Z2), ...(uc || Z2));
  }
  quad(a, b, c, d, n, ua, ub, uc, ud) { this.tri(a, b, c, n, ua, ub, uc); this.tri(a, c, d, n, ua, uc, ud); }
  // oriented box from p0 to p1 (a, l), width w, between heights y0 and y1
  beam(p0, p1, w, y0, y1, ends) {
    const da = p1[0] - p0[0], dl = p1[1] - p0[1], L = Math.hypot(da, dl); if (L < 0.01) return;
    const ua = da / L, ul = dl / L, na = -ul * w / 2, nl = ua * w / 2;
    const c = [[p0[0] + na, p0[1] + nl], [p1[0] + na, p1[1] + nl], [p1[0] - na, p1[1] - nl], [p0[0] - na, p0[1] - nl]];
    const V = (q, y) => [q[0], y, q[1]];
    for (let i = 0; i < 4; i++) {
      const q0 = c[i], q1 = c[(i + 1) % 4], ea = q1[0] - q0[0], el = q1[1] - q0[1], m = Math.hypot(ea, el) || 1;
      if (!ends && (i === 1 || i === 3)) continue;
      this.quad(V(q0, y0), V(q1, y0), V(q1, y1), V(q0, y1), [el / m, 0, -ea / m]);
    }
    this.quad(V(c[0], y1), V(c[1], y1), V(c[2], y1), V(c[3], y1), [0, 1, 0]);
    this.quad(V(c[0], y0), V(c[1], y0), V(c[2], y0), V(c[3], y0), [0, -1, 0]);
  }
  geo() {
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.Float32BufferAttribute(this.p, 3));
    g.setAttribute("normal", new T.Float32BufferAttribute(this.n, 3));
    g.setAttribute("uv", new T.Float32BufferAttribute(this.u, 2));
    return g;
  }
}
const Z2 = [0, 0];

// merge three geometries (each with an optional matrix) into one non-indexed geometry
function merge(list) {
  const P = [], N = [];
  for (const [geo, m] of list) {
    const g = (geo.index ? geo.toNonIndexed() : geo.clone());
    if (m) g.applyMatrix4(m);
    if (!g.attributes.normal) g.computeVertexNormals();
    P.push(...g.attributes.position.array); N.push(...g.attributes.normal.array);
  }
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.Float32BufferAttribute(P, 3));
  g.setAttribute("normal", new T.Float32BufferAttribute(N, 3));
  return g;
}

// ---------- wall textures: one tile per kind (metres covered: tw x th), day colour and night windows ----------
function facade(kind) {
  if (root.Ground && Ground.walls[kind]) return Ground.walls[kind];
  const S = 256, c = canvas(S, S), g = c.getContext("2d"), e = canvas(S, S), eg = e.getContext("2d");
  eg.fillStyle = "#000"; eg.fillRect(0, 0, S, S);
  let tw = 12, th = 5;
  if (kind === "terminal") {
    tw = 12; th = 5;
    const gr = g.createLinearGradient(0, 0, 0, S); gr.addColorStop(0, "#7d93a3"); gr.addColorStop(1, "#3f5361");
    g.fillStyle = gr; g.fillRect(0, 0, S, S);
    g.fillStyle = "#c9cdd0";
    for (let x = 0; x < S; x += 32) g.fillRect(x, 0, 3, S);
    g.fillRect(0, 0, S, 10); g.fillRect(0, 150, S, 4);
    for (let x = 0; x < S; x += 32) for (const [y0, y1] of [[10, 150], [154, S]]) {
      const lit = rnd() < 0.8; eg.fillStyle = lit ? `rgba(255,${222 + rnd() * 20 | 0},${170 + rnd() * 40 | 0},${0.55 + rnd() * 0.35})` : "rgba(60,60,60,0.3)";
      eg.fillRect(x + 3, y0, 29, y1 - y0);
    }
  } else if (kind === "hall") {
    tw = 6; th = 6;                                      // floor-to-roof glazing: 1.5 m mullions, transoms every 3 m
    const gr = g.createLinearGradient(0, 0, 0, S); gr.addColorStop(0, "#8ea4b2"); gr.addColorStop(1, "#4d6372");
    g.fillStyle = gr; g.fillRect(0, 0, S, S);
    g.fillStyle = "#d4d7d9";
    for (let x = 0; x < S; x += 64) g.fillRect(x, 0, 4, S);
    for (let y = 0; y < S; y += 128) g.fillRect(0, y, S, 3);
    eg.fillStyle = "rgba(255,226,180,0.7)"; eg.fillRect(0, 0, S, S);
    eg.fillStyle = "#000"; for (let x = 0; x < S; x += 64) eg.fillRect(x, 0, 4, S); for (let y = 0; y < S; y += 128) eg.fillRect(0, y, S, 3);
  } else if (kind === "hangar") {
    tw = 8; th = 8;
    g.fillStyle = "#c4c8ca"; g.fillRect(0, 0, S, S);
    for (let x = 0; x < S; x += 8) { g.fillStyle = "rgba(0,0,0,0.10)"; g.fillRect(x, 0, 3, S); g.fillStyle = "rgba(255,255,255,0.12)"; g.fillRect(x + 4, 0, 2, S); }
    g.fillStyle = "rgba(0,0,0,0.12)"; g.fillRect(0, 0, S, 6);
  } else if (kind === "garage") {
    tw = 10; th = 3.2;
    g.fillStyle = "#bdb8ae"; g.fillRect(0, 0, S, S);
    g.fillStyle = "#26282b"; g.fillRect(0, 70, S, 150);
    g.fillStyle = "#b3aea4"; for (const x of [0, 126]) g.fillRect(x, 70, 12, 150);
    eg.fillStyle = "rgba(225,232,255,0.55)"; eg.fillRect(12, 70, 114, 150); eg.fillRect(138, 70, 118, 150);
  } else if (kind === "office") {
    tw = 24; th = 14.4;                                  // 8 bays x 4 floors, lit at random
    g.fillStyle = "#c9c4ba"; g.fillRect(0, 0, S, S);
    for (let f = 0; f < 4; f++) for (let b = 0; b < 8; b++) {
      const x = b * 32 + 5, y = f * 64 + 14;
      g.fillStyle = "#3e4b56"; g.fillRect(x, y, 22, 38);
      if (rnd() < 0.45) { eg.fillStyle = `rgba(255,${215 + rnd() * 35 | 0},${160 + rnd() * 60 | 0},0.85)`; eg.fillRect(x, y, 22, 38); }
    }
  } else {                                               // industrial / warehouse / service
    tw = 12; th = 6;
    g.fillStyle = "#cfccc4"; g.fillRect(0, 0, S, S);
    g.fillStyle = "rgba(0,0,0,0.08)"; for (let x = 0; x < S; x += 21) g.fillRect(x, 0, 2, S);
    g.fillStyle = "#8d9196"; g.fillRect(150, 140, 70, 116);
    g.fillStyle = "#3e4b56"; g.fillRect(30, 60, 50, 22); g.fillRect(95, 60, 30, 22);
    if (rnd() < 0.5) { eg.fillStyle = "rgba(255,230,180,0.6)"; eg.fillRect(30, 60, 50, 22); }
  }
  const map = ctex(c, true), emi = ctex(e, true);
  return { map, emi, tw, th };
}

// ---------- International Terminal main hall: glass hall under a long gull-wing roof ----------
// The roof runs along the hall's straight airside wall: it rises from thin tips at both ends to two crests over the
// column lines, dips a little between them, and is deepest (as a truss) where it is highest. Its landside edge follows
// the curved kerb front. Short link buildings at the ends keep flat roofs.
function mainHall(g, b, Y, uvOf, roofs, night) {
  const o = b.o, n = o.length;
  let e = 0, best = 0;
  for (let i = 0; i < n; i++) { const p = o[i], q = o[(i + 1) % n], d = Math.hypot(q[0] - p[0], q[1] - p[1]); if (d > best) { best = d; e = i; } }
  const O = o[e], Q = o[(e + 1) % n], eu = [(Q[0] - O[0]) / best, (Q[1] - O[1]) / best];
  let ew = [-eu[1], eu[0]];
  if (o.reduce((t, p) => t + (p[0] - O[0]) * ew[0] + (p[1] - O[1]) * ew[1], 0) < 0) ew = [-ew[0], -ew[1]];
  const UW = (p) => { const da = p[0] - O[0], dl = p[1] - O[1]; return [da * eu[0] + dl * eu[1], da * ew[0] + dl * ew[1]]; };
  const AL = (u, w) => [O[0] + eu[0] * u + ew[0] * w, O[1] + eu[1] * u + ew[1] * w];
  const uw = o.map(UW);
  // the long run of the airside wall sets the roof's length; the far, curved side sets its width
  const run = uw.filter((q) => Math.abs(q[1]) < 2.5 && q[0] > -1), r0 = Math.min(...run.map((q) => q[0])), r1 = Math.max(...run.map((q) => q[0]));
  const front = uw.filter((q) => q[1] > 40 && q[0] > r0 - 1 && q[0] < r1 + 1).sort((p, q) => p[0] - q[0]);
  const wf = (u) => {
    if (!front.length) return 100;
    if (u <= front[0][0]) return front[0][1];
    for (let i = 1; i < front.length; i++) if (u <= front[i][0]) { const p = front[i - 1], q = front[i], k = (u - p[0]) / Math.max(q[0] - p[0], 1e-3); return p[1] + (q[1] - p[1]) * k; }
    return front[front.length - 1][1];
  };
  const OV = 4, U0 = r0 - OV, U1 = r1 + OV, uc = (U0 + U1) / 2, hl = (U1 - U0) / 2, H = b.h;
  const prof = (u) => {                       // [top height, truss depth] along the hall
    const a = Math.min(1, Math.abs(u - uc) / hl), C = 0.45;
    if (a <= C) { const k = Math.sin(Math.PI / 2 * a / C) ** 2; return [H - 6.5 + 6.5 * k, 3.2 + 1.3 * k]; }
    const k = Math.cos(Math.PI / 2 * (a - C) / (1 - C)) ** 1.5;
    return [H - 16 + 16 * k, 1.0 + 3.5 * k];
  };
  const W0 = -OV, Wt = (u) => wf(u) + OV * 2;        // deeper canopy over the kerb
  const under = (u, w) => u > U0 && u < U1 && w > W0 && w < Wt(u);
  const soffit = (u) => { const [t, d] = prof(u); return t - d; };
  const LINK = Math.min(18, H * 0.45);         // link buildings at the ends

  // roof: top and soffit grids (smooth), fascia round the edge
  const NU = 72, NT = 10, top = [], bot = [], tuv = [];
  for (let i = 0; i <= NU; i++) {
    const u = U0 + (U1 - U0) * i / NU, [ht, dp] = prof(u), w1 = Wt(u);
    for (let j = 0; j <= NT; j++) {
      const t = j / NT, w = W0 + (w1 - W0) * t, p = AL(u, w);
      top.push(p[0], Y + ht + 1.4 * Math.sin(Math.PI * t), p[1]); bot.push(p[0], Y + ht - dp, p[1]); tuv.push((u - U0) / 48, (w - W0) / 24);
    }
  }
  const grid = (pos, up, uv) => {
    const idx = [], R = NT + 1;
    for (let i = 0; i < NU; i++) for (let j = 0; j < NT; j++) { const a = i * R + j, b2 = a + R; idx.push(a, b2, a + 1, a + 1, b2, b2 + 1); }
    // orient so the normals face up (top) or down (soffit)
    const v = (k) => new T.Vector3(pos[3 * k], pos[3 * k + 1], pos[3 * k + 2]), nn = new T.Vector3().crossVectors(v(idx[1]).sub(v(idx[0])), v(idx[2]).sub(v(idx[0])));
    if ((nn.y > 0) !== up) for (let k = 0; k < idx.length; k += 3) { const t = idx[k + 1]; idx[k + 1] = idx[k + 2]; idx[k + 2] = t; }
    const geo = new T.BufferGeometry(); geo.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
    if (uv) geo.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx); geo.computeVertexNormals(); return geo;
  };
  // roof cladding: light metal in 12 m bands, each with a darker strip of glazing and trusswork along the hall
  const rc = canvas(256, 256), rx = rc.getContext("2d");
  rx.fillStyle = "#c9cdd0"; rx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 128) {
    rx.fillStyle = "#7d878d"; rx.fillRect(0, y + 4, 256, 22);
    rx.fillStyle = "#a9b4b8"; rx.fillRect(0, y + 10, 256, 8);
    rx.fillStyle = "rgba(0,0,0,0.06)"; for (let k = 30; k < 128; k += 11) rx.fillRect(0, y + k, 256, 1);
  }
  rx.fillStyle = "rgba(0,0,0,0.05)"; for (let x = 0; x < 256; x += 32) rx.fillRect(x, 0, 2, 256);
  const roofTop = new T.MeshPhongMaterial({ map: ctex(rc, true), specular: 0x2a2a2a, shininess: 24 });
  const soffitM = new T.MeshLambertMaterial({ color: 0xf2eee6, emissive: 0 });
  const edgeM = new T.MeshPhongMaterial({ color: 0xb9bec2, specular: 0x333333, shininess: 30 });
  g.add(new T.Mesh(grid(top, true, tuv), roofTop), new T.Mesh(grid(bot, false), soffitM));
  night.push([soffitM, 0.16, 0.03]);
  const fas = new Buf(), R = NT + 1, P3 = (arr, k) => [arr[3 * k], arr[3 * k + 1], arr[3 * k + 2]];
  const edge = (ks) => {
    const cx = top.reduce((s, v, k) => (k % 3 === 0 ? s + v : s), 0) / (top.length / 3), cz = top.reduce((s, v, k) => (k % 3 === 2 ? s + v : s), 0) / (top.length / 3);
    for (let m = 0; m + 1 < ks.length; m++) {
      const a = ks[m], c = ks[m + 1], A0 = P3(top, a), A1 = P3(top, c), B0 = P3(bot, a), B1 = P3(bot, c);
      let nx = A1[2] - A0[2], nz = -(A1[0] - A0[0]); const L = Math.hypot(nx, nz) || 1; nx /= L; nz /= L;
      if (nx * ((A0[0] + A1[0]) / 2 - cx) + nz * ((A0[2] + A1[2]) / 2 - cz) < 0) { nx = -nx; nz = -nz; }
      fas.quad(B0, B1, A1, A0, [nx, 0, nz]);
    }
  };
  edge([...Array(NU + 1).keys()].map((i) => i * R));
  edge([...Array(NU + 1).keys()].map((i) => i * R + NT));
  edge([...Array(R).keys()]);
  edge([...Array(R).keys()].map((j) => NU * R + j));
  g.add(new T.Mesh(fas.geo(), edgeM));

  // walls: tall glazing, up to the soffit under the roof, link height elsewhere
  const f = facade("hall"), wb = new Buf(), y0 = Y + b.b, tw = f.tw, th = f.th;
  const topAt = (p) => { const q = UW(p); return Y + (under(q[0], q[1]) ? soffit(q[0]) : LINK); };
  let uacc = 0;
  for (let i = 0; i < n; i++) {
    const p = o[i], q = o[(i + 1) % n], ea = q[0] - p[0], el = q[1] - p[1], m = Math.hypot(ea, el);
    if (m < 0.05) continue;
    const segs = Math.max(1, Math.ceil(m / 6)), nrm = [el / m, 0, -ea / m];
    for (let k = 0; k < segs; k++) {
      const s0 = k / segs, s1 = (k + 1) / segs, A = [p[0] + ea * s0, p[1] + el * s0], B = [p[0] + ea * s1, p[1] + el * s1];
      const ta = topAt(A), tb = topAt(B), u0 = uacc + m * s0 / tw, u1 = uacc + m * s1 / tw;
      wb.quad([A[0], y0, A[1]], [B[0], y0, B[1]], [B[0], tb, B[1]], [A[0], ta, A[1]], nrm, [u0, 0], [u1, 0], [u1, (tb - y0) / th], [u0, (ta - y0) / th]);
    }
    uacc += m / tw;
  }
  const wm = new T.MeshLambertMaterial({ map: f.map, emissiveMap: f.emi, emissive: 0 });
  night.push([wm, 0.55, 0.08]);
  g.add(new T.Mesh(wb.geo(), wm));
  // flat roofs at link height (hidden under the big roof, seen on the links)
  const cont = o.map((p) => new T.Vector2(p[0], p[1]));
  for (const tr of T.ShapeUtils.triangulateShape(cont, [])) {
    const v = tr.map((i) => cont[i]), y = Y + LINK;
    roofs.tri([v[0].x, y, v[0].y], [v[1].x, y, v[1].y], [v[2].x, y, v[2].y], [0, 1, 0], uvOf(v[0].x, v[0].y), uvOf(v[1].x, v[1].y), uvOf(v[2].x, v[2].y));
  }
}

function build(world, g, Y) {
  const A = Wd.APT, P = A.photo, Wp = P.a1 - P.a0, Hp = P.l1 - P.l0;
  const uvOf = (a, l) => [(a - P.a0) / Wp, 1 - (l - P.l0) / Hp];
  const night = [];
  // ---- ground: the boundary, textured with the photo; aprons glow under the floodlights at night ----
  const photo = Ground.ready ? Ground.tex.airport : null;
  const gw = 1024, gh = Math.round(1024 * Hp / Wp), glow = canvas(gw, gh), gx = glow.getContext("2d");
  gx.fillStyle = "#000"; gx.fillRect(0, 0, gw, gh);
  const gp = (a, l) => [(a - P.a0) / Wp * gw, (l - P.l0) / Hp * gh];
  gx.fillStyle = "rgb(92,80,62)";
  for (const ap of A.aprons) { gx.beginPath(); ap.forEach((p, i) => { const q = gp(p[0], p[1]); i ? gx.lineTo(q[0], q[1]) : gx.moveTo(q[0], q[1]); }); gx.closePath(); gx.fill(); }
  gx.strokeStyle = "rgb(40,36,30)"; gx.lineCap = "round";
  for (const t of A.taxiways) { gx.lineWidth = t.w / Wp * gw; gx.beginPath(); t.pts.forEach((p, i) => { const q = gp(p[0], p[1]); i ? gx.lineTo(q[0], q[1]) : gx.moveTo(q[0], q[1]); }); gx.stroke(); }
  const shape = new T.Shape(A.boundary.map((p) => new T.Vector2(p[0], p[1])));
  const sgeo = new T.ShapeGeometry(shape), sp = sgeo.attributes.position, suv = [];
  for (let i = 0; i < sp.count; i++) { const a = sp.getX(i), l = sp.getY(i); sp.setXYZ(i, a, Y, l); suv.push(...uvOf(a, l)); }
  sgeo.setAttribute("uv", new T.Float32BufferAttribute(suv, 2));
  const ix = sgeo.index.array; for (let i = 0; i < ix.length; i += 3) { const t = ix[i + 1]; ix[i + 1] = ix[i + 2]; ix[i + 2] = t; }
  sgeo.computeVertexNormals(); const nrm = sgeo.attributes.normal; for (let i = 0; i < nrm.count; i++) nrm.setXYZ(i, 0, 1, 0);
  const gmat = new T.MeshLambertMaterial({ map: photo, color: photo ? 0xffffff : 0x7a8070, emissiveMap: ctex(glow), emissive: 0 });
  // concrete mask (aprons) for the slab joints
  const sw = 2048, sh = Math.round(2048 * Hp / Wp), sc = canvas(sw, sh), sx = sc.getContext("2d");
  sx.fillStyle = "#000"; sx.fillRect(0, 0, sw, sh); sx.fillStyle = "#f00";
  for (const ap of A.aprons) { sx.beginPath(); ap.forEach((p, i) => { const q = [(p[0] - P.a0) / Wp * sw, (p[1] - P.l0) / Hp * sh]; i ? sx.lineTo(q[0], q[1]) : sx.moveTo(q[0], q[1]); }); sx.closePath(); sx.fill(); }
  sx.strokeStyle = "#f00"; sx.lineCap = sx.lineJoin = "round";   // taxiways with a wide margin: the photo decides concrete vs asphalt
  for (const t of A.taxiways) { sx.lineWidth = (t.w + 60) / Wp * sw; sx.beginPath(); t.pts.forEach((p, i) => { const q = [(p[0] - P.a0) / Wp * sw, (p[1] - P.l0) / Hp * sh]; i ? sx.lineTo(q[0], q[1]) : sx.moveTo(q[0], q[1]); }); sx.stroke(); }
  const surf = new T.CanvasTexture(sc);
  const gl2 = !!document.createElement("canvas").getContext("webgl2");
  gmat.onBeforeCompile = (s) => {
    if (!photo) return;
    s.uniforms.gDetail = { value: Ground.tex.detail }; s.uniforms.surf = { value: surf }; s.uniforms.uSize = { value: new T.Vector2(Wp, Hp) };
    // scanned grain by surface; close up, 5 m slabs with joints and slab-to-slab tone on the aprons
    s.fragmentShader = Ground.GLSL + "\nuniform sampler2D surf;\nuniform vec2 uSize;\n" + s.fragmentShader.replace("#include <map_fragment>", `#include <map_fragment>
      float photoL = pow(dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11)), 0.4545);
      vec2 m = vec2(vUv.x, 1.0 - vUv.y) * uSize;
      diffuseColor.rgb = surfaceDetail(diffuseColor.rgb, m, 1.0);
      ${gl2 ? `{
        float fw = length(fwidth(m));
        float conc = texture2D(surf, vUv).r * smoothstep(0.44, 0.56, photoL);   // light paving = concrete
        vec2 q = m / 5.0, f = abs(fract(q) - 0.5) * 5.0;
        float d = min(2.5 - f.x, 2.5 - f.y);
        float joint = (1.0 - smoothstep(0.015, 0.015 + fw, d)) * clamp(0.03 / max(fw, 0.03), 0.0, 1.0);
        float h = fract(sin(dot(floor(q), vec2(12.9898, 78.233))) * 43758.5453);
        float slabF = 1.0 - smoothstep(0.12, 0.8, fw);
        diffuseColor.rgb *= 1.0 - conc * slabF * (joint * 0.35 + (h - 0.5) * 0.12);
      }` : ""}`);
  };
  night.push([gmat, 0.55, 0.12]);
  const gmesh = new T.Mesh(sgeo, gmat); gmesh.receiveShadow = true; g.add(gmesh);
  // seawall skirt
  const sk = new Buf();
  const B = A.boundary; let run = 0;
  // rock revetment sloping out 6 m to the water; O = outward offset at each corner
  const en = B.map((p, i) => { const q = B[(i + 1) % B.length], m = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1; return [(q[1] - p[1]) / m, -(q[0] - p[0]) / m]; });
  const O = B.map((p, i) => { const a = en[(i + B.length - 1) % B.length], b = en[i], x = a[0] + b[0], y = a[1] + b[1], k = 12 / Math.max(0.8, x * x + y * y); return [x * k, y * k]; });
  for (let i = 0; i < B.length; i++) { const i1 = (i + 1) % B.length, p = B[i], q = B[i1], m = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1; sk.quad([p[0], Y, p[1]], [q[0], Y, q[1]], [q[0] + O[i1][0], -1.2, q[1] + O[i1][1]], [p[0] + O[i][0], -1.2, p[1] + O[i][1]], [(q[1] - p[1]) / m * 0.5, 0.86, -(q[0] - p[0]) / m * 0.5], [run / 7, 1], [(run + m) / 7, 1], [(run + m) / 7, 0], [run / 7, 0]); run += m; }
  g.add(new T.Mesh(sk.geo(), new T.MeshLambertMaterial(Ground.tex.rock ? { map: Ground.tex.rock, color: 0x7d7a75 } : { color: 0x8a857a })));

  // ---- markings: taxi centrelines and stand lead-ins (yellow), hold-short bars ----
  const onRwy = (a, l, m) => Wd.RUNWAYS.some((r) => r.dir === "a" ? a > r.a - m && a < r.a + r.len + m && Math.abs(l - r.l) < r.w / 2 + m : l > r.l - m && l < r.l + r.len + m && Math.abs(a - r.a) < r.w / 2 + m);
  const mk = new Buf(), ym = Y + 0.03, hw = 0.16;
  const strip = (p0, p1, w, off) => {
    const da = p1[0] - p0[0], dl = p1[1] - p0[1], L = Math.hypot(da, dl); if (L < 0.05) return;
    const na = -dl / L, nl = da / L, o0 = off - w, o1 = off + w;
    mk.quad([p0[0] + na * o0, ym, p0[1] + nl * o0], [p1[0] + na * o0, ym, p1[1] + nl * o0], [p1[0] + na * o1, ym, p1[1] + nl * o1], [p0[0] + na * o1, ym, p0[1] + nl * o1], [0, 1, 0]);
  };
  const line = (pts, keepOffRunway) => {
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.ceil(L / 6));
      for (let k = 0; k < n; k++) {
        const t0 = k / n, t1 = (k + 1) / n, p0 = [a[0] + (b[0] - a[0]) * t0, a[1] + (b[1] - a[1]) * t0], p1 = [a[0] + (b[0] - a[0]) * t1, a[1] + (b[1] - a[1]) * t1];
        if (keepOffRunway && onRwy((p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2, 2)) continue;
        strip(p0, p1, hw, 0);
      }
    }
  };
  for (const t of A.taxiways) line(t.pts, true);
  for (const s of A.stands) line(s, true);
  const rwyDist = (a, l) => Math.min(...Wd.RUNWAYS.map((r) => r.dir === "a" ? Math.abs(l - r.l) - r.w / 2 + Math.max(0, r.a - a, a - r.a - r.len) : Math.abs(a - r.a) - r.w / 2 + Math.max(0, r.l - l, l - r.l - r.len)));
  for (const h of A.holds) {
    const p0 = h[0], p1 = h[h.length - 1], da = p1[0] - p0[0], dl = p1[1] - p0[1], L = Math.hypot(da, dl); if (L < 3) continue;
    const na = -dl / L, nl = da / L, mid = [(p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2];
    const s = rwyDist(mid[0] + na * 6, mid[1] + nl * 6) < rwyDist(mid[0] - na * 6, mid[1] - nl * 6) ? 1 : -1;   // +n toward the runway
    for (const off of [-1.05, -0.45]) strip(p0, p1, 0.15, s * off);
    for (const off of [0.45, 1.05]) for (let d = 0; d < L; d += 1.8) {
      const t0 = d / L, t1 = Math.min(1, (d + 0.9) / L);
      strip([p0[0] + da * t0, p0[1] + dl * t0], [p0[0] + da * t1, p0[1] + dl * t1], 0.15, s * off);
    }
  }
  const mkm = new T.MeshLambertMaterial({ color: 0xe0b23a, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  if (photo) wearPaint(mkm, true);
  const mkMesh = new T.Mesh(mk.geo(), mkm); mkMesh.renderOrder = 1; g.add(mkMesh);

  // ---- buildings: walls by kind, roofs from the photo ----
  const kinds = {}, roofs = new Buf(), rimB = new Buf();
  let nInd = 0;
  for (const b of A.buildings) {
    if (b.lm === "hall") { mainHall(g, b, Y, uvOf, roofs, night); continue; }
    const k = b.k === "industrial" && Ground.walls.industrial2 && nInd++ % 3 === 1 ? "industrial2" : b.k, y0 = Y + b.b, y1 = Y + b.h;
    if (k !== "roof") {
      const f = kinds[k] || (kinds[k] = { buf: new Buf(), tex: facade(k) }), W = y1 - y0, fit = f.tex.fit, tw = fit ? f.tex.tw * W / f.tex.th : f.tex.tw;
      // whole storeys up the wall, whole bays along it
      const v1 = fit ? 1 : f.tex.fit === undefined ? W / f.tex.th : Math.max(1, Math.round(W / f.tex.th * 4)) / 4;
      for (const ring of [b.o, ...b.x]) {
        let u = 0;
        for (let i = 0; i < ring.length; i++) {
          const p = ring[i], q = ring[(i + 1) % ring.length], ea = q[0] - p[0], el = q[1] - p[1], m = Math.hypot(ea, el);
          if (m < 0.05) continue;
          const u1 = u + (f.tex.fit === undefined ? m / tw : Math.max(0.25, Math.round(m / tw * 4) / 4));
          f.buf.quad([p[0], y0, p[1]], [q[0], y0, q[1]], [q[0], y1, q[1]], [p[0], y1, p[1]], [el / m, 0, -ea / m], [u, 0], [u1, 0], [u1, v1], [u, v1]);
          u = u1;
        }
      }
    } else {
      for (let i = 0; i < b.o.length; i++) { const p = b.o[i], q = b.o[(i + 1) % b.o.length], ea = q[0] - p[0], el = q[1] - p[1], m = Math.hypot(ea, el) || 1; rimB.quad([p[0], y1 - 0.7, p[1]], [q[0], y1 - 0.7, q[1]], [q[0], y1, q[1]], [p[0], y1, p[1]], [el / m, 0, -ea / m]); }
    }
    const cont = b.o.map((p) => new T.Vector2(p[0], p[1])), holes = b.x.map((h) => h.map((p) => new T.Vector2(p[0], p[1])));
    const all = cont.concat(...holes);
    for (const f of T.ShapeUtils.triangulateShape(cont, holes)) {
      const v = f.map((i) => all[i]);
      roofs.tri([v[0].x, y1, v[0].y], [v[1].x, y1, v[1].y], [v[2].x, y1, v[2].y], [0, 1, 0], uvOf(v[0].x, v[0].y), uvOf(v[1].x, v[1].y), uvOf(v[2].x, v[2].y));
    }
  }
  for (const k in kinds) {
    const f = kinds[k], m = new T.MeshLambertMaterial({ map: f.tex.map, emissiveMap: f.tex.emi, emissive: 0 });
    const glow = { terminal: 0.75, office: 0.85, garage: 0.55, industrial: 0.6, industrial2: 0.6 }[k] || 0;
    night.push([m, glow, glow * 0.15]);
    g.add(new T.Mesh(f.buf.geo(), m));
  }
  // plant on the larger flat roofs: air handlers and ducts, seen end-on from the approach
  const plant = new Buf(), pr = (() => { let s = 4711; return () => ((s = (s * 16807) % 2147483647) / 2147483647); })();
  for (const b of A.buildings) {
    if (b.k === "roof" || b.k === "garage" || b.k === "hangar" || b.lm) continue;
    const as = b.o.map((p) => p[0]), ls = b.o.map((p) => p[1]), a0 = Math.min(...as), a1 = Math.max(...as), l0 = Math.min(...ls), l1 = Math.max(...ls), n = Math.min(40, (a1 - a0) * (l1 - l0) / 700);
    for (let i = 0; i < n; i++) {
      const a = a0 + pr() * (a1 - a0), l = l0 + pr() * (l1 - l0), w = 2 + pr() * 4, d = 2 + pr() * 3, r = Math.max(w, d);
      if (![[-r, -r], [r, -r], [r, r], [-r, r]].every(([x, y]) => Wd.inPoly(a + x, l + y, b.o)) || b.x.some((h) => Wd.inPoly(a, l, h))) continue;
      plant.beam([a - w, l], [a + w, l], d, Y + b.h, Y + b.h + 1.2 + pr() * 1.8, true);
    }
  }
  g.add(new T.Mesh(plant.geo(), new T.MeshLambertMaterial({ color: 0xb4b7b8 })));
  g.add(new T.Mesh(rimB.geo(), new T.MeshLambertMaterial({ color: 0xc3c6c8 })));
  const rm = new T.MeshLambertMaterial({ map: photo, color: photo ? 0xffffff : 0xb0b2b0 });
  g.add(new T.Mesh(roofs.geo(), rm));

  // ---- jet bridges and the AirTrain guideway ----
  const jb = new Buf();
  for (const p of A.bridges) for (let i = 1; i < p.length; i++) {
    jb.beam(p[i - 1], p[i], 3.2, Y + 3.6, Y + 6.4, i === 1 || i === p.length - 1);
    if (i === p.length - 1) { const q = p[i], r = p[i - 1], d = Math.hypot(q[0] - r[0], q[1] - r[1]) || 1, s = Math.min(6, d / 2) / d; const c = [q[0] - (q[0] - r[0]) * s, q[1] - (q[1] - r[1]) * s]; jb.beam([c[0] - 0.4, c[1]], [c[0] + 0.4, c[1]], 0.8, Y, Y + 3.6, true); }
  }
  g.add(new T.Mesh(jb.geo(), new T.MeshLambertMaterial({ color: 0xb9bdc0 })));
  const at = new Buf();
  for (const w of A.airtrain) {
    const y = Y + w.y, p = w.pts; let run = 0;
    for (let i = 1; i < p.length; i++) {
      at.beam(p[i - 1], p[i], 7.5, y - 1.7, y, false);
      const L = Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]);
      for (let d = (40 - run % 40) % 40; d < L; d += 40) { const t = d / L, c = [p[i - 1][0] + (p[i][0] - p[i - 1][0]) * t, p[i - 1][1] + (p[i][1] - p[i - 1][1]) * t]; at.beam([c[0] - 0.9, c[1]], [c[0] + 0.9, c[1]], 1.8, Y, y - 1.7, true); }
      run += L;
    }
  }
  g.add(new T.Mesh(at.geo(), new T.MeshLambertMaterial({ color: 0xcfccc4 })));

  // ---- control tower: tapered shaft, flared cab, glass, roof and mast ----
  if (A.tower) {
    const tw = A.tower, H = tw.h, cab = H - 13;
    const prof = [[0, 0], [6.2, 0], [4.6, cab * 0.55], [4.0, cab - 4], [7.6, cab - 0.5], [8.4, cab], [8.4, cab + 0.4]].map((p) => new T.Vector2(p[0], p[1]));
    const shaft = new T.LatheGeometry(prof, 24);
    const cm = new T.MeshLambertMaterial({ color: 0xd9d8d2 });
    const s1 = new T.Mesh(shaft, cm); s1.position.set(tw.a, Y, tw.l); g.add(s1);
    const gm = new T.MeshLambertMaterial({ color: 0x3a5560, emissive: 0, side: T.DoubleSide }); night.push([gm, 0.35, 0]);
    const glass = new T.Mesh(new T.CylinderGeometry(9.2, 8.2, 6, 24, 1, true), gm); glass.position.set(tw.a, Y + cab + 3.4, tw.l); g.add(glass);
    const roof = new T.Mesh(new T.CylinderGeometry(9.8, 9.8, 1.4, 24), cm); roof.position.set(tw.a, Y + cab + 7.1, tw.l); g.add(roof);
    const top = new T.Mesh(new T.CylinderGeometry(2.6, 3.6, 2.5, 16), cm); top.position.set(tw.a, Y + cab + 9, tw.l); g.add(top);
    const mast = new T.Mesh(new T.CylinderGeometry(0.25, 0.35, H - cab - 10.2, 6), new T.MeshLambertMaterial({ color: 0x9a9c9e })); mast.position.set(tw.a, Y + (H + cab + 10.2) / 2, tw.l); g.add(mast);
  }
  // ---- fuel tanks, floodlight masts ----
  if (A.tanks.length) {
    const tk = new T.InstancedMesh(new T.CylinderGeometry(1, 1, 1, 24).translate(0, 0.5, 0), new T.MeshLambertMaterial({ color: 0xe2e2de }), A.tanks.length);
    A.tanks.forEach((t, i) => tk.setMatrixAt(i, new T.Matrix4().compose(new T.Vector3(t[0], Y, t[1]), new T.Quaternion(), new T.Vector3(t[2], t[3], t[2]))));
    g.add(tk);
  }
  if (A.masts.length) {
    const ms = new T.InstancedMesh(new T.BoxGeometry(0.7, 1, 0.7).translate(0, 0.5, 0), new T.MeshLambertMaterial({ color: 0x8f9396 }), A.masts.length * 2);
    A.masts.forEach((m, i) => {
      ms.setMatrixAt(i * 2, new T.Matrix4().compose(new T.Vector3(m[0], Y, m[1]), new T.Quaternion(), new T.Vector3(1, 24, 1)));
      ms.setMatrixAt(i * 2 + 1, new T.Matrix4().compose(new T.Vector3(m[0], Y + 23.5, m[1]), new T.Quaternion(), new T.Vector3(4.5, 1.2, 4.5)));
    });
    g.add(ms);
  }

  // ---- parked airliners on the stands (about two in three), nose at the end nearer a building ----
  const verts = []; for (const b of A.buildings) if (b.k === "terminal" || b.k === "hangar") for (const p of b.o) verts.push(p);
  for (const p of A.bridges) verts.push(p[0], p[p.length - 1]);
  const nearB = (q) => { let d = 1e9; for (const v of verts) { const e = (v[0] - q[0]) ** 2 + (v[1] - q[1]) ** 2; if (e < d) d = e; } return d; };
  let nReg = 0; const spots = { regional: [], narrow: [], wide: [] };
  for (const s of A.stands) {
    if (rnd() > 0.68) continue;
    const e0 = s[0], e1 = s[s.length - 1], len = Math.hypot(e1[0] - e0[0], e1[1] - e0[1]); if (len < 12) continue;
    const nose = nearB(e0) < nearB(e1) ? 0 : 1, n = nose ? e1 : e0, pr = nose ? s[s.length - 2] : s[1];
    const da = n[0] - pr[0], dl = n[1] - pr[1], L = Math.hypot(da, dl) || 1;
    const tn = rnd() < (len > 55 ? 0.5 : 0.08) ? "wide" : len < 60 && (nReg += 0.3) >= 1 ? (nReg--, "regional") : "narrow", half = { regional: 18, narrow: 21, wide: 34 }[tn];
    spots[tn].push([n[0] - da / L * half, n[1] - dl / L * half, Math.atan2(-dl, da)]);
  }
  if (Jets.meshes) Jets.park(g, Y, spots);
  g.traverse((o) => { if (o.isMesh && o !== gmesh && !(o.material && o.material.polygonOffset)) o.castShadow = o.receiveShadow = true; });
  return night;
}

// FL (dusk and night only): taxiway edge lights (not on aprons or near runways) and the mast floodlights; L: tower beacon
function lights(L, Y, BLU, RED, FL) {
  const A = Wd.APT;
  const nearRwy = (a, l) => Wd.RUNWAYS.some((r) => r.dir === "a" ? Math.abs(l - r.l) < 45 && a > r.a - 10 && a < r.a + r.len + 10 : Math.abs(a - r.a) < 45 && l > r.l - 10 && l < r.l + r.len + 10);
  const onApron = (a, l) => A.aprons.some((p) => Wd.inPoly(a, l, p));
  for (const t of A.taxiways) {
    if (t.lane) continue;
    const p = t.pts;
    for (let i = 1; i < p.length; i++) {
      const a = p[i - 1], b = p[i], d = Math.hypot(b[0] - a[0], b[1] - a[1]); if (d < 1) continue;
      const nx = (b[0] - a[0]) / d, nz = (b[1] - a[1]) / d;
      for (let s = 0; s < d; s += 45) for (const o of [-t.w / 2 - 1.5, t.w / 2 + 1.5]) {
        const x = a[0] + nx * s - nz * o, z = a[1] + nz * s + nx * o;
        if (!nearRwy(x, z) && !onApron(x, z)) FL.add(x, Y - 0.1, z, BLU, 1.5);
      }
    }
  }
  for (const m of A.masts) for (const [dx, dz] of [[-1.5, 0], [1.5, 0], [0, -1.5], [0, 1.5]]) FL.add(m[0] + dx, Y + 24, m[1] + dz, 0xffe0b0, 5);
  if (A.tower) L.add(A.tower.a, Y + A.tower.h + 0.5, A.tower.l, RED, 3);
}

// paint as it wears: thin and grey under the rubber, scuffed everywhere; `paved` also drops it where the photo shows turf
function wearPaint(mat, paved) {
  const P = Wd.APT.photo, F = Wd.FWD, R = Wd.RIGHT;
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { gPhoto: { value: Ground.tex.airport }, gDetail: { value: Ground.tex.detail }, gFrame: { value: new T.Vector4(P.a0, P.l0, P.a1 - P.a0, P.l1 - P.l0) }, gRw: { value: new T.Vector4(F[0], F[1], R[0], R[1]) } });
    s.vertexShader = "varying vec2 vAL; uniform vec4 gRw;\n" + s.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\n vec2 wp = (modelMatrix * vec4(position, 1.0)).xz; vAL = vec2(dot(wp, gRw.xy), dot(wp, gRw.zw));");
    s.fragmentShader = "varying vec2 vAL; uniform sampler2D gPhoto, gDetail; uniform vec4 gFrame;\n" + s.fragmentShader.replace("#include <map_fragment>", `#include <map_fragment>
      vec2 q = (vAL - gFrame.xy) / gFrame.zw; vec3 under = sRGBToLinear(texture2D(gPhoto, vec2(q.x, 1.0 - q.y))).rgb;
      ${paved ? "vec3 wide = sRGBToLinear(texture2D(gPhoto, vec2(q.x, 1.0 - q.y), 3.0)).rgb; if ((wide.r - wide.b) / (wide.r + wide.g + wide.b) > 0.10) discard;" : ""}
      float n = texture2D(gDetail, vAL / 3.1).g + texture2D(gDetail, vAL / 14.0).b - 1.0;
      float wear = clamp(${paved ? "0.3" : "0.16 + 0.62 * (1.0 - smoothstep(0.04, 0.26, under.g))"} + n * 1.3, 0.05, 0.9);
      diffuseColor.rgb = mix(diffuseColor.rgb * 0.82, under, wear);`);
  };
}

root.AirportOSM = { wearPaint, build, lights };
})(typeof window !== "undefined" ? window : globalThis);
