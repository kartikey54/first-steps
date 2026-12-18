// node tools/card.mjs out.png triptych|end
import { chromium } from '/Users/zach/tools-pw/node_modules/playwright/index.mjs';
import fs from 'node:fs';
const [,, out, kind] = process.argv;
const b64 = p => `data:image/png;base64,${fs.readFileSync(p).toString('base64')}`;
const font = `<link href="https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@400;600;700&display=swap" rel="stylesheet">`;
const base = `margin:0;width:1920px;height:1080px;background:radial-gradient(ellipse at 50% 40%,#18224a,#0b1020 70%);font-family:'Space Grotesk',system-ui;color:#e8eeff;display:flex;flex-direction:column;align-items:center;justify-content:center;overflow:hidden`;
let html;
if (kind === 'triptych') {
  const M = '/Users/zach/income-2027/hackathons/z-axis/meshy/';
  const panels = [[M + 'robot-concept.png', '1. Concept', 'Meshy image generation'], [M + 'robot-meshy-viewer.png', '2. Mesh', 'Meshy image to 3D (Meshy 6 Lite)'], ['shots/robot-insim.png', '3. In the sim', 'fitted to the physics torso, painted in its concept colours']];
  html = `<html><head>${font}</head><body style="${base}"><div style="font-size:60px;font-weight:700;margin-bottom:50px">The body is <span style="color:#ffd166">made with Meshy</span></div><div style="display:flex;gap:28px">${panels.map(([p, t, s]) => `<div style="width:500px;text-align:center"><div style="width:500px;height:500px;border-radius:18px;overflow:hidden;background:#0e1530;border:1px solid rgba(150,175,240,.25);display:flex;align-items:center;justify-content:center"><img src="${b64(p)}" style="width:100%;height:100%;object-fit:cover"></div><div style="font-size:38px;font-weight:700;margin-top:22px">${t}</div><div style="font-size:26px;color:#8fa2d6;margin-top:6px">${s}</div></div>`).join('<div style="align-self:center;font-size:60px;color:#ffd166;margin-top:-90px">&rarr;</div>')}</div></body></html>`;
} else if (kind === 'cover') {
  html = `<html><head>${font}</head><body style="margin:0;width:1920px;height:1080px;overflow:hidden;font-family:'Space Grotesk';color:#e8eeff;background:url(${b64('shots/cover-raw.png')}) center/cover"><div style="position:absolute;left:70px;top:60px"><div style="font-size:120px;font-weight:700;letter-spacing:.04em;text-shadow:0 6px 30px rgba(0,0,0,.6)">FIRST <span style="color:#ffd166">STEPS</span></div><div style="font-size:46px;color:#c9d4f5;margin-top:4px;text-shadow:0 4px 20px rgba(0,0,0,.7)">A Meshy-made robot learns to walk in a physics sim</div></div><div style="position:absolute;right:70px;bottom:60px;font-size:36px;color:#8fa2d6">generation 0 &rarr; 149, live in your browser</div></body></html>`;
} else {
  html = `<html><head>${font}</head><body style="${base}"><div style="font-size:150px;font-weight:700;letter-spacing:.04em">FIRST <span style="color:#ffd166">STEPS</span></div><div style="font-size:44px;color:#8fa2d6;margin-top:18px">A robot learns to walk, live in your browser</div><div style="font-size:40px;margin-top:60px">kartikey54.github.io/first-steps</div></body></html>`;
}
const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1920, height: 1080 } });
await p.setContent(html); await p.waitForTimeout(1500); await p.screenshot({ path: out }); await b.close();
