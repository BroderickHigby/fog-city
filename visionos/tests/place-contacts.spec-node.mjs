// What the cab meets of the city's own places along the drive: West Bluff's riprap, rails and shop
// door, the lagoon walk's edge, the Hyde Street turnaround and its park sign, the Hyde Street pier,
// the bakery court, the wharf's crab wheel sign, the SkyStar boarding, Pier 41's plaza and the Little
// Embarcadero (main.js nearbyObjects, `...westBluff.nearby(point), ... ...littleEmbarcadero.nearby(point)`).
// The core's (core/place-contacts.mjs, over the slice's `placeContacts`) is held to the game's own
// modules, made in Node on the whole city as main.js makes them (tools/game-places.mjs); so are the
// people two of them keep, the lagoon walk's ten walkers and West Bluff's shop visitor, tick for tick.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createDriveCore, nearestWay, PEOPLE_ROW } from '../core/drive-core.mjs';
import { PLACE_ORDER, createPlaceContacts } from '../core/place-contacts.mjs';
import { SLICE_FILE } from '../tools/export-slice.mjs';
import { BUNDLE_FILE } from '../tools/build-core.mjs';
import { gamePlaces, PLACE_NAMES } from '../tools/game-places.mjs';
import { CAR } from '../../src/sim/car.ts';
import { loadWorld } from '../../waterfront/world.mjs';
import { shopLeaf } from '../../waterfront/marine-drive/west-bluff-site.mjs';
import { createKnocks } from '../../waterfront/knockables/knocks.mjs';
import { meshGroundHeight } from '../../src/sim/world.ts';
import { withoutPage } from '../tools/game-crowd.mjs';

const root = new URL('../../', import.meta.url);
const sliceText = readFileSync(SLICE_FILE('embarcadero'), 'utf8');
// (the people record by its path: tools/export-people.mjs loads the lagoon walk itself, before the hook)
const PEOPLE_FILE = (name) => new URL(`../FogCityVision/Resources/${name}.people.json`, import.meta.url);
const slice = JSON.parse(sliceText);
const read = (file) => readFileSync(new URL(`public/tiles/sf/${file}`, root));
// (and, as wharf-west/index.js widens it, the Hyde pier's list goes on with Jefferson Street's props, their
// stands loosened as wharf/index.js loosens them: core/jefferson.mjs, held to the game's in jefferson.spec-node.mjs)
const game = loadWorld(async (url) => new Response(read(url.split('/').at(-1)))).then(async (loaded) => {
  const made = await gamePlaces(loaded);
  const street = await withoutPage(async () => {
    const G = await import('three');
    const { jeffersonSteps } = await import('../../waterfront/wharf-west/jefferson.js');
    const { runSteps } = await import('../../waterfront/air-perf/steps.mjs');
    return runSteps(jeffersonSteps(new G.Group(), (x, z) => meshGroundHeight(loaded.world, x, z)));
  });
  street.loosen(createKnocks());
  const own = made.places.hydePier.nearby;
  made.places.hydePier.nearby = (p) => [...own(p), ...street.nearby(p)];
  return made;
});
/** The game's list for one place (the lagoon walk's walkers among it, where they stand). */
const theirs = (places, name, p) => places[name].nearby(p);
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
  // (the lagoon walk's walkers among its circles, where they stand before anyone has stepped them)
  assert.ok(mine.lagoon.length === 10 && mine.lagoon.every((w) => theirs(places, 'lagoonWalk', w).some((o) => o.person && o.x === w.x && o.z === w.z)));
});

test('the lagoon walk\'s walkers walk their lanes, turn at the ends and wait for the cab, tick for tick as the game\'s own', async () => {
  const { places, ground } = await game;
  // (the game's lagoon walk here stands on the road's ground, as tools/game-places.mjs makes it, so the core's
  // walkers get the same: in the drive their ground is main.js's, the kerb tops before the road)
  const mine = createPlaceContacts(slice.placeContacts, { ground, walkway: ground });
  const fields = (w) => ({ id: w.id, x: w.x, y: w.y, z: w.z, heading: w.heading, v: w.v, travel: w.travel, type: w.type, tote: w.tote });
  assert.deepEqual(mine.lagoon.map(fields), places.lagoonWalk.people.map(fields), 'placed alike before the first tick');
  // (a cab standing across the first route's lane, by its middle point: walkers on that side wait behind
  // it, and those behind them in turn; the second route's walk on round it)
  const car = { x: -2046, z: -1405.6, heading: Math.PI / 2, speed: 0 };
  const LANE = slice.placeContacts.places.lagoonWalk.lane, half = (w) => w.path.length + Math.PI * LANE;
  const side = new Map();
  let waits = 0, walks = 0, turned = 0;
  for (let t = 0; t < 60 * 120; t++) {
    // (main.js: `const lagoonVisitors=lagoonWalk.tick(walking.player ?? car,car,walking.player,DT);`)
    const want = places.lagoonWalk.tick(car, car, undefined, 1 / 60);
    mine.step(car, 1 / 60);
    if (t % 15) continue;
    assert.deepEqual(mine.visitors().map(fields), want.map(fields), `tick ${t}`);
    for (const w of want) {
      if (w.v === 0) waits++; else walks++;
      // (which way along: out on the one lane, or back on the other after the turn)
      const back = w.travel % (2 * half(w)) > half(w);
      if (side.has(w.id) && side.get(w.id) !== back) turned++;
      side.set(w.id, back);
    }
  }
  console.log(`lagoon walk: ${waits} waits, ${walks} walking, ${turned} turns at a lane's end`);
  assert.ok(waits > 50 && walks > 1000 && turned > 10, `some waited behind the cab (${waits}), the rest walked (${walks}) and turned at the lanes' ends (${turned})`);
  // (far off, the walk keeps its walkers home: none among the visitors)
  mine.step({ x: -1500, z: -1000, heading: 0, speed: 0 }, 1 / 60);
  assert.deepEqual(mine.visitors(), []);
  assert.deepEqual(places.lagoonWalk.tick({ x: -1500, z: -1000 }, { x: -1500, z: -1000 }, undefined, 1 / 60), []);
  // the drive's own: their ground main.js's, the kerb tops before the road
  const src = readFileSync(new URL('../core/drive-core.mjs', import.meta.url), 'utf8');
  assert.ok(src.includes('ground, walkway: (x, z) => routeStoneTop(x, z) ?? sides?.stoneTop(x, z) ?? ground(x, z),'));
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
    const out = places.westBluff.tick(car, car, undefined, 1 / 60);
    mine.step(car, 1 / 60);
    if (t % 15) continue;
    assert.deepEqual(mine.shop(), places.westBluff.shopInfo(), `tick ${t}`);
    // (the visitor among the crowd's guests, on the hut's floor and its ramp as west-bluff.js deckAt has them)
    assert.deepEqual(JSON.parse(JSON.stringify(mine.visitors())), JSON.parse(JSON.stringify(out)), `tick ${t}: the visitor`);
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
  for (const car of [{ x: lx + 30, z: lz + 30, heading: 0, speed: 0 }, { x: -2046, z: -1405.6, heading: Math.PI / 2, speed: 0 }]) {
    for (let t = 0; t < 60 * 40; t++) {
      bundled.placeContacts.step(car, 1 / 60);
      module.placeContacts.step(car, 1 / 60);
    }
    assert.deepEqual(JSON.parse(JSON.stringify(bundled.placeContacts.visitors())), JSON.parse(JSON.stringify(module.placeContacts.visitors())));
  }
  assert.ok(module.placeContacts.visitors().length === 10, 'the lagoon walkers out by the second cab');
  assert.deepEqual(JSON.parse(JSON.stringify(bundled.placeContacts.shop())), module.placeContacts.shop());
  for (const name of PLACE_ORDER) {
    const c = circlesOf(slice.placeContacts.places[name])[0];
    for (const p of [{ x: c.x + 1, z: c.z }, { x: c.x, z: c.z - 2 }, { x: lx + 1, z: lz }]) assert.equal(JSON.stringify(bundled.placeContacts.nearby(p)), JSON.stringify(module.placeContacts.nearby(p)), `${name} at ${p.x}, ${p.z}`);
  }
});

test('the lagoon walk\'s walkers are among the people drawn by the wharf, each in the look the game gives them', () => {
  const core = createDriveCore(sliceText);
  core.populate(readFileSync(PEOPLE_FILE('embarcadero'), 'utf8'));
  // (the looks end with the places' own people: the lagoon walk's ten, then West Bluff's shop visitor)
  const record = JSON.parse(readFileSync(PEOPLE_FILE('embarcadero'), 'utf8')).figures.visitors;
  assert.deepEqual(record.map((row) => row[0]), [760100, 760101, 760102, 760103, 760104, 760105, 760106, 760107, 760108, 760109, 760210]);
  const from = core.peopleInfo().looks.length - record.length, W = PEOPLE_ROW.length;
  assert.deepEqual(core.peopleInfo().looks.slice(from), record.map((row) => row.slice(1)));
  // (the cab standing on the nearest way to the walk's first path, which runs 9 m off it)
  const near = nearestWay(core.ways, -2046, -1405.2);
  assert.ok(near.dist < 15, `${near.way.id} ${near.dist.toFixed(1)} m off`);
  const at = near.way.route.at(near.s, 0);
  core.placeCar({ x: at.x, z: at.z, heading: at.heading, y: core.ground(at.x, at.z), speed: 0 });
  const seen = new Set();
  for (let t = 0; t < 60 * 10; t++) {
    core.step({ throttle: 0, brake: 1, steer: 0 });
    core.takeEvents();
    if (t % 30) continue;
    const rows = core.peoplePacked();
    for (let i = 0; i < rows.length; i += W) {
      if (rows[i] < from || rows[i] - from >= 10) continue;
      const walker = core.placeContacts.lagoon[rows[i] - from];
      seen.add(walker.id);
      // (drawn where the walk has them, at their feet's height, facing their way)
      assert.deepEqual([rows[i + 4], rows[i + 6]].map((v) => +v.toFixed(3)), [walker.x, walker.z].map((v) => +v.toFixed(3)), `walker ${walker.id}`);
      assert.ok(Math.abs(rows[i + 5] - walker.y) < 1e-3, `walker ${walker.id} at their height`);
    }
  }
  assert.ok(seen.size >= 8, `${seen.size} of the ten walkers drawn`);
});

