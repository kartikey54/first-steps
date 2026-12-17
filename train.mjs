import R from '@dimforge/rapier3d-compat';
import { makeTrainer, evaluate } from './src/sim.js';
import fs from 'fs';
await R.init();
const gens = +(process.argv[2] || 60), seed = +(process.argv[3] || 7);
const tr = makeTrainer(R, { seed });
const log = [];
const t0 = Date.now();
for (let i = 0; i < gens; i++) {
  const rec = tr.step();
  // check determinism of replay
  const re = evaluate(R, rec.genome);
  log.push(rec);
  console.log(rec.gen, 'best', rec.best.toFixed(2), 'dist', rec.dist.toFixed(2), 'avg', rec.avg.toFixed(2), 'replay', re.fit.toFixed(2), rec.fallen ? 'FELL' : '', ((Date.now() - t0) / 1000).toFixed(1) + 's');
}
fs.writeFileSync(process.argv[4] || 'public/training.json', JSON.stringify({ seed, gens: log.map(({ gen, best, avg, dist, genome }) => ({ gen, best: +best.toFixed(3), avg: +avg.toFixed(3), dist: +dist.toFixed(3), genome })) }));
