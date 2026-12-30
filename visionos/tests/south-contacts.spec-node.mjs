// What the cab meets by the Ferry Building off the road: the south waterfront's lamp posts,
// benches, pier bollards and railings (waterfront/south-waterfront/index.js nearby, impact,
// resetLamps) and the Ferry Plaza market's tables (promenade/ferry-stalls.js ferryStallContacts).
// The core's (core/south-contacts.mjs, over the slice's `southContacts` and the people record's
// tents) is held to the game's own modules, run in Node on the whole city as main.js makes them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createDriveCore, STALLS } from '../core/drive-core.mjs';
import { createSouthContacts, stallContacts } from '../core/south-contacts.mjs';
import { SLICE_FILE } from '../tools/export-slice.mjs';
import { BUNDLE_FILE } from '../tools/build-core.mjs';
import { PEOPLE_FILE } from '../tools/export-people.mjs';
import { withoutPage } from '../tools/game-crowd.mjs';
import { PROP_SPECS } from '../../src/sim/props.ts';
import { CAR } from '../../src/sim/car.ts';
import { loadWorld } from '../../waterfront/world.mjs';
import { roadGround } from '../../waterfront/crossings/streets.mjs';
import { ferryStallContacts } from '../../waterfront/promenade/ferry-stalls.js';

const root = new URL('../../', import.meta.url);
const sliceText = readFileSync(SLICE_FILE('embarcadero'), 'utf8');
const slice = JSON.parse(sliceText);
const peopleText = readFileSync(PEOPLE_FILE('embarcadero'), 'utf8');
const read = (file) => readFileSync(new URL(`public/tiles/sf/${file}`, root));
/** The game's south waterfront on the whole city, as main.js makes it (sky.waterY is 0 as the game loads). */
const game = loadWorld(async (url) => new Response(read(url.split('/').at(-1)))).then(({ world, roads }) => withoutPage(async () => {
  const T = await import('three');
  const { createSouthWaterfront } = await import('../../waterfront/south-waterfront/index.js');
  return createSouthWaterfront(new T.Scene(), { world, ground: (x, z) => roadGround(world, x, z), roads, waterY: 0, quality: 'high', shadows: true, benchModels: true });
}));

test('what the cab and the race\'s cars meet of the south waterfront is what the game\'s module gives them', async () => {
  const south = await game;
  const core = createDriveCore(sliceText);
  assert.ok(core.southContacts, 'the slice carries the south waterfront\'s circles');
  assert.equal(slice.southContacts.cellM, 16);
  assert.ok(slice.southContacts.circles.length > 500 && slice.southContacts.lamps.length > 40, `${slice.southContacts.circles.length} circles, ${slice.southContacts.lamps.length} lamp posts`);
  // (the exporter's own check: every point 2 m along the course and 1 m across, out to where the drive turns the cab back)
  assert.ok(slice.southContacts.checked.points > 1e6 && slice.southContacts.checked.met > 50000);
  let asked = 0, met = 0;
  const same = (car) => {
    const want = south.nearby(car), got = core.southContacts.nearby(car);
    assert.equal(JSON.stringify(got), JSON.stringify(want), `at ${car.x.toFixed(2)}, ${car.z.toFixed(2)} at ${car.speed} m/s`);
    // (a rival meets each post standing, as the game's nearby gives a car at rest)
    assert.equal(JSON.stringify(core.southContacts.standing(car)), JSON.stringify(south.nearby({ x: car.x, z: car.z, speed: 0, lateral: 0 })));
    asked++;
    if (want.length) met++;
  };
  // round every lamp post the slice carries and every 20th other circle, standing and at a lamp-breaking
  // speed, where the drive can take the cab (the slice carries the cells within reach of that)
  const line = [];
  for (let s = slice.drive.from; s <= slice.drive.to; s += 4) line.push(core.route.at(s));
  const offCourse = (x, z) => Math.min(...line.map((p) => Math.hypot(p.x - x, p.z - z)));
  for (const [i, [x, z, , lamp]] of slice.southContacts.circles.entries()) {
    if (lamp < 0 && i % 20) continue;
    for (let dx = -20; dx <= 20; dx += 2) for (let dz = -20; dz <= 20; dz += 2) {
      if (offCourse(x + dx, z + dz) > slice.southContacts.checked.outM) continue;
      for (const speed of [0, 14]) same({ x: x + dx, z: z + dz, speed, lateral: 0 });
    }
  }
  // along the assisted drive to the finish, as the cab goes
  for (let i = 0, last; i < 60 * 600; i++) {
    last = core.stepAssist({ cruise: 13 });
    if (i % 10 === 0) same({ ...core.car });
    if (last.finished && Math.abs(last.speed) < 0.05) break;
  }
  console.log(`south waterfront: ${asked} places asked, ${met} near its circles`);
  assert.ok(met > 10000);
});

test('the market\'s tables are where the game\'s crowd put its tents, and stop the cab as the game\'s do', () => {
  const core = createDriveCore(sliceText);
  assert.deepEqual(core.stallTents(), [], 'no tents without the people record');
  core.populate(peopleText);
  const tents = core.stallTents();
  assert.equal(tents.length, 12);
  assert.deepEqual(STALLS, { reach: 10, tableZ: -0.85, across: [-0.88, -0.44, 0, 0.44, 0.88], r: 0.39 });
  let asked = 0, met = 0;
  for (const t of tents) for (let dx = -12; dx <= 12; dx += 0.5) for (let dz = -12; dz <= 12; dz += 0.5) {
    const p = { x: t.x + dx, z: t.z + dz };
    const want = ferryStallContacts(tents, p);
    assert.deepEqual(stallContacts(tents, p), want);
    asked++;
    if (want.length) met++;
  }
  assert.ok(met > 20000, `${met} of ${asked} places by a table`);
  // The cab driven at a table's front from 9 m stops with its nose at the table's circle; with no
  // people record (no tents) it drives on through.
  const run = (people, tent) => {
    const c = createDriveCore(sliceText);
    c.populate(people);
    const cs = Math.cos(tent.heading), sn = Math.sin(tent.heading);
    const front = { x: tent.x - STALLS.tableZ * sn, z: tent.z + STALLS.tableZ * cs };
    // (in front of the table: along the tent's own -z, the way its open side faces)
    const start = { x: front.x + 9 * sn, z: front.z - 9 * cs, heading: Math.atan2(-sn, -cs) };
    c.placeCar({ ...start, y: c.ground(start.x, start.z), speed: 0 });
    const fx = Math.sin(start.heading), fz = -Math.cos(start.heading);
    const events = [];
    for (let i = 0; i < 300; i++) { c.step({ throttle: 0.25, steer: 0 }); events.push(...c.takeEvents()); }
    return { along: (c.car.x - start.x) * fx + (c.car.z - start.z) * fz, hits: events.filter((e) => e.type === 'hit').length };
  };
  for (const i of [0, 6, 7, 11]) {
    const held = run(peopleText, tents[i]), through = run(null, tents[i]);
    assert.ok(Math.abs(held.along + CAR.halfLength - (9 - STALLS.r)) < 0.05, `tent ${i}: the nose at the table's circle (${(held.along + CAR.halfLength).toFixed(3)} m on)`);
    assert.ok(held.hits >= 1, 'the cab struck it');
    assert.ok(through.along > 12, `tent ${i}: without the market it drives on (${through.along.toFixed(2)} m)`);
  }
});

test('a lamp post of the south waterfront stops a slow car and goes over under a fast one, named by the piece the scenery draws', () => {
  // (one of the module's lamp posts, stood on the road 10 m ahead of the grid: the record as the slice carries it)
  const base = createDriveCore(sliceText);
  const grid = { x: base.car.x, z: base.car.z, heading: base.car.heading };
  const fx = Math.sin(grid.heading), fz = -Math.cos(grid.heading);
  const lamp = { id: 'test-lamp', x: grid.x + fx * 10, y: base.ground(grid.x + fx * 10, grid.z + fz * 10), z: grid.z + fz * 10 };
  const record = { source: slice.southContacts.source, cellM: slice.southContacts.cellM, circles: [[lamp.x, lamp.z, 0.18, 0]], lamps: [lamp] };
  const core = createDriveCore(JSON.stringify({ ...slice, southContacts: record }));
  const along = () => (core.car.x - grid.x) * fx + (core.car.z - grid.z) * fz;
  const roll = (speed) => core.placeCar({ ...grid, y: core.ground(grid.x, grid.z), speed });
  const drive = (ticks, throttle) => { const events = []; for (let t = 0; t < ticks; t++) { core.step({ throttle, steer: 0 }); events.push(...core.takeEvents()); } return events; };
  assert.equal(PROP_SPECS.lamp.breakSpeed, 6);
  // (rolling on at 4.5 m/s off the throttle: today's cab gathers past the post's break speed in 10 m even at a tenth of throttle)
  roll(4.5);
  let events = drive(360, 0);
  assert.ok(!events.some((e) => e.type === 'topple'), 'still standing under its break speed');
  assert.ok(along() < 10 - CAR.halfLength + 0.5, `the car is held short of it (${along().toFixed(2)} m on)`);
  roll(14);
  events = drive(240, 1);
  let fell = events.filter((e) => e.type === 'topple');
  assert.equal(fell.length, 1);
  assert.deepEqual([fell[0].id, fell[0].kind, fell[0].x, fell[0].z], ['south:test-lamp', 'lamp', lamp.x, lamp.z]);
  assert.ok(fell[0].nx * fx + fell[0].nz * fz > 0.9, 'pushed over the way the car was going');
  assert.equal(core.southContacts.fallen(), 1);
  assert.ok(along() > 12, 'and the car goes on past it');
  // the scenery pack draws it: the fall is named by that piece, after a new drive stands it again
  core.furnish({ lamps: [{ id: 'lamp@drawn', x: lamp.x + 0.01, y: lamp.y, z: lamp.z, style: 'south' }] });
  assert.equal(core.southContacts.fallen(), 0, 'furnish starts the drive again, the post standing');
  roll(14);
  events = drive(240, 1);
  fell = events.filter((e) => e.type === 'topple');
  assert.deepEqual(fell.map((e) => e.id), ['lamp@drawn']);
});

test('the bundle meets the market\'s tables and the south waterfront exactly as the core module', () => {
  const context = vm.createContext(Object.create(null));
  vm.runInContext(readFileSync(BUNDLE_FILE, 'utf8'), context, { filename: 'DriveCore.js' });
  context.sliceText = sliceText;
  context.peopleText = peopleText;
  const bundled = vm.runInContext('(() => { const c = FogCityDriveCore.createDriveCore(sliceText); c.populate(peopleText); return c; })()', context);
  const module = createDriveCore(sliceText);
  module.populate(peopleText);
  const tent = module.stallTents()[0];
  const cs = Math.cos(tent.heading), sn = Math.sin(tent.heading);
  const start = { x: tent.x + 9.85 * sn, z: tent.z - 9.85 * cs, heading: Math.atan2(-sn, -cs) };
  for (const c of [bundled, module]) c.placeCar({ ...start, y: module.ground(start.x, start.z), speed: 0 });
  for (let t = 0; t < 300; t++) {
    bundled.step({ throttle: 0.25, steer: 0 });
    module.step({ throttle: 0.25, steer: 0 });
    assert.deepEqual([bundled.car.x, bundled.car.z, bundled.car.speed], [module.car.x, module.car.z, module.car.speed], `tick ${t}`);
  }
  // and the circles round a south lamp post, standing and struck
  const [x, z] = slice.southContacts.circles.find((c) => c[3] >= 0);
  for (const speed of [0, 14]) assert.equal(JSON.stringify(bundled.southContacts.nearby({ x, z: z + 3, speed, lateral: 0 })), JSON.stringify(module.southContacts.nearby({ x, z: z + 3, speed, lateral: 0 })));
});
