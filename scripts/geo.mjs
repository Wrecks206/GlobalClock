// Builds the map data the site draws from: simplified US state outlines (Albers USA, the
// projection us-atlas ships) plus every city's projected point, and a flat SVG of the same
// outlines that stands in when WebGL or scripting is off.
// Usage: node scripts/geo.mjs <node_modules dir> [simplify threshold]
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const [, , nm, thr = '1.5'] = process.argv;
const require = createRequire(path.resolve(nm) + '/');
const topojson = require('topojson-client');
const simp = require('topojson-simplify');
const d3 = require('d3-geo');

let topo = JSON.parse(readFileSync(path.join(path.resolve(nm), 'us-atlas/states-albers-10m.json'), 'utf8'));
topo = simp.presimplify(topo, simp.planarTriangleArea);
topo = simp.simplify(topo, Number(thr));

const r1 = (v) => Math.round(v * 10) / 10;
const fc = topojson.feature(topo, topo.objects.states);
const states = fc.features.map((f) => {
  const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
  return {
    n: f.properties.name,
    p: polys
      .map((poly) => poly.map((ring) => ring.slice(0, -1).map(([x, y]) => [r1(x), r1(y)]).flat()).filter((ring) => ring.length >= 6))
      .filter((poly) => poly.length),
  };
});

const cities = JSON.parse(readFileSync(path.join(root, 'site/data/cities.json'), 'utf8'));
const proj = d3.geoAlbersUsa().scale(1300).translate([487.5, 305]);
const pts = cities.map((c) => {
  const xy = proj(c.lonlat);
  if (!xy) throw new Error('no projection for ' + c.slug);
  return { id: c.slug, x: r1(xy[0]), y: r1(xy[1]) };
});

mkdirSync(path.join(root, 'site/data'), { recursive: true });
mkdirSync(path.join(root, 'site/img'), { recursive: true });
const geo = { w: 975, h: 610, states, cities: pts };
writeFileSync(path.join(root, 'site/data/geo.json'), JSON.stringify(geo));

// Flat fallback map, used as two CSS masks (fill and lines) so the page's tokens colour it.
const d = states.map((s) => s.p.map((poly) => poly.map((ring) => {
  let out = 'M' + ring[0] + ' ' + ring[1];
  for (let i = 2; i < ring.length; i += 2) out += 'L' + ring[i] + ' ' + ring[i + 1];
  return out + 'Z';
}).join('')).join('')).join('');
const head = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 975 610">';
writeFileSync(path.join(root, 'site/img/us-fill.svg'), head + `<path d="${d}" fill="black"/></svg>`);
writeFileSync(path.join(root, 'site/img/us-lines.svg'), head + `<path d="${d}" fill="none" stroke="black" stroke-width="0.7" stroke-linejoin="round"/></svg>`);
const svg = d;
console.log('states', states.length, 'geo bytes', JSON.stringify(geo).length, 'path bytes', svg.length);
