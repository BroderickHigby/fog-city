// The Ferry Plaza farmers' market's stalls (waterfront/promenade/ferry-stalls.js): in the web game a
// car takes a stall apart since Dec 24, its canopy, its table and the five trays on it and the crates
// beside it each a thing of the knocks (view.js `ferryStalls(tents,surface,knocks)` adds the game's
// stallSource; main.js asks `ferryStallContacts(promenade?.state.tents, point, knocks)`, whose table
// fronts the knocks then leave to themselves). The drive core takes the stalls from the game's own
// module over the people record's tents and the crowd's surface; the scenery pack holds each part's
// triangles under its knock key, so the app lifts a struck part out of the market's one mesh and
// draws it where the core's "knock" events say. This file holds the core's stalls, the pack's parts
// and a stall struck by the cab to the game's own modules.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as T from 'three';
import { createDriveCore } from '../core/drive-core.mjs';
import { SLICE_FILE } from '../tools/export-slice.mjs';
import { PEOPLE_FILE } from '../tools/export-people.mjs';
import { SCENERY_DIR, MARKET_MESH } from '../tools/capture-scenery.mjs';
import { DT } from '../../src/sim/contract.ts';
import { CAR } from '../../src/sim/car.ts';
import { circleBlocked } from '../../src/sim/world.ts';
import { createKnocks } from '../../waterfront/knockables/knocks.mjs';
import { knockedMatrix } from '../../waterfront/knockables/pose.js';
import { CURB_BASE_LIFT } from '../../waterfront/curbs.mjs';
import { stallSource, stallParts, ferryStallContacts } from '../../waterfront/promenade/ferry-stalls.js';

const sliceText = readFileSync(SLICE_FILE('embarcadero'), 'utf8');
const peopleText = readFileSync(PEOPLE_FILE('embarcadero'), 'utf8');
const manifest = JSON.parse(readFileSync(new URL('scenery.json', SCENERY_DIR('embarcadero')), 'utf8'));

test('the market\'s stalls are the game\'s knockables, each part where stallSource stands it, and the pack holds each one apart under its key', () => {
  const bare = createDriveCore(sliceText);
  assert.deepEqual(bare.stallItems(), [], 'no stalls without the people record');
  const core = createDriveCore(sliceText);
  core.populate(peopleText);
  const tents = core.stallTents();
  assert.equal(tents.length, 12);
  // (view.js: `ferryStalls(tents,surface,knocks)`, `surface=state.surface`, the crowd's own: each part where the game's stallSource
  // stands it, the trays among the table's parts)
  const want = new Map();
  const game = stallSource(tents, core.crowd.surface);
  for (const t of tents) for (const item of game.near(t, 0)) for (const it of [item, ...(item.parts ?? [])]) want.set(it.key, { key: it.key, kind: it.kind, x: it.x, y: it.y, z: it.z, yaw: it.yaw });
  const mine = core.stallItems();
  assert.equal(mine.length, tents.reduce((n, _, i) => n + stallParts(i).length, 0));
  assert.equal(mine.length, 144);
  assert.deepEqual(new Map(mine.map((it) => [it.key, it])), want);
  // the pack: every part's triangles held under its key, about the place the core has it, and the whole market among them
  const packed = manifest.furnishings.market;
  assert.ok(packed, 'the pack holds the market\'s stalls apart (captured since Dec 31)');
  assert.deepEqual(packed.map((p) => p.id).sort(), mine.map((it) => it.key).sort());
  const byKey = new Map(mine.map((it) => [it.key, it]));
  for (const p of packed) {
    const it = byKey.get(p.id);
    assert.ok(Math.abs(p.x - it.x) < 1e-5 && Math.abs(p.y - it.y) < 1e-5 && Math.abs(p.z - it.z) < 1e-5, `${p.id}: where the core has it`);
    assert.ok(Math.abs(p.yaw - it.yaw) < 1e-5 && p.kind === it.kind, `${p.id}: turned as the core turns it`);
    assert.ok(p.triangles > 0, `${p.id} has triangles`);
  }
  assert.equal(packed.reduce((n, p) => n + p.triangles, 0), manifest.kinds[MARKET_MESH][1], 'every triangle of the market is one stall part\'s');
});

test('the cab driven at a stall takes it apart as the game\'s knocks do, and the app is told where each part lies as the game draws it', () => {
  // (the car the core's knocks take each tick, as its body step left it, and the people about as they stand then: the knocks stop a
  // body a step short of anyone, and the crowd walks on before the tick is over)
  let tapped = null, about = [];
  const core = createDriveCore(sliceText, { knockTap: (car) => {
    tapped = car;
    about = [...(core.crossings?.people ?? []), ...(core.crowd?.people ?? []), ...(core.streetWalkers?.nearby(car) ?? []).filter((p) => p.person)].map(({ x, z, r }) => ({ x, z, r }));
  } });
  core.populate(peopleText);
  const tents = core.stallTents();
  const tent = tents[0], cs = Math.cos(tent.heading), sn = Math.sin(tent.heading);
  const table = core.stallItems().find((it) => it.key === 'stall:0:table');
  // (from 9 m in front of its table, along the tent's own -z, the way its open side faces)
  const start = { x: table.x + 9 * sn, z: table.z - 9 * cs, heading: Math.atan2(-sn, -cs) };
  core.placeCar({ ...start, y: core.ground(start.x, start.z), speed: 0 });
  const fx = Math.sin(start.heading), fz = -Math.cos(start.heading);
  const along = () => (core.car.x - start.x) * fx + (core.car.z - start.z) * fz;
  // The game's own knockables beside the core's, as main.js makes them (`createKnocks({ floor: streetFloor, blocked, people:
  // (point) => peopleBy(point) })`, peopleBy over the crossings', the promenade crowd's and the street walkers' people within 20 m),
  // with the market's stalls as view.js adds them
  const peopleBy = (point) => about.filter((p) => Math.abs(p.x - point.x) < 20 && Math.abs(p.z - point.z) < 20);
  const game = createKnocks({ floor: (x, z) => core.ground(x, z) + CURB_BASE_LIFT + core.tireHeight(x, z), blocked: (x, z, r) => circleBlocked(core.world, x, z, r), people: peopleBy });
  game.add(stallSource(tents, core.crowd.surface));
  const yaw = new Map(core.stallItems().map((it) => [it.key, it.yaw]));
  // until the strike, the table's front is no wall to the cab: ferryStallContacts marks it with its key, and the knocks take it
  const front = ferryStallContacts(tents, table, game);
  assert.ok(front.length >= 5 && front.every((c) => c.knock) && front.some((c) => c.knock === 'stall:0:table'));
  let struck = -1, settled = -1, checked = 0;
  const told = new Map();
  for (let t = 0; t < 900 && settled < 0; t++) {
    core.step({ throttle: 0.25, steer: 0 });
    const events = core.takeEvents().filter((e) => e.type === 'knock');
    for (const e of events) assert.match(e.id, /^stall:0:/, `tick ${t}: only the stall struck moves`);
    const after = game.step(tapped, DT);
    if (struck < 0) {
      if (!game.knocked('stall:0:table')) { assert.equal(events.length, 0, `tick ${t}`); continue; }
      struck = t;
      assert.deepEqual([core.car.x, core.car.z, core.car.speed], [after.x, after.z, after.speed], 'the car after the blow, as the game\'s knocks leave it');
    }
    let moving = 0;
    for (const key of yaw.keys()) {
      const pose = game.pose(key);
      if (!pose) continue;
      const e = events.find((v) => v.id === key);
      if (!pose.rest) moving++;
      if (told.get(key) === true && pose.rest) { assert.ok(!e, `tick ${t}: ${key} lies still, told no more`); continue; }
      assert.ok(e, `tick ${t}: ${key} is told`);
      assert.equal(e.kind, pose.kind);
      assert.equal(e.rest, Boolean(pose.rest));
      // (ferry-stalls.js: the struck part's piece about its base at the stall's turn, drawn by knockedMatrix, piece-view.js; the
      // app's part, lifted out of the market's mesh, stands at its stall's turn already, so it is told q past it)
      const want = knockedMatrix(pose, new T.Matrix4()).multiply(new T.Matrix4().makeRotationY(-yaw.get(key)));
      const got = new T.Matrix4().makeTranslation(e.x, e.y, e.z).multiply(new T.Matrix4().makeRotationFromQuaternion(new T.Quaternion().fromArray(e.q)));
      for (let i = 0; i < 16; i++) assert.ok(Math.abs(got.elements[i] - want.elements[i]) < 1e-9, `tick ${t}: ${key}, element ${i} of its drawn pose`);
      told.set(key, Boolean(pose.rest));
      checked++;
    }
    if (struck >= 0 && !moving && !game.moving()) settled = t;
  }
  assert.ok(struck > 0 && struck < 200, `struck on tick ${struck}`);
  assert.ok(settled > struck, `the parts flew and slid for ${settled - struck} ticks`);
  const parts = [...told.keys()];
  assert.ok(parts.includes('stall:0:table') && parts.some((k) => /tray/.test(k)), `the table and its trays came off: ${parts.join(', ')}`);
  console.log(`market: stall 0 struck on tick ${struck}; ${parts.length} parts (${parts.map((k) => k.split(':')[2]).join(', ')}) told ${checked} times until all lay still on tick ${settled}; the cab ${along().toFixed(1)} m on`);
  // the cab was not held at the table's front, as the solid table held it (its nose at the table's circle, 9 m less 0.39 m)
  assert.ok(along() + CAR.halfLength > 9 + 0.5, `the cab went on through the stall (${(along() + CAR.halfLength).toFixed(2)} m on)`);
  // the struck table is gone from the car's contacts; a new drive stands every stall again, its table's front ahead again
  assert.equal(ferryStallContacts(tents, table, game).some((c) => c.knock === 'stall:0:table'), false);
  core.reset();
  let again = 0;
  core.placeCar({ ...start, y: core.ground(start.x, start.z), speed: 0 });
  for (let t = 0; t <= struck; t++) { core.step({ throttle: 0.25, steer: 0 }); again += core.takeEvents().filter((e) => e.type === 'knock').length; }
  assert.ok(again > 0, 'the stall stood again, to be struck again');
});
