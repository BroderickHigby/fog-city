#!/usr/bin/env node
// Do far textures at a quarter size change the picture? (waterfront/air-perf/texture-gate.js, ?texFar=)
// Captures a set of postcard views of the built game three times with the postcard hold (everything
// that moves is frozen): twice as shipped, once with the other texFar setting. Prints, for every view,
// how much two captures of the same game differ and how much the setting changes, at the postcard
// check's own threshold (a channel moved by more than 24) and at a strict one (more than 6).
//   node scripts/qa/waterfront/far-pictures.mjs <site dir> <out dir> [view,view,...]
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { serveDir } from '../../serve-waterfront.mjs';
import { capture } from './postcards/capture.mjs';
import { pixelDiff } from './postcards/compare.mjs';
import { decodePng } from './postcards/png.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const [site, out, only] = process.argv.slice(2);
if (!site || !out) { console.error('usage: far-pictures.mjs <site dir> <out dir> [views]'); process.exit(2); }
const VIEWS = (only ?? 'ferry-front,ferry-front-night,bay-bridge-under,jefferson-street,hyde-turnaround,cable-car-hill,yacht-harbor-air,crissy-to-bridge,golden-gate-air-800,alcatraz-headlands,coit-north-beach,downtown-air-800,sutro-hill,alamo-air-300,marina-blvd-day,oracle-park-air').split(',');
const PORT = 4181;
await serveDir(path.resolve(site), PORT, { gzip: true });
const all = JSON.parse(readFileSync(path.join(HERE, 'postcards.json'), 'utf8'));
mkdirSync(out, { recursive: true });
const sets = [['same-1', '0'], ['same-2', '0'], ['far', '1']];
for (const [name, far] of sets) {
  const file = path.join(out, `views-${name}.json`);
  writeFileSync(file, JSON.stringify(all.map((v) => ({ ...v, params: { ...(v.params ?? {}), quality: 'medium', texFar: far } }))));
  const m = await capture({ url: `http://127.0.0.1:${PORT}/`, out: path.join(out, name), views: file, only: VIEWS, jobs: 2, perPage: 1, log: (line) => console.log(`[${name}] ${line}`) });
  console.log(`[${name}] ${Object.values(m.views).filter((v) => !v.error).length} of ${Object.keys(m.views).length} views in ${m.seconds} s; unsettled: ${Object.entries(m.views).filter(([, v]) => v.unsettled).map(([id]) => id).join(', ') || 'none'}`);
}
const png = (set, id) => decodePng(readFileSync(path.join(out, set, id + '.png')));
const pct = (x) => (100 * x).toFixed(3).padStart(8) + ' %';
console.log('\nview                        same build twice: >24      >6   max | far textures small: >24      >6   max');
let worst = 0;
for (const id of VIEWS) {
  try {
    const a = png('same-1', id), b = png('same-2', id), f = png('far', id);
    const n24 = pixelDiff(a, b), n6 = pixelDiff(a, b, { threshold: 6 }), f24 = pixelDiff(a, f), f6 = pixelDiff(a, f, { threshold: 6 });
    worst = Math.max(worst, f6.share - n6.share);
    console.log(`${id.padEnd(26)} ${pct(n24.share)} ${pct(n6.share)} ${String(n24.maxDelta).padStart(4)}  | ${pct(f24.share)} ${pct(f6.share)} ${String(f24.maxDelta).padStart(4)}`);
  } catch (error) { console.log(`${id.padEnd(26)} could not be compared: ${error.message}`); }
}
console.log(`\nlargest share of pixels the setting changed beyond what two captures of one build differ by (strict threshold): ${pct(worst)}`);
process.exit(0);
