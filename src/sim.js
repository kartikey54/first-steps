// Shared physics + controller for "First Steps". Runs in Node (offline training) and the browser (replay + live training).
// Deterministic: same Rapier build + same genome => same motion.
export const DT = 1 / 60;
export const EPISODE_STEPS = 600; // 10 s
export const NJ = 8; // 4 hips + 4 knees
export const NPARAM = 1 + NJ * 4; // freq + per joint: offset, amplitude, phase, pitch feedback

const TORSO = { hx: 0.34, hy: 0.075, hz: 0.19 };
const THIGH = { h: 0.1, r: 0.042 };
const SHIN = { h: 0.1, r: 0.036 };
const SEG = 0.14; // anchor distance from segment centre
export const LEGS = [ // x (forward), z (side)
  [0.27, 0.25], [0.27, -0.25], [-0.27, 0.25], [-0.27, -0.25],
];
export const START_Y = 0.66;

const GROUND = 0x0001, ROBOT = 0x0002;
const groups = (member, filter) => (member << 16) | filter;

export function decode(g) {
  // map raw genome (unbounded) to controller values
  const t = Math.tanh;
  const c = { freq: 1.6 + 1.2 * t(g[0]), j: [] };
  for (let j = 0; j < NJ; j++) {
    const b = 1 + j * 4, knee = j >= 4;
    c.j.push({
      off: (knee ? 0.7 : 0.5) * t(g[b]),
      amp: 0.45 * (1 + t(g[b + 1])),
      ph: Math.PI * t(g[b + 2]) * 1.0,
      kp: 1.5 * t(g[b + 3]),
    });
  }
  return c;
}

export function makeWorld(R) {
  const world = new R.World({ x: 0, y: -9.81, z: 0 });
  world.timestep = DT;
  const gb = world.createRigidBody(R.RigidBodyDesc.fixed());
  world.createCollider(R.ColliderDesc.cuboid(200, 0.1, 200).setTranslation(0, -0.1, 0).setFriction(1.0)
    .setCollisionGroups(groups(GROUND, 0xffff)), gb);
  return world;
}

export function makeRobot(R, world, zOff = 0) {
  const robotGroups = groups(ROBOT, GROUND);
  const torso = world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(0, START_Y, zOff).setCanSleep(false));
  world.createCollider(R.ColliderDesc.cuboid(TORSO.hx, TORSO.hy, TORSO.hz).setDensity(400).setFriction(0.6).setCollisionGroups(robotGroups), torso);
  const parts = [], joints = [];
  const hipY = START_Y - TORSO.hy;
  const mk = (x, y, z, seg) => {
    const b = world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(x, y, z + zOff).setCanSleep(false));
    world.createCollider(R.ColliderDesc.capsule(seg.h, seg.r).setDensity(900).setFriction(1.1).setCollisionGroups(robotGroups), b);
    return b;
  };
  const thighs = [], shins = [];
  for (const [x, z] of LEGS) {
    const th = mk(x, hipY - SEG, z, THIGH);
    const sh = mk(x, hipY - 2 * SEG - SEG, z, SHIN);
    thighs.push(th); shins.push(sh);
  }
  const axis = { x: 0, y: 0, z: 1 };
  const addJ = (a, b, anchorA, anchorB, lo, hi) => {
    const d = R.JointData.revolute(anchorA, anchorB, axis);
    d.limitsEnabled = true; d.limits = [lo, hi];
    const j = world.createImpulseJoint(d, a, b, true);
    j.configureMotorModel?.(R.MotorModel.ForceBased);
    joints.push(j);
  };
  LEGS.forEach(([x, z], i) => addJ(torso, thighs[i], { x, y: -TORSO.hy, z }, { x: 0, y: SEG, z: 0 }, -1.3, 1.3));
  LEGS.forEach((_, i) => addJ(thighs[i], shins[i], { x: 0, y: -SEG, z: 0 }, { x: 0, y: SEG, z: 0 }, -1.6, 1.6));
  parts.push(...thighs, ...shins);
  return { torso, thighs, shins, joints, zOff };
}

// pitch of torso about z (forward tilt) and up-vector y component
function torsoState(torso) {
  const q = torso.rotation();
  // forward axis (1,0,0) rotated
  const fx = 1 - 2 * (q.y * q.y + q.z * q.z), fy = 2 * (q.x * q.y + q.w * q.z);
  const upY = 1 - 2 * (q.x * q.x + q.z * q.z);
  const sy = 2 * (q.y * q.z - q.w * q.x);
  return { pitch: Math.atan2(fy, fx), roll: Math.asin(Math.max(-1, Math.min(1, sy))), upY };
}

export const STIFF = 60, DAMP = 4;

export function control(robot, ctrl, t) {
  const { pitch } = torsoState(robot.torso);
  const w = 2 * Math.PI * ctrl.freq * t;
  for (let j = 0; j < NJ; j++) {
    const c = ctrl.j[j];
    const target = c.off + c.amp * Math.sin(w + c.ph) + c.kp * pitch;
    robot.joints[j].configureMotorPosition(target, STIFF, DAMP);
  }
}

// Evaluate a genome in a fresh world. Returns fitness and stats.
export function evaluate(R, genome, steps = EPISODE_STEPS) {
  const world = makeWorld(R);
  const robot = makeRobot(R, world);
  const ctrl = decode(genome);
  let fallen = false, lowT = 0, tilt = 0;
  for (let s = 0; s < steps; s++) {
    control(robot, ctrl, s * DT);
    world.step();
    if (s % 6 === 0) {
      const st = torsoState(robot.torso);
      const p = robot.torso.translation();
      if (p.y < 0.36) lowT++;
      tilt += Math.max(0, Math.abs(st.pitch) + Math.abs(st.roll) - 0.22);
      if (st.upY < 0.2) { fallen = true; break; }
    }
  }
  const p = robot.torso.translation();
  const dist = p.x;
  const fit = dist - 0.5 * Math.abs(p.z) - (fallen ? 1.5 : 0) - 0.02 * lowT - 0.04 * tilt;
  world.free();
  return { fit, dist, fallen };
}

// Seeded RNG
export function rng(seed) {
  let a = seed >>> 0;
  const u = () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const n = () => { const u1 = Math.max(u(), 1e-9), u2 = u(); return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2); };
  return { u, n };
}

// Cross-entropy method. step() runs one generation and returns its record.
export function makeTrainer(R, { seed = 7, pop = 48, elite = 10, sigma0 = 0.9 } = {}) {
  const r = rng(seed);
  const mean = new Array(NPARAM).fill(0);
  const sigma = new Array(NPARAM).fill(sigma0);
  let gen = 0;
  return {
    get gen() { return gen; },
    step(onEval) {
      const samples = [];
      for (let i = 0; i < pop; i++) {
        const g = mean.map((m, k) => m + sigma[k] * r.n());
        const e = evaluate(R, g);
        samples.push({ g, ...e });
        onEval?.(i, pop);
      }
      samples.sort((a, b) => b.fit - a.fit);
      const el = samples.slice(0, elite);
      // log-weighted mean
      const ws = el.map((_, i) => Math.log(elite + 0.5) - Math.log(i + 1));
      const W = ws.reduce((a, b) => a + b, 0);
      for (let k = 0; k < NPARAM; k++) {
        const m = el.reduce((a, s, i) => a + ws[i] * s.g[k], 0) / W;
        const v = el.reduce((a, s, i) => a + ws[i] * (s.g[k] - m) ** 2, 0) / W;
        mean[k] = m;
        sigma[k] = Math.max(0.04, Math.sqrt(v));
      }
      const best = samples[0];
      const avg = samples.reduce((a, s) => a + s.fit, 0) / pop;
      const rec = { gen, best: best.fit, dist: best.dist, avg, genome: best.g.slice(), fallen: best.fallen };
      gen++;
      return rec;
    },
  };
}
