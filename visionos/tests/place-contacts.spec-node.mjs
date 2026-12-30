// What the cab meets of the city's own places along the drive: West Bluff's riprap, rails and shop
// door, the lagoon walk's edge, the Hyde Street turnaround and its park sign, the Hyde Street pier,
// the bakery court, the wharf's crab wheel sign, the SkyStar boarding, Pier 41's plaza and the Little
// Embarcadero (main.js nearbyObjects, `...westBluff.nearby(point), ... ...littleEmbarcadero.nearby(point)`).
// The core's (core/place-contacts.mjs, over the slice's `placeContacts`) is held to the game's own
// modules, made in Node on the whole city as main.js makes them (tools/game-places.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createDriveCore, nearestWay } from '../core/drive-core.mjs';
import { PLACE_ORDER } from '../core/place-contacts.mjs';
import { SLICE_FILE } from '../tools/export-slice.mjs';
import { BUNDLE_FILE } from '../tools/build-core.mjs';
import { gamePlaces, PLACE_NAMES } from '../tools/game-places.mjs';
import { CAR } from '../../src/sim/car.ts';
import { loadWorld } from '../../waterfront/world.mjs';
import { shopLeaf } from '../../waterfront/marine-drive/west-bluff-site.mjs';

const root = new URL('../../', import.meta.url);
const sliceText = readFileSync(SLICE_FILE('embarcadero'), 'utf8');
const slice = JSON.parse(sliceText);
const read = (file) => readFileSync(new URL(`public/tiles/sf/${file}`, root));
const game = loadWorld(async (url) => new Response(read(url.split('/').at(-1)))).then((loaded) => gamePlaces(loaded));
/** The game's list for one place (the lagoon walk's walkers are people the slice does not carry). */
const theirs = (places, name, p) => { const got = places[name].nearby(p); return name === 'lagoonWalk' ? got.filter((o) => !o.person) : got; };
/** Every circle a place's record holds: objects with x and z, a barrier's ends ({ a, b }: [x, y, z]), and [x, z] pairs. */
function circlesOf(v, out = []) {
  if (v && Array.isArray(v.a) && Array.isArray(v.b)) out.push({ x: v.a[0], z: v.a[2] }, { x: v.b[0], z: v.b[2] });
  else if (Array.isArray(v)) {
    if (v.length >= 2 && typeof v[0] === 'number' && typeof v[1] === 'number' && v.length <= 3) out.push({ x: v[0], z: v[1] });
    else for (const e of v) circlesOf(e, out);
  } else if (v && typeof v === 'object') {
    if (typeof v.x === 'number' && typeof v.z === 'number') out.push({ x: v.x, z: v.z });
    else for (const e of Object.values(v)) circlesOf(e, out);
  }
  return out;
}

test('the places along the drive hand the car the circles their own game modules give, in main.js\'s order', async () => {
  const { places } = await game;
  assert.deepEqual(PLACE_ORDER, PLACE_NAMES);
  const core = createDriveCore(sliceText);
  const mine = core.placeContacts;
  assert.ok(mine, 'the slice carries the places\' circles');
  const record = slice.placeContacts;
  assert.deepEqual(Object.keys(record.places), PLACE_ORDER);
  // (the exporter's own check: every point 2 m along the drive's ways and 1 m across, out to where the drive turns the cab back)
  assert.ok(record.checked.points > 2e6 && record.checked.met > 20000, JSON.stringify(record.checked));
  for (const name of PLACE_ORDER) assert.ok(record.checked.each[name] > 100, `${name}: met at ${record.checked.each[name]} of the export's points`);
  let asked = 0, met = 0;
  for (const name of PLACE_ORDER) {
    const all = circlesOf(record.places[name]);
    const every = Math.max(1, Math.floor(all.length / 40));
    for (let i = 0; i < all.length; i += every) {
      const c = all[i];
      for (let dx = -6; dx <= 6; dx += 1.5) for (let dz = -6; dz <= 6; dz += 1.5) {
        const p = { x: c.x + dx, z: c.z + dz };
        if (nearestWay(core.ways, p.x, p.z).dist > record.checked.outM) continue;
        const want = theirs(places, name, p);
        assert.equal(JSON.stringify(mine.each[name](p)), JSON.stringify(want), `${name} at ${p.x.toFixed(2)}, ${p.z.toFixed(2)}`);
        // (and the whole: each place's list in turn)
        assert.equal(JSON.stringify(mine.nearby(p)), JSON.stringify(PLACE_ORDER.flatMap((n) => theirs(places, n, p))));
        asked++;
        if (want.length) met++;
      }
    }
  }
  console.log(`places: ${asked} places asked, ${met} by a place's circles`);
  assert.ok(met > 3000, `${met} of ${asked}`);
});

test('West Bluff\'s shop door swings as its visitor comes and goes, the same in the core as in the game', async () => {
  const { places } = await game;
  const core = createDriveCore(sliceText);
  const mine = core.placeContacts;
  const [lx, lz] = shopLeaf(0, 0.5);
  // (a cab standing 42 m off the door: near enough for the visit to run, out of the visitor's way; at
  // 9 m east and 3 m south it stands in their path and they wait for it, as in the game)
  const car = { x: lx + 30, z: lz + 30, heading: 0, speed: 0 };
  const probes = [];
  for (let dx = -4.5; dx <= 4.5; dx += 0.75) for (let dz = -4.5; dz <= 4.5; dz += 0.75) probes.push({ x: lx + dx, z: lz + dz });
  let open = 0, people = 0;
  for (let t = 0; t < 60 * 90; t++) {
    // (main.js: `westBluff.tick(walking.player ?? car,car,walking.player,DT)`; the core's step is the drive's)
    places.westBluff.tick(car, car, undefined, 1 / 60);
    mine.step(car, 1 / 60);
    if (t % 15) continue;
    assert.deepEqual(mine.shop(), places.westBluff.shopInfo(), `tick ${t}`);
    for (const p of probes) assert.equal(JSON.stringify(mine.each.westBluff(p)), JSON.stringify(places.westBluff.nearby(p)), `tick ${t} at ${p.x.toFixed(2)}, ${p.z.toFixed(2)}`);
    if (mine.shop().angle > 0.5) open++;
    if (mine.each.westBluff({ x: mine.shop().x, z: mine.shop().z }).some((o) => o.person)) people++;
  }
  assert.ok(open > 10 && people > 10, `the door opened (${open}) and the visitor was among the circles (${people})`);
  assert.ok(mine.shop().visits >= 1, 'a whole visit, out and back');
  // the cab's own list leaves the visitor out, as main.js `nearbyObjects(car).filter(o => !o.person)`
  const src = readFileSync(new URL('../core/drive-core.mjs', import.meta.url), 'utf8');
  assert.ok(src.includes('...(places ? places.nearby(car).filter((o) => !o.person) : [])'));
});

/**
 * Posts the cab can be driven at from 9 m straight on, over open ground: a bollard of Pier 41's plaza
 * and a rail post of the SkyStar's boarding queue ([place, index in its list, where the cab starts
 * from the post]; found once by trying each circle within reach of the ways from 16 sides: none of
 * the Little Embarcadero's has such a run, its posts stand on its deck).
 */
const POSTS = [['pier41Plaza', 15, [-9, 0]], ['skyStarBoarding', 0, [-8.31, 3.44]]];
const listOf = (name) => { const r = slice.placeContacts.places[name]; return r.obstacles ?? r.circles; };

test('a cab driven at a place\'s post stops at its circle, and with no places record drives on through', () => {
  const without = JSON.stringify({ ...slice, placeContacts: undefined });
  const run = (text, post, from) => {
    const c = createDriveCore(text);
    const heading = Math.atan2(post.x - from.x, -(post.z - from.z));
    c.placeCar({ x: from.x, z: from.z, heading, y: c.ground(from.x, from.z), speed: 0 });
    const fx = Math.sin(heading), fz = -Math.cos(heading);
    const events = [];
    for (let i = 0; i < 300; i++) { c.step({ throttle: 0.25, steer: 0 }); events.push(...c.takeEvents()); }
    return { along: (c.car.x - from.x) * fx + (c.car.z - from.z) * fz, hits: events.filter((e) => e.type === 'hit').length };
  };
  for (const [name, at, [ox, oz]] of POSTS) {
    const post = listOf(name)[at];
    const from = { x: post.x + ox, z: post.z + oz };
    const d = Math.hypot(post.x - from.x, post.z - from.z);
    const held = run(sliceText, post, from), through = run(without, post, from);
    assert.ok(Math.abs(held.along + CAR.halfLength - (d - post.r)) < 0.08, `${name} ${at}: the nose at the post's circle (${(held.along + CAR.halfLength).toFixed(3)} m on of ${(d - post.r).toFixed(3)})`);
    assert.ok(held.hits >= 1, `${name} ${at}: the cab struck it`);
    assert.ok(through.along > d + 2, `${name} ${at}: without the places it drives on (${through.along.toFixed(2)} m)`);
  }
});

test('the bundle meets the places exactly as the core module', () => {
  const context = vm.createContext(Object.create(null));
  vm.runInContext(readFileSync(BUNDLE_FILE, 'utf8'), context, { filename: 'DriveCore.js' });
  context.sliceText = sliceText;
  const bundled = vm.runInContext('FogCityDriveCore.createDriveCore(sliceText)', context);
  const module = createDriveCore(sliceText);
  const [lx, lz] = shopLeaf(0, 0.5);
  const car = { x: lx + 30, z: lz + 30, heading: 0, speed: 0 };
  for (let t = 0; t < 60 * 40; t++) {
    bundled.placeContacts.step(car, 1 / 60);
    module.placeContacts.step(car, 1 / 60);
  }
  assert.deepEqual(JSON.parse(JSON.stringify(bundled.placeContacts.shop())), module.placeContacts.shop());
  for (const name of PLACE_ORDER) {
    const c = circlesOf(slice.placeContacts.places[name])[0];
    for (const p of [{ x: c.x + 1, z: c.z }, { x: c.x, z: c.z - 2 }, { x: lx + 1, z: lz }]) assert.equal(JSON.stringify(bundled.placeContacts.nearby(p)), JSON.stringify(module.placeContacts.nearby(p)), `${name} at ${p.x}, ${p.z}`);
  }
});
