import { chromium } from '/Users/zach/tools-pw/node_modules/playwright/index.mjs';
const b = await chromium.launch();
const pg = await b.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
await pg.goto('http://localhost:8791/'); await pg.waitForFunction(() => window.__fs && window.__fs.ready, null, { timeout: 30000 });
await pg.waitForTimeout(6000); await pg.screenshot({ path: '/Users/zach/income-2027/hackathons/z-axis/robot/shots/mobile.png' });
console.log(await pg.evaluate(() => __fs.fps)); await b.close();
