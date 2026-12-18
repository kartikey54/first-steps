// Fit a Meshy 6 Lite GLB to the physics torso of First Steps and paint it from its own side-view concept.
// node tools/bake-robot.mjs in.glb concept.png out.glb [--len 0.82] [--tris 14000] [--flip]
// Model space after Meshy image-to-3D: image x -> model x, image y -> model y. The concept is a side view facing right,
// so model +x is the robot's front. We project the concept along z onto both flanks (it is symmetric).
import { createRequire } from 'module';
const require = createRequire('/Users/zach/income-2027/hackathons/z-axis/tools/package.json');
const { NodeIO } = require('@gltf-transform/core');
const { ALL_EXTENSIONS } = require('@gltf-transform/extensions');
const { weld, simplify, normals, dedup, prune, getBounds, transformMesh, meshopt } = require('@gltf-transform/functions');
const { MeshoptSimplifier, MeshoptEncoder } = require('meshoptimizer');
const sharp = require('sharp');
const [,, inp, img, out, ...rest] = process.argv;
const opt = (k, d) => { const i = rest.indexOf(k); return i >= 0 ? rest[i + 1] : d; };
const LEN = +opt('--len', 0.82), TRIS = +opt('--tris', 14000), FLIP = rest.includes('--flip');
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
const doc = await io.read(inp);
await MeshoptSimplifier.ready; await MeshoptEncoder.ready;
const root = doc.getRoot();
// flatten: merge all primitives' world transforms into vertices (Meshy exports one mesh, one node)
const prims = root.listMeshes().flatMap(m => m.listPrimitives());
const tris = () => root.listMeshes().flatMap(m => m.listPrimitives()).reduce((a, p) => a + p.getIndices().getCount() / 3, 0);
const t0 = tris();
await doc.transform(weld(), simplify({ simplifier: MeshoptSimplifier, ratio: Math.min(1, TRIS / t0), error: 0.01 }), dedup(), prune());
const scene = root.listScenes()[0];
const b = getBounds(scene);
const size = b.max.map((v, i) => v - b.min[i]);
console.log('tris', t0, '->', tris(), 'size', size.map(v => v.toFixed(3)).join(' '));
// concept image bbox of the subject
const { data, info } = await sharp(img).removeAlpha().raw().toBuffer({ resolveWithObject: true });
const W = info.width, H = info.height;
const px = (x, y) => { x = Math.max(0, Math.min(W - 1, Math.round(x))); y = Math.max(0, Math.min(H - 1, Math.round(y))); const i = (y * W + x) * 3; return [data[i], data[i + 1], data[i + 2]]; };
const bg = px(4, 4), dif = c => Math.abs(c[0] - bg[0]) + Math.abs(c[1] - bg[1]) + Math.abs(c[2] - bg[2]);
let x0 = W, x1 = 0, y0 = H, y1 = 0;
for (let y = 0; y < H; y += 2) for (let x = 0; x < W; x += 2) if (dif(px(x, y)) > 90) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
if (opt('--bbox')) [x0, x1, y0, y1] = opt('--bbox').split(',').map(Number);
console.log('concept subject bbox', x0, x1, y0, y1);
const k = LEN / size[0], cx = (b.max[0] + b.min[0]) / 2, cz = (b.max[2] + b.min[2]) / 2, ybot = b.min[1];
const Y_BOTTOM = -0.1; // shell bottom relative to torso centre
const lin = c => Math.pow(c / 255, 2.2);
for (const node of scene.listChildren()) { node.setTranslation([0, 0, 0]).setRotation([0, 0, 0, 1]).setScale([1, 1, 1]); }
for (const p of root.listMeshes().flatMap(m => m.listPrimitives())) {
  const P = p.getAttribute('POSITION'), n = P.getCount(), v = [0, 0, 0];
  const col = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    P.getElement(i, v);
    const u = (v[0] - b.min[0]) / size[0], w = (b.max[1] - v[1]) / size[1];
    let c;
    if (rest.includes('--rules')) {
      // Paint the Meshy shell with the concept's own palette by region (the concept is a 3/4 view, so projection smears)
      const U = FLIP ? 1 - u : u, H = 1 - w, zc = (v[2] - cz) / (size[2] / 2);
      const eye = U > 0.88 && Math.hypot(zc / 0.28, (H - 0.5) / 0.14) < 1;
      if (H < 0.2) c = [58, 62, 70];
      else if (eye) c = [40, 235, 230];
      else if (U > 0.8 && H > 0.3 && H < 0.86 && Math.abs(zc) < 0.72) c = [18, 26, 34];
      else if ((U > 0.27 && U < 0.41) || (U > 0.56 && U < 0.67) || (U > 0.93 && H < 0.34)) c = [242, 138, 28];
      else c = [238, 238, 232];
    } else {
      c = px(x0 + u * (x1 - x0), y0 + w * (y1 - y0));
      if (dif(c) < 30) c = [200, 205, 215]; // silhouette miss: neutral panel grey
    }
    col.set([lin(c[0]), lin(c[1]), lin(c[2]), 1], i * 4);
    // fit: centre x/z, bottom at Y_BOTTOM, scale to LEN, optional 180 deg flip
    let x = (v[0] - cx) * k, y = (v[1] - ybot) * k + Y_BOTTOM, z = (v[2] - cz) * k;
    if (FLIP) { x = -x; z = -z; }
    P.setElement(i, [x, y, z]);
  }
  const C = doc.createAccessor().setType('VEC4').setArray(col).setBuffer(root.listBuffers()[0]);
  p.setAttribute('COLOR_0', C);
  const m = doc.createMaterial('meshy-shell').setBaseColorFactor([1, 1, 1, 1]).setRoughnessFactor(0.42).setMetallicFactor(0.15);
  p.setMaterial(m);
}
await doc.transform(normals({ overwrite: true }), prune(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
await io.write(out, doc);
const b2 = getBounds(scene);
console.log('out bounds', b2.min.map(v => v.toFixed(3)).join(' '), '|', b2.max.map(v => v.toFixed(3)).join(' '));
