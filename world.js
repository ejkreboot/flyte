/*
 * Scenery: terrain + water, SFO airport with runway markings and full lighting (approach lights
 * with sequenced flashers, PAPI, edge/centreline/TDZ lights), Bay bridges, cities, sky, clouds.
 * Depends on THREE (r128) and WORLD (data.js).
 */
(function (root) {
"use strict";
const T = THREE, Wd = WORLD;
const rnd = (() => { let s = 1234567; return () => ((s = (s * 16807) % 2147483647) / 2147483647); })();
const col = (h) => new T.Color(h);

// ---------- shaders ----------
const LIGHT_VS = `
attribute vec3 color; attribute float size;
uniform float uScale, uPx, uFog, uIntensity, uMinPx, uGlow;
varying vec3 vColor; varying float vAlpha;
#include <common>
#include <logdepthbuf_pars_vertex>
void main(){
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  float d = max(-mv.z, 1.0);
  gl_Position = projectionMatrix * mv;
  float ps = size * uScale * uGlow / d;
  float f = exp(-pow(d * uFog, 2.0));
  vAlpha = clamp(0.35 + ps / uMinPx, 0.5, 1.0) * f * uIntensity;
  gl_PointSize = clamp(ps, uMinPx, 48.0) * uPx;
  vColor = color;
  #include <logdepthbuf_vertex>
}`;
const LIGHT_FS = `
varying vec3 vColor; varying float vAlpha; uniform float uGlow;
#include <common>
#include <logdepthbuf_pars_fragment>
void main(){
  #include <logdepthbuf_fragment>
  vec2 c = gl_PointCoord - 0.5; float r = length(c) * 2.0;
  float core = smoothstep(0.55, 0.0, r), glow = smoothstep(1.0, 0.0, r) * 0.45 * uGlow;
  float a = (core + glow) * vAlpha;
  if (a < 0.01) discard;
  gl_FragColor = vec4(vColor * (0.6 + core * 0.9), a);
}`;
const SKY_VS = `varying vec3 vDir; void main(){ vDir = normalize(position); vec4 p = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position = p.xyww; }`;
const SKY_FS = `
uniform vec3 uZenith, uHorizon, uGround, uSunDir, uSunCol, uMoonDir; uniform float uSunSize, uNight, uHaze, uAir, uDeck; uniform vec3 uFogCol;
varying vec3 vDir;
void main(){
  vec3 d = normalize(vDir);
  float h = d.y;
  vec3 c = mix(uHorizon, uZenith, pow(clamp(h, 0.0, 1.0), 0.45));
  c = mix(c, uGround, smoothstep(0.0, -0.06, h));
  float sd = max(dot(d, uSunDir), 0.0);
  c += uSunCol * (pow(sd, 8.0) * 0.35 + pow(sd, 64.0) * 0.5) * (1.0 - uNight);
  c += uSunCol * smoothstep(1.0 - uSunSize, 1.0 - uSunSize * 0.6, sd) * 2.0 * (1.0 - uNight);
  float horizonGlow = exp(-abs(h) * 12.0) * pow(max(dot(normalize(vec3(d.x,0.0,d.z)), normalize(vec3(uSunDir.x,0.0,uSunDir.z))),0.0), 3.0);
  c += uSunCol * horizonGlow * 0.35 * (1.0 - uNight) * uHaze;
  float md = max(dot(d, uMoonDir), 0.0);
  c += vec3(0.85,0.88,0.95) * smoothstep(0.99985, 0.99992, md) * uNight;
  c += vec3(0.25,0.3,0.4) * pow(md, 200.0) * 0.4 * uNight;
  // the same haze that hides the far ground lies along the horizon; under an overcast the whole sky is its grey
  c = mix(c, uFogCol, 1.0 - exp(-uAir / max(h, 0.004)));
  c = mix(c, uFogCol * (0.86 + 0.14 * smoothstep(0.5, 0.0, h)), uDeck);
  gl_FragColor = vec4(c, 1.0);
}`;
const STAR_VS = `attribute float size; varying float vB; uniform float uPx;
void main(){ vB = size; vec4 p = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position = p.xyww; gl_PointSize = (1.0 + size * 1.6) * uPx; }`;
const STAR_FS = `varying float vB; uniform float uAlpha; void main(){ vec2 c = gl_PointCoord-0.5; float a = smoothstep(0.5,0.0,length(c)); gl_FragColor = vec4(vec3(0.9,0.93,1.0), a * uAlpha * (0.4 + vB*0.6)); }`;

// ---------- canvas helpers ----------
function canvas(w, h) { const c = document.createElement("canvas"); c.width = w; c.height = h; return c; }
function noiseCanvas(size, base, amp, scale) {
  const c = canvas(size, size), g = c.getContext("2d"), img = g.createImageData(size, size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let n = 0, a = 1, f = scale, tot = 0;
    for (let o = 0; o < 4; o++) { n += Wd.vnoise((x * f) / size * 8, (y * f) / size * 8) * a; tot += a; a *= 0.5; f *= 2; }
    n /= tot;
    const v = base + (n - 0.5) * amp + (rnd() - 0.5) * amp * 0.25, i = (y * size + x) * 4;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = Math.max(0, Math.min(255, v)); img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0); return c;
}
// tileable value noise for clouds
function cloudCanvas(size) {
  const c = canvas(size, size), g = c.getContext("2d"), img = g.createImageData(size, size);
  const P = 16, grid = [];
  for (let i = 0; i < P * P * 16; i++) grid.push(rnd());
  const vn = (x, y, p) => {
    const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi, u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    const at = (i, j) => grid[(((j % p) + p) % p) * p + (((i % p) + p) % p)];
    const a = at(xi, yi), b = at(xi + 1, yi), cc = at(xi, yi + 1), d = at(xi + 1, yi + 1);
    return a + (b - a) * u + (cc - a) * v + (a - b - cc + d) * u * v;
  };
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let n = 0, a = 0.5, p = 4;
    for (let o = 0; o < 5; o++) { n += vn((x / size) * p, (y / size) * p, p) * a; a *= 0.5; p *= 2; }
    const i = (y * size + x) * 4, v = Math.max(0, Math.min(1, (n - 0.32) * 2.4));
    img.data[i] = img.data[i + 1] = img.data[i + 2] = 255; img.data[i + 3] = v * 255;
  }
  g.putImageData(img, 0, 0); return c;
}
function tex(c, rep) {
  const t = new T.CanvasTexture(c);
  if (rep) { t.wrapS = t.wrapT = T.RepeatWrapping; }
  t.anisotropy = 4;
  return t;
}

// ---------- light point clouds ----------
class Lights {
  constructor() { this.p = []; this.c = []; this.s = []; }
  add(x, y, z, color, size) { this.p.push(x, y, z); const c = col(color); this.c.push(c.r, c.g, c.b); this.s.push(size); return this.s.length - 1; }
  build(mat) {
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.Float32BufferAttribute(this.p, 3));
    g.setAttribute("color", new T.Float32BufferAttribute(this.c, 3));
    g.setAttribute("size", new T.Float32BufferAttribute(this.s, 1));
    const pts = new T.Points(g, mat); pts.frustumCulled = false; return pts;
  }
}
function lightMat(minPx, scale) {
  return new T.ShaderMaterial({
    uniforms: { uScale: { value: scale || 600 }, uPx: { value: 1 }, uFog: { value: 0 }, uIntensity: { value: 1 }, uGlow: { value: 1 }, uMinPx: { value: minPx || 1.5 } },
    vertexShader: LIGHT_VS, fragmentShader: LIGHT_FS, transparent: true, depthWrite: false, blending: T.AdditiveBlending,
  });
}

class World {
  constructor(scene, onProgress) {
    this.scene = scene; this.t = 0;
    const prog = onProgress || (() => {});
    prog("terrain");
    Wd.buildGrid();
    this.root = new T.Group(); scene.add(this.root);
    this.lightMats = []; this.exposure = 1;
    this.uSkyHor = { value: new T.Vector3(0.5, 0.6, 0.7) }; this.uWaterT = { value: 0 };
    this.buildSky();
    this.buildTerrain();
    prog("airport");
    this.buildAirport();
    this.buildAirportLights();
    prog("city");
    this.buildCity();
    this.buildBridges();
    Ground.build(this.root, this.aptNight);
    this.buildClouds();
    this.sun = new T.DirectionalLight(0xffffff, 1); this.sun.position.set(0, 1, 0);
    this.hemi = new T.HemisphereLight(0xbcd4ff, 0x6b6a55, 0.5);
    scene.add(this.sun, this.hemi, this.sun.target);
    this.landing = new T.SpotLight(0xfff4e0, 0, 1800, 0.30, 0.5, 1.2);
    scene.add(this.landing, this.landing.target);
    scene.fog = new T.FogExp2(0xc4d6e6, 1.6e-5);
    // one shadow map over the airport; nothing in it moves, so it is drawn only when the sun changes
    this.sun.castShadow = true; const sh = this.sun.shadow, sc = sh.camera; sh.mapSize.set(4096, 4096); sh.autoUpdate = false; sh.bias = -0.0006; sh.normalBias = 0.6;
    sc.left = sc.bottom = -2700; sc.right = sc.top = 2700; sc.near = 100; sc.far = 12000;
    Ground.linearize(scene);
  }

  // ---------------- sky ----------------
  buildSky() {
    this.skyMat = new T.ShaderMaterial({
      uniforms: { uZenith: { value: col(0x2f6fc0) }, uHorizon: { value: col(0xb9d3ea) }, uGround: { value: col(0x7d8a90) },
        uSunDir: { value: new T.Vector3(0, 1, 0) }, uSunCol: { value: col(0xfff2dd) }, uMoonDir: { value: new T.Vector3(0, 1, 0) },
        uSunSize: { value: 0.00012 }, uNight: { value: 0 }, uHaze: { value: 1 }, uAir: { value: 0 }, uDeck: { value: 0 }, uFogCol: { value: new T.Color() } },
      vertexShader: SKY_VS, fragmentShader: SKY_FS, side: T.BackSide, depthWrite: false, depthTest: false,
    });
    this.sky = new T.Mesh(new T.SphereGeometry(1000, 32, 16), this.skyMat);
    this.sky.renderOrder = -10; this.sky.frustumCulled = false;
    this.scene.add(this.sky);
    const sp = [], ss = [];
    for (let i = 0; i < 2600; i++) {
      const u = rnd() * 2 - 1, th = rnd() * Math.PI * 2, y = Math.abs(u);
      const r = Math.sqrt(1 - y * y);
      sp.push(Math.cos(th) * r * 900, y * 900, Math.sin(th) * r * 900); ss.push(Math.pow(rnd(), 3));
    }
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.Float32BufferAttribute(sp, 3)); g.setAttribute("size", new T.Float32BufferAttribute(ss, 1));
    this.starMat = new T.ShaderMaterial({ uniforms: { uAlpha: { value: 0 }, uPx: { value: 1 } }, vertexShader: STAR_VS, fragmentShader: STAR_FS,
      transparent: true, depthWrite: false, depthTest: false, blending: T.AdditiveBlending });
    this.stars = new T.Points(g, this.starMat); this.stars.renderOrder = -9; this.stars.frustumCulled = false;
    this.scene.add(this.stars);
  }

  // ---------------- terrain ----------------
  landColor(h, u, n, x, z) {
    // December: green winter hills, olive lowlands, grey cities
    let r, g, b;
    const hf = Math.min(1, Math.max(0, h / 500));
    r = 120 - 40 * hf + n * 30; g = 134 - 22 * hf + n * 26; b = 84 - 26 * hf + n * 14;
    if (h > 250) { const t = Math.min(1, (h - 250) / 500); r += (110 - r) * t * 0.4; g += (104 - g) * t * 0.4; b += (84 - b) * t * 0.4; }
    if (u > 0.05) { const t = Math.min(1, u * 1.1); const gv = 150 + n * 40; r += (gv - r) * t; g += (gv - 4 - g) * t; b += (gv - 12 - b) * t; }
    return [r, g, b];
  }
  buildTerrain() {
    const G = Wd.GRID, NX = G.NX, NZ = G.NZ, xs = G.xs, zs = G.zs;
    // geometry: rectilinear grid, fine over the approach and coarse far away
    const pos = new Float32Array(NX * NZ * 3), uv = new Float32Array(NX * NZ * 2);
    for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) {
      const k = j * NX + i, x = xs[i], z = zs[j];
      pos[k * 3] = x; pos[k * 3 + 1] = G.water[k] ? -0.6 : G.h[k]; pos[k * 3 + 2] = z;
      uv[k * 2] = (x - G.x0) / G.size; uv[k * 2 + 1] = 1 - (z - G.z0) / G.size;
    }
    const idx = new Uint32Array((NX - 1) * (NZ - 1) * 6);
    let o = 0;
    for (let j = 0; j < NZ - 1; j++) for (let i = 0; i < NX - 1; i++) {
      const a = j * NX + i, b = a + 1, c = a + NX, d = c + 1;
      idx[o++] = a; idx[o++] = c; idx[o++] = b; idx[o++] = b; idx[o++] = c; idx[o++] = d;
    }
    const geo = new T.BufferGeometry();
    geo.setAttribute("position", new T.BufferAttribute(pos, 3));
    geo.setAttribute("uv", new T.BufferAttribute(uv, 2));
    geo.setIndex(new T.BufferAttribute(idx, 1));
    geo.computeVertexNormals();
    this.terrainMat = Wd.hasImagery() ? this.imageryMaterial() : this.paintedMaterial();
    this.terrain = new T.Mesh(geo, this.terrainMat);
    this.root.add(this.terrain);
    // ocean beyond grid
    const far = new T.Mesh(new T.PlaneGeometry(700000, 700000), new T.MeshPhongMaterial({ color: 0x2b5366, specular: 0x334455, shininess: 40 }));
    far.rotation.x = -Math.PI / 2; far.position.y = -2; this.farWater = far; this.root.add(far);
    // fill hole under grid with land-coloured skirt (below grid so it never shows inside)
  }

  // land within ~600 m of each 100 m DEM cell (0..1), for the lighter shallows along the shore
  shallows() {
    const D = Wd.DEM, N = D.N, w = D.w, R = 6;
    const tmp = new Float32Array(N * N), near = new Float32Array(N * N);
    for (let j = 0; j < N; j++) { let acc = 0; for (let i = -R; i < N + R; i++) { if (i + R < N) acc += 1 - w[j * N + i + R]; if (i - R - 1 >= 0) acc -= 1 - w[j * N + i - R - 1]; if (i >= 0 && i < N) tmp[j * N + i] = acc; } }
    for (let i = 0; i < N; i++) { let acc = 0; for (let j = -R; j < N + R; j++) { if (j + R < N) acc += tmp[(j + R) * N + i]; if (j - R - 1 >= 0) acc -= tmp[(j - R - 1) * N + i]; if (j >= 0 && j < N) near[j * N + i] = acc / ((2 * R + 1) * (2 * R + 1)); } }
    return near;
  }

  // aerial photos on land; water, its sheen and the shallows from the elevation mask, drawn in the shader
  imageryMaterial() {
    const G = Wd.GRID, D = Wd.DEM, N = D.N, w = D.w;
    const photo = (im) => { const t = new T.Texture(im); t.anisotropy = 8; t.needsUpdate = true; return t; };
    const far = photo(Wd.IMG.far), near = photo(Wd.IMG.near);
    const sh = this.shallows(), data = new Uint8Array(N * N * 4);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const k = j * N + i, q = ((N - 1 - j) * N + i) * 4;      // texture row 0 is the south edge (v = 0)
      data[q] = w[k] * 255; data[q + 1] = Math.min(1, sh[k]) * 255; data[q + 3] = 255;
    }
    const wt = new T.DataTexture(data, N, N, T.RGBAFormat);
    wt.magFilter = T.LinearFilter; wt.minFilter = T.LinearMipmapLinearFilter; wt.generateMipmaps = true; wt.needsUpdate = true;
    // night glow: the built-up density from the photos, plus speckle (water is cut in the shader)
    const S = 2048, CN = 601, cst = G.size / (CN - 1);
    const small = canvas(CN, CN), sx = small.getContext("2d"), gi = sx.createImageData(CN, CN), urb = new Float32Array(CN * CN);
    for (let j = 0; j < CN; j++) for (let i = 0; i < CN; i++) {
      const k = j * CN + i, x = G.x0 + i * cst, z = G.z0 + j * cst;
      const u = Wd.isWater(x, z) ? 0 : Math.min(1, Wd.urbanAt(x, z));
      urb[k] = u; gi.data[k * 4] = 90 * u; gi.data[k * 4 + 1] = 52 * u; gi.data[k * 4 + 2] = 22 * u; gi.data[k * 4 + 3] = 255;
    }
    sx.putImageData(gi, 0, 0);
    const glow = canvas(S, S), gg = glow.getContext("2d");
    gg.drawImage(small, 0, 0, S, S);
    // street-light points: a 600 m tile of random dots, repeated; its mipmaps fade it to an even glow far away
    const P = 512, pat = canvas(P, P), pg = pat.getContext("2d");
    pg.fillStyle = "#000"; pg.fillRect(0, 0, P, P);
    for (let q = 0; q < 7000; q++) {
      const b = rnd(), x = rnd() * P, y = rnd() * P;
      pg.fillStyle = b < 0.55 ? "#ffaa50" : b < 0.85 ? "#ffe6c0" : "#c8dcff";
      pg.fillRect(x, y, 1, 1);
      if (rnd() < 0.25) { pg.globalAlpha = 0.35; pg.fillRect(x - 1, y, 3, 1); pg.fillRect(x, y - 1, 1, 3); pg.globalAlpha = 1; }
    }
    const lp = tex(pat, true); lp.anisotropy = 8;
    const GD = Ground.ready ? Ground : null, gi3 = GD ? GD.info : null, v3 = (a) => new T.Vector3(a[0], a[1], a[2]);
    const mat = new T.MeshPhongMaterial({ map: far, specular: 0x8899aa, shininess: 60, emissiveMap: tex(glow), emissive: 0x000000 });
    const dt = tex(noiseCanvas(256, 168, 70, 2), true);
    const nb = new T.Vector4((G.fx[0] - G.x0) / G.size, 1 - (G.fz[1] - G.z0) / G.size, (G.fx[1] - G.fx[0]) / G.size, (G.fz[1] - G.fz[0]) / G.size);
    mat.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, { nearMap: { value: near }, waterMap: { value: wt }, detailMap: { value: dt }, lightPat: { value: lp }, nearBox: { value: nb }, waterN: { value: N }, uSkyHor: this.uSkyHor, uWaterT: this.uWaterT });
      if (GD) Object.assign(s.uniforms, { midMap: { value: GD.tex.mid }, midMask: { value: GD.tex.mask }, gDetail: { value: GD.tex.detail }, tGain: { value: v3(gi3.gain) }, tOff: { value: v3(gi3.off) },
        midBox: { value: new T.Vector4((gi3.mid[0] - G.x0) / G.size, 1 - (gi3.mid[1] + gi3.mid[2] - G.z0) / G.size, gi3.mid[2] / G.size, gi3.mid[2] / G.size) } });
      s.fragmentShader = "uniform sampler2D nearMap;\nuniform sampler2D waterMap;\nuniform sampler2D detailMap;\nuniform sampler2D lightPat;\nuniform vec4 nearBox;\nuniform float waterN;\nuniform vec3 uSkyHor;\nuniform float uWaterT;\n" + (GD ? "uniform sampler2D midMap, midMask; uniform vec3 tGain, tOff; uniform vec4 midBox;\n" + GD.GLSL : "") + s.fragmentShader
        .replace("#include <map_fragment>", `
          vec4 texelColor = texture2D(map, vUv);          // display values here; linear further down
          vec2 nuv = (vUv - nearBox.xy) / nearBox.zw;
          float nf = clamp(min(min(nuv.x, 1.0 - nuv.x), min(nuv.y, 1.0 - nuv.y)) / 0.04, 0.0, 1.0);
          texelColor = mix(texelColor, texture2D(nearMap, nuv), nf);
          vec2 wm = texture2D(waterMap, (vUv * (waterN - 1.0) + 0.5) / waterN).rg;
          float wa = smoothstep(0.45, 0.62, wm.r), mf = 0.0;
          vec2 wxz = vec2(vUv.x, 1.0 - vUv.y) * ${G.size.toFixed(1)};
          ${GD ? `
          texelColor.rgb = clamp(max(texelColor.rgb * tGain + tOff, texelColor.rgb * vec3(0.6, 0.62, 0.5)), 0.0, 1.0);
          vec2 muv = (vUv - midBox.xy) / midBox.zw;
          mf = clamp(min(min(muv.x, 1.0 - muv.x), min(muv.y, 1.0 - muv.y)) / 0.05, 0.0, 1.0);
          texelColor.rgb = mix(texelColor.rgb, pow(mapTexelToLinear2(texture2D(midMap, muv)).rgb, vec3(1.0 / 2.2)), mf);
          wa = mix(wa, smoothstep(0.35, 0.65, texture2D(midMask, muv).r), mf);` : ""}
          vec3 lc = pow(texelColor.rgb, vec3(2.2));
          ${GD ? "lc = surfaceDetail(lc, wxz, 0.45 + 0.4 * mf);" : "lc *= mix(1.0, texture2D(detailMap, vUv * 140.0).r * 1.5, 0.3);"}
          // Bay water: silty green-grey, paler over the shallows, wind streaks and chop, sky mirrored at low angles
          vec3 wcol = pow(mix(vec3(0.19, 0.30, 0.325), vec3(0.42, 0.47, 0.41), min(0.5, wm.g * 1.4)), vec3(2.2)) * (0.35 + 0.65 * clamp(dot(uSkyHor, vec3(0.6)), 0.05, 1.0));
          vec2 w1 = wxz * vec2(1.0, 0.45), dr = vec2(uWaterT * 0.8, uWaterT * 0.5);
          float chop = texture2D(detailMap, w1 / 46.0 + dr / 46.0).r + texture2D(detailMap, w1.yx / 19.0 - dr / 30.0).r + texture2D(detailMap, w1 / 730.0).r - 1.98;
          float cosv = abs(dot(normalize(vNormal), normalize(vViewPosition)));
          float fres = 0.02 + 0.75 * pow(1.0 - cosv, 4.0) * (0.8 + 0.5 * chop);
          waterLit = mix(wcol * (1.0 + 0.8 * chop), uSkyHor * (0.8 + 0.35 * chop), clamp(fres, 0.0, 1.0)) * wa;
          diffuseColor.rgb *= lc * (1.0 - wa);`)
        .replace("#include <specularmap_fragment>", "float specularStrength = wa * 0.5 * smoothstep(0.0, 0.55, chop);")
        .replace("void main() {", "vec3 waterLit = vec3(0.0);\n" + (GD ? "vec4 mapTexelToLinear2(vec4 c){ return sRGBToLinear(c); }\n" : "") + "void main() {")
        .replace("#include <tonemapping_fragment>", "gl_FragColor.rgb += waterLit;\n#include <tonemapping_fragment>")
        .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
          totalEmissiveRadiance *= 4.0 * (1.0 - wa) * smoothstep(0.5, 0.85, wm.g) * pow(vec3(1.0) * (0.2 + texture2D(lightPat, vUv * ${(G.size / 600).toFixed(1)}).rgb * 24.0 * smoothstep(0.3, 0.6, dot(texelColor.rgb, vec3(0.3, 0.5, 0.2)))), vec3(2.2));`);
    };
    return mat;
  }

  // the generated look, used when the photos are missing
  paintedMaterial() {
    const G = Wd.GRID;
    // colour texture: land colour from a 200 m raster of real heights, then sharp water from the 100 m mask
    const S = 2048, mpp = G.size / S, CN = 601, cst = G.size / (CN - 1);
    const small = canvas(CN, CN), sg = small.getContext("2d"), im = sg.createImageData(CN, CN);
    const glowS = canvas(CN, CN), gsx = glowS.getContext("2d"), gi = gsx.createImageData(CN, CN);
    const urb = new Float32Array(CN * CN);
    for (let j = 0; j < CN; j++) for (let i = 0; i < CN; i++) {
      const k = j * CN + i, x = G.x0 + i * cst, z = G.z0 + j * cst;
      const h = Math.max(0, Wd.landHeight(x, z)), u = Wd.isWater(x, z) ? 0 : Wd.urbanAt(x, z) * Math.max(0, 1 - h / 260);
      const c = this.landColor(h, u, Wd.vnoise(x / 900, z / 900), x, z);
      urb[k] = u;
      im.data[k * 4] = c[0]; im.data[k * 4 + 1] = c[1]; im.data[k * 4 + 2] = c[2]; im.data[k * 4 + 3] = 255;
      const ug = Math.min(1, u);
      gi.data[k * 4] = 120 * ug; gi.data[k * 4 + 1] = 70 * ug; gi.data[k * 4 + 2] = 30 * ug; gi.data[k * 4 + 3] = 255;
    }
    sg.putImageData(im, 0, 0); gsx.putImageData(gi, 0, 0);
    const land = canvas(S, S), lg = land.getContext("2d");
    lg.imageSmoothingEnabled = true; lg.drawImage(small, 0, 0, S, S);
    const glow = canvas(S, S), gg = glow.getContext("2d");
    gg.drawImage(glowS, 0, 0, S, S);
    // urban speckle
    for (let q = 0; q < 160000; q++) {
      const px = rnd() * S, py = rnd() * S;
      const u = urb[Math.round((py / S) * (CN - 1)) * CN + Math.round((px / S) * (CN - 1))];
      if (u > 0.08 && rnd() < u) {
        const v = 110 + rnd() * 110 | 0;
        lg.fillStyle = `rgb(${v},${v - 4},${v - 10})`; lg.fillRect(px, py, 1 + rnd() * 1.5, 1 + rnd() * 1.5);
        const b = rnd(); gg.fillStyle = b < 0.6 ? "rgba(255,170,80,0.9)" : b < 0.85 ? "rgba(255,230,190,0.9)" : "rgba(200,220,255,0.8)"; gg.fillRect(px, py, 1, 1);
      } else if (u <= 0.08 && rnd() < 0.12) {
        const v = rnd(); lg.fillStyle = v < 0.5 ? "rgba(70,90,50,0.5)" : "rgba(150,150,100,0.35)"; lg.fillRect(px, py, 2, 2);
      }
    }
    // water layer (colour with a lighter shallow fringe) and its mask
    const waterC = canvas(S, S), maskC = canvas(S, S);
    if (Wd.hasDem()) {
      const D = Wd.DEM, N = D.N, w = D.w;
      const near = this.shallows();
      const wd = waterC.getContext("2d").createImageData(S, S), md = maskC.getContext("2d").createImageData(S, S);
      const sc = (N - 1) / S;
      for (let py = 0; py < S; py++) {
        const fz = (py + 0.5) * sc, j = Math.min(N - 2, fz | 0), v = fz - j;
        for (let px = 0; px < S; px++) {
          const fx = (px + 0.5) * sc, i = Math.min(N - 2, fx | 0), u = fx - i, k = j * N + i;
          const wv = (w[k] * (1 - u) + w[k + 1] * u) * (1 - v) + (w[k + N] * (1 - u) + w[k + N + 1] * u) * v;
          if (wv < 0.5) continue;
          const nl = (near[k] * (1 - u) + near[k + 1] * u) * (1 - v) + (near[k + N] * (1 - u) + near[k + N + 1] * u) * v;
          const t = Math.min(0.5, nl * 1.4), e = Math.min(1, (wv - 0.5) * 6), q = (py * S + px) * 4;
          wd.data[q] = 43 + (112 - 43) * t; wd.data[q + 1] = 83 + (128 - 83) * t; wd.data[q + 2] = 102 + (116 - 102) * t; wd.data[q + 3] = 255 * e;
          md.data[q] = md.data[q + 1] = md.data[q + 2] = 154; md.data[q + 3] = 255 * e;
        }
      }
      waterC.getContext("2d").putImageData(wd, 0, 0); maskC.getContext("2d").putImageData(md, 0, 0);
    }
    const toPx = (p) => [(p[0] - G.x0) / mpp, (p[1] - G.z0) / mpp];
    const path = (g, poly) => { g.beginPath(); poly.forEach((p, i) => { const q = toPx(p); i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1]); }); g.closePath(); };
    const out = canvas(S, S), og = out.getContext("2d");
    og.drawImage(land, 0, 0);
    const spec = canvas(S / 2, S / 2), spg = spec.getContext("2d");
    spg.fillStyle = "#000"; spg.fillRect(0, 0, S / 2, S / 2);
    if (Wd.hasDem()) {
      og.drawImage(waterC, 0, 0);
      spg.drawImage(maskC, 0, 0, S / 2, S / 2);
      gg.globalCompositeOperation = "destination-out"; gg.drawImage(maskC, 0, 0);
      gg.globalCompositeOperation = "destination-over"; gg.fillStyle = "#000"; gg.fillRect(0, 0, S, S); gg.globalCompositeOperation = "source-over";
    } else {
      const water = (g, color) => { g.fillStyle = color; path(g, Wd.OCEAN_W); g.fill(); path(g, Wd.BAY_W); g.fill(); };
      water(og, "#2b5366");
      og.save(); path(og, Wd.BAY_W); og.clip(); og.lineJoin = "round";
      for (const [w, a] of [[26, 0.12], [14, 0.18], [6, 0.25]]) { og.strokeStyle = `rgba(110,130,120,${a})`; og.lineWidth = w; path(og, Wd.BAY_W); og.stroke(); }
      og.restore();
      for (const isl of Wd.ISL_W) { og.save(); path(og, isl.p); og.clip(); og.drawImage(land, 0, 0); og.restore(); }
      spg.save(); spg.scale(0.5, 0.5); water(spg, "#9a9a9a"); spg.fillStyle = "#000"; for (const isl of Wd.ISL_W) { path(spg, isl.p); spg.fill(); } spg.restore();
      gg.fillStyle = "#000"; path(gg, Wd.OCEAN_W); gg.fill(); path(gg, Wd.BAY_W); gg.fill();
    }
    // salt ponds in the south Bay
    const ponds = [[[37.50, -122.13], [37.49, -122.08], [37.47, -122.09], [37.48, -122.14], "rgba(150,80,70,0.55)"],
      [[37.53, -122.10], [37.51, -122.06], [37.49, -122.07], [37.51, -122.11], "rgba(120,110,60,0.5)"],
      [[37.46, -122.06], [37.45, -121.99], [37.44, -122.00], [37.44, -122.06], "rgba(90,120,80,0.5)"],
      [[37.55, -122.14], [37.54, -122.12], [37.52, -122.13], [37.53, -122.16], "rgba(160,100,80,0.5)"]];
    for (const p of ponds) { og.fillStyle = p[4]; path(og, p.slice(0, 4).map((q) => Wd.ll(q[0], q[1]))); og.fill(); }
    og.save(); path(og, Wd.AIRPORT_W); og.clip(); og.fillStyle = "#6f7d5a"; og.fillRect(0, 0, S, S); og.restore();
    spg.save(); spg.scale(0.5, 0.5); spg.fillStyle = "#000"; path(spg, Wd.AIRPORT_W); spg.fill(); spg.restore();
    const detail = noiseCanvas(256, 168, 70, 2);
    const mat = new T.MeshPhongMaterial({ map: tex(out), specularMap: tex(spec), specular: 0x8899aa, shininess: 60, emissiveMap: tex(glow), emissive: 0x000000 });
    const dt = tex(detail, true);
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.detailMap = { value: dt };
      sh.fragmentShader = "uniform sampler2D detailMap;\n" + sh.fragmentShader.replace("#include <map_fragment>",
        "#include <map_fragment>\n float dw = specularStrength0();\n diffuseColor.rgb *= mix(texture2D(detailMap, vUv * 140.0).rgb * 1.5, vec3(1.0), dw);")
        .replace("void main() {", "float specularStrength0(){ return texture2D(specularMap, vUv).r; }\nvoid main() {");
    };
    return mat;
  }

  // ---------------- airport ----------------
  buildAirport() {
    const g = new T.Group();
    g.rotation.y = Math.atan2(Wd.RIGHT[0], Wd.FWD[0]);
    this.airport = g; this.root.add(g);
    const Y = Wd.RWY_ELEV;
    this.aptNight = [];
    if (Wd.APT) this.aptNight = AirportOSM.build(this, g, Y);
    else {
    // ground texture in runway frame
    const aMin = -200, aMax = 4750, lMin = -620, lMax = 2800, S = 2048, mpp = (aMax - aMin) / S, H = Math.ceil((lMax - lMin) / mpp);
    const c = canvas(S, H), cg = c.getContext("2d");
    const px = (a, l) => [(a - aMin) / mpp, (l - lMin) / mpp];
    cg.fillStyle = "#6a7a4f"; cg.fillRect(0, 0, S, H);
    const photo = Wd.hasImagery();
    if (photo) {
      // the near aerial photo, turned into the runway frame: image px -> world -> runway (a, l) -> canvas px
      const G = Wd.GRID, im = Wd.IMG.near, sx = (G.fx[1] - G.fx[0]) / im.width, sz = (G.fz[1] - G.fz[0]) / im.height;
      const cpx = (ix, iy) => { const r = Wd.toRw(G.fx[0] + ix * sx, G.fz[0] + iy * sz); return px(r[0], r[1]); };
      const o = cpx(0, 0), ex = cpx(1, 0), ey = cpx(0, 1);
      cg.save(); cg.setTransform(ex[0] - o[0], ex[1] - o[1], ey[0] - o[0], ey[1] - o[1], o[0], o[1]); cg.drawImage(im, 0, 0); cg.restore();
    } else {
      for (let i = 0; i < 9000; i++) { const v = rnd(); cg.fillStyle = v < 0.5 ? "rgba(90,110,60,0.35)" : "rgba(140,140,95,0.3)"; cg.fillRect(rnd() * S, rnd() * H, 3 + rnd() * 10, 3 + rnd() * 10); }
    }
    cg.fillStyle = "#9d9d97";
    for (const r of Wd.APRONS) { const p0 = px(r[0], r[1]), p1 = px(r[2], r[3]); cg.fillRect(p0[0], p0[1], p1[0] - p0[0], p1[1] - p0[1]); }
    cg.lineCap = "round"; cg.lineJoin = "round";
    for (const t of Wd.TAXIWAYS) {
      cg.strokeStyle = "#55585b"; cg.lineWidth = t.w / mpp; cg.beginPath(); t.pts.forEach((p, i) => { const q = px(p[0], p[1]); i ? cg.lineTo(q[0], q[1]) : cg.moveTo(q[0], q[1]); }); cg.stroke();
      cg.strokeStyle = "rgba(220,180,40,0.8)"; cg.lineWidth = 0.6; cg.stroke();
    }
    // runway shoulders
    cg.fillStyle = "#5b5e60";
    for (const r of Wd.RUNWAYS) {
      if (r.dir === "a") { const p0 = px(r.a - 5, r.l - r.w / 2 - 8), p1 = px(r.a + r.len + 5, r.l + r.w / 2 + 8); cg.fillRect(p0[0], p0[1], p1[0] - p0[0], p1[1] - p0[1]); }
      else { const p0 = px(r.a - r.w / 2 - 8, r.l - 5), p1 = px(r.a + r.w / 2 + 8, r.l + r.len + 5); cg.fillRect(p0[0], p0[1], p1[0] - p0[0], p1[1] - p0[1]); }
    }
    // roads / parking
    cg.fillStyle = "#77777a";
    for (let i = 0; i < (photo ? 0 : 30); i++) { const p = px(3700 + rnd() * 900, -400 + rnd() * 1800); cg.fillRect(p[0], p[1], 20 + rnd() * 30, 10 + rnd() * 20); }
    const gtex = tex(c);
    // polygon mesh
    const shape = new T.Shape(Wd.AIRPORT_W.map((p) => { const r = Wd.toRw(p[0], p[1]); return new T.Vector2(r[0], r[1]); }));
    const sgeo = new T.ShapeGeometry(shape);
    const sp = sgeo.attributes.position, suv = [];
    for (let i = 0; i < sp.count; i++) {
      const a = sp.getX(i), l = sp.getY(i);
      sp.setXYZ(i, a, Y, l); suv.push((a - aMin) / (aMax - aMin), 1 - (l - lMin) / (H * mpp));
    }
    sgeo.setAttribute("uv", new T.Float32BufferAttribute(suv, 2));
    const ix = sgeo.index.array; for (let i = 0; i < ix.length; i += 3) { const t = ix[i + 1]; ix[i + 1] = ix[i + 2]; ix[i + 2] = t; }
    sgeo.computeVertexNormals();
    const nrm = sgeo.attributes.normal; for (let i = 0; i < nrm.count; i++) nrm.setXYZ(i, 0, 1, 0);
    const ground = new T.Mesh(sgeo, new T.MeshLambertMaterial({ map: gtex }));
    g.add(ground);
    // seawall skirt
    const sk = [], AW = Wd.AIRPORT_W.map((p) => Wd.toRw(p[0], p[1]));
    for (let i = 0; i < AW.length; i++) {
      const p = AW[i], q = AW[(i + 1) % AW.length];
      sk.push(p[0], Y, p[1], q[0], Y, q[1], p[0], -1.5, p[1], q[0], Y, q[1], q[0], -1.5, q[1], p[0], -1.5, p[1]);
    }
    const skg = new T.BufferGeometry(); skg.setAttribute("position", new T.Float32BufferAttribute(sk, 3)); skg.computeVertexNormals();
    g.add(new T.Mesh(skg, new T.MeshLambertMaterial({ color: 0x8a857a, side: T.DoubleSide })));
    }
    // runways: the photo carries the pavement and its rubber; without it, plain asphalt and painted-on rubber
    const PH = Ground.ready && Wd.APT;
    const asphalt = tex(noiseCanvas(256, 78, 34, 3), true);
    const rwMat = new T.MeshLambertMaterial({ color: 0xffffff, map: asphalt });
    const markMat = new T.MeshLambertMaterial({ color: 0xf2f2ee, side: T.DoubleSide });
    if (PH) AirportOSM.wearPaint(markMat);
    const rubberMat = new T.MeshLambertMaterial({ color: 0x1d1e20, transparent: true, opacity: 0.55, depthWrite: false, side: T.DoubleSide });
    const mk = [], rub = [];
    // quads in runway-local coords (u along runway from its threshold, v to the right), mapped to airport frame
    const quad = (arr, rwy, u0, v0, u1, v1, y) => {
      const P = (u, v) => rwy.dir === "a" ? [rwy.a + u, rwy.l + v] : [rwy.a - v, rwy.l + u];
      const A = P(u0, v0), B = P(u0, v1), C = P(u1, v0), D = P(u1, v1);
      if (rwy.dir === "a") arr.push(A[0], y, A[1], B[0], y, B[1], C[0], y, C[1], C[0], y, C[1], B[0], y, B[1], D[0], y, D[1]);
      else arr.push(A[0], y, A[1], C[0], y, C[1], B[0], y, B[1], C[0], y, C[1], D[0], y, D[1], B[0], y, B[1]);
    };
    const FTm = 0.3048;
    const decals = [];
    for (const r of Wd.RUNWAYS) {
      const L = r.len, w = r.w;
      // asphalt
      const geo = new T.PlaneGeometry(1, 1); geo.rotateX(-Math.PI / 2);
      const m = new T.Mesh(geo, rwMat);
      if (r.dir === "a") { m.scale.set(L, 1, w); m.position.set(r.a + L / 2, Y + 0.04, r.l); }
      else { m.scale.set(w, 1, L); m.position.set(r.a, Y + 0.04 + (r.id === "01R" ? 0.005 : 0.01), r.l + L / 2); }
      const uvA = geo.attributes.uv; for (let i = 0; i < uvA.count; i++) uvA.setXY(i, uvA.getX(i) * (r.dir === "a" ? L : w) / 40, uvA.getY(i) * (r.dir === "a" ? w : L) / 40);
      if (!PH) g.add(m);
      const y = Y + 0.09;
      for (const end of [0, 1]) {
        // end 0: landing threshold at u=0 heading +u; end 1: reciprocal
        const U = (u) => (end ? L - u : u), V = (v) => (end ? -v : v);
        const qq = (arr, u0, v0, u1, v1) => { const a0 = U(u0), a1 = U(u1), b0 = V(v0), b1 = V(v1); quad(arr, r, Math.min(a0, a1), Math.min(b0, b1), Math.max(a0, a1), Math.max(b0, b1), y); };
        // threshold bars (16)
        for (let i = 0; i < 16; i++) { const half = i < 8 ? -1 : 1, k = i % 8; const v0 = half * (3 + k * 3.45), v1 = v0 + half * 1.75; qq(mk, 6, Math.min(v0, v1), 6 + 45.7, Math.max(v0, v1)); }
        // centreline
        for (let u = 6 + 45.7 + 12 + 18 + 12; u < L - 80; u += 61) qq(mk, u, -0.45, Math.min(u + 36.6, L - 80), 0.45);
        // aiming point
        if (r.main || r.id === "28R") for (const s of [-1, 1]) qq(mk, 311, s > 0 ? 11 : -20, 311 + 45.7, s > 0 ? 20 : -11);
        // TDZ
        const tdz = [[152, 3], [457, 2], [610, 2], [762, 1], [914, 1]];
        if (r.main || r.id === "28R") for (const [u0, nb] of tdz) for (const s of [-1, 1]) for (let b = 0; b < nb; b++) { const v0 = 10.7 + b * 3.3; qq(mk, u0, s > 0 ? v0 : -v0 - 1.8, u0 + 22.9, s > 0 ? v0 + 1.8 : -v0); }
        // rubber
        if (!PH) for (let i = 0; i < 6; i++) qq(rub, 250 + i * 60 + rnd() * 30, -9 + rnd() * 3, 330 + i * 70 + rnd() * 40, 9 - rnd() * 3);
        decals.push({ r, end, text: end ? r.rec : r.id, u: U(6 + 45.7 + 12), dirSign: end ? -1 : 1 });
      }
      // edge stripes
      quad(mk, r, 0, -w / 2 + 0.3, L, -w / 2 + 1.2, y); quad(mk, r, 0, w / 2 - 1.2, L, w / 2 - 0.3, y);
    }
    const mkg = new T.BufferGeometry(); mkg.setAttribute("position", new T.Float32BufferAttribute(mk, 3)); mkg.computeVertexNormals();
    g.add(new T.Mesh(mkg, markMat));
    const rbg = new T.BufferGeometry(); rbg.setAttribute("position", new T.Float32BufferAttribute(rub, 3)); rbg.computeVertexNormals();
    const rm = new T.Mesh(rbg, rubberMat); rm.renderOrder = 1; g.add(rm);
    // designators
    for (const d of decals) {
      const cv = canvas(256, 256), x = cv.getContext("2d");
      x.fillStyle = "#fff"; x.textAlign = "center"; x.textBaseline = "middle";
      const num = d.text.slice(0, 2), lr = d.text.slice(2);
      x.font = "bold 150px Arial, Helvetica, sans-serif";
      x.save(); x.translate(128, 80); x.scale(0.85, 1); x.fillText(num, 0, 0); x.restore();
      x.font = "bold 90px Arial, Helvetica, sans-serif"; x.fillText(lr, 128, 205);
      const t = tex(cv); t.anisotropy = 8;
      const geo = new T.PlaneGeometry(22, 36); geo.rotateX(-Math.PI / 2);
      const m = new T.Mesh(geo, new T.MeshLambertMaterial({ map: t, transparent: true, depthWrite: false }));
      if (PH) AirportOSM.wearPaint(m.material);
      const r = d.r, u = d.u + d.dirSign * 15;
      // plane's local -z (canvas top) must point along landing direction
      const along = d.dirSign;
      if (r.dir === "a") { m.position.set(r.a + u, Y + 0.1, r.l); m.rotation.y = along > 0 ? -Math.PI / 2 : Math.PI / 2; }
      else { m.position.set(r.a, Y + 0.1, r.l + u); m.rotation.y = along > 0 ? Math.PI : 0; }
      m.renderOrder = 2; g.add(m);
    }
    if (!Wd.APT) {
    // buildings
    const box = new T.BoxGeometry(1, 1, 1); box.translate(0, 0.5, 0);
    const bm = new T.InstancedMesh(box, new T.MeshLambertMaterial({ color: 0xffffff }), Wd.BUILDINGS.length + 2);
    const M = new T.Matrix4(), q = new T.Quaternion(), s = new T.Vector3(), p = new T.Vector3();
    Wd.BUILDINGS.forEach((b, i) => { M.compose(p.set(b[0], Y, b[1]), q, s.set(b[2], b[4], b[3])); bm.setMatrixAt(i, M); bm.setColorAt(i, col(i % 3 ? 0xc9ccd0 : 0xb7bcc2)); });
    const tw = Wd.TOWER;
    M.compose(p.set(tw[0], Y, tw[1]), q, s.set(9, tw[2], 9)); bm.setMatrixAt(Wd.BUILDINGS.length, M); bm.setColorAt(Wd.BUILDINGS.length, col(0xd8d8d2));
    M.compose(p.set(tw[0], Y + tw[2], tw[1]), q, s.set(18, 7, 18)); bm.setMatrixAt(Wd.BUILDINGS.length + 1, M); bm.setColorAt(Wd.BUILDINGS.length + 1, col(0x33424d));
    g.add(bm);
    // parked aircraft-ish shapes on aprons (simple white fuselages)
    const fus = new T.InstancedMesh(new T.CylinderGeometry(2.6, 2.6, 1, 8).rotateZ(Math.PI / 2).translate(0, 4, 0), new T.MeshLambertMaterial({ color: 0xeef0f2 }), 26);
    const wing = new T.InstancedMesh(new T.BoxGeometry(1, 0.6, 1).translate(0, 3, 0), new T.MeshLambertMaterial({ color: 0xd8dce0 }), 26);
    for (let i = 0; i < 26; i++) {
      const a = 3620 + (i % 13) * 60, l = i < 13 ? -440 : 1450, len = 40 + rnd() * 25;
      M.compose(p.set(a, Y, l + (i < 13 ? 10 : -10)), q.setFromAxisAngle(new T.Vector3(0, 1, 0), Math.PI / 2), s.set(len, 1, 1)); fus.setMatrixAt(i, M);
      M.compose(p.set(a, Y, l + (i < 13 ? 14 : -14)), q.setFromAxisAngle(new T.Vector3(0, 1, 0), 0), s.set(len * 0.95, 1, 7)); wing.setMatrixAt(i, M);
    }
    q.set(0, 0, 0, 1);
    g.add(fus, wing);
    }
    g.add(Pier.build());                         // approach light piers (props.js)
  }

  buildAirportLights() {
    const g = this.airport, Y = Wd.RWY_ELEV + 0.35;
    const L = new Lights(), mat = lightMat(2.0, 1700);
    const W = 0xfff6e6, YEL = 0xffd36b, RED = 0xff3a2a, GRN = 0x4dff7a, BLU = 0x5a7dff;
    for (const r of Wd.RUNWAYS) {
      const P = (u, v) => (r.dir === "a" ? [r.a + u, r.l + v] : [r.a - v, r.l + u]);
      const add = (u, v, c, sz, y) => { const p = P(u, v); L.add(p[0], y || Y, p[1], c, sz); };
      for (let u = 0; u <= r.len + 0.1; u += 60.96) for (const v of [-r.w / 2 - 1, r.w / 2 + 1]) add(u, v, r.main && u > r.len - 610 ? YEL : W, 2.6);
      for (let v = -r.w / 2; v <= r.w / 2 + 0.1; v += 3.05) { add(0, v, GRN, 2.6); add(r.len, v, RED, 2.6); }
      if (r.main || r.id === "28R") {
        for (let u = 3; u < r.len; u += 15.24) { const rem = r.len - u; add(u, 0, rem < 305 ? RED : rem < 914 && Math.round(u / 15.24) % 2 ? RED : W, 1.7, Y - 0.25); }
        if (r.main) for (let u = 30; u <= 914; u += 30.48) for (const sgn of [-1, 1]) for (const v of [11.4, 12.4, 13.4]) add(u, sgn * v, W, 1.4, Y - 0.25);
      }
    }
    // approach lights (28L + 28R)
    this.flash = [];
    for (const r of Wd.RUNWAYS.filter((r) => r.main || r.id === "28R")) {
      const lo = r.l;
      for (let k = 1; k <= 24; k++) {
        const a = r.a - 30.48 * k;
        const y = k > 3 ? Pier.LAMP : Y + 0.2, cat2 = !r.main;                // on the piers over the water, else flush in the overrun
        if (!cat2) {                                                          // 28L: MALSF, bars every 200 ft out to 1400 ft
          if (k % 2 || k > 14) continue;
          for (const v of [-2.1, -1.05, 0, 1.05, 2.1]) L.add(a, y, lo + v, W, 3.2);
          if (k === 10) for (const s of [-1, 1]) for (const v of [8, 9.05, 10.1, 11.15, 12.2]) L.add(a, y, lo + s * v, W, 3.2);
          if (k >= 10) this.flash.push([a, y + 0.4, lo, (14 - k) / 14]);
        } else {                                                              // 28R: ALSF-2, bars every 100 ft out to 2400 ft, red side rows inside 1000 ft
          for (const v of [-2.1, -1.05, 0, 1.05, 2.1]) L.add(a, y, lo + v, W, 3.2);
          if (k === 10) for (let v = -15; v <= 15.1; v += 1.5) if (Math.abs(v) > 2.5) L.add(a, y, lo + v, W, 3.2);
          if (k === 5) for (const s of [-1, 1]) for (const v of [4.6, 5.65, 6.7, 7.75]) L.add(a, y, lo + s * v, W, 3.2);
          if (k <= 9) for (const v of [-12.2, -11.2, -10.2, 10.2, 11.2, 12.2]) L.add(a, y, lo + v, RED, 2.6);
          if (k >= 10) this.flash.push([a, y + 0.4, lo, (24 - k) / 14]);
        }
      }
    }
    // taxiway edge lights, apron floods, tower beacon
    if (Wd.APT) {
      const FL = new Lights(), fmat = lightMat(2.0, 2200);
      AirportOSM.lights(L, Y, BLU, RED, FL);
      this.floodPts = FL.build(fmat); g.add(this.floodPts); this.lightMats.push(fmat);
    }
    else {
    for (const t of Wd.TAXIWAYS) for (let i = 1; i < t.pts.length; i++) {
      const a = t.pts[i - 1], b = t.pts[i], d = Math.hypot(b[0] - a[0], b[1] - a[1]), nx = (b[0] - a[0]) / d, nz = (b[1] - a[1]) / d;
      for (let s = 0; s < d; s += 45) for (const o of [-13, 13]) {
        const x = a[0] + nx * s - nz * o, z = a[1] + nz * s + nx * o;
        if (!Wd.RUNWAYS.some((r) => (r.dir === "a" ? Math.abs(z - r.l) < 40 && x > r.a - 5 && x < r.a + r.len + 5 : Math.abs(x - r.a) < 40 && z > r.l - 5 && z < r.l + r.len + 5))) L.add(x, Y - 0.1, z, BLU, 1.5);
      }
    }
    // apron floods
    for (const r of Wd.APRONS) for (let i = 0; i < 10; i++) L.add(r[0] + rnd() * (r[2] - r[0]), Wd.RWY_ELEV + 18, r[1] + rnd() * (r[3] - r[1]), 0xffc27a, 6);
    // obstruction lights on tower / hangars
    L.add(Wd.TOWER[0], Wd.RWY_ELEV + Wd.TOWER[2] + 8, Wd.TOWER[1], RED, 3);
    }
    this.rwyLights = L.build(mat); g.add(this.rwyLights); this.lightMats.push(mat);
    // flashers
    const F = new Lights(), fm = lightMat(2.6, 3000);
    for (const f of this.flash) F.add(f[0], f[1], f[2], 0xffffff, 6);
    this.flashPts = F.build(fm); g.add(this.flashPts); this.flashMat = fm;
    // PAPI (28L, left side)
    const P = new Lights(), pm = lightMat(2.8, 2600);
    this.papi = [];
    const angles = [3.5, 3.17, 2.83, 2.5];
    for (let i = 0; i < 4; i++) { const l = Wd.PAPI.l - i * 9; P.add(Wd.PAPI.a, Wd.RWY_ELEV + 1.0, l, 0xffffff, 6); this.papi.push({ a: Wd.PAPI.a, l, ang: angles[i] }); }
    this.papiPts = P.build(pm); g.add(this.papiPts); this.papiMat = pm;
    // PAPI boxes
    const pb = new T.InstancedMesh(new T.BoxGeometry(1.2, 1.0, 2.0).translate(0, 0.5, 0), new T.MeshLambertMaterial({ color: 0x555555 }), 4);
    const M = new T.Matrix4();
    this.papi.forEach((p, i) => { M.makeTranslation(p.a, Wd.RWY_ELEV, p.l); pb.setMatrixAt(i, M); });
    g.add(pb);
  }

  // ---------------- city ----------------
  buildCity() {
    const G = Wd.GRID;
    const L = new Lights(), mat = lightMat(1.5, 900);
    const B = [];
    // real skyline from OSM; its footprints are kept clear of the generated buildings below
    let sky = null;
    if (Wd.SKY && root.Skyline) {
      const OL = new Lights(), om = lightMat(2.2, 2600);
      sky = Skyline.build(this, this.root, (x, y, z, c, s) => OL.add(x, y, z, c, s));
      this.aptNight = (this.aptNight || []).concat(sky.night);
      this.obstPts = OL.build(om); this.root.add(this.obstPts); this.lightMats.push(om);
      this.skyline = sky; this.skyInfo = { tris: sky.tris, skipped: sky.skipped, chunks: sky.chunks, meshes: sky.meshes };
    }
    const sample = (k) => {
      for (let tries = 0; tries < 40; tries++) {
        const x = G.x0 + rnd() * G.size, z = G.z0 + rnd() * G.size;
        let u = Wd.urbanAt(x, z);
        if (u <= 0.05) continue;
        u *= Math.max(0, 1 - Wd.landHeight(x, z) / 260);   // towns stay on the flats and lower slopes
        if (u > 0.05 && rnd() < u) {
          if (Wd.isWater(x, z) || Wd.inAirport(x, z)) continue;
          return [x, z, u];
        }
      }
      return null;
    };
    const cols = [0xffb35c, 0xffc477, 0xfff1d6, 0xe8f0ff, 0xffa040];
    for (let n = 0; n < 42000; n++) {
      const s = sample(); if (!s) continue;
      const h = Wd.gridHeight(s[0], s[1]);
      L.add(s[0], Math.max(h, 1) + (Ground.inMid(s[0], s[1]) ? 9 : 4), s[1], cols[(rnd() * cols.length) | 0], 3 + rnd() * 4);
    }
    // highways (dense light strings)
    const HWY = [[[37.775, -122.405], [37.735, -122.402], [37.69, -122.398], [37.655, -122.405], [37.632, -122.398], [37.598, -122.373], [37.578, -122.338], [37.56, -122.31], [37.52, -122.262], [37.48, -122.21], [37.44, -122.14], [37.40, -122.07], [37.37, -121.97]],
      [[37.80, -122.27], [37.75, -122.21], [37.70, -122.17], [37.64, -122.11], [37.58, -122.05], [37.50, -121.97]],
      [[37.825, -122.31], [37.85, -122.30], [37.90, -122.31], [37.93, -122.33]],
      [[37.733, -122.48], [37.69, -122.47], [37.64, -122.46], [37.60, -122.41], [37.56, -122.37], [37.50, -122.33], [37.45, -122.27]]];
    for (const hw of HWY) {
      const pts = hw.map((p) => Wd.ll(p[0], p[1]));
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1], b = pts[i], d = Math.hypot(b[0] - a[0], b[1] - a[1]);
        for (let s = 0; s < d; s += 28) {
          const t = s / d, x = a[0] + (b[0] - a[0]) * t, z = a[1] + (b[1] - a[1]) * t, h = Wd.gridHeight(x, z);
          L.add(x + (rnd() - 0.5) * 10, Math.max(h, 2) + 2, z + (rnd() - 0.5) * 10, rnd() < 0.5 ? 0xff3020 : 0xfff2d0, 3.5);
          if (s % 84 < 28) L.add(x, Math.max(h, 2) + 10, z, 0xffb050, 5);
        }
      }
    }
    // buildings
    for (let n = 0; n < 7000; n++) {
      const s = sample(); if (!s) continue;
      if (Ground.inMid(s[0], s[1]) || (sky && sky.blocked(s[0], s[1]))) continue;
      const h = Math.max(Wd.gridHeight(s[0], s[1]), 0.5);
      B.push([s[0], h, s[1], 14 + rnd() * 26, 5 + rnd() * (8 + s[2] * 12), 14 + rnd() * 26, rnd() * Math.PI]);
    }
    // downtown SF (generated, only when skyline.json is missing)
    if (!sky) {
    const dc = Wd.ll(37.7905, -122.3990);
    for (let n = 0; n < 320; n++) {
      const r = Math.pow(rnd(), 0.7) * 1300, th = rnd() * Math.PI * 2;
      const x = dc[0] + Math.cos(th) * r, z = dc[1] + Math.sin(th) * r * 0.8;
      if (Wd.isWater(x, z)) continue;
      const ht = 30 + Math.pow(rnd(), 2.2) * 200 * (1 - r / 1600);
      const fp = 20 + rnd() * 25;
      B.push([x, Math.max(Wd.gridHeight(x, z), 1), z, fp, ht, fp * (0.7 + rnd() * 0.6), (rnd() - 0.5) * 0.2, true]);
    }
    const tall = Wd.ll(37.7897, -122.3969); B.push([tall[0], 5, tall[1], 52, 326, 52, 0.1, true, "round"]);
    const pyr = Wd.ll(37.7952, -122.4028); B.push([pyr[0], 8, pyr[1], 45, 230, 45, 0, true, "pyr"]);
    }
    const box = new T.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
    const cyl = new T.CylinderGeometry(0.45, 0.5, 1, 16).translate(0, 0.5, 0);
    const cone = new T.ConeGeometry(0.72, 1, 4).translate(0, 0.5, 0);
    const im = new T.InstancedMesh(box, new T.MeshLambertMaterial({ color: 0xffffff }), B.length);
    const M = new T.Matrix4(), q = new T.Quaternion(), sv = new T.Vector3(), pv = new T.Vector3(), up = new T.Vector3(0, 1, 0);
    const bcol = [0xc8c4bc, 0xd9d6cf, 0xa9aeb3, 0xe4e1da, 0x9ba3a8, 0xb9b2a6];
    let k = 0;
    const W = new Lights(), wm = lightMat(1.3, 500);
    for (const b of B) {
      if (b[8]) {
        const m = new T.Mesh(b[8] === "round" ? cyl : cone, new T.MeshLambertMaterial({ color: b[8] === "round" ? 0xbfc6cc : 0xe8e6e0 }));
        m.position.set(b[0], b[1], b[2]); m.scale.set(b[3], b[4], b[5]); this.root.add(m);
        W.add(b[0], b[1] + b[4] + 3, b[2], 0xff3020, 8);
      } else {
        M.compose(pv.set(b[0], b[1] - 1, b[2]), q.setFromAxisAngle(up, b[6]), sv.set(b[3], b[4] + 1, b[5]));
        im.setMatrixAt(k, M); im.setColorAt(k, col(bcol[(rnd() * bcol.length) | 0])); k++;
      }
      if (b[7]) { // lit windows
        const nw = Math.min(80, (b[4] / 5) | 0);
        for (let i = 0; i < nw; i++) {
          const face = (rnd() * 4) | 0, t = rnd() - 0.5, y = b[1] + 3 + rnd() * (b[4] - 4) * (b[8] === "pyr" ? 0.6 : 1);
          let x = b[0], z = b[2];
          const hw = b[3] * (b[8] === "pyr" ? (1 - (y - b[1]) / b[4]) * 0.7 : 0.52), hd = b[5] * (b[8] === "pyr" ? (1 - (y - b[1]) / b[4]) * 0.7 : 0.52);
          if (face === 0) { x += hw; z += t * hd * 2; } else if (face === 1) { x -= hw; z += t * hd * 2; } else if (face === 2) { z += hd; x += t * hw * 2; } else { z -= hd; x += t * hw * 2; }
          W.add(x, y, z, rnd() < 0.7 ? 0xfff0c8 : 0xdfeaff, 2.2);
        }
        if (b[4] > 120) W.add(b[0], b[1] + b[4] + 2, b[2], 0xff3020, 6);
      }
    }
    im.count = k;
    this.root.add(im);
    this.cityLights = L.build(mat); this.root.add(this.cityLights); this.lightMats.push(mat);
    this.winLights = W.build(wm); this.root.add(this.winLights); this.lightMats.push(wm);
  }

  buildBridges() {
    const L = new Lights(), mat = lightMat(1.6, 1100);
    const deckMat = new T.MeshLambertMaterial({ color: 0x8e9295 });
    for (const br of Wd.BRIDGES) {
      const a = Wd.ll(br.a[0], br.a[1]), b = Wd.ll(br.b[0], br.b[1]);
      const dx = b[0] - a[0], dz = b[1] - a[1], d = Math.hypot(dx, dz), ang = Math.atan2(-dz, dx);
      const g = new T.Group(); g.position.set(a[0], 0, a[1]); g.rotation.y = ang; this.root.add(g);
      const colMat = new T.MeshLambertMaterial({ color: br.color });
      const deckAt = (t) => (br.high && t < br.high[1] ? Math.max(br.deck, br.high[2] * Math.sin(Math.min(1, t / br.high[1]) * Math.PI)) : br.deck);
      const segs = 40;
      for (let i = 0; i < segs; i++) {
        const t0 = i / segs, t1 = (i + 1) / segs, y0 = deckAt(t0), y1 = deckAt(t1);
        const m = new T.Mesh(new T.BoxGeometry(d / segs + 0.5, 2.5, br.susp ? 27 : 20), br.susp ? colMat : deckMat);
        m.position.set((t0 + t1) / 2 * d, (y0 + y1) / 2, 0); m.rotation.z = Math.atan2(y1 - y0, d / segs);
        g.add(m);
      }
      const pierN = Math.floor(d / (br.susp ? 400 : 90));
      for (let i = 1; i < pierN; i++) {
        const t = i / pierN, y = deckAt(t);
        const m = new T.Mesh(new T.BoxGeometry(6, y + 2, 14), deckMat); m.position.set(t * d, (y - 2) / 2, 0); g.add(m);
      }
      if (br.towers) {
        const tops = [];
        for (const t of br.towers) {
          for (const s of [-1, 1]) { const m = new T.Mesh(new T.BoxGeometry(7, br.th, 6), colMat); m.position.set(t * d, br.th / 2, s * 13); g.add(m); }
          for (const hh of [0.45, 0.7, 0.95]) { const m = new T.Mesh(new T.BoxGeometry(5, 5, 26), colMat); m.position.set(t * d, br.th * hh, 0); g.add(m); }
          tops.push(t * d);
          const wp = new T.Vector3(t * d, br.th + 2, 0).applyAxisAngle(new T.Vector3(0, 1, 0), ang).add(new T.Vector3(a[0], 0, a[1]));
          L.add(wp.x, wp.y, wp.z, 0xff3020, 10);
        }
        if (br.susp) {
          const pts = [];
          const xs = [0].concat(tops, [d]);
          for (let i = 1; i < xs.length; i++) {
            const x0 = xs[i - 1], x1 = xs[i], y0 = i === 1 ? br.deck : br.th, y1 = i === xs.length - 1 ? br.deck : br.th;
            for (let k = 0; k <= 16; k++) { const t = k / 16, sag = Math.sin(t * Math.PI) * (Math.min(y0, y1) - br.deck - 4) * 0.92; pts.push(new T.Vector3(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t - sag, 0)); }
          }
          for (const s of [-1, 1]) { const geo = new T.BufferGeometry().setFromPoints(pts.map((p) => new T.Vector3(p.x, p.y, s * 13))); g.add(new T.Line(geo, new T.LineBasicMaterial({ color: br.color }))); }
          // cable lights (Bay Bridge style necklace)
          if (br.name === "bbw") for (const p of pts) { const wp = p.clone().applyAxisAngle(new T.Vector3(0, 1, 0), ang).add(new T.Vector3(a[0], 0, a[1])); L.add(wp.x, wp.y, wp.z, 0xf4f6ff, 4); }
        }
      }
      // deck lights
      for (let s = 0; s < d; s += 45) {
        const t = s / d, y = deckAt(t) + 9;
        for (const o of [-9, 9]) { const wp = new T.Vector3(s, y, o).applyAxisAngle(new T.Vector3(0, 1, 0), ang).add(new T.Vector3(a[0], 0, a[1])); L.add(wp.x, wp.y, wp.z, 0xffb860, 4.5); }
      }
    }
    this.bridgeLights = L.build(mat); this.root.add(this.bridgeLights); this.lightMats.push(mat);
  }

  buildClouds() {
    const ct = tex(cloudCanvas(512), true);
    ct.repeat.set(14, 14);
    const mk = (y, op, color) => {
      const m = new T.Mesh(new T.PlaneGeometry(60000, 60000), new T.MeshLambertMaterial({ map: ct, transparent: true, opacity: op, depthWrite: false, side: T.DoubleSide, color }));
      m.rotation.x = -Math.PI / 2; m.position.y = y; m.visible = false; this.root.add(m); return m;
    };
    this.cloudTop = mk(550, 1, 0xffffff);
    this.cloudBase = mk(270, 1, 0xb9bfc4);
    this.cloudTex = ct;
  }

  // ---------------- environment ----------------
  setEnv(time, weather) {
    this.time = time; this.weather = weather;
    const P = {
      day: { sunE: 32, sunA: 200, zen: 0x2d68b8, hor: 0xb8d0e6, ground: 0x8a9298, sun: 0xfff3e0, sunI: 1.75, exp: 0.8, hs: 0xc2d6f2, hg: 0x6a6650, hI: 0.62, fog: 0xbfd2e3, night: 0, lights: 0.25, city: 0, size: 0.00012, haze: 0.6, water: 0x2b5366 },
      golden: { sunE: 4, sunA: 238, zen: 0x2f4f8f, hor: 0xf0b07a, ground: 0x6d5f5a, sun: 0xffaa66, sunI: 3.6, exp: 1.15, hs: 0xb0b0c4, hg: 0x6a5646, hI: 1.15, fog: 0xd8aa86, night: 0.05, lights: 0.55, city: 0.35, size: 0.00025, haze: 1.6, water: 0x3e5466 },
      night: { sunE: -25, sunA: 250, zen: 0x040917, hor: 0x18213a, ground: 0x0a0d14, sun: 0x8fa0c8, sunI: 0.07, exp: 1, hs: 0x3a4a70, hg: 0x101010, hI: 0.2, fog: 0x0e1527, night: 1, lights: 1, city: 1, size: 0.00012, haze: 0.2, water: 0x0b1622 },
    }[time];
    this.P = P;
    const d2r = Math.PI / 180;
    const sd = new T.Vector3(Math.sin(P.sunA * d2r) * Math.cos(P.sunE * d2r), Math.sin(P.sunE * d2r), -Math.cos(P.sunA * d2r) * Math.cos(P.sunE * d2r));
    const md = new T.Vector3(Math.sin(125 * d2r) * Math.cos(32 * d2r), Math.sin(32 * d2r), -Math.cos(125 * d2r) * Math.cos(32 * d2r));
    this.sunDir = sd;
    const u = this.skyMat.uniforms;
    u.uZenith.value.set(P.zen); u.uHorizon.value.set(P.hor); u.uGround.value.set(P.ground); u.uSunDir.value.copy(sd); u.uSunCol.value.set(P.sun);
    u.uMoonDir.value.copy(md); u.uNight.value = P.night; u.uSunSize.value = P.size; u.uHaze.value = P.haze;
    this.starMat.uniforms.uAlpha.value = P.night;
    const lightDir = time === "night" ? md : sd;
    this.lightDir = lightDir;
    const li = (c, h) => c.set(h).convertSRGBToLinear();
    li(this.sun.color, P.sun); li(this.hemi.color, P.hs); li(this.hemi.groundColor, P.hg);
    this.sun.intensity = P.sunI; this.hemi.intensity = P.hI; this.exposure = P.exp;
    li(this.farWater.material.color, P.water); li(this.farWater.material.specular, 0x334455);
    const hz = new T.Color(P.hor).lerp(new T.Color(P.zen), time === "day" ? 0 : 0.45).convertSRGBToLinear(); Ground.setNight(time === "night" ? 1 : time === "golden" ? 0.35 : 0); this.uSkyHor.value.set(hz.r, hz.g, hz.b).multiplyScalar(0.85);
    Jets.setSky(hz, new T.Color(P.zen).convertSRGBToLinear(), time === "night" ? 1 : time === "golden" ? 0.6 : 0);
    const ac = this.airport.localToWorld(new T.Vector3(2350, 0, 0)); this.sun.target.position.copy(ac); this.sun.position.copy(ac).addScaledVector(lightDir, 6000);
    this.sun.shadow.needsUpdate = true;
    this.baseFog = new T.Color(P.fog);
    this.cityLights.visible = this.winLights.visible = P.city > 0;
    li(this.terrainMat.specular, time === "night" ? 0x222630 : time === "golden" ? 0xffc8a0 : 0x8899aa);
    li(this.terrainMat.emissive, time === "night" ? 0xc8c0b8 : time === "golden" ? 0x1a1814 : 0x000000);
    if (this.floodPts) this.floodPts.visible = time !== "day";
    if (this.obstPts) this.obstPts.visible = time !== "day";
    for (const [m, n, gd] of this.aptNight || []) m.emissive.setScalar(Math.pow(time === "night" ? n : time === "golden" ? gd : 0, 2.2));
    // weather
    const ml = weather === "marine";
    this.cloudTop.visible = this.cloudBase.visible = ml;
    this.layer = ml ? { base: 270, top: 550 } : null;
    this.visClear = weather === "haze" ? 9000 : time === "night" ? 60000 : 55000;
    if (ml) {
      u.uHorizon.value.lerp(new T.Color(0xc0c6cc), 0.2);
      li(this.cloudTop.material.color, time === "night" ? 0x2a3040 : time === "golden" ? 0xffd2b0 : 0xffffff);
      li(this.cloudBase.material.color, time === "night" ? 0x10141c : 0x9aa2a9);
      const cb = this.cloudBase.material; cb.emissive.copy(cb.color).multiplyScalar(0.55); cb.color.multiplyScalar(0.15);   // lit through from above, not by the ground
    }
  }
  // per frame
  update(dt, cam, ac, landingLight) {
    this.t += dt;
    const cp = cam.position;
    if (this.skyline) this.skyline.update(cp);
    Jets.update(cp); Pier.update(cp);
    this.sky.position.copy(cp); this.stars.position.copy(cp);
    Ground.update(cp); this.uWaterT.value = this.t;
    // fog / visibility with marine layer
    let vis = this.visClear, fogCol = this.baseFog.clone(), sunScale = 1;
    const P = this.P;
    if (this.layer) {
      const y = cp.y, L = this.layer;
      if (y < L.base) { vis = 7000; sunScale = 0.35; fogCol.lerp(new T.Color(this.time === "night" ? 0x0c1018 : 0x8f989f), 0.75); }
      else if (y < L.top) { const depth = Math.min(y - L.base, L.top - y); vis = Math.max(90, 600 - depth * 8); sunScale = 0.5; fogCol = new T.Color(this.time === "night" ? 0x161b26 : 0xc9ced3); }
      else { sunScale = 1; }
      this.cloudTop.position.set(cp.x - (cp.x % 4285), L.top, cp.z - (cp.z % 4285));
      this.cloudBase.position.set(cp.x - (cp.x % 4285), L.base, cp.z - (cp.z % 4285));
      this.cloudTex.offset.set(this.t * 0.0004, 0);
      this.cloudTop.visible = cp.y > L.base; this.cloudBase.visible = cp.y < L.top;
    }
    this.sun.intensity = P.sunI * sunScale;
    this.hemi.intensity = P.hI * (this.layer && cp.y < this.layer.top ? 1.15 : 1);
    const dens = 1.9 / vis;
    this.scene.fog.density = dens; this.scene.fog.color.copy(fogCol);
    this.fogColor = fogCol;
    const su = this.skyMat.uniforms, under = !!this.layer && cp.y < this.layer.top;
    su.uFogCol.value.copy(fogCol); su.uAir.value = this.weather === "haze" ? 0.11 : this.layer ? 0.02 : 0.008; su.uDeck.value = under ? 0.93 : 0;
    // lights
    const px = Math.min(window.devicePixelRatio || 1, 2);
    for (const m of this.lightMats.concat([this.flashMat, this.papiMat])) { m.uniforms.uFog.value = dens; m.uniforms.uPx.value = px; }
    this.starMat.uniforms.uPx.value = px;
    // runway and approach lights are off in clear daylight, and turned up by the tower in haze or under the marine layer;
    // daylight leaves no halo round a lamp
    const low = this.weather !== "clear", lit = this.time === "day" ? (low ? 0.85 : 0) : P.lights, glow = this.time === "day" ? 0.3 : this.time === "golden" ? 0.6 : 1;
    this.rwyLights.visible = this.flashPts.visible = lit > 0;
    for (const m of [this.rwyLights.material, this.flashMat, this.papiMat]) m.uniforms.uGlow.value = glow;
    this.rwyLights.material.uniforms.uIntensity.value = lit;
    for (const m of [this.cityLights, this.winLights, this.bridgeLights]) m.material.uniforms.uIntensity.value = P.city;
    this.bridgeLights.visible = P.city > 0;
    this.papiMat.uniforms.uIntensity.value = Math.max(0.8, P.lights);
    // flashers: sequence twice per second toward threshold
    const ph = (this.t * 2) % 1, ca = this.flashPts.geometry.attributes.color;
    for (let i = 0; i < this.flash.length; i++) { const on = Math.abs(ph - this.flash[i][3] * 0.6) < 0.035 ? 1 : 0; ca.setXYZ(i, on, on, on); }
    ca.needsUpdate = true;
    this.flashMat.uniforms.uIntensity.value = 1.4;
    // PAPI colours from eye position
    const er = Wd.toRw(cp.x, cp.z), pa = this.papiPts.geometry.attributes.color;
    this.papi.forEach((p, i) => {
      const dist = Math.hypot(p.a - er[0], p.l - er[1]), el = Math.atan2(cp.y - (Wd.RWY_ELEV + 1), dist) * 180 / Math.PI;
      const w = Math.max(0, Math.min(1, (el - p.ang) / 0.08 + 0.5));
      pa.setXYZ(i, 1, 0.22 + 0.73 * w, 0.17 + 0.75 * w);
    });
    pa.needsUpdate = true;
    // landing light
    if (ac) {
      this.landing.intensity = landingLight ? (this.time === "night" ? 2.2 : this.time === "golden" ? 0.8 : 0) : 0;
      this.landing.position.copy(ac.pos);
      this.landing.target.position.copy(ac.fwd);
    }
  }
}
root.World = World;
})(window);
