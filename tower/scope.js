/*
 * Displays for the SFO tower sim:
 *   - the surface display (ASDE-style map of the field from OpenStreetMap, aircraft with data tags, routes)
 *   - the BRITE inset (a small north-up radar of the approach and departure airspace)
 * World frame: x = metres east, y = metres north of the runway 28L threshold.
 */
(function (root) {
"use strict";
const F = root.FIELD, W = root.WORLD, D2R = Math.PI / 180, NM = 1852;
const S = { k: 0.25, cx: 1500, cy: -900, rot: 28 * D2R, w: 0, h: 0, dpr: 1, labels: [], tagOff: new Map() };
root.SCOPE = S;

const COL = {
  bg: "#0a0f14", water: "#0b1823", land: "#10161b", field: "#161d23", apron: "#212931", pave: "#2a333c", rwy: "#46505a",
  bldg: "#323b45", term: "#3a4652", cl: "rgba(222,190,60,.45)", hold: "#d9443a", label: "#c9b25a",
  dep: "#36dcff", arr: "#ffbf1f", parked: "#56616c", sel: "#ffffff", alert: "#ff4d3d", route: "#36dcff", prev: "#ff6ad5",
};

// ---------- set-up ----------
let A = null, pathApron, pathBldgT, pathBldg, pathBoundary, pathWater, taxiLines = [];
const al = (a, l) => ({ x: Math.sin(297.86 * D2R) * a + Math.cos(297.86 * D2R) * l, y: Math.cos(297.86 * D2R) * a - Math.sin(297.86 * D2R) * l });
function poly(pts, conv) { const p = new Path2D(); pts.forEach((q, i) => { const v = conv(q); i ? p.lineTo(v.x, v.y) : p.moveTo(v.x, v.y); }); p.closePath(); return p; }
S.init = function (canvas, brite, airport) {
  S.cv = canvas; S.g = canvas.getContext("2d"); S.bcv = brite; S.bg = brite.getContext("2d"); A = airport;
  const conv = (q) => al(q[0], q[1]);
  pathBoundary = poly(A.boundary, conv);
  pathApron = new Path2D(); for (const ap of A.aprons) pathApron.addPath(poly(ap, conv));
  pathBldg = new Path2D(); pathBldgT = new Path2D();
  for (const b of A.buildings) (b.k === "terminal" ? pathBldgT : pathBldg).addPath(poly(b.o, conv));
  const byW = new Map();
  for (const t of A.taxiways) {
    const p = new Path2D(); t.pts.forEach((q, i) => { const v = conv(q); i ? p.lineTo(v.x, v.y) : p.moveTo(v.x, v.y); });
    if (!byW.has(t.w)) byW.set(t.w, new Path2D()); byW.get(t.w).addPath(p);
  }
  taxiLines = [...byW.entries()];
  // the Bay, from the flight sim's coastline (x, z with z = south)
  pathWater = new Path2D();
  if (W && W.BAY_W) for (const ring of [W.BAY_W, W.OCEAN_W]) { ring.forEach(([x, z], i) => (i ? pathWater.lineTo(x, -z) : pathWater.moveTo(x, -z))); pathWater.closePath(); }
  S.labels = F.labels();
  S.tower = al(A.tower.a, A.tower.l);
  S.resize();
  S.fit("field");
};
S.resize = function () {
  const r = S.cv.getBoundingClientRect(); S.dpr = Math.min(2, root.devicePixelRatio || 1);
  S.w = r.width; S.h = r.height; S.cv.width = Math.round(r.width * S.dpr); S.cv.height = Math.round(r.height * S.dpr);
  const b = S.bcv.getBoundingClientRect(); S.bcv.width = Math.round(b.width * S.dpr); S.bcv.height = Math.round(b.height * S.dpr);
};
S.fit = function (mode) {
  // bounding boxes in world metres, fitted in the rotated screen frame
  let pts;
  const rw = (d) => [F.rw[d].thr, F.rw[d].end];
  if (mode === "terminals") pts = F.standList.map((s) => s.nose);
  else if (mode === "east") pts = [F.rw["28L"].thr, F.rw["28R"].thr, F.rw["01L"].thr, F.rw["01R"].thr, { x: F.rw["28L"].thr.x + 300, y: F.rw["28L"].thr.y }];
  else if (mode === "finals") { const r = F.rw["28L"]; pts = [r.end, { x: r.thr.x - r.ux * 12 * NM, y: r.thr.y - r.uy * 12 * NM }, { x: r.thr.x - r.ux * 6 * NM + 6000, y: r.thr.y - r.uy * 6 * NM + 3000 }, { x: r.thr.x - r.ux * 6 * NM - 6000, y: r.thr.y - r.uy * 6 * NM - 3000 }]; }
  else pts = [...rw("28L"), ...rw("28R"), ...rw("01L"), ...rw("01R"), ...F.standList.map((s) => s.nose)];
  const c = Math.cos(S.rot), s = Math.sin(S.rot);
  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
  for (const p of pts) { const u = c * p.x - s * p.y, v = s * p.x + c * p.y; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
  const pad = 40, top = 44;
  S.k = Math.min((S.w - 2 * pad) / (u1 - u0), (S.h - top - pad) / (v1 - v0));
  const uc = (u0 + u1) / 2, vc = (v0 + v1) / 2 + (top - pad) / 2 / S.k * 0;
  // invert the rotation for the centre, nudged down so the top bar does not cover the map
  S.cx = c * uc + s * vc; S.cy = -s * uc + c * vc;
  S.pan(0, top / 2);
};

// world <-> screen (CSS px)
S.toScreen = function (x, y) {
  const c = Math.cos(S.rot), s = Math.sin(S.rot), dx = x - S.cx, dy = y - S.cy;
  return { x: S.w / 2 + S.k * (c * dx - s * dy), y: S.h / 2 - S.k * (s * dx + c * dy) };
};
S.toWorld = function (sx, sy) {
  const c = Math.cos(S.rot), s = Math.sin(S.rot), u = (sx - S.w / 2) / S.k, v = -(sy - S.h / 2) / S.k;
  return { x: S.cx + c * u + s * v, y: S.cy - s * u + c * v };
};
function worldTransform(g) {
  const c = Math.cos(S.rot), s = Math.sin(S.rot), k = S.k * S.dpr;
  const e = S.w / 2 * S.dpr - k * (c * S.cx - s * S.cy), f = S.h / 2 * S.dpr + k * (s * S.cx + c * S.cy);
  g.setTransform(k * c, -k * s, -k * s, -k * c, e, f);
}
S.zoomAt = function (sx, sy, f) {
  const w0 = S.toWorld(sx, sy);
  S.k = Math.max(0.012, Math.min(6, S.k * f));
  const w1 = S.toWorld(sx, sy); S.cx += w0.x - w1.x; S.cy += w0.y - w1.y;
};
S.pan = function (dx, dy) { const a = S.toWorld(0, 0), b = S.toWorld(dx, dy); S.cx -= b.x - a.x; S.cy -= b.y - a.y; };

// ---------- drawing ----------
const hdgToScreen = (h) => h * D2R - S.rot;      // heading (true) to canvas rotation angle
function acShape(g, ac, size, col) {
  // simple jet planform, nose up (local -y), drawn at unit scale = span
  g.fillStyle = col;
  g.beginPath();
  const L = (ac.len / ac.span) * size, Wd = size;
  g.moveTo(0, -L / 2);
  g.lineTo(L * 0.05, -L * 0.36); g.lineTo(L * 0.06, -L * 0.08);
  g.lineTo(Wd / 2, L * 0.12); g.lineTo(Wd / 2, L * 0.17); g.lineTo(L * 0.06, L * 0.08);
  g.lineTo(L * 0.05, L * 0.36); g.lineTo(Wd * 0.18, L * 0.47); g.lineTo(Wd * 0.18, L * 0.5);
  g.lineTo(0, L * 0.47);
  g.lineTo(-Wd * 0.18, L * 0.5); g.lineTo(-Wd * 0.18, L * 0.47); g.lineTo(-L * 0.05, L * 0.36);
  g.lineTo(-L * 0.06, L * 0.08); g.lineTo(-Wd / 2, L * 0.17); g.lineTo(-Wd / 2, L * 0.12);
  g.lineTo(-L * 0.06, -L * 0.08); g.lineTo(-L * 0.05, -L * 0.36);
  g.closePath(); g.fill();
}

S.draw = function (st) {
  const g = S.g, k = S.k, px = 1 / (k * S.dpr) * S.dpr;     // one CSS pixel in metres
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.fillStyle = COL.land; g.fillRect(0, 0, S.cv.width, S.cv.height);
  worldTransform(g);
  g.fillStyle = COL.water; g.fill(pathWater, "evenodd");
  g.fillStyle = COL.field; g.fill(pathBoundary);
  g.fillStyle = COL.apron; g.fill(pathApron);
  g.lineCap = "round"; g.lineJoin = "round"; g.strokeStyle = COL.pave;
  for (const [w, p] of taxiLines) { g.lineWidth = Math.max(w, 1.5 * px); g.stroke(p); }
  // runways
  for (const k2 in F.pairs) {
    const pr = F.pairs[k2], nx = -pr.uy, ny = pr.ux, hw = 30.5;
    g.fillStyle = COL.rwy; g.beginPath();
    g.moveTo(pr.a.x + nx * hw, pr.a.y + ny * hw); g.lineTo(pr.b.x + nx * hw, pr.b.y + ny * hw);
    g.lineTo(pr.b.x - nx * hw, pr.b.y - ny * hw); g.lineTo(pr.a.x - nx * hw, pr.a.y - ny * hw); g.closePath(); g.fill();
    if (k > 0.12) {
      g.strokeStyle = "rgba(255,255,255,.35)"; g.lineWidth = 1.2 * px; g.setLineDash([30, 20]);
      g.beginPath(); g.moveTo(pr.a.x + pr.ux * 60, pr.a.y + pr.uy * 60); g.lineTo(pr.b.x - pr.ux * 60, pr.b.y - pr.uy * 60); g.stroke(); g.setLineDash([]);
    }
  }
  // runway occupancy tint
  if (st.occ) for (const k2 of st.occ) {
    const pr = F.pairs[k2], nx = -pr.uy, ny = pr.ux, hw = 30.5;
    g.fillStyle = "rgba(255,77,61,.18)"; g.beginPath();
    g.moveTo(pr.a.x + nx * hw, pr.a.y + ny * hw); g.lineTo(pr.b.x + nx * hw, pr.b.y + ny * hw);
    g.lineTo(pr.b.x - nx * hw, pr.b.y - ny * hw); g.lineTo(pr.a.x - nx * hw, pr.a.y - ny * hw); g.closePath(); g.fill();
  }
  g.fillStyle = COL.bldg; g.fill(pathBldg); g.fillStyle = COL.term; g.fill(pathBldgT);
  // taxiway centrelines and hold bars
  if (k > 0.22) {
    g.strokeStyle = COL.cl; g.lineWidth = 1 * px; g.beginPath();
    for (const e of F.E) { if (e.kind === "r" || e.kind === "s") continue; const a = F.nodes[e.u], b = F.nodes[e.v]; g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); }
    g.stroke();
  }
  if (k > 0.1) {
    g.strokeStyle = COL.hold; g.lineWidth = Math.max(2.5, 2 * px);
    g.beginPath();
    for (const b of F.holdBars) { const h = b.hdg * D2R, nx = Math.cos(h), ny = -Math.sin(h); g.moveTo(b.x - nx * 14, b.y - ny * 14); g.lineTo(b.x + nx * 14, b.y + ny * 14); }
    g.stroke();
  }
  // extended centrelines (finals) and departure tracks
  g.lineWidth = 1 * px;
  for (const d of ["28L", "28R"]) {
    const r = F.rw[d]; g.strokeStyle = "rgba(255,191,31,.28)"; g.setLineDash([8 * px, 8 * px]);
    g.beginPath(); g.moveTo(r.thr.x, r.thr.y); g.lineTo(r.thr.x - r.ux * 13 * NM, r.thr.y - r.uy * 13 * NM); g.stroke(); g.setLineDash([]);
    g.beginPath();
    for (let n = 1; n <= 12; n++) { const cx = r.thr.x - r.ux * n * NM, cy = r.thr.y - r.uy * n * NM, t = (n % 5 ? 4 : 9) * px; g.moveTo(cx - r.uy * t, cy + r.ux * t); g.lineTo(cx + r.uy * t, cy - r.ux * t); }
    g.stroke();
  }
  for (const d of ["01L", "01R"]) {
    const r = F.rw[d]; g.strokeStyle = "rgba(54,220,255,.18)"; g.setLineDash([4 * px, 10 * px]);
    g.beginPath(); g.moveTo(r.end.x, r.end.y); g.lineTo(r.end.x + r.ux * 3 * NM, r.end.y + r.uy * 3 * NM); g.stroke(); g.setLineDash([]);
  }
  // routes
  const sel = st.sel;
  if (sel && sel.mv && !sel.mv.back && !sel.mv.done && sel.mv.path) drawRoute(g, sel.mv.path, sel.mv.s, sel.mv.endS, sel.mv.holds, COL.route, px, 3);
  if (st.preview) drawRoute(g, st.preview.path, 0, st.preview.endS, st.preview.holds, COL.prev, px, 4);

  // ---- screen-space overlays ----
  g.setTransform(S.dpr, 0, 0, S.dpr, 0, 0);
  g.textBaseline = "middle"; g.textAlign = "center";
  if (k > 0.16) {
    g.font = `600 ${k > 0.5 ? 13 : 11}px "Roboto Condensed",sans-serif`; g.fillStyle = COL.label;
    for (const l of S.labels) { if (k < 0.3 && l.len < 400) continue; const p = S.toScreen(l.x, l.y); if (p.x < -20 || p.y < -20 || p.x > S.w + 20 || p.y > S.h + 20) continue; g.fillText(l.name, p.x, p.y); }
  }
  if (k > 0.55) {
    g.font = '500 10px "Roboto Condensed",sans-serif'; g.fillStyle = "rgba(200,210,220,.55)";
    for (const s of F.standList) { const p = S.toScreen(s.nose.x, s.nose.y); if (p.x < 0 || p.y < 0 || p.x > S.w || p.y > S.h) continue; g.fillText(s.name, p.x, p.y); }
  }
  // runway designators
  g.font = '700 14px "Roboto Condensed",sans-serif';
  for (const d in F.rw) {
    if (!["28L", "28R", "01L", "01R", "10L", "10R", "19L", "19R"].includes(d)) continue;
    const r = F.rw[d], p = S.toScreen(r.thr.x - r.ux * 70, r.thr.y - r.uy * 70);
    g.fillStyle = ["28L", "28R", "01L", "01R"].includes(d) ? "#e8edf2" : "rgba(232,237,242,.4)";
    g.fillText(d.replace(/^0/, ""), p.x, p.y);
  }
  // tower
  const tp = S.toScreen(S.tower.x, S.tower.y);
  g.fillStyle = "#9fb0c0"; g.beginPath(); g.arc(tp.x, tp.y, 4, 0, 7); g.fill();
  if (k > 0.2) { g.font = '600 10px "Roboto Condensed",sans-serif'; g.fillText("TWR", tp.x, tp.y + 11); }
  // north arrow
  g.save(); g.translate(S.w - 26, 70); g.rotate(-S.rot); g.strokeStyle = "#8b98a5"; g.fillStyle = "#8b98a5"; g.lineWidth = 1.5;
  g.beginPath(); g.moveTo(0, 12); g.lineTo(0, -12); g.stroke(); g.beginPath(); g.moveTo(0, -16); g.lineTo(-5, -7); g.lineTo(5, -7); g.closePath(); g.fill();
  g.font = '700 11px "Roboto Condensed",sans-serif'; g.fillText("N", 0, -25); g.restore();
  // scale bar
  { const m = k > 1 ? 100 : k > 0.25 ? 500 : k > 0.05 ? 2 * NM : 5 * NM, L = m * k;
    g.strokeStyle = "#8b98a5"; g.lineWidth = 1.5; g.beginPath(); g.moveTo(S.w - 16 - L, S.h - 14); g.lineTo(S.w - 16, S.h - 14); g.stroke();
    g.fillStyle = "#8b98a5"; g.font = '500 11px "Roboto Condensed",sans-serif'; g.textAlign = "right"; g.fillText(m >= NM ? m / NM + " nm" : m + " m", S.w - 16, S.h - 26); g.textAlign = "center"; }

  // aircraft
  const now = st.now;
  const list = st.ac;
  S.hit = [];
  for (const ac of list) {
    if (ac.gone) continue;
    const p = S.toScreen(ac.x, ac.y);
    if (p.x < -80 || p.y < -80 || p.x > S.w + 80 || p.y > S.h + 80) continue;
    const parked = ac.phase === "parked";
    const isSel = sel === ac;
    let col = parked ? COL.parked : ac.kind === "arr" ? COL.arr : COL.dep;
    if (ac.crashed) col = COL.alert;
    const alerting = st.alertIds && st.alertIds.has(ac.id);
    const sz = ac.span * k;
    g.save(); g.translate(p.x, p.y);
    if (sz > 9 && !ac.airborne || sz > 16) { g.rotate(hdgToScreen(ac.hdg)); acShape(g, ac, sz, col); }
    else if (ac.airborne) {
      g.strokeStyle = col; g.lineWidth = 2; g.beginPath(); g.arc(0, 0, 5, 0, 7); g.stroke();
      // history-free velocity leader: 30 s ahead
      g.rotate(hdgToScreen(ac.hdg)); g.beginPath(); g.moveTo(0, -5); g.lineTo(0, -5 - Math.min(60, ac.gs * 30 * k)); g.stroke();
    } else { g.rotate(hdgToScreen(ac.hdg)); g.fillStyle = col; g.beginPath(); g.moveTo(0, -6); g.lineTo(4.5, 5); g.lineTo(-4.5, 5); g.closePath(); g.fill(); }
    g.restore();
    if (isSel || alerting) {
      g.strokeStyle = alerting && (now * 3 % 1 < 0.5) ? COL.alert : isSel ? COL.sel : "transparent"; g.lineWidth = 2;
      g.beginPath(); g.arc(p.x, p.y, Math.max(12, sz * 0.62), 0, 7); g.stroke();
    }
    S.hit.push({ ac, x: p.x, y: p.y, r: Math.max(16, sz * 0.6) });
    // data tag
    if (parked && !isSel && !(ac.req)) continue;
    if (ac.airborne && ac.freq === "APP" && k > 0.15 && !isSel) { /* far-out arrivals: tag only when zoomed out */ }
    const tag = tagLines(ac);
    const side = S.tagOff.get(ac.id) || (ac.id % 2 ? 1 : -1);
    const ox = side * 18, oy = -18;
    g.font = '700 12px "Roboto Condensed",sans-serif';
    const tw = Math.max(...tag.map((t) => g.measureText(t).width)) + 8, th = tag.length * 13 + 4;
    const bx = side > 0 ? p.x + ox : p.x + ox - tw, by = p.y + oy - th;
    const hot = ac.req && !ac.pending;
    g.strokeStyle = col; g.lineWidth = 1; g.globalAlpha = 0.8;
    g.beginPath(); g.moveTo(p.x + side * 6, p.y - 6); g.lineTo(side > 0 ? bx : bx + tw, by + th); g.stroke(); g.globalAlpha = 1;
    if (hot && now * 2 % 1 < 0.6) { g.fillStyle = "rgba(255,191,31,.25)"; g.fillRect(bx, by, tw, th); }
    if (isSel) { g.fillStyle = "rgba(255,255,255,.14)"; g.fillRect(bx, by, tw, th); }
    g.textAlign = "left";
    tag.forEach((t, i) => { g.fillStyle = i === 0 ? (hot ? "#ffe27a" : isSel ? "#fff" : col) : "rgba(225,232,238,.85)"; g.font = (i === 0 ? "700 12px" : "500 11px") + ' "Roboto Condensed",sans-serif'; g.fillText(t, bx + 4, by + 9 + i * 13); });
    g.textAlign = "center";
    S.hit.push({ ac, box: [bx, by, tw, th] });
  }
  drawBrite(st);
};
function tagLines(ac) {
  const T = ac.type + (ac.wake === "H" ? "/H" : ac.wake === "J" ? "/J" : "");
  if (ac.airborne) return [ac.cs + (ac.req && !ac.pending ? " ●" : ""), `${String(Math.round(ac.alt / 100)).padStart(3, "0")} ${Math.round(ac.gs / 0.5144 / 10)}  ${T}`];
  const dest = ac.kind === "arr" ? "→" + (ac.gate || "?") : (ac.rwy ? ac.rwy.replace(/^0/, "") : "");
  return [ac.cs + (ac.req && !ac.pending ? " ●" : ""), `${T} ${dest}`];
}
function drawRoute(g, path, s0, s1, holds, col, px, w) {
  g.strokeStyle = col; g.lineWidth = w * px; g.globalAlpha = 0.85;
  g.beginPath();
  const a = F.at(path, s0); g.moveTo(a.x, a.y);
  for (let i = 0; i < path.pts.length; i++) if (path.cum[i] > s0 && path.cum[i] <= s1) g.lineTo(path.pts[i].x, path.pts[i].y);
  const b = F.at(path, s1); g.lineTo(b.x, b.y); g.stroke(); g.globalAlpha = 1;
  for (const h of holds || []) {
    if (h.s < s0) continue;
    const p = F.at(path, h.s), r = p.hdg * D2R, nx = Math.cos(r), ny = -Math.sin(r);
    g.strokeStyle = h.cleared ? "#3ef07a" : "#ff4d3d"; g.lineWidth = 6 * px;
    g.beginPath(); g.moveTo(p.x - nx * 22, p.y - ny * 22); g.lineTo(p.x + nx * 22, p.y + ny * 22); g.stroke();
  }
  g.fillStyle = col; g.beginPath(); g.arc(b.x, b.y, 5 * px, 0, 7); g.fill();
}

S.pick = function (sx, sy) {
  let best = null, bd = Infinity;
  for (const h of S.hit || []) {
    if (h.box) { const [x, y, w, hh] = h.box; if (sx >= x && sx <= x + w && sy >= y && sy <= y + hh) return h.ac; continue; }
    const d = Math.hypot(sx - h.x, sy - h.y);
    if (d < h.r + 8 && d < bd) { bd = d; best = h.ac; }
  }
  return best;
};

// ---------- BRITE inset ----------
const BR = { range: 13 * NM, cx: -1600, cy: 300 };
function drawBrite(st) {
  const g = S.bg, w = S.bcv.width, h = S.bcv.height; if (!w) return;
  const R = Math.min(w, h) / 2 - 2 * S.dpr, k = R / BR.range;
  const P = (x, y) => [w / 2 + (x - BR.cx) * k, h / 2 - (y - BR.cy) * k];
  g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, w, h);
  g.save(); g.beginPath(); g.arc(w / 2, h / 2, R, 0, 7); g.clip();
  g.fillStyle = "#06090c"; g.fillRect(0, 0, w, h);
  // coastline
  if (W && W.BAY_W) {
    g.strokeStyle = "rgba(90,120,140,.55)"; g.lineWidth = S.dpr;
    for (const ring of [W.BAY_W, W.OCEAN_W]) { g.beginPath(); ring.forEach(([x, z], i) => { const [a, b] = P(x, -z); i ? g.lineTo(a, b) : g.moveTo(a, b); }); g.closePath(); g.stroke(); }
  }
  g.strokeStyle = "rgba(120,140,160,.35)";
  for (const n of [5, 10]) { g.beginPath(); g.arc(...P(BR.cx, BR.cy), n * NM * k, 0, 7); g.stroke(); }
  // runways and finals
  g.strokeStyle = "#cfd6dc"; g.lineWidth = 2 * S.dpr;
  for (const k2 in F.pairs) { const pr = F.pairs[k2]; g.beginPath(); g.moveTo(...P(pr.a.x, pr.a.y)); g.lineTo(...P(pr.b.x, pr.b.y)); g.stroke(); }
  g.strokeStyle = "rgba(255,191,31,.35)"; g.lineWidth = S.dpr; g.setLineDash([3 * S.dpr, 4 * S.dpr]);
  for (const d of ["28L", "28R"]) { const r = F.rw[d]; g.beginPath(); g.moveTo(...P(r.thr.x, r.thr.y)); g.lineTo(...P(r.thr.x - r.ux * 13 * NM, r.thr.y - r.uy * 13 * NM)); g.stroke(); }
  g.setLineDash([]);
  // targets
  g.font = `600 ${10 * S.dpr}px "Roboto Condensed",sans-serif`; g.textAlign = "left"; g.textBaseline = "middle";
  for (const ac of st.ac) {
    if (!ac.airborne || ac.gone) continue;
    const [x, y] = P(ac.x, ac.y);
    const col = ac.kind === "arr" ? COL.arr : COL.dep;
    g.fillStyle = st.sel === ac ? "#fff" : col;
    g.beginPath(); g.arc(x, y, 2.6 * S.dpr, 0, 7); g.fill();
    const hx = Math.sin(ac.hdg * D2R), hy = -Math.cos(ac.hdg * D2R), L = ac.gs * 60 * k;
    g.strokeStyle = g.fillStyle; g.lineWidth = S.dpr; g.beginPath(); g.moveTo(x, y); g.lineTo(x + hx * L, y + hy * L); g.stroke();
    g.fillText(`${ac.cs} ${String(Math.round(ac.alt / 100)).padStart(3, "0")}`, x + 5 * S.dpr, y - 7 * S.dpr);
  }
  g.restore();
  g.strokeStyle = "rgba(255,255,255,.2)"; g.lineWidth = S.dpr; g.beginPath(); g.arc(w / 2, h / 2, R, 0, 7); g.stroke();
}
})(typeof window !== "undefined" ? window : globalThis);
