/* SFO Tower: UI, input and the game loop. */
(function () {
"use strict";
const $ = (id) => document.getElementById(id);
const F = window.FIELD, SIM = window.SIM, RADIO = window.RADIO, SC = window.SCOPE, PH = window.PHRASES;

// ---------- settings ----------
const DEF = { traffic: "moderate", shift: "30", assist: "1", voice: "library" };
const cfg = Object.assign({}, DEF, JSON.parse(localStorage.getItem("sfoTower.cfg") || "{}"));
const saveCfg = () => localStorage.setItem("sfoTower.cfg", JSON.stringify(cfg));
RADIO.live.key = sessionStorage.getItem("sfoTower.key") || "";
RADIO.live.model = localStorage.getItem("sfoTower.model") || RADIO.live.model;

function syncSeg() {
  document.querySelectorAll("#menu .seg").forEach((seg) => {
    const k = seg.dataset.k;
    seg.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(cfg[k] === b.dataset.v)));
  });
  $("liveBox").hidden = cfg.voice !== "live";
  $("keyIn").value = RADIO.live.key; $("modelIn").value = RADIO.live.model;
  $("libNote").textContent = cfg.voice === "library" && !RADIO.hasLibrary()
    ? "The clip library has not been recorded yet (run bake_voices.mjs). Until then the device voice is used." : "";
}
document.querySelectorAll("#menu .seg").forEach((seg) => seg.addEventListener("click", (e) => {
  const b = e.target.closest("button"); if (!b) return;
  cfg[seg.dataset.k] = b.dataset.v; saveCfg(); syncSeg();
}));
$("keyIn").addEventListener("input", () => { RADIO.live.key = $("keyIn").value.trim(); sessionStorage.setItem("sfoTower.key", RADIO.live.key); });
$("modelIn").addEventListener("change", () => { RADIO.live.model = $("modelIn").value; localStorage.setItem("sfoTower.model", RADIO.live.model); });

// ---------- state ----------
let sel = null, picker = null, warp = 1, paused = true, started = false, lastT = 0, acc = 0, xOpen = false;
const lines = [];

// ---------- loading ----------
Promise.all([fetch("field.json").then((r) => r.json()), fetch("../airport.json").then((r) => r.json()), RADIO.loadLibrary()])
  .then(([field, airport]) => {
    F.init(field);
    SC.init($("scope"), $("brite"), airport);
    syncSeg();
    requestAnimationFrame(frame);
  }).catch((e) => { document.body.insertAdjacentHTML("beforeend", `<div class="overlay"><div class="card">Could not load the airport: ${e.message}</div></div>`); });

// ---------- shift control ----------
function startShift() {
  RADIO.unlock(); RADIO.clear();
  RADIO.mode = cfg.voice === "live" && !RADIO.live.key ? "library" : cfg.voice;
  RADIO.muted = false; $("voiceBtn").classList.toggle("on", RADIO.mode !== "off");
  SIM.radio = RADIO;
  SIM.start({ traffic: cfg.traffic, shift: +cfg.shift, assist: cfg.assist === "1" });
  RADIO.preload(Object.keys(PH.VOCAB).slice(0, 120));
  sel = null; picker = null; lines.length = 0; renderX();
  for (const el of stripEls.values()) el.remove(); stripEls.clear(); started = true; paused = false; warp = 1; $("warpBtn").textContent = "1×";
  $("menu").hidden = true; $("report").hidden = true; $("restartBtn").hidden = true; $("startBtn").textContent = "Start shift";
  $("atis").textContent = SIM.atis;
  SC.fit("field");
  updateSide(true);
}
$("startBtn").addEventListener("click", () => { if (started && paused && !SIM.over) togglePause(); else startShift(); });
$("restartBtn").addEventListener("click", startShift);
$("againBtn").addEventListener("click", startShift);
$("setBtn").addEventListener("click", () => { $("report").hidden = true; $("menu").hidden = false; $("startBtn").textContent = "Start shift"; $("restartBtn").hidden = true; });
$("menuBtn").addEventListener("click", togglePause);
function togglePause() {
  if (!started || SIM.over) return;
  paused = !paused; $("menu").hidden = !paused;
  $("startBtn").textContent = paused ? "Resume shift" : "Start shift";
  $("restartBtn").hidden = !paused;
  if (paused && window.speechSynthesis) speechSynthesis.cancel();
}
$("warpBtn").addEventListener("click", () => { warp = warp === 1 ? 2 : warp === 2 ? 4 : 1; $("warpBtn").textContent = warp + "×"; RADIO.speed = warp; });
$("voiceBtn").addEventListener("click", () => { RADIO.unlock(); RADIO.muted = !RADIO.muted; $("voiceBtn").classList.toggle("on", !RADIO.muted); if (RADIO.muted && window.speechSynthesis) speechSynthesis.cancel(); });
const VIEWS = [["field", "field"], ["terminals", "gates"], ["east", "28 ends"], ["finals", "finals"]];
let viewI = 0;
$("viewBtn").addEventListener("click", () => { viewI = (viewI + 1) % VIEWS.length; SC.fit(VIEWS[viewI][0]); $("viewBtn").textContent = "View: " + VIEWS[viewI][1]; });

// ---------- radio callbacks ----------
RADIO.onLine = (msg, who, ac) => {
  const f = msg.freq === "TWR" ? "TWR" : msg.freq === "GND" ? "GND" : who === "alert" ? "ASDE" : msg.freq;
  lines.push({ who, f, text: msg.display, t: performance.now() });
  if (lines.length > 200) lines.shift();
  renderX();
};
RADIO.onBusy = (msg) => {
  $("fTWR").classList.toggle("tx", !!msg && msg.freq === "TWR");
  $("fGND").classList.toggle("tx", !!msg && msg.freq === "GND");
};
RADIO.onNote = (t) => toast(t, "bad");
function renderX() {
  const n = xOpen ? lines.length : 5, el = $("xcript");
  el.innerHTML = lines.slice(-n).map((l, i, arr) => `<div class="${l.who}${i === arr.length - 1 ? " live" : ""}"><i>${l.f}</i>${esc(l.text)}</div>`).join("") || '<div class="pilot"><i>RADIO</i>Frequency quiet.</div>';
  if (xOpen) el.scrollTop = el.scrollHeight;
}
$("xcript").addEventListener("click", () => { xOpen = !xOpen; $("xcript").classList.toggle("open", xOpen); renderX(); });
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

SIM.onEvent = (e) => {
  if (e.kind === "good") toast(`+${e.pts} ${e.text}`, "good");
  else if (e.kind === "bad") toast(`${e.pts} ${e.text}`, "bad");
  else if (e.kind === "crash") toast(e.text, "crash");
  else toast(e.text, "");
};
let bannerT = 0;
SIM.onAlert = (text) => { const b = $("banner"); b.textContent = "⚠ " + text; b.style.display = "block"; bannerT = performance.now(); };
function toast(text, cls) {
  const d = document.createElement("div"); d.className = cls; d.textContent = text; $("toasts").prepend(d);
  setTimeout(() => { d.style.opacity = "0"; }, 4200); setTimeout(() => d.remove(), 4800);
  while ($("toasts").children.length > 5) $("toasts").lastChild.remove();
}

// ---------- strips ----------
function groupOf(ac) {
  if (ac.gone || ac.crashed) return null;
  if (ac.phase === "parked" && !ac.req) return null;
  if (ac.freq === "DEP") return null;
  if (ac.kind === "arr" && (ac.freq === "TWR" || ac.freq === "APP")) return "arr";
  if (ac.freq === "TWR") return "dep";
  if (ac.freq === "GND") return "gnd";
  return null;
}
// strips are kept as one element per aircraft and updated in place, so a tap is never lost to a re-render
const stripEls = new Map(), secs = {};
function section(key, title) {
  if (secs[key]) return secs[key];
  const h = document.createElement("h4"); h.innerHTML = `<span>${title}</span><span></span>`;
  const box = document.createElement("div");
  $("strips").append(h, box);
  return (secs[key] = { h, box });
}
function updateSide(force) {
  const groups = { arr: [], dep: [], gnd: [] };
  for (const ac of SIM.ac) { const g = groupOf(ac); if (g) groups[g].push(ac); }
  groups.arr.sort((a, b) => (a.phase === "final" ? a.d : -1) - (b.phase === "final" ? b.d : -1));
  const titles = { arr: "TOWER · ARRIVALS", dep: "TOWER · DEPARTURES", gnd: "GROUND" };
  const seen = new Set();
  for (const key of ["arr", "dep", "gnd"]) {
    const sc = section(key, titles[key]);
    sc.h.lastChild.textContent = groups[key].length;
    groups[key].forEach((ac, i) => {
      seen.add(ac.id);
      let el = stripEls.get(ac.id);
      if (!el) {
        el = document.createElement("div"); el.dataset.id = ac.id;
        el.innerHTML = '<span class="cs"></span><span class="ty"></span><span class="st"></span><span class="w"></span>';
        stripEls.set(ac.id, el);
      }
      const hot = ac.req && !ac.pending, w = hot ? SIM.t - ac.req.t0 : 0;
      const cls = `strip ${ac.kind}${sel === ac ? " sel" : ""}${hot ? " hot" : ""}`;
      if (el.className !== cls) el.className = cls;
      const dest = ac.kind === "arr" ? `${ac.rwy ? PH.rwTxt(ac.rwy) : ""} → ${ac.gate || "?"}` : `${ac.stand || ""} → ${PH.rwTxt(ac.rwy || "")}`;
      const set = (j, t) => { if (el.children[j].textContent !== t) el.children[j].textContent = t; };
      set(0, ac.cs); set(1, `${ac.type}${ac.wake === "H" ? "/H" : ac.wake === "J" ? "/J" : ""} · ${dest}`); set(2, SIM.status(ac));
      set(3, w > 8 ? Math.round(w) + "s" : ""); el.children[3].className = "w" + (w > 45 ? " late" : "");
      if (sc.box.children[i] !== el) sc.box.insertBefore(el, sc.box.children[i] || null);
    });
  }
  for (const [id, el] of stripEls) if (!seen.has(id)) { el.remove(); stripEls.delete(id); }
  renderCmd(force);
}
$("strips").addEventListener("click", (e) => {
  const s = e.target.closest(".strip"); if (!s) return;
  const ac = SIM.ac.find((a) => a.id === +s.dataset.id); select(ac, true);
});
function select(ac, center) {
  if (sel !== ac) picker = null;
  sel = ac;
  if (ac && center) { const p = SC.toScreen(ac.x, ac.y); if (p.x < 40 || p.y < 40 || p.x > SC.w - 40 || p.y > SC.h - 40) { if (ac.airborne && Math.hypot(ac.x, ac.y) > 6000) SC.fit("finals"); else { SC.cx = ac.x; SC.cy = ac.y; } } }
  updateSide(true);
}

// ---------- command panel ----------
let cmdSig = "";
function renderCmd(force) {
  const el = $("cmd");
  if (!sel || sel.gone) { if (cmdSig !== "none") { el.innerHTML = '<div class="empty">Tap an aircraft or a strip. Strips marked ● are waiting for you.</div>'; cmdSig = "none"; } sel = sel && sel.gone ? null : sel; return; }
  const cmds = SIM.commands(sel);
  const sig = sel.id + "|" + sel.phase + "|" + sel.freq + "|" + cmds.map((c) => c.id + c.hot + c.label).join(",") + "|" + (picker ? picker.sig : "") + "|" + !!sel.pending;
  const status = esc(SIM.status(sel));
  if (!force && sig === cmdSig) { const st = el.querySelector(".hd span"); if (st) st.textContent = SIM.status(sel); return; }
  cmdSig = sig;
  const head = `<div class="hd"><b>${sel.cs}</b><span>${sel.type} · ${sel.freq === "GND" ? "Ground" : sel.freq === "TWR" ? "Tower" : sel.freq === "APP" ? "on approach (not yet yours)" : "departure"}<br>${status}</span></div>`;
  if (picker) { el.innerHTML = head + pickerHtml(); return; }
  if (sel.pending) { el.innerHTML = head + '<div class="empty">Transmitting…</div>'; return; }
  if (!cmds.length) { el.innerHTML = head + `<div class="empty">${sel.freq === "APP" ? "Still with approach control. It will call you on final." : sel.phase === "parked" ? "Parked at " + (sel.stand || "the gate") + "." : "Nothing to say right now."}</div>`; return; }
  el.innerHTML = head + '<div class="btns">' + cmds.map((c, i) => `<button data-c="${c.id}" class="${c.hot ? "hot" : ""}"><kbd>${i + 1}</kbd>${esc(c.label)}</button>`).join("") + "</div>";
}
$("cmd").addEventListener("click", (e) => {
  const b = e.target.closest("button"); if (!b || !sel) return;
  RADIO.unlock();
  if (b.dataset.c) return runCmd(b.dataset.c);
  if (b.dataset.rwy) { openPicker(b.dataset.rwy); return; }
  if (b.dataset.opt != null) { picker.i = +b.dataset.opt; picker.sig = picker.rwy + picker.i; renderCmd(true); return; }
  if (b.dataset.act === "send") { const o = picker.opts[picker.i]; picker = null; if (o) SIM.run(sel, "taxi", o); renderCmd(true); return; }
  if (b.dataset.act === "cancel") { picker = null; renderCmd(true); }
});
function runCmd(id) {
  if (id === "taxi") { openPicker(sel.kind === "dep" ? sel.rwy : null); return; }
  SIM.run(sel, id);
  renderCmd(true);
}
function openPicker(rwy) {
  const opts = SIM.taxiOptions(sel, rwy);
  picker = { rwy, opts, i: 0, sig: (rwy || "") + "0" };
  renderCmd(true);
}
function pickerHtml() {
  let h = "";
  if (sel.kind === "dep") h += '<div class="tabs">' + ["01R", "01L", "28L", "28R"].map((r) => `<button data-rwy="${r}" class="${picker.rwy === r ? "on" : ""}">${PH.rwTxt(r)}</button>`).join("") + "</div>";
  if (!picker.opts.length) h += '<div class="empty">No route from here. Try another runway, or hold position.</div>';
  picker.opts.forEach((o, i) => {
    const cross = o.holds.filter((x) => !x.lineup).map((x) => x.say.map(PH.rwTxt).join("/"));
    h += `<button class="opt${i === picker.i ? " on" : ""}" data-opt="${i}"><kbd>${i + 1}</kbd> via ${esc(o.via.join(" ") || "taxilanes")}<small>${(o.len / 1000).toFixed(1)} km${cross.length ? " · hold short " + cross.join(", ") : " · no crossings"}</small></button>`;
  });
  h += `<div class="row"><button class="go" data-act="send">Transmit</button><button data-act="cancel">Cancel</button></div>`;
  return h;
}

// ---------- input on the scope ----------
const cv = $("scope"), ptrs = new Map();
let drag = null, pinch0 = null;
cv.addEventListener("pointerdown", (e) => {
  cv.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, { x: e.offsetX, y: e.offsetY });
  if (ptrs.size === 1) drag = { x: e.offsetX, y: e.offsetY, moved: 0 };
  if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; pinch0 = { d: Math.hypot(a.x - b.x, a.y - b.y), k: SC.k }; drag = null; }
});
cv.addEventListener("pointermove", (e) => {
  if (!ptrs.has(e.pointerId)) return;
  ptrs.set(e.pointerId, { x: e.offsetX, y: e.offsetY });
  if (ptrs.size === 2 && pinch0) {
    const [a, b] = [...ptrs.values()], d = Math.hypot(a.x - b.x, a.y - b.y);
    SC.zoomAt((a.x + b.x) / 2, (a.y + b.y) / 2, (pinch0.k * d / pinch0.d) / SC.k); return;
  }
  if (drag) { const dx = e.offsetX - drag.x, dy = e.offsetY - drag.y; drag.moved += Math.abs(dx) + Math.abs(dy); SC.pan(dx, dy); drag.x = e.offsetX; drag.y = e.offsetY; }
});
const up = (e) => {
  if (!ptrs.has(e.pointerId)) return;
  ptrs.delete(e.pointerId);
  if (drag && drag.moved < 8 && ptrs.size === 0) { const ac = SC.pick(e.offsetX, e.offsetY); select(ac, false); RADIO.unlock(); }
  if (ptrs.size < 2) pinch0 = null;
  if (ptrs.size === 0) drag = null;
};
cv.addEventListener("pointerup", up); cv.addEventListener("pointercancel", up);
cv.addEventListener("wheel", (e) => { e.preventDefault(); SC.zoomAt(e.offsetX, e.offsetY, Math.exp(-e.deltaY * 0.0015)); }, { passive: false });
cv.addEventListener("dblclick", (e) => { const ac = SC.pick(e.offsetX, e.offsetY); if (ac) SC.tagOff.set(ac.id, -(SC.tagOff.get(ac.id) || (ac.id % 2 ? 1 : -1))); });
window.addEventListener("resize", () => SC.resize());

window.addEventListener("keydown", (e) => {
  if (e.target.tagName === "INPUT" || e.target.tagName === "SELECT") return;
  if (e.key === "Escape") { if (picker) picker = null; else if (started && !paused && !sel) togglePause(); else sel = null; updateSide(true); return; }
  if (e.key === "p" || e.key === "P") { togglePause(); return; }
  if (!started || paused) return;
  if (e.key === "Tab") {
    e.preventDefault();
    const waiting = SIM.ac.filter((a) => a.req && !a.pending && !a.gone).sort((a, b) => a.req.t0 - b.req.t0);
    if (waiting.length) { const i = waiting.indexOf(sel); select(waiting[(i + 1) % waiting.length], true); }
    return;
  }
  if (e.key === "w" || e.key === "W") { $("warpBtn").click(); return; }
  if (e.key === "v" || e.key === "V") { $("voiceBtn").click(); return; }
  if (/^[1-9]$/.test(e.key) && sel) {
    RADIO.unlock();
    const n = +e.key - 1;
    if (picker) { if (picker.opts[n]) { picker.i = n; picker.sig = picker.rwy + n; renderCmd(true); } return; }
    const cmds = SIM.commands(sel); if (cmds[n]) runCmd(cmds[n].id);
  }
  if (e.key === "Enter" && picker && sel) { const o = picker.opts[picker.i]; picker = null; if (o) SIM.run(sel, "taxi", o); renderCmd(true); }
});

// ---------- loop ----------
let sideT = 0;
function frame(t) {
  const dt = Math.min(0.1, (t - (lastT || t)) / 1000); lastT = t;
  if (started && !paused && !SIM.over) {
    acc += dt * warp;
    while (acc >= 0.1) { SIM.step(0.1); acc -= 0.1; }
  }
  if (started && SIM.over && $("report").hidden) endShift();
  if (performance.now() - bannerT > 5000) $("banner").style.display = "none";
  if (SC.cv) {
    const occ = new Set();
    for (const a of SIM.ac) if (!a.airborne && !a.gone && a.phase !== "parked") for (const k of F.zonesAt(a, 8)) occ.add(k);
    const alertIds = new Set(SIM.alerts.filter((x) => SIM.t - x.t < 8).map((x) => x.ac));
    SC.draw({ ac: SIM.ac, sel, preview: picker && picker.opts[picker.i], now: t / 1000, occ, alertIds });
  }
  if (started) {
    sideT += dt;
    if (sideT > 0.25) {
      sideT = 0; updateSide(false);
      $("clock").textContent = SIM.clock() + "L";
      const w = SIM.wind; $("wind").textContent = `${String(w.dir).padStart(3, "0")}° ${w.spd}${w.gust ? "G" + w.gust : ""} kt`;
      $("score").innerHTML = `Score <b>${SIM.stats.score}</b> · ${SIM.stats.arr + SIM.stats.dep} ops`;
    }
  }
  requestAnimationFrame(frame);
}
// test hook: advance the simulation and draw one frame without waiting for animation frames
window.__tower = { advance(sec) { for (let i = 0; i < sec * 10; i++) if (!SIM.over) SIM.step(0.1); lastT = 0; sideT = 1; const raf = window.requestAnimationFrame; window.requestAnimationFrame = () => 0; frame(performance.now()); window.requestAnimationFrame = raf; }, select: (cs) => select(SIM.ac.find((a) => a.cs === cs), true) };

// ---------- end of shift ----------
function endShift() {
  const s = SIM.stats, ops = s.arr + s.dep;
  const expected = (SIM.rates.arr + SIM.rates.dep) * (SIM.t / 3600) * 0.55;
  let grade;
  if (SIM.over === "collision") grade = "F";
  else {
    const q = ops ? s.score / (ops * 100) : 0;
    grade = q >= 0.9 ? "A" : q >= 0.75 ? "B" : q >= 0.55 ? "C" : q >= 0.3 ? "D" : "F";
    if (ops < expected * 0.5 && grade < "C") grade = "C";
  }
  $("rGrade").textContent = grade; $("rGrade").className = "grade " + grade;
  $("rTitle").textContent = SIM.over === "collision" ? "Shift ended: collision" : "Shift complete";
  $("rSub").textContent = `${Math.round(SIM.t / 60)} minutes · ${cfg.traffic} traffic · score ${s.score}`;
  const row = (a, b, cls = "") => `<div class="${cls}"><span>${a}</span><span>${b}</span></div>`;
  const bad = SIM.events.filter((e) => e.pts < 0).slice(-8);
  $("rRows").innerHTML = "<h3>Movements</h3>" + row("Arrivals on blocks", s.arr, "good") + row("Departures handed off", s.dep, "good") + row("Go-arounds", s.ga, s.ga ? "bad" : "") +
    "<h3>Safety</h3>" + row("Runway incursions", s.incursion, s.incursion ? "bad" : "") + row("Near collisions", s.nearmiss, s.nearmiss ? "bad" : "") +
    row("Loss of separation", s.los, s.los ? "bad" : "") + row("Wake spacing", s.wake, s.wake ? "bad" : "") + row("Collisions", s.collision, s.collision ? "bad" : "") +
    "<h3>Service</h3>" + row("Time pilots waited for you", Math.round(s.delay) + " s") + row("Longest wait", Math.round(s.maxWait) + " s") + row("Late hand-offs", s.late, s.late ? "bad" : "") +
    (bad.length ? "<h3>What cost points</h3>" + bad.map((e) => row(esc(e.text), e.pts, "bad")).join("") : "");
  $("report").hidden = false;
}
})();
