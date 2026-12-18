// Side render of the parade at a given time, close camera: node tools/side.mjs out.png ms cam
import { chromium } from '/Users/zach/tools-pw/node_modules/playwright/index.mjs';
const [,, out, ms = 3000, cam = 1, q = ''] = process.argv;
const b = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const pg = await b.newPage({ viewport: { width: 1600, height: 900 } });
await pg.goto(`http://localhost:8791/?cam=${cam}${q}`); await pg.waitForFunction(() => window.__fs && window.__fs.ready);
await pg.waitForTimeout(+ms); await pg.screenshot({ path: out }); await b.close();
