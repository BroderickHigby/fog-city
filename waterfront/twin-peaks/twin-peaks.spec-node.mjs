// Twin Peaks: standing grass, scrub, chert and trails on the real ground data, and nothing on the pavement.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as T from 'three';
import data from './hill.json' with { type: 'json' };
import { decodePng } from '../../scripts/qa/waterfront/postcards/png.mjs';
import { decodeColliderPack } from '../../src/sim/pack.ts';
import { buildWorld, circleBlocked, meshGroundHeight } from '../../src/sim/world.ts';
import { addColliders } from '../city-surfaces/bridge-gates.mjs';
import { parkTufts } from '../landscape/park-turf.mjs';
import { bankDepth, BOUNDS, CLUMP_CELL, PEAKS, TRAILS, clumpsOf, dryness, inside, openGround, OUTLINE, smoothLine, trailEdge, wildCover } from './plan.mjs';
import { maskReader } from './mask.mjs';
import { bakeBanks, bakeRocks } from './make-twin-peaks.mjs';
import { RADIO_HOUSE, RADIO_ROOF_M, lowRadioHouse, rockColliders } from './site.mjs';
import { bankGeometry, clumpGeometry, rockGeometry, trailGeometry, trailSteps } from './index.js';
import { bushGeometry } from '../landscape/bush.js';

const image = decodePng(readFileSync(new URL('../golden-gate-set/sutro-ground.png', import.meta.url)));
const maskAt = maskReader(image.data, image.width, image.data.length / image.width / image.height);
const tiles = decodeColliderPack(new Uint8Array(readFileSync(new URL('../../public/tiles/sf/world.colliders.bin', import.meta.url)))).tiles;
const world = buildWorld(addColliders(tiles.map(lowRadioHouse), rockColliders()));
const height = (x, z) => meshGroundHeight(world, x, z);
const scrub = JSON.parse(readFileSync(new URL('../golden-gate-set/sutro-forest.json', import.meta.url))).scrub;
const cells = [];
for (let cx = Math.floor(BOUNDS[0] / CLUMP_CELL); cx * CLUMP_CELL < BOUNDS[2]; cx++) for (let cz = Math.floor(BOUNDS[1] / CLUMP_CELL); cz * CLUMP_CELL < BOUNDS[3]; cz++) cells.push(...clumpsOf(cx, cz, maskAt));
/** On a road or a sidewalk; the uphill banks have no sidewalk (hill.json), only a strip of earth behind the curb. */
const paved = (x, z) => maskAt(x, z)[0] < 120 && bankDepth(x, z) < 1.2;
/** Places on open ground within 30 feet of Twin Peaks Boulevard's edge or the lookout's. */
const verge = [];
for (let x = -4860; x < -4620; x += 7) for (let z = 4400; z < 4960; z += 7) {
  if (!openGround(maskAt, x, z, 1)) continue;
  if ([...Array(16).keys()].some((a) => [3, 6, 9].some((d) => paved(x + Math.cos(a * Math.PI / 8) * d, z + Math.sin(a * Math.PI / 8) * d)))) verge.push([x, z]);
}

test('grass and scrub stand within 30 feet of the road all along it', () => {
  assert.ok(verge.length > 150, `${verge.length} places`);
  const near = (list, x, z, r) => list.some((c) => Math.hypot(c[0] - x, (c.length > 5 ? c[1] : c[2]) - z) < r);
  const bare = verge.filter(([x, z]) => !near(cells, x, z, 5));
  assert.ok(bare.length < verge.length * 0.06, `${bare.length} of ${verge.length} places without a clump`);
  assert.ok(verge.filter(([x, z]) => near(scrub, x, z, 12)).length > verge.length * 0.25, 'scrub beside the road too');
});

test('no grass, scrub or rock on a road, a sidewalk or a trail', () => {
  assert.ok(cells.length > 15000 && cells.length < 90000, `${cells.length} clumps`);
  for (const [x, z] of cells) assert.ok(!paved(x, z) && trailEdge(x, z) > 0.5);
  for (const [x, , z] of scrub) if (inside(OUTLINE, x, z)) assert.ok(!paved(x, z) && trailEdge(x, z) > 2, `scrub ${x} ${z}`);
  for (const [x, , z, r] of data.rocks) {
    assert.ok(trailEdge(x, z) > r + 0.5);
    for (let a = 0; a < 12; a++) assert.ok(!paved(x + Math.cos(a / 6 * Math.PI) * r * 1.25, z + Math.sin(a / 6 * Math.PI) * r * 1.25), `rock ${x} ${z}`);
  }
  const lawn = wildCover(maskAt);
  let tufts = 0, off = 0;
  for (const [x, z] of verge.slice(0, 60)) {
    const t = parkTufts(lawn, Math.floor(x / 8), Math.floor(z / 8), height); tufts += t.length / 11;
    for (let i = 0; i < t.length; i += 11) if (paved(t[i], t[i + 2]) || trailEdge(t[i], t[i + 2]) < 0.1) off++;
  }
  // (a tuft's place is a 32-bit number: half a millimeter can cross the picture's pixel edge)
  assert.ok(off <= 3, `${off} off the grass`);
  assert.ok(tufts > 60 * 150, `${tufts} tufts`);
});

test('the hill is mostly dry, with no flat one-color patch', () => {
  let dry = 0, n = 0;
  for (let x = -4860; x < -4620; x += 9) for (let z = 4400; z < 4960; z += 9) if (openGround(maskAt, x, z)) { n++; if (dryness(x, z) > 0.6) dry++; }
  assert.ok(dry / n > 0.75, `${(dry / n).toFixed(2)} dry`);
});

test('the chert is baked from these rules, crops out beside the road and on both peaks, and stops a car', () => {
  assert.deepEqual(bakeRocks((x, z) => meshGroundHeight(buildWorldOnce(), x, z), maskAt), data.rocks);
  assert.ok(data.rocks.length > 120 && data.rocks.length < 400);
  for (const [px, pz] of PEAKS) assert.ok(data.rocks.filter(([x, , z]) => Math.hypot(x - px, z - pz) < 32).length >= 3);
  for (const [x, , z] of data.rocks) assert.ok(circleBlocked(world, x, z, 0.5));
});
let plain = null;
function buildWorldOnce() { return (plain ??= buildWorld(tiles)); }

test('a trail climbs each peak and stays walkable, off every rock', () => {
  for (const [px, pz] of PEAKS) assert.ok(trailEdge(px, pz) < 5, 'a trail at the summit');
  for (const t of TRAILS) {
    for (const [x, z] of smoothLine(t.line, 2)) assert.ok(!circleBlocked(world, x, z, 0.5), `${t.kind} ${x} ${z}`);
    const g = trailGeometry(t, height), n = g.attributes.normal;
    for (let i = 0; i < n.count; i++) assert.ok(n.getY(i) > 0.4, 'faces up');
  }
  assert.ok(trailSteps(height).length > 30);
});

test('the hill comes down to the curb on the uphill side of the road', () => {
  const roads = JSON.parse(readFileSync(new URL('../../public/tiles/sf/roads.json', import.meta.url))).edges;
  assert.deepEqual(bakeBanks(roads, (x, z) => meshGroundHeight(buildWorldOnce(), x, z)), data.banks);
  assert.ok(data.banks.reduce((s, b) => s + b.length * 2, 0) > 500);
  for (const line of data.banks) { const n = bankGeometry(line, height).attributes.normal; for (let i = 0; i < n.count; i++) assert.ok(n.getY(i) > 0.3); }
});

test('the lookout\'s 81-foot block is a low radio house', () => {
  const b = world.tiles.flatMap((t) => t.buildings).find((o) => o.id === RADIO_HOUSE);
  assert.ok(Math.abs(b.topY - b.baseY - RADIO_ROOF_M) < 1e-6);
});

test('shapes are small and sound', () => {
  assert.equal(clumpGeometry().index.count / 3, 27);
  assert.equal(bushGeometry().attributes.position.count / 3, 600);
  for (let s = 0; s < 4; s++) {
    const g = rockGeometry(s); g.computeBoundingBox();
    assert.ok(g.attributes.position.count / 3 < 500);
    assert.ok(Math.abs(g.boundingBox.max.y - 1) < 1e-6 && g.boundingBox.min.y < -0.2);
    // Its faces look outward.
    const p = g.attributes.position, n = g.attributes.normal, v = new T.Vector3(); let out = 0;
    for (let i = 0; i < p.count; i++) if (v.fromBufferAttribute(p, i).setY(0).dot(new T.Vector3().fromBufferAttribute(n, i)) + n.getY(i) * 0.3 > 0) out++;
    assert.ok(out > p.count * 0.8, `${out} of ${p.count}`);
  }
});
