// What the survey says of the houses, behind the street packs (house-facts.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { encodeHouseFacts, factsForPack, houseFacts, packEnd, POST_PARCEL, withFacts } from './house-facts.mjs';
import { decodeStreetPack, encodeStreetPack } from './street-pack.mjs';
import { cutColliderPack, inStartPack } from './start-area.mjs';
import { decodeColliderPack, openColliderPack, tileAgain } from '../../src/sim/pack.ts';
import { roofPlan } from '../city-air/roof-detail.mjs';
import { planBuilding, roadIndex } from '../street-life/plan.mjs';

const dir = new URL('../../public/tiles/sf/', import.meta.url);
const file = async id => JSON.parse(readFileSync(new URL(id + '.collider.json', dir), 'utf8'));
const pack = readFileSync(new URL('world.colliders.bin', dir));
const none = { use: undefined, year: undefined, units: undefined, parcel: undefined, tower: undefined, towerOf: undefined };

test('the facts come back as they were, and what is not told stays untold', () => {
  const houses = [
    { id: 'a', meta: { use: 'SRES', year: 1908, units: 1, stories: 3, lidarM: 9.1 } },
    { id: 'b' },
    { id: 'c', meta: { use: 'MISC', year: 1800, units: 254, parcel: '0001001', tower: 'c-tower' } },
    { id: 'c-tower', meta: { use: 'SRES', year: 2054, units: 255, towerOf: 'c' } },
    { id: 'd', meta: { units: 1919, parcel: POST_PARCEL } },
  ];
  const told = houseFacts(withFacts(new Uint8Array(40), encodeHouseFacts(houses)));
  assert.deepEqual(houses.map((house, i) => told(i, house.id)), [
    { ...none, use: 'SRES', year: 1908, units: 1 },
    none, // (nothing told)
    { ...none, use: 'MISC', year: 1800, units: 254, tower: 'c-tower' }, // (its lot is not the Army post)
    { ...none, use: 'SRES', year: 2054, units: 255, towerOf: 'c' },
    { ...none, units: 1919, parcel: POST_PARCEL },
  ]);
  assert.throws(() => told(5, 'e'), /none for e/);
});

test('what three bytes cannot say stops the build', () => {
  const refuses = (meta, words, id = 'a') => assert.throws(() => encodeHouseFacts([{ id, meta }]), words);
  refuses({ year: 1799 }, /the year 1799 of a/);
  refuses({ year: 2055 }, /the year 2055/);
  refuses({ units: 0 }, /the 0 homes/);
  refuses({ units: 2.5 }, /the 2.5 homes/);
  refuses({ tower: 'b-tower' }, /the tower b-tower/);
  refuses({ towerOf: 'b' }, /the podium b/, 'a-tower');
  refuses({ kind: 'shed' }, /the kind shed/);
  const uses = n => Array.from({ length: n }, (_, i) => ({ id: 'h' + i, meta: { use: 'U' + i } }));
  assert.equal(houseFacts(withFacts(new Uint8Array(0), encodeHouseFacts(uses(15))))(14, 'h14').use, 'U14');
  assert.throws(() => encodeHouseFacts(uses(16)), /one use too many, U15/);
});

test('a pack without facts is read as before, and one with them gives the same streets', () => {
  const [start] = cutColliderPack(pack, inStartPack), streets = encodeStreetPack(start);
  assert.equal(packEnd(streets), streets.length);
  assert.equal(houseFacts(streets), null);
  const facts = encodeHouseFacts([{ id: 'a', meta: { use: 'SRES' } }]);
  for (const plain of [streets, start]) { // (filtered, and not)
    const both = withFacts(plain, facts);
    assert.equal(packEnd(both), plain.length);
    assert.equal(Buffer.compare(decodeStreetPack(both), start), 0);
    assert.equal(houseFacts(both)(0, 'a').use, 'SRES');
  }
  // One that was cut off on the way: the page also compares its length with the one that the build wrote down.
  const both = withFacts(streets, facts);
  assert.throws(() => houseFacts(withFacts(streets, facts.subarray(0, facts.length - 1))), /cut short/);
  assert.throws(() => packEnd(both.subarray(both.length - facts.length)), /longer than their pack/);
});

test('the whole city: every house says what its tile\'s own file says of it', { timeout: 300_000 }, async () => {
  const seen = { houses: 0, post: 0, towers: 0, many: 0 };
  for (const part of cutColliderPack(pack, inStartPack)) {
    const facts = await factsForPack(part, file), told = houseFacts(withFacts(part, facts));
    const count = new DataView(part.buffer).getUint32(12, true);
    assert.ok(facts.length < 3 * count + 2000, `${facts.length} bytes for ${count} houses`);
    let record = 0;
    for (const { tileId, buildings } of decodeColliderPack(part).tiles) if (buildings.length) for (const { id, meta } of (await file(tileId)).buildings) {
      const { use, year, units, tower, towerOf, parcel } = meta;
      assert.deepEqual(told(record++, id), { use, year, units, parcel: parcel === POST_PARCEL ? parcel : undefined, tower, towerOf });
      seen.houses++; seen.post += parcel === POST_PARCEL; seen.towers += towerOf !== undefined; seen.many += units > 254;
    }
    assert.equal(record, count);
  }
  assert.ok(seen.houses > 170000 && seen.post > 300 && seen.towers > 2000 && seen.many > 200, JSON.stringify(seen));
  // Files of another survey are refused.
  await assert.rejects(factsForPack(pack, async id => { const tile = await file(id); tile.buildings.reverse(); return tile; }), /other houses than the pack/);
});

test('the roofs and the house fronts ask for nothing that the pack does not tell', async () => {
  const [start] = cutColliderPack(pack, inStartPack);
  const facts = houseFacts(withFacts(start, await factsForPack(start, file)));
  const known = new Set(Object.keys(facts(0, 'x'))), asked = new Set();
  const watch = house => ({ ...house, meta: new Proxy(house.meta, { get: (meta, key) => { asked.add(key); return meta[key]; } }) });
  const ctx = { ground: () => 0, index: roadIndex(JSON.parse(readFileSync(new URL('roads.json', dir), 'utf8'))), shops: new Map(), district: () => null };
  let planned = 0;
  for (const tile of openColliderPack(start, facts).tiles) {
    const { tileId, buildings } = tileAgain(tile, true);
    if (!buildings.length) continue;
    const own = (await file(tileId)).buildings;
    buildings.forEach((house, i) => {
      // (the same plan as from the tile's own file, which says more)
      assert.deepEqual(roofPlan(watch(house)), roofPlan(own[i]), house.id);
      if (i % 5 === 0) assert.deepEqual(planBuilding(watch(house), ctx), planBuilding(own[i], ctx), house.id);
      planned++;
    });
  }
  assert.ok(planned > 18000, String(planned));
  // (`kind` is a word of the generic builder: no house of the survey has one, and the build stops at the first)
  assert.deepEqual([...asked].filter(key => !known.has(key) && key !== 'kind'), []);
  assert.ok(['use', 'year', 'units', 'parcel', 'tower', 'towerOf'].every(key => known.has(key)) && asked.size > 4, [...asked].join());
});
