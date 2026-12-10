#!/usr/bin/env node
// Builds the Infono web simulator (offline, no npm install needed beyond esbuild).
//   node simulator/web/build.mjs
// Outputs simulator/web/dist/: index.html, app.js, worklet.js, selftest-worker.js, infono.wasm,
// infono-simulator.inline.html (single self-contained file for the app WebView),
// and visualization/models/infono_concept.gltf.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const require = createRequire(import.meta.url);
let esbuild;
for (const p of [process.env.ESBUILD_PATH, 'esbuild', '/opt/npm-tools/node_modules/esbuild', path.join(root, 'node_modules/esbuild')]) {
  if (!p) continue;
  try { esbuild = require(p); break; } catch { /* try next */ }
}
if (!esbuild) { console.error('esbuild not found (npm i -D esbuild, or set ESBUILD_PATH)'); process.exit(1); }

const dist = path.join(here, 'dist');
fs.mkdirSync(dist, { recursive: true });
const wasmSrc = path.join(here, 'firmware/infono.wasm');
if (!fs.existsSync(wasmSrc)) { console.error('Missing simulator/web/firmware/infono.wasm — run platforms/wasm/build.sh'); process.exit(1); }
const common = { bundle: true, minify: true, target: ['es2020', 'chrome90', 'safari15', 'firefox100'], logLevel: 'warning', legalComments: 'none' };

const worklet = await esbuild.build({ ...common, entryPoints: [path.join(here, 'src/worklet.ts')], format: 'iife', write: false });
const workletJs = worklet.outputFiles[0].text;
const stw = await esbuild.build({ ...common, entryPoints: [path.join(here, 'src/selftest-worker.ts')], format: 'iife', write: false });
const stwJs = stw.outputFiles[0].text;
const app = await esbuild.build({ ...common, entryPoints: [path.join(here, 'src/main.ts')], format: 'iife', write: false });
const appJs = app.outputFiles[0].text;
const css = fs.readFileSync(path.join(here, 'src/styles.css'), 'utf8');
const wasm = fs.readFileSync(wasmSrc);

const html = (body) => `<!doctype html>
<html lang="en" data-theme="dark">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#000000">
<title>Infono Simulator</title>
<meta name="description" content="Interactive Infono headphone simulator running the real Infono firmware core in WebAssembly.">
<style>${css}</style>
</head>
<body>
${body}
</body>
</html>
`;
fs.writeFileSync(path.join(dist, 'worklet.js'), workletJs);
fs.writeFileSync(path.join(dist, 'selftest-worker.js'), stwJs);
fs.writeFileSync(path.join(dist, 'app.js'), appJs);
fs.copyFileSync(wasmSrc, path.join(dist, 'infono.wasm'));
fs.writeFileSync(path.join(dist, 'index.html'), html('<script src="app.js"></script>'));

// Single-file build: wasm (base64), worklet and self-test worker inlined.
const inlineApp = await esbuild.build({ ...common, entryPoints: [path.join(here, 'src/main.ts')], format: 'iife', write: false,
  define: { __WASM_INLINE__: JSON.stringify(wasm.toString('base64')), __WORKLET_INLINE__: JSON.stringify(workletJs) } });
const inlineJs = inlineApp.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const stwInline = `<script>window.__SELFTEST_WORKER__=${JSON.stringify(stwJs).replace(/<\/script/gi, '<\\/script')};</script>`;
fs.writeFileSync(path.join(dist, 'infono-simulator.inline.html'), html(`${stwInline}\n<script>${inlineJs}</script>`));

// Conceptual glTF export of the same procedural geometry.
const model = await esbuild.build({ ...common, minify: false, entryPoints: [path.join(here, 'src/render/model.ts')], format: 'esm', platform: 'node', write: false });
const tmp = path.join(dist, '.model.mjs');
fs.writeFileSync(tmp, model.outputFiles[0].text);
const { buildModel } = await import(pathToFileURL(tmp).href + `?t=${Date.now()}`);
fs.unlinkSync(tmp);
writeGltf(buildModel(), path.join(root, 'visualization/models/infono_concept.gltf'));

const kb = (f) => `${(fs.statSync(path.join(dist, f)).size / 1024).toFixed(0)} KB`;
console.log(`built simulator/web/dist: app.js ${kb('app.js')}, worklet.js ${kb('worklet.js')}, infono.wasm ${kb('infono.wasm')}, inline ${kb('infono-simulator.inline.html')}`);

function writeGltf(parts, out) {
  const mats = {
    body: [0.86, 0.86, 0.85, 1], fabric: [0.66, 0.66, 0.67, 1], metal: [0.55, 0.56, 0.6, 1], driver: [0.16, 0.16, 0.18, 1], pcb: [0.06, 0.24, 0.16, 1],
    chip: [0.1, 0.1, 0.11, 1], battery: [0.55, 0.52, 0.42, 1], copper: [0.85, 0.5, 0.25, 1],
  };
  const matNames = Object.keys(mats);
  const chunks = []; let offset = 0;
  const bufferViews = [], accessors = [], meshes = [], nodes = [];
  const push = (arr, target) => {
    const b = Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength);
    const pad = (4 - (b.length % 4)) % 4;
    chunks.push(b, Buffer.alloc(pad));
    bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: b.length, target });
    offset += b.length + pad;
    return bufferViews.length - 1;
  };
  for (const p of parts) {
    if (p.decal) continue;   // decals are canvas textures in the live renderer
    const pos = p.mesh.positions, n = pos.length / 3;
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < pos.length; i += 3) for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], pos[i + k] / 100); max[k] = Math.max(max[k], pos[i + k] / 100); }
    const posM = new Float32Array(pos.length); for (let i = 0; i < pos.length; i++) posM[i] = pos[i] / 100;   // cm -> m
    const pa = accessors.push({ bufferView: push(posM, 34962), componentType: 5126, count: n, type: 'VEC3', min, max }) - 1;
    const na = accessors.push({ bufferView: push(p.mesh.normals, 34962), componentType: 5126, count: n, type: 'VEC3' }) - 1;
    const ia = accessors.push({ bufferView: push(p.mesh.indices, 34963), componentType: 5125, count: p.mesh.indices.length, type: 'SCALAR' }) - 1;
    meshes.push({ name: p.key, primitives: [{ attributes: { POSITION: pa, NORMAL: na }, indices: ia, material: Math.max(0, matNames.indexOf(p.material)) }] });
    nodes.push({ name: p.name, mesh: meshes.length - 1, extras: { key: p.key, group: p.group, internal: p.internal, conceptual: p.internal, explodeVectorMetres: p.explode.map((v) => v / 100), driverIndex: p.driverIndex, description: p.description } });
  }
  const bin = Buffer.concat(chunks);
  const gltf = {
    asset: { version: '2.0', generator: 'Infono simulator build.mjs', copyright: 'Infono — conceptual visualisation model, not manufacturing CAD' },
    extras: { units: 'metres', note: 'CONCEPTUAL visualisation geometry generated from simulator/web/src/render/model.ts. Not dimensionally accurate CAD. Internal component placement is a concept pending manufacturer validation.' },
    scene: 0, scenes: [{ name: 'Infono concept', nodes: nodes.map((_, i) => i) }], nodes, meshes,
    materials: matNames.map((m) => ({ name: m, pbrMetallicRoughness: { baseColorFactor: mats[m], metallicFactor: m === 'metal' || m === 'copper' ? 0.8 : 0, roughnessFactor: m === 'body' ? 0.8 : 0.6 } })),
    accessors, bufferViews, buffers: [{ byteLength: bin.length, uri: `data:application/octet-stream;base64,${bin.toString('base64')}` }],
  };
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, JSON.stringify(gltf));
  console.log(`wrote ${path.relative(root, out)} (${nodes.length} nodes, ${(fs.statSync(out).size / 1048576).toFixed(1)} MB)`);
}
