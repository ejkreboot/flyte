/*
 * SFO surface model for the tower sim: the taxi graph baked by model/build_tower.py, runway zones,
 * taxi routing, hold-short points, runway exits, stands and pushback paths.
 * Frame: x = metres east, y = metres north of the runway 28L threshold.
 */
(function (root) {
"use strict";
const D2R = Math.PI / 180;
// the designator spoken for each runway in the West Plan (land 28L/28R, depart 1L/1R)
const ACTIVE = { "10R/28L": "28L", "10L/28R": "28R", "01R/19L": "01R", "01L/19R": "01L" };

const F = {};
F.ACTIVE = ACTIVE;

F.init = function (j) {
  F.nodes = j.nodes.map(([x, y]) => ({ x, y }));
  F.holdDist = j.holdDist;
  F.E = []; F.adj = F.nodes.map(() => []);
  for (const [u, v, kind, name] of j.edges) {
    const a = F.nodes[u], b = F.nodes[v];
    const e = { i: F.E.length, u, v, kind, name, len: Math.hypot(b.x - a.x, b.y - a.y) };
    F.E.push(e); F.adj[u].push(e); F.adj[v].push(e);
  }
  F.rw = {}; F.pairs = {};
  for (const des in j.runways) {
    const r = j.runways[des];
    const thr = { x: r.thr[0], y: r.thr[1] }, end = { x: r.end[0], y: r.end[1] };
    const L = Math.hypot(end.x - thr.x, end.y - thr.y);
    const rr = { des, pair: r.pair, thr, end, len: L, hdg: r.hdg, ux: (end.x - thr.x) / L, uy: (end.y - thr.y) / L, chain: r.chain };
    rr.chainS = r.chain.map((n) => (F.nodes[n].x - thr.x) * rr.ux + (F.nodes[n].y - thr.y) * rr.uy);
    F.rw[des] = rr;
    if (!F.pairs[r.pair]) F.pairs[r.pair] = { name: r.pair, a: thr, b: end, ux: rr.ux, uy: rr.uy, len: L, say: ACTIVE[r.pair] || des };
  }
  F.stands = {};
  for (const s of j.stands) {
    const nose = F.nodes[s.nodes[0]], J = s.nodes[s.nodes.length - 1];
    F.stands[s.name] = { name: s.name, area: s.name[0], nodes: s.nodes, J, nose, len: s.len, busy: null };
  }
  F.standList = Object.values(F.stands);
  F.holdBars = buildHoldBars();
  F.exits = {}; for (const des of ["28L", "28R", "01L", "01R"]) F.exits[des] = findExits(des);
  return F;
};

// ---------- geometry ----------
const P = (n) => F.nodes[n];
function segDist(p, pr) {
  const dx = p.x - pr.a.x, dy = p.y - pr.a.y;
  const t = Math.max(0, Math.min(pr.len, dx * pr.ux + dy * pr.uy));
  return Math.hypot(dx - pr.ux * t, dy - pr.uy * t);
}
F.segDist = segDist;
F.alongRw = (p, des) => { const r = F.rw[des]; return (p.x - r.thr.x) * r.ux + (p.y - r.thr.y) * r.uy; };
F.crossRw = (p, des) => { const r = F.rw[des]; return -(p.x - r.thr.x) * r.uy + (p.y - r.thr.y) * r.ux; };   // + = left
F.zonesAt = function (p, inset = 0) {
  const out = [];
  for (const k in F.pairs) if (segDist(p, F.pairs[k]) < F.holdDist - inset) out.push(k);
  return out;
};
F.hdgOf = (dx, dy) => ((Math.atan2(dx, dy) / D2R) + 360) % 360;
const angDiff = (a, b) => { let d = (b - a) % 360; if (d > 180) d -= 360; if (d < -180) d += 360; return d; };
F.angDiff = angDiff;
function other(e, n) { return e.u === n ? e.v : e.u; }
function dirHdg(a, b) { const A = P(a), B = P(b); return F.hdgOf(B.x - A.x, B.y - A.y); }

// ---------- routing ----------
// Dijkstra over directed edges so aircraft never reverse and never turn sharper than maxTurn.
// start: { from, to } (aircraft is travelling from node `from` toward node `to`) or { node, hdg }.
// goal: node id. Returns { nodes, edges } where nodes[0] is the first node ahead of the aircraft.
F.route = function (start, goal, opt = {}) {
  for (const maxTurn of [opt.maxTurn || 100, 140]) {
    const r = dijkstra(start, goal, opt, maxTurn);
    if (r) return r;
  }
  return null;
};
const KF = { t: 1, l: 1.35, r: 8, s: 1 };
function edgeCost(e, opt) {
  if (e.name === "UAL") return Infinity;          // maintenance base lane
  let c = e.len * KF[e.kind];
  if (e.kind === "s" && e.name !== opt.stand && e.name !== opt.fromStand) c *= e.name ? 8 : 2.2;
  if (opt.avoid && opt.avoid.has(e.name)) c *= 6;
  if (opt.avoidEdge && opt.avoidEdge.has(e.i)) c += 5000;
  return c;
}
function dijkstra(start, goal, opt, maxTurn) {
  const dist = new Map(), prev = new Map(), heap = [];
  const push = (k, d) => { heap.push([d, k]); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return top; };
  // state key = edgeIndex * 2 + (traversed u->v ? 0 : 1); its head node is the node arrived at
  const head = (k) => { const e = F.E[k >> 1]; return k & 1 ? e.u : e.v; };
  const tail = (k) => { const e = F.E[k >> 1]; return k & 1 ? e.v : e.u; };
  let startNode, startHdg, startName = null;
  if (start.from != null) {
    startNode = start.to; startHdg = dirHdg(start.from, start.to);
    const se = F.adj[start.from].find((e) => other(e, start.from) === start.to);
    if (se) startName = se.name;
    if (startNode === goal) return { nodes: [goal], edges: [] };
  } else { startNode = start.node; startHdg = start.hdg; if (startNode === goal) return { nodes: [goal], edges: [] }; }
  for (const e of F.adj[startNode]) {
    const nx = other(e, startNode);
    if (start.from != null && nx === start.from) continue;
    if (startHdg != null && Math.abs(angDiff(startHdg, dirHdg(startNode, nx))) > maxTurn) continue;
    const c = edgeCost(e, opt); if (!isFinite(c)) continue;
    const k = e.i * 2 + (e.u === startNode ? 0 : 1);
    const nc = c + (startName != null && e.name !== startName && e.kind !== "s" ? 25 : 0) + (opt.against ? opt.against(startNode, nx, e) : 0);
    if (nc < (dist.get(k) ?? Infinity)) { dist.set(k, nc); prev.set(k, -1); push(k, nc); }
  }
  let found = -1;
  while (heap.length) {
    const [d, k] = pop();
    if (d > (dist.get(k) ?? Infinity)) continue;
    const h = head(k);
    if (h === goal) { found = k; break; }
    const t = tail(k), e0 = F.E[k >> 1], hin = dirHdg(t, h);
    for (const e of F.adj[h]) {
      if (e === e0) continue;
      const nx = other(e, h);
      const turn = Math.abs(angDiff(hin, dirHdg(h, nx)));
      if (turn > maxTurn && e.len > 2) continue;
      const c = edgeCost(e, opt); if (!isFinite(c)) continue;
      const nk = e.i * 2 + (e.u === h ? 0 : 1);
      const nd = d + c + turn * 0.25 + (e.name !== e0.name && e.kind !== "s" && e0.kind !== "s" && e.kind !== "l" && e0.kind !== "l" ? 30 : 0) + (opt.against ? opt.against(h, nx, e) : 0);
      if (nd < (dist.get(nk) ?? Infinity)) { dist.set(nk, nd); prev.set(nk, k); push(nk, nd); }
    }
  }
  if (found < 0) return null;
  const ks = []; for (let k = found; k !== -1; k = prev.get(k)) ks.push(k);
  ks.reverse();
  const nodes = [startNode, ...ks.map(head)], edges = ks.map((k) => F.E[k >> 1]);
  return { nodes, edges, cost: dist.get(found) };
}

// taxiway names to read out for a route: named taxiways in order, short stubs dropped
F.via = function (edges) {
  const runs = [];
  for (const e of edges) {
    if (e.kind !== "t" || !e.name) continue;
    const last = runs[runs.length - 1];
    if (last && last.name === e.name) last.len += e.len; else runs.push({ name: e.name, len: e.len });
  }
  const keep = runs.filter((r, i) => r.len > 45 || i === runs.length - 1);
  const out = []; for (const r of keep) if (out[out.length - 1] !== r.name) out.push(r.name);
  return out;
};

// Up to n alternative routes (different via lists), best first
F.routeOptions = function (start, goal, opt = {}, n = 3) {
  const best = F.route(start, goal, opt); if (!best) return [];
  best.via = F.via(best.edges); best.len = best.edges.reduce((s, e) => s + e.len, 0);
  const out = [best], seen = new Set([best.via.join(",")]);
  for (const name of best.via) {
    if (out.length >= n) break;
    const avoid = new Set(opt.avoid || []); avoid.add(name);
    const r = F.route(start, goal, { ...opt, avoid }); if (!r) continue;
    r.via = F.via(r.edges); r.len = r.edges.reduce((s, e) => s + e.len, 0);
    const key = r.via.join(",");
    if (seen.has(key) || r.len > best.len * 1.7 + 300) continue;
    seen.add(key); out.push(r);
  }
  return out;
};

// ---------- paths ----------
// polyline from an explicit first point through graph nodes, with cumulative distance
F.makePath = function (first, nodes, extra) {
  const pts = []; if (first) pts.push({ x: first.x, y: first.y });
  for (const n of nodes) { const p = P(n); const l = pts[pts.length - 1]; if (!l || Math.hypot(l.x - p.x, l.y - p.y) > 0.3) pts.push({ x: p.x, y: p.y, n }); }
  if (extra) for (const p of extra) pts.push({ x: p.x, y: p.y });
  return withCum(pts);
};
function withCum(pts) {
  const cum = [0]; for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
  return { pts, cum, len: cum[cum.length - 1] };
}
F.withCum = withCum;
F.at = function (path, s) {          // position + heading at distance s
  const { pts, cum } = path;
  if (pts.length === 1) return { x: pts[0].x, y: pts[0].y, hdg: 0, i: 0 };
  s = Math.max(0, Math.min(path.len, s));
  let lo = 0, hi = cum.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cum[m] <= s) lo = m; else hi = m; }
  const a = pts[lo], b = pts[hi], seg = cum[hi] - cum[lo] || 1e-6, t = (s - cum[lo]) / seg;
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, hdg: F.hdgOf(b.x - a.x, b.y - a.y), i: lo };
};
// heading change over the next `ahead` metres (deg), used to slow for turns
F.turnAhead = function (path, s, ahead) {
  const h0 = F.at(path, s).hdg; let m = 0;
  for (let d = 8; d <= ahead; d += 8) { if (s + d > path.len) break; m = Math.max(m, Math.abs(angDiff(h0, F.at(path, s + d).hdg))); }
  return m;
};

// Hold-short points along a path: where it enters a runway zone it was not already inside.
// Returns [{ s, pairs: [pairName], say: ["28L"], lineup: bool }], nearby entries merged.
F.findHolds = function (path) {
  const out = []; const inside = new Set(F.zonesAt(path.pts[0]));
  for (let s = 0; s <= path.len; s += 2) {
    const p = F.at(path, s); const z = new Set(F.zonesAt(p));
    for (const k of z) if (!inside.has(k)) {
      const last = out[out.length - 1];
      if (last && s - last.s < 45) { if (!last.pairs.includes(k)) last.pairs.push(k); }
      else out.push({ s, pairs: [k] });
    }
    for (const k of [...inside]) if (!z.has(k)) inside.delete(k);
    for (const k of z) inside.add(k);
  }
  const endZones = new Set(F.zonesAt(path.pts[path.pts.length - 1]));
  for (const h of out) {
    h.say = h.pairs.map((k) => F.pairs[k].say);
    h.lineup = h.pairs.some((k) => endZones.has(k));
  }
  return out;
};

// ---------- runways ----------
// the chain node a departure lines up from: the taxiway entry nearest the threshold
F.entryNode = function (des) {
  const r = F.rw[des];
  let best = null;
  r.chain.forEach((n, i) => {
    const s = r.chainS[i]; if (s > 500) return;
    if (!F.adj[n].some((e) => e.kind === "t" || e.kind === "l")) return;
    if (!best || s < best.s) best = { n, s };
  });
  return best ? best.n : r.chain[0];
};

function findExits(des) {
  const r = F.rw[des], out = [];
  r.chain.forEach((n, i) => {
    const s = r.chainS[i];
    if (s < 600 || s > r.len - 150) return;
    for (const e of F.adj[n]) {
      if (e.kind !== "t") continue;
      const nx = other(e, n), q = P(nx), p = P(n);
      const h = F.hdgOf(q.x - p.x, q.y - p.y), turn = angDiff(r.hdg, h);
      if (Math.abs(turn) > 100 || Math.abs(turn) < 15) continue;
      out.push({ n, s, e, next: nx, turn, left: turn < 0, name: e.name, fast: Math.abs(turn) < 55 });
    }
  });
  return out.sort((a, b) => a.s - b.s);
}

// Exit path from the runway: follow the exit taxiway (straightest continuation) until the aircraft's tail
// is clear of the runway's hold line. Returns { path, stop (s along path), from, to } or null.
F.exitPath = function (des, ex, halfLen) {
  const r = F.rw[des], pr = F.pairs[r.pair];
  const nodes = [ex.n, ex.next];
  let prevN = ex.n, cur = ex.next, name = ex.name;
  const need = F.holdDist + halfLen + 4;
  for (let k = 0; k < 40; k++) {
    if (segDist(P(cur), pr) > need + 30) break;
    const hin = dirHdg(prevN, cur);
    let best = null;
    for (const e of F.adj[cur]) {
      const nx = other(e, cur); if (nx === prevN || e.kind === "r" || e.kind === "s") continue;
      const t = Math.abs(angDiff(hin, dirHdg(cur, nx))); if (t > 70) continue;
      const score = t + (e.name === name ? 0 : 25);
      if (!best || score < best.score) best = { nx, score, e };
    }
    if (!best) break;
    prevN = cur; cur = best.nx; nodes.push(cur); if (best.e.name) name = best.e.name;
  }
  const path = F.makePath(null, nodes);
  let stop = null;
  for (let s = 0; s <= path.len; s += 1) {
    const p = F.at(path, s);
    if (segDist(p, pr) >= need) {
      const z = F.zonesAt(p, -halfLen).filter((k) => k !== r.pair);
      if (!z.length) { stop = s; break; }
    }
  }
  if (stop == null) stop = path.len;
  const p = F.at(path, stop);
  return { path, stop, from: path.pts[p.i].n, to: path.pts[Math.min(p.i + 1, path.pts.length - 1)].n };
};

// ---------- stands ----------
F.standPark = function (st, halfLen) {        // parked position: nose near the gate end of the lead-in line
  const path = F.makePath(null, st.nodes);
  const s = Math.min(halfLen + 4, path.len * 0.6);
  const p = F.at(path, s);
  return { x: p.x, y: p.y, hdg: (p.hdg + 180) % 360, s, path };
};
// Pushback: tail-first from the stand along its lead-in line to the nearest taxilane/taxiway node X, where the
// tug swings the nose toward the taxi route (so the route may leave X in any direction).
// Returns { path (traversed backwards), X }.
F.pushPath = function (st, halfLen) {
  const lead = F.standPark(st, halfLen);
  const pts = [{ x: lead.x, y: lead.y }];
  lead.path.pts.forEach((q, i) => { if (lead.path.cum[i] > lead.s + 0.3) pts.push({ x: q.x, y: q.y }); });
  const ok = (e) => e.kind === "s" && (!e.name || e.name === st.name);
  const isX = (n) => F.adj[n].some((e) => e.kind === "t" || e.kind === "l");
  // shortest walk over lead-in lines from J to a node on the taxi network
  const dist = new Map([[st.J, 0]]), prev = new Map(), q = [st.J]; let X = isX(st.J) ? st.J : null;
  while (q.length && X == null) {
    q.sort((a, b) => dist.get(a) - dist.get(b)); const n = q.shift();
    if (isX(n)) { X = n; break; }
    for (const e of F.adj[n]) { if (!ok(e)) continue; const m = other(e, n), d = dist.get(n) + e.len; if (d < (dist.get(m) ?? Infinity)) { dist.set(m, d); prev.set(m, n); q.push(m); } }
  }
  if (X == null) X = st.J;
  const chain = []; for (let n = X; n !== st.J && n != null; n = prev.get(n)) chain.push(n);
  chain.reverse().forEach((n) => pts.push({ x: P(n).x, y: P(n).y }));
  return { path: withCum(pts), X };
};
F.pushFor = function (st, halfLen, goal, opt = {}) {
  const push = F.pushPath(st, halfLen);
  const route = F.route({ node: push.X, hdg: null }, goal, { ...opt, fromStand: st.name });
  return route ? { push, route } : null;
};

// ---------- display helpers ----------
function buildHoldBars() {
  const bars = [];
  for (const e of F.E) {
    if (e.kind !== "t" && e.kind !== "l") continue;
    const a = P(e.u), b = P(e.v);
    for (const k in F.pairs) {
      const pr = F.pairs[k], da = segDist(a, pr), db = segDist(b, pr), H = F.holdDist;
      if ((da < H) === (db < H)) continue;
      // bisection for the crossing point
      let lo = 0, hi = 1; const inA = da < H;
      for (let it = 0; it < 20; it++) { const m = (lo + hi) / 2; const p = { x: a.x + (b.x - a.x) * m, y: a.y + (b.y - a.y) * m }; if ((segDist(p, pr) < H) === inA) lo = m; else hi = m; }
      const t = (lo + hi) / 2;
      bars.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, hdg: F.hdgOf(b.x - a.x, b.y - a.y), pair: k });
    }
  }
  return bars;
}

F.labels = function () {                 // one label per connected run of each named taxiway
  const byName = {};
  for (const e of F.E) if (e.kind === "t" && e.name && e.name !== "UAL") (byName[e.name] = byName[e.name] || []).push(e);
  const out = [];
  for (const name in byName) {
    const es = byName[name], seen = new Set();
    for (const e0 of es) {
      if (seen.has(e0)) continue;
      const comp = [], st = [e0]; seen.add(e0);
      while (st.length) {
        const e = st.pop(); comp.push(e);
        for (const n of [e.u, e.v]) for (const f of F.adj[n]) if (f.name === name && f.kind === "t" && !seen.has(f)) { seen.add(f); st.push(f); }
      }
      const total = comp.reduce((s, e) => s + e.len, 0); if (total < 70) continue;
      const big = comp.reduce((m, e) => (e.len > m.len ? e : m), comp[0]);
      const a = P(big.u), b = P(big.v);
      out.push({ name, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, len: total });
    }
  }
  return out;
};

root.FIELD = F;
})(typeof window !== "undefined" ? window : globalThis);
