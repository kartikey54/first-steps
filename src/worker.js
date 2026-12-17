import R from '@dimforge/rapier3d-compat';
import { makeTrainer } from './sim.js';
let running = false;
onmessage = async e => {
  if (e.data.type !== 'start' || running) return;
  running = true;
  await R.init();
  const tr = makeTrainer(R, { seed: e.data.seed });
  for (let g = 0; g < 400; g++) {
    const rec = tr.step((i, n) => { if (i % 4 === 0) postMessage({ type: 'progress', i, n }); });
    postMessage({ type: 'gen', rec });
    await new Promise(r => setTimeout(r, 0));
  }
};
