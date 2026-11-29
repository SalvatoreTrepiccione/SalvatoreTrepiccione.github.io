/* Real-time 3D regional aircraft (three.js), built procedurally from the HEART proportions.
   One fixed canvas sits behind the page; the hero, the HEART section and the contact runway are
   "windows" onto it. Each window has an anchor element that sets where, and how big, the aircraft is. */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const html = document.documentElement;
const canvas = document.getElementById('gl');
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;
const OPT = window.PLANE3D || {};   // { transparent, still, pose: { yaw, elev, roll, scale } } — used by og/og-image.html

let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: !!OPT.transparent, preserveDrawingBuffer: !!OPT.still, powerPreference: 'high-performance' });
  if (!renderer.getContext()) throw new Error('WebGL unavailable');
} catch (err) {
  html.classList.remove('has-webgl'); html.classList.add('no-webgl');
  window.dispatchEvent(new Event('plane3d:ready'));
  throw err;
}
let DPR = Math.min(window.devicePixelRatio || 1, 1.75);
renderer.setPixelRatio(DPR);
renderer.setClearColor(0x06080c, OPT.transparent ? 0 : 1);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(renderer), 0.04).texture;
const D = 60;
const camera = new THREE.PerspectiveCamera(30, 1, 1, 400);
camera.position.set(0, 0, D);

const key = new THREE.DirectionalLight(0xffffff, 1.5); key.position.set(-30, 40, 30); scene.add(key);
const rim = new THREE.DirectionalLight(0x5ee7ff, 1.4); rim.position.set(30, 10, -40); scene.add(rim);
const fill = new THREE.DirectionalLight(0x8bff9c, 0.45); fill.position.set(10, -30, 20); scene.add(fill);

/* ---------- geometry helpers ---------- */
function orient(g) {                                   // outward normals on closed meshes (signed volume)
  const p = g.attributes.position.array, ix = g.index.array; let v = 0;
  for (let i = 0; i < ix.length; i += 3) {
    const a = ix[i] * 3, b = ix[i + 1] * 3, c = ix[i + 2] * 3;
    v += p[a] * (p[b + 1] * p[c + 2] - p[b + 2] * p[c + 1]) - p[a + 1] * (p[b] * p[c + 2] - p[b + 2] * p[c]) + p[a + 2] * (p[b] * p[c + 1] - p[b + 1] * p[c]);
  }
  if (v < 0) for (let i = 0; i < ix.length; i += 3) { const t = ix[i + 1]; ix[i + 1] = ix[i + 2]; ix[i + 2] = t; }
  g.computeVertexNormals();
  return g;
}
function build(pos, idx, uv, col) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  if (uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  if (col) g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  return orient(g);
}
function airfoil(n, t, m = 0.02, p = 0.4) {             // NACA 4-digit, closed loop TE → upper → LE → lower
  const up = [], lo = [];
  for (let i = 0; i <= n; i++) {
    const x = (1 - Math.cos(Math.PI * i / n)) / 2;
    const yt = 5 * t * (0.2969 * Math.sqrt(x) - 0.126 * x - 0.3516 * x * x + 0.2843 * x ** 3 - 0.1036 * x ** 4);
    const yc = x < p ? m / (p * p) * (2 * p * x - x * x) : m / ((1 - p) ** 2) * (1 - 2 * p + 2 * p * x - x * x);
    up.push([x, yc + yt]); lo.push([x, yc - yt]);
  }
  const loop = [];
  for (let i = n; i >= 0; i--) loop.push(up[i]);
  for (let i = 1; i < n; i++) loop.push(lo[i]);
  return loop;
}
/* Lofted lifting surface. Section: leading edge (x,y,z), chord c (towards -x), thickness t, twist tw. */
function loft(secs, { vertical = false, boot = 0, n = 30, m = 0.02 } = {}) {
  const pos = [], uv = [], col = [], idx = [];
  const loops = secs.map(s => airfoil(n, s.t, s.m ?? m));
  const NP = loops[0].length;
  secs.forEach((s, k) => {
    const ct = Math.cos(s.tw || 0), st = Math.sin(s.tw || 0);
    loops[k].forEach(([u, v], i) => {
      const px = -u * s.c, pv = v * s.c, rx = px * ct - pv * st, rv = px * st + pv * ct;
      if (vertical) pos.push(s.x + rx, s.y, s.z + rv); else pos.push(s.x + rx, s.y + rv, s.z);
      uv.push(i / NP, k / (secs.length - 1));
      const b = boot && u < boot ? 0.3 : 1; col.push(b, b, b);
    });
  });
  for (let k = 0; k < secs.length - 1; k++) for (let i = 0; i < NP; i++) {
    const a = k * NP + i, b = k * NP + (i + 1) % NP;
    idx.push(a, a + NP, b, b, a + NP, b + NP);
  }
  [0, secs.length - 1].forEach(k => {
    let cx = 0, cy = 0, cz = 0;
    for (let i = 0; i < NP; i++) { const o = (k * NP + i) * 3; cx += pos[o]; cy += pos[o + 1]; cz += pos[o + 2]; }
    const ci = pos.length / 3; pos.push(cx / NP, cy / NP, cz / NP); uv.push(0.5, k ? 1 : 0); col.push(1, 1, 1);
    for (let i = 0; i < NP; i++) idx.push(k * NP + i, ci, k * NP + (i + 1) % NP);
  });
  return build(pos, idx, uv, col);
}
function lathe(pts, seg = 48) {                         // revolved about +x, pts = [radius, axial]
  const g = new THREE.LatheGeometry(pts.map(([r, a]) => new THREE.Vector2(r, a)), seg);
  g.rotateZ(-Math.PI / 2);
  return g;
}

/* ---------- dimensions (metres) ---------- */
const L = 28.5, R = 1.42, TC = L - 8.8, NOSE = 3.8;
const WING_Y = R + 0.18, X_LE = -11.2, NAC_Y = WING_Y - 0.42, X_PROP = -7.75;
const INNER = 4.1, OUTER = 9.2;
const ARCH = {                                          // fuselage stretch with LH₂ tanks, wing span
  conv: { k: 1, b: 34.5 }, fc: { k: 30.4 / 28.5, b: 36.0 }, te: { k: 30.3 / 28.5, b: 34.6 }, sp: { k: 30.4 / 28.5, b: 34.5 }
};
const K_H2 = 30.4 / 28.5;

function fuselageSection(s) {
  if (s < NOSE) {
    const t = 1 - s / NOSE, k = Math.sqrt(Math.max(0, 1 - Math.pow(t, 2.2)));
    return { cy: -0.3 * R * t * t, h: R * k * (1 - 0.06 * t), w: R * k };
  }
  if (s <= TC) return { cy: 0, h: R, w: R };
  const t = (s - TC) / (L - TC);
  const top = R * (1 - 0.16 * t * t), bot = -R + 1.74 * R * Math.pow(t, 1.3);
  return { cy: (top + bot) / 2, h: Math.max(0.05, (top - bot) / 2), w: Math.max(0.07, R * (1 - 0.93 * Math.pow(t, 1.15))) };
}
function fuselageGeo() {
  const NS = 64, st = [];
  for (let i = 0; i <= 18; i++) st.push(NOSE * (1 - Math.cos(i / 18 * Math.PI / 2)));
  for (let s = NOSE + 0.75; s < TC; s += 0.75) st.push(s);
  for (let i = 0; i <= 20; i++) st.push(TC + (L - TC) * i / 20);
  const pos = [], uv = [], idx = [], row = NS + 1;
  st.forEach(s => {
    const q = fuselageSection(s);
    for (let j = 0; j <= NS; j++) {
      const th = -Math.PI + 2 * Math.PI * j / NS;
      pos.push(-s, q.cy + q.h * Math.cos(th), q.w * Math.sin(th)); uv.push(j / NS, s / L);
    }
  });
  for (let k = 0; k < st.length - 1; k++) for (let j = 0; j < NS; j++) {
    const a = k * row + j; idx.push(a, a + row, a + 1, a + 1, a + row, a + row + 1);
  }
  const q = fuselageSection(L), c = pos.length / 3, last = (st.length - 1) * row;
  pos.push(-L, q.cy, 0); uv.push(0.5, 1);
  for (let j = 0; j < NS; j++) idx.push(last + j, c, last + j + 1);
  return build(pos, idx, uv);
}

/* ---------- textures ---------- */
function canvasTex(w, h, draw, srgb = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = renderer.capabilities.getMaxAnisotropy();
  return t;
}
const livery = canvasTex(1024, 2048, (x, W, H) => {
  // u (x axis): 0 belly → .25 side (−z) → .5 crown → .75 side (+z) → 1 belly. v (y axis): nose → tail.
  x.fillStyle = '#f2f5f8'; x.fillRect(0, 0, W, H);
  let g = x.createLinearGradient(0, 0, W, 0);
  g.addColorStop(0, '#aeb7c3'); g.addColorStop(0.16, '#e9edf2'); g.addColorStop(0.84, '#e9edf2'); g.addColorStop(1, '#aeb7c3');
  x.fillStyle = g; x.fillRect(0, 0, W, H);
  x.fillStyle = '#f6f8fa'; x.fillRect(W * 0.2, 0, W * 0.6, H);
  const vy = s => s / L * H;
  x.strokeStyle = 'rgba(30,40,55,.05)'; x.lineWidth = 2;                       // panel lines
  for (let s = 4; s < L - 2; s += 1.6) { x.beginPath(); x.moveTo(0, vy(s)); x.lineTo(W, vy(s)); x.stroke(); }
  [[0.245, 0.262], [0.738, 0.755]].forEach(([a, b], side) => {                 // cheatline + tail swoosh
    g = x.createLinearGradient(0, vy(2), 0, vy(L));
    g.addColorStop(0, '#5ee7ff'); g.addColorStop(1, '#8bff9c');
    x.fillStyle = g; x.fillRect(W * a, vy(3.2), W * (b - a), vy(L - 3.2) - vy(3.2));
    x.beginPath();
    const dir = side ? -1 : 1, base = side ? b : a;
    x.moveTo(W * base, vy(17)); x.bezierCurveTo(W * base, vy(22), W * (0.5 - dir * 0.02), vy(24), W * (0.5 - dir * 0.0), vy(27.5));
    x.lineTo(W * (0.5 - dir * 0.0), vy(L)); x.lineTo(W * (base - dir * 0.03), vy(L)); x.closePath(); x.fill();
  });
  const win = (u, s) => {                                                       // cabin windows
    const cx = W * u, cy = vy(s), w = 34, h = 17;
    x.fillStyle = '#0d1824'; x.beginPath(); x.roundRect(cx - w / 2, cy - h / 2, w, h, 7); x.fill();
    x.fillStyle = 'rgba(160,220,255,.25)'; x.beginPath(); x.roundRect(cx - w / 2 + 4, cy - h / 2 + 3, w * 0.4, h * 0.35, 3); x.fill();
  };
  for (let s = 5.4; s <= 19.2; s += 0.76) { win(0.3, s); win(0.7, s); }
  x.fillStyle = '#0b1520';                                                      // cockpit glazing
  x.beginPath(); x.moveTo(W * 0.37, vy(2.05)); x.lineTo(W * 0.63, vy(2.05)); x.lineTo(W * 0.66, vy(2.75)); x.lineTo(W * 0.34, vy(2.75)); x.closePath(); x.fill();
  [[0.305, 0.355], [0.645, 0.695]].forEach(([a, b]) => { x.beginPath(); x.moveTo(W * a, vy(2.85)); x.lineTo(W * b, vy(2.7)); x.lineTo(W * b, vy(3.5)); x.lineTo(W * a, vy(3.45)); x.closePath(); x.fill(); });
  x.strokeStyle = 'rgba(30,40,55,.28)'; x.lineWidth = 3;                        // doors
  [[0.26, 0.335, 4.0], [0.665, 0.74, 4.0], [0.26, 0.335, 22.9], [0.665, 0.74, 22.9]].forEach(([a, b, s]) => {
    x.beginPath(); x.roundRect(W * a, vy(s), W * (b - a), vy(s + 0.8) - vy(s), 6); x.stroke();
  });
  x.fillStyle = '#29313c'; x.fillRect(0, 0, W, vy(0.35));                       // radome tip
});
livery.flipY = false;
const finTex = canvasTex(64, 512, (x, W, H) => {
  const g = x.createLinearGradient(0, H, 0, 0); g.addColorStop(0, '#5ee7ff'); g.addColorStop(1, '#8bff9c');
  x.fillStyle = g; x.fillRect(0, 0, W, H);
});
const discTex = canvasTex(256, 256, (x, W) => {
  const g = x.createRadialGradient(W / 2, W / 2, 0, W / 2, W / 2, W / 2);
  g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.55, 'rgba(255,255,255,.04)');
  g.addColorStop(0.92, 'rgba(255,255,255,.2)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, W, W);
});
const dashTex = canvasTex(64, 8, (x, W, H) => {
  const g = x.createLinearGradient(0, 0, W, 0);
  g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.6, 'rgba(255,255,255,1)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, W, H);
}, false);
const runwayTex = canvasTex(1024, 256, (x, W, H) => {
  x.fillStyle = '#0c1016'; x.fillRect(0, 0, W, H);
  for (let i = 0; i < 1800; i++) { x.fillStyle = `rgba(255,255,255,${Math.random() * 0.03})`; x.fillRect(Math.random() * W, Math.random() * H, 2, 2); }
  x.fillStyle = 'rgba(255,255,255,.75)'; for (let i = 0; i < W; i += 128) x.fillRect(i, H / 2 - 4, 64, 8);
  x.fillStyle = 'rgba(255,255,255,.35)'; x.fillRect(0, 18, W, 5); x.fillRect(0, H - 23, W, 5);
  x.fillStyle = 'rgba(94,231,255,.9)'; for (let i = 0; i < W; i += 64) { x.fillRect(i, 6, 6, 6); x.fillRect(i, H - 12, 6, 6); }
});
runwayTex.wrapS = THREE.RepeatWrapping; runwayTex.repeat.set(10, 1);

/* ---------- materials ---------- */
const skinParams = { roughness: 0.34, metalness: 0.04, clearcoat: 0.8, clearcoatRoughness: 0.14, envMapIntensity: 0.75 };
const mat = {
  fuselage: new THREE.MeshPhysicalMaterial({ map: livery, ...skinParams }),
  wing: new THREE.MeshPhysicalMaterial({ color: 0xf1f4f7, vertexColors: true, ...skinParams }),
  white: new THREE.MeshPhysicalMaterial({ color: 0xeef2f6, ...skinParams }),
  fin: new THREE.MeshPhysicalMaterial({ map: finTex, vertexColors: true, ...skinParams }),
  spinner: new THREE.MeshPhysicalMaterial({ color: 0x9df7cf, roughness: 0.25, metalness: 0.2, clearcoat: 1 }),
  blade: new THREE.MeshStandardMaterial({ color: 0x1b222b, roughness: 0.55, metalness: 0.25 }),
  dark: new THREE.MeshStandardMaterial({ color: 0x232a33, roughness: 0.6, metalness: 0.4 }),
  rubber: new THREE.MeshStandardMaterial({ color: 0x121519, roughness: 0.92 }),
  metal: new THREE.MeshStandardMaterial({ color: 0xb6bec9, roughness: 0.28, metalness: 0.9 }),
  disc: new THREE.MeshBasicMaterial({ map: discTex, transparent: true, depthWrite: false, side: THREE.DoubleSide, opacity: 0.9 })
};
const SKIN = [mat.fuselage, mat.wing, mat.white, mat.fin, mat.spinner, mat.dark];
const COLORS = { kero: 0xffb547, h2: 0x5ee7ff, elec: 0x8bff9c, batt: 0xb79cff };
function compMat(kind) {
  return new THREE.MeshPhysicalMaterial({ color: COLORS[kind], emissive: COLORS[kind], emissiveIntensity: 0.55, roughness: 0.3, metalness: 0.3, clearcoat: 0.6, transparent: true, opacity: 0 });
}

/* ---------- airframe ---------- */
const holder = new THREE.Group(); scene.add(holder);       // pose: position, scale, view elevation
const ac = new THREE.Group(); ac.rotation.order = 'YZX'; holder.add(ac);   // yaw, pitch, roll
const air = new THREE.Group(); air.position.x = 13.6; ac.add(air);         // nose at x = 0 → pivot near the CG
const body = new THREE.Group(); air.add(body);             // stretches with the LH₂ tanks
const tail = new THREE.Group(); air.add(tail);
const wingG = new THREE.Group(); air.add(wingG);
const skinMeshes = [];
const add = (parent, geo, m, cfg = {}) => {
  const mesh = new THREE.Mesh(geo, m); Object.assign(mesh.position, cfg.p || {}); if (cfg.s) mesh.scale.set(...cfg.s);
  parent.add(mesh); if (SKIN.includes(m)) { mesh.renderOrder = 10; skinMeshes.push(mesh); } return mesh;
};

add(body, fuselageGeo(), mat.fuselage);
const sph = new THREE.SphereGeometry(1, 40, 24);
add(air, sph, mat.white, { p: { x: -12.7, y: R + 0.05, z: 0 }, s: [4.6, 0.46, 1.05] });          // wing-body fairing
[-1, 1].forEach(sd => add(air, sph, mat.white, { p: { x: -13.1, y: -R * 0.6, z: sd * R * 0.86 }, s: [2.9, 0.62, 0.52] })); // gear sponsons

// wing: NACA profile, inner panel flat, 2.5° dihedral outboard, black de-icing boots on the leading edge
function wingGeo(b) {
  const tip = b / 2, yT = WING_Y + (tip - 6.8) * Math.tan(2.5 * Math.PI / 180), sec = [];
  const side = sd => [
    { x: -11.68, y: yT + 0.01, z: sd * (tip + 0.1), c: 1.06, t: 0.09 },
    { x: -11.55, y: yT, z: sd * tip, c: 1.38, t: 0.12 },
    { x: -11.28, y: WING_Y, z: sd * 6.8, c: 2.45, t: 0.15 }
  ];
  sec.push(...side(-1), { x: X_LE, y: WING_Y, z: 0, c: 2.75, t: 0.17 }, ...side(1).reverse());
  return loft(sec, { boot: 0.045, m: 0.03 });
}
const wingMesh = add(wingG, wingGeo(34.5), mat.wing);

// T-tail at the end of the tail cone, as in the HEART planforms, with a dorsal fin ahead of it
add(tail, loft([
  { x: -18.2, y: R - 0.2, z: 0, c: 4.6, t: 0.04 },
  { x: -22.35, y: R + 1.0, z: 0, c: 0.65, t: 0.05 }
], { vertical: true, m: 0 }), mat.fin);
add(tail, loft([
  { x: -21.7, y: 0.6, z: 0, c: 4.8, t: 0.12 },
  { x: -25.35, y: R + 4.4, z: 0, c: 2.4, t: 0.11 },
  { x: -25.48, y: R + 4.5, z: 0, c: 2.12, t: 0.09 }
], { vertical: true, boot: 0.04, m: 0 }), mat.fin);
add(tail, loft([
  { x: -26.62, y: R + 4.42, z: -4.0, c: 0.95, t: 0.08 }, { x: -26.5, y: R + 4.42, z: -3.9, c: 1.28, t: 0.1 },
  { x: -25.55, y: R + 4.42, z: 0, c: 2.3, t: 0.11 },
  { x: -26.5, y: R + 4.42, z: 3.9, c: 1.28, t: 0.1 }, { x: -26.62, y: R + 4.42, z: 4.0, c: 0.95, t: 0.08 }
], { boot: 0.05, m: 0 }), mat.wing);
add(tail, new THREE.SphereGeometry(1, 24, 16), mat.white, { p: { x: -26.6, y: R + 4.42, z: 0 }, s: [1.4, 0.2, 0.16] }); // fin/tail bullet

// nacelles, spinners, six-blade propellers
const NAC_PROFILE = [[0, 0], [0.1, 0.02], [0.26, 0.5], [0.42, 1.4], [0.53, 2.6], [0.58, 3.8], [0.58, 5.0], [0.55, 5.9], [0.49, 6.6], [0.45, 6.95], [0.4, 7.15], [0, 7.18]];
const nacGeo = lathe(NAC_PROFILE);
const spinGeo = lathe([[0, 0], [0.44, 0], [0.43, 0.3], [0.36, 0.65], [0.2, 0.95], [0, 1.1]], 40);
const bladeGeo = (() => {
  const g = loft([
    { x: 0.07, y: 0, z: 0.3, c: 0.2, t: 0.2, tw: 0.95 }, { x: 0.1, y: 0, z: 0.75, c: 0.3, t: 0.12, tw: 0.72 },
    { x: 0.1, y: 0, z: 1.25, c: 0.27, t: 0.09, tw: 0.52 }, { x: 0.07, y: 0, z: 1.75, c: 0.19, t: 0.07, tw: 0.4 },
    { x: 0.04, y: 0, z: 1.97, c: 0.09, t: 0.06, tw: 0.36 }
  ], { n: 12 });
  g.rotateZ(Math.PI / 2); g.deleteAttribute('color');
  return g;
})();
const discGeo = new THREE.CircleGeometry(2.02, 64); discGeo.rotateY(Math.PI / 2);
const props = [];
function makeNacelle(z) {
  const g = new THREE.Group();
  add(g, nacGeo, mat.white, { p: { x: X_PROP - 0.55 - 7.18, y: NAC_Y, z } });
  add(g, sph, mat.white, { p: { x: -9.4, y: NAC_Y - 0.48, z }, s: [1.0, 0.2, 0.26] });     // chin intake
  add(g, new THREE.CylinderGeometry(0.16, 0.2, 0.5, 20).rotateZ(Math.PI / 2), mat.dark, { p: { x: -14.3, y: NAC_Y + 0.15, z: z + Math.sign(z) * 0.5 } }); // exhaust
  add(g, spinGeo, mat.spinner, { p: { x: X_PROP - 0.55, y: NAC_Y, z } });
  const prop = new THREE.Group(); prop.position.set(X_PROP, NAC_Y, z);
  for (let i = 0; i < 6; i++) { const bl = new THREE.Mesh(bladeGeo, mat.blade); bl.rotation.x = i * Math.PI / 3; prop.add(bl); }
  const disc = new THREE.Mesh(discGeo, mat.disc); disc.position.x = 0.02; disc.renderOrder = 12;
  prop.add(disc); g.add(prop); props.push(prop);
  return g;
}
const nacInner = new THREE.Group(), nacOuter = new THREE.Group();
[-1, 1].forEach(sd => { nacInner.add(makeNacelle(sd * INNER)); nacOuter.add(makeNacelle(sd * OUTER)); });
air.add(nacInner, nacOuter);

// landing gear (retracts on take-off)
const gear = new THREE.Group(); air.add(gear);
const wheel = new THREE.CylinderGeometry(0.42, 0.42, 0.24, 28).rotateX(Math.PI / 2);
const nwheel = new THREE.CylinderGeometry(0.3, 0.3, 0.18, 24).rotateX(Math.PI / 2);
const strut = new THREE.CylinderGeometry(0.07, 0.07, 1, 12);
[-1, 1].forEach(sd => {
  [0.05, 0.35].forEach(o => add(gear, wheel, mat.rubber, { p: { x: -13.1, y: -R - 0.95, z: sd * (R + o) } }));
  add(gear, strut, mat.metal, { p: { x: -13.1, y: -R - 0.42, z: sd * (R + 0.2) }, s: [1, 1.05, 1] });
  add(gear, nwheel, mat.rubber, { p: { x: -2.5, y: -R - 0.88, z: sd * 0.17 } });
});
add(gear, strut, mat.metal, { p: { x: -2.5, y: -R - 0.4, z: 0 }, s: [1, 1, 1] });
gear.visible = false; gear.scale.y = 0.01;

/* ---------- systems (seen in X-ray) ---------- */
const comps = [];          // { mesh(es), archs, mat, base, a }
const tipMeshes = [];
function comp(archs, kind, tip, meshes) {
  const m = compMat(kind);
  meshes.forEach(([geo, p, s, parent]) => {
    const mesh = new THREE.Mesh(geo, m); mesh.position.set(...p); if (s) mesh.scale.set(...s);
    mesh.userData.tip = tip; mesh.renderOrder = 5; (parent || air).add(mesh); tipMeshes.push(mesh);
  });
  comps.push({ archs, m, base: 0.92, a: 0 });
}
const box = new THREE.BoxGeometry(1, 1, 1), cyl = new THREE.CylinderGeometry(1, 1, 1, 24).rotateZ(Math.PI / 2);
const tank1 = new THREE.CapsuleGeometry(1.02, 1.7, 10, 32).rotateZ(Math.PI / 2);
const tank2 = new THREE.CapsuleGeometry(0.8, 0.9, 10, 32).rotateZ(Math.PI / 2);

comp(['fc', 'te', 'sp'], 'h2', 'Liquid-hydrogen tanks|Two cryogenic tanks behind the cabin; the fuselage stretches until they fit.',
  [[tank1, [-21.3, 0.05, 0], null, body], [tank2, [-24.0, 0.32, 0], null, body]]);
comp(['conv', 'te', 'sp'], 'kero', 'Kerosene wing tanks|Fuel in the wing box, between the spars.',
  [[box, [-12.2, WING_Y + 0.02, -6.2], [0.95, 0.2, 8.6], wingG], [box, [-12.2, WING_Y + 0.02, 6.2], [0.95, 0.2, 8.6], wingG]]);
comp(['sp'], 'batt', 'Battery packs|Two independent battery sources of the four-source architecture.',
  [[box, [-12.4, -1.05, -0.62], [1.6, 0.42, 0.9], body], [box, [-12.4, -1.05, 0.62], [1.6, 0.42, 0.9], body]]);
const coreTip = { conv: 'Gas turbine|Burns kerosene and drives the propeller.', te: 'Turbogenerator|Burns kerosene and generates electric power.' };
comp(['conv', 'sp'], 'kero', coreTip.conv, [-1, 1].map(sd => [cyl, [-11.6, NAC_Y, sd * INNER], [1.7, 0.3, 0.3]]));
comp(['te'], 'kero', coreTip.te, [-1, 1].map(sd => [cyl, [-11.6, NAC_Y, sd * INNER], [1.7, 0.3, 0.3]]));
comp(['fc', 'te', 'sp'], 'elec', 'Electric motor|Turns the propeller on electric power.', [-1, 1].map(sd => [cyl, [-9.3, NAC_Y, sd * INNER], [0.7, 0.36, 0.36]]));
comp(['fc', 'te'], 'elec', 'Electric motor|Turns the propeller on electric power.', [-1, 1].map(sd => [cyl, [-9.3, NAC_Y, sd * OUTER], [0.7, 0.36, 0.36]]));
comp(['fc', 'sp'], 'elec', 'Fuel-cell stack|Turns hydrogen into electric power for this propeller.', [-1, 1].map(sd => [box, [-14.0, NAC_Y, sd * INNER], [1.6, 0.5, 0.5]]));
comp(['fc', 'te'], 'elec', 'Fuel-cell stack|Turns hydrogen into electric power for this propeller.', [-1, 1].map(sd => [box, [-14.0, NAC_Y, sd * OUTER], [1.6, 0.5, 0.5]]));

// cabin: five abreast (2 + 3), 19 rows
const seatMat = new THREE.MeshStandardMaterial({ color: 0x55657a, roughness: 0.7, transparent: true, opacity: 0 });
const seatGeo = new THREE.BoxGeometry(0.46, 0.5, 0.44); seatGeo.translate(0, 0, 0);
const seats = new THREE.InstancedMesh(seatGeo, seatMat, 95);
const floorMesh = new THREE.Mesh(new THREE.BoxGeometry(15, 0.05, 2.45), seatMat); floorMesh.position.set(-12.3, -0.78, 0); body.add(floorMesh);
{ const m4 = new THREE.Matrix4(); let i = 0;
  for (let r = 0; r < 19; r++) [-1.0, -0.52, 0.1, 0.58, 1.06].forEach(z => { m4.makeTranslation(-(5.4 + r * 0.76), -0.5, z); seats.setMatrixAt(i++, m4); }); }
body.add(seats);

// energy flows: glowing tubes with a travelling dash
const flows = [];
function flow(archs, kind, pts) {
  const curve = new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(...p)));
  const geo = new THREE.TubeGeometry(curve, 64, 0.07, 8, false);
  const tex = dashTex.clone(); tex.wrapS = THREE.RepeatWrapping; tex.repeat.set(curve.getLength() / 0.9, 1); tex.needsUpdate = true;
  const color = new THREE.Color(COLORS[kind]).multiplyScalar(5);
  const m = new THREE.MeshBasicMaterial({ color, map: tex, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  const mesh = new THREE.Mesh(geo, m); mesh.renderOrder = 6; air.add(mesh);
  flows.push({ archs, m, tex, a: 0 });
}
const tankX = -21.3 * K_H2, ny = NAC_Y + 0.05;
[-1, 1].forEach(sd => {
  const h2 = z => [[tankX + 1.2, 0.9, 0], [-17, 1.15, 0], [-14.2, WING_Y - 0.05, sd * 1.0], [-13.9, WING_Y - 0.05, sd * (z - 0.6)], [-14.3, ny, sd * z]];
  flow(['fc', 'sp'], 'h2', h2(INNER)); flow(['fc', 'te'], 'h2', h2(OUTER));
  const fc2m = z => [[-14.6, ny, sd * z], [-12.0, ny + 0.1, sd * z], [-9.4, ny, sd * z]];
  flow(['fc', 'sp'], 'elec', fc2m(INNER)); flow(['fc', 'te'], 'elec', fc2m(OUTER));
  flow(['te'], 'elec', [[-11.0, ny, sd * INNER], [-10.2, ny + 0.05, sd * INNER], [-9.4, ny, sd * INNER]]);
  flow(['te'], 'elec', [[-10.6, WING_Y - 0.1, sd * INNER], [-10.8, WING_Y - 0.1, sd * 6.6], [-10.6, WING_Y - 0.1, sd * OUTER]]);
  flow(['conv', 'te', 'sp'], 'kero', [[-12.1, WING_Y, sd * 6.0], [-11.9, WING_Y - 0.1, sd * 4.8], [-11.6, ny, sd * INNER]]);
  flow(['sp'], 'batt', [[-12.4 * K_H2, -0.9, sd * 0.62], [-13.0, 0.3, sd * 1.2], [-12.6, WING_Y - 0.1, sd * 2.6], [-10.8, ny + 0.1, sd * INNER], [-9.4, ny, sd * INNER]]);
});

/* ---------- scenery ---------- */
const grid = new THREE.GridHelper(80, 40, 0x2c4152, 0x16202a);
grid.material.transparent = true; grid.material.opacity = 0; grid.position.y = -3.4; ac.add(grid);
const runway = new THREE.Mesh(new THREE.PlaneGeometry(900, 26), new THREE.MeshBasicMaterial({ map: runwayTex, transparent: true, opacity: 0 }));
runway.rotation.x = -Math.PI / 2; scene.add(runway);
const shadow = new THREE.Mesh(new THREE.PlaneGeometry(34, 30), new THREE.MeshBasicMaterial({
  map: canvasTex(128, 128, (x, W) => { const g = x.createRadialGradient(W / 2, W / 2, 0, W / 2, W / 2, W / 2); g.addColorStop(0, 'rgba(0,0,0,.65)'); g.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = g; x.fillRect(0, 0, W, W); }),
  transparent: true, depthWrite: false, opacity: 0 }));
shadow.rotation.x = -Math.PI / 2; scene.add(shadow);
const streaks = (() => {                                  // speed lines around the aircraft
  const n = 380, p = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { p[i * 3] = Math.random() * 90 - 55; p[i * 3 + 1] = (Math.random() - 0.5) * 26; p[i * 3 + 2] = (Math.random() - 0.5) * 50; }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3));
  const pts = new THREE.Points(g, new THREE.PointsMaterial({ color: 0x8fe9ff, size: 0.16, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
  ac.add(pts); return pts;
})();


/* ---------- state ---------- */
const S = { arch: 'fc', k: K_H2, b: 36, outer: 1, xray: 0, grid: 0, run: 0, streak: 0, propSpeed: 8 };
const heartState = () => (window.HEART || { arch: 'conv', xray: true });
const winEls = [
  { id: 'hero', sec: document.getElementById('top'), anchor: document.getElementById('heroStage') },
  { id: 'heart', sec: document.getElementById('heart'), anchor: document.getElementById('heartStage') },
  { id: 'contact', sec: document.getElementById('contact'), anchor: document.querySelector('.runway-scene') }
].filter(w => w.sec && w.anchor);
let active = null, mouse = { x: 0, y: 0 }, drag = { yaw: 0, on: false, x: 0 }, t0 = performance.now(), last = t0;
const ease = (cur, tgt, dt, k = 6) => cur + (tgt - cur) * (1 - Math.exp(-dt * k));

addEventListener('pointermove', e => { mouse.x = e.clientX / innerWidth * 2 - 1; mouse.y = e.clientY / innerHeight * 2 - 1; });
const stage = document.getElementById('heartStage');
if (stage) {
  stage.addEventListener('pointerdown', e => { drag.on = true; drag.x = e.clientX; stage.setPointerCapture(e.pointerId); });
  stage.addEventListener('pointermove', e => { if (drag.on) { drag.yaw += (e.clientX - drag.x) * 0.008; drag.x = e.clientX; } hover(e); });
  addEventListener('pointerup', () => { drag.on = false; });
  stage.addEventListener('pointerleave', () => tip(null));
}

const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), tipEl = document.querySelector('.tooltip');
function tip(text, x, y) {
  if (!tipEl) return;
  if (!text) { tipEl.classList.remove('on'); return; }
  const [a, b] = text.split('|'); tipEl.innerHTML = '<b></b><span></span>';
  tipEl.firstChild.textContent = a; tipEl.lastChild.textContent = b || '';
  tipEl.style.left = x + 'px'; tipEl.style.top = y + 'px'; tipEl.classList.add('on');
}
function hover(e) {
  if (!active || active.id !== 'heart' || S.xray < 0.5 || drag.on) return tip(null);
  ndc.set(e.clientX / innerWidth * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  const hit = ray.intersectObjects(tipMeshes.filter(m => m.material.opacity > 0.5), false)[0];
  tip(hit ? hit.object.userData.tip : null, e.clientX, e.clientY);
}

function anchorRect(el) {
  const r = el.getBoundingClientRect(), vh = 2 * D * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)), vw = vh * camera.aspect;
  return { x: ((r.left + r.width / 2) / innerWidth - 0.5) * vw, y: (0.5 - (r.top + r.height / 2) / innerHeight) * vh, w: r.width / innerWidth * vw, h: r.height / innerHeight * vh, r };
}
function pickWindow() {
  let best = null, area = 0;
  for (const w of winEls) {
    const r = w.sec.getBoundingClientRect(), vis = Math.min(innerHeight, r.bottom) - Math.max(0, r.top);
    if (vis > area) { area = vis; best = w; }
  }
  return area > 2 ? best : null;
}
function applyArch(id, snap) {
  const a = ARCH[id] || ARCH.conv; S.arch = id;
  if (snap) { S.k = a.k; S.b = a.b; S.outer = id === 'fc' || id === 'te' ? 1 : 0; comps.forEach(c => (c.a = c.archs.includes(id) ? 1 : 0)); flows.forEach(f => (f.a = f.archs.includes(id) ? 1 : 0)); }
}
function setSkin(o) {
  const transp = o < 0.999;
  SKIN.forEach(m => { if (m.transparent !== transp) { m.transparent = transp; m.depthWrite = !transp; m.needsUpdate = true; } m.opacity = o; });
}

function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h; camera.updateProjectionMatrix();
}
addEventListener('resize', resize); resize();

let slow = 0, frames = 0, readySent = false;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  const w = pickWindow();
  if (!w) { canvas.style.visibility = 'hidden'; active = null; return; }
  canvas.style.visibility = 'visible';
  const snap = w !== active; active = w;
  const t = (now - t0) / 1000, A = anchorRect(w.anchor), sr = w.sec.getBoundingClientRect();
  const fit = Math.min(A.w / 38, A.h / 31);

  // target pose for this window
  let P = { x: A.x, y: A.y, s: fit, elev: 0.3, yaw: -0.6, pitch: 0, roll: 0, xray: 0, grid: 0, run: 0, streak: 0, prop: 8, gear: 0 };
  let arch = 'fc';
  if (w.id === 'hero') {
    const p = Math.min(1, Math.max(0, -sr.top / Math.max(1, sr.height)));
    const bob = REDUCED || OPT.still ? 0 : 1;
    P.elev = 0.34 + p * 0.25 - mouse.y * 0.06; P.yaw = -0.72 + mouse.x * 0.22 - p * 0.9; P.s *= 1.3;
    P.roll = bob * 0.09 * Math.sin(t * 0.7) - mouse.x * 0.08; P.pitch = 0.03 + bob * 0.02 * Math.sin(t * 0.9);
    P.y += bob * 0.35 * Math.sin(t * 0.8) + p * A.h * 0.9; P.x -= p * A.w * 0.25; P.s *= 1 - 0.35 * p; P.streak = 1 - p;
    if (OPT.pose) { P.yaw += OPT.pose.yaw || 0; P.elev += OPT.pose.elev || 0; P.roll += OPT.pose.roll || 0; P.s *= OPT.pose.scale || 1; }
  } else if (w.id === 'heart') {
    const hs = heartState(); arch = hs.arch;
    P.elev = 0.92; P.yaw = -0.55 + drag.yaw + (REDUCED ? 0 : 0.22 * Math.sin(t * 0.22)); P.xray = hs.xray ? 1 : 0; P.grid = 1; P.prop = 5; P.s *= 1.08;
  } else {
    const k = Math.min(1, Math.max(0, (innerHeight - sr.top) / (innerHeight * 0.9)));
    const lift = k > 0.5 ? Math.pow((k - 0.5) / 0.5, 1.6) : 0;
    P.s = Math.min(A.w / 60, A.h / 14); P.elev = 0.07; P.yaw = 0; P.pitch = Math.min(0.2, lift * 0.55);
    P.x = A.x - A.w * 0.42 + A.w * 1.25 * Math.pow(k, 2.2); P.y = A.y - A.h * 0.5 + (R + 1.37) * P.s + lift * A.h * 1.6;
    P.run = 1; P.prop = 8 + k * 30; P.gear = k > 0.68 ? 0 : 1;
    runwayTex.offset.x = -k * 6;
    runway.position.set(A.x, A.y - A.h * 0.5, -6); shadow.position.set(P.x, A.y - A.h * 0.5 + 0.02, 0);
    shadow.scale.setScalar(P.s * (1 + lift * 2)); shadow.material.opacity = 0.8 * (1 - lift);
  }
  if (snap) {
    applyArch(arch, true);
    holder.position.set(P.x, P.y, 0); holder.scale.setScalar(P.s); holder.rotation.x = P.elev;
    ac.rotation.set(P.roll, P.yaw, P.pitch); S.xray = P.xray; S.grid = P.grid; S.run = P.run; S.streak = P.streak;
  } else if (arch !== S.arch) applyArch(arch, false);

  // ease everything towards the target
  const k = REDUCED ? 30 : 6;
  holder.position.x = ease(holder.position.x, P.x, dt, k); holder.position.y = ease(holder.position.y, P.y, dt, k);
  holder.scale.setScalar(ease(holder.scale.x, P.s, dt, k)); holder.rotation.x = ease(holder.rotation.x, P.elev, dt, k);
  ac.rotation.x = ease(ac.rotation.x, P.roll, dt, k); ac.rotation.y = ease(ac.rotation.y, P.yaw, dt, k); ac.rotation.z = ease(ac.rotation.z, P.pitch, dt, k);
  S.xray = ease(S.xray, P.xray, dt, 5); S.grid = ease(S.grid, P.grid, dt, 5); S.run = ease(S.run, P.run, dt, 8); S.streak = ease(S.streak, P.streak, dt, 4);
  S.propSpeed = ease(S.propSpeed, P.prop, dt, 3);
  const A2 = ARCH[S.arch];
  S.k = ease(S.k, A2.k, dt, 3.5); S.b = ease(S.b, A2.b, dt, 3.5); S.outer = ease(S.outer, S.arch === 'fc' || S.arch === 'te' ? 1 : 0, dt, 5);

  body.scale.x = S.k; tail.position.x = -(S.k - 1) * 25; wingMesh.scale.z = S.b / 34.5;
  const o = S.outer; nacOuter.visible = o > 0.02; nacOuter.scale.setScalar(Math.max(0.001, o < 1 ? 1 - Math.pow(1 - o, 3) : 1));
  setSkin(1 - 0.84 * S.xray);
  seatMat.opacity = 0.9 * S.xray; seats.visible = floorMesh.visible = S.xray > 0.02;
  comps.forEach(c => { c.a = ease(c.a, c.archs.includes(S.arch) ? 1 : 0, dt, 5); c.m.opacity = c.base * c.a * Math.max(S.xray, 0); c.m.visible = c.m.opacity > 0.01; });
  flows.forEach(f => { f.a = ease(f.a, f.archs.includes(S.arch) ? 1 : 0, dt, 4); f.m.opacity = f.a * S.xray; f.m.visible = f.m.opacity > 0.01; f.tex.offset.x -= dt * 1.6; });
  grid.material.opacity = 0.55 * S.grid; grid.visible = S.grid > 0.02;
  runway.material.opacity = S.run; runway.visible = shadow.visible = S.run > 0.02;
  streaks.material.opacity = 0.7 * S.streak; streaks.visible = S.streak > 0.02;
  if (streaks.visible) { const a = streaks.geometry.attributes.position; for (let i = 0; i < a.count; i++) { let x = a.getX(i) - dt * 26; if (x < -55) x += 90; a.setX(i, x); } a.needsUpdate = true; }
  gear.visible = P.gear > 0 || gear.scale.y > 0.05; gear.scale.y = snap ? (P.gear ? 1 : 0.01) : ease(gear.scale.y, P.gear ? 1 : 0.01, dt, 4);
  props.forEach((p, i) => { p.rotation.x += dt * S.propSpeed * (i % 2 ? 1 : -1); });

  renderer.render(scene, camera);
  if (!readySent) { readySent = true; window.dispatchEvent(new Event('plane3d:ready')); }

  // adaptive quality: lower the pixel ratio on slow machines
  frames++; if (dt > 0.034) slow++;
  if (frames === 120 && slow > 60 && DPR > 1) { DPR = 1; renderer.setPixelRatio(1); resize(); }
}
window.addEventListener('heart:arch', e => { if (active && active.id === 'heart') applyArch(e.detail, false); });
requestAnimationFrame(frame);
