// Headless check: loads the page, waits for ready, reports fps, errors, robot positions, and takes shots.
import { chromium } from '/Users/zach/tools-pw/node_modules/playwright/index.mjs';
const url = process.argv[2] || 'http://localhost:8791/';
const waits = (process.argv[3] || '3000,9000').split(',').map(Number);
const b = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const pg = await b.newPage({ viewport: { width: 1600, height: 900 } });
const errs = [];
pg.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errs.push(m.type() + ': ' + m.text()); });
pg.on('pageerror', e => errs.push('pageerror: ' + e.message));
await pg.goto(url);
await pg.waitForFunction(() => window.__fs && window.__fs.ready, null, { timeout: 30000 });
let t = 0;
for (const [i, w] of waits.entries()) {
  await pg.waitForTimeout(w - t); t = w;
  await pg.screenshot({ path: `shots/check-${i}.png` });
  const s = await pg.evaluate(() => ({ mode: __fs.mode, fps: __fs.fps.toFixed(1), model: __fs.model, t: __fs.episodeT.toFixed(1), xs: __fs.lanes.map(l => l.x.toFixed(2)), training: __fs.training }));
  console.log(JSON.stringify(s));
}
console.log('errors', errs.slice(0, 10));
await b.close();
