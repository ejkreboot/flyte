/*
 * Cockpit: a 3D flight deck in the aircraft body frame (x right, y up, -z forward; origin at the
 * captain's eye). It is drawn after the world into the same canvas with its own camera, PBR
 * materials, an image-based ambient from the windows, sun shadows and the live displays
 * (the 2D PFD / ND / EICAS are rendered into canvas textures on the four screens).
 * Original design, inspired by large-cabin business-jet flight decks.
 */
(function (root) {
"use strict";
const T = THREE;
const D = Math.PI / 180;
const CX = 0.55;                       // aircraft centreline, metres right of the captain's eye
const MX = (x) => 2 * CX - x;          // mirror to the first officer's side
const lin = (h) => new T.Color(h).convertSRGBToLinear();
const FONT = "'Roboto Condensed','Arial Narrow',sans-serif";
const HUD_REL = { id: "hud.release", k: "key", t: "HUD COMBINER", g: "HUD" };   // the combiner's arm and housing: click to deploy / stow
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

function cnv(w, h) { const c = document.createElement("canvas"); c.width = w; c.height = h; return c; }
// 2x2 twill carbon-fibre weave: 8 x 8 tows per tile, each shaded across its width
function carbonCanvas() {
  const n = 256, k = 8, w = n / k, c = cnv(n, n), x = c.getContext("2d");
  for (let i = 0; i < k; i++) for (let j = 0; j < k; j++) {
    const horiz = (i + j) % 4 < 2, px = i * w, py = j * w;
    const g = horiz ? x.createLinearGradient(px, py, px, py + w) : x.createLinearGradient(px, py, px + w, py);
    g.addColorStop(0, "#101113"); g.addColorStop(0.5, horiz ? "#4a4d52" : "#34373b"); g.addColorStop(1, "#101113");
    x.fillStyle = g; x.fillRect(px, py, w, w);
  }
  return c;
}
function ctex(c, srgb, rep) {
  const t = new T.CanvasTexture(c);
  if (srgb) t.encoding = T.sRGBEncoding;
  if (rep) { t.wrapS = t.wrapT = T.RepeatWrapping; t.repeat.set(rep, rep); }
  t.anisotropy = 4;
  return t;
}
// face texture for an rbox front cap: UVs are metres, centred
function faceTex(c, w, h) { const t = ctex(c, true); t.repeat.set(1 / w, 1 / h); t.offset.set(0.5, 0.5); return t; }
function noiseCanvas(n, count, r0, r1, amp) {
  const c = cnv(n, n), x = c.getContext("2d");
  x.fillStyle = "rgb(128,128,128)"; x.fillRect(0, 0, n, n);
  for (let i = 0; i < count; i++) {
    const v = 128 + (Math.random() - 0.5) * 2 * amp, r = r0 + Math.random() * (r1 - r0);
    x.fillStyle = `rgba(${v | 0},${v | 0},${v | 0},0.5)`;
    const px = Math.random() * n, py = Math.random() * n;
    x.beginPath(); x.arc(px, py, r, 0, 7); x.fill();
    if (px < r1 * 2) { x.beginPath(); x.arc(px + n, py, r, 0, 7); x.fill(); }
    if (py < r1 * 2) { x.beginPath(); x.arc(px, py + n, r, 0, 7); x.fill(); }
  }
  return c;
}
// rounded, bevelled box: w along x, h along y, d along z; front cap at +d/2, UVs in metres
function rbox(w, h, d, r, bev) {
  bev = bev === undefined ? Math.min(0.003, d * 0.3, w * 0.2, h * 0.2) : bev;
  const W = Math.max(0.001, w - 2 * bev), H = Math.max(0.001, h - 2 * bev), x = -W / 2, y = -H / 2;
  r = clamp(r || 0.001, 0.0005, Math.min(W, H) / 2 - 0.0001);
  const s = new T.Shape();
  s.moveTo(x + r, y); s.lineTo(x + W - r, y); s.quadraticCurveTo(x + W, y, x + W, y + r);
  s.lineTo(x + W, y + H - r); s.quadraticCurveTo(x + W, y + H, x + W - r, y + H);
  s.lineTo(x + r, y + H); s.quadraticCurveTo(x, y + H, x, y + H - r);
  s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y);
  const dd = Math.max(0.0005, d - 2 * bev);
  const g = new T.ExtrudeGeometry(s, { depth: dd, bevelEnabled: bev > 0, bevelThickness: bev, bevelSize: bev, bevelSegments: 2, curveSegments: 3 });
  g.translate(0, 0, -dd / 2);
  return g;
}
function rr(x, a, b, w, h, r) { x.beginPath(); x.moveTo(a + r, b); x.arcTo(a + w, b, a + w, b + h, r); x.arcTo(a + w, b + h, a, b + h, r); x.arcTo(a, b + h, a, b, r); x.arcTo(a, b, a + w, b, r); x.closePath(); }
function label(x, s, px, py, size, color, align, weight) {
  x.font = `${weight || 700} ${size}px ${FONT}`; x.fillStyle = color; x.textAlign = align || "center"; x.textBaseline = "middle"; x.fillText(s, px, py);
}

class Cockpit {
  constructor(renderer, opt) {
    opt = opt || {};
    this.mobile = !!opt.mobile;
    this.renderer = renderer;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = T.PCFSoftShadowMap;
    this.scene = new T.Scene();
    this.cam = new T.PerspectiveCamera(50, 2, 0.02, 12);
    this.root = new T.Group(); this.scene.add(this.root);
    this.pmrem = new T.PMREMGenerator(renderer);
    this.frameN = 0; this.fcpT = 0; this.pedT = 0; this.scrDirty = false; this.night = 0; this.exposure = 1;
    this._rT = 0;
    this.mats();
    this.build();
    this.lights();
    this.merge();
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => this.redrawStatic());
    this.initInput();
  }

  // ---------------- materials ----------------
  mats() {
    const fine = ctex(noiseCanvas(256, 9000, 0.4, 1.2, 60), false, 9);
    const grain = ctex(noiseCanvas(512, 7000, 1.2, 4.5, 70), false, 7);
    const suede = ctex(noiseCanvas(256, 14000, 0.3, 0.9, 90), false, 14);
    const S = (o) => new T.MeshStandardMaterial(o);
    this.M = {
      paint: S({ color: lin(0x2e3136), roughness: 0.66, metalness: 0, bumpMap: fine, bumpScale: 0.0006 }),
      paintDk: S({ color: lin(0x1f2125), roughness: 0.7, metalness: 0, bumpMap: fine, bumpScale: 0.0006 }),
      suede: S({ color: lin(0x17181a), roughness: 1, metalness: 0, bumpMap: suede, bumpScale: 0.0012 }),
      trim: S({ color: lin(0xa7a39c), roughness: 0.58, metalness: 0, bumpMap: grain, bumpScale: 0.0007 }),
      trimDk: S({ color: lin(0x7c7972), roughness: 0.6, metalness: 0, bumpMap: grain, bumpScale: 0.0007 }),
      black: S({ color: lin(0x121315), roughness: 0.42, metalness: 0 }),
      rubber: S({ color: lin(0x0c0c0d), roughness: 0.85, metalness: 0, bumpMap: fine, bumpScale: 0.0008 }),
      metal: S({ color: lin(0xc4c8cd), roughness: 0.28, metalness: 1 }),
      metalDk: S({ color: lin(0x6c7076), roughness: 0.4, metalness: 1 }),
      leather: S({ color: lin(0x2b2c2f), roughness: 0.62, metalness: 0, bumpMap: grain, bumpScale: 0.0012 }),
      seat: S({ color: lin(0x77736c), roughness: 0.6, metalness: 0, bumpMap: grain, bumpScale: 0.0014 }),
      carpet: S({ color: lin(0x26272a), roughness: 1, metalness: 0, bumpMap: suede, bumpScale: 0.002 }),
      red: S({ color: lin(0xb3241b), roughness: 0.35, metalness: 0 }),
      white: S({ color: lin(0xe8e6e0), roughness: 0.4, metalness: 0 }),
    };
    // annunciator lamps (emissive toggled per frame)
    this.lamp = {};
    for (const [k, c] of [["green", 0x35ff6a], ["red", 0xff3020], ["amber", 0xffb000]]) {
      this.lamp[k] = S({ color: lin(0x111111), roughness: 0.3, emissive: lin(c), emissiveIntensity: 0 });
    }
  }

  add(g, mat, pos, parent, rot, st) {
    const m = new T.Mesh(g, mat);
    if (pos) m.position.set(pos[0], pos[1], pos[2]);
    if (rot) m.rotation.set(rot[0], rot[1], rot[2]);
    m.castShadow = m.receiveShadow = true;
    m.userData.st = st !== false;
    (parent || this.root).add(m);
    return m;
  }
  // a molded beam between two points (cross-section w along local x, d along local y)
  beam(a, b, w, d, mat, r) {
    const A = new T.Vector3(a[0], a[1], a[2]), B = new T.Vector3(b[0], b[1], b[2]);
    const m = this.add(rbox(w, d, A.distanceTo(B), r === undefined ? Math.min(w, d) * 0.35 : r, 0.004), mat);
    m.position.copy(A).add(B).multiplyScalar(0.5);
    m.quaternion.setFromUnitVectors(new T.Vector3(0, 0, 1), B.clone().sub(A).normalize());
    return m;
  }

  // ---------------- geometry ----------------
  build() {
    const M = this.M;
    // ---- main instrument panel (tilted 15° back) ----
    const pnl = new T.Group(); pnl.position.set(CX, -0.36, -0.80); pnl.rotation.x = -15 * D; this.root.add(pnl);
    this.pnl = pnl;
    this.panelC = cnv(2048, 400); this.panelL = cnv(2048, 400);
    this.panelFace = new T.MeshStandardMaterial({ map: faceTex(this.panelC, 2.66, 0.52), roughness: 0.66, metalness: 0, emissive: lin(0xffd9a8), emissiveIntensity: 0,
      emissiveMap: faceTex(this.panelL, 2.66, 0.52), bumpMap: M.paint.bumpMap, bumpScale: 0.0005 });
    this.add(rbox(2.66, 0.52, 0.04, 0.012, 0.006), [this.panelFace, M.paint], [0, 0, -0.02], pnl, null, false);
    // display units
    this.dispX = [-0.565, -0.19, 0.19, 0.565];
    this.bezelC = cnv(512, 416);
    this.bezelMat = new T.MeshStandardMaterial({ map: faceTex(this.bezelC, 0.37, 0.30), roughness: 0.5, metalness: 0, emissive: lin(0xffd9a8), emissiveIntensity: 0 });
    this.bezelL = cnv(512, 416); this.bezelMat.emissiveMap = faceTex(this.bezelL, 0.37, 0.30);
    this.dc = [cnv(1024, 768), cnv(1024, 768), cnv(1024, 768)];
    this.dt = this.dc.map((c) => { const t = ctex(c, true); t.minFilter = T.LinearMipmapLinearFilter; t.anisotropy = 8; return t; });
    this.screenMats = [0, 1, 2].map((i) => new T.MeshBasicMaterial({ map: this.dt[i], toneMapped: false }));
    this.glassMat = new T.MeshStandardMaterial({ color: 0x000000, roughness: 0.07, metalness: 0, transparent: true, blending: T.AdditiveBlending, depthWrite: false, envMapIntensity: 0.9 });
    const map = [0, 1, 2, 0];
    this.dispX.forEach((dx, i) => {
      this.add(rbox(0.37, 0.30, 0.03, 0.012, 0.004), [this.bezelMat, M.black], [dx, 0, 0.012], pnl, null, false);
      const sc = new T.Mesh(new T.PlaneGeometry(0.34, 0.255), this.screenMats[map[i]]);
      sc.position.set(dx, 0.0075, 0.0272); pnl.add(sc);
      const gl = new T.Mesh(new T.PlaneGeometry(0.34, 0.255), this.glassMat);
      gl.position.set(dx, 0.0075, 0.0278); gl.renderOrder = 2; pnl.add(gl);
      this.add(new T.CylinderGeometry(0.0065, 0.0072, 0.012, 18), M.black, [dx + 0.168, -0.137, 0.033], pnl, [Math.PI / 2, 0, 0]);
    });
    // integrated standby instrument (captain's outboard panel) and dimmer knobs
    this.isiC = cnv(256, 256); this.isiT = ctex(this.isiC, true);
    this.add(rbox(0.12, 0.12, 0.028, 0.01, 0.004), M.black, [-0.93, 0.045, 0.01], pnl, null, false);
    const isi = new T.Mesh(new T.PlaneGeometry(0.095, 0.095), (this.isiMat = new T.MeshBasicMaterial({ map: this.isiT, toneMapped: false })));
    isi.position.set(-0.93, 0.045, 0.0245); pnl.add(isi);
    const ig = new T.Mesh(new T.PlaneGeometry(0.095, 0.095), this.glassMat); ig.position.set(-0.93, 0.045, 0.025); ig.renderOrder = 2; pnl.add(ig);
    for (const sx of [-1, 1]) for (const kx of [-0.08, 0, 0.08]) {
      const x0 = sx * 0.93 + kx;
      this.add(new T.CylinderGeometry(0.011, 0.012, 0.016, 22), M.black, [x0, -0.075, 0.008], pnl, [Math.PI / 2, 0, 0]);
      this.add(new T.CylinderGeometry(0.004, 0.004, 0.017, 8), M.white, [x0, -0.068, 0.0085], pnl, [Math.PI / 2, 0, 0]);
    }
    // gear handle and lights (centre, below the displays)
    this.gearPivot = new T.Group(); this.gearPivot.position.set(0, -0.205, 0.004); pnl.add(this.gearPivot);
    this.add(rbox(0.012, 0.012, 0.075, 0.004), M.metal, [0, 0, 0.037], this.gearPivot, null, false);
    this.add(new T.CylinderGeometry(0.022, 0.022, 0.016, 28), M.white, [0, 0, 0.078], this.gearPivot, [0, 0, Math.PI / 2], false);
    this.gearLamps = [-0.03, 0, 0.03].map((x) => {
      const mat = this.lamp.green.clone(), mr = this.lamp.red.clone();
      const m = this.add(rbox(0.016, 0.012, 0.006, 0.002, 0.001), mat, [0.075 + x, -0.165, 0.003], pnl, null, false);
      return { m, g: mat, r: mr };
    });
    // eyeball vents on the outboard panels
    for (const vx of [-1.13, 1.13]) {
      this.add(new T.TorusGeometry(0.03, 0.008, 10, 28), M.metalDk, [vx, -0.16, 0.004], pnl);
      this.add(new T.SphereGeometry(0.024, 20, 12), M.black, [vx, -0.16, 0.0], pnl);
    }
    // knee panel below
    this.add(rbox(2.70, 0.55, 0.05, 0.01), M.paintDk, [0, -0.52, -0.10], pnl, [0.35, 0, 0]);

    // ---- glareshield: profile extruded across the cockpit ----
    const s = new T.Shape();
    s.moveTo(0.735, -0.172); s.lineTo(0.735, -0.13); s.quadraticCurveTo(0.735, -0.106, 0.765, -0.106);
    s.lineTo(1.24, -0.126); s.lineTo(1.24, -0.215); s.lineTo(0.90, -0.208); s.lineTo(0.765, -0.19); s.lineTo(0.735, -0.172);
    const gg = new T.ExtrudeGeometry(s, { depth: 2.72, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.006, bevelSegments: 2, curveSegments: 6 });
    gg.rotateY(Math.PI / 2); gg.translate(-0.81, 0, 0);
    this.add(gg, M.suede);
    // flight control panel, display control panels and master lamps on the lip face (z = -0.735)
    const lipY = -0.15, lipZ = -0.735;
    this.fcpC = cnv(2048, 82);
    this.fcpMat = new T.MeshStandardMaterial({ map: faceTex(this.fcpC, 1.0, 0.04), roughness: 0.55, metalness: 0, emissive: 0xffffff, emissiveIntensity: 0 });
    this.fcpL = cnv(2048, 82); this.fcpMat.emissiveMap = faceTex(this.fcpL, 1.0, 0.04);
    this.add(rbox(1.0, 0.04, 0.016, 0.004, 0.002), [this.fcpMat, M.paintDk], [CX, lipY, lipZ + 0.006], null, null, false);
    this.dcpC = cnv(1024, 82); this.dcpL = cnv(1024, 82);
    this.dcpMat = new T.MeshStandardMaterial({ map: faceTex(this.dcpC, 0.5, 0.04), roughness: 0.55, metalness: 0, emissive: lin(0xffd9a8), emissiveIntensity: 0,
      emissiveMap: faceTex(this.dcpL, 0.5, 0.04) });
    for (const x of [-0.52, MX(-0.52)]) this.add(rbox(0.5, 0.04, 0.016, 0.004, 0.002), [this.dcpMat, M.paintDk], [x, lipY, lipZ + 0.006], null, null, false);
    // knobs: FCP (relative to its centre) and DCP
    const knob = (x, r, y) => {
      this.add(new T.CylinderGeometry(r, r * 1.08, 0.016, 24), M.black, [x, y === undefined ? lipY - 0.002 : y, lipZ + 0.022], null, [Math.PI / 2, 0, 0]);
      this.add(new T.CylinderGeometry(r * 0.55, r * 0.55, 0.003, 20), M.metalDk, [x, y === undefined ? lipY - 0.002 : y, lipZ + 0.031], null, [Math.PI / 2, 0, 0]);
    };
    for (const fx of [-0.455, -0.335, -0.03, 0.205, 0.455]) knob(CX + fx, 0.0095);
    this.add(new T.CylinderGeometry(0.014, 0.014, 0.012, 24), M.rubber, [CX + 0.35, lipY - 0.002, lipZ + 0.016], null, [0, 0, Math.PI / 2]);
    for (const dx of [-0.70, -0.62]) { knob(dx, 0.0085); knob(MX(dx), 0.0085); }
    // master warning / caution
    this.mwC = cnv(128, 80); this.mcC = cnv(128, 80);
    this.mwMat = new T.MeshStandardMaterial({ map: faceTex(this.mwC, 0.036, 0.024), emissiveMap: faceTex(this.mwC, 0.036, 0.024), emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.25 });
    this.mcMat = new T.MeshStandardMaterial({ map: faceTex(this.mcC, 0.036, 0.024), emissiveMap: faceTex(this.mcC, 0.036, 0.024), emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.25 });
    for (const [x, mat] of [[-0.215, this.mwMat], [-0.17, this.mcMat], [MX(-0.215), this.mwMat], [MX(-0.17), this.mcMat]])
      this.add(rbox(0.036, 0.024, 0.014, 0.003, 0.0015), [mat, M.black], [x, lipY, lipZ + 0.009], null, null, false);

    // ---- windshield frame ----
    this.beam([CX, -0.13, -1.225], [CX, 0.38, -0.60], 0.075, 0.065, M.trim);
    for (const sgn of [1, -1]) {
      const X = (x) => (sgn > 0 ? x : MX(x));
      this.beam([X(-0.63), -0.12, -0.965], [X(-0.715), 0.38, -0.46], 0.105, 0.075, M.trim);
      this.beam([X(-0.715), 0.395, -0.46], [CX, 0.395, -0.615], 0.085, 0.07, M.trim);
      // side window frame
      this.beam([X(-0.775), -0.06, -0.965], [X(-0.775), -0.06, 0.32], 0.075, 0.045, M.trim);
      this.beam([X(-0.775), 0.385, -0.46], [X(-0.775), 0.385, 0.32], 0.075, 0.05, M.trim);
      this.beam([X(-0.775), -0.07, 0.32], [X(-0.775), 0.40, 0.32], 0.08, 0.07, M.trim);
      // side walls
      const wx = X(-0.83);
      this.add(rbox(0.05, 0.98, 2.15, 0.01), M.trim, [wx, -0.565, -0.20]);
      this.add(rbox(0.05, 0.10, 1.40, 0.01), M.trim, [wx, 0.42, 0.18]);
      this.add(rbox(0.05, 0.52, 0.55, 0.01), M.trim, [wx, 0.17, 0.60]);
      // side console with armrest and tray
      this.add(rbox(0.22, 0.10, 1.05, 0.03, 0.008), M.trimDk, [X(-0.71), -0.44, -0.12]);
      this.add(rbox(0.12, 0.04, 0.42, 0.018, 0.008), M.leather, [X(-0.70), -0.375, 0.08]);
      this.add(rbox(0.16, 0.012, 0.30, 0.01, 0.003), M.paintDk, [X(-0.71), -0.386, -0.42]);
    }
    // tiller on the captain's console
    this.add(new T.CylinderGeometry(0.045, 0.045, 0.018, 28), M.black, [-0.71, -0.36, -0.44], null, [0, 0, 0]);
    this.add(new T.CylinderGeometry(0.008, 0.008, 0.03, 10), M.black, [-0.69, -0.34, -0.47]);
    // roof, overhead panel, back wall, floor
    this.add(rbox(2.80, 0.05, 1.50, 0.01), M.trim, [CX, 0.45, 0.13]);
    this.add(rbox(0.62, 0.07, 0.95, 0.02, 0.006), M.paint, [CX, 0.395, -0.02]);
    this.add(rbox(2.80, 1.60, 0.05, 0.01), M.trimDk, [CX, -0.30, 0.86]);
    this.add(rbox(2.80, 0.04, 2.20, 0.01), M.carpet, [CX, -1.10, -0.25]);

    // ---- windshield and side-window glass: sunlight scattering on a slightly dirty pane ----
    this.buildGlass();

    // ---- centre pedestal ----
    this.add(rbox(0.34, 0.50, 0.98, 0.025, 0.008), M.paint, [CX, -0.76, -0.33]);
    this.pedC = cnv(256, 720); this.pedL = cnv(256, 720);
    this.pedMat = new T.MeshStandardMaterial({ map: faceTex(this.pedC, 0.32, 0.90), roughness: 0.6, metalness: 0, emissive: lin(0xffd9a8), emissiveIntensity: 0,
      emissiveMap: faceTex(this.pedL, 0.32, 0.90) });
    this.add(rbox(0.32, 0.90, 0.012, 0.02, 0.003), [this.pedMat, M.paint], [CX, -0.505, -0.33], null, [-Math.PI / 2, 0, 0], false);
    this.add(rbox(0.24, 0.07, 0.30, 0.02, 0.006), M.paintDk, [CX, -0.47, -0.62]);
    // levers: [pivot x, knob builder]
    const lever = (x, len, knobFn) => {
      const p = new T.Group(); p.position.set(x, -0.45, -0.62); this.root.add(p);
      this.add(rbox(0.012, len, 0.02, 0.004), M.metal, [0, len / 2, 0], p, null, false);
      knobFn(p, len);
      return p;
    };
    this.thr = [-0.042, 0.042].map((dx) => lever(CX + dx, 0.15, (p, l) => {
      this.add(rbox(0.06, 0.026, 0.034, 0.011, 0.004), M.black, [-dx * 0.35, l, 0], p, null, false);
      this.add(rbox(0.018, 0.04, 0.012, 0.004), M.metalDk, [0, l - 0.035, 0.016], p, null, false); // reverser trigger
    }));
    this.flapLv = lever(CX + 0.135, 0.11, (p, l) => this.add(rbox(0.045, 0.018, 0.03, 0.006, 0.003), M.white, [0, l, 0], p, null, false));
    this.sbLv = lever(CX - 0.135, 0.10, (p, l) => this.add(rbox(0.04, 0.022, 0.026, 0.008, 0.003), M.black, [0, l, 0], p, null, false));

    // ---- control wheels ----
    this.yokes = [0, MX(0)].map((x) => {
      const piv = new T.Group(); piv.position.set(x, -1.06, -0.62); this.root.add(piv);
      this.add(new T.CylinderGeometry(0.022, 0.028, 0.66, 16), M.paintDk, [0, 0.33, 0.04], piv, [-0.12, 0, 0], false);
      const wh = new T.Group(); wh.position.set(0, 0.645, 0.085); piv.add(wh);
      this.add(rbox(0.11, 0.085, 0.055, 0.02, 0.006), M.leather, [0, 0, 0], wh, null, false);
      this.add(rbox(0.085, 0.06, 0.004, 0.006, 0.001), M.metalDk, [0, 0.005, 0.029], wh, null, false);
      this.add(rbox(0.33, 0.034, 0.042, 0.015, 0.006), M.leather, [0, -0.01, 0], wh, null, false);
      for (const sg of [-1, 1]) {
        const grip = this.add(rbox(0.044, 0.135, 0.05, 0.02, 0.008), M.rubber, [sg * 0.168, 0.048, 0], wh, [0, 0, -sg * 8 * D], false);
        this.add(rbox(0.05, 0.022, 0.054, 0.01, 0.004), M.leather, [0, 0.07, 0], grip, null, false);
      }
      this.add(new T.CylinderGeometry(0.0075, 0.0075, 0.006, 16), M.red, [-0.178, 0.105, 0.012], wh, [0, 0, 0], false);
      this.add(rbox(0.012, 0.006, 0.02, 0.002, 0.001), M.black, [-0.155, 0.12, 0.0], wh, null, false);
      return { piv, wh };
    });

    // ---- first officer's seat (seen when looking right) ----
    const fx = MX(0);
    this.add(rbox(0.50, 0.70, 0.13, 0.06, 0.02), M.seat, [fx, -0.18, 0.34], null, [0.12, 0, 0]);
    this.add(rbox(0.30, 0.17, 0.11, 0.05, 0.02), M.seat, [fx, 0.27, 0.40], null, [0.08, 0, 0]);
    this.add(rbox(0.52, 0.13, 0.52, 0.05, 0.02), M.seat, [fx, -0.62, 0.06]);
    for (const sg of [-1, 1]) this.add(rbox(0.06, 0.05, 0.36, 0.02, 0.008), M.leather, [fx + sg * 0.29, -0.40, 0.12]);
    this.redrawStatic();
  }

  buildGlass() {
    const c = cnv(512, 512), x = c.getContext("2d");
    x.fillStyle = "#000"; x.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 260; i++) { // smudges
      const px = Math.random() * 512, py = Math.random() * 512, r = 8 + Math.random() * 46, g = x.createRadialGradient(px, py, 0, px, py, r);
      g.addColorStop(0, "rgba(255,255,255," + (0.05 + Math.random() * 0.12) + ")"); g.addColorStop(1, "rgba(255,255,255,0)"); x.fillStyle = g; x.fillRect(px - r, py - r, 2 * r, 2 * r);
    }
    x.strokeStyle = "rgba(255,255,255,0.06)"; x.lineWidth = 1;
    for (let i = 0; i < 70; i++) { x.beginPath(); const px = Math.random() * 512, py = Math.random() * 512, a = Math.random() * 6.3, l = 10 + Math.random() * 60; x.moveTo(px, py); x.lineTo(px + Math.cos(a) * l, py + Math.sin(a) * l); x.stroke(); }
    for (let i = 0; i < 3000; i++) { x.fillStyle = "rgba(255,255,255," + Math.random() * 0.5 + ")"; x.fillRect(Math.random() * 512, Math.random() * 512, 1, 1); }
    const dirt = ctex(c, false); dirt.wrapS = dirt.wrapT = T.RepeatWrapping;
    this.glareU = { uSun: { value: new T.Vector3(0, 1, 0) }, uCol: { value: new T.Color(1, 1, 1) }, uI: { value: 0 }, uDirt: { value: dirt } };
    const mat = new T.ShaderMaterial({
      uniforms: this.glareU, transparent: true, depthWrite: false, blending: T.AdditiveBlending, side: T.DoubleSide,
      vertexShader: `#include <common>
        #include <logdepthbuf_pars_vertex>
        varying vec3 vP; varying vec2 vUv;
        void main() { vP = (modelMatrix * vec4(position, 1.0)).xyz; vUv = uv; gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0);
        #include <logdepthbuf_vertex>
        }`,
      fragmentShader: `#include <logdepthbuf_pars_fragment>
        uniform vec3 uSun; uniform vec3 uCol; uniform float uI; uniform sampler2D uDirt; varying vec3 vP; varying vec2 vUv;
        void main() {
          #include <logdepthbuf_fragment>
          vec3 v = normalize(vP - cameraPosition); float s = max(dot(v, uSun), 0.0);
          float d = texture2D(uDirt, vUv * 2.5).r;
          float g = (pow(s, 6.0) * 0.10 + pow(s, 40.0) * 0.35) * (0.25 + 2.2 * d) + pow(s, 600.0) * 0.6;
          gl_FragColor = vec4(uCol * g * uI, 1.0);
        }`,
    });
    this.glareMat = mat;
    const quad = (a, b, cc, dd) => {
      const g = new T.BufferGeometry();
      g.setAttribute("position", new T.Float32BufferAttribute([...a, ...b, ...cc, ...a, ...cc, ...dd], 3));
      g.setAttribute("uv", new T.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1], 2));
      const m = new T.Mesh(g, mat); m.renderOrder = 3; this.root.add(m);
    };
    for (const sg of [1, -1]) {
      const X = (x) => (sg > 0 ? x : MX(x));
      quad([X(-0.64), -0.12, -0.975], [CX, -0.13, -1.235], [CX, 0.38, -0.61], [X(-0.725), 0.38, -0.47]);
      quad([X(-0.79), -0.04, -0.95], [X(-0.79), -0.04, 0.31], [X(-0.79), 0.375, 0.31], [X(-0.79), 0.375, -0.46]);
    }
  }

  // ---------------- static faces ----------------
  redrawStatic() {
    this.drawPanelFace(); this.drawBezel(); this.drawDcp(); this.drawPed(); this.drawMaster(); this.drawFcp(null);
    for (const m of [this.panelFace, this.bezelMat, this.dcpMat, this.pedMat, this.mwMat, this.mcMat]) {
      if (m.map) m.map.needsUpdate = true; if (m.emissiveMap) m.emissiveMap.needsUpdate = true;
    }
  }
  drawPanelFace() {
    const W = 2048, H = 400, k = W / 2.66, P = (x, y) => [(x + 1.33) * k, (0.26 - y) * k];
    for (const lbl of [false, true]) {
      const x = (lbl ? this.panelL : this.panelC).getContext("2d");
      x.fillStyle = lbl ? "#000" : "#2e3136"; x.fillRect(0, 0, W, H);
      if (!lbl) {
        for (let i = 0; i < 9000; i++) { const v = Math.random() < 0.5 ? 255 : 0; x.fillStyle = `rgba(${v},${v},${v},0.035)`; x.fillRect(Math.random() * W, Math.random() * H, 1.5, 1.5); }
        // soft occlusion around the display units and seams between panel sections
        x.save(); x.shadowColor = "rgba(0,0,0,0.75)"; x.shadowBlur = 22; x.fillStyle = "#1b1d20";
        for (const dx of this.dispX) { const [a, b] = P(dx - 0.185, 0.15); rr(x, a, b, 0.37 * k, 0.30 * k, 10); x.fill(); }
        x.restore();
        for (const sx of [-0.76, -0.004, 0.76]) { const [a] = P(sx, 0); x.fillStyle = "rgba(0,0,0,0.55)"; x.fillRect(a - 1, 0, 2, H); x.fillStyle = "rgba(255,255,255,0.05)"; x.fillRect(a + 1, 0, 1, H); }
        x.fillStyle = "rgba(0,0,0,0.35)"; x.fillRect(0, P(0, -0.152)[1], W, 2);
      }
      const ink = lbl ? "#fff" : "#e9ecef";
      const group = (x0, x1, title, btns) => {
        const [a, b] = P(x0, -0.165), [c, d] = P(x1, -0.248);
        if (!lbl) { x.strokeStyle = "rgba(255,255,255,0.16)"; x.lineWidth = 1.5; rr(x, a, b, c - a, d - b, 6); x.stroke(); }
        label(x, title, (a + c) / 2, b + 9, 10, ink);
        const n = btns.length, bw = Math.min(46, ((c - a) - 12) / n - 6);
        btns.forEach((t, i) => {
          const bx = a + 8 + i * ((c - a - 16) / n) + ((c - a - 16) / n - bw) / 2, by = b + 22;
          if (!lbl) { x.fillStyle = "#3b3f45"; rr(x, bx, by, bw, 26, 4); x.fill(); x.fillStyle = "rgba(255,255,255,0.12)"; x.fillRect(bx + 3, by + 1, bw - 6, 1.5); x.fillStyle = "rgba(0,0,0,0.5)"; x.fillRect(bx + 3, by + 25, bw - 6, 1.5); }
          label(x, t, bx + bw / 2, by + 14, 9, ink);
        });
      };
      group(-0.74, -0.40, "DISPLAY", ["PFD", "MFD", "REV", "DIM"]);
      group(-0.37, -0.06, "SOURCE", ["ADC", "AHRS", "NAV", "FMS"]);
      group(0.06, 0.37, "EICAS", ["ENG", "SYS", "STAT", "CAS"]);
      group(0.40, 0.74, "DISPLAY", ["PFD", "MFD", "REV", "DIM"]);
      // gear panel
      const [ga, gb] = P(-0.05, -0.155), [gc, gd] = P(0.115, -0.255);
      if (!lbl) { x.fillStyle = "#26292d"; rr(x, ga, gb, gc - ga, gd - gb, 6); x.fill(); x.fillStyle = "#0b0c0d"; const [sa, sb] = P(-0.008, -0.16); x.fillRect(sa, sb, 0.016 * k, 0.09 * k); }
      label(x, "LDG GEAR", P(0, -0.158)[0], P(0, -0.158)[1] + 5, 9, ink);
      label(x, "UP", P(-0.03, -0.18)[0], P(0, -0.18)[1], 9, ink); label(x, "DN", P(-0.03, -0.235)[0], P(0, -0.235)[1], 9, ink);
      label(x, "AUTO BRAKE", P(0.075, -0.205)[0], P(0, -0.205)[1], 8, ink);
      label(x, "LO  MED  HI", P(0.075, -0.225)[0], P(0, -0.225)[1], 8, ink);
      // outboard: chrono / clock, dimmer and vent labels
      for (const sg of [-1, 1]) {
        const [ca, cb] = P(sg * 1.18 - 0.06, 0.09);
        if (!lbl) { x.fillStyle = "#0a0b0c"; rr(x, ca, cb, 0.12 * k, 0.05 * k, 6); x.fill(); }
        label(x, sg < 0 ? "CHRONO" : "CLOCK", ca + 0.06 * k, cb - 9, 9, ink);
        label(x, sg < 0 ? "ET  04:12" : "UTC  18:42", ca + 0.06 * k, cb + 0.025 * k, 15, lbl ? "#000" : "#3ef07a", "center", 700);
        ["PANEL", "FLOOD", "DISPLAY"].forEach((t, i) => label(x, t, P(sg * 0.93 + (i - 1) * 0.08, 0)[0], P(0, -0.105)[1], 8, ink));
        if (sg > 0) { const [ia, ib] = P(0.93 - 0.06, 0.105); if (!lbl) { x.fillStyle = "#1b1d20"; rr(x, ia, ib, 0.12 * k, 0.12 * k, 8); x.fill(); } label(x, "STBY CMPS", P(0.93, 0)[0], P(0, 0.045)[1], 10, ink); }
        else label(x, "STBY", P(-0.93, 0)[0], P(0, 0.118)[1], 9, ink);
        label(x, "AIR", P(sg * 1.13, -0.215)[0], P(0, -0.215)[1], 9, ink);
        // screws
        if (!lbl) for (const [sx, sy] of [[1.3, 0.2], [0.79, 0.2], [1.3, -0.24], [0.79, -0.24]]) {
          const [qa, qb] = P(sg * sx, sy); x.fillStyle = "#53575d"; x.beginPath(); x.arc(qa, qb, 3, 0, 7); x.fill();
        }
      }
    }
  }
  drawBezel() {
    const W = 512, H = 416, k = W / 0.37, P = (x, y) => [(x + 0.185) * k, (0.15 - y) * k];
    for (const lbl of [false, true]) {
      const x = (lbl ? this.bezelL : this.bezelC).getContext("2d");
      if (!lbl) {
        const g = x.createLinearGradient(0, 0, 0, H); g.addColorStop(0, "#26282b"); g.addColorStop(1, "#18191b"); x.fillStyle = g; x.fillRect(0, 0, W, H);
        const [a, b] = P(-0.172, 0.137); x.fillStyle = "#050506"; rr(x, a - 3, b - 3, 0.344 * k + 6, 0.259 * k + 6, 5); x.fill();
        x.strokeStyle = "rgba(255,255,255,0.08)"; x.lineWidth = 2; rr(x, 3, 3, W - 6, H - 6, 14); x.stroke();
      } else { x.fillStyle = "#000"; x.fillRect(0, 0, W, H); }
      ["MENU", "PFD", "MAP", "PLAN", "CHART", "BACK"].forEach((t, i) => {
        const bx = 0.03 * k + i * 0.045 * k, by = P(0, -0.124)[1];
        if (!lbl) { x.fillStyle = "#34373c"; rr(x, bx, by, 0.036 * k, 0.019 * k, 4); x.fill(); x.fillStyle = "rgba(255,255,255,0.14)"; x.fillRect(bx + 3, by + 1, 0.036 * k - 6, 1.5); }
        label(x, t, bx + 0.018 * k, by + 0.0095 * k, 12, lbl ? "#fff" : "#dfe3e6");
      });
    }
  }
  drawDcp() {
    const W = 1024, H = 82, k = W / 0.5;
    for (const lbl of [false, true]) {
      const x = (lbl ? this.dcpL : this.dcpC).getContext("2d");
      x.fillStyle = lbl ? "#000" : "#25282c"; x.fillRect(0, 0, W, H);
      const ink = lbl ? "#fff" : "#e6e9ec";
      label(x, "BARO", 0.07 * k, 12, 11, ink); label(x, "MINS", 0.15 * k, 12, 11, ink);
      ["RANGE", "TFC", "WX", "TERR", "FRMT", "NAV SRC", "HSI"].forEach((t, i) => {
        const bx = 0.2 * k + i * 0.04 * k;
        if (!lbl) { x.fillStyle = "#3a3e44"; rr(x, bx, 30, 0.033 * k, 34, 4); x.fill(); x.fillStyle = "rgba(255,255,255,0.12)"; x.fillRect(bx + 3, 31, 0.033 * k - 6, 1.5); }
        label(x, t, bx + 0.0165 * k, 47, 11, ink);
      });
    }
  }
  drawPed() {
    const W = 256, H = 720, k = W / 0.32;
    for (const lbl of [false, true]) {
      const x = (lbl ? this.pedL : this.pedC).getContext("2d");
      x.fillStyle = lbl ? "#000" : "#2a2d31"; x.fillRect(0, 0, W, H);
      const ink = lbl ? "#fff" : "#e6e9ec";
      label(x, "THRUST", W / 2, 0.06 * k, 11, ink);
      label(x, "SPD BRK", 0.03 * k, 0.12 * k, 9, ink, "left"); label(x, "FLAPS", W - 0.03 * k, 0.12 * k, 9, ink, "right");
      ["0", "6", "16", "30"].forEach((t, i) => label(x, t, W - 0.012 * k, 0.17 * k + i * 0.035 * k, 9, ink, "right"));
      // cursor control panels
      for (const sx of [0.08, 0.24]) {
        const a = sx * k - 0.07 * k, b = 0.36 * k;
        if (!lbl) { x.fillStyle = "#1c1e21"; rr(x, a, b, 0.14 * k, 0.16 * k, 8); x.fill(); x.fillStyle = "#0d0e10"; rr(x, a + 10, b + 12, 0.14 * k - 20, 0.08 * k, 8); x.fill(); x.fillStyle = "#3a3e44"; x.beginPath(); x.arc(sx * k, b + 0.125 * k, 0.022 * k, 0, 7); x.fill(); }
        label(x, "CCP", sx * k, b + 6, 9, ink);
      }
      // radios
      for (let i = 0; i < 2; i++) {
        const b = (0.56 + i * 0.1) * k;
        if (!lbl) { x.fillStyle = "#1c1e21"; rr(x, 12, b, W - 24, 0.08 * k, 6); x.fill(); x.fillStyle = "#050607"; x.fillRect(24, b + 14, W - 48, 0.035 * k); }
        label(x, i ? "COM 2   121.800   124.350" : "COM 1   120.500   118.850", W / 2, b + 14 + 0.0175 * k, 12, lbl ? "#000" : "#3ef07a", "center", 700);
        label(x, i ? "NAV 2" : "NAV 1  109.55  ILS", W / 2, b + 0.065 * k, 9, ink);
      }
      label(x, "PITCH TRIM", W / 2, 0.86 * k, 9, ink);
    }
  }
  drawMaster() {
    for (const [c, t, col] of [[this.mwC, ["MASTER", "WARNING"], "#ff3a2a"], [this.mcC, ["MASTER", "CAUTION"], "#ffb21a"]]) {
      const x = c.getContext("2d"); x.fillStyle = "#1a0d0b"; x.fillRect(0, 0, 128, 80);
      x.fillStyle = col; x.globalAlpha = 0.9; label(x, t[0], 64, 28, 22, col); label(x, t[1], 64, 54, 22, col); x.globalAlpha = 1;
    }
  }
  // flight control panel: redrawn at a low rate with the live selections
  drawFcp(st) {
    st = st || { spd: 0, hdg: 284, alt: 3000, crs: 284, on: {} };
    const W = 2048, H = 82, k = W / 1.0, X = (m) => (m + 0.5) * k;
    for (const lbl of [false, true]) {
      const x = (lbl ? this.fcpL : this.fcpC).getContext("2d");
      x.fillStyle = lbl ? "#000" : "#25282c"; x.fillRect(0, 0, W, H);
      const ink = lbl ? "#ffe2bd" : "#e6e9ec";
      const readout = (m0, m1, t, title) => {
        if (!lbl) { x.fillStyle = "#050607"; rr(x, X(m0), 30, (m1 - m0) * k, 40, 5); x.fill(); }
        label(x, title, (X(m0) + X(m1)) / 2, 15, 15, ink);
        label(x, t, (X(m0) + X(m1)) / 2, 51, 30, lbl ? "#000" : "#3ef07a", "center", 700);
      };
      const btn = (m, t, on) => {
        const bx = X(m) - 0.0135 * k;
        if (!lbl) { x.fillStyle = "#3a3e44"; rr(x, bx, 28, 0.027 * k, 46, 5); x.fill(); x.fillStyle = "rgba(255,255,255,0.12)"; x.fillRect(bx + 4, 29, 0.027 * k - 8, 2); }
        x.fillStyle = on ? (lbl ? "#7dff9e" : "#58ff86") : (lbl ? "#000" : "#15171a"); x.fillRect(bx + 10, 33, 0.027 * k - 20, 5);
        label(x, t, bx + 0.0135 * k, 56, 18, ink);
      };
      label(x, "CRS 1", X(-0.455), 15, 15, ink);
      readout(-0.425, -0.355, st.spd ? String(Math.round(st.spd)) : "---", "SPD");
      btn(-0.300, "A/T", st.on.at); btn(-0.268, "FLC", false);
      btn(-0.220, "NAV", st.on.nav); btn(-0.188, "APR", st.on.apr); btn(-0.156, "HDG", st.on.hdg);
      readout(-0.125, -0.055, String(st.hdg).padStart(3, "0"), "HDG");
      btn(0.010, "AP", false); btn(0.042, "YD", true); btn(0.074, "FD", st.on.fd);
      readout(0.115, 0.185, String(st.alt), "ALT");
      btn(0.240, "ALT", st.on.alt); btn(0.272, "VS", false); btn(0.304, "VNAV", false);
      label(x, "VS", X(0.35), 15, 15, ink);
      readout(0.385, 0.435, String(st.crs).padStart(3, "0"), "CRS 2");
    }
    this.fcpMat.map.needsUpdate = true; this.fcpMat.emissiveMap.needsUpdate = true;
  }

  // ---------------- lights ----------------
  lights() {
    const sc = this.scene;
    this.center = new T.Vector3(CX, -0.35, -0.25);
    const mk = (size, sz) => {
      const l = new T.DirectionalLight(0xffffff, 1); l.castShadow = true;
      l.shadow.mapSize.set(size, size);
      const c = l.shadow.camera; c.left = -sz; c.right = sz; c.top = sz; c.bottom = -sz; c.near = 0.1; c.far = 9;
      l.shadow.bias = -0.0004; l.shadow.normalBias = 0.012;
      l.target.position.copy(this.center); sc.add(l, l.target); return l;
    };
    this.sun = mk(this.mobile ? 1024 : 2048, 1.7);
    this.skyL = mk(this.mobile ? 512 : 1024, 1.8);
    this.skyL.position.copy(this.center).add(new T.Vector3(0, 0.62, -0.78).multiplyScalar(4));
    this.hemi = new T.HemisphereLight(0xbcd0ea, 0x1a1b1d, 0.2); sc.add(this.hemi);
    this.flood = new T.PointLight(lin(0xffcf9a), 0, 2.4, 2); this.flood.position.set(CX, 0.31, -0.25); sc.add(this.flood);
    // display spill light, placed just below the screens so its reflection never lands on the glass
    this.glow = [CX - 0.43, CX + 0.43].map((x) => { const l = new T.PointLight(lin(0x9cc4ff), 0, 1.1, 2); l.position.set(x, -0.57, -0.73); sc.add(l); return l; });
  }
  // world environment changed: rebuild the window-light environment map and light colours
  setEnv(world) {
    const P = world.P, night = P.night;
    this.night = night;
    const c = cnv(512, 256), x = c.getContext("2d");
    const hex = (n) => "#" + n.toString(16).padStart(6, "0");
    // bounce light off the trim, brighter overhead and behind (lit cabin walls), darker below
    const gi = x.createLinearGradient(0, 0, 0, 256);
    if (night > 0.5) { gi.addColorStop(0, "#07080a"); gi.addColorStop(1, "#030304"); }
    else if (P.sunE < 10) { gi.addColorStop(0, "#6b625c"); gi.addColorStop(0.5, "#4f4945"); gi.addColorStop(1, "#24211f"); }
    else { gi.addColorStop(0, "#8a8781"); gi.addColorStop(0.5, "#6b6964"); gi.addColorStop(1, "#2c2b2a"); }
    x.fillStyle = gi; x.fillRect(0, 0, 512, 256);
    // windows in the body frame: u = 0.25 is straight ahead, right is +u; v: el 0 at y = 128
    const sky = (u0, u1, e0, e1) => {
      const y0 = 128 - (e1 / 180) * 256, y1 = 128 - (e0 / 180) * 256;
      const g = x.createLinearGradient(0, y0, 0, y1); g.addColorStop(0, hex(P.zen)); g.addColorStop(0.7, hex(P.hor)); g.addColorStop(1, hex(P.ground));
      x.fillStyle = g; x.fillRect(u0 * 512, y0, (u1 - u0) * 512, y1 - y0);
    };
    // (measured on the model from mid-deck: windshield open to +-54 deg and up to 12-15 deg under the header; side windows
    // 66..114 deg, where 16 deg of elevation is a compromise between mid-deck and the pilot's own, nearer window)
    sky(0.25 - 0.15, 0.25 + 0.15, -8, 15);
    sky(0.25 - 0.317, 0.25 - 0.183, -8, 16); sky(0.25 + 0.183, 0.25 + 0.317, -8, 16);
    sky(0.25 - 0.317 + 1, 1.0, -8, 16);
    const t = new T.CanvasTexture(c); t.encoding = T.sRGBEncoding; t.mapping = T.EquirectangularReflectionMapping;
    const rt = this.pmrem.fromEquirectangular(t);
    if (this.envRT) this.envRT.dispose();
    this.envRT = rt; this.scene.environment = rt.texture; t.dispose();
    this.skyL.color.copy(lin(P.hor)).lerp(lin(P.zen), 0.4);
    this.skyBase = night > 0.5 ? 0.05 : P.sunE < 10 ? 0.75 : 1.1;
    this.hemi.color.copy(lin(P.hs)); this.hemi.intensity = night > 0.5 ? 0.04 : 0.3;
    this.exposure = night > 0.5 ? 1.25 : P.sunE < 10 ? 1.05 : 0.95;
    const envI = night > 0.5 ? 0.3 : 1.0;
    for (const m of Object.values(this.M)) m.envMapIntensity = envI;
    for (const m of [this.panelFace, this.bezelMat, this.fcpMat, this.dcpMat, this.pedMat]) m.envMapIntensity = envI;
    const labI = night > 0.5 ? 0.9 : night > 0 ? 0.25 : 0;
    for (const m of [this.panelFace, this.bezelMat, this.dcpMat, this.pedMat]) m.emissiveIntensity = labI;
    this.fcpMat.emissiveIntensity = night > 0.5 ? 0.8 : 0.12;
    this.flood.intensity = night > 0.5 ? 0.35 : 0;
    for (const l of this.glow) l.intensity = night > 0.5 ? 0.45 : 0.04;
    const scr = night > 0.5 ? 0.82 : 1;
    for (const m of this.screenMats.concat([this.isiMat])) m.color.setScalar(scr);
    this.envI = envI; this.labI = labI; this.scrI = scr;
    if (this.mdl) this.envModel();
  }

  // ---------------- per frame ----------------
  update(dt, st) {
    this.frameN++;
    const fn = this.frameN, mob = this.mobile;
    // sun in the body frame
    const qa = new T.Quaternion(st.q[1], st.q[2], st.q[3], st.q[0]).invert();
    const sb = st.lightDir.clone().applyQuaternion(qa);
    this.sun.position.copy(this.center).addScaledVector(sb, 4);
    this.sun.color.copy(st.sunColor).convertSRGBToLinear();
    const up = clamp(st.lightDir.y * 6, 0, 1);
    this.sun.intensity = st.sunI * (this.night > 0.5 ? 1.2 : 3.1) * (this.night > 0.5 ? 1 : up);
    this.sun.castShadow = this.sun.intensity > 0.05;
    this.glareU.uSun.value.copy(sb); this.glareU.uCol.value.copy(st.sunColor);
    this.glareU.uI.value = this.night > 0.5 ? 0 : up * clamp(st.skyScale, 0, 1);
    this.skyL.intensity = this.skyBase * st.skyScale;
    if (this.mdl) return this.updateModel(dt, st);
    // controls
    for (const y of this.yokes) { y.piv.rotation.x = clamp(st.pitch, -1, 1) * 7 * D; y.wh.rotation.z = -clamp(st.roll, -1, 1) * 70 * D; }
    const thrA = st.rev ? 32 * D : (20 - st.lever * 50) * D;
    for (const l of this.thr) l.rotation.x = thrA;
    this.flapLv.rotation.x = (-12 + st.flapIdx * 11) * D;
    this.sbLv.rotation.x = (-12 + st.sb * 35) * D;
    this.gearPivot.rotation.x = (st.gearDown ? 28 : -28) * D;
    const down = st.gear > 0.995, transit = st.gear > 0.005 && !down;
    for (const g of this.gearLamps) {
      g.m.material = transit ? g.r : g.g;
      g.g.emissiveIntensity = down ? 2.2 : 0; g.r.emissiveIntensity = transit ? 2.2 : 0;
    }
    const blink = (st.t * 2.5) % 1 < 0.6;
    this.mwMat.emissiveIntensity = st.warn ? (blink ? 1.6 : 0.3) : 0.04;
    this.mcMat.emissiveIntensity = st.caution ? 1.4 : 0.04;
    // displays: PFD every (other) frame, map and engine pages less often
    const d = st.d;
    if (d) {
      const step = mob ? 2 : 1;
      if (fn % step === 0) this.drawDisp(0, d);
      if (fn % (step * 3) === 1 % (step * 3)) this.drawDisp(1, d);
      if (fn % (step * 3) === 2 % (step * 3)) this.drawDisp(2, d);
    }
    if (d && fn % 6 === 0) this.drawIsi(d);
    this.fcpT -= dt;
    if (this.fcpT <= 0) { this.fcpT = 0.4; this.drawFcp(st.fcp); }
  }
  drawIsi(d) {
    const x = this.isiC.getContext("2d"), S = 256, c = S / 2;
    x.save(); x.fillStyle = "#000"; x.fillRect(0, 0, S, S);
    x.beginPath(); x.rect(48, 34, 160, 170); x.clip();
    x.translate(c, 118); x.rotate((-d.roll * Math.PI) / 180);
    const hy = d.pitch * 4;
    x.fillStyle = "#2f7fd2"; x.fillRect(-300, -600 + hy, 600, 600); x.fillStyle = "#7a4f26"; x.fillRect(-300, hy, 600, 600);
    x.strokeStyle = "#fff"; x.lineWidth = 2; x.beginPath(); x.moveTo(-300, hy); x.lineTo(300, hy);
    for (const p of [-10, -5, 5, 10]) { x.moveTo(-14, hy - p * 4); x.lineTo(14, hy - p * 4); } x.stroke();
    x.restore();
    x.strokeStyle = "#ffbf1f"; x.lineWidth = 5; x.beginPath(); x.moveTo(c - 52, 118); x.lineTo(c - 18, 118); x.lineTo(c - 10, 128); x.moveTo(c + 52, 118); x.lineTo(c + 18, 118); x.lineTo(c + 10, 128); x.stroke();
    x.fillStyle = "#111"; x.fillRect(0, 0, S, 32); x.fillRect(0, 206, S, 50);
    label(x, String(Math.round(d.ias)), 40, 118, 26, "#fff"); label(x, String(Math.round(d.baroAlt / 10) * 10), 218, 118, 22, "#fff");
    label(x, "STBY", c, 18, 18, "#36dcff"); label(x, Math.round(d.hdg).toString().padStart(3, "0") + "°", c, 230, 24, "#fff");
    this.isiT.needsUpdate = true;
  }
  drawDisp(i, d) {
    const c = this.dc[i], x = c.getContext("2d"), W = 1024 / 3, H = 256;
    x.setTransform(3, 0, 0, 3, 0, 0);
    if (i === 0) Panel.pfd(x, 0, 0, W, H, d);
    else if (i === 1) Panel.nd(x, 0, 0, W, H, d.nd, { WORLD });
    else Panel.eicas(x, 0, 0, W, H, d.eicas);
    this.dt[i].needsUpdate = true;
  }
  render(look, headOff) {
    const r = this.renderer;
    this._rT = performance.now();
    this.cam.position.set(headOff[0], headOff[1], headOff[2]);
    // the view turned under a resting pointer: the hovered control is no longer under it
    if (this.hover && !this.drag && this.cam.quaternion.angleTo(look) > 0.004) this.setHover(null);
    this.cam.quaternion.copy(look);
    if (this.hud) { if (this.hud.on) { if (!this.mobile || this.frameN % 2 === 0) this.drawHud(); } else this.hud.mesh.visible = false; }
    const tm = r.toneMapping, oe = r.outputEncoding, ac = r.autoClear, ex = r.toneMappingExposure;
    r.toneMapping = T.ACESFilmicToneMapping; r.toneMappingExposure = this.exposure; r.outputEncoding = T.sRGBEncoding; r.autoClear = false;
    r.clearDepth();
    r.render(this.scene, this.cam);
    r.toneMapping = tm; r.outputEncoding = oe; r.autoClear = ac; r.toneMappingExposure = ex;
  }
  setView(fov, aspect) {
    if (this.cam.fov !== fov || this.cam.aspect !== aspect) { this.cam.fov = fov; this.cam.aspect = aspect; this.cam.updateProjectionMatrix(); }
  }

  // ---------------- authored model (model/build_cockpit.py → cockpit.glb + baked AO) ----------------
  // Resolves true once the model replaces the procedural deck, false if it is unavailable.
  loadModel(url, aoUrl) {
    return new Promise((resolve) => {
      if (!T.GLTFLoader) return resolve(false);
      let done = false; const fin = (ok) => { if (!done) { done = true; resolve(ok); } };
      setTimeout(() => fin(false), 25000);
      // The model is fetched after page load, so a page reload alone does not refetch it: always revalidate it
      // (a 304 when unchanged), and fetch the baked AO map under the build stamp the model carries.
      const gl = new T.GLTFLoader(); gl.setRequestHeader({ "Cache-Control": "no-cache" });
      gl.load(url, (g) => {
        const v = g.scene.userData && g.scene.userData.build;
        const ao = new Promise((res) => { if (!aoUrl) return res(null); new T.TextureLoader().load(aoUrl + (v ? "?v=" + v : ""), res, undefined, () => res(null)); });
        ao.then((aoT) => {
          // the AO map is baked at 4096; phones get it at half size (a quarter of the texture memory)
          if (aoT && this.mobile && aoT.image && aoT.image.width > 2048) {
            const c = cnv(2048, 2048); c.getContext("2d").drawImage(aoT.image, 0, 0, 2048, 2048); aoT.dispose(); aoT = new T.CanvasTexture(c);
          }
          try { this.useModel(g.scene, aoT); fin(true); } catch (e) { console.error("cockpit model", e); fin(false); }
        });
      }, undefined, (e) => { console.warn("cockpit model unavailable", e); fin(false); });
    });
  }
  useModel(g, aoT) {
    const M = this.M;
    if (aoT) { aoT.flipY = false; aoT.encoding = T.LinearEncoding; aoT.needsUpdate = true; }
    const BUMP = {
      leather_trim: [M.trim.bumpMap, 0.0007], leather_seat: [M.trim.bumpMap, 0.0012], sidewall_pad: [M.trim.bumpMap, 0.0005], yoke_leather: [M.trim.bumpMap, 0.0012],
      panel_grey: [M.paint.bumpMap, 0.0006], panel_grey_dk: [M.paint.bumpMap, 0.0006], post_charcoal: [M.paint.bumpMap, 0.0005],
      glareshield: [M.suede.bumpMap, 0.0012], carpet: [M.suede.bumpMap, 0.002], rubber: [M.rubber.bumpMap, 0.0008],
      fcp_grey: [M.paint.bumpMap, 0.0004], fcp_inset: [M.paint.bumpMap, 0.0004], inset_grey: [M.paint.bumpMap, 0.0005],
    };
    const carbon = this.carbonT || (this.carbonT = ctex(carbonCanvas(), true, 40));
    const cache = new Map(); this.mMats = [];
    const matFor = (src, ao) => {
      const k = src.name + (ao ? "#ao" : ""); if (cache.has(k)) return cache.get(k);
      const m = src.clone(); m.name = src.name;
      const b = BUMP[src.name]; if (b) { m.bumpMap = b[0]; m.bumpScale = b[1]; }
      // glossy clear-coated carbon weave: the weave is both the colour and a faint relief under the coat
      if (src.name === "carbon") { m.map = carbon; m.color.setRGB(1, 1, 1); m.bumpMap = carbon; m.bumpScale = 0.0003; }
      if (ao) { m.aoMap = aoT; m.aoMapIntensity = 1; }
      cache.set(k, m); this.mMats.push(m); return m;
    };
    // live screens: canvases drawn by Panel; glTF UVs need flipY off
    const screen = (w, h) => {
      const c = cnv(w, h), t = new T.CanvasTexture(c);
      t.encoding = T.sRGBEncoding; t.flipY = false; t.anisotropy = 8; t.minFilter = T.LinearMipmapLinearFilter;
      return { c, t, m: new T.MeshBasicMaterial({ map: t, toneMapped: false }) };
    };
    const S = (this.mScr = {
      main: screen(1024, 768), ctr: screen(1024, 768), ped: screen(768, 576), nd: { c: cnv(424, 768) },
      dcp: screen(192, 128), rmu: screen(288, 192), ro: [0, 1, 2, 3].map(() => screen(256, 76)),
    });
    // The glossy cove under the glareshield mirrors the displays. They are drawn live, so the mirror image is faked: the
    // model's cove carries UVs into a picture of the centre panel face (where the pilot's eye sees each point of it
    // reflect), and a small, soft copy of the display canvases is painted into that picture a few times a second.
    const GL = g.userData && g.userData.glow; this.coveRefl = null;
    if (GL) {
      const c = cnv(48, 12), t = new T.CanvasTexture(c);
      t.encoding = T.sRGBEncoding; t.flipY = false; t.generateMipmaps = false; t.minFilter = t.magFilter = T.LinearFilter;
      const src = { screen_capt: S.main.c, screen_fo: S.main.c, screen_ctr: S.ctr.c, screen_isi: this.isiC };
      this.coveRefl = { c, t, mid: cnv(192, 48), mats: [], rects: Object.keys(GL).filter((k) => src[k]).map((k) => [src[k], GL[k]]) };
    }
    const isiT = new T.CanvasTexture(this.isiC); isiT.encoding = T.sRGBEncoding; isiT.flipY = false;
    this.isiT = isiT; this.isiMat = new T.MeshBasicMaterial({ map: isiT, toneMapped: false });
    this.screenMats = [S.main.m, S.ctr.m, S.ped.m, S.dcp.m, S.rmu.m].concat(S.ro.map((r) => r.m));
    const SCR = { screen_capt: S.main.m, screen_fo: S.main.m, screen_ctr: S.ctr.m, screen_ped: S.ped.m, screen_isi: this.isiMat, screen_dcp_l: S.dcp.m, screen_dcp_r: S.dcp.m, screen_rmu_l: S.rmu.m, screen_rmu_r: S.rmu.m,
      fcp_ro_1: S.ro[0].m, fcp_ro_2: S.ro[1].m, fcp_ro_3: S.ro[2].m, fcp_ro_4: S.ro[3].m };
    const GLASS = ["screen_capt", "screen_fo", "screen_ctr", "screen_ped", "screen_isi"];
    const lampM = (c) => new T.MeshStandardMaterial({ color: lin(0x141414), roughness: 0.3, emissive: lin(c), emissiveIntensity: 0 });
    this.mLamp = { warn: lampM(0xff3020), caut: lampM(0xffb000), gear: lampM(0x35ff6a), led: [] };
    const glassM = this.glassMat.clone(); glassM.polygonOffset = true; glassM.polygonOffsetFactor = -2; glassM.polygonOffsetUnits = -2;
    this.mGlass = glassM;
    // panel lettering: the model carries the atlas layout, the text is drawn here
    const LB = g.userData && g.userData.labels;
    if (LB) {
      this.labelData = LB; this.labelC = cnv(LB.size[0], LB.size[1]);
      const t = (this.labelT = new T.CanvasTexture(this.labelC));
      t.flipY = false; t.encoding = T.sRGBEncoding; t.anisotropy = 8; t.minFilter = T.LinearMipmapLinearFilter;
      this.labelMat = new T.MeshStandardMaterial({ map: t, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
        roughness: 0.7, metalness: 0, emissive: lin(0xfff1dc), emissiveMap: t, emissiveIntensity: 0 });
      this.drawLabels();
      if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => this.drawLabels());
    }
    const meshes = []; g.traverse((o) => { if (o.isMesh) meshes.push(o); });
    for (const o of meshes) {
      const n = o.material.name, isStatic = !!o.geometry.attributes.uv2;
      o.castShadow = o.receiveShadow = true;
      if (SCR[n]) {
        o.material = SCR[n]; o.castShadow = false;
        if (GLASS.includes(n)) { const gl = new T.Mesh(o.geometry, glassM); gl.renderOrder = 2; o.add(gl); }
      } else if (n === "labels") {
        if (this.labelMat) { o.material = this.labelMat; o.castShadow = false; o.renderOrder = 1; } else o.visible = false;
      } else if (n.startsWith("face_")) o.visible = false;
      else if (n === "lamp_warn") o.material = this.mLamp.warn;
      else if (n === "lamp_caut") o.material = this.mLamp.caut;
      else if (n === "lamp_green") o.material = this.mLamp.gear;
      else {
        o.material = matFor(o.material, isStatic && aoT);
        if (n === "cove_gloss" && this.coveRefl) {
          const m = o.material; m.emissiveMap = this.coveRefl.t; m.emissive.setRGB(1, 1, 1); m.emissiveIntensity = 0.34;
          if (!this.coveRefl.mats.includes(m)) this.coveRefl.mats.push(m);
        }
        if (n === "led_strip") { o.material.emissive = lin(0x3f8fff); o.material.color = lin(0x10141a); if (!this.mLamp.led.includes(o.material)) this.mLamp.led.push(o.material); o.castShadow = false; }
      }
    }
    const N = (n) => { const o = g.getObjectByName(n); if (o) o.userData.rest = o.rotation.clone(); return o; };
    this.mYokes = ["L", "R"].map((s) => ({ col: N("yoke_col_" + s), wh: N("yoke_wheel_" + s) }));
    this.mThr = [N("thrust_L"), N("thrust_R")].filter(Boolean);
    this.mSb = N("speedbrake"); this.mFlap = N("flap_lever"); this.mGear = N("gear_handle");
    try { this.setupControls(g); } catch (e) { console.error("cockpit controls", e); }
    try { this.yokeLegends(); } catch (e) { console.error("yoke legends", e); }
    try { this.setupHud(g); } catch (e) { console.error("hud", e); }
    // windshield glare panes, matched to the model's window openings
    const quad = (a, b, cc, dd) => {
      const q = new T.BufferGeometry();
      q.setAttribute("position", new T.Float32BufferAttribute([...a, ...b, ...cc, ...a, ...cc, ...dd], 3));
      q.setAttribute("uv", new T.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1], 2));
      const m = new T.Mesh(q, this.glareMat); m.renderOrder = 3; g.add(m);
    };
    // the model lists its window panes (front and side, per side); older models fall back to fixed ones
    const WIN = g.userData && g.userData.windows;
    if (WIN) for (const q of WIN) quad(...q);
    else for (const sg of [1, -1]) {
      const X = (x) => (sg > 0 ? x : MX(x));
      quad([X(-0.40), -0.12, -0.88], [CX, -0.13, -1.14], [CX, 0.38, -0.57], [X(-0.475), 0.38, -0.39]);
      quad([X(-0.465), -0.04, -0.82], [X(-0.465), -0.04, 0.30], [X(-0.465), 0.39, 0.30], [X(-0.465), 0.39, -0.40]);
    }
    this.root.visible = false;
    this.mroot = g; this.scene.add(g);
    this.mdl = true;
    this.drawFcpModel(null);
    if (this.trim) this.setTrim(this.trim);
    if (this.envI !== undefined) this.envModel();
  }
  // ---------------- HUD ----------------
  // The combiner (model node hud_combiner, scene extras "hud") swings down about its drum in 1.6 s. Once it is down and
  // locked the symbology is drawn into a canvas laid on the plate. Everything that stands for a direction outside (horizon
  // and heading marks, pitch ladder, glideslope reference line, flight path marker, guidance cue) goes where the ray from the
  // eye in that direction crosses the plate, recomputed each frame from where the eye is: so it lies on the world as a
  // collimated image does, whichever way the head turns. Readouts sit at fixed angles from the boresight.
  setupHud(g) {
    const H = g.userData && g.userData.hud, node = g.getObjectByName("hud_combiner");
    if (!H || !node || !H.plate) return;
    const hud = { node, H, k: 0, on: false, stow: H.stow * D, pick: [] };
    node.rotation.set(-hud.stow, 0, 0);
    let glass = null;
    node.traverse((o) => { if (!o.isMesh || !o.material) return; if (o.material.name === "shell_hud_glass") glass = o; else hud.pick.push(o); });
    const piv = H.pivot;
    hud.plate = new T.Matrix4().makeTranslation(-piv[0], -piv[1], -piv[2]).multiply(new T.Matrix4().set(...H.plate.M));   // plate frame, in the node's
    // the symbology sits just in front of the glass's pilot-side face
    let zf = 0;
    if (glass) {
      const toPlate = new T.Matrix4().copy(hud.plate).invert().multiply(glass.matrix), p = glass.geometry.attributes.position, v = new T.Vector3();
      zf = -1; for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(toPlate); zf = Math.max(zf, v.z); }
    }
    const ol = H.plate.outline;
    const b = hud.b = { x0: Math.min(...ol.map((q) => q[0])), x1: Math.max(...ol.map((q) => q[0])), y0: Math.min(...ol.map((q) => q[1])), y1: Math.max(...ol.map((q) => q[1])) };
    const W = 1024, Hp = Math.round((W * (b.y1 - b.y0)) / (b.x1 - b.x0));
    hud.c = cnv(W, Hp); hud.x = hud.c.getContext("2d");
    const tex = hud.tex = new T.CanvasTexture(hud.c);
    tex.encoding = T.sRGBEncoding; tex.generateMipmaps = false; tex.minFilter = tex.magFilter = T.LinearFilter;
    const geo = new T.ShapeGeometry(new T.Shape(ol.map((q) => new T.Vector2(q[0], q[1]))), 4), pa = geo.attributes.position, uv = geo.attributes.uv;
    for (let i = 0; i < pa.count; i++) uv.setXY(i, (pa.getX(i) - b.x0) / (b.x1 - b.x0), (pa.getY(i) - b.y0) / (b.y1 - b.y0));
    geo.translate(0, 0, zf + 0.0006); geo.applyMatrix4(hud.plate);
    hud.mesh = new T.Mesh(geo, new T.MeshBasicMaterial({ map: tex, transparent: true, blending: T.AdditiveBlending, depthWrite: false, toneMapped: false, side: T.DoubleSide }));
    hud.mesh.renderOrder = 8; hud.mesh.frustumCulled = false; hud.mesh.visible = false; node.add(hud.mesh);
    hud.Mw = new T.Matrix4(); hud.Mi = new T.Matrix4(); hud.v = new T.Vector3(); hud.w = new T.Vector3(); hud.P0 = new T.Vector3(); hud.N = new T.Vector3();
    this.hud = hud;
  }
  updateHud(dt, st) {
    const h = this.hud, G = window.__sim && window.__sim.G, want = G && G.hudDown ? 1 : 0;
    if (h.k !== want) {
      h.k += clamp(want - h.k, -dt / 1.6, dt / 1.6);
      const e = h.k * h.k * (3 - 2 * h.k);
      h.node.rotation.set(-h.stow * (1 - e), 0, 0);
    }
    h.on = h.k > 0.999; h.st = st;
  }
  drawHud() {
    const h = this.hud, sim = window.__sim, s = sim && sim.ac && sim.ac.s, d = h.st && h.st.d, F = window.FDM;
    if (!s || !d || !F) return;
    const G = sim.G, brt = G.hudBrt === undefined ? 0.8 : G.hudBrt, full = !G.hudMode;
    h.node.updateMatrixWorld(true);
    const Mw = h.Mw.multiplyMatrices(h.node.matrixWorld, h.plate), Mi = h.Mi.copy(Mw).invert();
    const E = this.cam.position, P0 = h.P0.setFromMatrixPosition(Mw), N = h.N.setFromMatrixColumn(Mw, 2).normalize();
    const b = h.b, W = h.c.width, Hp = h.c.height, x = h.x, v = h.v, w = h.w;
    // a direction in the body (= deck) frame -> canvas px where its ray from the eye meets the plate (null if it misses)
    const proj = (dx, dy, dz) => {
      v.set(dx, dy, dz).normalize(); const dn = v.dot(N); if (dn > -1e-4) return null;
      const t = w.copy(P0).sub(E).dot(N) / dn; if (t <= 0) return null;
      w.copy(E).addScaledVector(v, t).applyMatrix4(Mi);
      return [((w.x - b.x0) / (b.x1 - b.x0)) * W, ((b.y1 - w.y) / (b.y1 - b.y0)) * Hp];
    };
    const qi = F.qinv(s.q), body = (a) => F.qrot(qi, a);
    // a world direction by true azimuth / elevation (deg) -> canvas px
    const wd = (az, el) => { const A = az * D, E_ = el * D, c = Math.cos(E_); const p = body([Math.sin(A) * c, Math.sin(E_), -Math.cos(A) * c]); return proj(p[0], p[1], p[2]); };
    // a direction fixed to the aircraft, by angles from the boresight (deg) -> canvas px
    const bs = (az, el) => { const A = az * D, E_ = el * D, c = Math.cos(E_); return proj(Math.sin(A) * c, Math.sin(E_), -Math.cos(A) * c); };
    const o0 = bs(0, 0), o1 = bs(0, 1); if (!o0 || !o1) return;
    const ppd = Math.abs(o1[1] - o0[1]);                     // px per degree near the boresight
    const e = F.euler(s.q), hdgT = e.hdg / D, magVar = hdgT - d.hdg;
    const gs = Math.hypot(s.vel[0], s.vel[2]), trk = gs > 15 ? Math.atan2(s.vel[0], -s.vel[2]) / D : hdgT;
    x.clearRect(0, 0, W, Hp);
    const col = `rgba(96,255,128,${brt})`, lw = Math.max(2, ppd * 0.09), fs = Math.round(ppd * 0.78);
    x.strokeStyle = x.fillStyle = col; x.lineWidth = lw; x.lineCap = "round"; x.lineJoin = "round";
    x.font = `600 ${fs}px ${FONT}`; x.textBaseline = "middle";
    const line = (pts, dash) => { const q = pts.filter(Boolean); if (q.length < 2) return; x.setLineDash(dash || []); x.beginPath(); x.moveTo(q[0][0], q[0][1]); for (let i = 1; i < q.length; i++) x.lineTo(q[i][0], q[i][1]); x.stroke(); x.setLineDash([]); };
    const text = (t, p, al, sz) => { if (!p) return; x.textAlign = al || "center"; if (sz) x.font = `600 ${Math.round(sz)}px ${FONT}`; x.fillText(t, p[0], p[1]); if (sz) x.font = `600 ${fs}px ${FONT}`; };
    // horizon, with heading marks along it (magnetic, every 5 deg, numbered every 10)
    const hz = []; for (let a = -40; a <= 40; a += 2) hz.push(wd(trk + a, 0)); line(hz);
    const m0 = Math.ceil((trk - magVar - 36) / 5) * 5;
    for (let m = m0; m <= trk - magVar + 36; m += 5) {
      const p = wd(m + magVar, 0), q = wd(m + magVar, m % 10 === 0 ? 0.9 : 0.5); line([p, q]);
      if (m % 10 === 0) { const r = wd(m + magVar, 1.6); text(String(((m % 360) + 360) % 360 / 10 | 0).padStart(2, "0"), r, "center", fs * 0.8); }
    }
    // pitch ladder about the track: rungs every 5 deg, dashed below the horizon, ends turned toward it
    if (full) for (let el = -20; el <= 25; el += 5) {
      if (!el) continue;
      const tip = el > 0 ? -0.8 : 0.8;
      for (const sg of [-1, 1]) {
        const a1 = trk + sg * 3, a2 = trk + sg * 8;
        line([wd(a1, el + tip), wd(a1, el), wd(a2, el)], el < 0 ? [ppd * 0.6, ppd * 0.4] : null);
        text(String(Math.abs(el)), wd(trk + sg * 9.6, el), "center", fs * 0.8);
      }
    }
    // -3 deg glideslope reference line
    line([wd(trk - 10, -3), wd(trk - 4, -3)], [ppd * 0.9, ppd * 0.5]); line([wd(trk + 4, -3), wd(trk + 10, -3)], [ppd * 0.9, ppd * 0.5]);
    // flight path marker
    let fp = null;
    if (Math.hypot(s.vel[0], s.vel[1], s.vel[2]) > 15) { const vb = body(s.vel); fp = proj(vb[0], vb[1], vb[2]); }
    if (fp) {
      const r = ppd * 0.42, [cx, cy] = fp;
      x.beginPath(); x.arc(cx, cy, r, 0, Math.PI * 2); x.stroke();
      line([[cx - r, cy], [cx - r * 2.6, cy]]); line([[cx + r, cy], [cx + r * 2.6, cy]]); line([[cx, cy - r], [cx, cy - r * 2]]);
      // guidance cue: fly the marker onto it
      if (d.fd && d.fd.on) {
        const gx = cx + (clamp(d.fd.r, -20, 20) / 20) * ppd * 5, gy = cy - clamp(d.fd.p, -8, 8) * ppd;
        x.beginPath(); x.arc(gx, gy, r * 0.55, 0, Math.PI * 2); x.stroke();
      }
    }
    // bank scale below the boresight: marks at 0 10 20 30 45, pointer for the bank
    if (full) {
      const c = bs(0, 0), R_ = ppd * 6;
      for (const a of [-45, -30, -20, -10, 0, 10, 20, 30, 45]) {
        const t = (90 + a) * D, L = a === 0 || Math.abs(a) === 30 ? 0.9 : 0.5;
        line([[c[0] + Math.cos(t) * R_, c[1] + Math.sin(t) * R_ + ppd * 1.5], [c[0] + Math.cos(t) * (R_ + ppd * L), c[1] + Math.sin(t) * (R_ + ppd * L) + ppd * 1.5]]);
      }
      const t = (90 - e.roll / D) * D, px = c[0] + Math.cos(t) * (R_ - ppd * 0.2), py = c[1] + Math.sin(t) * (R_ - ppd * 0.2) + ppd * 1.5;
      x.beginPath(); x.moveTo(px, py); x.lineTo(px - Math.sin(t) * ppd * 0.4 - Math.cos(t) * ppd * 0.7, py + Math.cos(t) * ppd * 0.4 - Math.sin(t) * ppd * 0.7);
      x.lineTo(px + Math.sin(t) * ppd * 0.4 - Math.cos(t) * ppd * 0.7, py - Math.cos(t) * ppd * 0.4 - Math.sin(t) * ppd * 0.7); x.closePath(); x.stroke();
    }
    // readouts: speed left, altitude right, boxed; ground speed and vertical speed under them
    const box = (t, p, al) => {
      if (!p) return; x.textAlign = al; x.font = `700 ${Math.round(fs * 1.15)}px ${FONT}`;
      const tw = x.measureText(t).width, bw = tw + ppd * 0.8, bh = fs * 1.5, bx = al === "right" ? p[0] - bw : p[0];
      x.save(); x.globalCompositeOperation = "destination-out"; x.fillRect(bx - lw, p[1] - bh / 2 - lw, bw + 2 * lw, bh + 2 * lw); x.restore();   // lines behind the box are cut away
      x.strokeRect(bx, p[1] - bh / 2, bw, bh); x.fillText(t, al === "right" ? p[0] - ppd * 0.4 : p[0] + ppd * 0.4, p[1] + 1); x.font = `600 ${fs}px ${FONT}`;
    };
    box(String(Math.round(d.ias)), bs(-11, -3), "right");
    box(String(Math.round(d.baroAlt / 10) * 10), bs(11, -3), "left");
    if (full) {
      text("GS " + Math.round(gs / 0.514444), bs(-13.5, -5), "left");
      const vs = Math.round(d.vs / 10) * 10; text((vs > 0 ? "+" : "") + vs, bs(11.5, -5), "left");
      if (d.bugs && d.bugs.sel) text("SPD " + Math.round(d.bugs.sel), bs(-13.5, -1), "left", fs * 0.85);
    }
    // radio altitude near the ground
    if (d.ra < 1500 && !s.wow) text(String(Math.round(d.ra / (d.ra < 200 ? 1 : 10)) * (d.ra < 200 ? 1 : 10)) + " RA", bs(0, -10.0), "center");
    if (d.minsAlert) text("MINIMUMS", bs(-7, -6.5), "center", fs * 1.1);
    // ILS deviation: localizer under the centre, glideslope beside the altitude
    if (full && d.ils && d.ils.valid) {
      const lc = bs(0, -11.7), dot = ppd * 1.1;
      if (lc) {
        for (const k of [-2, -1, 1, 2]) { x.beginPath(); x.arc(lc[0] + k * dot, lc[1], ppd * 0.16, 0, Math.PI * 2); x.stroke(); }
        const lx = lc[0] + clamp(d.ils.loc, -2.4, 2.4) * dot; x.beginPath(); x.moveTo(lx, lc[1] - ppd * 0.35); x.lineTo(lx + ppd * 0.3, lc[1]); x.lineTo(lx, lc[1] + ppd * 0.35); x.lineTo(lx - ppd * 0.3, lc[1]); x.closePath(); x.fill();
      }
      const gc = bs(9.3, -3);
      if (gc && d.ils.gsValid) {
        for (const k of [-2, -1, 1, 2]) { x.beginPath(); x.arc(gc[0], gc[1] + k * dot, ppd * 0.16, 0, Math.PI * 2); x.stroke(); }
        const gy = gc[1] + clamp(d.ils.gs, -2.4, 2.4) * dot; x.beginPath(); x.moveTo(gc[0], gy - ppd * 0.35); x.lineTo(gc[0] + ppd * 0.3, gy); x.lineTo(gc[0], gy + ppd * 0.35); x.lineTo(gc[0] - ppd * 0.3, gy); x.closePath(); x.fill();
      }
    }
    // modes across the top: autothrottle, lateral, vertical (armed ones smaller, after)
    const fm = d.fma || {};
    if (fm.ap) text("AP", bs(0, 4.6), "center", fs * 0.9);
    text([fm.at, fm.lat, fm.vert].filter(Boolean).join("   "), bs(0, 3.3), "center");
    const arm = [fm.latArmed, fm.vertArmed].filter(Boolean).join("  "); if (arm) text(arm, bs(0, 2.1), "center", fs * 0.75);
    h.tex.needsUpdate = true; h.mesh.visible = true;
  }
  // ---------------- yoke legends ----------------
  // The model marks each legend on the yoke horns with a small white bar (its decals cannot ride a moving part). Here each
  // bar is swapped for the lettering on the real Global wheel: a text decal in the wheel's own frame, placed and turned like
  // the bar it replaces, plus the embossed BOMBARDIER GLOBAL on the hub. One mesh per wheel, one shared atlas.
  yokeLegends() {
    // the bars by (o, y) in cm: o = outboard of the hub (negative: inboard), y = up the wheel; NOSE + DN / UP read as one line
    const MARKS = [
      { k: "dn", o: 15.75, y: 9.42 }, { k: "dn", o: 14.75, y: 9.38 }, { k: "up", o: 17.35, y: 7.2 }, { k: "up", o: 16.25, y: 7.3 },
      { k: "mstr", o: 18.95, y: 4.9 }, { k: "disc", o: 18.0, y: 3.55 }, { k: "ic", o: 15.3, y: 1.95 }, { k: "rt", o: 14.8, y: 1.55 },
      { k: "fpv", o: -14.95, y: 9.25 }, { k: "cage", o: -14.95, y: 7.05 },
    ];
    // tokens: text, or "^" / "v" / "<" small arrows; h = decal height (m), dy = nudge up the letters (m), dxo = nudge outboard
    // (m), vert = runs along the edge, letter tops toward the button
    const TXT = {
      dn: { t: ["NOSE", "^", "DN"], h: 0.0050, dy: -0.0004, dxo: 0.0175 }, up: { t: ["NOSE", "v", "UP"], h: 0.0054 }, mstr: { t: ["MSTR"], h: 0.0052, vert: true, dy: 0.0004 },
      disc: { t: ["DISC"], h: 0.0052 }, ic: { t: ["IC", "<"], h: 0.0046 }, rt: { t: ["R/T", "<"], h: 0.0046 },
      fpv: { t: ["FPV"], h: 0.0058 }, cage: { t: ["CAGE"], h: 0.0058 },
      bomb: { t: ["BOMBARDIER"], h: 0.0102, hub: true, y: 0.0112 }, glob: { t: ["GLOBAL"], h: 0.0175, hub: true, y: -0.004 },
    };
    // atlas
    const W = 1024, Hc = 512, c = cnv(W, Hc), x = c.getContext("2d"), slots = {};
    const draw = () => {
      x.clearRect(0, 0, W, Hc);
      let cx = 4, cy = 4;
      for (const k in TXT) {
        const d = TXT[k], rh = d.hub ? 120 : 64, fs = rh * 0.8, it = d.hub ? "italic " : "";
        x.font = `${it}700 ${fs}px ${FONT}`; x.textBaseline = "middle"; x.textAlign = "left";
        const gap = fs * 0.22, aw = fs * 0.5;
        const wid = d.t.reduce((a, t, i) => a + (t.length === 1 && "^v<".includes(t) ? aw : x.measureText(t).width) + (i ? gap : 0), 0) + 8;
        if (cx + wid > W - 4) { cx = 4; cy += 124; }
        const midY = cy + rh / 2;
        const glyphs = (fill) => {
          let px = cx + 4;
          d.t.forEach((t, i) => {
            if (i) px += gap;
            if (t.length === 1 && "^v<".includes(t)) {
              const a = fs * 0.3; x.beginPath();
              if (t === "^") { x.moveTo(px, midY + a); x.lineTo(px + aw, midY + a); x.lineTo(px + aw / 2, midY - a); }
              else if (t === "v") { x.moveTo(px, midY - a); x.lineTo(px + aw, midY - a); x.lineTo(px + aw / 2, midY + a); }
              else { x.moveTo(px + aw, midY - a * 0.8); x.lineTo(px + aw, midY + a * 0.8); x.lineTo(px, midY); }
              x.closePath(); x.fillStyle = fill; x.fill(); px += aw;
            } else { x.fillStyle = fill; x.fillText(t, px, midY + fs * 0.04); px += x.measureText(t).width; }
          });
        };
        if (d.hub) {
          // pressed into the leather: dark lower edge, faint lit upper edge, face a shade lighter than the black
          x.save(); x.translate(2, 3); glyphs("rgba(0,0,0,0.7)"); x.restore();
          x.save(); x.translate(-1, -1.5); glyphs("rgba(255,255,255,0.16)"); x.restore();
          glyphs("rgba(58,60,64,0.95)");
        } else glyphs("#f4f4f0");
        slots[k] = { u0: cx / W, u1: (cx + wid) / W, v0: 1 - (cy + rh) / Hc, v1: 1 - cy / Hc, asp: wid / rh };
        cx += wid + 6;
      }
    };
    draw();
    const tex = ctex(c, true); tex.anisotropy = 8;
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { draw(); tex.needsUpdate = true; });
    const mat = new T.MeshStandardMaterial({ map: tex, transparent: true, depthWrite: false, roughness: 0.6, metalness: 0,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const V = (a, i) => new T.Vector3(a.getX(i), a.getY(i), a.getZ(i));
    for (const y of this.mYokes) {
      if (!y.wh) continue;
      let wm = null, side = 0;
      y.wh.traverse((o) => {
        if (!o.isMesh || !o.material) return;
        if (o.material.name === "knob_white") wm = o;
        if (o.material.name === "key_cap") { o.geometry.computeBoundingBox(); side = Math.sign(o.geometry.boundingBox.min.x + o.geometry.boundingBox.max.x); }
      });
      if (!wm || !side || !wm.geometry.index) continue;
      const geo = wm.geometry, pos = geo.attributes.position, nor = geo.attributes.normal, idx = geo.index.array;
      // the bars are the four-vertex islands of the white mesh
      const par = Array.from({ length: pos.count }, (_, i) => i), f = (i) => { while (par[i] !== i) i = par[i] = par[par[i]]; return i; };
      for (let t = 0; t < idx.length; t += 3) { par[f(idx[t])] = f(idx[t + 1]); par[f(idx[t + 1])] = f(idx[t + 2]); }
      const isl = new Map(); for (let i = 0; i < pos.count; i++) { const r = f(i); if (!isl.has(r)) isl.set(r, []); isl.get(r).push(i); }
      const groups = {}, bar = new Set();
      for (const vs of isl.values()) {
        if (vs.length !== 4) continue;
        const P = vs.map((i) => V(pos, i)), ctr = P.reduce((a, p) => a.add(p), new T.Vector3()).multiplyScalar(0.25);
        const o = ctr.x * side * 100, yy = ctr.y * 100;      // side: -1 = captain (outboard is -x), +1 = first officer
        let best = null, bd = 1;
        for (const m of MARKS) { const dd = Math.hypot(m.o - o, m.y - yy); if (dd < bd) { bd = dd; best = m; } }
        if (!best) continue;
        vs.forEach((i) => bar.add(i));
        // the bar's long side: of the six vertex pairs, the 3rd / 4th longest are the long edges (the longest two are diagonals)
        const prs = []; for (let a = 0; a < 4; a++) for (let b = a + 1; b < 4; b++) prs.push([P[a].distanceTo(P[b]), a, b]);
        prs.sort((p, q) => p[0] - q[0]);
        const ax = P[prs[2][2]].clone().sub(P[prs[2][1]]).normalize();
        const n = vs.reduce((a, i) => a.add(V(nor, i)), new T.Vector3()).normalize();
        (groups[best.k] || (groups[best.k] = [])).push({ P, ctr, ax, n });
      }
      // drop the bars from the white mesh (the button cap in it stays)
      const kept = []; for (let t = 0; t < idx.length; t += 3) if (!bar.has(idx[t])) kept.push(idx[t], idx[t + 1], idx[t + 2]);
      geo.setIndex(kept);
      // lettering
      const P3 = [], N3 = [], UV = [], IX = [];
      const quad = (ctr, u, v, n, w, h, s, z) => {   // z(x, y) lifts a grid onto a curved face (hub)
        const nx = z ? 16 : 1, ny = z ? 3 : 1, b = P3.length / 3;
        for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) {
          const a = i / nx - 0.5, e = j / ny - 0.5, p = ctr.clone().addScaledVector(u, a * w).addScaledVector(v, e * h);
          if (z) p.z = z(p.x, p.y);
          p.addScaledVector(n, 0.00025);
          P3.push(p.x, p.y, p.z); N3.push(n.x, n.y, n.z); UV.push(s.u0 + (s.u1 - s.u0) * (i / nx), s.v0 + (s.v1 - s.v0) * (j / ny));
        }
        for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
          const q = b + j * (nx + 1) + i; IX.push(q, q + 1, q + nx + 2, q, q + nx + 2, q + nx + 1);
        }
      };
      for (const k in groups) {
        const gq = groups[k], d = TXT[k], s = slots[k];
        const n = gq.reduce((a, q) => a.add(q.n), new T.Vector3()).normalize();
        let u = gq[0].ax.clone().projectOnPlane(n).normalize(), v;
        if (d.vert) {   // along the outer edge: letter tops face inboard, toward the button
          v = n.clone().cross(u).normalize();
          if (v.x * -Math.sign(gq[0].ctr.x) < 0) v.negate();
          u = v.clone().cross(n).normalize();
        } else { if (u.x < 0) u.negate(); v = n.clone().cross(u).normalize(); }
        // centre on the span of all its bars along u, at their mean across it
        const all = gq.flatMap((q) => q.P), m = all.reduce((a, p) => a.add(p), new T.Vector3()).multiplyScalar(1 / all.length);
        let lo = 1e9, hi = -1e9; for (const p of all) { const t = p.clone().sub(m).dot(u); lo = Math.min(lo, t); hi = Math.max(hi, t); }
        const outb = Math.sign(gq[0].ctr.x) * Math.sign(u.x || 1);   // +1 when u points outboard
        quad(m.clone().addScaledVector(u, (lo + hi) / 2 + (d.dxo || 0) * outb).addScaledVector(v, d.dy || 0), u, v, n, d.h * s.asp, d.h, s);
      }
      // hub: the dished disc inside the chrome ring (profile of the model's lathe, r -> height)
      const prof = [[0.0372, 0.0], [0.0345, 0.0012], [0.024, 0.0022], [0.011, 0.0027], [0, 0.0027]];
      const zf = (px, py) => { const r = Math.hypot(px, py); for (let i = 0; i < prof.length - 1; i++) { const [r0, z0] = prof[i], [r1, z1] = prof[i + 1]; if (r <= r0 && r >= r1) return z0 + (z1 - z0) * (r0 - r) / (r0 - r1); } return r > prof[0][0] ? 0 : 0.0027; };
      const Z = new T.Vector3(0, 0, 1), X = new T.Vector3(1, 0, 0), Y = new T.Vector3(0, 1, 0);
      for (const k of ["bomb", "glob"]) { const d = TXT[k], s = slots[k]; quad(new T.Vector3(0, d.y, 0), X, Y, Z, d.h * s.asp, d.h, s, zf); }
      const lg = new T.BufferGeometry();
      lg.setAttribute("position", new T.Float32BufferAttribute(P3, 3)); lg.setAttribute("normal", new T.Float32BufferAttribute(N3, 3));
      lg.setAttribute("uv", new T.Float32BufferAttribute(UV, 2)); lg.setIndex(IX);
      const lm = new T.Mesh(lg, mat); lm.name = "yoke_legends"; lm.renderOrder = 4; lm.castShadow = false; lm.receiveShadow = true;
      wm.add(lm);
    }
  }
  // panel lettering atlas: one entry per label decal (rect in px, lines, colour, style)
  drawLabels() {
    const L = this.labelData, x = this.labelC.getContext("2d");
    const COL = { w: "#eceef0", a: "#ffb21a", r: "#ff4a3a", g: "#3ef07a", c: "#36dcff", k: "#151618" };
    x.clearRect(0, 0, this.labelC.width, this.labelC.height);
    x.textAlign = "center"; x.textBaseline = "middle";
    for (const it of L.items) {
      const [px, py, w, h] = it.r, n = it.t.length, col = COL[it.c] || COL.w, title = it.s === "title";
      if (it.s === "arc") {   // engraved scale arc around a knob, open at the bottom
        const r = Math.min(w, h) / 2, lw = Math.max(1.5, r * 0.07);
        x.strokeStyle = col; x.lineWidth = lw; x.beginPath(); x.arc(px + w / 2, py + h / 2, r - lw, Math.PI * 0.72, Math.PI * 2.28); x.stroke();
        continue;
      }
      let fs = (h / n) * 0.84;
      x.font = `700 ${fs}px ${FONT}`;
      let mw = Math.max(...it.t.map((t) => x.measureText(t).width)) + (title ? h * 3 : 0);
      if (mw > w * 0.95) { fs *= (w * 0.95) / mw; x.font = `700 ${fs}px ${FONT}`; }
      x.save(); x.beginPath(); x.rect(px, py, w, h); x.clip();
      x.fillStyle = col; x.strokeStyle = col;
      it.t.forEach((t, i) => x.fillText(t, px + w / 2, py + (h * (i + 0.5)) / n + fs * 0.05));
      if (title) {
        const tw = x.measureText(it.t[0]).width, cy = py + h / 2, lw = Math.max(1.5, h * 0.1), e = lw;
        x.lineWidth = lw; x.beginPath();
        x.moveTo(px + e, py + h - e); x.lineTo(px + e, cy); x.lineTo(px + w / 2 - tw / 2 - h * 0.5, cy);
        x.moveTo(px + w / 2 + tw / 2 + h * 0.5, cy); x.lineTo(px + w - e, cy); x.lineTo(px + w - e, py + h - e); x.stroke();
      }
      x.restore();
    }
    this.labelT.needsUpdate = true;
  }
  // interior trim colour: "cream" or "tan" leather with matching wall panels
  setTrim(name) {
    this.trim = name;
    if (!this.mdl) return;
    const c = name === "tan" ? { leather_trim: 0xb8976d, leather_seat: 0xb08d62, sidewall_pad: 0xd3cdc2 } : { leather_trim: 0xd9d1c2, leather_seat: 0xe3dccd, sidewall_pad: 0xd8d3c9 };
    for (const m of this.mMats) if (c[m.name] !== undefined) m.color.copy(lin(c[m.name]));
  }
  envModel() {
    const night = this.night;
    for (const m of this.mMats) m.envMapIntensity = this.envI;
    for (const m of this.screenMats.concat([this.isiMat])) m.color.setScalar(this.scrI);
    for (const m of this.mLamp.led) m.emissiveIntensity = night > 0.5 ? 0.35 : night > 0 ? 0.3 : 0.25;
    if (this.coveRefl) for (const m of this.coveRefl.mats) m.emissiveIntensity = 0.34 * this.scrI;
    if (this.labelMat) this.labelMat.emissiveIntensity = night > 0.5 ? 0.85 : night > 0 ? 0.3 : 0;
  }
  // soft copy of the displays for the cove's faked reflection: drawn small, then again much smaller and smeared,
  // so the picture is blurred and steady; a black frame keeps anything mirrored from beyond the panel dark
  drawGlow() {
    const G = this.coveRefl; if (!G) return;
    const a = G.mid.getContext("2d"), W = G.mid.width, H = G.mid.height, b = G.c.getContext("2d"), w = G.c.width, h = G.c.height;
    a.fillStyle = b.fillStyle = "#000"; a.fillRect(0, 0, W, H); a.imageSmoothingQuality = b.imageSmoothingQuality = "high";
    for (const [src, r] of G.rects) a.drawImage(src, r[0] * W, r[1] * H, (r[2] - r[0]) * W, (r[3] - r[1]) * H);
    b.drawImage(G.mid, 0, 0, w, h);
    b.globalAlpha = 0.5; b.drawImage(G.c, 1, 0); b.drawImage(G.c, -1, 0); b.drawImage(G.c, 0, 1); b.globalAlpha = 1;      // a further soft smear, mostly sideways
    b.fillRect(0, 0, w, 1); b.fillRect(0, h - 1, w, 1); b.fillRect(0, 0, 1, h); b.fillRect(w - 1, 0, 1, h);
    G.t.needsUpdate = true;
  }
  updateModel(dt, st) {
    const fn = this.frameN, mob = this.mobile, R = (o) => o.userData.rest;
    if (fn % (mob ? 12 : 6) === 0) this.drawGlow();
    for (const y of this.mYokes) {
      // 7 deg of pull but only 2 deg of push: further forward the wheel meets the trim over the panel wing and the post the panel
      if (y.col) { const p = clamp(st.pitch, -1, 1); y.col.rotation.x = R(y.col).x + (p < 0 ? p * 2 : p * 7) * D; }
      if (y.wh) y.wh.rotation.z = R(y.wh).z - clamp(st.roll, -1, 1) * 70 * D;
    }
    if (this.hud) this.updateHud(dt, st);
    const thrA = st.rev ? 32 * D : (20 - st.lever * 50) * D;
    for (const l of this.mThr) l.rotation.x = R(l).x + thrA;
    if (this.mFlap) this.mFlap.rotation.x = R(this.mFlap).x + (-12 + st.flapIdx * 11) * D;
    if (this.mSb) this.mSb.rotation.x = R(this.mSb).x + (-12 + st.sb * 35) * D;
    if (this.mGear) this.mGear.rotation.x = R(this.mGear).x + (st.gearDown ? 30 : -30) * D;
    const down = st.gear > 0.995, transit = st.gear > 0.005 && !down, L = this.mLamp;
    L.gear.emissive.copy(lin(transit ? 0xff3020 : 0x35ff6a)); L.gear.emissiveIntensity = down || transit ? 2.2 : 0;
    const blink = (st.t * 2.5) % 1 < 0.6;
    L.warn.emissiveIntensity = st.warn ? (blink ? 2.4 : 0.3) : 0.03;
    L.caut.emissiveIntensity = st.caution ? 2.0 : 0.03;
    const d = st.d;
    if (d) {
      const step = mob ? 2 : 1;
      if (fn % (step * 3) === 0) this.drawNdModel(d);
      if (fn % step === 0) this.drawMainModel(d);
      if (fn % (step * 3) === step % (step * 3)) this.drawCtrModel(d);
      if (fn % 6 === 3) this.drawIsi(d);
    }
    this.fcpT -= dt; this.pedT -= dt;
    if (this.fcpT <= 0 || this.scrDirty) {
      this.fcpT = 0.15; this.scrDirty = false;
      const ped = this.pedT <= 0; if (ped) this.pedT = 0.4;
      this.drawFcpModel(st.fcp, d, !ped);
    }
    this.updateControls(dt);
  }
  // captain / first officer display: PFD over the HSI, with the map beside it
  drawNdModel(d) {
    const x = this.mScr.nd.c.getContext("2d");
    x.setTransform(2, 0, 0, 2, 0, 0); Panel.nd(x, 0, 0, 212, 384, d.nd, { WORLD, terrain: true });
    this.ndFresh = 2;
  }
  drawMainModel(d) {
    const S = this.mScr.main, x = S.c.getContext("2d");
    x.setTransform(2, 0, 0, 2, 0, 0); Panel.pfd(x, 0, 0, 300, 384, d, { hsi: true });
    x.setTransform(1, 0, 0, 1, 0, 0);
    if (this.ndFresh) { x.drawImage(this.mScr.nd.c, 600, 0); this.ndFresh--; }
    x.fillStyle = "#000"; x.fillRect(598, 0, 4, 768);
    S.t.needsUpdate = true;
  }
  // centre display: engine indications beside the hydraulic synoptic
  drawCtrModel(d) {
    const S = this.mScr.ctr, x = S.c.getContext("2d");
    x.setTransform(2, 0, 0, 2, 0, 0); Panel.eicas(x, 0, 0, 220, 384, d.eicas); Panel.syn(x, 222, 0, 290, 384, d.eicas);
    x.setTransform(1, 0, 0, 1, 0, 0); x.fillStyle = "#000"; x.fillRect(440, 0, 4, 768);
    S.t.needsUpdate = true;
  }
  // glareshield readouts, display-control LCDs and the pedestal FMS page (low rate)
  drawFcpModel(st, d, fast) {
    st = st || { spd: 0, hdg: 284, alt: 3000, crs: 284, on: {} };
    const S = this.mScr, P = window.Panel, A = window.Avionics, av = A && A.st && A.st.sel ? A.st : null;
    const vs = d ? Math.round(d.vs / 100) * 100 : 0;
    let vals = [st.spd ? String(Math.round(st.spd)) : "---", String(st.hdg).padStart(3, "0"), String(st.alt), vs ? (vs > 0 ? "+" : "") + vs : "0"];
    let tags = ["SPD", "HDG", "ALT", "VS"], act = [false, false, false, false];
    if (av) {   // selections live in the avionics state
      const s = av.sel, v = av.vert || "", mach = !!s.mach, svs = Math.round(s.vs || 0);
      vals = [mach ? (+s.spd).toFixed(2).replace(/^0/, "") : String(Math.round(s.spd)), String(Math.round(s.hdg)).padStart(3, "0"), String(Math.round(s.alt)), svs ? (svs > 0 ? "+" : "") + svs : "0"];
      tags[0] = mach ? "MACH" : "SPD";
      act = [v === "FLC" || v === "VFLC", av.lat === "HDG", v === "ALT" || v === "ALTS", v === "VS"];
    }
    S.ro.forEach((r, i) => {
      const x = r.c.getContext("2d"); x.setTransform(1, 0, 0, 1, 0, 0);
      if (P && P.fcpRo) P.fcpRo(x, 256, 76, tags[i], vals[i], act[i]);
      else {
        x.fillStyle = "#030405"; x.fillRect(0, 0, 256, 76);
        label(x, tags[i], 30, 40, 20, "#9aa3ad", "center", 600);
        label(x, vals[i], 150, 40, 52, act[i] ? "#3ef07a" : "#f2f4f5", "center", 700);
      }
      r.t.needsUpdate = true;
    });
    let x = S.dcp.c.getContext("2d"); x.setTransform(1, 0, 0, 1, 0, 0);
    if (P && P.dcp && av) P.dcp(x, 192, 128, av);
    else {
      x.fillStyle = "#02040a"; x.fillRect(0, 0, 192, 128);
      label(x, "BARO", 48, 22, 18, "#36dcff"); label(x, "29.92", 48, 52, 26, "#fff");
      label(x, "MINS", 144, 22, 18, "#36dcff"); label(x, "213", 144, 52, 26, "#fff");
      label(x, "RNG " + (d ? d.nd.range : 10), 48, 98, 20, "#fff"); label(x, "TERR", 144, 98, 20, "#3ef07a");
    }
    S.dcp.t.needsUpdate = true;
    x = S.rmu.c.getContext("2d"); x.setTransform(1, 0, 0, 1, 0, 0);
    if (P && P.rmu && av) P.rmu(x, 288, 192, av);
    else {
      x.fillStyle = "#020302"; x.fillRect(0, 0, 288, 192);
      // radio tuning unit page: titled boxes, active frequency on the left, preset (boxed) on the right
      const rr2 = (y, t, a, b) => {
        x.strokeStyle = "#5d6670"; x.lineWidth = 2; x.strokeRect(8, y - 22, 272, 44);
        x.fillStyle = "#020302"; x.fillRect(144 - t.length * 7 - 8, y - 32, t.length * 14 + 16, 18); label(x, t, 144, y - 23, 16, "#cfd6dd", "center", 600);
        label(x, a, 18, y + 4, 26, "#3ef07a", "left", 700);
        x.strokeStyle = "#36dcff"; x.strokeRect(152, y - 13, 122, 32); label(x, b, 268, y + 4, 24, "#f2f4f5", "right", 600);
      };
      rr2(34, "VHF 1", "120.500", "118.850"); rr2(90, "NAV 1", "109.55", "108.90"); rr2(146, "ATC/TCAS", "2346", "TA/RA");
      label(x, "NEXT PAGE", 14, 181, 15, "#cfd6dd", "left", 600); label(x, "ADF1  350.0", 280, 181, 15, "#3ef07a", "right", 600);
    }
    S.rmu.t.needsUpdate = true;
    if (fast) return;
    // pedestal display: FMS progress page on the left, landing checklist on the right
    const p = S.ped.c.getContext("2d"), W = 768, H = 576, hw = W / 2;
    p.setTransform(1, 0, 0, 1, 0, 0); p.fillStyle = "#000"; p.fillRect(0, 0, W, H);
    p.fillStyle = "#1a1f26"; p.fillRect(hw - 2, 0, 4, H);
    label(p, "PROGRESS", hw / 2, 28, 26, "#fff"); label(p, "1/2", hw - 24, 28, 18, "#fff");
    const row = (i, l, v, c) => { label(p, l, 18, 76 + i * 64, 19, "#9aa3ad", "left", 500); label(p, v, 18, 102 + i * 64, 25, c || "#3ef07a", "left"); };
    if (d) {
      const dist = d.nd.distThr, ete = d.nd.gs > 30 ? (dist / d.nd.gs) * 60 : 0;
      row(0, "TO  /  ETE", "RW28L  " + dist.toFixed(1) + "  " + (ete ? Math.floor(ete) + ":" + String(Math.round((ete % 1) * 60)).padStart(2, "0") : "--:--"), "#ff5cf0");
      row(1, "GS / TAS", Math.round(d.nd.gs) + " / " + Math.round(d.nd.tas) + " KT");
      row(2, "WIND", String(Math.round(d.nd.windDir)).padStart(3, "0") + "° / " + Math.round(d.nd.windSpd) + " KT", "#fff");
      row(3, "FUEL  /  GW", Math.round(d.eicas.fuel / 100) / 10 + "K / " + Math.round(d.eicas.gw / 100) / 10 + "K LB", "#fff");
      const b = d.bugs;
      row(4, b.mode === "to" ? "V1 / VR / V2" : "VREF / VAPP", b.mode === "to" ? b.v1 + " / " + b.vr + " / " + b.v2 : b.vref + " / " + b.vapp, "#36dcff");
      row(5, "ILS 28L  109.55", (d.ils.valid ? "LOC" : "---") + (d.ils.gsValid ? "  GS" : ""), "#fff");
      // landing checklist, checked from the aircraft state
      const e = d.eicas, gearDn = e.gear > 0.98, flapsLdg = e.flapIdxDeg >= 30 && !e.flapMoving;
      label(p, d.bugs.mode === "to" ? "BEFORE TAKEOFF" : "LANDING", hw + hw / 2, 28, 24, "#fff");
      const items = d.bugs.mode === "to"
        ? [["FLAPS", e.flapIdxDeg + "°", e.flapIdxDeg >= 6 && e.flapIdxDeg <= 16], ["TRIM", "SET", !!e.toBand && e.trim >= e.toBand[0] && e.trim <= e.toBand[1]], ["SPEED BRAKE", "RET", e.sb < 0.05], ["V-SPEEDS", "SET", true], ["T/O CONFIG", "OK", true]]
        : [["LANDING GEAR", "DN 3 GREEN", gearDn], ["FLAPS", "30", flapsLdg], ["SPEED BRAKE", "RETRACTED", e.sb < 0.05], ["GND SPOILERS", "ARMED", !!e.gsArmed || e.gsp > 0.05], ["MINIMUMS", "BARO 213", true], ["AUTOPILOT", "AS RQD", true]];
      items.forEach(([t, v, ok], i) => {
        const y = 80 + i * 52, c = ok ? "#3ef07a" : "#f2f4f5";
        p.strokeStyle = c; p.lineWidth = 2; p.strokeRect(hw + 16, y - 11, 22, 22);
        if (ok) { p.beginPath(); p.moveTo(hw + 20, y); p.lineTo(hw + 26, y + 6); p.lineTo(hw + 35, y - 7); p.stroke(); }
        label(p, t, hw + 50, y, 21, c, "left", 600); label(p, v, W - 16, y, 21, c, "right", 600);
      });
      const all = items.every((it) => it[2]);
      label(p, all ? "CHECKLIST COMPLETE" : "", hw + hw / 2, H - 40, 22, "#3ef07a");
    }
    S.ped.t.needsUpdate = true;
  }
  // ---------------- interactive controls (hotspots, hover, lamps, moving parts) ----------------
  // Hit boxes live in their own Object3D that is never added to the scene, so they cost no draw calls; they are raycast
  // only on pointer events. Lamps and switchlight lenses are two InstancedMeshes (one draw call each).
  setupControls(g) {
    const A = window.Avionics, ctl = (g.userData && Array.isArray(g.userData.controls)) ? g.userData.controls : [];
    this.controls = ctl; this.frames = new Map();
    this.hitGroup = new T.Object3D(); this.hitMeshes = [];
    const box = new T.BoxGeometry(1, 1, 1), hm = new T.MeshBasicMaterial({ visible: false });
    const V = (a) => new T.Vector3(a[0], a[1], a[2]);
    const lampS = [], quadS = [], ents = [];
    for (const c of ctl) {
      if (!c || !c.id || !c.p || !c.n) continue;
      const n = V(c.n).normalize();
      let xa = c.x ? V(c.x).normalize() : new T.Vector3(0, 1, 0).cross(n);
      if (xa.lengthSq() < 1e-6) xa.set(1, 0, 0);
      const ya = n.clone().cross(xa).normalize(); xa = ya.clone().cross(n).normalize();
      const q = new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(xa, ya, n));
      const p = V(c.p), w = c.w || 0.012, h = c.h || 0.012;
      const f = { c, p, n, x: xa, y: ya, q, w, h, R: Math.max(w, h) / 2 };
      this.frames.set(c.id, f);
      if (c.k === "lamp") {
        const r = Math.max(w, h) > 0.0008 && (c.w || c.h) ? Math.max(c.w || 0, c.h || 0) / 2 : 0.0015;
        const m = new T.Matrix4().compose(p.clone().addScaledVector(n, 0.0012), q, new T.Vector3(r, r, 1));
        const e = { id: c.id, sig: "", slots: [{ list: lampS, i: lampS.length, part: "all", m }] }; lampS.push(e); ents.push(e);
        continue;
      }
      const depth = Math.max(0.006, Math.max(c.w || 0, c.h || 0) * 0.6); f.depth = depth;
      const hw = Math.max(w, 0.009), hh = Math.max(h, 0.009);
      const mesh = new T.Mesh(box, hm);
      mesh.position.copy(p).addScaledVector(n, depth / 2); mesh.quaternion.copy(q); mesh.scale.set(hw, hh, depth);
      mesh.matrixAutoUpdate = false; mesh.updateMatrix(); mesh.userData.c = c;
      this.hitGroup.add(mesh); this.hitMeshes.push(mesh);
      if (c.k === "pb" || c.k === "key") {
        const z = c.k === "pb" ? 0.0075 : 0.003, pos = p.clone().addScaledVector(n, z), e = { id: c.id, sig: "", slots: [] };
        if (c.k === "pb") for (const [part, oy] of [["top", 0.25], ["bot", -0.25]])
          e.slots.push({ part, lens: true, m: new T.Matrix4().compose(pos.clone().addScaledVector(ya, oy * h), q, new T.Vector3(w * 0.9, h * 0.46, 1)) });
        else e.slots.push({ part: "all", lens: true, m: new T.Matrix4().compose(pos, q, new T.Vector3(w * 0.9, h * 0.9, 1)) });
        for (const s of e.slots) { s.list = quadS; s.i = quadS.length; quadS.push(e); }
        ents.push(e);
      }
    }
    this.hitGroup.updateMatrixWorld(true);
    // lamp / lens instances
    this.lampEnts = ents; this.lampIMs = [];
    const mat = new T.MeshBasicMaterial({ color: 0xffffff, transparent: true, blending: T.AdditiveBlending, depthWrite: false, toneMapped: false,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    this._zero = new T.Matrix4().makeScale(0, 0, 0);
    const mk = (geo, list) => {
      if (!list.length) return null;
      const im = new T.InstancedMesh(geo, mat, list.length);
      im.frustumCulled = false; im.renderOrder = 5; im.instanceMatrix.setUsage(T.DynamicDrawUsage);
      const c0 = new T.Color(0, 0, 0);
      for (let i = 0; i < list.length; i++) { im.setMatrixAt(i, this._zero); im.setColorAt(i, c0); }
      im.instanceColor.setUsage(T.DynamicDrawUsage); this.scene.add(im); this.lampIMs.push(im); return im;
    };
    const lim = mk(new T.CircleGeometry(1, 14), lampS), qim = mk(new T.PlaneGeometry(1, 1), quadS);
    for (const e of ents) for (const s of e.slots) s.im = s.list === lampS ? lim : qim;
    this.lampT = 0;
    // moving nodes mv.<id>
    const strip = (id) => id.replace(/[\[\].:\/\s]/g, "");
    const byStrip = new Map(); for (const id of this.frames.keys()) byStrip.set("mv" + strip(id), id);
    this.mvs = [];
    g.traverse((o) => {
      const nm = (o.userData && o.userData.name) || o.name || "";
      let id = null;
      if (nm.startsWith("mv.")) id = nm.slice(3); else if (byStrip.has(nm)) id = byStrip.get(nm);
      if (!id) return;
      const f = this.frames.get(id); if (!f) return;
      this.mvs.push({ o, c: f.c, rest: o.quaternion.clone(), cur: 0 });
    });
    this.mvDt = 0;
    // levers picked by mesh
    const L = (id, t, nodes, step, sign, cont) => ({ id, nodes: nodes.filter(Boolean), c: { id, k: "lvr", t, g: "Lever", cont, step, sign } });
    this.lvrs = [L("lever.gear", "Landing gear", [this.mGear], 14, 1), L("lever.flaps", "Flaps", [this.mFlap], 14, 1),
      L("lever.sb", "Speedbrake", [this.mSb], 14, 1), L("lever.thr", "Thrust levers", this.mThr, 8, -1, true)].filter((l) => l.nodes.length);
    this.blockers = [];
    for (const y of this.mYokes) { if (y.wh) this.blockers.push(y.wh); if (y.col) this.blockers.push(y.col); }
    // the switches on the yoke horns ride on the moving wheel, so they are picked by their own meshes (not by a fixed hit box):
    // the split pitch-trim switch (both caps move together: upper half nose down, lower half nose up) and AP / trim disconnect
    const YC = { key_cap: { id: "yoke.trim", k: "rocker", t: "PITCH TRIM", g: "Yoke" }, switch_red: { id: "yoke.disc", k: "key", t: "AP / TRIM DISC", g: "Yoke" } };
    this.yokeSw = [];
    for (const y of this.mYokes) if (y.wh) y.wh.traverse((o) => {
      const c = o.isMesh && o.material && YC[o.material.name];
      if (!c) return;
      o.geometry.computeBoundingBox(); const bb = o.geometry.boundingBox;
      this.yokeSw.push({ mesh: o, c, midY: (bb.min.y + bb.max.y) / 2 });
    });
    // hover outline
    const hc = cnv(64, 64), hx = hc.getContext("2d");
    hx.fillStyle = "rgba(120,210,255,0.16)"; rr(hx, 3, 3, 58, 58, 10); hx.fill();
    hx.strokeStyle = "rgba(150,225,255,0.9)"; hx.lineWidth = 3; rr(hx, 3, 3, 58, 58, 10); hx.stroke();
    this.hl = new T.Mesh(new T.PlaneGeometry(1, 1), new T.MeshBasicMaterial({ map: ctex(hc, true), transparent: true, blending: T.AdditiveBlending, depthWrite: false, toneMapped: false,
      polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }));
    this.hl.renderOrder = 6; this.hl.visible = false; this.hl.frustumCulled = false; this.scene.add(this.hl);
    if (A && A.init) A.init(ctl);
  }
  updateControls(dt) {
    if (!this.frames) return;
    const A = window.Avionics, fn = this.frameN;
    if (!A) return;
    const mob = this.mobile;
    if (this.lampForce || fn % (mob ? 6 : 3) === 0) { this.lampForce = false; this.updateLamps(A); }
    this.mvDt += dt;
    if (fn % 2 === 0) { const d = this.mvDt; this.mvDt = 0; this.updateMv(A, d); }
    if (this.hover && fn % 10 === 0) this.tipText();
  }
  updateLamps(A) {
    if (typeof A.light !== "function") return;
    const LC = this._lc || (this._lc = { g: lin(0x35ff6a), a: lin(0xffb000), w: lin(0xe8f0ff), c: lin(0x36dcff), r: lin(0xff3020) });
    const col = this._col || (this._col = new T.Color());
    let dirty = false;
    for (const e of this.lampEnts) {
      const L = A.light(e.id);
      const key = L ? (L.c || "w") + "|" + Math.round((L.i == null ? 1 : L.i) * 20) + "|" + (L.part || "all") : "";
      if (key === e.sig) continue;
      e.sig = key; dirty = true;
      for (const s of e.slots) {
        const on = L && (!L.part || L.part === "all" || L.part === s.part) && (L.i == null || L.i > 0.01);
        s.im.setMatrixAt(s.i, on ? s.m : this._zero);
        if (on) { col.copy(LC[L.c] || LC.w).multiplyScalar(clamp(L.i == null ? 1 : L.i, 0, 1) * (s.lens ? 0.42 : 1.15)); s.im.setColorAt(s.i, col); }
      }
    }
    if (dirty) for (const im of this.lampIMs) { im.instanceMatrix.needsUpdate = true; im.instanceColor.needsUpdate = true; }
  }
  updateMv(A, dt) {
    if (typeof A.pose !== "function" || !this.mvs.length) return;
    const k = Math.min(1, dt * 20), AX = this._ax || (this._ax = { x: new T.Vector3(1, 0, 0), z: new T.Vector3(0, 0, 1) }), q = this._mq || (this._mq = new T.Quaternion());
    for (const m of this.mvs) {
      const c = m.c, pose = +A.pose(c.id) || 0; let ang = 0, ax = AX.z;
      switch (c.k) {
        case "tog": case "guard": case "rocker": ang = -pose * 22 * D; ax = AX.x; break;   // the builder's "up" is a negative turn about local X
        case "sel": { const n = (c.ticks || []).length; ang = n > 1 ? -(pose - (n - 1) / 2) * (120 / (n - 1)) * D : 0; break; }
        case "wheel": ang = -pose * 15 * D; ax = AX.x; break;
        case "knob": case "knob2": ang = -pose * 15 * D; break;
        default: continue;
      }
      if (m.cur === ang) continue;
      m.cur += (ang - m.cur) * k; if (Math.abs(ang - m.cur) < 5e-4) m.cur = ang;
      q.setFromAxisAngle(ax, m.cur); m.o.quaternion.copy(m.rest).multiply(q);
    }
  }

  // ---- pointer input ----
  initInput() {
    const dom = this.renderer.domElement; this.dom = dom; this.drag = null; this.hover = null; this._hT = 0;
    this.ray = new T.Raycaster(); this.ndc = new T.Vector2();
    const tip = this.tip = document.createElement("div");
    tip.style.cssText = "position:fixed;z-index:30;display:none;pointer-events:none;white-space:nowrap;padding:2px 8px;border-radius:6px;" +
      "background:rgba(13,17,22,.86);border:1px solid rgba(255,255,255,.12);color:#eef2f5;font:600 13px/1.3 'Barlow Semi Condensed','Roboto Condensed',system-ui,sans-serif;";
    document.body.appendChild(tip);
    dom.addEventListener("pointerdown", (e) => this.onDown(e), { capture: true });
    dom.addEventListener("pointermove", (e) => this.onMove(e), { capture: true });
    dom.addEventListener("pointerup", (e) => this.onUp(e), { capture: true });
    dom.addEventListener("pointercancel", (e) => this.onUp(e, true), { capture: true });
    dom.addEventListener("pointerleave", () => { if (!this.drag) this.setHover(null); });
    dom.addEventListener("wheel", (e) => this.onWheel(e), { passive: false });
  }
  active() {
    if (!this.mdl || !this.hitMeshes || performance.now() - this._rT > 1500) return false;   // generous: slow machines render the deck at a few fps
    const s = window.__sim; return !(s && s.G && (s.G.paused || !s.G.running));
  }
  act(id, ev) {
    const A = window.Avionics;
    if (id.startsWith("yoke.") || id === "hud.release") { this.yokeAct(id, ev); this.tipText(); return; }
    if (id === "hud.knob") {   // HUD brightness (turn) and declutter (push); the knob itself still turns via Avionics
      const G = window.__sim && window.__sim.G;
      if (G && ev.type === "turn") G.hudBrt = clamp((G.hudBrt === undefined ? 0.8 : G.hudBrt) + (ev.dir > 0 ? 0.1 : -0.1), 0.1, 1);
      if (G && ev.type === "push") G.hudMode = ((G.hudMode || 0) + 1) % 2;
    }
    if (A && A.act) { try { A.act(id, ev); } catch (e) { console.error("Avionics.act", e); } }
    this.scrDirty = true; this.lampForce = true; this.tipText();
  }
  // yoke-horn switches: the trim switch drives the same trim as the TRIM buttons and Home / End; the red button disconnects the AP
  yokeAct(id, ev) {
    const sim = window.__sim, G = sim && sim.G, A = window.Avionics;
    if (!G) return;
    if (id === "yoke.trim") G.trimBtn = ev.type === "press" ? (ev.dir > 0 ? -1 : 1) : 0;
    else if (id === "yoke.disc" && ev.type === "press") { G.trimBtn = 0; if (A && A.disconnect && A.st && A.st.ap) A.disconnect(true); }
    else if (id === "hud.release" && ev.type === "press") G.hudDown = !G.hudDown;
  }
  // nearest control under the pointer, or null: { c, f, point, upper }
  pick(e) {
    const r = this.dom.getBoundingClientRect();
    this.ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    this.cam.updateMatrixWorld(true);
    this.ray.setFromCamera(this.ndc, this.cam);
    let best = null, bd = 1e9;
    const hb = this.hitMeshes.length ? this.ray.intersectObjects(this.hitMeshes, false)[0] : null;
    if (hb) { best = { c: hb.object.userData.c, f: this.frames.get(hb.object.userData.c.id), point: hb.point }; bd = hb.distance; }
    for (const l of this.lvrs) {
      const h = this.ray.intersectObjects(l.nodes, true)[0];
      if (h && h.distance < bd) { bd = h.distance; best = { c: l.c, lvr: l, point: h.point }; }
    }
    for (const w of this.yokeSw || []) {
      const h = this.ray.intersectObject(w.mesh, false)[0];
      if (h && h.distance < bd + 0.004) {
        const lp = w.mesh.worldToLocal(h.point.clone());
        bd = h.distance; best = { c: w.c, yk: w, point: h.point, v: lp.y - w.midY };
      }
    }
    if (this.hud) {
      const h = this.ray.intersectObjects(this.hud.pick, false)[0];
      if (h && h.distance < bd + 0.004) { bd = h.distance; best = { c: HUD_REL, yk: true, point: h.point }; }
    }
    if (best && best.yk) return best;   // the wheel itself would block it
    if (best && this.blockers.length) { const b = this.ray.intersectObjects(this.blockers, true)[0]; if (b && b.distance < bd) return null; }
    if (best && best.lvr) {
      const bb = new T.Box3(); for (const o of best.lvr.nodes) bb.expandByObject(o);
      best.upper = best.point.y > (bb.min.y + bb.max.y) / 2;
    } else if (best) {
      const f = best.f, d = best.point.clone().sub(f.p);
      best.u = d.dot(f.x); best.v = d.dot(f.y); best.rad = Math.hypot(best.u, best.v) / f.R;
    }
    return best;
  }
  setHover(h) {
    const id = h ? h.c.id : null;
    if (id === (this.hover && this.hover.c.id)) { if (h) { this.hover = h; if (h.yk) this.tipText(); } this.moveTip(); return; }
    this.hover = h;
    this.dom.style.cursor = h ? "pointer" : "";
    if (h && h.f) {
      const f = h.f, hl = this.hl, sz = Math.max(f.w, 0.012) * 1.12, sy = Math.max(f.h, 0.012) * 1.12;
      hl.position.copy(f.p).addScaledVector(f.n, (f.depth || 0.006) + 0.0006); hl.quaternion.copy(f.q); hl.scale.set(sz, sy, 1); hl.visible = true;
    } else if (this.hl) this.hl.visible = false;
    this.tipText(); this.moveTip();
  }
  tipText() {
    const h = this.hover, tip = this.tip;
    if (!h) { tip.style.display = "none"; return; }
    const c = h.c, name = this.tipName(c, h), key = window.shortcutFor ? window.shortcutFor(c.id, h) : "";
    const s = key ? name + " (" + key + ")" : name;
    if (tip.textContent !== s) tip.textContent = s;
    tip.style.display = "block";
  }
  // a short name for what the control is (no state, no how-to): the tooltip is that plus its keyboard shortcut
  tipName(c, h) {
    const id = c.id, A = window.Avionics; let m;
    if (id === "yoke.trim") return h && h.v >= 0 ? "TRIM NOSE DOWN" : "TRIM NOSE UP";
    if (id === "yoke.disc") return "AP / TRIM DISCONNECT";
    if (id === "hud.release") return window.__sim && window.__sim.G.hudDown ? "STOW HUD" : "DEPLOY HUD";
    const N = { "fcp.spd": "SPEED KNOB", "fcp.hdg": "HEADING KNOB", "fcp.alt": "ALTITUDE KNOB", "fcp.vs": "VS WHEEL", "fcp.brt": "FCP BRIGHTNESS",
      "fcp.AP": "AUTOPILOT", "fcp.YD": "YAW DAMPER", "fcp.HDG": "HEADING MODE", "fcp.NAV": "NAV MODE", "fcp.APPR": "APPROACH MODE",
      "fcp.FLC": "FLIGHT LEVEL CHANGE", "fcp.ALT": "ALTITUDE HOLD", "fcp.VS": "VERTICAL SPEED MODE", "fcp.VNAV": "VNAV", "fcp.BC": "BACK COURSE",
      "fcp.BANK": "HALF BANK", "fcp.CPL": "FD COUPLE", "fcp.FD_L": "FLIGHT DIRECTOR", "fcp.FD_R": "FLIGHT DIRECTOR",
      "hud.knob": "HUD BRIGHTNESS / MODE", "evs.knob": "EVS", "lever.gear": "GEAR LEVER", "lever.flaps": "FLAP LEVER", "lever.sb": "SPEED BRAKE",
      "lever.thr": "THRUST LEVERS", "pnl.autobrake": "AUTOBRAKE", "ped.park": "PARKING BRAKE", "mwc.l": "MASTER WARNING", "mwc.r": "MASTER CAUTION" };
    if (N[id]) return N[id];
    if ((m = /^dcp\.[lr]\.(.+)$/.exec(id))) return ({ baro: "BARO KNOB", RNG_DN: "RANGE DOWN", RNG_UP: "RANGE UP", MAP: "MAP", FULL_HALF: "FULL / HALF",
      NAV: "NAV SOURCE", FMS: "FMS SOURCE", brt: "DCP BRIGHTNESS" })[m[1]] || m[1].replace(/_/g, " ");
    if ((m = /^rtu\.[lr]\.(.+)$/.exec(id))) { const n = m[1], q = /^([LR])([1-4])$/.exec(n);
      return q ? (q[1] === "L" ? "RADIO LINE " : "RADIO SWAP ") + q[2] : ({ tune: "RADIO TUNE KNOB", brt: "RTU BRIGHTNESS", "1_2": "RTU PAGE" })[n] || "RTU " + n.replace(/_/g, " "); }
    if (id.startsWith("lamp.")) return id.slice(5).replace(/^fcp\./, "").replace(/_/g, " ") + " LIGHT";
    // everything else: the panel's own name ("GROUP · LEGEND"), without its state
    let s = (c.g && c.g !== "Lever" ? c.g + " · " : "") + (c.t || "");
    if (!c.t) { try { s = (A && A.describe && A.describe(id)) || id; } catch (e) { s = id; } s = s.split(" — ")[0].split(": ")[0].replace(/\s*\(.*?\)/g, ""); }
    return s.toUpperCase();
  }
  moveTip() {
    const tip = this.tip, e = this._lastE; if (!e || tip.style.display === "none") return;
    const w = tip.offsetWidth, h = tip.offsetHeight;
    tip.style.left = Math.max(4, Math.min(innerWidth - w - 4, e.clientX + 14)) + "px";
    tip.style.top = Math.max(4, Math.min(innerHeight - h - 4, e.clientY + 18)) + "px";
  }
  onMove(e) {
    const d = this.drag;
    if (d) {
      if (e.pointerId !== d.pid) return;
      e.stopImmediatePropagation(); e.preventDefault();
      this._lastE = e; this.moveTip();
      const dx = e.clientX - d.x0, dy = e.clientY - d.y0;
      if (!d.moved && Math.abs(dx) + Math.abs(dy) > 5) d.moved = true;
      if (d.moved && d.step) {
        const t = Math.trunc(d.mode === "knob" ? (dx - dy) / d.step : (dy * d.sign) / d.step);
        let guard = 12;
        while (d.n !== t && guard--) {
          const dir = t > d.n ? 1 : -1; d.n += dir;
          if (d.mode === "knob") this.act(d.c.id, { type: "turn", dir, inner: d.inner, fast: e.shiftKey });
          else this.act(d.c.id, { type: "press", dir });
        }
        if (!guard) d.n = t;
      }
      return;
    }
    if (e.buttons || !this.active()) { if (this.hover) this.setHover(null); return; }
    const now = performance.now(); if (now - this._hT < 30) { this._lastE = e; this.moveTip(); return; }
    this._hT = now; this._lastE = e;
    this.setHover(this.pick(e));
  }
  onDown(e) {
    this._lastE = e;
    if (this.drag || !this.active() || e.shiftKey || (e.button !== 0 && e.button !== 2)) return;
    const h = this.pick(e); if (!h) return;
    const c = h.c, k = c.k, turny = k === "knob" || k === "knob2" || k === "wheel" || k === "sel";
    if (e.button === 2 && !turny && k !== "lvr") return;
    if (e.button === 2 && k === "lvr") return;
    e.stopImmediatePropagation(); e.preventDefault();
    try { this.dom.setPointerCapture(e.pointerId); } catch (er) {}
    const d = this.drag = { pid: e.pointerId, c, h, x0: e.clientX, y0: e.clientY, moved: false, n: 0, button: e.button, inner: k === "knob2" && h.rad < 0.45, mode: "", step: 0, sign: 1 };
    if (turny) { d.mode = "knob"; d.step = 12; }
    else if (k === "lvr") { d.mode = "lvr"; d.step = c.step; d.sign = c.sign; }
    else {
      this.act(c.id, { type: "press", dir: k === "rocker" ? (h.v >= 0 ? 1 : -1) : 1 });
      d.pressed = true;
    }
    this.setHover(h);
  }
  onUp(e, cancel) {
    const d = this.drag; if (!d || e.pointerId !== d.pid) return;
    e.stopImmediatePropagation(); e.preventDefault();
    this.drag = null;
    try { this.dom.releasePointerCapture(e.pointerId); } catch (er) {}
    const c = d.c, h = d.h;
    if (d.pressed) this.act(c.id, { type: "release" });
    else if (!d.moved && !cancel) {
      if (d.mode === "knob") {
        const pushable = c.push || /^(fcp\.(spd|hdg|alt)|dcp\.[lr]\.baro)$/.test(c.id);
        if (d.button === 0 && pushable && h.rad < 0.35) this.act(c.id, { type: "push" });
        else { let dir = h.u < 0 ? -1 : 1; if (d.button === 2) dir = -dir; this.act(c.id, { type: "turn", dir, inner: d.inner, fast: false }); }
      } else if (d.mode === "lvr") {
        const up = h.upper; // top half: one detent up (thrust: more); bottom half: one detent down
        this.act(c.id, { type: "press", dir: c.cont ? (up ? 1 : -1) : (up ? -1 : 1) });
      }
    }
    if (d.mode === "lvr") this.act(c.id, { type: "release" });
  }
  onWheel(e) {
    if (!this.active() || this.drag) return;
    const h = this.pick(e); if (!h) return;
    const k = h.c.k; if (k !== "knob" && k !== "knob2" && k !== "wheel" && k !== "sel") return;
    e.preventDefault();
    const dy = (e.deltaY || e.deltaX) * (e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? 400 : 1);
    this._wa = ((performance.now() - (this._wT || 0)) > 400 ? 0 : (this._wa || 0)) - dy; this._wT = performance.now();
    const n = Math.trunc(this._wa / 60); if (!n) return;
    this._wa -= n * 60;
    for (let i = 0, m = Math.min(Math.abs(n), 6); i < m; i++) this.act(h.c.id, { type: "turn", dir: n > 0 ? 1 : -1, inner: k === "knob2" && h.rad < 0.45, fast: e.shiftKey });
  }
  // merge static single-material meshes to keep draw calls low
  merge() {
    const buckets = new Map(), kill = [];
    this.scene.updateMatrixWorld(true);
    this.root.traverse((o) => {
      if (o.isMesh && o.userData.st && !Array.isArray(o.material) && o.parent && (o.parent === this.root || o.parent === this.pnl)) {
        let b = buckets.get(o.material); if (!b) buckets.set(o.material, (b = [])); b.push(o);
      }
    });
    const cat = (arrs) => { let n = 0; for (const a of arrs) n += a.length; const out = new Float32Array(n); let o = 0; for (const a of arrs) { out.set(a, o); o += a.length; } return out; };
    for (const [mat, list] of buckets) {
      if (list.length < 2) continue;
      const pos = [], nor = [], uv = [];
      for (const m of list) {
        const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
        g.applyMatrix4(m.matrixWorld);
        pos.push(g.attributes.position.array); nor.push(g.attributes.normal.array);
        uv.push(g.attributes.uv ? g.attributes.uv.array : new Float32Array(g.attributes.position.count * 2));
        kill.push(m);
      }
      const G = new T.BufferGeometry();
      G.setAttribute("position", new T.BufferAttribute(cat(pos), 3));
      G.setAttribute("normal", new T.BufferAttribute(cat(nor), 3));
      G.setAttribute("uv", new T.BufferAttribute(cat(uv), 2));
      const M = new T.Mesh(G, mat); M.castShadow = M.receiveShadow = true; this.root.add(M);
    }
    for (const m of kill) { m.parent.remove(m); m.geometry.dispose(); }
  }
}
root.Cockpit = Cockpit;
})(window);
