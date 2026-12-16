/*
 * Glass cockpit drawn on a 2D canvas: PFD (attitude, speed/alt tapes with V-speed bugs and
 * low/high speed bands, VSI, ILS deviation, FD, FPV, heading), ND (moving map + vertical
 * situation display) and EICAS (N1, fuel flow, flaps, gear, trim, spoilers, CAS messages).
 * Original styling inspired by modern business-jet avionics.
 */
(function (root) {
"use strict";
const C = { sky: "#2f7fd2", gnd: "#7a4f26", w: "#f2f4f5", g: "#3ef07a", c: "#36dcff", m: "#ff55f0", a: "#ffbf1f", r: "#ff3b30",
  bg: "#0b0e12", tape: "#2b3138", dim: "#8a939c", line: "#46505a" };
const FONT = "'Roboto Condensed', 'Arial Narrow', system-ui, sans-serif";
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

function txt(x, s, px, py, color, size, align, weight, base) {
  x.fillStyle = color; x.font = `${weight || 600} ${size}px ${FONT}`; x.textAlign = align || "center"; x.textBaseline = base || "middle"; x.fillText(s, px, py);
}
function rr(x, a, b, w, h, r) { x.beginPath(); x.moveTo(a + r, b); x.arcTo(a + w, b, a + w, b + h, r); x.arcTo(a + w, b + h, a, b + h, r); x.arcTo(a, b + h, a, b, r); x.arcTo(a, b, a + w, b, r); x.closePath(); }
function barber(x, a, b, w, h, c1) {
  x.save(); x.beginPath(); x.rect(a, b, w, h); x.clip();
  x.fillStyle = "#000"; x.fillRect(a, b, w, h); x.fillStyle = c1;
  for (let yy = b - w * 2; yy < b + h + w; yy += w * 1.6) { x.beginPath(); x.moveTo(a, yy); x.lineTo(a + w, yy - w * 0.8); x.lineTo(a + w, yy); x.lineTo(a, yy + w * 0.8); x.fill(); }
  x.restore();
}

// ---------------- PFD ----------------
function pfd(x, X, Y, W, H, d, opt) {
  if (opt && opt.hsi) { const hp = Math.round(H * 0.64); pfd(x, X, Y, W, hp, d, { noTape: true }); hsi(x, X, Y + hp, W, H - hp, d); return; }
  const noTape = !!(opt && opt.noTape);
  x.save(); x.translate(X, Y);
  x.fillStyle = C.bg; x.fillRect(0, 0, W, H);
  const fs = clamp(H / 19, 8.5, 17);
  const fmaH = fs * 1.6, botH = noTape ? fs * 1.2 : fs * 1.8;
  const spdW = W * 0.18, altW = W * 0.2, vsiW = W * 0.075;
  const adiX = spdW + W * 0.02, adiW = W - spdW - altW - vsiW - W * 0.04, adiY = fmaH + 2, adiH = H - fmaH - botH - 4;
  const cx = adiX + adiW / 2, cy = adiY + adiH * 0.47;
  const ppd = adiH / 34;
  // ---- ADI
  x.save(); rr(x, adiX, adiY, adiW, adiH, fs * 0.6); x.clip();
  x.translate(cx, cy); x.rotate((-d.roll * Math.PI) / 180);
  const hy = d.pitch * ppd;
  x.fillStyle = C.sky; x.fillRect(-W * 2, -H * 3 + hy, W * 4, H * 3);
  x.fillStyle = C.gnd; x.fillRect(-W * 2, hy, W * 4, H * 3);
  x.strokeStyle = C.w; x.lineWidth = 1.5; x.beginPath(); x.moveTo(-W * 2, hy); x.lineTo(W * 2, hy); x.stroke();
  x.lineWidth = 1.2;
  for (let p = -30; p <= 30; p += 2.5) {
    if (!p) continue;
    const yy = hy - p * ppd; if (Math.abs(yy) > adiH * 0.42) continue;
    const big = p % 10 === 0, mid = p % 5 === 0, hw = big ? adiW * 0.17 : mid ? adiW * 0.09 : adiW * 0.045;
    x.beginPath(); x.moveTo(-hw, yy); x.lineTo(hw, yy); x.stroke();
    if (big) { txt(x, Math.abs(p), -hw - fs * 0.9, yy, C.w, fs * 0.8); txt(x, Math.abs(p), hw + fs * 0.9, yy, C.w, fs * 0.8); }
  }
  // flight path vector (in the rolled frame)
  if (d.fpv) {
    const fx = d.fpv.x * ppd, fy = hy - d.fpv.y * ppd, r = fs * 0.45;
    x.strokeStyle = C.g; x.lineWidth = 2; x.beginPath(); x.arc(fx, fy, r, 0, Math.PI * 2);
    x.moveTo(fx - r * 3, fy); x.lineTo(fx - r, fy); x.moveTo(fx + r, fy); x.lineTo(fx + r * 3, fy); x.moveTo(fx, fy - r); x.lineTo(fx, fy - r * 2); x.stroke();
  }
  x.restore();
  // bank scale (fixed) + pointer (rotates)
  x.save(); x.translate(cx, cy);
  const br = adiH * 0.4;
  x.strokeStyle = C.w; x.lineWidth = 1.5;
  x.beginPath(); x.arc(0, 0, br, (-90 - 60) * Math.PI / 180, (-90 + 60) * Math.PI / 180); x.stroke();
  for (const a of [-60, -45, -30, -20, -10, 10, 20, 30, 45, 60]) {
    const t = ((a - 90) * Math.PI) / 180, l = Math.abs(a) === 30 || Math.abs(a) === 60 ? fs * 0.8 : fs * 0.45;
    x.beginPath(); x.moveTo(Math.cos(t) * br, Math.sin(t) * br); x.lineTo(Math.cos(t) * (br + l), Math.sin(t) * (br + l)); x.stroke();
  }
  x.fillStyle = C.w; x.beginPath(); x.moveTo(0, -br - 1); x.lineTo(-fs * 0.4, -br - fs * 0.7); x.lineTo(fs * 0.4, -br - fs * 0.7); x.fill();
  x.rotate((-d.roll * Math.PI) / 180);
  const bankWarn = Math.abs(d.roll) > 35;
  x.fillStyle = bankWarn ? C.a : C.w; x.beginPath(); x.moveTo(0, -br + 1); x.lineTo(-fs * 0.45, -br + fs * 0.75); x.lineTo(fs * 0.45, -br + fs * 0.75); x.fill();
  const sl = clamp(d.ny * 600, -fs * 1.5, fs * 1.5);
  x.fillRect(-fs * 0.5 + sl, -br + fs * 0.9, fs, fs * 0.28);
  x.restore();
  // FD command bars
  if (d.fd && d.fd.on) {
    x.strokeStyle = C.m; x.lineWidth = 2.5;
    const py = cy - clamp(d.fd.p, -12, 12) * ppd, px = cx + clamp(d.fd.r, -20, 20) / 20 * adiW * 0.3;
    x.beginPath(); x.moveTo(cx - adiW * 0.22, py); x.lineTo(cx + adiW * 0.22, py); x.moveTo(px, cy - adiH * 0.25); x.lineTo(px, cy + adiH * 0.25); x.stroke();
  }
  // aircraft symbol
  x.fillStyle = "#111"; x.strokeStyle = C.a; x.lineWidth = 1.8;
  const ws = adiW * 0.12;
  for (const s of [-1, 1]) { x.beginPath(); x.rect(cx + s * adiW * 0.1 - (s < 0 ? ws : 0), cy - fs * 0.18, ws, fs * 0.36); x.fill(); x.stroke(); }
  x.beginPath(); x.rect(cx - fs * 0.2, cy - fs * 0.2, fs * 0.4, fs * 0.4); x.fill(); x.stroke();
  // ILS deviation
  if (d.ils && d.ils.valid) {
    const gx = adiX + adiW - fs * 0.9, gh = adiH * 0.55;
    x.strokeStyle = C.w; x.lineWidth = 1.2;
    for (const k of [-2, -1, 1, 2]) { x.beginPath(); x.arc(gx, cy + k * gh / 4.4, fs * 0.17, 0, 7); x.stroke(); }
    x.beginPath(); x.moveTo(gx - fs * 0.5, cy); x.lineTo(gx + fs * 0.5, cy); x.stroke();
    if (d.ils.gsValid) { const gd = clamp(d.ils.gs, -2.4, 2.4); x.fillStyle = Math.abs(d.ils.gs) > 1 && d.ra < 1000 && d.blink ? C.a : C.m; diamond(x, gx, cy + gd * gh / 4.4, fs * 0.45); }
    const ly = adiY + adiH - fs * 0.85, lw = adiW * 0.55;
    for (const k of [-2, -1, 1, 2]) { x.beginPath(); x.arc(cx + k * lw / 4.4, ly, fs * 0.17, 0, 7); x.stroke(); }
    x.beginPath(); x.moveTo(cx, ly - fs * 0.5); x.lineTo(cx, ly + fs * 0.5); x.stroke();
    const ld = clamp(d.ils.loc, -2.4, 2.4); x.fillStyle = Math.abs(d.ils.loc) > 1 && d.ra < 1000 && d.blink ? C.a : C.m; diamond(x, cx + ld * lw / 4.4, ly, fs * 0.45);
  }
  // radio altitude
  if (d.ra < 2500) {
    const s = d.ra < 10 ? Math.max(0, Math.round(d.ra)) : d.ra < 200 ? Math.round(d.ra / 5) * 5 : Math.round(d.ra / 10) * 10;
    txt(x, String(s), cx, adiY + adiH - fs * 2.2, d.baroAlt < d.mins ? C.a : C.g, fs * 1.25, "center", 700);
  }
  if (d.minsAlert) txt(x, "MINIMUMS", cx, adiY + adiH * 0.7, C.a, fs * 1.05, "center", 700);
  // ---- speed tape
  const tx = 0, ty = adiY, th = adiH, tcy = cy, kpp = th / 80; // 80 kt visible
  x.save(); x.beginPath(); x.rect(tx, ty, spdW, th); x.clip();
  x.fillStyle = C.tape; x.fillRect(tx, ty, spdW, th);
  const sy = (v) => tcy - (v - d.ias) * kpp;
  // low speed bands
  if (d.vss > 30) { const yTop = sy(d.vss); barber(x, tx + spdW - fs * 0.45, yTop, fs * 0.45, ty + th - yTop, C.r);
    x.fillStyle = C.a; const ya = sy(d.vamber); x.fillRect(tx + spdW - fs * 0.25, ya, fs * 0.25, yTop - ya); }
  { const yv = sy(d.vmax); barber(x, tx + spdW - fs * 0.45, ty, fs * 0.45, yv - ty, C.r); }
  x.strokeStyle = C.w; x.lineWidth = 1.2;
  for (let v = Math.floor((d.ias - 45) / 5) * 5; v <= d.ias + 45; v += 5) {
    if (v < 30) continue;
    const yy = sy(v); x.beginPath(); x.moveTo(tx + spdW - fs * 0.5, yy); x.lineTo(tx + spdW, yy); x.stroke();
    if (v % 10 === 0) txt(x, String(v), tx + spdW - fs * 0.8, yy, C.w, fs * 0.95, "right");
  }
  // bugs
  const bug = (v, label, color) => { if (!v) return; const yy = sy(v); if (yy < ty - 5 || yy > ty + th + 5) return;
    x.strokeStyle = color; x.lineWidth = 2; x.beginPath(); x.moveTo(tx + spdW - fs * 0.2, yy); x.lineTo(tx + spdW + 2, yy); x.stroke();
    txt(x, label, tx + spdW - fs * 0.25, yy - fs * 0.55, color, fs * 0.7, "right", 700); };
  const b = d.bugs || {};
  if (b.mode === "to") { bug(b.v1, "1", C.c); bug(b.vr, "R", C.c); bug(b.v2, "2", C.c); bug(b.vfto, "FT", C.c); }
  else { bug(b.vref, "REF", C.c); bug(b.vapp, "AP", C.c); bug(b.vga, "GA", C.c); }
  // selected speed: from the FCP (d.sel) in cyan, else the legacy A/T target (magenta)
  const sel = d.sel || null;
  let selKt = 0, selTxt = "---", selCol = C.m;
  if (sel) {
    selCol = C.c;
    if (sel.spd) {
      if (sel.mach) { const m = sel.spd < 5 ? sel.spd : sel.spd / 100; selTxt = "M" + m.toFixed(2).slice(1); selKt = d.mach > 0.1 ? m * d.ias / d.mach : 0; }
      else { selKt = sel.spd; selTxt = String(Math.round(sel.spd)); }
    }
  } else if (b.sel) { selKt = b.sel; selTxt = String(Math.round(b.sel)); }
  if (selKt) { const yy = clamp(sy(selKt), ty + fs * 0.5, ty + th - fs * 0.5); x.fillStyle = selCol; x.beginPath(); x.moveTo(tx + spdW, yy); x.lineTo(tx + spdW - fs * 0.55, yy - fs * 0.45); x.lineTo(tx + spdW - fs * 0.55, yy + fs * 0.45); x.fill(); }
  // trend
  if (Math.abs(d.iasTrend) > 1) { x.strokeStyle = C.g; x.lineWidth = 2; const ye = sy(d.ias + d.iasTrend); x.beginPath(); x.moveTo(tx + spdW - fs * 0.1, tcy); x.lineTo(tx + spdW - fs * 0.1, ye); x.stroke(); }
  x.restore();
  // speed box
  const lowSpd = d.ias < d.vss + 2 && d.vss > 30;
  x.fillStyle = "#000"; x.strokeStyle = lowSpd ? C.r : C.w; x.lineWidth = 1.5;
  x.beginPath(); x.moveTo(tx + 2, tcy - fs * 0.85); x.lineTo(tx + spdW - fs * 0.6, tcy - fs * 0.85); x.lineTo(tx + spdW - 1, tcy); x.lineTo(tx + spdW - fs * 0.6, tcy + fs * 0.85); x.lineTo(tx + 2, tcy + fs * 0.85); x.closePath(); x.fill(); x.stroke();
  txt(x, String(Math.max(0, Math.round(d.ias))), tx + spdW - fs * 0.8, tcy, lowSpd ? C.r : C.w, fs * 1.3, "right", 700);
  // selected speed / mach
  txt(x, selTxt, tx + spdW / 2, fmaH / 2, selCol, fs * 0.95, "center", 700);
  // ---- altitude tape
  const ax = W - altW - vsiW, fpp = th / 900; // 900 ft visible
  const ay = (a) => tcy - (a - d.baroAlt) * fpp;
  x.save(); x.beginPath(); x.rect(ax, ty, altW, th); x.clip();
  x.fillStyle = C.tape; x.fillRect(ax, ty, altW, th);
  // ground band
  const yg = ay(d.fieldElev); if (yg < ty + th) { x.fillStyle = "#6b4a1f"; x.fillRect(ax, yg, altW, ty + th - yg); x.strokeStyle = C.a; x.lineWidth = 2; x.beginPath(); x.moveTo(ax, yg); x.lineTo(ax + altW, yg); x.stroke(); }
  x.strokeStyle = C.w; x.lineWidth = 1.2;
  for (let a = Math.floor((d.baroAlt - 500) / 100) * 100; a <= d.baroAlt + 500; a += 100) {
    const yy = ay(a); x.beginPath(); x.moveTo(ax, yy); x.lineTo(ax + fs * (a % 500 === 0 ? 0.9 : 0.5), yy); x.stroke();
    if (a % 200 === 0) txt(x, String(a), ax + altW - fs * 0.3, yy, C.w, fs * 0.9, "right");
  }
  // minimums bug
  { const yy = ay(d.mins); x.strokeStyle = C.c; x.lineWidth = 2.5; x.beginPath(); x.moveTo(ax, yy); x.lineTo(ax + altW * 0.5, yy); x.stroke(); }
  // selected altitude
  if (d.selAlt) {
    const yy = clamp(ay(d.selAlt), ty + fs * 0.6, ty + th - fs * 0.6);
    x.fillStyle = C.c; x.fillRect(ax, yy - fs * 0.6, fs * 0.75, fs * 1.2);
    x.fillStyle = C.tape; x.fillRect(ax, yy - fs * 0.32, fs * 0.45, fs * 0.64);
    x.strokeStyle = C.c; x.lineWidth = 1.5; x.beginPath(); x.moveTo(ax + fs * 0.75, yy); x.lineTo(ax + altW * 0.3, yy); x.stroke();
  }
  x.restore();
  x.fillStyle = "#000"; x.strokeStyle = C.w; x.lineWidth = 1.5;
  x.beginPath(); x.moveTo(ax - fs * 0.5, tcy); x.lineTo(ax + fs * 0.2, tcy - fs * 0.85); x.lineTo(ax + altW - 1, tcy - fs * 0.85); x.lineTo(ax + altW - 1, tcy + fs * 0.85); x.lineTo(ax + fs * 0.2, tcy + fs * 0.85); x.closePath(); x.fill(); x.stroke();
  const alt20 = Math.round(d.baroAlt / 20) * 20;
  txt(x, String(alt20), ax + altW - fs * 0.3, tcy, C.w, fs * 1.25, "right", 700);
  txt(x, d.selAlt ? String(d.selAlt) : "", ax + altW / 2, fmaH / 2, C.c, fs * 0.95, "center", 700);
  if (d.sel && d.selAlt) { // altitude alerter: flashing amber 1000..200 ft while closing, steady box once captured
    const df = Math.abs(d.selAlt - d.baroAlt), closing = d.vs * (d.selAlt - d.baroAlt) > 0 && Math.abs(d.vs) > 100;
    if (df <= 200) { x.strokeStyle = C.c; x.lineWidth = 1.5; x.strokeRect(ax + 2.5, 2.5, altW - 5, fmaH - 5); }
    else if (df < 1000 && closing && d.blink !== false) { x.strokeStyle = C.a; x.lineWidth = 2.5; x.strokeRect(ax + 2.5, 2.5, altW - 5, fmaH - 5); }
  }
  // ---- VSI
  const vx = W - vsiW, vh = th * 0.8, vy = tcy;
  x.fillStyle = "#1a1f24"; x.fillRect(vx + 2, vy - vh / 2, vsiW - 3, vh);
  const vsY = (v) => { const s = Math.sign(v), a = Math.min(Math.abs(v), 4000); return vy - s * (a <= 1000 ? (a / 1000) * vh * 0.3 : vh * 0.3 + ((a - 1000) / 3000) * vh * 0.18); };
  x.strokeStyle = C.dim; x.lineWidth = 1;
  for (const v of [-2000, -1000, -500, 500, 1000, 2000]) { const yy = vsY(v); x.beginPath(); x.moveTo(vx + 3, yy); x.lineTo(vx + 3 + fs * 0.4, yy); x.stroke(); if (Math.abs(v) >= 1000) txt(x, String(Math.abs(v) / 1000), vx + vsiW * 0.62, yy, C.dim, fs * 0.7); }
  x.strokeStyle = C.g; x.lineWidth = 2.5; x.beginPath(); x.moveTo(vx + vsiW, vy); x.lineTo(vx + 3, vsY(d.vs)); x.stroke();
  if (d.vsSel !== undefined && d.vsSel !== null) { const yy = vsY(d.vsSel); x.fillStyle = C.c; x.beginPath(); x.moveTo(vx + 2, yy); x.lineTo(vx + 2 + fs * 0.65, yy - fs * 0.4); x.lineTo(vx + 2 + fs * 0.65, yy + fs * 0.4); x.fill(); }
  if (Math.abs(d.vs) > 400) txt(x, String(Math.round(d.vs / 50) * 50), vx + vsiW / 2, d.vs > 0 ? vy - vh / 2 - fs * 0.6 : vy + vh / 2 + fs * 0.6, d.vs < -1400 && d.ra < 2500 ? C.a : C.g, fs * 0.75, "center", 700);
  // ---- heading tape
  const hy0 = H - botH + 1, hh = botH - 2, hpp = adiW / 50;
  if (!noTape) {
  x.save(); x.beginPath(); x.rect(adiX, hy0, adiW, hh); x.clip();
  x.fillStyle = "#14191e"; x.fillRect(adiX, hy0, adiW, hh);
  x.strokeStyle = C.w; x.lineWidth = 1.1;
  for (let h = Math.floor((d.hdg - 30) / 5) * 5; h <= d.hdg + 30; h += 5) {
    const px = cx + angD(h, d.hdg) * hpp; x.beginPath(); x.moveTo(px, hy0); x.lineTo(px, hy0 + (h % 10 === 0 ? hh * 0.3 : hh * 0.18)); x.stroke();
    if (h % 10 === 0) { const hn = ((h % 360) + 360) % 360; txt(x, String(hn / 10 | 0 || 36).padStart(2, "0"), px, hy0 + hh * 0.68, C.w, fs * 0.8); }
  }
  { const px = cx + angD(d.crs, d.hdg) * hpp; x.fillStyle = C.m; x.fillRect(px - 1.5, hy0, 3, hh * 0.45); }
  if (d.hdgBug !== undefined && d.hdgBug !== null) { // heading bug: cyan notch pinned to the tape edge when off scale
    const px = cx + clamp(angD(d.hdgBug, d.hdg), -24, 24) * hpp, bw = fs * 0.5;
    x.fillStyle = C.c; x.beginPath(); x.moveTo(px - bw, hy0); x.lineTo(px + bw, hy0); x.lineTo(px + bw, hy0 + hh * 0.34); x.lineTo(px + bw * 0.4, hy0 + hh * 0.34); x.lineTo(px, hy0 + hh * 0.2); x.lineTo(px - bw * 0.4, hy0 + hh * 0.34); x.lineTo(px - bw, hy0 + hh * 0.34); x.closePath(); x.fill();
  }
  { const px = cx + clamp(angD(d.trk, d.hdg), -24, 24) * hpp; x.fillStyle = C.g; diamond(x, px, hy0 + hh * 0.2, fs * 0.3); }
  x.restore();
  x.fillStyle = "#000"; x.strokeStyle = C.w; x.lineWidth = 1.3; x.fillRect(cx - fs * 1.4, hy0, fs * 2.8, hh * 0.62); x.strokeRect(cx - fs * 1.4, hy0, fs * 2.8, hh * 0.62);
  txt(x, String(Math.round(d.hdg) % 360 || 360).padStart(3, "0"), cx, hy0 + hh * 0.33, C.w, fs * 0.95, "center", 700);
  if (d.hdgBug !== undefined && d.hdgBug !== null) txt(x, "HDG " + String(Math.round(d.hdgBug) % 360 || 360).padStart(3, "0"), adiX + adiW - fs * 0.3, hy0 + hh * 0.8, C.c, fs * 0.8, "right", 700);
  }
  txt(x, d.mach > 0.4 ? "M." + Math.round(d.mach * 1000).toString().padStart(3, "0") : d.ils && d.ils.valid ? d.ils.dme.toFixed(1) + " NM" : "", spdW / 2, hy0 + hh / 2, d.mach > 0.4 ? C.w : C.g, fs * 0.8);
  if (d.baro !== undefined || d.baroStd !== undefined) {
    txt(x, "MIN " + d.mins, ax + altW * 0.28, hy0 + hh / 2, C.c, fs * 0.7);
    const bs = d.baroStd, bt = bs ? "STD" : (d.baro !== undefined ? d.baro.toFixed(2) + " IN" : "");
    txt(x, bt, ax + altW * 0.74, hy0 + hh / 2, bs ? C.a : C.c, fs * 0.8, "center", 700);
  } else txt(x, "MIN " + d.mins, W - vsiW - altW / 2, hy0 + hh / 2, C.c, fs * 0.8);
  // ---- FMA
  x.fillStyle = "#000"; x.fillRect(adiX, 0, adiW, fmaH);
  x.strokeStyle = C.line; x.lineWidth = 1; x.strokeRect(adiX + 0.5, 0.5, adiW - 1, fmaH - 1);
  const f = d.fma || {};
  if (f.ap !== undefined || f.latArmed !== undefined || f.vertArmed !== undefined || f.apWarn !== undefined || f.yd !== undefined) {
    // proper FMA: A/T | lateral (active green / armed white) | vertical | AP status
    const cw = [0.17, 0.30, 0.34, 0.19];
    let px = adiX; const cells = [];
    for (const w of cw) { cells.push([px, w * adiW]); px += w * adiW; }
    x.strokeStyle = C.line; x.lineWidth = 1;
    for (let i = 1; i < 4; i++) { x.beginPath(); x.moveTo(cells[i][0] + 0.5, 3); x.lineTo(cells[i][0] + 0.5, fmaH - 3); x.stroke(); }
    const two = (c, act, actCol, arm) => {
      const mx = c[0] + c[1] / 2;
      if (arm) { txt(x, act || "", mx, fmaH * 0.34, actCol, fs * 0.85, "center", 700); txt(x, arm, mx, fmaH * 0.78, C.w, fs * 0.6, "center", 700); }
      else txt(x, act || "", mx, fmaH / 2, actCol, fs * 0.9, "center", 700);
    };
    two(cells[0], f.at, f.atColor || C.g, "");
    two(cells[1], f.lat, C.g, f.latArmed);
    two(cells[2], f.vert, C.g, f.vertArmed);
    const ac = cells[3], amx = ac[0] + ac[1] / 2;
    if (f.apWarn > 0) {
      const on = d.blink !== false;
      if (on) { x.fillStyle = C.r; x.fillRect(ac[0] + 3, 3, ac[1] - 6, fmaH * 0.5); txt(x, "AP", amx, fmaH * 0.28, "#000", fs * 0.85, "center", 700); }
    } else if (f.ap) txt(x, "AP", amx, fmaH * 0.3, C.g, fs * 0.9, "center", 700);
    if (f.yd) txt(x, "YD", amx, fmaH * 0.76, f.ap ? C.g : C.w, fs * 0.6, "center", 700);
  } else {
  txt(x, f.at || "", adiX + adiW * 0.17, fmaH / 2, f.atColor || C.g, fs * 0.9, "center", 700);
  txt(x, f.lat || "", adiX + adiW * 0.47, fmaH / 2, C.g, fs * 0.9, "center", 700);
  txt(x, f.vert || "", adiX + adiW * 0.8, fmaH / 2, C.g, fs * 0.9, "center", 700);
  }
  if (d.ils && d.ils.valid) txt(x, "ILS 28L", adiX + fs * 0.4, adiY + fs * 0.75, C.g, fs * 0.75, "left", 700);
  x.restore();
}
// ---------------- HSI (compass rose under the PFD on the large-format displays) ----------------
function hsi(x, X, Y, W, H, d) {
  x.save(); x.translate(X, Y);
  x.fillStyle = C.bg; x.fillRect(0, 0, W, H);
  x.beginPath(); x.rect(0, 0, W, H); x.clip();
  const fs = clamp(H / 9, 8, 14), r = Math.min(W * 0.4, H * 1.05), cx = W / 2, cy = fs * 1.9 + r;
  const rot = (deg) => ((deg - d.hdg) * Math.PI) / 180;
  // rose
  x.strokeStyle = C.w; x.lineWidth = 1.2; x.beginPath(); x.arc(cx, cy, r, 0, Math.PI * 2); x.stroke();
  for (let h = 0; h < 360; h += 5) {
    const a = rot(h) - Math.PI / 2, l = h % 10 === 0 ? fs * 0.7 : fs * 0.4;
    x.beginPath(); x.moveTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r); x.lineTo(cx + Math.cos(a) * (r - l), cy + Math.sin(a) * (r - l)); x.stroke();
    if (h % 30 === 0) {
      const t = h === 0 ? "N" : h === 90 ? "E" : h === 180 ? "S" : h === 270 ? "W" : String(h / 10);
      x.save(); x.translate(cx + Math.cos(a) * (r - fs * 1.5), cy + Math.sin(a) * (r - fs * 1.5)); x.rotate(rot(h));
      txt(x, t, 0, 0, C.w, fs * 0.95, "center", 700); x.restore();
    }
  }
  // heading bug
  const hb = d.hdgBug !== undefined && d.hdgBug !== null ? d.hdgBug : d.nd && d.nd.hdgBug;
  if (hb !== undefined && hb !== null) {
    const a = rot(hb) - Math.PI / 2, bw = fs * 0.55;
    x.save(); x.translate(cx + Math.cos(a) * r, cy + Math.sin(a) * r); x.rotate(a + Math.PI / 2);
    x.fillStyle = C.c; x.beginPath(); x.moveTo(-bw, -fs * 0.15); x.lineTo(-bw * 0.4, -fs * 0.15); x.lineTo(0, fs * 0.45); x.lineTo(bw * 0.4, -fs * 0.15); x.lineTo(bw, -fs * 0.15); x.lineTo(bw, -fs * 0.75); x.lineTo(-bw, -fs * 0.75); x.closePath(); x.fill();
    x.restore();
    txt(x, "HDG " + String(Math.round(hb) % 360 || 360).padStart(3, "0"), fs * 0.4, fs * 3.0, C.c, fs * 0.8, "left", 700);
  }
  // track diamond
  { const a = rot(d.trk) - Math.PI / 2; x.fillStyle = C.g; diamond(x, cx + Math.cos(a) * (r - fs * 0.25), cy + Math.sin(a) * (r - fs * 0.25), fs * 0.32); }
  // course pointer with deviation bar (localizer)
  x.save(); x.translate(cx, cy); x.rotate(rot(d.crs));
  const pr = r * 0.62, dot = r * 0.13;
  x.strokeStyle = C.m; x.fillStyle = C.m; x.lineWidth = 3;
  x.beginPath(); x.moveTo(0, -r + fs * 0.9); x.lineTo(0, -pr * 0.55); x.moveTo(0, pr * 0.55); x.lineTo(0, r - fs * 0.9); x.stroke();
  x.beginPath(); x.moveTo(0, -r + fs * 0.9); x.lineTo(-fs * 0.45, -r + fs * 1.7); x.lineTo(fs * 0.45, -r + fs * 1.7); x.closePath(); x.fill();
  x.strokeStyle = C.w; x.lineWidth = 1.2;
  for (const k of [-2, -1, 1, 2]) { x.beginPath(); x.arc(k * dot, 0, fs * 0.2, 0, 7); x.stroke(); }
  if (d.ils && d.ils.valid) { const dv = clamp(d.ils.loc, -2.5, 2.5) * dot; x.strokeStyle = C.m; x.lineWidth = 3; x.beginPath(); x.moveTo(dv, -pr * 0.5); x.lineTo(dv, pr * 0.5); x.stroke(); }
  x.restore();
  // aircraft symbol and lubber line
  x.strokeStyle = C.w; x.lineWidth = 2;
  x.beginPath(); x.moveTo(cx, cy - fs * 0.9); x.lineTo(cx, cy + fs * 0.9); x.moveTo(cx - fs * 0.8, cy - fs * 0.1); x.lineTo(cx + fs * 0.8, cy - fs * 0.1); x.stroke();
  x.fillStyle = C.w; x.beginPath(); x.moveTo(cx, cy - r + 1); x.lineTo(cx - fs * 0.4, cy - r - fs * 0.55); x.lineTo(cx + fs * 0.4, cy - r - fs * 0.55); x.closePath(); x.fill();
  // heading readout and side data
  x.fillStyle = "#000"; x.strokeStyle = C.w; x.lineWidth = 1.2;
  x.fillRect(cx - fs * 1.6, 1, fs * 3.2, fs * 1.3); x.strokeRect(cx - fs * 1.6, 1, fs * 3.2, fs * 1.3);
  txt(x, String(Math.round(d.hdg) % 360 || 360).padStart(3, "0"), cx, 1 + fs * 0.68, C.w, fs * 1.0, "center", 700);
  txt(x, "CRS " + String(d.crs).padStart(3, "0"), fs * 0.4, fs * 0.8, C.m, fs * 0.8, "left", 700);
  txt(x, d.ils && d.ils.valid ? "ILS1  IGWQ" : "ILS1", fs * 0.4, fs * 1.9, C.g, fs * 0.75, "left");
  txt(x, d.ils && d.ils.valid ? d.ils.dme.toFixed(1) + " NM" : "---", W - fs * 0.4, fs * 0.8, C.w, fs * 0.8, "right");
  txt(x, "TRK " + String(Math.round(d.trk) % 360).padStart(3, "0"), W - fs * 0.4, fs * 1.9, C.g, fs * 0.75, "right");
  x.restore();
}
const angD = (a, b) => ((a - b + 540) % 360) - 180;
function diamond(x, px, py, s) { x.beginPath(); x.moveTo(px, py - s); x.lineTo(px + s, py); x.lineTo(px, py + s); x.lineTo(px - s, py); x.closePath(); x.fill(); }

// ---------------- ND (map + VSD) ----------------
// One canvas pixel per raster cell; recoloured only when the aircraft has climbed or descended 100 ft.
const NDT = { c: null, alt: null, ver: -1 };
function ndTerrain(R, altFt) {
  const key = altFt === null ? null : Math.round(altFt / 100);
  if (NDT.c && NDT.alt === key && NDT.ver === R.ver) return NDT.c;
  if (!NDT.c) { NDT.c = document.createElement("canvas"); NDT.c.width = NDT.c.height = R.n; }
  const g = NDT.c.getContext("2d"), im = g.createImageData(R.n, R.n), p = im.data;
  for (let k = 0; k < R.n * R.n; k++) {
    const h = R.h[k], q = k * 4; let c;
    if (h < -50) c = [10, 31, 60];
    else if (key === null || h * 3.281 < 400) c = [18, 26, 13];   // like EGPWS: ground near field elevation is not painted
    else {
      const rel = h * 3.281 - altFt;
      c = rel > 0 ? [190, 40, 30] : rel > -500 ? [200, 175, 40] : rel > -2000 ? [55, 135, 45] : [18 + Math.min(1, (h * 3.281) / 2000) * 14, 30 + Math.min(1, (h * 3.281) / 2000) * 22, 14];
    }
    p[q] = c[0]; p[q + 1] = c[1]; p[q + 2] = c[2]; p[q + 3] = 255;
  }
  g.putImageData(im, 0, 0);
  NDT.alt = key; NDT.ver = R.ver;
  return NDT.c;
}
function nd(x, X, Y, W, H, d, geo) {
  x.save(); x.translate(X, Y);
  x.fillStyle = C.bg; x.fillRect(0, 0, W, H);
  const fs = clamp(H / 22, 8.5, 16);
  const vsdH = H * 0.3, mapH = H - vsdH;
  // map
  x.save(); x.beginPath(); x.rect(0, 0, W, mapH); x.clip();
  const cx = W / 2, cy = mapH * 0.78, rangeNm = d.range, ppm = (mapH * 0.7) / (rangeNm * 1852);
  const hd = (d.hdgTrue * Math.PI) / 180;
  const P = (wx, wz) => { const dx = wx - d.x, dz = wz - d.z; // rotate so heading is up
    const e = dx, n = -dz; const rx = e * Math.cos(hd) - n * Math.sin(hd), ry = e * Math.sin(hd) + n * Math.cos(hd);
    return [cx + rx * ppm, cy - ry * ppm]; };
  const poly = (pts, close) => { x.beginPath(); pts.forEach((p, i) => { const q = P(p[0], p[1]); i ? x.lineTo(q[0], q[1]) : x.moveTo(q[0], q[1]); }); if (close) x.closePath(); };
  // terrain and water from the elevation raster, coloured relative to the aircraft (EGPWS style)
  const mapOn = d.map !== false;
  const R = mapOn && geo.WORLD.ndRaster && geo.WORLD.ndRaster();
  if (R) {
    const img = ndTerrain(R, geo.terrain ? d.altAfe : null);
    x.save(); x.imageSmoothingEnabled = true;
    x.transform(ppm * Math.cos(hd), -ppm * Math.sin(hd), ppm * Math.sin(hd), ppm * Math.cos(hd), cx, cy);
    x.drawImage(img, R.x0 - d.x - R.st / 2, R.z0 - d.z - R.st / 2, R.n * R.st, R.n * R.st);
    x.restore();
  }
  // range arcs
  x.strokeStyle = "rgba(255,255,255,0.35)"; x.setLineDash([3, 4]);
  for (const k of [0.5, 1]) { x.beginPath(); x.arc(cx, cy, mapH * 0.7 * k, Math.PI * 1.1, Math.PI * 1.9); x.stroke(); }
  x.setLineDash([]);
  txt(x, String(rangeNm / 2), cx - mapH * 0.35 * Math.cos(0.3) - 6, cy - mapH * 0.35 * Math.sin(0.5), C.w, fs * 0.75);
  if (mapOn) {
  // extended centreline
  const thr = geo.WORLD.rw(0, 0), far = geo.WORLD.rw(-12 * 1852, 0);
  x.strokeStyle = C.m; x.setLineDash([8, 6]); x.lineWidth = 1.5; poly([far, thr]); x.stroke(); x.setLineDash([]);
  for (let nm = 2; nm <= 10; nm += 2) { const p = P(...geo.WORLD.rw(-nm * 1852, 0)); x.fillStyle = C.m; x.fillRect(p[0] - 2, p[1] - 2, 4, 4); }
  const faf = P(...geo.WORLD.rw(-5.4 * 1852, 0)); x.strokeStyle = C.w; x.lineWidth = 1.5; x.beginPath(); x.moveTo(faf[0], faf[1] - 6); x.lineTo(faf[0] + 6, faf[1] + 4); x.lineTo(faf[0] - 6, faf[1] + 4); x.closePath(); x.stroke();
  txt(x, "FAF", faf[0] + 9, faf[1], C.w, fs * 0.7, "left");
  // runways
  x.strokeStyle = C.w; x.lineWidth = 3;
  for (const r of geo.WORLD.RUNWAYS) {
    const a = r.dir === "a" ? geo.WORLD.rw(r.a, r.l) : geo.WORLD.rw(r.a, r.l), b = r.dir === "a" ? geo.WORLD.rw(r.a + r.len, r.l) : geo.WORLD.rw(r.a, r.l + r.len);
    poly([a, b]); x.stroke();
  }
  }
  // heading bug on the outer range arc
  if (d.hdgBug !== undefined && d.hdgBug !== null) {
    const rel = clamp(angD(d.hdgBug, d.hdgMag), -72, 72) * Math.PI / 180, Ro = mapH * 0.7, bw = fs * 0.55;
    x.save(); x.translate(cx + Math.sin(rel) * Ro, cy - Math.cos(rel) * Ro); x.rotate(rel);
    x.strokeStyle = C.c; x.lineWidth = 1; x.setLineDash([4, 5]); x.beginPath(); x.moveTo(0, 0); x.lineTo(0, Ro); x.stroke(); x.setLineDash([]);
    x.fillStyle = C.c; x.beginPath(); x.moveTo(-bw, -fs * 0.7); x.lineTo(bw, -fs * 0.7); x.lineTo(bw, fs * 0.1); x.lineTo(bw * 0.4, fs * 0.1); x.lineTo(0, -fs * 0.25); x.lineTo(-bw * 0.4, fs * 0.1); x.lineTo(-bw, fs * 0.1); x.closePath(); x.fill();
    x.restore();
  }
  // track line
  const tr = ((d.trkTrue - d.hdgTrue) * Math.PI) / 180;
  x.strokeStyle = C.g; x.lineWidth = 1.2; x.beginPath(); x.moveTo(cx, cy); x.lineTo(cx + Math.sin(tr) * mapH, cy - Math.cos(tr) * mapH); x.stroke();
  x.restore();
  // own ship
  x.strokeStyle = C.w; x.lineWidth = 2;
  x.beginPath(); x.moveTo(cx, cy - fs); x.lineTo(cx, cy + fs * 0.9); x.moveTo(cx - fs * 0.9, cy - fs * 0.1); x.lineTo(cx + fs * 0.9, cy - fs * 0.1); x.moveTo(cx - fs * 0.4, cy + fs * 0.8); x.lineTo(cx + fs * 0.4, cy + fs * 0.8); x.stroke();
  // header
  txt(x, "GS " + Math.round(d.gs) + "  TAS " + Math.round(d.tas), fs * 0.4, fs * 0.8, C.w, fs * 0.8, "left");
  txt(x, String(Math.round(d.windDir)).padStart(3, "0") + "°/" + Math.round(d.windSpd), fs * 0.4, fs * 1.9, C.w, fs * 0.8, "left");
  if (d.windSpd > 1) { // wind arrow relative to heading
    const wa = ((d.windDir + 180 - d.hdgMag) * Math.PI) / 180, ax = fs * 1.1, ay = fs * 3.6;
    x.save(); x.translate(ax, ay); x.rotate(wa); x.strokeStyle = C.w; x.lineWidth = 1.6; x.beginPath(); x.moveTo(0, -fs * 0.8); x.lineTo(0, fs * 0.8); x.lineTo(-fs * 0.35, fs * 0.35); x.moveTo(0, fs * 0.8); x.lineTo(fs * 0.35, fs * 0.35); x.stroke(); x.restore();
  }
  txt(x, "RW28L  " + d.distThr.toFixed(1) + " NM", W - fs * 0.4, fs * 0.8, C.m, fs * 0.8, "right");
  txt(x, "RNG " + rangeNm, W - fs * 0.4, fs * 1.9, C.c, fs * 0.8, "right");
  if (!mapOn) txt(x, "MAP OFF", W - fs * 0.4, fs * 3.0, C.dim, fs * 0.75, "right", 700);
  // ---- VSD
  x.translate(0, mapH);
  x.fillStyle = "#0f1318"; x.fillRect(0, 0, W, vsdH);
  x.strokeStyle = C.line; x.strokeRect(0.5, 0.5, W - 1, vsdH - 1);
  const maxD = Math.max(2, Math.min(12, Math.ceil(d.distThr + 1))), maxA = Math.max(800, Math.ceil(((maxD * 318) + 600) / 500) * 500);
  const vx = (nm) => fs * 2.2 + (1 - nm / maxD) * (W - fs * 3), vy = (ft) => vsdH - fs * 0.8 - (ft / maxA) * (vsdH - fs * 1.8);
  x.strokeStyle = C.m; x.setLineDash([6, 4]); x.lineWidth = 1.5; x.beginPath(); x.moveTo(vx(maxD), vy(maxD * 318.4 + 50)); x.lineTo(vx(0), vy(50)); x.stroke(); x.setLineDash([]);
  x.fillStyle = "#4b3a22"; x.fillRect(0, vy(10), W, vsdH);
  x.fillStyle = C.w; x.fillRect(vx(0), vy(10) - 2, Math.max(4, (W - fs * 3) / maxD * 1.87), 3);
  for (let nm = 0; nm <= maxD; nm += maxD > 6 ? 2 : 1) txt(x, String(nm), vx(nm), vsdH - fs * 0.35, C.dim, fs * 0.65);
  txt(x, String(maxA), fs * 0.2, vy(maxA) + fs * 0.4, C.dim, fs * 0.65, "left");
  // own path history
  if (d.hist && d.hist.length > 1) { x.strokeStyle = "rgba(62,240,122,0.6)"; x.lineWidth = 1.5; x.beginPath(); d.hist.forEach((p, i) => { const px = vx(p[0]), py = vy(p[1]); i ? x.lineTo(px, py) : x.moveTo(px, py); }); x.stroke(); }
  const ox = vx(clamp(d.distThr, 0, maxD)), oy = vy(d.altAfe);
  x.fillStyle = C.w; x.beginPath(); x.moveTo(ox + fs * 0.6, oy); x.lineTo(ox - fs * 0.5, oy - fs * 0.4); x.lineTo(ox - fs * 0.5, oy + fs * 0.4); x.fill();
  x.restore();
}

// ---------------- EICAS ----------------
function eicas(x, X, Y, W, H, d) {
  x.save(); x.translate(X, Y);
  x.fillStyle = C.bg; x.fillRect(0, 0, W, H);
  const fs = clamp(H / 19, 8.5, 15);
  const r = Math.min(W * 0.15, H * 0.15);
  const gy = r + fs * 0.5;
  for (let i = 0; i < 2; i++) {
    const cx = W * (i ? 0.66 : 0.26);
    const a0 = Math.PI * 0.8, a1 = Math.PI * 2.2, ang = (n) => a0 + (clamp(n, 0, 110) / 110) * (a1 - a0);
    x.strokeStyle = C.w; x.lineWidth = 2; x.beginPath(); x.arc(cx, gy, r, a0, ang(100)); x.stroke();
    x.strokeStyle = C.r; x.beginPath(); x.arc(cx, gy, r, ang(100), ang(104)); x.stroke();
    x.fillStyle = "rgba(255,255,255,0.16)"; x.beginPath(); x.moveTo(cx, gy); x.arc(cx, gy, r - 2, a0, ang(d.n1[i])); x.closePath(); x.fill();
    x.strokeStyle = C.w; x.lineWidth = 2.2; x.beginPath(); x.moveTo(cx, gy); x.lineTo(cx + Math.cos(ang(d.n1[i])) * r, gy + Math.sin(ang(d.n1[i])) * r); x.stroke();
    const ac = ang(d.n1cmd[i]); x.fillStyle = C.c; x.beginPath(); x.arc(cx + Math.cos(ac) * (r + 3.5), gy + Math.sin(ac) * (r + 3.5), 2.6, 0, 7); x.fill();
    txt(x, d.n1[i].toFixed(1), cx + r * 1.05, gy + r * 0.62, C.g, fs * 0.95, "right", 700);
    if (d.rev[i] > 0.05) txt(x, "REV", cx, gy - r * 0.35, d.rev[i] > 0.9 ? C.g : C.a, fs * 0.8, "center", 700);
  }
  txt(x, "N1", W * 0.92, gy, C.dim, fs * 0.8);
  const yF = gy + r + fs * 0.9;
  txt(x, "FF", W * 0.04, yF, C.dim, fs * 0.72, "left");
  txt(x, String(Math.round(d.ff[0] / 10) * 10), W * 0.26, yF, C.g, fs * 0.85, "center", 700);
  txt(x, String(Math.round(d.ff[1] / 10) * 10), W * 0.66, yF, C.g, fs * 0.85, "center", 700);
  txt(x, "PPH", W * 0.92, yF, C.dim, fs * 0.72);
  const yU = yF + fs * 1.05;
  txt(x, "FUEL " + Math.round(d.fuel / 10) * 10, W * 0.04, yU, C.g, fs * 0.8, "left", 700);
  txt(x, "GW " + (Math.round(d.gw / 100) / 10).toFixed(1) + "K LB", W * 0.96, yU, C.w, fs * 0.8, "right");
  // config row
  const y2 = yU + fs * 0.75;
  x.strokeStyle = C.line; x.lineWidth = 1; x.beginPath(); x.moveTo(4, y2); x.lineTo(W - 4, y2); x.stroke();
  const fx = fs * 0.5, fw = W * 0.5;
  txt(x, "FLAPS " + d.flapIdxDeg, fx, y2 + fs * 0.75, d.flapMoving ? C.w : C.g, fs * 0.75, "left", 700);
  const fby = y2 + fs * 1.35;
  x.strokeStyle = C.w; x.strokeRect(fx, fby, fw, fs * 0.5);
  x.fillStyle = d.flapMoving ? C.w : C.g; x.fillRect(fx, fby, fw * d.flapDeg / 30, fs * 0.5);
  for (const deg of [6, 16]) { x.fillStyle = C.dim; x.fillRect(fx + fw * deg / 30 - 0.5, fby - 2, 1, fs * 0.5 + 4); }
  const ty2 = fby + fs * 1.35;
  txt(x, "STAB " + (d.trim >= 0 ? "NU " : "ND ") + Math.abs(d.trim * 10).toFixed(1) + (d.autoTrim ? " AUTO" : ""), fx, ty2, C.w, fs * 0.75, "left");
  const tby = ty2 + fs * 0.6;
  x.strokeStyle = C.w; x.strokeRect(fx, tby, fw, fs * 0.42);
  if (d.toBand) { x.fillStyle = "rgba(62,240,122,0.5)"; x.fillRect(fx + fw * (d.toBand[0] + 1) / 2, tby, fw * (d.toBand[1] - d.toBand[0]) / 2, fs * 0.42); }
  x.fillStyle = C.w; x.fillRect(fx + fw * (d.trim + 1) / 2 - 1.5, tby - 2, 3, fs * 0.42 + 4);
  // gear
  const gb = Math.min(fs * 1.9, W * 0.13), gh = fs * 1.05, gx = W * 0.79, gy2 = y2 + fs * 0.4;
  const box = (bx, by) => {
    const down = d.gear > 0.98, up = d.gear < 0.02, trans = !down && !up;
    x.fillStyle = down ? "#0d3d1a" : "#000"; x.strokeStyle = down ? C.g : trans ? C.r : C.w; x.lineWidth = 1.4;
    x.fillRect(bx, by, gb, gh); if (trans) barber(x, bx, by, gb, gh, "#a02424"); x.strokeRect(bx, by, gb, gh);
    if (!trans) txt(x, down ? "DN" : "UP", bx + gb / 2, by + gh / 2 + 0.5, down ? C.g : C.w, fs * 0.75, "center", 700);
  };
  box(gx - gb / 2, gy2); box(gx - gb * 1.1, gy2 + gh + 3); box(gx + gb * 0.1, gy2 + gh + 3);
  const sp = d.gsp > 0.05 ? ["GND SPLR", C.g] : d.sb > 0.05 ? ["SPD BRK " + Math.round(d.sb * 100) + "%", d.sbWarn ? C.a : C.c] : [d.gsArmed ? "SPLR ARMED" : "SPLR RET", d.gsArmed ? C.c : C.w];
  txt(x, sp[0], gx, tby + fs * 0.2, sp[1], fs * 0.75, "center", 700);
  // CAS
  const y4 = tby + fs * 1.0;
  x.strokeStyle = C.line; x.beginPath(); x.moveTo(4, y4); x.lineTo(W - 4, y4); x.stroke();
  const msgs = d.cas || [], lh = fs * 1.05, rows = Math.max(1, Math.floor((H - y4 - 2) / lh)), cols = msgs.length > rows ? 2 : 1;
  msgs.slice(0, rows * cols).forEach((m, i) => {
    const c = Math.floor(i / rows), rI = i % rows;
    txt(x, m.t, fs * 0.5 + c * W * 0.5, y4 + lh * (rI + 0.6), m.c === "r" ? C.r : m.c === "a" ? C.a : m.c === "c" ? C.c : m.c === "g" ? C.g : C.w, fs * (cols > 1 ? 0.72 : 0.82), "left", 700);
  });
  x.restore();
}

// ---------------- hydraulic synoptic (centre display) ----------------
function syn(x, X, Y, W, H, d) {
  x.save(); x.translate(X, Y);
  x.fillStyle = C.bg; x.fillRect(0, 0, W, H);
  const fs = clamp(H / 24, 8, 13), on = (p) => p > 2400;
  txt(x, "HYDRAULIC", W / 2, fs * 0.9, C.w, fs * 1.05, "center", 700);
  const p1 = d.n1[0] > 20 ? 3000 : Math.round(d.n1[0] * 100), p2 = d.n1[1] > 20 ? 3000 : Math.round(d.n1[1] * 100), p3 = 3000;
  const sys = [["1", p1, ["EDP 1A", "ACMP 1B"], 82], ["2", p2, ["EDP 2A", "ACMP 2B"], 80], ["3", p3, ["ACMP 3A", "ACMP 3B"], 77]];
  const colX = (i) => W * (0.34 + i * 0.25), top = fs * 2.2, bw = W * 0.17;
  const users = [["FLT CTL", [1, 1, 1]], ["SPLR", [1, 1, 0]], ["T/R", [1, 1, 0]], ["GEAR", [0, 0, 1]], ["BRAKES", [0, 1, 1]], ["STEER", [0, 0, 1]]];
  sys.forEach(([n, p, pumps, qty], i) => {
    const cx = colX(i), g = on(p) ? C.g : C.a;
    // reservoir with quantity bar
    x.strokeStyle = C.w; x.lineWidth = 1.3; x.strokeRect(cx - bw / 2, top, bw, fs * 2.6);
    x.fillStyle = "rgba(62,240,122,0.25)"; x.fillRect(cx - bw / 2 + 1, top + fs * 2.6 * (1 - qty / 100), bw - 2, fs * 2.6 * qty / 100 - 1);
    txt(x, "SYS " + n, cx, top + fs * 0.8, C.w, fs * 0.85, "center", 700);
    txt(x, qty + "%", cx, top + fs * 1.85, C.g, fs * 0.85, "center", 700);
    // pumps
    const py = top + fs * 4.2;
    pumps.forEach((t, k) => {
      const px = cx + (k ? 1 : -1) * bw * 0.28, pon = k === 0 ? on(p) : n === "3" || p < 2400;
      x.strokeStyle = pon ? C.g : C.w; x.beginPath(); x.arc(px, py, fs * 0.75, 0, 7); x.stroke();
      if (pon) { x.beginPath(); x.moveTo(px, py - fs * 0.6); x.lineTo(px, py + fs * 0.6); x.stroke(); }
      txt(x, t.split(" ")[1], px, py + fs * 1.4, C.dim, fs * 0.7);
      x.strokeStyle = C.g; x.lineWidth = 2; x.beginPath(); x.moveTo(px, top + fs * 2.6); x.lineTo(px, py - fs * 0.75); x.stroke();
      x.beginPath(); x.moveTo(px, py + fs * 0.75); x.lineTo(px, py + fs * 2.3); x.lineTo(cx, py + fs * 2.3); x.stroke();
    });
    const my = py + fs * 3.4;
    x.fillStyle = "#000"; x.strokeStyle = g; x.lineWidth = 1.3; x.fillRect(cx - bw * 0.42, my - fs * 0.7, bw * 0.84, fs * 1.4); x.strokeRect(cx - bw * 0.42, my - fs * 0.7, bw * 0.84, fs * 1.4);
    txt(x, String(Math.round(p / 50) * 50), cx, my, g, fs * 0.95, "center", 700);
    txt(x, "PSI", cx + bw * 0.55, my, C.dim, fs * 0.6, "left");
    // manifold down to the users it powers
    x.strokeStyle = g; x.lineWidth = 2; x.beginPath(); x.moveTo(cx, py + fs * 2.3); x.lineTo(cx, my - fs * 0.7); x.moveTo(cx, my + fs * 0.7); x.lineTo(cx, my + fs * 1.6); x.stroke();
    const ly0 = my + fs * 1.6, rowH = (H - ly0 - fs * 0.6) / users.length;
    users.forEach(([u, m], j) => {
      if (!m[i]) return;
      const yy = ly0 + rowH * (j + 0.5);
      x.strokeStyle = g; x.lineWidth = 1.6; x.beginPath(); x.moveTo(cx, ly0); x.lineTo(cx, yy); x.lineTo(cx + bw * 0.25, yy); x.stroke();
      x.fillStyle = g; x.fillRect(cx + bw * 0.25, yy - 2, 4, 4);
    });
    if (i === 0) users.forEach(([u], j) => txt(x, u, fs * 0.3, ly0 + rowH * (j + 0.5), C.w, fs * 0.7, "left"));
  });
  x.restore();
}

// ---------------- cockpit LCD painters (native canvas pixels, identity transform) ----------------
const f2 = (v, n, alt) => (typeof v === "number" ? v.toFixed(n) : v === undefined || v === null || v === "" ? (alt || "---") : String(v));

// one glareshield readout (native 256x76): tag on the left, big digits on the right
function fcpRo(x, W, H, tag, text, active) {
  x.save(); x.setTransform(1, 0, 0, 1, 0, 0);
  const sx = W / 256, sy = H / 76;
  x.fillStyle = "#030405"; x.fillRect(0, 0, W, H);
  x.scale(sx, sy);
  const g = x.createLinearGradient(0, 0, 0, 76); g.addColorStop(0, "rgba(255,255,255,0.05)"); g.addColorStop(0.5, "rgba(255,255,255,0)"); x.fillStyle = g; x.fillRect(0, 0, 256, 76);
  x.strokeStyle = "#1c2228"; x.lineWidth = 2; x.strokeRect(1, 1, 254, 74);
  const on = active !== false;
  txt(x, tag, 32, 40, on ? "#9aa3ad" : "#5d6670", 21, "center", 600);
  x.strokeStyle = "#232b32"; x.lineWidth = 1.5; x.beginPath(); x.moveTo(66, 14); x.lineTo(66, 62); x.stroke();
  txt(x, String(text), 158, 41, on ? "#f2f4f5" : "#59626b", 54, "center", 700);
  x.restore();
}

// display-control LCD (192x128)
function dcp(x, W, H, st) {
  st = st || {};
  x.save(); x.setTransform(1, 0, 0, 1, 0, 0); x.scale(W / 192, H / 128);
  x.fillStyle = "#02040a"; x.fillRect(0, 0, 192, 128);
  x.strokeStyle = "#1a2530"; x.lineWidth = 1; x.beginPath(); x.moveTo(96, 6); x.lineTo(96, 86); x.moveTo(6, 56); x.lineTo(186, 56); x.moveTo(6, 90); x.lineTo(186, 90); x.stroke();
  const std = !!st.baroStd, baro = st.baro === undefined ? 29.92 : st.baro;
  txt(x, "BARO", 48, 14, C.c, 15, "center", 600);
  txt(x, std ? "STD" : f2(baro, 2), 48, 40, std ? C.a : C.w, 27, "center", 700);
  txt(x, "MINS", 144, 14, C.c, 15, "center", 600);
  txt(x, st.mins === undefined ? "213" : f2(st.mins, 0), 144, 40, C.w, 27, "center", 700);
  txt(x, "RNG" + (st.half ? " HALF" : ""), 48, 65, C.c, 13, "center", 600);
  txt(x, st.range === undefined ? "10" : String(st.range), 48, 81, C.w, 19, "center", 700);
  txt(x, "MAP", 144, 65, C.c, 13, "center", 600);
  txt(x, st.ndMap === false ? "OFF" : "TERR", 144, 81, st.ndMap === false ? C.dim : C.g, 19, "center", 700);
  txt(x, "NAV SRC", 48, 102, C.dim, 13, "center", 600);
  txt(x, st.navSrc || "NAV", 144, 102, C.g, 20, "center", 700);
  txt(x, st.half ? "HALF" : "FULL", 48, 117, C.w, 14, "center", 600);
  txt(x, st.navSrc === "FMS" ? "FMS" : "VOR/ILS", 144, 117, C.dim, 13, "center", 600);
  x.restore();
}

// radio tuning unit LCD (288x192)
function rmu(x, W, H, st) {
  st = st || {};
  const r = st.radio || {}, page = r.page === 2 ? 2 : 1, line = clamp(r.line | 0, 0, 2);
  x.save(); x.setTransform(1, 0, 0, 1, 0, 0); x.scale(W / 288, H / 192);
  x.fillStyle = "#020302"; x.fillRect(0, 0, 288, 192);
  const row = (i, y, title, a, b, bCol) => {
    const sel = i === line;
    x.strokeStyle = sel ? C.c : "#5d6670"; x.lineWidth = sel ? 3 : 2; x.strokeRect(10, y - 22, 268, 44);
    x.fillStyle = "#020302"; x.fillRect(144 - title.length * 7 - 8, y - 32, title.length * 14 + 16, 18); txt(x, title, 144, y - 23, sel ? C.c : "#cfd6dd", 16, "center", 600);
    if (sel) { x.fillStyle = C.c; x.beginPath(); x.moveTo(1, y - 8); x.lineTo(8, y); x.lineTo(1, y + 8); x.closePath(); x.fill(); }
    txt(x, a, 20, y + 3, C.g, 26, "left", 700);
    if (b !== null) {
      x.strokeStyle = sel ? C.c : "#8a939c"; x.lineWidth = sel ? 2 : 1.5; x.strokeRect(152, y - 14, 120, 32);
      txt(x, b, 266, y + 3, bCol || C.w, 24, "right", 600);
    }
  };
  const com = (c) => [f2(c && c.act, 3), f2(c && c.sby, 3)], nav = (c) => [f2(c && c.act, 2), f2(c && c.sby, 2)];
  const def = { com1: { act: 120.5, sby: 118.85 }, nav1: { act: 109.55, sby: 108.9 }, atc: { code: "2346", mode: "TA/RA" } };
  if (page === 1) {
    const c1 = com(r.com1 || def.com1), n1 = nav(r.nav1 || def.nav1), at = r.atc || def.atc;
    row(0, 38, "VHF 1", c1[0], c1[1]); row(1, 94, "NAV 1", n1[0], n1[1]);
    row(2, 150, "ATC/TCAS", f2(at.code, 0, "----"), f2(at.mode, 0, "STBY"), at.mode === "STBY" || at.mode === "OFF" ? C.a : C.w);
  } else {
    const c2 = com(r.com2 || { act: 118, sby: 118 }), n2 = nav(r.nav2 || { act: 110.3, sby: 110.3 }), ad = r.adf || { act: 350 };
    row(0, 38, "VHF 2", c2[0], c2[1]); row(1, 94, "NAV 2", n2[0], n2[1]);
    row(2, 150, "ADF", f2(ad.act, 1), ad.sby !== undefined ? f2(ad.sby, 1) : "ANT", C.w);
  }
  if (page === 1 && r.atc && r.atc.ident) { x.fillStyle = C.a; x.fillRect(116, 142, 28, 16); txt(x, "ID", 130, 150, "#000", 13, "center", 700); }
  txt(x, "NEXT PAGE", 14, 182, "#cfd6dd", 15, "left", 600);
  txt(x, "PAGE " + page + "/2", 144, 182, C.w, 15, "center", 600);
  if (page === 1) txt(x, "ADF1  " + f2((r.adf || { act: 350 }).act, 1), 280, 182, C.g, 15, "right", 600);
  x.restore();
}

function layout(W, H) {
  const pW = Math.min(H * 1.2, W * 0.4), eW = Math.min(H * 1.25, W * 0.31);
  const nW = W - pW - eW - 8;
  return { pfd: [0, 0, pW, H], nd: [pW + 4, 0, nW, H], eicas: [pW + nW + 8, 0, eW, H] };
}
function draw(x, W, H, d, geo) {
  x.fillStyle = "#1c1f23"; x.fillRect(0, 0, W, H);
  const L = layout(W, H);
  pfd(x, ...L.pfd, d);
  nd(x, ...L.nd, d.nd, geo);
  eicas(x, ...L.eicas, d.eicas);
  return L;
}
root.Panel = { draw, layout, C, pfd, nd, eicas, hsi, syn, fcpRo, dcp, rmu };
})(window);
