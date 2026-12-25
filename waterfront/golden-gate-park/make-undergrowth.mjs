// Bakes undergrowth.bin: node waterfront/golden-gate-park/make-undergrowth.mjs
// Reads the park's mask (paths, beds, courts, the shade under the crowns), the streets and the buildings.
import { readFileSync, writeFileSync } from 'node:fs';
import { decodePng } from '../../scripts/qa/waterfront/postcards/png.mjs';
import { circleBlocked } from '../../src/sim/world.ts';
import { MASK, MASK_W, MASK_H, decodeDistance, KEEP_BELOW, SHADE_BASE, SHADE_SPAN } from '../ggp-ground/mask-codec.mjs';
import { parkRoads, kerbDistance, insidePolygon } from '../ggp-ground/site.mjs';
import { inBowl } from '../ggp-concourse/layout.mjs';
import { prepareWorld } from '../world.mjs';
import { hash } from '../wild-hill/rules.mjs';
import { bushOf, wanted, COLUMNS, ROWS, PATH_CLEAR, CURB_CLEAR } from './undergrowth.mjs';

const here = (p) => new URL(p, import.meta.url), tiles = (p) => readFileSync(here('../../public/tiles/sf/' + p));
const mask = decodePng(readFileSync(here('../ggp-ground/mask.png'))), px = mask.data.length / (MASK_W * MASK_H);
const { outline } = JSON.parse(readFileSync(here('../ggp-ground/data.json'), 'utf8')), roadsDoc = JSON.parse(tiles('roads.json')), roads = parkRoads(roadsDoc);
const { world } = prepareWorld(tiles('world.colliders.bin'), roadsDoc, JSON.parse(tiles('boundary.json')));
const at = (x, z) => { const c = Math.floor(x - MASK.x0), r = Math.floor(z - MASK.z0); return c < 0 || r < 0 || c >= MASK_W || r >= MASK_H ? -1 : (r * MASK_W + c) * px; };
/** The trees' shade round a point: the mean of 25 pixels over 16 m, so that a lone tree on a lawn stays free. */
const shadeAt = (x, z) => { let s = 0; for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) { const o = at(x + a * 4, z + b * 4); if (o >= 0) s += Math.max(0, mask.data[o + 2] - SHADE_BASE) / SHADE_SPAN; } return s / 25; };
function free(x, z, r) {
  for (let q = 0; q < 9; q++) {
    const o = at(x + (q ? Math.cos(q * Math.PI / 4) * r : 0), z + (q ? Math.sin(q * Math.PI / 4) * r : 0));
    if (o < 0 || mask.data[o + 2] < KEEP_BELOW) return false;
  }
  const o = at(x, z);
  return Math.min(decodeDistance(mask.data[o]), decodeDistance(mask.data[o + 1])) > r + PATH_CLEAR && insidePolygon(x, z, outline)
    && !inBowl(x, z) && kerbDistance(roads, x, z).d > r + CURB_CLEAR && !circleBlocked(world, x, z, r);
}
const bits = new Uint8Array(Math.ceil(COLUMNS * ROWS / 8));
let count = 0;
for (let k = 0; k < ROWS; k++) for (let i = 0; i < COLUMNS; i++) {
  const b = bushOf(i, k), s = shadeAt(b.x, b.z);
  if (hash(i, k, 77) >= wanted(i, k, s) || !free(b.x, b.z, b.wide)) continue;
  bits[(k * COLUMNS + i) >> 3] |= 1 << ((k * COLUMNS + i) & 7); count++;
}
writeFileSync(here('./undergrowth.bin'), bits);
console.log(count, 'bushes,', bits.length, 'bytes');
