// First Steps: a Meshy-made robot learns to walk in the browser.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import R from '@dimforge/rapier3d-compat';
import { makeWorld, makeRobot, decode, control, DT, EPISODE_STEPS, NPARAM } from './sim.js';

const Q = new URLSearchParams(location.search);
const HUD = Q.get('hud') !== '0';
const LANE_GAP = 1.8; // wide enough that wandering bodies never overlap
const COLORS = ['#ff5a5f', '#ff9f43', '#ffd166', '#7bdc65', '#3ec6ff', '#c77dff'];
const state = { mode: 'parade', ready: false, fps: 0, frames: 0, episodeT: 0, lanes: [], training: null, model: 'procedural' };
window.__fs = state;

// ---------- renderer / scene ----------
const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.outputColorSpace = THREE.SRGBColorSpace;
const scene = new THREE.Scene();
const BG = new THREE.Color('#0b1020');
scene.background = BG;
scene.fog = new THREE.Fog(BG, 12, 34);
const camera = new THREE.PerspectiveCamera(38, 16 / 9, 0.05, 80);

scene.add(new THREE.HemisphereLight('#9fb8ff', '#1a1420', 0.9));
const sun = new THREE.DirectionalLight('#fff1dc', 2.6);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -6, right: 6, top: 6, bottom: -6, near: 0.5, far: 30 });
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.02;
scene.add(sun, sun.target);
const rim = new THREE.DirectionalLight('#5fa8ff', 1.4);
scene.add(rim, rim.target);

// floor: a lab floor with a metre grid, drawn on a canvas texture
function floorTexture() {
  const s = 512, cv = document.createElement('canvas');
  cv.width = cv.height = s;
  const g = cv.getContext('2d');
  g.fillStyle = '#121a2e'; g.fillRect(0, 0, s, s);
  g.strokeStyle = 'rgba(120,150,220,0.10)'; g.lineWidth = 2;
  for (let i = 0; i <= 8; i++) { const p = (i / 8) * s; g.beginPath(); g.moveTo(p, 0); g.lineTo(p, s); g.stroke(); g.beginPath(); g.moveTo(0, p); g.lineTo(s, p); g.stroke(); }
  g.strokeStyle = 'rgba(140,175,255,0.32)'; g.lineWidth = 4; g.strokeRect(0, 0, s, s);
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(120, 120);
  t.anisotropy = 8; t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const floor = new THREE.Mesh(new THREE.PlaneGeometry(120, 120), new THREE.MeshStandardMaterial({ map: floorTexture(), roughness: 0.85, metalness: 0.05 }));
floor.rotation.x = -Math.PI / 2; floor.position.set(40, 0, 0); floor.receiveShadow = true;
scene.add(floor);

function textSprite(text, color = '#e8eeff', size = 64, bg = null) {
  const cv = document.createElement('canvas'), g = cv.getContext('2d');
  g.font = `700 ${size}px "Space Grotesk", system-ui, sans-serif`;
  const w = Math.ceil(g.measureText(text).width) + size, h = size * 1.5;
  cv.width = w; cv.height = h;
  g.font = `700 ${size}px "Space Grotesk", system-ui, sans-serif`;
  if (bg) { g.fillStyle = bg; g.beginPath(); g.roundRect(0, 0, w, h, h / 2); g.fill(); }
  g.fillStyle = color; g.textBaseline = 'middle'; g.textAlign = 'center'; g.fillText(text, w / 2, h / 2 + 2);
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w / h, 1), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, fog: true }));
  m.userData.cv = cv;
  return m;
}
// distance markers on the floor
const markers = new THREE.Group(); scene.add(markers);
function buildMarkers(nLanes) {
  markers.clear();
  const span = nLanes * LANE_GAP;
  for (let m = 1; m <= 12; m++) {
    const line = new THREE.Mesh(new THREE.PlaneGeometry(0.025, span + 0.6), new THREE.MeshBasicMaterial({ color: m % 5 === 0 ? '#ffd166' : '#6f86c9', transparent: true, opacity: 0.55 }));
    line.rotation.x = -Math.PI / 2; line.position.set(m, 0.002, (span - LANE_GAP) / 2);
    const lab = textSprite(m + ' m', m % 5 === 0 ? '#ffd166' : '#9fb3ec', 72);
    lab.scale.setScalar(0.32); lab.rotation.x = -Math.PI / 2; lab.position.set(m, 0.003, -LANE_GAP / 2 - 0.25);
    markers.add(line, lab);
  }
  const start = new THREE.Mesh(new THREE.PlaneGeometry(0.05, span + 0.6), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.8 }));
  start.rotation.x = -Math.PI / 2; start.position.set(0, 0.002, (span - LANE_GAP) / 2);
  markers.add(start);
}

// ---------- robot visuals ----------
let meshyShell = null; // THREE.Object3D from Meshy, fitted to the torso
const metal = new THREE.MeshStandardMaterial({ color: '#c9d2e3', metalness: 0.75, roughness: 0.32 });
const dark = new THREE.MeshStandardMaterial({ color: '#2a3142', metalness: 0.6, roughness: 0.45 });

// soften the region paint: average each vertex colour with its neighbours so panel edges blend instead of blotching
function smoothPaint(geo, passes = 3) {
  const C = geo.getAttribute('color'), I = geo.index; if (!C || !I) return;
  const n = C.count, isz = C.itemSize, idx = I.array, nb = Array.from({ length: n }, () => new Set());
  for (let t = 0; t < idx.length; t += 3) { const a = idx[t], b = idx[t + 1], c = idx[t + 2]; nb[a].add(b).add(c); nb[b].add(a).add(c); nb[c].add(a).add(b); }
  let src = Float32Array.from(C.array);
  for (let p = 0; p < passes; p++) {
    const dst = new Float32Array(src.length);
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < 3; k++) dst[i * isz + k] = src[i * isz + k] * 2;
      let w = 2; for (const j of nb[i]) { for (let k = 0; k < 3; k++) dst[i * isz + k] += src[j * isz + k]; w++; }
      for (let k = 0; k < 3; k++) dst[i * isz + k] /= w;
      if (isz === 4) dst[i * isz + 3] = src[i * isz + 3];
    }
    src = dst;
  }
  C.array.set(src); C.needsUpdate = true;
}

async function loadMeshy() {
  try {
    const loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder);
    const g = await loader.loadAsync('models/robot.glb');
    const root = g.scene;
    // fit: Meshy model is pre-baked in tools/bake-robot.mjs to torso units (x forward, y up), centred on the torso
    root.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; const g = mergeVertices(o.geometry.deleteAttribute('normal') || o.geometry, 1e-4); g.computeVertexNormals(); smoothPaint(g); o.geometry = g; o.material.vertexColors = true; } });
    meshyShell = root; state.model = 'meshy';
  } catch (e) { console.warn('Meshy model not loaded, using fallback body', e); }
}

function fallbackShell(color) {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.18, 0.42), new THREE.MeshStandardMaterial({ color: '#e8ecf4', metalness: 0.2, roughness: 0.4 }));
  const visor = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.08, 0.26), new THREE.MeshStandardMaterial({ color: '#111', emissive: color, emissiveIntensity: 1.5 }));
  visor.position.set(0.37, 0.03, 0);
  g.add(body, visor);
  g.traverse(o => { if (o.isMesh) o.castShadow = true; });
  return g;
}

function buildVisual(color) {
  const g = new THREE.Group();
  let shell;
  if (meshyShell) {
    shell = meshyShell.clone(true);
    // tint the Meshy shell's accent with the lane colour, keep its form
    shell.traverse(o => { if (o.isMesh) { o.material = o.material.clone(); if (o.material.name === 'accent') o.material.color.set(color); } });
  } else shell = fallbackShell(color);
  const torso = new THREE.Group(); torso.add(shell);
  const glow = new THREE.MeshStandardMaterial({ color: '#111', emissive: color, emissiveIntensity: 2.2 });
  const mkSeg = (r, h) => { const m = new THREE.Mesh(new THREE.CapsuleGeometry(r * 0.92, h * 2, 6, 14), metal); m.castShadow = true; return m; };
  const thighs = [], shins = [], knees = [], feet = [];
  for (let i = 0; i < 4; i++) {
    const th = new THREE.Group(); th.add(mkSeg(0.042, 0.1));
    const hip = new THREE.Mesh(new THREE.SphereGeometry(0.05, 16, 12), dark); hip.position.y = 0.14; th.add(hip);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.048, 0.012, 8, 24), glow); ring.position.y = 0.14; th.add(ring);
    const sh = new THREE.Group(); sh.add(mkSeg(0.036, 0.1));
    const knee = new THREE.Mesh(new THREE.SphereGeometry(0.046, 16, 12), glow); knee.position.y = 0.14; sh.add(knee);
    const foot = new THREE.Mesh(new THREE.SphereGeometry(0.045, 16, 12), dark); foot.position.y = -0.135; foot.castShadow = true; sh.add(foot);
    thighs.push(th); shins.push(sh); knees.push(knee); feet.push(foot);
    g.add(th, sh);
  }
  g.add(torso);
  return { g, torso, thighs, shins, glow };
}

// footprints: one instanced mesh per lane, fading ring buffer
const FP_N = 160;
function makeFootprints(color) {
  const geo = new THREE.CircleGeometry(0.035, 16); geo.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.9, depthWrite: false });
  const im = new THREE.InstancedMesh(geo, mat, FP_N);
  im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(FP_N * 3), 3);
  const c = new THREE.Color(color), m = new THREE.Matrix4();
  for (let i = 0; i < FP_N; i++) { m.makeTranslation(0, -5, 0); im.setMatrixAt(i, m); im.setColorAt(i, c); }
  im.frustumCulled = false; scene.add(im);
  return { im, c, n: 0, age: new Float32Array(FP_N).fill(99), last: [null, null, null, null] };
}

// ---------- lanes ----------
class Lane {
  constructor(idx, genome, label, color) {
    this.idx = idx; this.z = idx * LANE_GAP; this.color = color; this.genome = genome; this.labelText = label;
    this.vis = buildVisual(color); scene.add(this.vis.g);
    this.fp = makeFootprints(color);
    this.strip = new THREE.Mesh(new THREE.PlaneGeometry(14, 0.5), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.05, depthWrite: false }));
    this.strip.rotation.x = -Math.PI / 2; this.strip.position.set(6, 0.001, this.z); scene.add(this.strip);
    this.tag = textSprite(label, '#0b1020', 64, color); this.tag.scale.setScalar(0.2); scene.add(this.tag);
    this.reset();
  }
  reset() {
    if (this.world) this.world.free();
    this.world = makeWorld(R); this.robot = makeRobot(R, this.world, 0); this.ctrl = decode(this.genome); this.step = 0; this.done = false;
    const fp = this.fp; fp.age.fill(99); fp.last = [null, null, null, null];
    const m = new THREE.Matrix4().makeTranslation(0, -5, 0); for (let i = 0; i < FP_N; i++) fp.im.setMatrixAt(i, m); fp.im.instanceMatrix.needsUpdate = true;
    this.sync();
  }
  setGenome(genome, label) {
    this.genome = genome; this.labelText = label;
    scene.remove(this.tag); this.tag = textSprite(label, '#0b1020', 64, this.color); this.tag.scale.setScalar(0.2); scene.add(this.tag);
  }
  tick() {
    if (this.step >= EPISODE_STEPS) { this.done = true; return; }
    control(this.robot, this.ctrl, this.step * DT);
    this.world.step(); this.step++;
    this.footprints();
  }
  shove(z) { this.robot.torso.applyImpulse({ x: 0, y: 2, z }, true); }
  footprints() {
    const fp = this.fp, m = new THREE.Matrix4();
    this.robot.shins.forEach((sh, i) => {
      const p = sh.translation(), q = sh.rotation();
      // foot = shin centre + rotated (0,-0.135,0)
      const v = new THREE.Vector3(0, -0.135, 0).applyQuaternion(new THREE.Quaternion(q.x, q.y, q.z, q.w));
      const fx = p.x + v.x, fy = p.y + v.y, fz = p.z + v.z + this.z;
      if (fy < 0.05) {
        const l = fp.last[i];
        if (!l || Math.hypot(l[0] - fx, l[1] - fz) > 0.09) {
          const k = fp.n++ % FP_N; m.makeTranslation(fx, 0.004 + (k % 7) * 0.0002, fz); fp.im.setMatrixAt(k, m); fp.age[k] = 0; fp.last[i] = [fx, fz];
          fp.im.instanceMatrix.needsUpdate = true;
        }
      }
    });
  }
  fade(dt) {
    const fp = this.fp, c = new THREE.Color();
    for (let k = 0; k < FP_N; k++) { fp.age[k] += dt; const a = Math.max(0, 1 - fp.age[k] / 9); c.copy(fp.c).multiplyScalar(0.25 + 0.75 * a); fp.im.setColorAt(k, c); }
    fp.im.instanceColor.needsUpdate = true;
  }
  sync() {
    const set = (obj, b, zAdd = this.z) => { const p = b.translation(), q = b.rotation(); obj.position.set(p.x, p.y, p.z + zAdd); obj.quaternion.set(q.x, q.y, q.z, q.w); };
    set(this.vis.torso, this.robot.torso);
    this.robot.thighs.forEach((b, i) => set(this.vis.thighs[i], b));
    this.robot.shins.forEach((b, i) => set(this.vis.shins[i], b));
    const p = this.robot.torso.translation();
    this.tag.position.set(p.x, Math.max(p.y, 0.2) + 0.42 + (this.lift || 0), this.z);
    this.tag.quaternion.copy(camera.quaternion);
    this.tag.scale.setScalar(Math.min(0.24, Math.max(0.09, 0.034 * camera.position.distanceTo(this.tag.position))));
    // joint glow pulses with motor effort (angular speed of shins)
    const w = this.robot.shins.reduce((a, b) => { const v = b.angvel(); return a + Math.abs(v.z); }, 0);
    this.vis.glow.emissiveIntensity = 1.2 + Math.min(4, w * 0.25);
  }
  get x() { return this.robot.torso.translation().x; }
  dispose() {
    this.world.free(); scene.remove(this.vis.g, this.fp.im, this.strip, this.tag);
  }
}

// ---------- label declutter: lift a tag until its screen box clears the nearer tags ----------
const _v = new THREE.Vector3(), _r = new THREE.Vector3(), _u = new THREE.Vector3();
function tagRect(tag, lift) {
  const g = tag.geometry.parameters, s = tag.scale.x;
  _v.copy(tag.position); _v.y += lift; const c = _v.clone().project(camera);
  _r.setFromMatrixColumn(camera.matrixWorld, 0).multiplyScalar(g.width * s / 2).add(_v).project(camera);
  _u.setFromMatrixColumn(camera.matrixWorld, 1).multiplyScalar(g.height * s / 2).add(_v).project(camera);
  const hw = Math.abs(_r.x - c.x) * 1.08, hh = Math.abs(_u.y - c.y) * 1.12;
  return [c.x - hw, c.y - hh, c.x + hw, c.y + hh];
}
function declutterTags(dt) {
  camera.updateMatrixWorld();
  const lanes = [...state.lanes].sort((a, b) => camera.position.distanceToSquared(a.tag.position) - camera.position.distanceToSquared(b.tag.position));
  const placed = [], k = 1 - Math.exp(-dt * 8);
  for (const l of lanes) {
    const base = l.lift || 0; let want = 0, rect;
    for (let i = 0; i < 40; i++) {
      rect = tagRect(l.tag, want - base);
      if (!placed.some(q => rect[0] < q[2] && rect[2] > q[0] && rect[1] < q[3] && rect[3] > q[1])) break;
      want += 0.04;
    }
    placed.push(tagRect(l.tag, want - base));
    l.lift = base + (want - base) * (dt ? k : 1);
  }
}

// ---------- HUD ----------
const $ = s => document.querySelector(s);
const chart = $('#chart'), cg = chart.getContext('2d');
function drawChart(gens, marks = [], live = false) {
  const W = chart.width = chart.clientWidth * devicePixelRatio, H = chart.height = chart.clientHeight * devicePixelRatio;
  cg.clearRect(0, 0, W, H);
  if (!gens.length) return;
  const pad = 14 * devicePixelRatio, maxG = Math.max(live ? 60 : 1, gens.length - 1), lo = -2, hi = Math.max(5, ...gens.map(g => g.best)) + 0.3;
  const X = g => pad + (g / maxG) * (W - 2 * pad), Y = v => H - pad - ((v - lo) / (hi - lo)) * (H - 2 * pad);
  cg.strokeStyle = 'rgba(160,180,240,0.18)'; cg.lineWidth = 1 * devicePixelRatio;
  for (let v = 0; v <= hi; v += 1) { cg.beginPath(); cg.moveTo(pad, Y(v)); cg.lineTo(W - pad, Y(v)); cg.stroke(); }
  const line = (key, col, w) => { cg.strokeStyle = col; cg.lineWidth = w * devicePixelRatio; cg.beginPath(); gens.forEach((g, i) => (i ? cg.lineTo : cg.moveTo).call(cg, X(g.gen), Y(g[key]))); cg.stroke(); };
  line('avg', 'rgba(160,180,240,0.55)', 1.5);
  line('best', '#ffd166', 2.5);
  for (const [g, col] of marks) { if (!gens[g]) continue; cg.fillStyle = col; cg.beginPath(); cg.arc(X(g), Y(gens[g].best), 4.5 * devicePixelRatio, 0, 7); cg.fill(); }
  cg.fillStyle = '#9fb3ec'; cg.font = `${11 * devicePixelRatio}px system-ui`;
  cg.fillText('metres walked in 10 s', pad, pad + 2 * devicePixelRatio);
  cg.textAlign = 'right'; cg.fillText(`generation ${gens.length - 1}`, W - pad, H - 3 * devicePixelRatio); cg.textAlign = 'left';
}
let captionT = 0;
function caption(text) { const el = $('#caption'); el.textContent = text; el.classList.toggle('on', !!text); captionT = 0; }

// ---------- modes ----------
let training = null; // pre-trained log
let parade = [];
function clearLanes() { state.lanes.forEach(l => l.dispose()); state.lanes = []; }

function startParade() {
  state.mode = 'parade'; stopLive(); clearLanes();
  const G = training.gens, last = G.length - 1;
  const picks = [0, Math.round(last * 0.06), Math.round(last * 0.15), Math.round(last * 0.35), Math.round(last * 0.65), last];
  parade = picks;
  picks.forEach((g, i) => state.lanes.push(new Lane(i, G[g].genome, `GEN ${g}`, COLORS[i])));
  buildMarkers(picks.length); state.episodeT = 0; story = 0;
  drawChart(G, picks.map((g, i) => [g, COLORS[i]]));
  setButtons();
}

// live training in a worker
let worker = null, liveGens = [];
function startLive() {
  state.mode = 'live'; clearLanes(); stopLive();
  liveGens = [];
  const seed = (Math.random() * 1e9) | 0;
  worker = new Worker('worker.js');
  worker.onmessage = e => {
    const d = e.data;
    if (d.type === 'progress') $('#progress').style.width = (100 * d.i / d.n) + '%';
    if (d.type === 'gen') {
      liveGens.push(d.rec); drawChart(liveGens, [[0, COLORS[0]], [liveGens.length - 1, COLORS[4]]], true);
      $('#gen').textContent = `Generation ${d.rec.gen}: best walked ${d.rec.dist.toFixed(2)} m`;
      state.training = { gen: d.rec.gen, best: d.rec.best };
      if (liveGens.length === 1) {
        state.lanes.push(new Lane(0, d.rec.genome, 'GEN 0', COLORS[0]));
        state.lanes.push(new Lane(1, d.rec.genome, 'BEST gen 0', COLORS[4]));
        buildMarkers(2); state.episodeT = 0;
      }
    }
  };
  worker.postMessage({ type: 'start', seed });
  $('#gen').textContent = 'Generation 0: trying 48 random brains...';
  caption('Training from scratch, live, in your browser. 48 brains per generation, the best 10 become parents.');
  buildMarkers(2); setButtons();
}
function stopLive() { if (worker) { worker.terminate(); worker = null; } $('#progress').style.width = '0%'; }

function episodeEnd() {
  if (state.mode === 'live' && liveGens.length) {
    const b = liveGens[liveGens.length - 1];
    state.lanes[1].setGenome(b.genome, `BEST gen ${b.gen}`);
  }
  state.lanes.forEach(l => l.reset()); state.episodeT = 0; story = 0;
}

function setButtons() {
  document.querySelectorAll('[data-mode]').forEach(b => b.classList.toggle('on', b.dataset.mode === state.mode));
  $('#gen').style.display = state.mode === 'live' ? '' : 'none';
}
document.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => (b.dataset.mode === 'parade' ? startParade() : startLive()));
$('#shove').onclick = () => { state.lanes.forEach(l => l.shove(Math.random() < 0.5 ? -9 : 9)); caption('Shove! They never trained for pushes, but the evolved gait stumbles and keeps going.'); };
$('#replay').onclick = () => episodeEnd();
addEventListener('keydown', e => { if (e.key === ' ') { e.preventDefault(); $('#shove').click(); } if (e.key === 'r') episodeEnd(); });

// parade story captions, timed on the sim clock
let story = 0;
function storyTick(t) {
  if (state.mode !== 'parade' || !training) return;
  const last = training.gens.length - 1, L = training.gens[last];
  const beats = [
    [0.2, `Generation 0 is a random brain: ${NPARAM} numbers driving 8 motors.`],
    [3.4, `Each generation tries 48 brains for 10 seconds. The 10 that go furthest become parents.`],
    [6.8, `Generation ${last}: ${L.dist.toFixed(1)} m in 10 s. Nobody wrote this gait. It evolved.`],
  ];
  while (story < beats.length && t >= beats[story][0]) caption(beats[story++][1]);
}

// ---------- camera ----------
const camPos = new THREE.Vector3(-2, 2, 6), camLook = new THREE.Vector3();
let camMode = +(Q.get('cam') || 0);
$('#cam').onclick = () => { camMode = (camMode + 1) % 3; };
function updateCamera(dt, snap = false) {
  if (!state.lanes.length) { camera.position.set(-1.5, 1.6, 4); camera.lookAt(1, 0.3, 0.5); return; }
  const xs = state.lanes.map(l => l.x), lead = Math.max(...xs), mid = (state.lanes.length - 1) * LANE_GAP / 2;
  const span = state.lanes.length * LANE_GAP;
  const fx = Math.max(0.5, lead * 0.72);
  let p, l;
  // 0: front three-quarter so the Meshy visor faces the viewer; 1: chase view from behind; 2: top
  if (camMode === 0) {
    const lo = Math.min(...xs), hi = Math.max(0.5, lead), sp = Math.max(0, hi - lo);
    p = new THREE.Vector3(hi + 4.4 + sp * 0.1, 3.4 + span * 0.3 + sp * 0.26, mid + 1.8 + span * 0.55 + sp * 0.38); l = new THREE.Vector3((hi + lo) / 2 + 0.6 + Math.min(0.6, sp * 0.08), 0.0, mid + 0.5 + Math.min(1.2, sp * 0.15));
  }
  else if (camMode === 1) { p = new THREE.Vector3(fx - 2.4, 2.4 + span * 0.32, mid + 2.2 + span * 0.62); l = new THREE.Vector3(fx + 0.5, 0.1, mid - 0.2); }
  else { p = new THREE.Vector3(fx - 0.3, 3.2 + span * 0.5, mid + 0.6); l = new THREE.Vector3(fx + 0.6, 0, mid); }
  if (camera.aspect < 1) { const d = p.clone().sub(l); p = l.clone().add(d.multiplyScalar(1.7)); }
  const k = snap ? 1 : 1 - Math.exp(-dt * 2.2);
  camPos.lerp(p, k); camLook.lerp(l, k);
  camera.position.copy(camPos); camera.lookAt(camLook);
  sun.position.set(camLook.x - 3, 7, camLook.z + 5); sun.target.position.copy(camLook);
  rim.position.set(camLook.x + 4, 2, camLook.z - 5); rim.target.position.copy(camLook);
}

function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false); camera.aspect = w / h;
  camera.fov = w / h < 1 ? 55 : 38; camera.updateProjectionMatrix();
}
addEventListener('resize', resize);

// ---------- loop ----------
const SHOVE_AT = +(Q.get('shove') || 0); let shoved = false;
let acc = 0, lastT = performance.now(), fpsT = 0, fpsN = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - lastT) / 1000); lastT = now;
  acc += dt;
  let n = 0;
  while (acc >= DT && n < 4) {
    state.lanes.forEach(l => l.tick()); acc -= DT; n++;
    state.episodeT += DT;
    storyTick(state.episodeT);
  }
  if (n === 4) acc = 0;
  if (SHOVE_AT && !shoved && state.episodeT > SHOVE_AT) { shoved = true; $('#shove').click(); }
  if (state.lanes.length && state.episodeT > EPISODE_STEPS * DT + 2.5) { shoved = false; episodeEnd(); }
  state.lanes.forEach(l => { l.sync(); l.fade(dt); });
  updateCamera(dt);
  declutterTags(dt);
  renderer.render(scene, camera);
  captionT += dt; if (captionT > 6) $('#caption').classList.remove('on');
  fpsN++; fpsT += dt; if (fpsT > 1) { state.fps = fpsN / fpsT; fpsN = 0; fpsT = 0; }
  state.frames++;
  if (state.lanes.length) $('#lead').textContent = Math.max(...state.lanes.map(l => l.x)).toFixed(2) + ' m';
  $('#clock').textContent = Math.min(10, state.episodeT).toFixed(1) + ' s';
}

async function boot() {
  resize();
  if (!HUD) document.body.classList.add('nohud');
  await R.init();
  const [tj] = await Promise.all([fetch('training.json').then(r => r.json()), loadMeshy()]);
  training = tj;
  $('#modelnote').textContent = state.model === 'meshy' ? 'Body: made with Meshy (CC BY 4.0)' : 'Body: placeholder';
  if (Q.get('mode') === 'live') startLive(); else startParade();
  updateCamera(0, true);
  state.ready = true;
  document.body.classList.add('ready');
  requestAnimationFrame(frame);
}
boot().catch(e => { console.error(e); $('#caption').textContent = 'Could not start: ' + e.message; $('#caption').classList.add('on'); });
