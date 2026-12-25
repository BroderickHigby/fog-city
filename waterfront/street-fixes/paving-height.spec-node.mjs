// Objects of the survey stand on the sidewalk, not in it. Run: node --test waterfront/street-fixes/paving-height.spec-node.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { prepareWorld, prepareStreetDetail } from '../world.mjs';
import { CURB_HEIGHT, makeCurbs, stoneTopIn, withEndRamps } from '../curbs.mjs';
import { createNeighborhoodCurbs } from '../neighborhood-curbs.mjs';
import { meshGroundHeight } from '../../src/sim/world.ts';
import { medianBlocks, medianTop } from '../marina-boulevard/median.mjs';
import { gradeHarborWorld, harborSurfaces } from '../harbor-grade/grade.mjs';
import { plantedBedTop } from '../pier39/site.js';
import { FITS_FILE, applyStreetFits } from './street-fits.mjs';
import { createJunctionTop, createRoadTop, createPaving, harborTop } from './paving-height.mjs';

const read = (f) => fs.readFileSync(new URL('../../public/tiles/sf/' + f, import.meta.url)), plain = (f) => JSON.parse(read(f));
// (with the fitted widths over the tables, as the game loads them: the streets are level for those)
const fits = plain(FITS_FILE), file = (n) => applyStreetFits(n + '.json', plain(n + '.json'), fits);
const { route, world, roads } = prepareWorld(read('world.colliders.bin'), file('roads'), file('boundary'));
const { markings, furniture, signs } = prepareStreetDetail({ markings: file('street-markings'), furniture: file('street-furniture'), signs: file('street-signs') });
const curbs = makeCurbs(route, roads, world), hood = createNeighborhoodCurbs(roads, world, { route, markings });
const ground = (x, z) => meshGroundHeight(world, x, z);
const routeTop = (x, z) => stoneTopIn(curbs.segments.filter((s) => Math.hypot(s.a.x - x, s.a.z - z) < 12), x, z);

test('a sign on a sidewalk stands on its top, also where the cab has not been', () => {
  const paving = createPaving([routeTop, hood.plannedStoneTop]);
  const near = signs.curb.filter((s) => { const p = route.nearest(s.x, s.z); return p.dist < 60; });
  let raised = 0;
  for (const s of near) {
    const top = paving(s.x, s.z), lift = top === null ? 0 : top - ground(s.x, s.z);
    assert(lift === 0 || (lift > 0.3 && lift < 0.55), `sign ${s.id} stands ${lift.toFixed(2)} m over the terrain`);
    if (lift > 0) raised++;
  }
  assert(near.length > 100 && raised > near.length * 0.6, `${raised} of ${near.length} signs stand on a sidewalk`);
  assert.equal(hood.liveChunks().length, 0, 'asking for a height puts no chunk in the scene');
});

test('a chunk asked for ahead goes live as the same stone, made once', () => {
  const stream = createNeighborhoodCurbs(roads, world, { route, markings }), plain = createNeighborhoodCurbs(roads, world, { route, markings });
  const at = signs.curb.find((s) => route.nearest(s.x, s.z).dist > 80 && route.nearest(s.x, s.z).dist < 200 && plain.plannedStoneTop(s.x, s.z) !== null);
  const top = stream.plannedStoneTop(at.x, at.z), car = { x: at.x, z: at.z, heading: 0, speed: 0, lateral: 0 };
  stream.prime(car); plain.prime(car);
  assert.equal(stream.stoneTop(at.x, at.z), top);
  const key = (c) => [c.key, c.segments.length, c.segments.map((s) => s.a.y).join()];
  assert.deepEqual(stream.liveChunks().map(key).sort(), plain.liveChunks().map(key).sort());
});

test('the highest paved surface stands, and each place is worked out once', () => {
  let asked = 0;
  const h = createPaving([() => { asked++; return null; }, (x) => (x > 0 ? 4 : null), (x) => (x > -2 ? 3 : null)]);
  assert.deepEqual([h(1, 0), h(-1, 0), h(1, 0), h(-3, 0), h(-3, 0)], [4, 3, 4, null, null]);
  assert.equal(asked, 3);
});

test('a signal inside a junction stands on its asphalt, and the end of a sidewalk slopes down to the street', () => {
  const top = createJunctionTop(markings.junctions, ground);
  let inside = 0;
  for (const s of furniture.signals.slice(0, 600)) {
    const y = top(s.x, s.z);
    if (y === null) continue;
    inside++;
    assert(y - ground(s.x, s.z) > 0.05 && y - ground(s.x, s.z) < 0.6, `${s.id}: ${(y - ground(s.x, s.z)).toFixed(2)} m`);
  }
  assert(inside > 50, `${inside} signals stand on junction asphalt`);
  assert.equal(top(0, -3000), null);
  const flat = { a: { x: 0, z: 0, nx: 0, nz: 1, y: 0, outerY: 0 }, b: { x: 5, z: 0, nx: 0, nz: 1, y: 0, outerY: 0 }, dx: 5, dz: 0, len: 5, width: 2 };
  const drawn = withEndRamps([flat]), at = (x) => stoneTopIn(drawn, x, 1);
  assert.equal(at(2), CURB_HEIGHT);
  assert(at(-0.45) < CURB_HEIGHT && at(-0.45) > at(-0.8) && at(5.45) < CURB_HEIGHT);
});

test('a tree in the island of Marina Boulevard stands on it', () => {
  const block = medianBlocks().find((b) => b.island), top = medianTop(() => 1);
  assert(Math.abs(top(...block.at(block.length / 2)) - 1.3) < 0.1);
  assert.equal(top(...block.at(block.length / 2, 4)), null);
  assert.equal(top(...block.at(-3)), null);
});

test('two hydrants beside Marina Boulevard stand on the harbor\'s sidewalk, and a lane has none of it', () => {
  const own = prepareWorld(read('world.colliders.bin'), file('roads'), file('boundary')), { model } = gradeHarborWorld(own.world, own.roads);
  const terrain = (x, z) => meshGroundHeight(own.world, x, z), top = harborTop({ model, drawnGround: harborSurfaces(model, own.world, terrain).drawnGround });
  for (const [x, z] of [[-4430.8, -1127.8], [-4576, -1104.2]]) {
    const lift = top(x, z) - terrain(x, z);
    assert(top(x, z) !== null && lift > 0.3 && lift < 0.5, `${x}, ${z}: ${lift.toFixed(2)} m`);
  }
  assert.equal(top(-4430, -1115), null);
});

test('a tree in the planted beds at Pier 39 stands on the bed, and the lane beside it has none', () => {
  const top = plantedBedTop(() => 1);
  for (const [x, z] of [[-1491.7, -1402.5], [-1499.1, -1412.3], [-1511.5, -1445]]) assert.equal(top(x, z), 1.21);
  assert.equal(top(-1470, -1418), null);
});

test('a sign in a paved path stands on its asphalt, and nothing beside a street or on a freeway gets a height', () => {
  const top = createRoadTop({ edges: [{ points: [[0, 0], [50, 0]], widthM: 6 }, { points: [[0, 40], [50, 40]], widthM: 12, kind: 'freeway' }] }, () => 2);
  assert(Math.abs(top(20, 2.5) - 2.15) < 1e-9);
  assert.equal(top(20, 3.5), null);
  assert.equal(top(-3.5, 0), null);
  assert.equal(top(20, 40), null);
});
