// The kerb cars nearest the cab, drawn whole. The web game draws the kerb cars nearest its camera
// from its fleet's own car models in place of the kit's box car (street-life/real-cars.js, picked
// by street-life/index.js refresh). The drive core makes that choice for the app (KERB_WHOLE,
// 'kerbWhole' events). This file holds it to the game: its numbers to the game's own, the choice
// along the whole course to a plain count over every car of the record, and each whole car's
// placing to the game's own layer (createRealCars) drawing the same cars.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import * as THREE from 'three';
import { createDriveCore, KERB_WHOLE } from '../core/drive-core.mjs';
import { SCENERY_DIR } from '../tools/capture-scenery.mjs';
import { SCENE_DIR } from '../tools/export-scene.mjs';
import { SLICE_FILE } from '../tools/export-slice.mjs';
import { BUNDLE_FILE } from '../tools/build-core.mjs';
// (index.js brings the Marina Boulevard zone with it, as in the game)
import { RANGES } from '../../waterfront/street-life/index.js';
import { createRealCars, REAL_CAR_RANGE_M, REAL_CAR_MAX, REAL_CAR_ZONES, REAL_CAR_MODELS, realCarZone } from '../../waterfront/street-life/real-cars.js';
import { MARINA_CAR_ZONE } from '../../waterfront/marina-boulevard/car-zone.mjs';
import { kerbHeading } from '../../waterfront/street-life/kerb-cars.mjs';
import { PARKED_LEVEL } from '../../waterfront/parked-share.mjs';

const manifest = JSON.parse(readFileSync(new URL('scenery.json', SCENERY_DIR('embarcadero')), 'utf8'));
const scene = JSON.parse(readFileSync(new URL('scene.json', SCENE_DIR('embarcadero')), 'utf8'));
const sliceText = readFileSync(SLICE_FILE('embarcadero'), 'utf8');
const slice = JSON.parse(sliceText);
const listed = manifest.kerbCars;
const whole = (events) => events.filter((e) => e.type === 'kerbWhole');
const numbers = (a, b) => a - b;
// (parked-share.mjs PARKED_LEVEL: the game parks no cars today, its street life's kerb rows included (owner,
// 2026-12-25), so the scenery capture has no kerb cars and none is drawn whole: the tests of the choice wait
// for them, as kerb-cars.spec-node.mjs's do; the numbers and models are still held to the game's.)
const NONE_PARKED = PARKED_LEVEL === 0 && listed.cars.length === 0 ? `the game parks no cars today (parked-share.mjs PARKED_LEVEL ${PARKED_LEVEL})` : false;

/**
 * Which cars are whole for a cab where `core`'s is now, counted plainly over every car the core
 * has: the game's own zone test and numbers, the straight distance, the cars at or ahead of the
 * cab before those behind it, the nearest first.
 */
function chosen(core) {
  const car = core.car, fx = Math.sin(car.heading), fz = -Math.cos(car.heading);
  const zone = realCarZone(car.x, car.z);
  const range = zone?.range ?? REAL_CAR_RANGE_M, max = zone?.max ?? REAL_CAR_MAX;
  const ahead = [], behind = [];
  core.kerbCars.forEach((c, i) => {
    if (core.keptOut(c) || !REAL_CAR_MODELS[c.type]) return;
    const d = Math.hypot(c.x - car.x, c.y - car.y, c.z - car.z);
    if (!(d < range)) return;
    ((c.x - car.x) * fx + (c.z - car.z) * fz >= -c.half ? ahead : behind).push({ i, d });
  });
  const near = (a, b) => a.d - b.d || a.i - b.i;
  const order = [...ahead.sort(near), ...behind.sort(near)];
  return { set: order.slice(0, max).map((o) => o.i).sort(numbers), inRange: order.length, ahead: ahead.length, left: Math.max(0, ahead.length - max), max, zone };
}

test("the whole kerb cars' numbers and models are the game's own", () => {
  assert.equal(KERB_WHOLE.rangeM, REAL_CAR_RANGE_M);
  assert.equal(KERB_WHOLE.rangeM, RANGES.realNear, 'the range index.js draws them within');
  assert.equal(KERB_WHOLE.max, REAL_CAR_MAX);
  assert.deepEqual(REAL_CAR_ZONES, [MARINA_CAR_ZONE], 'the game\'s showcase streets');
  assert.deepEqual(KERB_WHOLE.zones, REAL_CAR_ZONES.map((z) => ({ box: [...z.box], range: z.range, max: z.max })));
  assert.equal(KERB_WHOLE.models, REAL_CAR_MODELS, 'the game\'s own table of a body\'s model');
  // every body the record parks has a model, and the scene a file for it
  const bodies = [...new Set(listed.cars.map((c) => c.type))].sort();
  for (const type of bodies) assert.ok(REAL_CAR_MODELS[type], `a model for the ${type}`);
  assert.deepEqual(Object.keys(scene.kerb.models), Object.keys(REAL_CAR_MODELS).sort());
  for (const [type, model] of Object.entries(scene.kerb.models)) {
    assert.equal(model.source, `public/models/waterfront-fleet/${REAL_CAR_MODELS[type]}.glb`);
    assert.ok(scene.files[model.file], `${model.file} is a file of the scene`);
  }
  // the app is told the same numbers, and each car's half length and paint as the game recorded them
  const core = createDriveCore(sliceText);
  assert.equal(core.kerbInfo(), null);
  core.furnish(manifest);
  const info = core.kerbInfo();
  if (NONE_PARKED) { assert.equal(info, null, 'no kerb cars, nothing to tell the app'); return; }
  assert.deepEqual(info.whole, { rangeM: 45, max: 12, stepM: 10, turn: 0.985, fit: [0.9, 1.1], zones: [{ box: [-4860, -1330, -3480, -1000], range: 80, max: 18 }], models: { ...REAL_CAR_MODELS } });
  assert.equal(info.cars.length, listed.cars.length);
  info.cars.forEach((c, i) => {
    assert.equal(c.id, listed.cars[i].id);
    assert.equal(c.half, listed.cars[i].half);
    assert.deepEqual(c.paint, listed.cars[i].color, `${c.id}: its paint`);
    assert.ok(c.paint.length === 3 && c.paint.every((v) => v >= 0 && v <= 1));
  });
});

test('along the whole course the cars drawn whole are the nearest the game would take, those ahead of the cab first, chosen again every ten metres', { skip: NONE_PARKED }, () => {
  const core = createDriveCore(sliceText);
  core.furnish(manifest);
  const first = whole(core.takeEvents());
  assert.equal(first.length, 1);
  assert.equal(first[0].reset, true, 'a new drive says the whole choice');
  assert.deepEqual(first[0].hide, []);
  assert.deepEqual(first[0].show, chosen(core).set);
  assert.ok(first[0].show.length > 0, 'kerb cars stand within range of the start');
  const shown = new Set(first[0].show), times = new Map(first[0].show.map((i) => [i, 1]));
  let at = { ...core.car }, events = 0, changes = 0, worst = 0, most = shown.size, inZone = 0, leftAhead = 0, mostInRange = 0, ticks = 0, stale = 0;
  for (let tick = 1; tick <= 60 * 60 * 10; tick++) {
    const frame = core.stepAssist({ cruise: 13.41, gas: 1, brake: 0, lane: 0 });
    ticks = tick;
    const said = whole(core.takeEvents());
    assert.ok(said.length <= 1, `tick ${tick}: one choice a tick`);
    const want = chosen(core);
    for (const e of said) {
      assert.equal(e.reset, false);
      assert.ok(e.show.length + e.hide.length > 0, 'said only when it changes');
      for (const i of e.hide) assert.ok(shown.delete(i), `tick ${tick}: hid ${i}, which was whole`);
      for (const i of e.show) { assert.ok(!shown.has(i), `tick ${tick}: showed ${i}, which was not`); shown.add(i); times.set(i, (times.get(i) ?? 0) + 1); }
      assert.deepEqual([...shown].sort(numbers), want.set, `tick ${tick}: the choice at route metre ${frame.routeS.toFixed(0)}`);
      events++; changes += e.show.length + e.hide.length; worst = Math.max(worst, e.show.length + e.hide.length);
      if (want.left) leftAhead++;
    }
    assert.deepEqual(core.kerbWhole, [...shown].sort(numbers), `tick ${tick}`);
    assert.ok(shown.size <= want.max, `tick ${tick}: ${shown.size} whole`);
    // Never staler than the game lets its own choice get: where the choice is not what a count
    // here and now gives, the cab is within the step, and the turn, of a place where it was.
    const car = core.car;
    if (JSON.stringify(want.set) === JSON.stringify(core.kerbWhole)) at = { ...car };
    else {
      stale++;
      assert.ok(Math.hypot(car.x - at.x, car.y - at.y, car.z - at.z) <= KERB_WHOLE.stepM * 1.02, `tick ${tick}: ${Math.hypot(car.x - at.x, car.z - at.z).toFixed(2)} m since the choice was right`);
      assert.ok(Math.cos(car.heading - at.heading) >= KERB_WHOLE.turn - 0.002, `tick ${tick}: turned ${(car.heading - at.heading).toFixed(3)} rad since`);
    }
    most = Math.max(most, shown.size); mostInRange = Math.max(mostInRange, want.inRange);
    if (want.zone) inZone++;
    if (frame.finished) break;
  }
  const again = [...times.values()].filter((n) => n > 1).length;
  console.log(`# whole kerb cars over the course: ${events} changes of the choice in ${ticks} ticks, ${changes} cars swapped (${worst} at most at once), ${times.size} cars whole at some time (${again} more than once), ${most} at most at once of ${mostInRange} in range; ${leftAhead} choices left a car ahead as a box; ${inZone} ticks in the Marina Boulevard zone; stale for ${stale} ticks`);
  assert.ok(events > 300 && events < 700, `${events} changes`);
  assert.equal(most, MARINA_CAR_ZONE.max, 'the course ends on Marina Boulevard, where the game draws more');
  assert.ok(inZone > 0);
  assert.ok(times.size > 500, `${times.size} cars whole at some time`);
  assert.ok(again < times.size * 0.1, `${again} cars swapped back and forth`);
});

test('the race clears its course of them at the grid, and a new drive says the choice afresh', { skip: NONE_PARKED }, () => {
  const core = createDriveCore(sliceText);
  core.furnish(manifest);
  const start = whole(core.takeEvents())[0].show;
  core.startRace({ rivals: 3, seed: 7 });
  const grid = whole(core.takeEvents());
  assert.equal(grid.length, 1);
  assert.equal(grid[0].reset, true);
  assert.deepEqual(grid[0].show, chosen(core).set);
  assert.ok(grid[0].show.every((i) => !core.keptOut(core.kerbCars[i])), 'none the race keeps off its street');
  assert.deepEqual(core.kerbWhole, grid[0].show);
  for (let t = 0; t < 600; t++) {
    core.stepAssist({ cruise: 13.41, gas: 1, brake: 0, lane: 0 });
    for (const e of whole(core.takeEvents())) assert.ok(e.show.every((i) => !core.keptOut(core.kerbCars[i])), `tick ${t}`);
  }
  core.reset();
  assert.deepEqual(whole(core.takeEvents()), [{ type: 'kerbWhole', reset: true, show: start, hide: [] }]);
});

test("the game's own layer draws the chosen cars, each where the app sets its model: at its kerb, and shoved", { skip: NONE_PARKED }, async () => {
  // The game's layer (real-cars.js createRealCars) with a plain block for each family's model, as
  // long and wide as the scene's file of it (its merge measures the model's length itself).
  const length = new Map(Object.entries(REAL_CAR_MODELS).map(([type, id]) => [id, scene.kerb.models[type]]));
  const layer = createRealCars(new THREE.Group(), {
    load: (id) => new THREE.Mesh(new THREE.BoxGeometry(length.get(id).width, 1.5, length.get(id).length), new THREE.MeshStandardMaterial({ name: 'paint' })),
  });
  const core = createDriveCore(sliceText, { context: {} });
  core.furnish({ kerbCars: listed });
  const info = core.kerbInfo();
  // (a first show starts each model's load, as in the game; they are in by the next turn of the loop)
  layer.show(Object.keys(REAL_CAR_MODELS).map((type) => core.kerbCars.find((c) => c.type === type)), MARINA_CAR_ZONE.max);
  await new Promise((done) => setImmediate(done));
  const turned = new THREE.Matrix4().makeRotationY(Math.PI);
  const poses = new Map();
  let compared = 0, fitted = [Infinity, -Infinity];
  /** The game's layer shows the core's choice; each car's instance is where the app's matrix puts the fleet's model. */
  function same(label) {
    const cars = core.kerbWhole.map((i) => core.kerbCars[i]);
    const drawn = layer.show(cars, MARINA_CAR_ZONE.max);
    assert.equal(drawn.size, cars.length, `${label}: the game draws every one of them whole`);
    for (const i of core.kerbWhole) {
      const c = core.kerbCars[i], slot = c.realSlot;
      const game = new THREE.Matrix4();
      slot.rec.meshes[0].getMatrixAt(slot.i, game);
      // (mergeFleetModel turns the fleet's model, whose nose is at -z, half a turn into the kit's frame)
      game.multiply(turned);
      const pose = poses.get(c.id) ?? info.cars[i], model = scene.kerb.models[c.type];
      const k = Math.min(info.whole.fit[1], Math.max(info.whole.fit[0], (2 * info.cars[i].half) / model.length));
      fitted = [Math.min(fitted[0], k), Math.max(fitted[1], k)];
      const app = new THREE.Matrix4().compose(new THREE.Vector3(pose.x, pose.y, pose.z),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(pose.pitch, -pose.heading, -pose.roll, 'YXZ')), new THREE.Vector3(k, 1, k));
      // (the game keeps its instances in single precision: a few tenths of a millimetre this far from the origin)
      app.elements.forEach((v, e) => assert.ok(Math.abs(game.elements[e] - v) < (e >= 12 ? 5e-4 : 2e-6), `${label}: ${c.id} element ${e}: ${game.elements[e]} for ${v}`));
      compared++;
    }
  }
  core.takeEvents();
  same('at the start');
  // drive on a while, then ram the car nearest the course's line
  for (let t = 0; t < 2400; t++) {
    core.stepAssist({ cruise: 13.41, gas: 1, brake: 0, lane: 0 });
    if (whole(core.takeEvents()).length) same(`tick ${t}`);
  }
  let best = null;
  for (const c of listed.cars) {
    const near = core.route.nearest(c.x, c.z);
    if (near.s > 100 && near.s < slice.drive.finish - 100 && (!best || near.dist < best.near.dist)) best = { c, near };
  }
  const heading = kerbHeading(best.c.angle), x = best.c.x - Math.sin(heading) * 12, z = best.c.z + Math.cos(heading) * 12;
  core.placeCar({ x, z, heading, y: core.ground(x, z), speed: 9 });
  const target = info.cars.findIndex((c) => c.id === best.c.id);
  let shoved = 0, wholeWhileShoved = 0;
  for (let t = 0; t < 420; t++) {
    core.step({ throttle: t < 60 ? 0.6 : 0, steer: 0 });
    const events = core.takeEvents();
    for (const e of events) if (e.type === 'kerb') { poses.set(e.id, e); if (e.id === best.c.id) { shoved++; if (core.kerbWhole.includes(target)) wholeWhileShoved++; } }
    if (t === 0) assert.ok(core.kerbWhole.includes(target), 'the car ahead of the cab is whole');
    if (events.some((e) => e.type === 'kerb' || e.type === 'kerbWhole')) same(`ramming, tick ${t}`);
  }
  assert.ok(shoved > 30, `the car was shoved for ${shoved} ticks`);
  assert.equal(wholeWhileShoved, shoved, 'and stayed whole through it');
  console.log(`# whole kerb cars against the game's layer: ${compared} placings, fitted by ${fitted[0].toFixed(3)} to ${fitted[1].toFixed(3)}; ${best.c.id} shoved whole for ${shoved} ticks`);
  assert.ok(fitted[0] >= 0.9 && fitted[1] <= 1.1 && fitted[1] > fitted[0]);
  layer.dispose();
});

test('the bundle chooses the whole cars in a bare JavaScript context exactly as the core module', { skip: NONE_PARKED }, () => {
  const context = vm.createContext(Object.create(null));
  vm.runInContext(readFileSync(BUNDLE_FILE, 'utf8'), context, { filename: 'DriveCore.js' });
  context.sliceText = sliceText;
  const bridge = vm.runInContext('FogCityDriveCore.createBridge(sliceText)', context);
  const module = createDriveCore(sliceText);
  const text = JSON.stringify({ kerbCars: listed });
  bridge.furnish(text);
  module.furnish(text);
  assert.equal(bridge.kerb(), JSON.stringify(module.kerbInfo()));
  assert.equal(bridge.events(), JSON.stringify(module.takeEvents()));
  let said = 0;
  for (let t = 0; t < 3600; t++) {
    bridge.tick(2, 13.41, 1, 0, 0, 0);
    module.stepAssist({ cruise: 13.41, gas: 1, brake: 0, lane: 0, boost: false });
    const events = module.takeEvents();
    assert.equal(bridge.events(), JSON.stringify(events), `tick ${t}`);
    said += whole(events).length;
  }
  assert.ok(said > 20, `${said} choices in a minute's drive`);
});
