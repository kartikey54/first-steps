import R from '@dimforge/rapier3d-compat';
import { makeWorld, makeRobot, decode, control, DT } from '../src/sim.js';
import fs from 'fs';
await R.init();
const T = JSON.parse(fs.readFileSync('public/training.json'));
for (const imp of [5, 7, 10]) for (const g of [0, 9, 22, 52, 97, 149]) {
  const w = makeWorld(R), r = makeRobot(R, w), c = decode(T.gens[g].genome);
  let fell = false;
  for (let s = 0; s < 600; s++) { if (s === 300) r.torso.applyImpulse({ x: 0, y: 2, z: imp }, true); control(r, c, s * DT); w.step(); const q = r.torso.rotation(); if (1 - 2 * (q.x * q.x + q.z * q.z) < 0.2) fell = true; }
  console.log('imp', imp, 'gen', g, fell ? 'FELL' : 'ok', r.torso.translation().x.toFixed(2));
}
