import R from '@dimforge/rapier3d-compat';
import { makeWorld, makeRobot, decode, control, DT } from '/Users/zach/income-2027/hackathons/z-axis/robot/src/sim.js';
import fs from 'fs';
await R.init();
const T = JSON.parse(fs.readFileSync(process.argv[2]));
for (const g of [0, 9, 22, 52, 97, 149]) {
  const w = makeWorld(R), r = makeRobot(R, w), c = decode(T.gens[g].genome);
  for (let s = 0; s < 600; s++) { control(r, c, s * DT); w.step(); }
  const p = r.torso.translation(); console.log(g, p.x.toFixed(2), p.z.toFixed(2), 'freq', c.freq.toFixed(2));
}
