// Where owners wait, on the real city (the world the game builds: prepareWorld): every spot is the middle of a block
// on a named street the cab can reach, 400 m to 1.5 km from the drop-off, dry; the list built in slices is the list
// built at once.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { groundWater } from '../../src/sim/world.ts';
import { prepareWorld } from '../world.mjs';
import { RING, roll } from './rules.mjs';
import { MIN_BLOCK_M, buildSpots, createSpots, districtAt, middleOf, pickSpot, sayable } from './spots.mjs';

const source = (name) => readFileSync(new URL('../../public/tiles/sf/' + name, import.meta.url));
const { world, roads } = prepareWorld(source('world.colliders.bin'), JSON.parse(source('roads.json')), JSON.parse(source('boundary.json')));
const districts = JSON.parse(source('districts.json'));
const water = (x, z) => groundWater(world, x, z);
const spots = buildSpots(roads);
const seeded = (seed) => { const rec = { rng: seed }; return () => roll(rec); };
const edgeById = new Map(roads.edges.map((e) => [e.id, e]));

test('the spot list: thousands of blocks on the main piece; the slices build the same list', () => {
  const info = spots.info();
  assert.ok(info.ready && info.spots > 12_000 && info.main > 9000, JSON.stringify(info));
  const sliced = createSpots(roads);
  let n = 0;
  while (!sliced.build(1000)) n++;
  assert.ok(n >= 14, 'in slices: ' + n);
  assert.equal(sliced.count(), spots.count());
  assert.deepEqual([...sliced.xs().slice(0, 50)], [...spots.xs().slice(0, 50)]);
  for (let i = 0; i < spots.count(); i += 997) {
    const s = spots.at(i), e = edgeById.get(s.edge);
    assert.ok(e && sayable(e.name) && ['residential', 'collector', 'arterial'].includes(e.kind), JSON.stringify(s));
    assert.equal(s.street, e.name);
    assert.ok(middleOf(e.points).length >= MIN_BLOCK_M);
  }
});

test('an owner\'s spot: 400 m to 1.5 km from the drop-off, dry, on a named street, away from the last ones', () => {
  const rand = seeded(9);
  const xs = spots.xs(), zs = spots.zs();
  let none = 0, picks = 0;
  for (let i = 0; i < spots.count(); i += 151) {
    const here = { x: xs[i], z: zs[i] };
    const avoid = [{ x: here.x + 600, z: here.z }];
    const p = pickSpot(spots, here, rand, { water, avoid });
    if (!p) { none++; continue; }
    picks++;
    assert.ok(p.d >= RING.min && p.d <= RING.max, 'distance ' + p.d);
    assert.ok(Math.abs(Math.hypot(p.x - here.x, p.z - here.z) - p.d) < 1e-6);
    assert.equal(water(p.x, p.z), false, 'dry');
    assert.ok(sayable(p.street), p.street);
    assert.ok(Math.hypot(p.x - avoid[0].x, p.z - avoid[0].z) >= 200, 'away from the last one');
  }
  assert.ok(picks > 80 && none === 0, picks + ' picks, ' + none + ' none');
});

test('a spot is never wet: the picker skips a wet block and tries another', () => {
  let calls = 0;
  const wetFirst = () => calls++ === 0;
  const p = pickSpot(spots, { x: 0, z: 1200 }, seeded(3), { water: wetFirst });
  assert.ok(p && calls >= 2);
  assert.equal(pickSpot(spots, { x: 0, z: 1200 }, seeded(3), { water: () => true }), null, 'all wet: none');
  assert.equal(pickSpot(spots, { x: 0, z: 1200 }, seeded(3), { water: () => { throw new Error('x'); } }), null, 'a water test that throws: none');
  assert.equal(pickSpot(spots, { x: -90_000, z: 0 }, seeded(3)), null, 'far out at sea: none');
  assert.equal(pickSpot(createSpots(roads), { x: 0, z: 0 }, seeded(3)), null, 'a list not built yet: none');
});

test('districts: a spot names its district; a point in the bay has none', () => {
  const p = pickSpot(spots, { x: -2890, z: -1790 }, seeded(4), { water });
  const d = districtAt(districts, p.x, p.z);
  assert.ok(d && typeof d.name === 'string' && !d.name.includes('/'), JSON.stringify(d));
  assert.equal(districtAt(districts, 3000, -3000), null);
  assert.equal(districtAt(null, 0, 0), null);
});

test('middleOf: halfway along the line, by length', () => {
  assert.deepEqual(middleOf([[0, 0], [10, 0], [10, 30]]), { x: 10, z: 10, length: 40 });
  assert.equal(middleOf([[1, 1]]), null);
  assert.equal(middleOf(null), null);
});
