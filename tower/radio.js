/*
 * Radio for the SFO tower sim: one frequency queue (controller instructions jump ahead of pilot calls),
 * a transcript, and voice output through a VHF-radio effect chain.
 *
 * Voice sources, best first:
 *   live     OpenRouter /api/v1/audio/speech, whole sentences, with a key the user pastes (kept in sessionStorage)
 *   library  pre-recorded clips (audio/manifest.json, made by bake_voices.mjs), spliced word by word
 *   device   the browser's speechSynthesis (no radio filter possible, but squelch and noise are added)
 *   off      text only
 */
(function (root) {
"use strict";
const R = {
  mode: "library", queue: [], busy: false, muted: false, speed: 1,
  onLine: null, onBusy: null, onNote: null,
  live: { key: "", model: "elevenlabs/eleven-flash-v2.5", voices: null },
};
root.RADIO = R;

// live (OpenRouter) voices per role, by model family. Pilots get a spread of accents.
const LIVE_VOICES = {
  elevenlabs: { atc: "brian", alert: "matilda", pilots: ["adam", "bill", "chris", "eric", "will", "roger", "sarah", "daniel"] },
  deepgram: { atc: "aura-2-orion-en", alert: "aura-2-thalia-en", pilots: ["aura-2-arcas-en", "aura-2-apollo-en", "aura-2-zeus-en", "aura-2-luna-en", "aura-2-hermes-en", "aura-2-athena-en"] },
  "x-ai": { atc: "rex", alert: "eve", pilots: ["leo", "sal", "ara", "rex", "eve"] },
  hexgrad: { atc: "am_michael", alert: "af_nova", pilots: ["am_adam", "am_eric", "am_liam", "af_sarah", "bm_george", "bm_lewis", "af_nicole", "am_onyx"] },
};
function liveVoice(role, idx) {
  const fam = R.live.model.split("/")[0], v = R.live.voices || LIVE_VOICES[fam] || LIVE_VOICES.elevenlabs;
  if (role === "atc") return v.atc; if (role === "alert") return v.alert;
  return v.pilots[idx % v.pilots.length];
}

// ---------- audio graph ----------
let ctx = null, noiseBuf = null, master = null, clockAt = null;
const now = () => (clockAt != null ? clockAt : ctx.currentTime);
R.unlock = function () {
  if (!ctx) {
    const AC = root.AudioContext || root.webkitAudioContext; if (!AC) return;
    ctx = new AC();
    master = ctx.createGain(); master.gain.value = 0.9; master.connect(ctx.destination);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === "suspended") ctx.resume();
};
R.setVolume = (v) => { if (master) master.gain.value = v; };

function curve(k) {
  const n = 1024, c = new Float32Array(n);
  for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1; c[i] = ((1 + k) * x) / (1 + k * Math.abs(x)); }
  return c;
}
// A VHF AM radio link, modelled on off-air SFO recordings:
//   transmitter  the mic's steep low cut (~400 Hz), a little cockpit noise behind pilots, the modulation limiter (soft clip)
//   channel      steady hiss for as long as the carrier is up, at a per-station signal-to-noise ratio (12-19 dB for pilots)
//   receiver     a dark audio response (-6 dB shelf above 1.2 kHz) and a steep cutoff from 2.6 kHz, mild AGC
// plus a key-up click, an unkey click and a short squelch tail.
function biquad(type, f, Q, gain) {
  const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; if (Q != null) b.Q.value = Q; if (gain != null) b.gain.value = gain; return b;
}
function chain(nodes) { for (let i = 0; i < nodes.length - 1; i++) nodes[i].connect(nodes[i + 1]); return nodes; }
function station(role, idx) {      // stable per aircraft: how strong and how noisy it is
  if (role !== "pilot") return { snr: 18, level: 1, rumble: 0, drive: 1.6 };
  const h = (k) => { const x = Math.sin((idx + 1) * 12.9898 + k * 78.233) * 43758.5453; return x - Math.floor(x); };
  return { snr: 12 + h(1) * 7, level: 0.55 + h(2) * 0.8, rumble: 0.015 + h(3) * 0.05, drive: 2.5 + h(4) * 3.5 };
}
function noiseSrc(t0, t1) {
  const n = ctx.createBufferSource(); n.buffer = noiseBuf; n.loop = true;
  n.loopStart = Math.random() * 1.5; n.start(t0, Math.random() * 1.5); n.stop(t1); return n;
}
function radioChain(role, t0, dur, idx = 0) {
  const st = station(role, idx), t1 = t0 + dur, jitter = Math.pow(10, (Math.random() - 0.5) * 0.25);   // +-1.5 dB per call
  // receiver, shared by voice and noise
  const sum = ctx.createGain();
  const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -22; comp.ratio.value = 3; comp.knee.value = 8; comp.attack.value = 0.005; comp.release.value = 0.2;
  const out = ctx.createGain(); out.gain.value = 0.9 * st.level * jitter;
  chain([sum, biquad("highpass", 160, 0.7), biquad("highshelf", 1200, 0.7, -6), biquad("peaking", 2500, 1.2, -3),
    biquad("lowpass", 2550, 0.52), biquad("lowpass", 2550, 0.71), biquad("lowpass", 2550, 1.93), biquad("lowpass", 3200, 0.7), comp, out, master]);
  // transmitter
  const input = ctx.createGain(); input.gain.value = 1;
  const drive = ctx.createGain(); drive.gain.value = st.drive * 0.5;
  const ws = ctx.createWaveShaper(); ws.curve = curve(st.drive); ws.oversample = "2x";
  const post = ctx.createGain(); post.gain.value = 1 / Math.max(1, st.drive * 0.35);
  chain([input, biquad("highpass", 400, 0.54), biquad("highpass", 400, 1.31), biquad("peaking", 600, 1, 1.5), drive, ws, post, sum]);
  if (st.rumble) {                  // engine and airflow noise in the cockpit, picked up by the boom mic
    const r = noiseSrc(t0, t1), rg = ctx.createGain(); rg.gain.value = st.rumble;
    chain([r, biquad("lowpass", 420, 0.7), rg, input]);
  }
  // channel hiss: speech peaks after the transmitter sit near 0.3 rms, so set the hiss from the station's SNR
  const n = noiseSrc(t0, t1 + 0.12), ng = ctx.createGain(), hiss = 0.45 * Math.pow(10, -st.snr / 20);
  ng.gain.setValueAtTime(0, t0); ng.gain.linearRampToValueAtTime(hiss * 2.2, t0 + 0.004); ng.gain.linearRampToValueAtTime(hiss, t0 + 0.03);
  ng.gain.setValueAtTime(hiss, t1); ng.gain.linearRampToValueAtTime(hiss * 2.6, t1 + 0.006); ng.gain.exponentialRampToValueAtTime(0.0003, t1 + 0.1);
  chain([n, biquad("lowpass", 1400, 0.5), ng, sum]);
  click(t0, sum, 0.5); click(t1, sum, 0.35);
  return input;
}
let clickBuf = null;
function click(t, dest, g) {        // the transient of the carrier switching on or off
  if (!clickBuf) {
    const n = Math.round(ctx.sampleRate * 0.006); clickBuf = ctx.createBuffer(1, n, ctx.sampleRate);
    const d = clickBuf.getChannelData(0); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (n * 0.18)) * (i < 3 ? 2 : 1);
  }
  const s = ctx.createBufferSource(); s.buffer = clickBuf; const gg = ctx.createGain(); gg.gain.value = g;
  s.connect(gg); gg.connect(dest); s.start(t);
}
function chime() {
  if (!ctx || R.muted) return;
  const t = ctx.currentTime;
  [[880, 0], [660, 0.18], [880, 0.36]].forEach(([f, dt]) => {
    const o = ctx.createOscillator(), g = ctx.createGain(); o.type = "square"; o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, t + dt); g.gain.exponentialRampToValueAtTime(0.08, t + dt + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + dt + 0.16);
    o.connect(g); g.connect(master); o.start(t + dt); o.stop(t + dt + 0.18);
  });
}

// ---------- clip library ----------
const LIB = { manifest: null, base: "audio/", bufs: new Map(), loading: new Map(), failed: false };
R.loadLibrary = async function () {
  try {
    const r = await fetch(LIB.base + "manifest.json", { cache: "no-cache" });
    if (!r.ok) throw new Error(r.status);
    LIB.manifest = await r.json();
    return true;
  } catch (e) { LIB.failed = true; return false; }
};
R.hasLibrary = () => !!LIB.manifest;
function libVoice(role, idx) {
  const m = LIB.manifest; if (!m) return null;
  if (role === "atc") return "atc"; if (role === "alert") return m.voices.alert ? "alert" : "atc";
  const ps = Object.keys(m.voices).filter((k) => k.startsWith("p"));
  return ps.length ? ps[idx % ps.length] : "atc";
}
function trim(buf) {               // drop leading/trailing near-silence so spliced words run together
  const d = buf.getChannelData(0), th = 0.012, sr = buf.sampleRate;
  let a = 0, b = d.length - 1;
  while (a < b && Math.abs(d[a]) < th) a++;
  while (b > a && Math.abs(d[b]) < th) b--;
  a = Math.max(0, a - Math.round(sr * 0.01)); b = Math.min(d.length - 1, b + Math.round(sr * 0.03));
  const out = ctx.createBuffer(1, b - a + 1, sr); out.copyToChannel(d.subarray(a, b + 1), 0);
  return out;
}
// mid: the mid-sentence recording (level intonation) if this voice has one, else the plain, sentence-final one
function clip(voice, id, mid) {
  const midOk = mid && LIB.manifest.mid && LIB.manifest.mid[voice] && LIB.manifest.mid[voice].includes(id);
  const path = voice + (midOk ? "/mid/" : "/") + id, key = path;
  if (LIB.bufs.has(key)) return Promise.resolve(LIB.bufs.get(key));
  if (LIB.loading.has(key)) return LIB.loading.get(key);
  if (!LIB.manifest.clips.includes(id)) return Promise.resolve(null);
  const p = fetch(LIB.base + path + "." + (LIB.manifest.format || "mp3"))
    .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(r.status)))
    .then((ab) => ctx.decodeAudioData(ab)).then((b) => { const t = trim(b); LIB.bufs.set(key, t); return t; })
    .catch(() => null);
  LIB.loading.set(key, p);
  return p;
}
R.preload = function (ids) {
  if (!ctx || !LIB.manifest) return;
  for (const id of ids) clip("atc", id);
};
async function playLibrary(msg, role, idx) {
  const voice = libVoice(role, idx);
  // a word followed by another word (no pause) takes its mid-sentence form; the last word before a pause falls
  const toks = msg.tokens, isMid = (i) => i + 1 < toks.length && toks[i + 1] !== ",";
  const bufs = await Promise.all(toks.map((t, i) => (t === "," ? null : clip(voice, t, isMid(i)))));
  if (bufs.some((b, i) => msg.tokens[i] !== "," && !b)) return null;     // missing clip: let the caller fall back
  // clips baked at radio pace (manifest.tempo) play at their own pitch; a slight per-voice spread for pilots.
  // Older libraries at tempo 1 are sped up here instead, which also raises the pitch.
  const baked = (LIB.manifest.tempo || 1) >= 1.05;
  const rate = role === "alert" ? 1.0 : baked ? (role === "pilot" ? 1.0 + (idx % 3) * 0.02 : 1.0) : role === "pilot" ? 1.1 + (idx % 3) * 0.04 : 1.08;
  // the carrier comes up a moment before the first word and drops a moment after the last (pilots are slower on the switch)
  const lead = (role === "pilot" ? 0.06 + Math.random() * 0.12 : 0.04 + Math.random() * 0.06), tail = 0.04 + Math.random() * 0.1;
  let t = now() + 0.06 + lead, total = 0;
  const parts = [];
  // words run together with a short crossfade; a comma is a breath-length gap, as on the real frequency (median 0.06 s)
  const XF = 0.03;
  msg.tokens.forEach((tok, i) => {
    if (tok === ",") { total += 0.07 + Math.random() * 0.05; return; }
    const len = bufs[i].duration / rate;
    parts.push({ buf: bufs[i], at: total, len });
    total += len - XF;
  });
  total += XF;
  const input = role === "alert" ? master : radioChain(role, t - lead, total + lead + tail, idx);
  for (const p of parts) {
    const s = ctx.createBufferSource(); s.buffer = p.buf; s.playbackRate.value = rate;
    const g = ctx.createGain(), a = t + p.at, e = a + p.len;
    g.gain.setValueAtTime(0, a); g.gain.linearRampToValueAtTime(1, a + 0.008);
    g.gain.setValueAtTime(1, Math.max(a + 0.008, e - XF)); g.gain.linearRampToValueAtTime(0, e);
    s.connect(g); g.connect(input); s.start(a); s.stop(e + 0.01);
  }
  return 0.06 + lead + total + tail + 0.2;      // until the squelch has closed
}

// ---------- live speech (OpenRouter) ----------
const liveCache = new Map();
let liveWarned = false;
async function playLive(msg, role, idx) {
  const voice = liveVoice(role, idx);
  const key = voice + "|" + msg.spoken;
  let buf = liveCache.get(key);
  if (!buf) {
    const body = { model: R.live.model, input: msg.spoken, voice, response_format: "mp3" };
    if (role === "pilot") body.speed = 1.12;
    const r = await fetch("https://openrouter.ai/api/v1/audio/speech", {
      method: "POST", headers: { Authorization: "Bearer " + R.live.key, "Content-Type": "application/json",
        "X-Title": "SFO Tower sim" }, body: JSON.stringify(body) });
    if (!r.ok) { let t = ""; try { t = (await r.json()).error.message; } catch (e) { /* not json */ } throw new Error(r.status + " " + t); }
    buf = trim(await ctx.decodeAudioData(await r.arrayBuffer()));
    liveCache.set(key, buf);
    if (liveCache.size > 300) liveCache.delete(liveCache.keys().next().value);
  }
  const t = ctx.currentTime + 0.1, dur = buf.duration;
  const input = role === "alert" ? master : radioChain(role, t - 0.06, dur + 0.06, idx);
  const s = ctx.createBufferSource(); s.buffer = buf; s.connect(input); s.start(t);
  return dur + 0.3;
}

// ---------- offline render (testing): the exact game output of a sequence of transmissions, as an AudioBuffer ----------
// items: [{ msg, role, idx }]; each item is placed after the previous one with a short gap.
R.renderOffline = async function (items, gap = 0.6) {
  R.unlock();
  const live = { ctx, master, noiseBuf };
  // decode everything with the live context first (decoded buffers work in any context)
  for (const it of items) await Promise.all(it.msg.tokens.map((t, i, a) => (t === "," ? null : clip(libVoice(it.role, it.idx), t, i + 1 < a.length && a[i + 1] !== ","))));
  const sr = 22050, off = new OfflineAudioContext(1, sr * 120, sr);
  ctx = off; master = off.createGain(); master.gain.value = 0.9; master.connect(off.destination); noiseBuf = live.noiseBuf;
  let t = 0.2;
  try {
    for (const it of items) {
      clockAt = t;
      const d = await playLibrary(it.msg, it.role, it.idx);
      t += (d || 1) + gap;
    }
  } finally { ctx = live.ctx; master = live.master; noiseBuf = live.noiseBuf; clockAt = null; }
  const buf = await off.startRendering();
  const n = Math.min(buf.length, Math.ceil((t + 0.3) * sr));
  return { data: buf.getChannelData(0).slice(0, n), sampleRate: sr };
};

// ---------- device speech ----------
let devVoices = null;
function pickDeviceVoices() {
  const all = (root.speechSynthesis && speechSynthesis.getVoices()) || [];
  const en = all.filter((v) => /^en[-_]/i.test(v.lang));
  if (!en.length) return null;
  const us = en.filter((v) => /US/i.test(v.lang)), other = en.filter((v) => !/US/i.test(v.lang));
  return { atc: us[0] || en[0], pilots: [...us.slice(1), ...other].length ? [...us.slice(1), ...other] : en };
}
function playDevice(msg, role, idx) {
  return new Promise((resolve) => {
    if (!root.speechSynthesis) return resolve(null);
    devVoices = devVoices || pickDeviceVoices();
    const u = new SpeechSynthesisUtterance(msg.spoken);
    if (devVoices) u.voice = role === "pilot" ? devVoices.pilots[idx % devVoices.pilots.length] : devVoices.atc;
    u.rate = role === "pilot" ? 1.18 + (idx % 3) * 0.05 : 1.1; u.pitch = role === "pilot" ? 0.85 + (idx % 4) * 0.1 : 1;
    if (ctx && role !== "alert") { const t = ctx.currentTime; radioChain(role, t, Math.max(0.6, msg.spoken.length * 0.055), idx); }
    u.onend = () => resolve(0.25);          // already spoken: only the squelch tail remains
    u.onerror = () => resolve(null);
    speechSynthesis.speak(u);
    setTimeout(() => resolve(null), 12000);
  });
}
if (root.speechSynthesis) speechSynthesis.onvoiceschanged = () => { devVoices = null; };

// ---------- queue ----------
// transmit(msg, { ac, prio, gap, valid, onStart, onEnd })
R.transmit = function (msg, opt = {}) {
  const item = { msg, opt };
  if (opt.prio && opt.ac && msg.who === "atc") {
    // the controller is talking to this aircraft: its calls that have not gone out yet are moot
    for (let i = R.queue.length - 1; i >= 0; i--) {
      const q = R.queue[i];
      if (q.opt.ac === opt.ac && !q.opt.prio) { R.queue.splice(i, 1); if (q.opt.onEnd) q.opt.onEnd(); }
    }
  }
  if (opt.prio) {
    const i = R.queue.findIndex((q) => !q.opt.prio);
    if (i < 0) R.queue.push(item); else R.queue.splice(i, 0, item);
  } else R.queue.push(item);
  pump();
};
R.alert = function (msg) {
  chime();
  if (R.onLine) R.onLine(msg, "alert");
  if (R.mode !== "off" && !R.muted) speak(msg, "alert", 0).catch(() => {});
};
R.clear = function () { R.queue.length = 0; R.busy = false; if (root.speechSynthesis) speechSynthesis.cancel(); };

async function speak(msg, role, idx) {
  if (R.muted || R.mode === "off" || !ctx) return null;
  if (R.mode === "live" && R.live.key) {
    try { return await playLive(msg, role, idx); }
    catch (e) { if (!liveWarned && R.onNote) R.onNote("Live voice failed (" + e.message + "). Using the clip library or device voice."); liveWarned = true; }
  }
  if ((R.mode === "library" || R.mode === "live") && LIB.manifest) {
    const d = await playLibrary(msg, role, idx); if (d) return d;
  }
  if (R.mode !== "off") return playDevice(msg, role, idx);
  return null;
}
const sleep = (s) => new Promise((r) => setTimeout(r, s * 1000));
async function pump() {
  if (R.busy) return;
  const item = R.queue.shift(); if (!item) { if (R.onBusy) R.onBusy(null); return; }
  R.busy = true;
  const { msg, opt } = item;
  if (opt.gap) await sleep(opt.gap / Math.max(1, R.speed * 0.6));
  if (opt.valid && !opt.valid()) { if (opt.onEnd) opt.onEnd(); R.busy = false; pump(); return; }
  if (opt.onStart) opt.onStart();
  if (R.onLine) R.onLine(msg, msg.who, opt.ac);
  if (R.onBusy) R.onBusy(msg);
  let dur = null;
  try { dur = await speak(msg, msg.who, opt.ac ? opt.ac.voice : 0); } catch (e) { dur = null; }
  if (dur == null) dur = Math.max(1.1, msg.display.split(/\s+/).length * 0.3) / Math.max(1, R.speed * 0.7);
  await sleep(dur);
  if (opt.onEnd) opt.onEnd();
  R.busy = false;
  setTimeout(pump, 180);
}
})(typeof window !== "undefined" ? window : globalThis);
