// The F line's two streetcars on the Fisherman's Wharf loop (since Dec 30). The drive core runs the web
// game's own service (waterfront/wharf-streetcar: route.mjs, service.mjs) as its index.js glue runs it
// for main.js (core/wharf-streetcars.mjs). This file holds it to that glue, index.js itself run beside
// the core on the game's whole-city ground: the slice's ground under the rails is the game's, the same
// cars on every tick of a drive among the traffic, the Wharf sprint's hold, a car standing off the cab
// on its rails and the cab meeting its body and the overhead poles, the traffic given the cars' points
// to give way to, and what the app is handed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import * as T from 'three';
import { createDriveCore } from '../core/drive-core.mjs';
import { WHARF_CARS, WHARF_CAR_FIELDS, WHARF_POLES, WHARF_RAIL_LIFT, wharfBoxDistance } from '../core/wharf-streetcars.mjs';
import { createBridge } from '../core/bridge.mjs';
import { BUNDLE_FILE } from '../tools/build-core.mjs';
import { sliceText, city } from './traffic-city.mjs';
import { createWharfStreetcars, POLES, RAIL_LIFT, boxDistance } from '../../waterfront/wharf-streetcar/index.js';
import { pathAt } from '../../waterfront/wharf-streetcar/route.mjs';
import { initialState, carPose, HALF } from '../../waterfront/wharf-streetcar/service.mjs';
import { SERVICE, CARS, BOX } from '../../waterfront/wharf-streetcar/site.mjs';
import { railHoldFor } from '../../waterfront/race/rail-hold.mjs';
import { meshGroundHeight } from '../../src/sim/world.ts';
import { CAR } from '../../src/sim/car.ts';
import { DT } from '../../src/sim/contract.ts';

/** index.js as main.js makes it on the game's whole city (`createWharfStreetcars(scene, { ground: terrainGround, quality })`). */
async function gameLoop() {
  const loaded = await city;
  const ground = (x, z) => meshGroundHeight(loaded.world, x, z);
  return { loaded, ground, game: createWharfStreetcars(new T.Scene(), { ground, quality: 'high' }) };
}
/** main.js step's cableVehicles, which the Wharf cars are handed too: each moving traffic car as two circles along it, then the cab. */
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
const carsOf = (packed) => Array.from({ length: packed.length / WHARF_CAR_FIELDS.length }, (_, i) => Object.fromEntries(WHARF_CAR_FIELDS.map((f, k) => [f, packed[i * WHARF_CAR_FIELDS.length + k]])));
/** What the cab's step and the traffic meet of the cars, as plain numbers (a car's circles carry its body). */
const plainNearby = (list) => list.map((o) => ({ ...o, body: o.body ? { ...o.body, box: { ...o.body.box } } : undefined }));

test('the core mirrors index.js: its poles, rail lift and box, and the slice\'s ground under the rails is the game\'s', async () => {
  assert.deepEqual(WHARF_POLES, POLES);
  assert.equal(WHARF_RAIL_LIFT, RAIL_LIFT);
  for (const [x, z] of [[-1800, -1400], [-2200, -1300], [-1500, -1500], [-1900, -1100]]) assert.equal(wharfBoxDistance(x, z), boxDistance(x, z));
  const { game, ground } = await gameLoop();
  const core = createDriveCore(sliceText);
  assert.ok(core.wharfStreetcars, 'the drive runs the Wharf loop');
  assert.deepEqual(core.wharfStreetcars.path, game.path);
  // (under every metre of the rails, and under each pole's foot, the drive's terrain is the whole city's)
  let worst = 0;
  for (let s = 0; s < game.path.length; s += 1) {
    const p = pathAt(game.path, s);
    for (const u of [-1.05, 0, 1.05]) {
      const x = p.x - p.tz * u, z = p.z + p.tx * u;
      worst = Math.max(worst, Math.abs(meshGroundHeight(core.world, x, z) - ground(x, z)));
    }
  }
  for (const pole of POLES) worst = Math.max(worst, Math.abs(meshGroundHeight(core.world, pole.x, pole.z) - ground(pole.x, pole.z)));
  assert.ok(worst < 1e-9, `the ground under the loop differs by ${worst} m`);
  // (and so the cars stand where the game stands them)
  assert.deepEqual(carsOf(core.wharfStreetcarsPacked()).map((c) => [c.x, c.y, c.z, c.heading, c.pitch]), game.state.cars.map((c) => {
    const p = carPose(game.path, c, (x, z) => ground(x, z) + RAIL_LIFT);
    return [p.x, p.y, p.z, p.heading, p.pitch];
  }));
});

test('the core steps the game\'s own Wharf cars, index.js run beside it, on every tick of a drive among the traffic', async () => {
  const { game } = await gameLoop();
  const core = createDriveCore(sliceText, { traffic: true });
  assert.deepEqual(core.wharfStreetcars.state, initialState(game.path, CARS));
  assert.deepEqual(core.wharfStreetcars.state, game.state);
  let guests = guestsOf(core), ran = 0, dwelt = 0, open = 0, stops = new Set(), met = 0;
  for (let t = 0; t < 240 * 60; t++) {
    core.stepAssist({ cruise: 13.41 });
    const vehicles = cableVehicles(core);
    game.update({ dt: DT, vehicles, people: guests });
    guests = guestsOf(core);
    assert.deepEqual(core.wharfStreetcars.state, game.state, `tick ${t + 1}`);
    for (const v of vehicles) if (boxDistance(v.x, v.z) < WHARF_CARS.obstacleM) met++;
    if (t % 30 === 0) {
      // (what the cab and the traffic meet of them, and where the app draws them, as index.js has it)
      assert.deepEqual(core.wharfStreetcars.yieldPoints(), game.yieldPoints());
      const cars = carsOf(core.wharfStreetcarsPacked());
      game.state.cars.forEach((c, i) => {
        const p = carPose(game.path, c, (x, z) => meshGroundHeight(core.world, x, z) + RAIL_LIFT);
        for (const [dx, dz] of [[0, 0], [5, -3], [-20, 8], [38, 0]]) assert.deepEqual(plainNearby(core.wharfStreetcars.nearby({ x: p.x + dx, z: p.z + dz })), plainNearby(game.nearby({ x: p.x + dx, z: p.z + dz })));
        assert.deepEqual([cars[i].x, cars[i].y, cars[i].z, cars[i].heading, cars[i].pitch, cars[i].v], [p.x, p.y, p.z, p.heading, p.pitch, c.v]);
        assert.equal(cars[i].open, c.mode === 'dwell' ? c.door : 0);
        assert.equal(cars[i].away, c.away ? 1 : 0);
        if (cars[i].open > 0.99) open++;
      });
    }
    for (const c of game.state.cars) {
      if (c.mode === 'run' && c.v > SERVICE.top - 0.1) ran++;
      if (c.mode === 'dwell') { dwelt++; stops.add(c.last); }
    }
  }
  assert.ok(ran > 60 * 60 && dwelt > 30 * 60 && open > 10 && stops.size === 3, `ran ${ran}, dwelt ${dwelt}, open ${open}, stops ${[...stops]}`);
  console.log(`  ${ran} car-ticks at the line's top speed, ${dwelt} at a stop (all ${stops.size} stops), ${open} samples with the doors wide open; ${met} vehicle circles came near the loop`);
});

test('the Wharf sprint holds the cars short of its course from the grid, a car on the held street goes off it, and a new drive lets them go', async () => {
  const { game } = await gameLoop();
  const core = createDriveCore(sliceText);
  core.startRace({ course: 'wharf', rivals: 3, seed: 7 });
  const held = railHoldFor(core.race.course);
  game.setHold(held);
  assert.ok(game.path.pts.some(([x, z]) => held(x, z)), 'the sprint holds part of the loop');
  let short = 0, away = 0;
  for (let t = 0; t < 200 * 60; t++) {
    core.stepRaceDriver({ boost: true });
    if (!core.race) game.setHold(null);
    game.update({ dt: DT, vehicles: cableVehicles(core), people: guestsOf(core) });
    assert.deepEqual(core.wharfStreetcars.state, game.state, `tick ${t + 1}`);
    for (const c of game.state.cars) {
      if (c.away) { away++; continue; }
      // (a car that is not away never stands on the held street)
      for (let d = -HALF; d <= HALF; d += HALF / 3) { const p = pathAt(game.path, c.s + d); if (core.race) assert.ok(!held(p.x, p.z), `car ${c.id} on the course at tick ${t + 1}`); }
      if (c.v === 0 && c.mode === 'run') short++;
    }
    // (and an away car is no obstacle: the cab and the rivals meet only the poles and the cars on the street)
    if (t % 60 === 0) for (const c of game.state.cars.filter((k) => k.away)) {
      const p = carPose(game.path, c, (x, z) => meshGroundHeight(core.world, x, z) + RAIL_LIFT);
      assert.ok(core.wharfStreetcars.nearby(p).every((o) => !o.body || o.body.key !== c.id), `away car ${c.id} is solid`);
    }
  }
  assert.ok(short + away > 60, `cars waited short of the race ${short} car-ticks and stood off the street ${away}`);
  core.reset();
  assert.deepEqual(core.wharfStreetcars.state, initialState(game.path, CARS));
  for (let t = 0; t < 30 * 60; t++) core.step({ throttle: 0, steer: 0, handbrake: 1 });
  assert.ok(core.wharfStreetcars.state.cars.every((c) => !c.away && c.v > 0 || c.mode === 'dwell'), 'the cars run again once the race is gone');
  console.log(`  cars waited short of the sprint ${short} car-ticks and stood off its street ${away}`);
});

test('a Wharf car stands off the cab on its rails, the cab that drives into one is stopped by its body, and the overhead poles are posts', async () => {
  const { game } = await gameLoop();
  const core = createDriveCore(sliceText);
  // The cab across the westbound rails on Jefferson St, east of the Taylor St stop, standing.
  const stop = game.path.stops[0], at = pathAt(game.path, stop.s - 60);
  core.placeCar({ x: at.x, y: core.ground(at.x, at.z), z: at.z, heading: at.heading + Math.PI / 2, speed: 0 });
  let stood = -1;
  for (let t = 0; t < 400 * 60 && stood < 0; t++) {
    core.step({ throttle: 0, steer: 0, handbrake: 1 });
    game.update({ dt: DT, vehicles: cableVehicles(core), people: [] });
    assert.deepEqual(core.wharfStreetcars.state, game.state, `tick ${t + 1}`);
    const c = game.state.cars.find((k) => k.v === 0 && k.mode === 'run' && Math.hypot(carPose(game.path, k, () => 0).x - at.x, carPose(game.path, k, () => 0).z - at.z) < 30);
    if (c) stood = t + 1;
  }
  assert.ok(stood > 0, 'a car came up to the cab and stood');
  const car = game.state.cars.find((k) => k.v === 0 && k.mode === 'run');
  const sCab = game.path.s[game.path.pts.reduce((b, [x, z], i, a) => (Math.hypot(x - at.x, z - at.z) < Math.hypot(a[b][0] - at.x, a[b][1] - at.z) ? i : b), 0)];
  const gap = (((sCab - (car.s + HALF)) % game.path.length) + game.path.length) % game.path.length;
  // (service.mjs obstacleAhead looks a metre at a time for a point within half a metre along: the nose stops SERVICE.short short of that)
  assert.ok(gap > SERVICE.short - 1 && gap < SERVICE.short + 1.5, `the car stood ${gap.toFixed(2)} m short of the cab's middle`);
  // Now the cab drives along the rails into the standing car's front.
  const front = pathAt(game.path, car.s + HALF + 14);
  core.placeCar({ x: front.x, y: core.ground(front.x, front.z), z: front.z, heading: front.heading + Math.PI, speed: 7 });
  core.takeEvents();
  let hit = null;
  for (let t = 0; t < 4 * 60; t++) {
    core.step({ throttle: 0.3, steer: 0, handbrake: 0 });
    for (const e of core.takeEvents()) if (e.type === 'hit') hit ??= e;
  }
  assert.ok(hit, 'the cab struck the car');
  const p = carsOf(core.wharfStreetcarsPacked())[game.state.cars.indexOf(car)];
  const along = (core.car.x - p.x) * Math.sin(p.heading) + (core.car.z - p.z) * -Math.cos(p.heading);
  assert.ok(along > HALF, `the cab stayed in front of the car (${along.toFixed(2)} m from its middle)`);
  // And a pole: the cab driven at one beside the rails does not pass through it.
  const pole = POLES.find((q) => q.u < 4 && Math.abs(pathAt(game.path, q.s).tx) > 0.95);
  const back = { x: pole.x + (pole.x - pole.hx) * 0 - Math.sign(pathAt(game.path, pole.s).tx) * 12, z: pole.z };
  core.placeCar({ x: back.x, y: core.ground(back.x, back.z), z: back.z, heading: Math.atan2(pole.x - back.x, -(pole.z - back.z)), speed: 6 });
  core.takeEvents();
  let poleHit = null, least = Infinity;
  for (let t = 0; t < 4 * 60; t++) {
    core.step({ throttle: 0.4, steer: 0, handbrake: 0 });
    for (const e of core.takeEvents()) if (e.type === 'hit') poleHit ??= e;
    least = Math.min(least, Math.hypot(core.car.x - pole.x, core.car.z - pole.z));
  }
  assert.ok(poleHit, 'the cab struck the pole');
  assert.ok(least > CAR.halfLength * 0.6, `the cab's middle came ${least.toFixed(2)} m from the pole`);
  console.log(`  a car stood ${gap.toFixed(2)} m short of the cab after ${(stood / 60).toFixed(1)} s; the cab struck it at ${hit.speed.toFixed(1)} m/s and stopped ${along.toFixed(2)} m from its middle; a pole stopped it ${least.toFixed(2)} m off`);
});

test('the traffic and the guided cab are handed each Wharf car\'s points within 260 m after the cable cars\', as main.js hands them movingPeople', async () => {
  const core = createDriveCore(sliceText, { traffic: true });
  // The cab on Beach St's kerb side, standing, while the cars come and go.
  const at = pathAt(core.wharfStreetcars.path, core.wharfStreetcars.path.stops[2].s + 40);
  const side = { x: at.x - at.tz * 6, z: at.z + at.tx * 6 };
  core.placeCar({ x: side.x, y: core.ground(side.x, side.z), z: side.z, heading: at.heading, speed: 0 });
  const update = core.traffic.update.bind(core.traffic);
  let given = null;
  core.traffic.update = (...args) => { given = args[3]; return update(...args); };
  let seen = 0;
  for (let t = 0; t < 200 * 60; t++) {
    const before = core.car;
    const cable = core.cableCars ? core.cableCars.yieldPoints().filter((p) => Math.abs(p.x - before.x) < 260 && Math.abs(p.z - before.z) < 260) : [];
    const want = core.wharfStreetcars.yieldPoints().filter((p) => Math.abs(p.x - before.x) < 260 && Math.abs(p.z - before.z) < 260);
    core.step({ throttle: 0, steer: 0, handbrake: 1 });
    const points = given.filter((p) => p.streetcar), cables = given.filter((p) => p.cable);
    assert.deepEqual(points, want, `tick ${t + 1}`);
    assert.deepEqual(cables, cable, `tick ${t + 1}: the cable cars' points`);
    // (the people crossing, then the cable cars', then the Wharf cars')
    assert.deepEqual(given.slice(given.length - points.length), points);
    if (points.length) seen++;
  }
  assert.ok(seen > 60 * 60, `a Wharf car was near ${seen} ticks`);
  console.log(`  ${seen} ticks with a Wharf car's points handed to the traffic`);
});

test('the app is handed the Wharf cars: the loop\'s box and reaches, each car\'s pose, and the bundle answers as the module', () => {
  const core = createDriveCore(sliceText);
  const info = core.wharfStreetcarInfo();
  assert.equal(info.source, 'waterfront/wharf-streetcar');
  assert.deepEqual(info.cars, ['wharf-1', 'wharf-2']);
  assert.deepEqual(info.box, [...BOX]);
  assert.deepEqual(info.doors, { swing: 1.45, inset: 0.02 });
  assert.deepEqual(info.fields, WHARF_CAR_FIELDS);
  assert.equal(info.sign, 'wharf');
  assert.equal(info.stops.length, 3);
  assert.equal(info.poles, POLES.length);
  assert.ok(info.wakeM < info.hideM);
  for (let t = 0; t < 60 * 60; t++) core.step({ throttle: 0, steer: 0, handbrake: 1 });
  const packed = core.wharfStreetcarsPacked();
  assert.equal(packed.length, CARS * WHARF_CAR_FIELDS.length);
  // (the bridge, and the bundle the app runs, give the same)
  const plainBridge = createBridge(sliceText);
  assert.equal(plainBridge.wharfStreetcars(), JSON.stringify(info));
  const sandbox = { console };
  vm.runInNewContext(readFileSync(BUNDLE_FILE, 'utf8'), sandbox);
  const bundled = sandbox.FogCityDriveCore.createBridge(sliceText);
  assert.equal(bundled.wharfStreetcars(), plainBridge.wharfStreetcars());
  for (let t = 0; t < 600; t++) { bundled.tick(0, 0, 0, 1); plainBridge.tick(0, 0, 0, 1); }
  assert.equal(plainBridge.wharfStreetcarPoses().length, CARS * WHARF_CAR_FIELDS.length);
  assert.deepEqual(Array.from(bundled.wharfStreetcarPoses()), Array.from(plainBridge.wharfStreetcarPoses()));
  const quiet = createBridge(sliceText, { wharfCars: false });
  assert.equal(quiet.wharfStreetcars(), 'null');
  assert.equal(quiet.wharfStreetcarPoses().length, 0);
});
