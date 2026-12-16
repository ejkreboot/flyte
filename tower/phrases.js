/*
 * Radio phraseology for the SFO tower sim.
 *
 * Every transmission is built as a list of tokens. A token is either a clip id from VOCAB (a word or
 * stock phrase that the voice library has a recording of) or "," (a short breath pause). The same
 * tokens give the spoken text for live or device speech, and the display text is built alongside.
 *
 * VOCAB is also read by bake_voices.mjs, which records one clip per entry per voice through OpenRouter.
 */
(function (root) {
"use strict";

const DIGITS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "niner"];
const TEENS = ["ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
const ALPHA = { A: "Alpha", B: "Bravo", C: "Charlie", D: "Delta", E: "Echo", F: "Foxtrot", G: "Golf", H: "Hotel",
  I: "India", J: "Juliett", K: "Kilo", L: "Lima", M: "Mike", N: "November", O: "Oscar", P: "Papa", Q: "Quebec",
  R: "Romeo", S: "Sierra", T: "Tango", U: "Uniform", V: "Victor", W: "Whiskey", X: "X-ray", Y: "Yankee", Z: "Zulu" };

// Airlines: ICAO code, radio telephony, gate areas (approximate), fleet, whether long-haul types fly as heavy.
const AIRLINES = [
  { icao: "UAL", tel: "United", areas: "EFC", fleet: ["B738", "B739", "B38M", "A320", "A319", "B753"], w: 22 },
  { icao: "UAL", tel: "United", areas: "G", fleet: ["B772", "B789", "B77W", "B78X"], w: 6 },
  { icao: "SKW", tel: "Skywest", areas: "EF", fleet: ["E75L", "CRJ7"], w: 8 },
  { icao: "ASA", tel: "Alaska", areas: "BD", fleet: ["B739", "B738", "B39M", "A21N"], w: 7 },
  { icao: "AAL", tel: "American", areas: "D", fleet: ["A321", "B738", "A21N"], w: 5 },
  { icao: "DAL", tel: "Delta", areas: "C", fleet: ["A321", "B739", "A21N", "B752"], w: 5 },
  { icao: "SWA", tel: "Southwest", areas: "B", fleet: ["B737", "B38M"], w: 5 },
  { icao: "JBU", tel: "JetBlue", areas: "C", fleet: ["A320", "A21N"], w: 3 },
  { icao: "HAL", tel: "Hawaiian", areas: "B", fleet: ["A21N", "A332"], w: 2 },
  { icao: "ACA", tel: "Air Canada", areas: "A", fleet: ["A320", "B38M", "A21N"], w: 2 },
  { icao: "BAW", tel: "Speedbird", areas: "A", fleet: ["B77W", "A35K"], w: 1 },
  { icao: "DLH", tel: "Lufthansa", areas: "G", fleet: ["A359", "B748"], w: 1 },
  { icao: "AFR", tel: "Air France", areas: "A", fleet: ["B77W", "A359"], w: 1 },
  { icao: "KLM", tel: "KLM", areas: "A", fleet: ["B789", "B77W"], w: 1 },
  { icao: "CPA", tel: "Cathay", areas: "A", fleet: ["A35K", "B77W"], w: 1 },
  { icao: "SIA", tel: "Singapore", areas: "G", fleet: ["A359"], w: 1 },
  { icao: "QFA", tel: "Qantas", areas: "A", fleet: ["B789"], w: 1 },
  { icao: "ANZ", tel: "New Zealand", areas: "G", fleet: ["B789"], w: 1 },
  { icao: "EVA", tel: "Eva", areas: "G", fleet: ["B77W"], w: 1 },
  { icao: "KAL", tel: "Korean Air", areas: "A", fleet: ["B77W", "B789"], w: 1 },
  { icao: "ANA", tel: "All Nippon", areas: "G", fleet: ["B789", "B77W"], w: 1 },
  { icao: "JAL", tel: "Japan Air", areas: "A", fleet: ["B789"], w: 1 },
  { icao: "UAE", tel: "Emirates", areas: "A", fleet: ["A388", "B77W"], w: 1 },
  { icao: "EIN", tel: "Shamrock", areas: "A", fleet: ["A333", "A21N"], w: 1 },
  { icao: "VIR", tel: "Virgin", areas: "A", fleet: ["A35K", "B789"], w: 1 },
  { icao: "THY", tel: "Turkish", areas: "G", fleet: ["B77W"], w: 1 },
  { icao: "PAL", tel: "Philippine", areas: "A", fleet: ["B77W"], w: 1 },
];

// Types: wingspan and length (m), wake (L/M/H/J), approach speed (kt), rotate speed (kt)
const TYPES = {
  E75L: { span: 26, len: 31.7, wake: "M", vapp: 128, vr: 135 },
  CRJ7: { span: 23.2, len: 32.5, wake: "M", vapp: 135, vr: 140 },
  A319: { span: 35.8, len: 33.8, wake: "M", vapp: 130, vr: 140 },
  A320: { span: 35.8, len: 37.6, wake: "M", vapp: 135, vr: 145 },
  A321: { span: 35.8, len: 44.5, wake: "M", vapp: 140, vr: 150 },
  A21N: { span: 35.8, len: 44.5, wake: "M", vapp: 140, vr: 150 },
  B737: { span: 34.3, len: 33.6, wake: "M", vapp: 135, vr: 145 },
  B738: { span: 35.8, len: 39.5, wake: "M", vapp: 142, vr: 150 },
  B739: { span: 35.8, len: 42.1, wake: "M", vapp: 145, vr: 152 },
  B38M: { span: 35.9, len: 39.5, wake: "M", vapp: 142, vr: 150 },
  B39M: { span: 35.9, len: 42.2, wake: "M", vapp: 145, vr: 152 },
  B752: { span: 38, len: 47.3, wake: "M", vapp: 137, vr: 145 },
  B753: { span: 38, len: 54.4, wake: "M", vapp: 142, vr: 150 },
  A332: { span: 60.3, len: 58.8, wake: "H", vapp: 140, vr: 150 },
  A333: { span: 60.3, len: 63.7, wake: "H", vapp: 140, vr: 152 },
  A359: { span: 64.8, len: 66.8, wake: "H", vapp: 140, vr: 155 },
  A35K: { span: 64.8, len: 73.8, wake: "H", vapp: 145, vr: 160 },
  B772: { span: 60.9, len: 63.7, wake: "H", vapp: 140, vr: 155 },
  B77W: { span: 64.8, len: 73.9, wake: "H", vapp: 149, vr: 165 },
  B789: { span: 60.1, len: 62.8, wake: "H", vapp: 145, vr: 155 },
  B78X: { span: 60.1, len: 68.3, wake: "H", vapp: 150, vr: 160 },
  B748: { span: 68.4, len: 76.3, wake: "H", vapp: 155, vr: 170 },
  A388: { span: 79.8, len: 72.7, wake: "J", vapp: 140, vr: 160 },
};

const FREQ = { TWR: "120.5", GND: "121.8", DEP: "135.1" };

// ---------- vocabulary (clip id -> words) ----------
const VOCAB = {};
DIGITS.forEach((w, i) => { VOCAB["n" + i] = w; });
for (let i = 10; i < 100; i++) VOCAB["n" + i] = i < 20 ? TEENS[i - 10] : TENS[(i / 10) | 0] + (i % 10 ? "-" + ["", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"][i % 10] : "");
VOCAB.hundred = "hundred"; VOCAB.thousand = "thousand"; VOCAB.point = "point";
for (const k in ALPHA) VOCAB["L" + k] = ALPHA[k];
const telSeen = new Set();
for (const a of AIRLINES) { if (!telSeen.has(a.tel)) { telSeen.add(a.tel); VOCAB["al_" + a.icao] = a.tel; } }
VOCAB.rw_28L = "two eight left"; VOCAB.rw_28R = "two eight right";
VOCAB.rw_01L = "one left"; VOCAB.rw_01R = "one right";
VOCAB.rw_10L = "one zero left"; VOCAB.rw_10R = "one zero right"; VOCAB.rw_19L = "one niner left"; VOCAB.rw_19R = "one niner right";
Object.assign(VOCAB, {
  heavy: "heavy", super: "super",
  sfo_ground: "San Francisco Ground", sfo_tower: "San Francisco Tower", ground: "Ground", tower: "Tower",
  runway: "runway", runways: "runways", and: "and", at: "at", via: "via", gate: "gate", wind: "wind", calm: "calm",
  gusts: "gusts", number: "number",
  cleared_to_land: "cleared to land", cleared_for_takeoff: "cleared for takeoff", line_up_and_wait: "line up and wait",
  hold_short: "hold short", hold_short_runway: "hold short runway", holding_short: "holding short",
  taxi_via: "taxi via", taxi_to_gate: "taxi to gate", pushback_approved: "pushback approved",
  hold_position: "hold position", holding_position: "holding position", continue_taxi: "continue taxi",
  continuing: "continuing", cross_runway: "cross runway", crossing_runway: "crossing runway",
  contact_tower: "contact tower, one two zero point five", contact_ground: "contact ground, one two one point eight",
  contact_departure: "contact NorCal departure, good day", over_to_tower: "over to tower",
  over_to_ground: "over to ground", norcal_good_day: "NorCal departure, good day",
  go_around: "go around", going_around: "going around", continue: "continue", roger: "roger", wilco: "wilco",
  mile_final: "mile final", ready_to_push: "ready to push", with_information: "with information",
  ready_to_taxi: "ready to taxi", ready_for_departure: "ready for departure", clear_of: "clear of",
  to_gate: "to the gate", request_freq_change: "request frequency change", unable_traffic: "traffic ahead, unable to continue",
  say_again: "say again", expect_delay: "expect delay", cancel_takeoff_clr: "cancel takeoff clearance",
  holding_in_position: "holding in position", good_day: "good day", short_final: "short final",
  traffic_on_runway: "traffic on the runway", affirm: "affirm", negative: "negative",
  // alert voice
  warning: "warning", occupied: "occupied", traffic: "traffic", arrival: "arrival", departure: "departure",
  conflict: "conflict", collision: "collision",
});

// ---------- number helpers ----------
const dig = (s) => String(s).split("").filter((c) => /\d/.test(c)).map((c) => "n" + c);
function group(n) {           // flight numbers and gate numbers, spoken in groups the way pilots say them
  n = +n;
  if (n < 100) return ["n" + n];
  if (n < 1000) {
    const h = (n / 100) | 0, r = n % 100;
    if (r === 0) return ["n" + h, "hundred"];
    return r < 10 ? ["n" + h, "n0", "n" + r] : ["n" + h, "n" + r];
  }
  const a = (n / 100) | 0, r = n % 100;
  if (n % 1000 === 0) return ["n" + n / 1000, "thousand"];
  if (r === 0) return ["n" + a, "hundred"];
  return r < 10 ? ["n" + a, "n0", "n" + r] : ["n" + a, "n" + r];
}
function phon(name) {        // taxiway / gate names: letters phonetic, digits grouped
  const out = []; const m = String(name).match(/[A-Z]+|\d+/g) || [];
  for (const p of m) {
    if (/\d/.test(p)) out.push(...(p.length > 1 && p[0] === "0" ? dig(p) : group(p)));
    else for (const c of p) out.push("L" + c);
  }
  return out;
}
function rwTok(des) { return "rw_" + des; }
function rwTxt(des) { return des.replace(/^0/, ""); }

// ---------- message builder ----------
class Msg {
  constructor(who, freq) { this.who = who; this.freq = freq; this.text = []; this.tokens = []; }
  // add display text and its tokens
  say(text, ...tokens) { if (text) this.text.push(text); this.tokens.push(...tokens.flat()); return this; }
  pause() { this.tokens.push(","); return this; }
  done(endText = ".") {
    let t = this.text.join(" ").replace(/\s+,/g, ",").replace(/,\s*$/, "");
    this.display = t.charAt(0).toUpperCase() + t.slice(1) + endText;
    while (this.tokens[this.tokens.length - 1] === ",") this.tokens.pop();
    this.spoken = this.tokens.map((k) => (k === "," ? "," : VOCAB[k] || k)).join(" ").replace(/ ,/g, ",");
    return this;
  }
}

function csTokens(ac) { const t = ["al_" + ac.tel_key, ...group(ac.num)]; if (ac.wake === "H") t.push("heavy"); if (ac.wake === "J") t.push("super"); return t; }
function csText(ac) { return ac.tel + " " + ac.num + (ac.wake === "H" ? " heavy" : ac.wake === "J" ? " super" : ""); }
function windTokens(w) {
  if (w.spd < 3) return { text: "wind calm", tok: ["wind", "calm"] };
  const d = String(Math.round(w.dir / 10) * 10).padStart(3, "0");
  const tok = ["wind", ...dig(d), "at", ...dig(w.spd)];
  let text = `wind ${d} at ${w.spd}`;
  if (w.gust) { tok.push("gusts", ...dig(w.gust)); text += ` gusts ${w.gust}`; }
  return { text, tok };
}
function viaTokens(via) {
  const tok = []; via.forEach((v, i) => { if (i) tok.push(","); tok.push(...phon(v)); });
  return { text: via.join(", "), tok };
}

// Controller transmissions. `ac` = aircraft, other args as needed. Each returns a finished Msg.
const ATC = {
  push(ac) { return new Msg("atc", "GND").say(csText(ac) + ",", csTokens(ac)).pause().say("pushback approved", "pushback_approved").done(); },
  holdPos(ac) { return new Msg("atc", ac.freq).say(csText(ac) + ",", csTokens(ac)).pause().say("hold position", "hold_position").done(); },
  holdGate(ac) { return new Msg("atc", "GND").say(csText(ac) + ",", csTokens(ac)).pause().say("hold position, expect delay", "hold_position", ",", "expect_delay").done(); },
  contTaxi(ac) { return new Msg("atc", ac.freq).say(csText(ac) + ",", csTokens(ac)).pause().say("continue taxi", "continue_taxi").done(); },
  taxiRwy(ac, rwy, via, holdShort) {
    const m = new Msg("atc", "GND").say(csText(ac) + ",", csTokens(ac)).pause()
      .say(`runway ${rwTxt(rwy)},`, "runway", rwTok(rwy)).pause();
    const v = viaTokens(via); m.say("taxi via " + v.text, "taxi_via", v.tok);
    if (holdShort) m.pause().say(`, hold short runway ${rwTxt(holdShort)}`, "hold_short_runway", rwTok(holdShort));
    return m.done();
  },
  taxiGate(ac, gate, via, holdShort) {
    const m = new Msg("atc", "GND").say(csText(ac) + ",", csTokens(ac)).pause().say("taxi to gate " + gate, "taxi_to_gate", phon(gate));
    if (via.length) { const v = viaTokens(via); m.pause().say("via " + v.text, "via", v.tok); }
    if (holdShort) m.pause().say(`, hold short runway ${rwTxt(holdShort)}`, "hold_short_runway", rwTok(holdShort));
    return m.done();
  },
  cross(ac, rwys) {
    const m = new Msg("atc", ac.freq).say(csText(ac) + ",", csTokens(ac)).pause();
    if (rwys.length > 1) m.say("cross runway " + rwys.map(rwTxt).join(" and "), "cross_runway", rwTok(rwys[0]), "and", rwTok(rwys[1]));
    else m.say("cross runway " + rwTxt(rwys[0]), "cross_runway", rwTok(rwys[0]));
    return m.done();
  },
  toTower(ac) { return new Msg("atc", "GND").say(csText(ac) + ",", csTokens(ac)).pause().say("contact tower 120.5", "contact_tower").done(); },
  toGround(ac) { return new Msg("atc", "TWR").say(csText(ac) + ",", csTokens(ac)).pause().say("contact ground 121.8", "contact_ground").done(); },
  toDeparture(ac) { return new Msg("atc", "TWR").say(csText(ac) + ",", csTokens(ac)).pause().say("contact NorCal departure, good day", "contact_departure").done(); },
  luaw(ac, rwy) { return new Msg("atc", "TWR").say(csText(ac) + ",", csTokens(ac)).pause().say(`runway ${rwTxt(rwy)}, line up and wait`, "runway", rwTok(rwy), ",", "line_up_and_wait").done(); },
  cto(ac, rwy, wind) {
    const w = windTokens(wind);
    return new Msg("atc", "TWR").say(csText(ac) + ",", csTokens(ac)).pause().say(w.text + ",", w.tok).pause()
      .say(`runway ${rwTxt(rwy)}, cleared for takeoff`, "runway", rwTok(rwy), ",", "cleared_for_takeoff").done();
  },
  cancelTo(ac) { return new Msg("atc", "TWR").say(csText(ac) + ",", csTokens(ac)).pause().say("cancel takeoff clearance, hold position", "cancel_takeoff_clr", ",", "hold_position").done(); },
  holdShort(ac, rwy) { return new Msg("atc", ac.freq).say(csText(ac) + ",", csTokens(ac)).pause().say("hold short runway " + rwTxt(rwy), "hold_short_runway", rwTok(rwy)).done(); },
  ctl(ac, rwy, wind) {
    const w = windTokens(wind);
    return new Msg("atc", "TWR").say(csText(ac) + ",", csTokens(ac)).pause().say(w.text + ",", w.tok).pause()
      .say(`runway ${rwTxt(rwy)}, cleared to land`, "runway", rwTok(rwy), ",", "cleared_to_land").done();
  },
  cont(ac, n) {
    const m = new Msg("atc", "TWR").say(csText(ac) + ",", csTokens(ac)).pause().say("continue", "continue");
    if (n > 1) m.pause().say(", number " + n, "number", "n" + Math.min(n, 9));
    return m.done();
  },
  ga(ac) { return new Msg("atc", "TWR").say(csText(ac) + ",", csTokens(ac)).pause().say("go around", "go_around").done("!"); },
};

// Pilot transmissions
const PILOT = {
  pushReq(ac, gate, info) {
    return new Msg("pilot", "GND").say("San Francisco Ground,", "sfo_ground").pause().say(csText(ac) + ",", csTokens(ac)).pause()
      .say("gate " + gate + ",", "gate", phon(gate)).pause().say("ready to push", "ready_to_push").pause()
      .say("with information " + ALPHA[info], "with_information", "L" + info).done();
  },
  taxiReq(ac) { return new Msg("pilot", "GND").say("Ground,", "ground").pause().say(csText(ac) + ",", csTokens(ac)).pause().say("ready to taxi", "ready_to_taxi").done(); },
  arrGround(ac, rwy, exit, holdShort, gate) {
    const m = new Msg("pilot", "GND").say("Ground,", "ground").pause().say(csText(ac) + ",", csTokens(ac)).pause()
      .say("clear of " + rwTxt(rwy), "clear_of", rwTok(rwy));
    if (exit) m.say("at " + exit, "at", phon(exit));
    if (holdShort) m.pause().say(", holding short " + rwTxt(holdShort), "holding_short", rwTok(holdShort));
    m.pause().say(", to the gate", "to_gate");
    return m.done();
  },
  holdingShort(ac, freq, rwy, at) {
    const m = new Msg("pilot", freq).say(freq === "TWR" ? "Tower," : "Ground,", freq === "TWR" ? "tower" : "ground").pause()
      .say(csText(ac) + ",", csTokens(ac)).pause().say("holding short " + rwTxt(rwy), "holding_short", rwTok(rwy));
    if (at) m.say("at " + at, "at", phon(at));
    return m.done();
  },
  readyDep(ac, rwy) {
    return new Msg("pilot", "TWR").say("Tower,", "tower").pause().say(csText(ac) + ",", csTokens(ac)).pause()
      .say("holding short " + rwTxt(rwy) + ",", "holding_short", rwTok(rwy)).pause().say("ready for departure", "ready_for_departure").done();
  },
  final(ac, miles, rwy, first) {
    const m = new Msg("pilot", "TWR");
    if (first) m.say("San Francisco Tower,", "sfo_tower").pause(); else m.say("Tower,", "tower").pause();
    return m.say(csText(ac) + ",", csTokens(ac)).pause().say(`${miles} mile final ${rwTxt(rwy)}`, "n" + miles, "mile_final", rwTok(rwy)).done();
  },
  goingAround(ac, why) {
    const m = new Msg("pilot", "TWR").say(csText(ac) + ",", csTokens(ac)).pause().say("going around", "going_around");
    if (why) m.pause().say(", traffic on the runway", "traffic_on_runway");
    return m.done();
  },
  clearRwy(ac, rwy) { return new Msg("pilot", "TWR").say("Tower,", "tower").pause().say(csText(ac) + ",", csTokens(ac)).pause().say("clear of " + rwTxt(rwy), "clear_of", rwTok(rwy)).done(); },
  freqChange(ac) { return new Msg("pilot", "TWR").say("Tower,", "tower").pause().say(csText(ac) + ",", csTokens(ac)).pause().say("request frequency change", "request_freq_change").done(); },
  blocked(ac) { return new Msg("pilot", ac.freq).say(ac.freq === "TWR" ? "Tower," : "Ground,", ac.freq === "TWR" ? "tower" : "ground").pause().say(csText(ac) + ",", csTokens(ac)).pause().say("traffic ahead, unable to continue", "unable_traffic").done(); },
  // readbacks: phrase first, callsign last
  rb(ac, freq, text, tokens) { return new Msg("pilot", freq).say(text + ",", tokens).pause().say(csText(ac), csTokens(ac)).done(); },
};

const RB = {
  push: (ac) => PILOT.rb(ac, "GND", "pushback approved", ["pushback_approved"]),
  holdPos: (ac) => PILOT.rb(ac, ac.freq, "holding position", ["holding_position"]),
  contTaxi: (ac) => PILOT.rb(ac, ac.freq, "continue taxi", ["continuing"]),
  taxiRwy: (ac, rwy, via, hs) => {
    const v = viaTokens(via);
    const tok = ["runway", rwTok(rwy), ",", "via", ...v.tok]; let t = `runway ${rwTxt(rwy)} via ${v.text}`;
    if (hs) { tok.push(",", "hold_short", rwTok(hs)); t += `, hold short ${rwTxt(hs)}`; }
    return PILOT.rb(ac, "GND", t, tok);
  },
  taxiGate: (ac, gate, via, hs) => {
    const tok = ["taxi_to_gate", ...phon(gate)]; let t = "to gate " + gate;
    if (via.length) { const v = viaTokens(via); tok.push(",", "via", ...v.tok); t += " via " + v.text; }
    if (hs) { tok.push(",", "hold_short", rwTok(hs)); t += `, hold short ${rwTxt(hs)}`; }
    return PILOT.rb(ac, "GND", t, tok);
  },
  cross: (ac, rwys) => PILOT.rb(ac, ac.freq, "crossing " + rwys.map(rwTxt).join(" and "), ["crossing_runway", rwTok(rwys[0]), ...(rwys[1] ? ["and", rwTok(rwys[1])] : [])]),
  toTower: (ac) => PILOT.rb(ac, "GND", "over to tower", ["over_to_tower"]),
  toGround: (ac) => PILOT.rb(ac, "TWR", "over to ground", ["over_to_ground"]),
  toDeparture: (ac) => PILOT.rb(ac, "TWR", "NorCal departure, good day", ["norcal_good_day"]),
  luaw: (ac, rwy) => PILOT.rb(ac, "TWR", "line up and wait " + rwTxt(rwy), ["line_up_and_wait", rwTok(rwy)]),
  cto: (ac, rwy) => PILOT.rb(ac, "TWR", "cleared for takeoff " + rwTxt(rwy), ["cleared_for_takeoff", rwTok(rwy)]),
  cancelTo: (ac) => PILOT.rb(ac, "TWR", "holding in position", ["holding_in_position"]),
  holdShort: (ac, rwy) => PILOT.rb(ac, ac.freq, "holding short " + rwTxt(rwy), ["holding_short", rwTok(rwy)]),
  ctl: (ac, rwy) => PILOT.rb(ac, "TWR", "cleared to land " + rwTxt(rwy), ["cleared_to_land", rwTok(rwy)]),
  cont: (ac) => PILOT.rb(ac, "TWR", "continue", ["continue"]),
  ga: (ac) => PILOT.rb(ac, "TWR", "going around", ["going_around"]),
};

const ALERT = {
  occupied(rwy) { return new Msg("alert", "").say("Warning, runway " + rwTxt(rwy) + " occupied", "warning", ",", "runway", rwTok(rwy), "occupied").done("!"); },
  conflict(rwy) { return new Msg("alert", "").say("Warning, runway " + rwTxt(rwy) + " conflict", "warning", ",", "runway", rwTok(rwy), "conflict").done("!"); },
  collision() { return new Msg("alert", "").say("Collision", "collision").done("!"); },
};

// Words that are usually spoken mid-sentence. Each also has a "mid" recording (read in a run of three, keeping the
// middle one) with level, continuing intonation; the plain clip, read as a sentence, falls and is kept for the last
// word before a pause.
const MID = Object.keys(VOCAB).filter((k) => /^(n\d+|L[A-Z]|al_|rw_)/.test(k) ||
  ["hundred", "thousand", "point", "heavy", "super", "runway", "and", "at", "via", "gate", "wind", "gusts", "number"].includes(k));
const PHRASES = { VOCAB, MID, ALPHA, AIRLINES, TYPES, FREQ, ATC, PILOT, RB, ALERT, group, phon, dig, rwTxt, Msg };
if (typeof module !== "undefined" && module.exports) module.exports = PHRASES; else root.PHRASES = PHRASES;
})(typeof window !== "undefined" ? window : globalThis);
