/*
 * Photographic surroundings: the textures baked into tex/ (see model/build_ground.py, build_assets.py, build_towns.py)
 * and what is made from them. Aerial photos (USDA NAIP, public domain) give colour and layout; scanned materials
 * (Poly Haven, CC0) give turf, asphalt and concrete their grain close up; walls and trees are AI-generated pictures;
 * footprints in the towns are OpenStreetMap's (ODbL). Also puts the scenery's materials in linear light, so they go
 * through the same sRGB and filmic output as the flight deck. Depends on THREE (r128) and WORLD (data.js).
 */
(function (root) {
"use strict";
const T = THREE, Wd = WORLD;
const uNight = { value: 0 };
const GR = { reach: 1, ready: false, info: null, img: {}, tex: {}, walls: {}, chunks: [] };
const WALL = ["terminal", "hangar", "garage", "office", "industrial", "industrial2", "glass", "stone", "ribbon", "brick", "apartment"];
// metres one tile of each wall covers; fit: one tile spans the whole height of the building
const SIZE = { terminal: [10.5, 10.5], hangar: [24, 24, 1], garage: [12.8, 12.8], office: [14.4, 14.4], industrial: [12, 9, 1], industrial2: [14, 7, 1], apartment: [19, 9.6], glass: [24, 38], stone: [26, 30.4], ribbon: [34, 34], brick: [26, 23] };

function load(small) {
  if (small) GR.reach = 0.5;                  // phones draw houses and trees half as far out
  const im = (n) => new Promise((res) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => { console.warn("tex/" + n + " did not load"); res(null); }; i.src = "tex/" + n; });
  const get = (n, kind) => fetch("tex/" + n).then((r) => (r.ok ? r[kind]() : null)).catch(() => null);
  const jobs = { airport: im(small ? "airport_m.webp" : "airport.webp"), mid: im("mid.webp"), mask: im("mid_mask.png"), detail: im("detail.jpg"), rock: im("rock.jpg"), houses: im("houses.jpg"), trees: im("trees.webp"),
    info: get("ground.json", "json"), townsBin: get("towns.bin", "arrayBuffer"), towns: get("towns.json", "json"), treesBin: get("trees.bin", "arrayBuffer") };
  for (const w of WALL) { jobs["w_" + w] = im(`wall_${w}.jpg`); jobs["e_" + w] = im(`wall_${w}_e.jpg`); }
  const ks = Object.keys(jobs);
  return Promise.all(ks.map((k) => jobs[k])).then((v) => {
    ks.forEach((k, i) => (GR.img[k] = v[i])); const I = GR.img;
    GR.info = I.info; GR.ready = !!(I.airport && I.mid && I.mask && I.detail && I.info);
    if (!GR.ready) return false;
    const t = (i, rep, srgb, aniso) => { const x = new T.Texture(i); if (rep) x.wrapS = x.wrapT = T.RepeatWrapping; x.anisotropy = aniso || 8; if (srgb) x.encoding = T.sRGBEncoding; x.needsUpdate = true; return x; };
    Object.assign(GR.tex, { airport: t(I.airport, 0, 1, 16), mid: t(I.mid, 0, 1, 16), mask: t(I.mask), detail: t(I.detail, 1), rock: I.rock && t(I.rock, 1, 1), houses: I.houses && t(I.houses, 0, 1, 4), trees: I.trees && t(I.trees, 0, 1, 2) });
    for (const w of WALL) if (I["w_" + w]) GR.walls[w] = { map: t(I["w_" + w], 1, 1), emi: I["e_" + w] && t(I["e_" + w], 1, 1), tw: SIZE[w][0], th: SIZE[w][1], fit: !!SIZE[w][2] };
    if (Wd.APT) Wd.APT.img = I.airport;
    return true;
  });
}

// Surface grain by what the photo shows: warm or green = turf, light = concrete, the rest asphalt. c is linear, m in metres.
const GLSL = `
uniform sampler2D gDetail;
vec3 surfaceDetail(vec3 c, vec2 m, float amount){
  float L = dot(c, vec3(0.3, 0.59, 0.11)), s = max(c.r + c.g + c.b, 0.003);
  float turf = clamp(smoothstep(0.05, 0.15, (c.r - c.b) / s) + smoothstep(0.03, 0.09, (c.g - max(c.r, c.b)) / s), 0.0, 1.0);
  float conc = smoothstep(0.20, 0.42, L);
  vec3 a = texture2D(gDetail, m / 2.7).rgb - 0.5;
  vec3 b = texture2D(gDetail, mat2(0.82, 0.57, -0.57, 0.82) * m / 11.3 + 0.37).rgb - 0.5;
  vec3 d = texture2D(gDetail, mat2(0.34, -0.94, 0.94, 0.34) * m / 53.0 + 0.71).rgb - 0.5;
  vec3 t = a * 1.5 + b * 1.5 + d * 1.1;
  float k = mix(mix(t.g * 1.5, t.b * 1.9, conc), t.r * 1.25, turf);
  c *= exp2(k * 1.9 * amount);
  // straw and green shoots in the turf
  c *= mix(vec3(1.0), vec3(1.0 + b.r * 0.35, 1.0, 1.0 - b.r * 0.35), turf * amount);
  return c;
}
`;

// ---------- linear light: authored sRGB colours and pictures become linear once ----------
const done = new WeakSet();
function linearize(scene) {
  const cv = (c) => c && c.isColor && c.convertSRGBToLinear();
  const attr = (a) => { if (!a || done.has(a)) return; done.add(a); const n = a.itemSize, v = a.array, k = a.normalized ? 1 / (v.BYTES_PER_ELEMENT === 1 ? 255 : 65535) : 1; for (let i = 0; i < v.length; i++) if (i % n < 3) { const q = Math.pow(v[i] * k, 2.2); v[i] = a.normalized ? Math.round(q / k) : q; } a.needsUpdate = true; };
  scene.traverse((o) => {
    if (!o.material) return;
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
      if (m.isShaderMaterial) continue;
      if (m.vertexColors && o.geometry.attributes.color) attr(o.geometry.attributes.color);
      if (done.has(m)) continue; done.add(m);
      cv(m.color); cv(m.specular);
      for (const k of ["map", "emissiveMap"]) if (m[k]) { m[k].encoding = T.sRGBEncoding; }
      m.needsUpdate = true;
    }
    if (o.instanceColor) attr(o.instanceColor);
  });
}

// turn triangles to face their normals (swaps the last two corners; every list is per corner, with its item size)
function face(P, N, ...more) {
  for (let i = 0; i < P.length; i += 9) {
    const ax = P[i + 3] - P[i], ay = P[i + 4] - P[i + 1], az = P[i + 5] - P[i + 2], bx = P[i + 6] - P[i], by = P[i + 7] - P[i + 1], bz = P[i + 8] - P[i + 2];
    if ((ay * bz - az * by) * N[i] + (az * bx - ax * bz) * N[i + 1] + (ax * by - ay * bx) * N[i + 2] >= 0) continue;
    for (const [L, n] of [[P, 3], [N, 3], ...more]) { const k = i / 3 * n; for (let j = 0; j < n; j++) { const t = L[k + n + j]; L[k + n + j] = L[k + 2 * n + j]; L[k + 2 * n + j] = t; } }
  }
}

// ---------- towns: small houses as instances, larger buildings as extruded outlines; chunked so most are culled ----------
const CH = 1300, FAR = 11000;
function chunkOf(map, x, z) { const k = Math.floor(x / CH) + "," + Math.floor(z / CH); let c = map.get(k); if (!c) map.set(k, (c = { i: [], x: (Math.floor(x / CH) + 0.5) * CH, z: (Math.floor(z / CH) + 0.5) * CH })); return c; }
function houseGeo(hip) {
  const P = [], N = [], U = [], F = [], I = 0.5, rf = hip ? 1 : 0;
  const tri = (a, b, c, n, ua, ub, uc, f) => { P.push(...a, ...b, ...c); N.push(...n, ...n, ...n); U.push(...ua, ...ub, ...uc); F.push(f, f, f); };
  const quad = (a, b, c, d, n, f) => { tri(a, b, c, n, [0, 0], [1, 0], [1, 1], f); tri(a, c, d, n, [0, 0], [1, 1], [0, 1], f); };
  quad([-I, 0, I], [I, 0, I], [I, 1, I], [-I, 1, I], [0, 0, 1], 0); quad([I, 0, -I], [-I, 0, -I], [-I, 1, -I], [I, 1, -I], [0, 0, -1], 1);
  quad([I, 0, I], [I, 0, -I], [I, 1, -I], [I, 1, I], [1, 0, 0], 1); quad([-I, 0, -I], [-I, 0, I], [-I, 1, I], [-I, 1, -I], [-1, 0, 0], 1);
  if (!rf) quad([-I, 1, I], [I, 1, I], [I, 1, -I], [-I, 1, -I], [0, 1, 0], 2);
  else {                                     // hip roof with eaves; y 1..2 is scaled by the roof height in the shader
    const E = 0.54, A = [-0.22, 2, 0], B = [0.22, 2, 0], s = 0.45, c = 0.89;
    quad([-E, 1, E], [E, 1, E], B, A, [0, c, s], 2); quad([E, 1, -E], [-E, 1, -E], A, B, [0, c, -s], 2);
    tri([E, 1, E], [E, 1, -E], B, [s, c, 0], [0, 0], [1, 0], [0.5, 1], 2); tri([-E, 1, -E], [-E, 1, E], A, [-s, c, 0], [0, 0], [1, 0], [0.5, 1], 2);
  }
  face(P, N, [U, 2], [F, 1]);
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.Float32BufferAttribute(P, 3)); g.setAttribute("normal", new T.Float32BufferAttribute(N, 3)); g.setAttribute("uv", new T.Float32BufferAttribute(U, 2)); g.setAttribute("aFace", new T.Float32BufferAttribute(F, 1));
  return g;
}
function buildHouses(group) {
  const buf = GR.img.townsBin; if (!buf || !buf.byteLength || !GR.tex.houses) return 0;
  const v = new DataView(buf), n = (buf.byteLength / 16) | 0, [x0, z0, size] = GR.info.mid, maps = [new Map(), new Map()];
  for (let k = 0; k < n; k++) {
    const o = k * 16, x = x0 + v.getUint16(o, true) / 65535 * size, z = z0 + v.getUint16(o + 2, true) / 65535 * size, kind = v.getUint8(o + 10);
    chunkOf(maps[kind >> 4], x, z).i.push([x, z, v.getUint16(o + 4, true) / 100, v.getUint16(o + 6, true) / 100, v.getUint16(o + 8, true) / 65536 * Math.PI * 2, kind & 15, v.getUint8(o + 11) / 10, v.getUint8(o + 12), v.getUint8(o + 13), v.getUint8(o + 14)]);
  }
  const mat = new T.MeshLambertMaterial({ map: GR.tex.houses }); done.add(mat);
  mat.onBeforeCompile = (s) => {
    s.uniforms.gDetail = { value: GR.tex.detail }; s.uniforms.uNight = uNight;
    s.vertexShader = "varying vec4 vW; attribute float aFace, aKind; attribute vec3 aRoof; varying vec4 vRoof; varying vec2 vM;\n" + s.vertexShader
      .replace("#include <uv_vertex>", `float cx = mod(aKind, 4.0), ry = aFace < 0.5 ? (aKind < 3.5 ? 2.0 : 1.0) : 0.0;
        vUv = vec2((cx + 0.01 + uv.x * 0.98) / 4.0, (ry + 0.01 + uv.y * 0.98) / 3.0); vRoof = vec4(aRoof, step(1.5, aFace)); vW = vec4(uv, ry, fract(sin(dot(instanceMatrix[3].xz, vec2(12.98, 78.23))) * 43758.5));`)
      .replace("#include <begin_vertex>", "#include <begin_vertex>\n vM = (instanceMatrix * vec4(position, 1.0)).xz;");
    s.fragmentShader = "varying vec4 vW; uniform float uNight; uniform sampler2D gDetail; varying vec4 vRoof; varying vec2 vM;\n" + s.fragmentShader.replace("#include <map_fragment>", `#include <map_fragment>
      diffuseColor.rgb = mix(diffuseColor.rgb, vRoof.rgb * exp2((texture2D(gDetail, vM / 5.0).g - 0.5) * 2.5), vRoof.a);`)
      .replace("#include <emissivemap_fragment>", `
      // lit windows: upper floor picture window, ranch house window, or a side window
      vec4 wr = vW.z > 1.5 ? vec4(0.17, 0.82, 0.58, 0.8) : vW.z > 0.5 ? vec4(0.72, 0.9, 0.4, 0.68) : vec4(0.28, 0.42, 0.5, 0.82);
      float inW = step(wr.x, vW.x) * step(vW.x, wr.y) * step(wr.z, vW.y) * step(vW.y, wr.w) * (1.0 - vRoof.a);
      totalEmissiveRadiance += vec3(1.0, 0.62, 0.28) * inW * step(vW.w, 0.5) * (1.2 + 2.5 * vW.w) * uNight;`);
  };
  const lin = (c) => Math.pow(c / 255, 2.2), M = new T.Matrix4(), q = new T.Quaternion(), UP = new T.Vector3(0, 1, 0), p = new T.Vector3(), sc = new T.Vector3();
  maps.forEach((map, hip) => {
    const base = houseGeo(hip);
    for (const c of map.values()) {
      const g = base.clone(), m = c.i.length, kind = new Float32Array(m), roof = new Float32Array(m * 3), me = new T.InstancedMesh(g, mat, m); let hi = 0, lo = 1e9;
      c.i.forEach((h, i) => {
        const y = Math.max(Wd.gridHeight(h[0], h[1]), 0.5);
        // sunk a little, so slopes leave no gap; a hip roof is a quarter of the house's depth
        M.compose(p.set(h[0], y - 0.6, h[1]), q.setFromAxisAngle(UP, h[4]), sc.set(h[2], h[6] + 0.6, h[3])); me.setMatrixAt(i, M);
        kind[i] = h[5]; roof[i * 3] = lin(h[7]); roof[i * 3 + 1] = lin(h[8]); roof[i * 3 + 2] = lin(h[9]); hi = Math.max(hi, y + 15); lo = Math.min(lo, y);
      });
      if (hip) { const pos = g.attributes.position; for (let i = 0; i < pos.count; i++) if (pos.getY(i) > 1.5) pos.setY(i, 1.45); }
      g.setAttribute("aKind", new T.InstancedBufferAttribute(kind, 1)); g.setAttribute("aRoof", new T.InstancedBufferAttribute(roof, 3));
      g.boundingSphere = new T.Sphere(new T.Vector3(c.x, (hi + lo) / 2, c.z), CH * 0.75 + (hi - lo) / 2);
      me.receiveShadow = true; group.add(me); GR.chunks.push({ o: me, x: c.x, z: c.z, d: FAR });
    }
  });
  return n;
}
// walls of an outline into arrays per kind; used for the larger town buildings
function buildBig(group, night) {
  const J = GR.img.towns; if (!J || !J.b.length) return 0;
  const byKind = {}, roofP = [], roofN = [], roofU = [], [x0, z0, size] = GR.info.mid;
  for (const b of J.b) {
    const w = GR.walls[b[0]]; if (!w) continue;
    const p = []; let x = b[2], z = b[3]; p.push([x / 10, z / 10]); for (let i = 4; i < b.length; i += 2) { x += b[i]; z += b[i + 1]; p.push([x / 10, z / 10]); }
    let ar = 0; for (let i = 0; i < p.length; i++) { const q = p[(i + 1) % p.length]; ar += p[i][0] * q[1] - q[0] * p[i][1]; } if (ar < 0) p.reverse();
    let lo = 1e9; for (const q of p) lo = Math.min(lo, Wd.gridHeight(q[0], q[1])); lo = Math.max(lo, 0.5);
    const h = b[1], y1 = lo + h, y0 = lo - 1, B = byKind[b[0]] || (byKind[b[0]] = { p: [], n: [], u: [] });
    const v1 = w.fit ? 1 : Math.max(1, Math.round(h / w.th * (b[0] === "apartment" ? 3 : 4))) / (b[0] === "apartment" ? 3 : 4), tw = w.fit ? w.tw * h / w.th : w.tw; let u = 0;
    for (let i = 0; i < p.length; i++) {
      const a = p[i], c = p[(i + 1) % p.length], dx = c[0] - a[0], dz = c[1] - a[1], L = Math.hypot(dx, dz); if (L < 0.2) continue;
      const u1 = u + Math.max(0.25, Math.round(L / tw * 4) / 4), n = [dz / L, 0, -dx / L], q = [[a, y0, u, 0], [c, y0, u1, 0], [c, y1, u1, v1], [a, y1, u, v1]];
      for (const k of [0, 2, 1, 0, 3, 2]) { B.p.push(q[k][0][0], q[k][1], q[k][0][1]); B.n.push(...n); B.u.push(q[k][2], q[k][3]); } u = u1;
    }
    let f; try { f = T.ShapeUtils.triangulateShape(p.map((q) => new T.Vector2(q[0], q[1])), []); } catch (e) { continue; }
    for (const t of f) for (const k of [t[0], t[2], t[1]]) { roofP.push(p[k][0], y1, p[k][1]); roofN.push(0, 1, 0); roofU.push((p[k][0] - x0) / size, 1 - (p[k][1] - z0) / size); }
  }
  const add = (P, N, U, m) => { face(P, N, [U, 2]); const g = new T.BufferGeometry(); g.setAttribute("position", new T.Float32BufferAttribute(P, 3)); g.setAttribute("normal", new T.Float32BufferAttribute(N, 3)); g.setAttribute("uv", new T.Float32BufferAttribute(U, 2)); const o = new T.Mesh(g, m); o.castShadow = o.receiveShadow = true; group.add(o); };
  for (const k in byKind) { const w = GR.walls[k], m = new T.MeshLambertMaterial({ map: w.map, emissiveMap: w.emi, emissive: 0 }); night.push([m, 0.7, 0.1]); add(byKind[k].p, byKind[k].n, byKind[k].u, m); }
  add(roofP, roofN, roofU, new T.MeshLambertMaterial({ map: GR.tex.mid }));
  return J.b.length;
}

// ---------- trees: crossed pictures, instanced and chunked ----------
function buildTrees(group) {
  const buf = GR.img.treesBin; if (!buf || !GR.tex.trees) return 0;
  const v = new DataView(buf), n = (buf.byteLength / 6) | 0, [x0, z0, size] = GR.info.mid, map = new Map(), AS = [0.94, 1.13, 0.98, 0.88, 0.87, 1.55];
  for (let k = 0; k < n; k++) { const o = k * 6, x = x0 + v.getUint16(o, true) / 65535 * size, z = z0 + v.getUint16(o + 2, true) / 65535 * size; chunkOf(map, x, z).i.push([x, z, v.getUint8(o + 4) * 0.15, v.getUint8(o + 5)]); }
  const P = [], U = [], N = [];
  for (const [cx, cz] of [[1, 0], [0.5, 0.866], [-0.5, 0.866]]) for (const [s, t] of [[-0.5, 0], [0.5, 0], [0.5, 1], [-0.5, 0], [0.5, 1], [-0.5, 1]]) { P.push(cx * s, t, cz * s); U.push(s + 0.5, t); N.push(cx * s * 0.9, 0.55 + t * 0.5, cz * s * 0.9); }
  const base = new T.BufferGeometry(); base.setAttribute("position", new T.Float32BufferAttribute(P, 3)); base.setAttribute("uv", new T.Float32BufferAttribute(U, 2)); base.setAttribute("normal", new T.Float32BufferAttribute(N, 3));
  const mat = new T.MeshLambertMaterial({ map: GR.tex.trees, alphaTest: 0.35, side: T.DoubleSide }); done.add(mat);
  mat.onBeforeCompile = (s) => {
    s.vertexShader = "attribute vec2 aCell; varying float vT;\n" + s.vertexShader.replace("#include <uv_vertex>", "vUv = vec2((aCell.x + 0.01 + uv.x * 0.98) / 3.0, (aCell.y + 0.005 + uv.y * 0.98) / 2.0); vT = uv.y;");
    // both faces lit alike; darker towards the ground, where a crown shades itself; alpha kept up in the small mip levels
    s.fragmentShader = "varying float vT;\n" + s.fragmentShader.replace("#include <map_fragment>", "#include <map_fragment>\n diffuseColor.a *= 1.0 + clamp(length(fwidth(vUv)) * 60.0, 0.0, 1.2); diffuseColor.rgb *= 0.55 + 0.75 * vT;")
      .replace(/gl_FrontFacing/g, "true");
  };
  let seed = 99; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647), M = new T.Matrix4(), q = new T.Quaternion(), UPV = new T.Vector3(0, 1, 0), p = new T.Vector3(), sc = new T.Vector3(), C = new T.Color();
  for (const c of map.values()) {
    const m = c.i.length, g = base.clone(), cell = new Float32Array(m * 2), me = new T.InstancedMesh(g, mat, m); let hi = 0, lo = 1e9;
    c.i.forEach((t, i) => {
      const y = Wd.gridHeight(t[0], t[1]), w = t[2] * AS[t[3]];
      M.compose(p.set(t[0], y - 0.4, t[1]), q.setFromAxisAngle(UPV, rnd() * 6.283), sc.set(w, t[2], w)); me.setMatrixAt(i, M);
      cell[i * 2] = t[3] % 3; cell[i * 2 + 1] = t[3] < 3 ? 1 : 0; const l = 0.75 + rnd() * 0.5; me.setColorAt(i, C.setRGB(l * (0.82 + rnd() * 0.2), l, l * 0.85)); hi = Math.max(hi, y + 20); lo = Math.min(lo, y);
    });
    done.add(me.instanceColor); g.setAttribute("aCell", new T.InstancedBufferAttribute(cell, 2));
    g.boundingSphere = new T.Sphere(new T.Vector3(c.x, (hi + lo) / 2, c.z), CH * 0.75 + (hi - lo) / 2); group.add(me); GR.chunks.push({ o: me, x: c.x, z: c.z, d: FAR });
  }
  return n;
}
function build(group, night) { if (!GR.ready) return null; return (GR.counts = { houses: buildHouses(group), big: buildBig(group, night), trees: buildTrees(group) }); }
function update(cp) { for (const c of GR.chunks) c.o.visible = (c.x - cp.x) ** 2 + (c.z - cp.z) ** 2 < (c.d * GR.reach) ** 2; }
const inMid = (x, z) => { if (!GR.ready || !GR.img.townsBin || !GR.img.townsBin.byteLength) return false; const [x0, z0, s] = GR.info.mid; return x > x0 && z > z0 && x < x0 + s && z < z0 + s; };

root.Ground = { setNight(v) { uNight.value = v; }, load, build, update, linearize, inMid, GLSL, get ready() { return GR.ready; }, get tex() { return GR.tex; }, get walls() { return GR.walls; }, get info() { return GR.info; }, get counts() { return GR.counts; } };
})(typeof window !== "undefined" ? window : globalThis);
