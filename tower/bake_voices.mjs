#!/usr/bin/env node
/*
 * Record the radio clip library for the SFO tower sim through OpenRouter's text-to-speech endpoint.
 *
 *   OPENROUTER_API_KEY=sk-or-... node bake_voices.mjs            # all voices, skips clips already recorded
 *   node bake_voices.mjs --dry                                    # list what would be recorded and the character count
 *   node bake_voices.mjs --model deepgram/aura-2 --voices atc=aura-2-orion-en,p0=aura-2-arcas-en
 *   node bake_voices.mjs --only p3 --force                        # re-record one voice
 *   node bake_voices.mjs --mid                                    # also record mid-sentence forms (needs ffmpeg)
 *   node bake_voices.mjs --retempo                                # speed up existing clips to --tempo (no key needed)
 *
 * One clip per VOCAB entry (phrases.js) per voice, written to audio/<voice>/<clip>.mp3, then audio/manifest.json.
 * With --mid, each MID word is also read three times in a row ("Bravo, Bravo, Bravo.") and the middle one, which has
 * level, continuing intonation instead of a sentence-final fall, is cut out at the energy dips into audio/<voice>/mid/.
 * If ffmpeg is installed each clip is trimmed of silence, sped up to radio pace without changing pitch (--tempo, default 1.1;
 * the alert voice stays at 1.0) and stored as 40 kbit/s mono (radio quality is all it needs).
 * The key is read from the environment only and never written anywhere.
 */
import { createRequire } from "node:module";
import { existsSync, mkdirSync, writeFileSync, readFileSync, renameSync, unlinkSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const { VOCAB, MID } = require("./phrases.js");
const OUT = join(HERE, "audio");

const args = process.argv.slice(2);
const flag = (n) => args.includes("--" + n);
const opt = (n, d) => { const i = args.indexOf("--" + n); return i >= 0 ? args[i + 1] : d; };

const model = opt("model", "elevenlabs/eleven-flash-v2.5");
const TEMPO = +opt("tempo", 1.1);
const tempoFor = (role) => (role === "alert" ? 1 : TEMPO);
const DEFAULT_VOICES = {
  "elevenlabs": "atc=brian,alert=matilda,p0=adam,p1=bill,p2=chris,p3=eric,p4=will,p5=roger,p6=sarah,p7=daniel",
  "deepgram": "atc=aura-2-orion-en,alert=aura-2-thalia-en,p0=aura-2-arcas-en,p1=aura-2-apollo-en,p2=aura-2-zeus-en,p3=aura-2-luna-en,p4=aura-2-hermes-en,p5=aura-2-athena-en",
  "hexgrad": "atc=am_michael,alert=af_nova,p0=am_adam,p1=am_eric,p2=am_liam,p3=af_sarah,p4=bm_george,p5=bm_lewis,p6=af_nicole,p7=am_onyx",
  "x-ai": "atc=rex,alert=eve,p0=leo,p1=sal,p2=ara,p3=eve",
};
const voices = Object.fromEntries(opt("voices", DEFAULT_VOICES[model.split("/")[0]] || DEFAULT_VOICES.elevenlabs).split(",").map((kv) => kv.split("=")));
const only = opt("only", null);
const instructions = opt("instructions", null);       // for models that accept a delivery prompt (Gemini, Fish, Qwen)
const ALERT_SET = new Set(["warning", "runway", "occupied", "conflict", "collision", "traffic", "arrival", "departure",
  ...Object.keys(VOCAB).filter((k) => k.startsWith("rw_"))]);

// How each clip should be read aloud. Single words get a full stop so the model gives them a clean, falling read.
const say = (id, text) => (/^n\d$/.test(id) ? text + "." : text.replace(/,\s*/g, ", ") + ".");

const jobs = [];
for (const [role, voice] of Object.entries(voices)) {
  if (only && role !== only) continue;
  for (const [id, text] of Object.entries(VOCAB)) {
    if (role === "alert" && !ALERT_SET.has(id)) continue;
    const file = join(OUT, role, id + ".mp3");
    if (existsSync(file) && !flag("force")) continue;
    jobs.push({ role, voice, id, text: say(id, text), file });
  }
  if (flag("mid") && role !== "alert") {
    for (const id of MID) {
      const file = join(OUT, role, "mid", id + ".mp3"), t = VOCAB[id];
      if (existsSync(file) && !flag("force")) continue;
      jobs.push({ role, voice, id, mid: true, text: `${t}, ${t}, ${t}.`, file });
    }
  }
}
const chars = jobs.reduce((s, j) => s + j.text.length, 0);
console.log(`${model}: ${jobs.length} clips to record across ${Object.keys(voices).length} voices, ${chars} characters.`);
if (flag("dry")) { for (const j of jobs.slice(0, 30)) console.log(`  ${j.role}/${j.id}  "${j.text}"`); process.exit(0); }

const key = process.env.OPENROUTER_API_KEY;
if (flag("retempo")) {            // bring clips recorded at an older tempo to TEMPO, in place
  const m = JSON.parse(readFileSync(join(OUT, "manifest.json"), "utf8")), from = m.tempo || 1;
  if (from === TEMPO) { console.log(`clips are already at tempo ${TEMPO}.`); process.exit(0); }
  const { readdirSync } = await import("node:fs");
  let k = 0;
  for (const role of Object.keys(m.voices)) {
    if (tempoFor(role) === 1 && from === 1) continue;
    const f = tempoFor(role) / (role === "alert" ? 1 : from);
    if (Math.abs(f - 1) < 1e-6) continue;
    for (const name of readdirSync(join(OUT, role)).filter((n) => n.endsWith(".mp3"))) {
      const file = join(OUT, role, name), tmp = file + ".tmp.mp3";
      execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", file, "-af", "atempo=" + f.toFixed(4), "-ac", "1", "-ar", "22050", "-b:a", "40k", tmp]);
      renameSync(tmp, file); if (++k % 100 === 0) process.stdout.write(`\r${k} clips re-timed`);
    }
  }
  m.tempo = TEMPO; writeFileSync(join(OUT, "manifest.json"), JSON.stringify(m, null, 1));
  console.log(`\r${k} clips re-timed from ${from} to ${TEMPO}.`); process.exit(0);
}

let ffmpeg = false;
try { execFileSync("ffmpeg", ["-version"], { stdio: "ignore" }); ffmpeg = true; } catch { console.log("ffmpeg not found: clips are stored as returned."); }

const CACHE = opt("cache", null);      // keep raw recordings here, so the cuts can be redone without paying again
const cacheFile = (j) => join(CACHE, `${j.role}__${j.mid ? "mid__" : ""}${j.id}.mp3`);
if (CACHE) mkdirSync(CACHE, { recursive: true });
if (!key && jobs.some((j) => !(CACHE && j.mid && existsSync(cacheFile(j))))) { console.error("Set OPENROUTER_API_KEY in the environment."); process.exit(1); }
async function record(j) {
  if (CACHE && j.mid && existsSync(cacheFile(j))) return cutMiddle(j, readFileSync(cacheFile(j)));
  const body = { model, input: j.text, voice: j.voice, response_format: "mp3" };
  if (instructions) body.instructions = instructions;
  for (let attempt = 0; attempt < 5; attempt++) {
    const r = await fetch("https://openrouter.ai/api/v1/audio/speech", {
      method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", "X-Title": "SFO Tower sim voice bake" },
      body: JSON.stringify(body) });
    if (r.ok) {
      const buf = Buffer.from(await r.arrayBuffer());
      mkdirSync(dirname(j.file), { recursive: true });
      if (j.mid) { if (CACHE) writeFileSync(cacheFile(j), buf); return cutMiddle(j, buf); }
      if (ffmpeg) {
        const raw = j.file + ".raw.mp3"; writeFileSync(raw, buf);
        const trim = "silenceremove=start_periods=1:start_threshold=-42dB:start_silence=0.02,areverse,silenceremove=start_periods=1:start_threshold=-42dB:start_silence=0.04,areverse";
        const af = trim + (tempoFor(j.role) !== 1 ? ",atempo=" + tempoFor(j.role) : "");
        try { execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", raw, "-af", af, "-ac", "1", "-ar", "22050", "-b:a", "40k", j.file]); unlinkSync(raw); }
        catch { renameSync(raw, j.file); }
      } else writeFileSync(j.file, buf);
      return true;
    }
    const msg = await r.text();
    if (r.status === 401 || r.status === 402 || r.status === 403) { console.error(`\n${r.status}: ${msg.slice(0, 300)}`); process.exit(1); }
    if (r.status === 400) { console.error(`\n400 for ${j.role}/${j.id} (${j.voice}): ${msg.slice(0, 300)}`); return false; }
    await new Promise((res) => setTimeout(res, 1000 * 2 ** attempt));
  }
  console.error(`\ngave up on ${j.role}/${j.id}`); return false;
}

// The middle of three repetitions. Each repetition sounds like the plain recording of the word (same voice, same
// phonemes; only the pitch contour differs), so the plain clip is used as a template: subsequence DTW over cepstral
// frames finds where it matches in the run, the three best non-overlapping matches are the three repetitions, and
// the middle one is cut, with its edges moved to the nearest quiet frame and short fades.
const SR = 16000, HOP = 160, WIN = 400, NFFT = 512;
function pcm16k(file) {
  const b = execFileSync("ffmpeg", ["-loglevel", "error", "-i", file, "-f", "f32le", "-ac", "1", "-ar", String(SR), "-"], { maxBuffer: 1 << 26 });
  return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
}
function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) { let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
  for (let len = 2; len <= n; len <<= 1) {
    const a = -2 * Math.PI / len;
    for (let i = 0; i < n; i += len) for (let k = 0; k < len / 2; k++) {
      const c = Math.cos(a * k), s = Math.sin(a * k), xr = re[i + k + len / 2], xi = im[i + k + len / 2];
      const tr = xr * c - xi * s, ti = xr * s + xi * c;
      re[i + k + len / 2] = re[i + k] - tr; im[i + k + len / 2] = im[i + k] - ti; re[i + k] += tr; im[i + k] += ti;
    }
  }
}
const MEL = (() => {            // 26 triangular bands, 100-4000 Hz
  const m = (f) => 2595 * Math.log10(1 + f / 700), fi = (x) => 700 * (10 ** (x / 2595) - 1), lo = m(100), hi = m(4000);
  const pts = Array.from({ length: 28 }, (_, i) => Math.round(fi(lo + (hi - lo) * i / 27) / SR * NFFT));
  return Array.from({ length: 26 }, (_, b) => [pts[b], pts[b + 1], pts[b + 2]]);
})();
function features(x) {          // per 10 ms frame: 12 cepstral coefficients (no c0, so level does not matter) and the energy
  const out = [], hann = Float32Array.from({ length: WIN }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (WIN - 1)));
  for (let s = 0; s + WIN <= x.length; s += HOP) {
    const re = new Float64Array(NFFT), im = new Float64Array(NFFT); let e = 0;
    for (let i = 0; i < WIN; i++) { re[i] = x[s + i] * hann[i]; e += x[s + i] * x[s + i]; }
    fft(re, im);
    const mel = MEL.map(([a, c, b]) => { let v = 1e-9; for (let k = a; k <= b; k++) { const w = k <= c ? (k - a) / Math.max(1, c - a) : (b - k) / Math.max(1, b - c); v += w * (re[k] * re[k] + im[k] * im[k]); } return Math.log(v); });
    const cep = []; for (let q = 1; q <= 12; q++) { let v = 0; for (let b = 0; b < 26; b++) v += mel[b] * Math.cos(Math.PI * q * (b + 0.5) / 26); cep.push(v); }
    out.push({ cep, e: Math.sqrt(e / WIN) });
  }
  return out;
}
function matches(tpl, run) {    // subsequence DTW: for each end frame in the run, the best-aligned start and normalised cost
  const N = tpl.length, M = run.length, d = (i, j) => { let v = 0; for (let q = 0; q < 12; q++) { const t = tpl[i].cep[q] - run[j].cep[q]; v += t * t; } return Math.sqrt(v); };
  let prev = new Float64Array(M), prevS = new Int32Array(M), prevL = new Int32Array(M);
  for (let j = 0; j < M; j++) { prev[j] = d(0, j); prevS[j] = j; prevL[j] = 1; }
  for (let i = 1; i < N; i++) {
    const cur = new Float64Array(M), curS = new Int32Array(M), curL = new Int32Array(M);
    for (let j = 0; j < M; j++) {
      let best = prev[j], s = prevS[j], l = prevL[j];                                 // template advances, run waits
      if (j > 0 && prev[j - 1] <= best) { best = prev[j - 1]; s = prevS[j - 1]; l = prevL[j - 1]; }   // both advance
      if (j > 0 && cur[j - 1] < best) { best = cur[j - 1]; s = curS[j - 1]; l = curL[j - 1]; }      // run advances
      cur[j] = best + d(i, j); curS[j] = s; curL[j] = l + 1;
    }
    prev = cur; prevS = curS; prevL = curL;
  }
  return Array.from({ length: M }, (_, j) => ({ end: j, start: prevS[j], cost: prev[j] / prevL[j] }));
}
function cutMiddle(j, buf) {
  if (!ffmpeg) return false;
  const plain = join(OUT, j.role, j.id + ".mp3");
  if (!existsSync(plain)) { console.error(`\nmid ${j.role}/${j.id}: record the plain clip first`); return false; }
  mkdirSync(dirname(j.file), { recursive: true });
  const raw = j.file + ".raw.mp3"; writeFileSync(raw, buf);
  try {
    const tpl = features(pcm16k(plain)), run = features(pcm16k(raw));
    const W = tpl.length * tempoFor(j.role);                          // the plain clip is stored sped up
    // a voice may read the run much faster than the lone word, so also judge length by a third of the voiced run
    const emax = Math.max(...run.map((f) => f.e)); let ra = run.findIndex((f) => f.e > emax * 0.08), rz = run.length - 1;
    while (rz > ra && run[rz].e < emax * 0.08) rz--;
    const S = (rz - ra + 1) / 3 * 0.85, Lmin = Math.min(W * 0.55, S * 0.7);
    // candidate matches of word length, best first, no two overlapping
    const cand = matches(tpl, run).filter((m) => { const L = m.end - m.start + 1; return L > Lmin && L < W * 1.5; }).sort((p, q) => p.cost - q.cost);
    // shrink each match to its voiced frames (a path can wander into the gap), then allow a little overlap
    const voiced = (m) => { let a = m.start, z = m.end; while (a < z && run[a].e < emax * 0.06) a++; while (z > a && run[z].e < emax * 0.06) z--; return { ...m, start: a, end: z }; };
    const picked = [];
    for (const c of cand) {
      const m = voiced(c);
      if (picked.every((p) => Math.min(m.end, p.end) - Math.max(m.start, p.start) < 6)) picked.push(m);
      if (picked.length === 3) break;
    }
    if (picked.length < 3) throw new Error("did not find three repetitions" + (process.env.MID_DEBUG ? ` W=${W.toFixed(0)} S=${S.toFixed(0)} Lmin=${Lmin.toFixed(0)} n=${run.length} cand=${cand.length} picked=${JSON.stringify(picked.map((m) => [m.start, m.end, +m.cost.toFixed(1)]))} top=${JSON.stringify(cand.slice(0, 5).map((m) => [m.start, m.end, +m.cost.toFixed(1)]))}` : ""));
    picked.sort((p, q) => p.start - q.start);
    const mid = picked[1];
    if (mid.cost > picked[0].cost * 1.6 && mid.cost > picked[2].cost * 1.6) throw new Error("middle match is poor");
    // move each edge to the quietest frame within 40 ms outside, but not into a neighbouring repetition
    const quiet = (from, to) => { let b = from; for (let k = Math.min(from, to); k <= Math.max(from, to); k++) if (run[k] && run[k].e < run[b].e) b = k; return b; };
    const a = quiet(mid.start, Math.max(picked[0].end + 1, mid.start - 4)), z = quiet(mid.end, Math.min(picked[2].start - 1, mid.end + 4));
    const t0 = a * HOP / SR, t1 = (z + 1) * HOP / SR + (WIN - HOP) / SR;
    if (t1 - t0 < 0.08) throw new Error("cut window collapsed");
    const af = `afade=t=in:d=0.01,afade=t=out:st=${Math.max(0, t1 - t0 - 0.02).toFixed(3)}:d=0.02` +
      ",silenceremove=start_periods=1:start_threshold=-40dB,areverse,silenceremove=start_periods=1:start_threshold=-40dB,areverse" +
      (tempoFor(j.role) !== 1 ? ",atempo=" + tempoFor(j.role) : "");
    mkdirSync(dirname(j.file), { recursive: true });
    execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-ss", t0.toFixed(3), "-to", t1.toFixed(3), "-i", raw, "-af", af, "-ac", "1", "-ar", "22050", "-b:a", "40k", j.file]);
    // a mid-sentence word is shorter than the sentence-final one, but not by this much: likely a syllable got lost
    const dur = (f) => +execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", f]).toString();
    const got = dur(j.file), ratio = got / dur(plain), vsRun = got * tempoFor(j.role) / (S * HOP / SR);
    if (ratio < 0.45 || (ratio < 0.62 && vsRun < 0.75) || ratio > 1.35) { unlinkSync(j.file); throw new Error(`cut is ${ratio.toFixed(2)}x the plain clip, ${vsRun.toFixed(2)}x a third of the run`); }
    unlinkSync(raw); return true;
  } catch (e) {
    for (const f of [raw, j.file]) { try { unlinkSync(f); } catch { /* not there */ } }
    console.error(`\nmid ${j.role}/${j.id}: ${e.message}`); return false;
  }
}

let done = 0, failed = 0;
const N = +opt("parallel", 4);
const queue = [...jobs];
await Promise.all(Array.from({ length: N }, async () => {
  while (queue.length) {
    const j = queue.shift();
    if (!(await record(j))) failed++;
    done++;
    if (done % 10 === 0 || done === jobs.length) process.stdout.write(`\r${done}/${jobs.length} recorded${failed ? `, ${failed} failed` : ""}   `);
  }
}));
if (jobs.length) process.stdout.write("\n");

// manifest: a clip is listed if every speaking voice has it (the alert voice only needs its own subset)
const speaking = Object.keys(voices).filter((r) => r !== "alert");
const clips = Object.keys(VOCAB).filter((id) => speaking.every((r) => existsSync(join(OUT, r, id + ".mp3"))));
let prev = {}; try { prev = JSON.parse(readFileSync(join(OUT, "manifest.json"), "utf8")); } catch { /* first run */ }
if (prev.clips && (prev.tempo || 1) !== TEMPO && jobs.length && !flag("force")) {
  console.error(`warning: the existing clips are at tempo ${prev.tempo || 1} and the new ones at ${TEMPO}; run --retempo or --force.`);
}
const mid = Object.fromEntries(speaking.map((r) => [r, MID.filter((id) => existsSync(join(OUT, r, "mid", id + ".mp3")))]));  // per voice: cuts that failed fall back
const manifest = { model, format: "mp3", tempo: ffmpeg ? TEMPO : 1, voices: { ...(prev.voices || {}), ...voices }, clips, mid, made: new Date().toISOString() };
mkdirSync(OUT, { recursive: true });
writeFileSync(join(OUT, "manifest.json"), JSON.stringify(manifest, null, 1));
console.log(`manifest: ${clips.length}/${Object.keys(VOCAB).length} clips, ${Object.values(mid).reduce((n, l) => n + l.length, 0)}/${MID.length * speaking.length} mid-sentence forms, for ${speaking.length} voices${voices.alert ? " + alert" : ""}.`);
