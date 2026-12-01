// Bundles src/dial.js (the live city dials) with GSAP and d3-shape into site/js/dial.js.
// Usage: NODE_MODULES=/path/to/node_modules node scripts/bundle.mjs
// Needs esbuild, gsap and d3-shape installed in that node_modules (npm i esbuild gsap d3-shape).
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const NM = process.env.NODE_MODULES || '/home/claude/build/deps/node_modules';
const esbuild = createRequire(path.join(NM, 'noop.js'))('esbuild');
const r = await esbuild.build({
  entryPoints: [path.join(ROOT, 'src/dial.js')],
  outfile: path.join(ROOT, 'site/js/dial.js'),
  bundle: true, minify: true, format: 'iife', target: ['es2019'], nodePaths: [NM], legalComments: 'none',
  banner: { js: '/* Global Warming Clock: live city dials. Source: src/dial.js. Includes GSAP (gsap.com/standard-license) and d3-shape (ISC). */' },
  metafile: true,
});
const out = Object.entries(r.metafile.outputs)[0];
console.log('dial.js', out[1].bytes, 'bytes');
