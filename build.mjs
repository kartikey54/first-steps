import * as esbuild from 'esbuild';
import fs from 'fs';
fs.mkdirSync('docs', { recursive: true });
await esbuild.build({ entryPoints: { main: 'src/main.js', worker: 'src/worker.js' }, bundle: true, minify: true, format: "esm", outdir: 'docs', target: 'es2022', logLevel: 'warning' });
for (const f of fs.readdirSync('public', { recursive: true })) { const s = 'public/' + f; if (fs.statSync(s).isFile()) { fs.mkdirSync('docs/' + f.split('/').slice(0, -1).join('/'), { recursive: true }); fs.copyFileSync(s, 'docs/' + f); } }
console.log('built', fs.readdirSync('docs'));
