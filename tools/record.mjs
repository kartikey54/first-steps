// Record takes at 1920x1080 with the real GPU. node tools/record.mjs '[["name","url",ms],...]' outdir
import { chromium } from '/Users/zach/tools-pw/node_modules/playwright/index.mjs';
const segs = JSON.parse(process.argv[2]), out = process.argv[3] || 'video/rec';
const b = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
for (const [name, url, ms] of segs) {
  const ctx = await b.newContext({ viewport: { width: 1920, height: 1080 }, recordVideo: { dir: out + '/' + name, size: { width: 1920, height: 1080 } } });
  const pg = await ctx.newPage();
  const tS = Date.now();
  await pg.goto(url);
  await pg.waitForFunction(() => window.__fs && window.__fs.ready, null, { timeout: 30000 });
  const t0 = Date.now();
  await pg.waitForTimeout(ms);
  console.log(name, 'fps', await pg.evaluate(() => __fs.fps.toFixed(1)), 'model', await pg.evaluate(() => __fs.model), 'skip', ((t0 - tS) / 1000).toFixed(2));
  await ctx.close();
}
await b.close();
