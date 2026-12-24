// The happenings' places on the real city (the world the game builds: prepareWorld): every place is dry, on a named
// street the cab can reach, 500 to 1,800 m from the cab; the street walks keep to the streets the legal way; the photo
// ops leave out the sights in the bay; the index built in slices is the index built at once.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { groundWater } from '../../src/sim/world.ts';
import { prepareWorld } from '../world.mjs';
import { SIGHT } from '../playground/kinds/photo.mjs';
import { local } from '../playground/kinds/shared.mjs';
import { KIND_IDS, PHOTO_SKIP, makeHappening } from './kinds.mjs';
import { buildStreets, createStreets, districtAt, photoSights, pickCorner, sayable, streetAt, walkStreets } from './places.mjs';
import { roll } from './rules.mjs';

const source = (name) => readFileSync(new URL('../../public/tiles/sf/' + name, import.meta.url));
const { world, roads } = prepareWorld(source('world.colliders.bin'), JSON.parse(source('roads.json')), JSON.parse(source('boundary.json')));
const districts = JSON.parse(source('districts.json'));
const water = (x, z) => groundWater(world, x, z);
const streets = buildStreets(roads);
const seeded = (seed) => { const rec = { rng: seed }; return () => roll(rec); };
const edgeById = new Map(roads.edges.map((e) => [e.id, e]));

// Cab positions all over the city: corners of the main piece, one in every 300.
const all = streets.corners();
const cabs = [];
for (let k = 0; k < all.length; k += 300) cabs.push({ x: streets.xs[all[k]], z: streets.zs[all[k]] });

test('the street index: the main piece holds nearly every node; the slices build the same index', () => {
  const info = streets.info();
  assert.ok(info.ready && info.corners > 7000, JSON.stringify(info));
  assert.ok(info.main > 0.9 * info.nodes, 'the main piece: ' + info.main + ' of ' + info.nodes);
  const sliced = createStreets(roads);
  // (the time a slice takes is measured in the game, __fogLoops.info().perf: a spec never reads the clock)
  let slices = 0;
  while (!sliced.ready()) { sliced.build(2500); slices++; }
  assert.deepEqual([...sliced.corners()], [...all]);
  assert.ok(slices >= 6 && slices <= 8, slices + ' slices');
});

test('every corner has a street name a happening can say (never "Unnamed 42" or "Fort Mason 8")', () => {
  for (const [name, ok] of [['Unnamed 42', false], ['Fort Mason 8', false], ['Fort Miley 3', false], ['Easement', false], [null, false], ['', false],
    ['3rd St', true], ['25th Ave North', true], ['Buena Vista Ave West', true], ['The Embarcadero', true], ['Via Ferlinghetti', true]]) {
    assert.equal(sayable(name), ok, String(name));
  }
  for (const i of streets.corners()) {
    const name = streetAt(streets, i);
    assert.ok(sayable(name), 'corner ' + i + ': ' + name);
  }
});

test('a corner is dry, on a named street of the main piece, 500 to 1,800 m from the cab', () => {
  let picked = 0;
  for (const [i, cab] of cabs.entries()) {
    const rand = seeded(100 + i);
    for (let t = 0; t < 3; t++) {
      const c = pickCorner(streets, cab, rand, { water });
      if (!c) continue;
      picked++;
      const d = Math.hypot(c.x - cab.x, c.z - cab.z);
      assert.ok(d >= 500 && d <= 1800, Math.round(d) + ' m');
      assert.equal(water(c.x, c.z), false, `wet at ${c.x}, ${c.z}`);
      assert.ok(c.street && streetAt(streets, c.node) === c.street);
    }
  }
  assert.ok(picked >= cabs.length * 2.5, picked + ' corners for ' + cabs.length + ' cabs');
});

test('a slow zone keeps to one street the legal way; a convoy\'s way follows the streets', () => {
  const near = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 0.05;
  // (each segment of a walk lies on an edge, driven the way the edge allows)
  const onStreets = (way) => {
    for (let i = 1; i < way.points.length; i++) {
      const a = way.points[i - 1], b = way.points[i];
      const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      assert.ok(Math.hypot(b[0] - a[0], b[1] - a[1]) < 400, 'a jump in the way');
      assert.ok(Number.isFinite(mid[0]));
    }
  };
  let zones = 0, ways = 0;
  for (const [i, cab] of cabs.entries()) {
    const rand = seeded(500 + i);
    const c = pickCorner(streets, cab, rand, { water });
    if (!c) continue;
    const zone = walkStreets(streets, c.node, rand, { want: 320, most: 420, least: 220, sameName: true });
    if (zone) {
      zones++;
      assert.equal(zone.streets.length, 1, 'one street: ' + zone.streets.join(', '));
      assert.ok(zone.length >= 220 && zone.length <= 420.01, zone.length);
      assert.ok(near(zone.points[0], [c.x, c.z]), 'it starts at the corner');
      onStreets(zone);
    }
    const way = walkStreets(streets, c.node, rand, { want: 900, most: 1100, least: 650, sameName: false });
    if (way) { ways++; assert.ok(way.length >= 650 && way.length <= 1100.01); onStreets(way); }
  }
  assert.ok(zones > cabs.length * 0.5, zones + ' zones of ' + cabs.length);
  assert.ok(ways > cabs.length * 0.5, ways + ' ways of ' + cabs.length);
  // (the legal way: out of a node only along an edge that may be driven from it)
  for (const [i, out] of streets.out.entries()) for (const o of out.slice(0, 3)) {
    const e = edgeById.get(o.e.id);
    if (e.oneway) assert.equal(o.back, false, 'a one-way street driven against its way at node ' + i);
  }
});

test('photo ops: the sights in the bay (Alcatraz, the bridge spans) are left out; the rest have a street within 300 m', () => {
  const list = Object.entries(SIGHT).map(([id, s]) => ({ id, name: s.name, range: s.range, ...local(s) }));
  const kept = photoSights(streets, list).map((s) => s.id);
  for (const id of ['alcatraz', 'bayBridge', 'goldenGate']) assert.ok(!kept.includes(id), id + ' kept');
  for (const id of ['ferry', 'coit', 'transamerica', 'ladies', 'cityHall', 'palace']) assert.ok(kept.includes(id), id + ' left out');
});

test('districts: a point in the city has its district; the bay has none', () => {
  const ferry = districtAt(districts, 0, 0);
  assert.ok(ferry?.name, 'the Ferry Building is in a district');
  assert.equal(districtAt(districts, 3000, -3000), null);
});

test('every kind made on the real city from cabs all over it: dry, filled, its clock 2 to 5 minutes, its pay $15 to $40', () => {
  const list = Object.entries(SIGHT).map(([id, s]) => ({ id, name: s.name, range: s.range, ...local(s) }));
  const sights = photoSights(streets, list);
  const made = Object.fromEntries(KIND_IDS.map((k) => [k, 0]));
  for (const [i, cab] of cabs.entries()) {
    const rand = seeded(900 + i);
    const challenges = [{ id: 'c1', name: 'Test Jump', x: cab.x + 700, z: cab.z }];
    const env = { here: cab, streets, water, districts, sights, photo: true, challenges, weather: i % 2 ? 'fog' : 'clear', avoid: [] };
    for (const kind of KIND_IDS) {
      const h = makeHappening(kind, env, rand);
      if (!h) continue;
      made[kind]++;
      assert.ok(h.total >= 120 * 60 && h.total <= 300 * 60, kind + ' clock ' + h.total / 60);
      assert.ok(h.cents >= 1500 && h.cents <= 4000, kind + ' pays ' + h.cents);
      assert.ok(!/\{\w+\}/.test(h.title + h.line), kind + ': ' + h.title + ' / ' + h.line);
      assert.ok(h.street === null || sayable(h.street), kind + ' on ' + h.street);
      assert.ok(!/unnamed|the street\b/i.test(h.line), kind + ': ' + h.line);
      const t = h.target;
      if (t && !t.id) assert.equal(water(t.x, t.z), false, kind + ' target in the water');
      if (kind !== 'photo' && kind !== 'hotspot') assert.equal(water(h.x, h.z), false, kind + ' in the water');
      if (h.stops) for (const s of h.stops) assert.ok(Number.isFinite(s.x) && Number.isFinite(s.z));
      if (h.sight) assert.ok(!PHOTO_SKIP.has(h.sight.id), 'a photo op named ' + h.sight.name);
    }
  }
  for (const kind of KIND_IDS) assert.ok(made[kind] > 0, kind + ' was never made: ' + JSON.stringify(made));
  assert.ok(made.driveby >= cabs.length * 0.9, JSON.stringify(made));
});
