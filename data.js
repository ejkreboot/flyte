/*
 * World data for the SFO 28L approach: geo conversion, runways, approximate Bay Area
 * coastline, hills, urban areas, bridges, and the ground-height query the flight model uses.
 *
 * World frame (metres): origin = runway 28L threshold centre, x = east, y = up (MSL), z = south.
 * Terrain heights and the shoreline come from terrain.png, baked by model/build_terrain.py from USGS 3DEP
 * 1 arc-second elevation (public domain). The hand-drawn coastline, hills and islands below are the fallback
 * if that file cannot load, and the coastline polygons still shape the generated city lights.
 */
(function (root) {
"use strict";
const D2R = Math.PI / 180;
const ORIGIN = { lat: 37.6117118, lon: -122.3583623 };   // runway 28L threshold (east end of its pavement, OpenStreetMap)
const MLAT = 111132, MLON = 111320 * Math.cos(ORIGIN.lat * D2R);
const ll = (lat, lon) => [(lon - ORIGIN.lon) * MLON, -(lat - ORIGIN.lat) * MLAT];

const RWY_HDG = 297.86, MAG_VAR = 13.8, RWY_ELEV = 3.0;   // true heading, deg E variation, metres
const HS = Math.sin(RWY_HDG * D2R), HC = Math.cos(RWY_HDG * D2R);
const FWD = [HS, -HC];          // along 28L (x,z)
const RIGHT = [HC, HS];         // right of 28L (north-east-ish)
// runway frame -> world: a = metres along 28L from its threshold, l = metres right of centreline
const rw = (a, l) => [FWD[0] * a + RIGHT[0] * l, FWD[1] * a + RIGHT[1] * l];
const toRw = (x, z) => [x * FWD[0] + z * FWD[1], x * RIGHT[0] + z * RIGHT[1]];

// Runways in runway-frame: start point, direction ('a' along 28 or 'l' toward right), length, width.
const RUNWAYS = [
  // positions from OpenStreetMap centrelines (they match the aerial photo); lengths and widths as published
  { id: "28L", rec: "10R", a: 0, l: 0, dir: "a", len: 3469, w: 61, main: true },
  { id: "28R", rec: "10L", a: -2.3, l: 229.0, dir: "a", len: 3618, w: 61 },
  { id: "01R", rec: "19L", a: 1492, l: -1463.2, dir: "l", len: 2635, w: 61 },
  { id: "01L", rec: "19R", a: 1721, l: -1397.4, dir: "l", len: 2345, w: 61 },
];
// Taxiways (runway frame polylines, width)
const TAXIWAYS = [
  { pts: [[-60, -170], [3600, -170]], w: 23 },           // parallel south of 28L
  { pts: [[200, 0], [200, 228.6]], w: 23 },
  { pts: [[1300, -170], [1300, 228.6]], w: 23 },
  { pts: [[1900, -170], [1900, 0]], w: 23 },
  { pts: [[2500, -170], [2500, 228.6]], w: 23 },
  { pts: [[3460, -170], [3460, 400], [3700, 700]], w: 23 },
  { pts: [[-40, 400], [3300, 400]], w: 23 },              // north of 28R
  { pts: [[2700, -250], [2700, 1900]], w: 23 },
  { pts: [[3350, -250], [3350, 1500], [3700, 1700]], w: 23 },
];
// Airport boundary (runway frame) — always land, flat at field elevation.
const AIRPORT = [[-130, -330], [2400, -520], [4500, -520], [4650, 700], [3700, 2700], [2750, 2700], [2550, 700], [-130, 460]];
// Aprons / buildings (runway frame rectangles: a0,l0,a1,l1)
const APRONS = [[3550, -480, 4400, 250], [3700, 250, 4500, 1500], [1500, 520, 2550, 950], [600, 480, 1400, 700]];
const BUILDINGS = [ // a, l, width(a), depth(l), height
  [4050, -300, 300, 90, 22], [3950, 0, 110, 420, 18], [4250, 380, 120, 500, 20], [4100, 1050, 300, 120, 22],
  [4350, -100, 80, 80, 60], // tower-ish
  [1700, 760, 260, 110, 28], [2100, 780, 180, 120, 30], [2400, 760, 120, 100, 24], [900, 600, 300, 60, 16],
  [3850, 1500, 120, 160, 14], [4300, 1300, 200, 140, 16],
];
const TOWER = [4330, -60, 68];   // control tower a, l, height

// ---------- Geography (lat, lon) ----------
const OCEAN = [[36.9, -122.2], [37.2, -122.41], [37.46, -122.445], [37.495, -122.50], [37.54, -122.52], [37.60, -122.507],
  [37.665, -122.497], [37.715, -122.505], [37.76, -122.511], [37.787, -122.512], [37.79, -122.49], [37.806, -122.48],
  [37.810, -122.476], [37.826, -122.477], [37.832, -122.50], [37.82, -122.53], [37.835, -122.553], [37.86, -122.585],
  [37.90, -122.65], [37.91, -122.72], [38.1, -123.0], [38.3, -123.3], [36.9, -123.3]];
const BAY = [[37.810, -122.476], [37.806, -122.445], [37.808, -122.42], [37.810, -122.41], [37.796, -122.392],
  [37.789, -122.387], [37.770, -122.386], [37.757, -122.383], [37.727, -122.357], [37.708, -122.377], [37.675, -122.385],
  [37.665, -122.378], [37.650, -122.383], [37.637, -122.384], [37.630, -122.362], [37.618, -122.350], [37.603, -122.352],
  [37.597, -122.364], [37.591, -122.320], [37.576, -122.302], [37.566, -122.287], [37.558, -122.262], [37.546, -122.238],
  [37.533, -122.224], [37.515, -122.205], [37.495, -122.175], [37.483, -122.145], [37.455, -122.115], [37.432, -122.075],
  [37.425, -122.05], [37.43, -121.975], [37.455, -121.955], [37.48, -122.0], [37.52, -122.065], [37.56, -122.11],
  [37.61, -122.15], [37.65, -122.17], [37.69, -122.20], [37.71, -122.23], [37.73, -122.265], [37.775, -122.31],
  [37.80, -122.325], [37.825, -122.31], [37.84, -122.305], [37.865, -122.315], [37.895, -122.325], [37.91, -122.37],
  [37.92, -122.395], [37.96, -122.42], [38.02, -122.40], [38.05, -122.30], [38.065, -122.22], [38.03, -122.18],
  [38.00, -122.33], [37.955, -122.47], [37.91, -122.48], [37.875, -122.455], [37.865, -122.47], [37.855, -122.48],
  [37.826, -122.477]];
const ISLANDS = [
  { p: [[37.8285, -122.4255], [37.8275, -122.4212], [37.8255, -122.4208], [37.8248, -122.4240]], h: 25, r: 150, c: [37.8267, -122.4230] },
  { p: [[37.873, -122.435], [37.866, -122.415], [37.856, -122.418], [37.852, -122.432], [37.858, -122.446], [37.868, -122.445]], h: 240, r: 900, c: [37.862, -122.431] },
  { p: [[37.8315, -122.376], [37.8300, -122.362], [37.8165, -122.365], [37.8180, -122.379]], h: 0, r: 1, c: [37.824, -122.37] },
  { p: [[37.8160, -122.371], [37.8150, -122.357], [37.8060, -122.360], [37.8070, -122.372]], h: 100, r: 500, c: [37.811, -122.365] },
];
// hills: lat, lon, height m, radius km, [elongation x, z]
const HILLS = [
  [37.555, -122.48, 580, 4.5], [37.60, -122.465, 380, 3], [37.69, -122.43, 400, 2.4, 2.2, 0.8], [37.752, -122.447, 270, 1.3],
  [37.738, -122.454, 250, 1.0], [37.63, -122.47, 280, 2.5], [37.50, -122.40, 450, 4], [37.45, -122.33, 520, 4.5],
  [37.40, -122.27, 600, 5], [37.35, -122.20, 700, 5.5], [37.30, -122.12, 800, 7], [37.2, -122.0, 900, 10],
  [37.92, -122.25, 450, 3], [37.87, -122.22, 520, 3], [37.83, -122.19, 520, 3], [37.78, -122.14, 450, 3],
  [37.72, -122.09, 420, 3], [37.66, -122.03, 380, 3.5], [37.60, -121.96, 420, 4], [37.53, -121.90, 620, 4.5],
  [37.45, -121.80, 800, 6], [37.882, -121.914, 1173, 5], [37.923, -122.597, 784, 3], [37.88, -122.54, 300, 3],
  [37.98, -122.60, 450, 5], [37.85, -122.51, 280, 2], [38.0, -122.0, 300, 8], [37.78, -122.47, 60, 3],
];
// urban areas: lat, lon, rx km, rz km, density
const URBAN = [
  [37.765, -122.44, 5.2, 4.2, 1.0], [37.789, -122.401, 1.3, 1.0, 2.0], [37.69, -122.47, 2.6, 2.0, 0.8], [37.648, -122.42, 2.6, 2.0, 0.8],
  [37.597, -122.392, 2.0, 2.0, 0.7], [37.567, -122.335, 2.6, 2.4, 0.9], [37.54, -122.29, 2.6, 2.0, 0.8], [37.50, -122.24, 3, 2.5, 0.8],
  [37.46, -122.17, 3.5, 3, 0.8], [37.42, -122.10, 4, 3, 0.8], [37.37, -122.03, 5, 4, 0.8], [37.33, -121.90, 8, 6, 0.9],
  [37.80, -122.255, 4, 3, 0.9], [37.87, -122.28, 2.5, 2.5, 0.8], [37.93, -122.34, 3, 2, 0.6], [37.765, -122.26, 2.6, 1.2, 0.8],
  [37.71, -122.16, 3, 3, 0.8], [37.65, -122.09, 4, 3, 0.8], [37.57, -122.02, 5, 4, 0.8], [37.53, -122.04, 2, 2, 0.7],
  [37.86, -122.49, 1, 1, 0.5], [37.97, -122.53, 2.5, 2, 0.6], [37.90, -122.54, 1.5, 1.5, 0.5], [37.62, -122.49, 1.5, 2, 0.5],
  [37.46, -122.43, 1.5, 1.5, 0.4], [37.70, -122.10, 3, 2, 0.6], [37.94, -122.06, 5, 4, 0.7],
];
const BRIDGES = [
  { name: "gg", a: [37.8105, -122.4770], b: [37.8320, -122.4797], deck: 67, towers: [0.27, 0.735], th: 227, color: 0xb8402c, susp: true },
  { name: "bbw", a: [37.7885, -122.3880], b: [37.8040, -122.3720], deck: 58, towers: [0.2, 0.42, 0.62, 0.84], th: 150, color: 0x9aa3a8, susp: true },
  { name: "bbe", a: [37.8150, -122.3570], b: [37.8240, -122.3150], deck: 45, towers: [0.15], th: 160, color: 0xd6d9dc, susp: false },
  { name: "smb", a: [37.5875, -122.2530], b: [37.6220, -122.1340], deck: 9, high: [0.0, 0.22, 40], color: 0xa9adb0 },
  { name: "dmb", a: [37.5065, -122.1180], b: [37.4985, -122.1650], deck: 9, color: 0xa9adb0 },
  { name: "rsr", a: [37.9330, -122.4300], b: [37.9460, -122.4870], deck: 25, color: 0xa9adb0 },
];

// convert polygons to world xz
const P = (arr) => arr.map((p) => ll(p[0], p[1]));
const OCEAN_W = P(OCEAN), BAY_W = P(BAY);
// hug the SFO seawall precisely (approach lights stand in the water)
BAY_W.splice(15, 2, rw(-150, 900), rw(-150, -380), rw(350, -650));
const ISL_W = ISLANDS.map((i) => ({ p: P(i.p), h: i.h, r: i.r, c: ll(i.c[0], i.c[1]) }));
const AIRPORT_W = AIRPORT.map((p) => rw(p[0], p[1]));
const HILLS_W = HILLS.map((h) => { const c = ll(h[0], h[1]); return { x: c[0], z: c[1], h: h[2], r: h[3] * 1000, ex: h[4] || 1, ez: h[5] || 1 }; });
const URBAN_W = URBAN.map((u) => { const c = ll(u[0], u[1]); return { x: c[0], z: c[1], rx: u[2] * 1000, rz: u[3] * 1000, d: u[4] }; });

function inPoly(x, z, poly) {
  let ins = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0], zi = poly[i][1], xj = poly[j][0], zj = poly[j][1];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) ins = !ins;
  }
  return ins;
}
function distSeg(x, z, a, b) {
  const dx = b[0] - a[0], dz = b[1] - a[1];
  const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1)));
  const px = a[0] + t * dx - x, pz = a[1] + t * dz - z;
  return Math.sqrt(px * px + pz * pz);
}
function distPoly(x, z, poly, best) {
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const d = distSeg(x, z, poly[j], poly[i]);
    if (d < best) best = d;
  }
  return best;
}
const inAirport = (x, z) => inPoly(x, z, AIRPORT_W);
// runway-frame box around the airport, for a cheap first test in groundAt
const APT_BB = { a0: -140, a1: 4700, l0: -560, l1: 2750 };

// ---------- SFO from OpenStreetMap (airport.json, ODbL; baked by model/build_airport.py) ----------
// All coordinates in the runway frame. Replaces the hand-drawn boundary, taxiways and aprons when it loads.
let APT = null;
function loadAirport(url, photoUrl) {
  const json = fetch(url).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const photo = new Promise((res) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null); im.src = photoUrl; });
  return Promise.all([json, photo]).then(([j, im]) => {
    if (!j || !j.boundary) { console.warn("airport.json did not load; using the simple airport"); return false; }
    APT = j; APT.img = im;
    AIRPORT_W.length = 0; for (const p of j.boundary) AIRPORT_W.push(rw(p[0], p[1]));
    const as = j.boundary.map((p) => p[0]), ls = j.boundary.map((p) => p[1]);
    Object.assign(APT_BB, { a0: Math.min(...as) - 5, a1: Math.max(...as) + 5, l0: Math.min(...ls) - 5, l1: Math.max(...ls) + 5 });
    return true;
  });
}
let SKY = null;
function loadSkyline(url) {
  return fetch(url).then((r) => (r.ok ? r.json() : null)).catch(() => null).then((j) => {
    if (j && j.buildings) SKY = j; else console.warn("skyline.json did not load; using the generated downtown");
    return !!SKY;
  });
}
function isWater(x, z) {
  if (inAirport(x, z)) return false;
  if (DEM.w) {
    if (x < DEM.x0 || z < DEM.z0 || x > DEM.x0 + GRID.size || z > DEM.z0 + GRID.size) return true;
    return demSample(DEM.w, x, z) >= 0.5;
  }
  if (!(inPoly(x, z, OCEAN_W) || inPoly(x, z, BAY_W))) return false;
  for (const i of ISL_W) if (inPoly(x, z, i.p)) return false;
  return true;
}
function shoreDist(x, z) {
  let d = 1e9;
  d = distPoly(x, z, OCEAN_W, d); d = distPoly(x, z, BAY_W, d);
  for (const i of ISL_W) d = distPoly(x, z, i.p, d);
  return d;
}
function urbanAt(x, z) {
  if (LIGHTS.a) {   // built-up density read from the aerial photos, cells of GRID.size / N with centres at +0.5
    const N = LIGHTS.N, c = GRID.size / N;
    const fx = (x - (GRID.cx - GRID.size / 2)) / c - 0.5, fz = (z - (GRID.cz - GRID.size / 2)) / c - 0.5;
    if (fx < 0 || fz < 0 || fx > N - 1.001 || fz > N - 1.001) return 0;
    const i = fx | 0, j = fz | 0, u = fx - i, v = fz - j, k = j * N + i, a = LIGHTS.a;
    return (a[k] * (1 - u) + a[k + 1] * u) * (1 - v) + (a[k + N] * (1 - u) + a[k + N + 1] * u) * v;
  }
  let u = 0;
  for (const c of URBAN_W) {
    const dx = (x - c.x) / c.rx, dz = (z - c.z) / c.rz, r2 = dx * dx + dz * dz;
    if (r2 < 1.6) u = Math.max(u, c.d * Math.max(0, 1 - r2 * r2 * 0.45));
  }
  return u;
}
function hash2(x, z) { const s = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453; return s - Math.floor(s); }
function vnoise(x, z) {
  const xi = Math.floor(x), zi = Math.floor(z), xf = x - xi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = zf * zf * (3 - 2 * zf);
  const a = hash2(xi, zi), b = hash2(xi + 1, zi), c = hash2(xi, zi + 1), d = hash2(xi + 1, zi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function rawLandHeight(x, z) {
  let h = 0;
  for (const k of HILLS_W) {
    const dx = (x - k.x) / (k.r * k.ex), dz = (z - k.z) / (k.r * k.ez), r2 = dx * dx + dz * dz;
    if (r2 < 9) h += k.h * Math.exp(-r2 * 1.1);
  }
  for (const i of ISL_W) if (i.h) {
    const dx = x - i.c[0], dz = z - i.c[1], r2 = (dx * dx + dz * dz) / (i.r * i.r);
    if (r2 < 9) h += i.h * Math.exp(-r2 * 1.5);
  }
  // rolling detail, more on hills
  const n = vnoise(x / 1800, z / 1800) * 0.6 + vnoise(x / 600, z / 600) * 0.3 + vnoise(x / 220, z / 220) * 0.1;
  h = h * (0.75 + 0.5 * n) + 8 * n;
  return h;
}

// ---------- Terrain grid (shared by renderer and flight model) ----------
// ---------- Real elevation (terrain.png, 100 m raster over the GRID square) ----------
const DEM = { N: 0, step: 100, x0: 0, z0: 0, h: null, w: null };
function loadTerrain(url) {
  return new Promise((res) => {
    const img = new Image();
    img.onload = () => {
      try {
        const n = img.width, c = document.createElement("canvas"); c.width = c.height = n;
        const g = c.getContext("2d", { willReadFrequently: true }); g.drawImage(img, 0, 0);
        const px = g.getImageData(0, 0, n, n).data, h = new Float32Array(n * n), w = new Float32Array(n * n);
        for (let k = 0; k < n * n; k++) { h[k] = (px[k * 4] * 256 + px[k * 4 + 1]) / 4 - 20; w[k] = px[k * 4 + 2] / 255; }
        Object.assign(DEM, { N: n, step: GRID.size / (n - 1), x0: GRID.cx - GRID.size / 2, z0: GRID.cz - GRID.size / 2, h, w });
        GRID.h = null; ND_R.h = null;   // rebuild from the real data
        res(true);
      } catch (e) { console.warn("terrain decode failed", e); res(false); }
    };
    img.onerror = () => { console.warn("terrain.png did not load; using the approximate hills"); res(false); };
    img.src = url;
  });
}
// ---------- Aerial imagery (ortho_far.jpg, ortho_near.jpg) and built-up density (lights.png) ----------
// USGS National Map orthoimagery (USDA NAIP), public domain; baked by model/build_ortho.py.
const IMG = { far: null, near: null };
const LIGHTS = { N: 0, a: null };
function loadImage(url) {
  return new Promise((res) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => { console.warn(url + " did not load"); res(null); }; im.src = url; });
}
function loadImagery(far, near, lights) {
  return Promise.all([loadImage(far), loadImage(near), loadImage(lights)]).then(([f, n, l]) => {
    if (f && n) { IMG.far = f; IMG.near = n; }
    if (l) {
      try {
        const N = l.width, c = document.createElement("canvas"); c.width = c.height = N;
        const g = c.getContext("2d", { willReadFrequently: true }); g.drawImage(l, 0, 0);
        const px = g.getImageData(0, 0, N, N).data, a = new Float32Array(N * N);
        for (let k = 0; k < N * N; k++) a[k] = px[k * 4] / 255;
        Object.assign(LIGHTS, { N, a });
      } catch (e) { console.warn("lights decode failed", e); }
    }
    return !!IMG.far;
  });
}
const hasImagery = () => !!IMG.far && !!DEM.h;
function demSample(arr, x, z) {
  const fx = Math.min(Math.max((x - DEM.x0) / DEM.step, 0), DEM.N - 1.001), fz = Math.min(Math.max((z - DEM.z0) / DEM.step, 0), DEM.N - 1.001);
  const i = fx | 0, j = fz | 0, u = fx - i, v = fz - j, N = DEM.N, k = j * N + i;
  return (arr[k] * (1 - u) + arr[k + 1] * u) * (1 - v) + (arr[k + N] * (1 - u) + arr[k + N + 1] * u) * v;
}
const hasDem = () => !!DEM.h;
// land height before airport flattening (metres MSL); water reads ~0
function landHeight(x, z) {
  if (DEM.h) return demSample(DEM.h, x, z);
  const sd = shoreDist(x, z), f = Math.min(1, sd / 2500), s = f * f * (3 - 2 * f);
  return 2 + rawLandHeight(x, z) * s;
}

// ---------- Terrain mesh (shared by renderer and flight model) ----------
// A rectilinear grid: 100 m cells over the approach, SFO and the Peninsula, widening to 800 m far away.
const GRID = { size: 120000, cx: -2000, cz: -6000, fine: 100, coarse: 800, ramp: 12000,
  fx: [-22000, 28000], fz: [-24000, 16000], h: null, water: null };
function gridAxis(lo, hi, f0, f1, fine, coarse, ramp) {
  const sp = (d) => Math.round(fine + (coarse - fine) * Math.min(1, d / ramp));
  const a = [];
  for (let p = f0; p <= f1; p += fine) a.push(p);
  for (let p = f0, d = 0; p > lo;) { const s = sp(d + fine); p -= s; d += s; a.unshift(Math.max(p, lo)); }
  for (let p = a[a.length - 1], d = 0; p < hi;) { const s = sp(d + fine); p += s; d += s; a.push(Math.min(p, hi)); }
  // drop a sliver cell at either end
  if (a[1] - a[0] < fine) a.splice(1, 1);
  if (a[a.length - 1] - a[a.length - 2] < fine) a.splice(a.length - 2, 1);
  return a;
}
function axisLut(a) {   // bucket (50 m) -> first index whose cell may contain it
  const lo = a[0], n = Math.ceil((a[a.length - 1] - lo) / 50) + 1, lut = new Int32Array(n);
  let i = 0; for (let b = 0; b < n; b++) { const p = lo + b * 50; while (i < a.length - 2 && a[i + 1] <= p) i++; lut[b] = i; }
  return lut;
}
function buildGrid() {
  if (GRID.h) return GRID;
  const x0 = GRID.cx - GRID.size / 2, z0 = GRID.cz - GRID.size / 2;
  const xs = gridAxis(x0, x0 + GRID.size, GRID.fx[0], GRID.fx[1], GRID.fine, GRID.coarse, GRID.ramp);
  const zs = gridAxis(z0, z0 + GRID.size, GRID.fz[0], GRID.fz[1], GRID.fine, GRID.coarse, GRID.ramp);
  const NX = xs.length, NZ = zs.length;
  const h = new Float32Array(NX * NZ), water = new Uint8Array(NX * NZ);
  for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) {
    const x = xs[i], z = zs[j], k = j * NX + i;
    if (inAirport(x, z)) { h[k] = RWY_ELEV - 0.4; continue; }
    if (isWater(x, z)) { water[k] = 1; h[k] = -12; continue; }
    // sink the outermost 4 km of land so the edge of the world fades into the sea under the haze
    const e = Math.min(x - x0, x0 + GRID.size - x, z - z0, z0 + GRID.size - z), ef = Math.min(1, e / 4000);
    h[k] = Math.max(0.8, landHeight(x, z)) * ef * ef * (3 - 2 * ef) + 0.5 * (1 - ef);
  }
  Object.assign(GRID, { h, water, xs: Float64Array.from(xs), zs: Float64Array.from(zs), NX, NZ, x0, z0, lutX: axisLut(xs), lutZ: axisLut(zs) });
  return GRID;
}
function gridCell(a, lut, p) {
  let i = lut[Math.min(lut.length - 1, Math.max(0, ((p - a[0]) / 50) | 0))];
  while (i < a.length - 2 && a[i + 1] <= p) i++;
  return i;
}
function gridHeight(x, z) {
  const g = GRID; if (!g.h) buildGrid();
  if (x < g.xs[0] || z < g.zs[0] || x >= g.xs[g.NX - 1] || z >= g.zs[g.NZ - 1]) return -12;
  const i = gridCell(g.xs, g.lutX, x), j = gridCell(g.zs, g.lutZ, z), N = g.NX;
  const u = (x - g.xs[i]) / (g.xs[i + 1] - g.xs[i]), v = (z - g.zs[j]) / (g.zs[j + 1] - g.zs[j]);
  const a = g.h[j * N + i], b = g.h[j * N + i + 1], c = g.h[(j + 1) * N + i], d = g.h[(j + 1) * N + i + 1];
  // match the renderer's triangle split (a,c,b / b,c,d)
  if (u + v <= 1) return a + (b - a) * u + (c - a) * v;
  return d + (c - d) * (1 - u) + (b - d) * (1 - v);
}
// coarse height raster for the nav display's terrain colouring (200 m; water = -100)
const ND_R = { n: 601, h: null };
function ndRaster() {
  if (ND_R.h) return ND_R;
  const n = ND_R.n, st = GRID.size / (n - 1), x0 = GRID.cx - GRID.size / 2, z0 = GRID.cz - GRID.size / 2, h = new Float32Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = x0 + i * st, z = z0 + j * st;
    h[j * n + i] = isWater(x, z) ? -100 : Math.max(0, landHeight(x, z));
  }
  return Object.assign(ND_R, { h, st, x0, z0, ver: (ND_R.ver || 0) + 1 });
}

// Paved surfaces in runway frame
function onRunway(a, l) {
  for (const r of RUNWAYS) {
    if (r.dir === "a") { if (a >= r.a - 2 && a <= r.a + r.len + 2 && Math.abs(l - r.l) <= r.w / 2 + 1) return r; }
    else if (l >= r.l - 2 && l <= r.l + r.len + 2 && Math.abs(a - r.a) <= r.w / 2 + 1) return r;
  }
  return null;
}
function onTaxi(a, l) {
  if (APT) {
    for (const t of APT.taxiways) { const p = t.pts; for (let i = 1; i < p.length; i++) if (distSeg(a, l, p[i - 1], p[i]) <= t.w / 2 + 2) return true; }
    for (const ap of APT.aprons) if (inPoly(a, l, ap)) return true;
    return false;
  }
  for (const t of TAXIWAYS) for (let i = 1; i < t.pts.length; i++) if (distSeg(a, l, t.pts[i - 1], t.pts[i]) <= t.w / 2 + 2) return true;
  for (const r of APRONS) if (a >= r[0] && a <= r[2] && l >= r[1] && l <= r[3]) return true;
  return false;
}
// Ground query for the flight model: {h, type}
function groundAt(x, z) {
  const r = toRw(x, z);
  if (r[0] > APT_BB.a0 && r[0] < APT_BB.a1 && r[1] > APT_BB.l0 && r[1] < APT_BB.l1 && inAirport(x, z)) {
    const rwy = onRunway(r[0], r[1]);
    return { h: RWY_ELEV, type: rwy ? "runway" : onTaxi(r[0], r[1]) ? "paved" : "grass", rwy };
  }
  const h = gridHeight(x, z);
  if (h <= 0.5 && isWater(x, z)) return { h: 0, type: "water" };
  return { h: Math.max(h, 0.5), type: "terrain" };
}

const WORLD = {
  D2R, ORIGIN, ll, rw, toRw, FWD, RIGHT, RWY_HDG, MAG_VAR, RWY_ELEV, RUNWAYS, TAXIWAYS, AIRPORT_W, APRONS, BUILDINGS, TOWER,
  OCEAN_W, BAY_W, ISL_W, HILLS_W, URBAN_W, BRIDGES, GRID, buildGrid, gridHeight, groundAt, isWater, urbanAt, inAirport,
  DEM, loadTerrain, hasDem, landHeight, ndRaster, IMG, LIGHTS, loadImagery, hasImagery, loadAirport, get APT() { return APT; }, loadSkyline, get SKY() { return SKY; },
  inPoly, vnoise, hash2,
  // ILS 28L (approximate): localizer beyond far end, glideslope 3.0 deg, TCH ~55 ft
  ILS: { course: 284, gs: 3.0, locA: 3469 + 300, gsA: 1050 * 0.3048 * 0 + 320, tch: 55 * 0.3048 },
  PAPI: { a: 330, l: -61 / 2 - 15, angles: [2.5, 2.83, 3.17, 3.5] },
};
if (typeof module !== "undefined" && module.exports) module.exports = WORLD; else root.WORLD = WORLD;
})(typeof window !== "undefined" ? window : globalThis);
