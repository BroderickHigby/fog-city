// The Powell–Hyde cable car line, which the race crosses at Hyde & Bay. The drive core runs the web
// game's own service (waterfront/cable-car: route.mjs, service.mjs) as its index.js glue runs it for
// main.js (core/cable-cars.mjs). This file holds it to that glue, index.js itself run beside the
// core: the slice's line is the line the game builds on its whole city, the same cars on every tick
// of a drive among the traffic, a race's hold, a car standing off the cab on its rails and the cab
// meeting its body, the traffic given the cars' points to give way to, and what the app is handed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import * as T from 'three';
import { createDriveCore, CABLE_CARS, CABLE_CAR_FIELDS, CABLE_CAR_TABLES } from '../core/drive-core.mjs';
import { restoreCableLine, cityCableLine, makeLift as coreLift } from '../core/cable-cars.mjs';
import { createBridge } from '../core/bridge.mjs';
import { BUNDLE_FILE } from '../tools/build-core.mjs';
import { sliceText, slice, city } from './traffic-city.mjs';
import { createCablecars, makeLift } from '../../waterfront/cable-car/index.js';
import { buildCableRoute, poseAt } from '../../waterfront/cable-car/route.mjs';
import { initialCableState, SERVICE } from '../../waterfront/cable-car/service.mjs';
import { CAR as CABLE_CAR } from '../../waterfront/cable-car/model.js';
import * as turnaroundSite from '../../waterfront/hyde-pier/turnaround-site.mjs';
import { roadGround } from '../../waterfront/crossings/streets.mjs';
import { signalAspect, SIGNAL_SLOT_S } from '../../src/sim/traffic-signals.ts';
import { railHoldFor } from '../../waterfront/race/rail-hold.mjs';
import { CAR } from '../../src/sim/car.ts';
import { DT, TICK_HZ } from '../../src/sim/contract.ts';

const line = restoreCableLine(slice.cableCars);
const plain = (route) => ({ ...route, path: { ...route.path, xs: Array.from(route.path.xs), zs: Array.from(route.path.zs), ys: Array.from(route.path.ys), s: Array.from(route.path.s) } });
/** index.js as main.js makes it on the game's whole city (`createCablecars(scene, { roads, ground, site: turnaroundSite, ... })`). */
async function gameLine() {
  const loaded = await city;
  const ground = (x, z) => roadGround(loaded.world, x, z);
  return { loaded, ground, game: createCablecars(new T.Scene(), { roads: loaded.roads, ground, site: turnaroundSite, quality: 'high' }) };
}
/** main.js step's cableVehicles: each moving traffic car as two circles along it, then the cab. */
function cableVehicles(core) {
  const out = [];
  const addVehicle = (st, hl = 2.3, hw = 0.95) => {
    const sx = Math.sin(st.heading), cz = -Math.cos(st.heading);
    out.push({ x: st.x + sx * hl * 0.55, z: st.z + cz * hl * 0.55, r: hw }, { x: st.x - sx * hl * 0.55, z: st.z - cz * hl * 0.55, r: hw });
  };
  for (const v of core.traffic?.vehicles ?? []) if (v.state && !v.taken && v.active !== false) addVehicle(v.state, v.model?.dimensions?.halfLength, v.model?.dimensions?.halfWidth);
  addVehicle(core.car, CAR.halfLength, CAR.halfWidth);
  return out;
}
/** main.js `guests` as the last tick left them (the core keeps what it has of them). */
const guestsOf = (core) => (core.crossings ? core.crossings.people : []).concat(core.transitPeople, core.trailFliers, core.residents);
const carsOf = (packed) => Array.from({ length: packed.length / CABLE_CAR_FIELDS.length }, (_, i) => Object.fromEntries(CABLE_CAR_FIELDS.map((f, k) => [f, packed[i * CABLE_CAR_FIELDS.length + k]])));
/** The Hyde & Bay crossing on the inbound track (Hyde St southbound), where the race crosses the line. */
const hydeBay = line.route.crossings.find((c) => c.street === 'Hyde St' && c.cross === 'Bay St' && c.s > line.route.outbound);

test('the slice carries the line the game builds on its whole city, and its signals change as main.js\'s intersections change them', async () => {
  const loaded = await city;
  const whole = buildCableRoute(loaded.roads, (x, z) => roadGround(loaded.world, x, z), turnaroundSite);
  assert.deepEqual(plain(line.route), plain(whole));
  assert.deepEqual(plain(cityCableLine(loaded.roads, (x, z) => roadGround(loaded.world, x, z), loaded.intersections.controls).route), plain(whole));
  assert.ok(hydeBay, 'the line crosses Bay St on Hyde St');
  // (the race's course over Hyde St at Bay St: the slice's own course passes the crossing)
  const course = slice.itinerary.edges.flatMap((e) => e.points);
  assert.ok(course.some(([x, z]) => Math.hypot(x - hydeBay.x, z - hydeBay.z) < 12), 'the course meets the line at Hyde & Bay');
  // Every signal of the line, through the phases of a junction of four groups, from a few starts.
  let checked = 0, red = 0;
  for (const [i, sg] of line.route.signals.entries()) {
    const phase = line.phases[i], control = loaded.intersections.controls.get(sg.node);
    assert.equal(phase === null, control?.approaches.get(sg.edge) === undefined, `signal ${sg.node} ${sg.edge}`);
    for (const start of [0, 12345, 400000]) for (let t = start; t < start + 8 * SIGNAL_SLOT_S * TICK_HZ; t += 7) {
      const want = signalAspect(loaded.intersections.controls, sg.node, sg.edge, t);
      const got = phase ? signalAspect(new Map([[sg.node, { node: sg.node, groupCount: phase.groupCount, greenSeconds: phase.greenSeconds, approaches: new Map([[sg.edge, phase.group]]) }]]), sg.node, sg.edge, t) : null;
      assert.equal(got, want);
      checked++;
      if (want === 'red') red++;
    }
  }
  assert.ok(red > checked / 4, 'the lights turn red');
  assert.deepEqual(coreLift(turnaroundSite)(hydeBay.x, hydeBay.z), makeLift(turnaroundSite)(hydeBay.x, hydeBay.z));
  for (const [x, z] of [[turnaroundSite.turntable[0] + 50, turnaroundSite.turntable[1]], [0, 0], [-2400, -1270]]) assert.equal(coreLift(turnaroundSite)(x, z), makeLift(turnaroundSite)(x, z));
  assert.equal(CABLE_CAR.height, CABLE_CARS.carHeight);
  console.log(`  ${line.route.path.count} points, ${line.route.stops.length} stops, ${line.route.signals.length} signals (${line.phases.filter(Boolean).length} with phases), ${checked} aspects checked`);
});

test('the core steps the game\'s own cable cars, index.js run beside it, on every tick of a drive among the traffic', async () => {
  const { loaded, game } = await gameLine();
  const core = createDriveCore(sliceText, { traffic: true });
  assert.deepEqual(core.cableCars.state, initialCableState(line.route, { cars: 6 }));
  assert.deepEqual(core.cableCars.state, game.state);
  const tables = () => game.info().tables.map((t) => t.angle);
  let guests = guestsOf(core), ran = 0, signal = 0, turned = 0;
  for (let t = 0; t < 150 * 60; t++) {
    core.stepAssist({ cruise: 13.41 });
    game.update({ dt: DT, vehicles: cableVehicles(core), people: guests, aspect: (node, edge) => signalAspect(loaded.intersections.controls, node, edge, t + 1), driven: null });
    game.view(core.car, DT);
    guests = guestsOf(core);
    assert.deepEqual(core.cableCars.state, game.state, `tick ${t + 1}`);
    if (t % 30 === 0) {
      // (what the cab and the traffic meet of them, and where the app draws them, as index.js has it)
      assert.deepEqual(core.cableCars.yieldPoints(), game.yieldPoints());
      for (const c of game.state.cars) {
        const p = game.pose(c.id);
        for (const [dx, dz] of [[0, 0], [5, -3], [-20, 8]]) assert.deepEqual(core.cableCars.nearby({ x: p.x + dx, z: p.z + dz }), game.nearby({ x: p.x + dx, z: p.z + dz }));
      }
      const cars = carsOf(core.cableCarsPacked());
      game.state.cars.forEach((c, i) => {
        const p = game.pose(c.id);
        assert.deepEqual([cars[i].x, cars[i].y, cars[i].z, cars[i].heading, cars[i].pitch, cars[i].v], [p.x, p.y, p.z, p.heading, p.pitch, c.v]);
        assert.equal(cars[i].pushing, c.mode === 'table' && c.table.phase === 'turn' ? 1 : 0);
        assert.equal(cars[i].table, c.mode === 'table' ? CABLE_CAR_TABLES.indexOf(c.table.id) : -1);
        if (cars[i].pushing) turned++;
      });
      assert.deepEqual(core.cableCarInfo().tables.map((tb) => +tb.heading.toFixed(3)), tables());
    }
    if (game.state.cars.some((c) => c.mode === 'run' && c.v > 4)) ran++;
    if (game.state.cars.some((c) => c.hold === 'signal')) signal++;
  }
  assert.ok(ran > 100 * 60 && signal > 30 * 60 && turned > 0, `ran ${ran}, held at a light ${signal}, turned ${turned}`);
  console.log(`  ${ran} ticks with a car at the cable's speed, ${signal} with one at a red light, ${turned} samples with one turning on a table`);
});

test('each car shows the board of its leg as index.js draws it, the Powell & Market board once it has turned at Hyde & Beach', async () => {
  const core = createDriveCore(sliceText);
  // index.js draw: near cars (within NEAR_M of the viewer) are drawn with the board of their leg, one
  // instanced mesh a board (the line's group: the track, the two tables, the near car's paint, metal
  // and glass, then the outbound and inbound boards).
  const scene = new T.Scene(), loaded = await city, ground = (x, z) => roadGround(loaded.world, x, z);
  const drawn = createCablecars(scene, { roads: loaded.roads, ground, site: turnaroundSite, quality: 'high' });
  const meshes = scene.children[0].children, boards = [6, 7];
  assert.deepEqual(boards.map((i) => meshes[i].material.map), [null, null], 'the boards (their pictures drawn on a page\'s canvas)');
  let checked = 0, inbound = 0;
  for (let t = 0; t < 120 * 60; t++) {
    core.step({ throttle: 0, steer: 0, handbrake: 1 });
    drawn.update({ dt: DT, vehicles: cableVehicles(core), people: [], aspect: () => null, driven: null });
    if (t % 97) continue;
    const cars = carsOf(core.cableCarsPacked());
    for (const viewer of cars) {
      drawn.view({ x: viewer.x, z: viewer.z }, 0);
      const near = cars.filter((c) => Math.hypot(c.x - viewer.x, c.z - viewer.z) < CABLE_CARS.nearM);
      assert.deepEqual([meshes[boards[0]].count, meshes[boards[1]].count], [near.filter((c) => !c.inbound).length, near.filter((c) => c.inbound).length]);
      checked++;
      inbound += viewer.inbound;
    }
  }
  assert.ok(checked > 100 && inbound > 10);
});

test('a race holds the cable cars short of its course from the grid, as race/index.js does with rail-hold.mjs, and a new drive lets them go', async () => {
  const { loaded, game } = await gameLine();
  const core = createDriveCore(sliceText);
  core.startRace({ rivals: 3, seed: 7 });
  game.setHold(railHoldFor(core.race.course));
  const held = railHoldFor(core.race.course);
  assert.ok(held(hydeBay.x, hydeBay.z), 'the race holds Hyde & Bay');
  let raced = 0;
  for (let t = 0; t < 200 * 60; t++) {
    core.stepRaceDriver({ boost: true });
    game.update({ dt: DT, vehicles: cableVehicles(core), people: guestsOf(core), aspect: (node, edge) => signalAspect(loaded.intersections.controls, node, edge, t + 1), driven: null });
    assert.deepEqual(core.cableCars.state, game.state, `tick ${t + 1}`);
    if (game.state.cars.some((c) => c.hold === 'race')) raced++;
    // (a car waiting for the race stands with its grip short of the course: only its nose may reach it)
    for (const c of game.state.cars) if (c.hold === 'race') { const grip = poseAt(line.route, c.s); assert.ok(!held(grip.x, grip.z), `car ${c.id} on the course at tick ${t + 1}`); }
  }
  assert.ok(raced > 60, `a car waited for the race ${raced} ticks`);
  core.reset();
  assert.deepEqual(core.cableCars.state, initialCableState(line.route, { cars: 6 }));
  for (let t = 0; t < 60 * 60; t++) core.step({ throttle: 0, steer: 0, handbrake: 1 });
  assert.ok(core.cableCars.state.cars.every((c) => c.hold !== 'race'), 'no car waits once the race is gone');
  console.log(`  a car waited for the race on ${raced} ticks`);
});

test('a cable car stands off the cab across its rails at Hyde & Bay, and the cab that drives into one is stopped by its body', async () => {
  const { loaded, game } = await gameLine();
  const core = createDriveCore(sliceText);
  // The cab across the southbound rails where the race crosses them, standing.
  const rail = poseAt(line.route, hydeBay.s);
  const across = rail.heading + Math.PI / 2;
  core.placeCar({ x: rail.x, y: core.ground(rail.x, rail.z), z: rail.z, heading: across, speed: 0 });
  let stood = -1;
  for (let t = 0; t < 240 * 60 && stood < 0; t++) {
    core.step({ throttle: 0, steer: 0, handbrake: 1 });
    game.update({ dt: DT, vehicles: cableVehicles(core), people: [], aspect: (node, edge) => signalAspect(loaded.intersections.controls, node, edge, t + 1), driven: null });
    assert.deepEqual(core.cableCars.state, game.state, `tick ${t + 1}`);
    const c = game.state.cars.find((k) => k.hold === 'obstacle' && k.v === 0);
    if (c) stood = t + 1;
  }
  assert.ok(stood > 0, 'a car came down to the cab and stood');
  const car = game.state.cars.find((k) => k.hold === 'obstacle');
  const nose = car.s + SERVICE.halfLength, gap = hydeBay.s - nose;
  assert.ok(car.s < hydeBay.s && gap > CAR.halfWidth && gap < CAR.halfWidth + 6, `the car stood ${gap.toFixed(2)} m short of the rail's middle under the cab`);
  // Now the cab rolls up the rails into the standing car's front.
  const front = poseAt(line.route, nose + 14);
  core.placeCar({ x: front.x, y: core.ground(front.x, front.z), z: front.z, heading: front.heading + Math.PI, speed: 7 });
  core.takeEvents();
  let hit = null, least = Infinity;
  for (let t = 0; t < 4 * 60; t++) {
    core.step({ throttle: 0.3, steer: 0, handbrake: 0 });
    for (const e of core.takeEvents()) if (e.type === 'hit') hit ??= e;
    const p = core.cableCars.nearby(core.car);
    for (const o of p) least = Math.min(least, Math.hypot(o.x - core.car.x, o.z - core.car.z) - o.r);
  }
  assert.ok(hit, 'the cab struck the car');
  const p = carsOf(core.cableCarsPacked()).find((_, i) => game.state.cars[i].id === car.id);
  const along = (core.car.x - p.x) * Math.sin(p.heading) + (core.car.z - p.z) * -Math.cos(p.heading);
  assert.ok(along > CABLE_CAR.length / 2, `the cab stayed in front of the car (${along.toFixed(2)} m from its middle)`);
  console.log(`  a car stood ${gap.toFixed(2)} m short of the cab after ${(stood / 60).toFixed(1)} s; the cab struck it at ${hit.speed.toFixed(1)} m/s and stopped ${along.toFixed(2)} m from its middle`);
});

test('the traffic and the guided cab are handed each cable car\'s points within 260 m with the people crossing, as main.js hands them movingPeople', async () => {
  const core = createDriveCore(sliceText, { traffic: true });
  // The cab beside the line on Bay St, standing, while the cars come and go.
  const rail = poseAt(line.route, hydeBay.s), side = rail.heading + Math.PI / 2;
  const at = { x: rail.x + Math.sin(side) * 24, z: rail.z - Math.cos(side) * 24 };
  core.placeCar({ x: at.x, y: core.ground(at.x, at.z), z: at.z, heading: side, speed: 0 });
  const update = core.traffic.update.bind(core.traffic);
  let given = null;
  core.traffic.update = (...args) => { given = args[3]; return update(...args); };
  let seen = 0;
  for (let t = 0; t < 150 * 60; t++) {
    const before = core.car;
    const want = core.cableCars.yieldPoints().filter((p) => Math.abs(p.x - before.x) < 260 && Math.abs(p.z - before.z) < 260);
    core.step({ throttle: 0, steer: 0, handbrake: 1 });
    const crossing = given.filter((p) => !p.cable), points = given.filter((p) => p.cable);
    assert.deepEqual(points, want, `tick ${t + 1}`);
    assert.deepEqual(given.slice(0, crossing.length), crossing, 'the people crossing first');
    if (points.length) seen++;
  }
  assert.ok(seen > 10 * 60, `a cable car was near ${seen} ticks`);
  console.log(`  ${seen} ticks with a cable car's points handed to the traffic`);
});

test('the app is handed the cable cars: the line\'s tables and view, and each car\'s pose; the bundle answers as the module', () => {
  const bridge = createBridge(sliceText);
  const info = JSON.parse(bridge.cableCars());
  assert.deepEqual(info.cars, [1, 2, 3, 4, 5, 6]);
  assert.deepEqual(info.tables.map((t) => t.id), ['powell', 'hyde']);
  assert.deepEqual(info.fields, CABLE_CAR_FIELDS);
  assert.deepEqual(info.view, { nearM: 170, peopleM: 140, viewM: 1400 });
  for (let t = 0; t < 600; t++) bridge.tick(0, 0, 0, 1);
  assert.equal(bridge.cableCarPoses().length, 6 * CABLE_CAR_FIELDS.length);
  const quiet = createBridge(sliceText, { cableCars: false });
  assert.equal(quiet.cableCars(), 'null');
  assert.equal(quiet.cableCarPoses().length, 0);
  const sandbox = { console };
  vm.runInNewContext(readFileSync(BUNDLE_FILE, 'utf8'), sandbox);
  const bundled = sandbox.FogCityDriveCore.createBridge(sliceText), plainBridge = createBridge(sliceText);
  assert.equal(bundled.cableCars(), plainBridge.cableCars());
  for (let t = 0; t < 300; t++) { bundled.tick(0, 0, 0, 1); plainBridge.tick(0, 0, 0, 1); }
  assert.deepEqual(Array.from(bundled.cableCarPoses()), Array.from(plainBridge.cableCarPoses()));
});
