// Moving traffic. The drive core runs the web game's own traffic (waterfront/traffic.mjs) on what
// the slice carries for it: the streets 3 km round the course, the ground and the buildings that
// reach into a street out to 560 m, and the signals, stop lines and stop signs to 700 m. This file
// holds the result to the game's traffic on its whole city, made as waterfront/main.js makes it:
// the same cars on the same streets, and along a drive the same cab, the same events and every
// traffic car in the same place on every tick.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { PACE_SOURCE, slowness } from './jitless-pace.mjs';
import vm from 'node:vm';
import * as THREE from 'three';
import { createDriveCore, FRAME_FIELDS, POSE_FIELDS, TRAFFIC_VIEW, TRAFFIC_HEAD, TRAFFIC_LAMPS, DRIVE_WEATHER, WAITS } from '../core/drive-core.mjs';
import { TRAFFIC_OPTIONS } from '../core/slice-traffic.mjs';
import { createBridge, MODES } from '../core/bridge.mjs';
import { restoreWorld } from '../core/slice-world.mjs';
import { SLICE_FILE } from '../tools/export-slice.mjs';
import { BUNDLE_FILE } from '../tools/build-core.mjs';
import { createTraffic, ACTIVE_RANGE, AMBIENT_CARS, RESPAWN_HIDDEN } from '../../waterfront/traffic.mjs';
import { meshGroundHeight, circleBlocked } from '../../src/sim/world.ts';
import { sampleGround } from '../../src/sim/car.ts';
import { placeVehicle } from '../../waterfront/vehicle-ground.mjs';
import { fleetTier } from '../../waterfront/fleet-tiers.mjs';
import { STREET_COLORS } from '../../waterfront/fleet-colors.mjs';
import { FLEET_EMISSIVE, HOLD_SPEED, fleetTargets, filament, stopTail, weatherLamps } from '../../waterfront/taxi-lighting/conditions.mjs';
import { leavesForRace } from '../../waterfront/race/race-traffic.mjs';
import { NEAR_MISS } from '../../waterfront/race/boost.mjs';
import { RESPAWN } from '../../waterfront/race/course.mjs';
import { runDrive } from './representative-drive.mjs';
import { namedParked, parkedIds } from './parked-events.mjs';
import { sliceText, slice, city, wholeCity, snap } from './traffic-city.mjs';

const T = slice.drive.traffic, record = slice.traffic;
/** How far the cab can be from the route's line before the core puts it back (drive-core.mjs advance). */
const STRAY_M = slice.drive.buffer * 0.7;
/** Traffic is drawn this near the player (waterfront/traffic-view.js; traffic.mjs's own note). */
const DRAWN_M = 310;

/** Distance from the slice's stretch of the route (its line, every 4 m), by 100 m cells out to `reach`. */
function fromSpine(route, reach) {
  const cell = 100, grid = new Map(), points = [];
  for (let s = slice.drive.from; s <= slice.drive.to; s += 4) { const p = route.at(s); points.push([p.x, p.z]); }
  const r = Math.ceil(reach / cell) + 1;
  points.forEach(([x, z], i) => {
    const ci = Math.floor(x / cell), cj = Math.floor(z / cell);
    for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) { const k = (ci + a) + ',' + (cj + b); const list = grid.get(k); if (!list) grid.set(k, [i]); else if (list.at(-1) !== i) list.push(i); }
  });
  return (x, z) => {
    let best = Infinity;
    for (const i of grid.get(Math.floor(x / cell) + ',' + Math.floor(z / cell)) ?? []) best = Math.min(best, Math.hypot(points[i][0] - x, points[i][1] - z));
    return best;
  };
}
const trafficStreet = (e) => Boolean(e.name) && ['residential', 'collector', 'arterial'].includes(e.kind) && e.points.length >= 2;

test('the slice carries the city\'s own streets, signals, stop lines and ground as far as the game\'s traffic reads them', async () => {
  const { world, roads, route } = await city;
  const loaded = await city;
  assert.ok(record, 'the slice has a traffic record (visionos/tools/export-slice.mjs)');
  // -- the streets: the city's records, in the city's order, every one within `graph` m
  const at = new Map(roads.edges.map((e, i) => [e.id, i]));
  let last = -1;
  for (const e of record.roads.edges) {
    const i = at.get(e.id);
    assert.ok(i > last, `${e.id} in the city's order`);
    assert.deepEqual(e, JSON.parse(JSON.stringify(roads.edges[i])), `${e.id} is the city's record`);
    last = i;
  }
  const far = fromSpine(route, T.graph);
  const held = new Set(record.roads.edges.map((e) => e.id));
  // (the grid measures to the line's points, 4 m apart: 2 m of slack)
  for (const e of roads.edges) if (e.points.some(([x, z]) => far(x, z) <= T.graph - 2)) assert.ok(held.has(e.id), `${e.id} is within ${T.graph} m of the course`);
  const nodes = new Set(record.roads.nodes.map((n) => n.id));
  for (const e of record.roads.edges) assert.ok(nodes.has(e.a) && nodes.has(e.b), `${e.id}'s junctions`);
  assert.equal(nodes.size, record.roads.nodes.length);
  // -- signals, junction records and stop signs: the game's, all of them within `rules` m
  const near = fromSpine(route, T.rules);
  const signals = await loaded.streetJson('signals.json'), markings = await loaded.streetJson('street-markings.json'), furniture = await loaded.streetJson('street-furniture.json');
  const citySignal = new Map(signals.signals.map((s) => [s.node, s]));
  for (const s of record.signals) assert.deepEqual(s, citySignal.get(s.node));
  const junction = new Map([...slice.markings.junctions, ...record.junctions].map((r) => [r.id, r]));
  assert.equal(junction.size, slice.markings.junctions.length + record.junctions.length, 'no junction twice');
  const cityJunction = new Map(markings.junctions.map((r) => [r.id, r]));
  for (const r of record.junctions) assert.deepEqual(r, JSON.parse(JSON.stringify(cityJunction.get(r.id))));
  const stops = new Set(record.stopSigns), sig = new Set(record.signals.map((s) => s.node));
  for (const s of signals.signals) if (near(s.x, s.z) <= T.rules - 2) assert.ok(sig.has(s.node), `signal at ${s.node}`);
  for (const r of markings.junctions) if (near(r.x, r.z) <= T.rules - 2) assert.ok(junction.has(r.id), `junction ${r.id}`);
  for (const s of furniture.stopSigns) if (near(s.x, s.z) <= T.rules - 2) assert.ok(stops.has(s.id), `stop sign ${s.id}`);
  assert.ok(record.signals.length > 50 && record.stopSigns.length > 100 && record.junctions.length > 100);
  // -- the ground under every street a stepped car can be on, and what a car on that street can touch:
  // along each street within reach, on its line and a car's width inside each kerb, the slice's world
  // answers as the city's does
  const mine = restoreWorld(slice), reach = STRAY_M + ACTIVE_RANGE, wide = fromSpine(route, reach + 50);
  let places = 0, solid = 0;
  for (const e of roads.edges) {
    if (!trafficStreet(e)) continue;
    const side = Math.max(0, e.widthM / 2 - 1.2);
    for (let i = 0; i + 1 < e.points.length; i++) {
      const [ax, az] = e.points[i], [bx, bz] = e.points[i + 1], l = Math.hypot(bx - ax, bz - az);
      if (l < 0.01) continue;
      const nx = -(bz - az) / l, nz = (bx - ax) / l;
      for (let d = 0; d <= l; d += 5) for (const off of [0, side, -side]) {
        const x = ax + (bx - ax) * d / l + nx * off, z = az + (bz - az) * d / l + nz * off;
        if (wide(x, z) > reach) continue;
        places++;
        assert.equal(meshGroundHeight(mine, x, z), meshGroundHeight(world, x, z), `the ground at ${x.toFixed(1)}, ${z.toFixed(1)} on ${e.name}`);
        const blocked = circleBlocked(world, x, z, 1.1);
        if (blocked) solid++;
        assert.equal(circleBlocked(mine, x, z, 1.1), blocked, `a car's width at ${x.toFixed(1)}, ${z.toFixed(1)} on ${e.name}`);
      }
    }
  }
  assert.ok(places > 20000, `${places} places`);
  console.log(`traffic's world: ${places} places on streets within ${reach.toFixed(0)} m of the course, ${solid} of them inside something solid, the same in the slice and the city; ${record.roads.edges.length} streets, ${record.signals.length} signals, ${junction.size} junction records, ${record.stopSigns.length} stop signs, ${record.streetBuildings} buildings kept for standing in a street`);
});

test('the game\'s traffic made on the slice is the game\'s: every car, its model, pace, first way and place', async () => {
  const context = await wholeCity();
  const core = createDriveCore(sliceText, { traffic: true });
  const mine = core.traffic.vehicles, game = context.traffic.vehicles;
  assert.equal(core.info().traffic, mine.length);
  assert.equal(mine.length, record.cars);
  assert.equal(mine.length, game.length);
  assert.ok(mine.length > 40, `${mine.length} cars`);
  const plan = (v) => [v.id, v.index, v.kind, v.model.id, v.model.dimensions, v.cruise, v.s, v.path.streets.map((s) => s.id), v.path.length, v.state.x, v.state.z, v.state.heading, v.state.speed];
  mine.forEach((v, i) => assert.deepEqual(plan(v), plan(game[i]), v.id));
  // (a car that starts within the ground the slice carries stands at the game's height; the far ones are never stepped there)
  const { route } = await city;
  const near = fromSpine(route, T.ground);
  let grounded = 0;
  mine.forEach((v, i) => { if (near(v.state.x, v.state.z) <= T.ground - 60) { grounded++; assert.equal(v.state.y, game[i].state.y, v.id); } });
  assert.ok(grounded >= 10, `${grounded} cars start by the course`);
  // (its lines: a car's rules along its first way, where that way is within the rules the slice carries)
  const ruled = fromSpine(route, T.rules);
  let rules = 0;
  mine.forEach((v, i) => {
    const there = game[i].rules.filter((r) => ruled(r.x, r.z) <= T.rules - 60), here = v.rules.filter((r) => ruled(r.x, r.z) <= T.rules - 60);
    assert.deepEqual(here, there, `${v.id}'s signals and stop lines`);
    rules += here.length;
  });
  assert.ok(rules > 10, `${rules} lines on the cars' first ways`);
  // (without the option the core has none, and says so)
  const bare = createDriveCore(sliceText);
  assert.equal(bare.traffic, null);
  assert.equal(bare.info().traffic, 0);
});

test('the representative drive with traffic is the same drive on the slice and on the game\'s whole city: the cab, its events and every traffic car, tick for tick', async () => {
  const game = createDriveCore(sliceText, { traffic: true, context: await wholeCity() });
  const vision = createDriveCore(sliceText, { traffic: true });
  // (the game's fleet has the whole city's cars and its lots: the events compared are those of the slice's cars)
  const kept = parkedIds(vision);
  const want = [], name = namedParked(game, kept);
  let most = 0, struck = 0, seen = new Set(), nearest = Infinity, joined = 0;
  const last = new Map();
  runDrive(game, (frame, events) => {
    const cars = game.traffic.vehicles;
    want.push(JSON.stringify([FRAME_FIELDS.map((k) => frame[k]), name(events), cars.map(snap)]));
    let n = 0;
    for (const v of cars) {
      const d = Math.hypot(v.state.x - frame.x, v.state.z - frame.z);
      if (v.active) { n++; nearest = Math.min(nearest, d); }
      if (d < DRAWN_M && !v.gone) seen.add(v.id);
      // (the tick a car is struck its two seconds of coasting begin)
      if (v.hitTime > 2.2 - 1.5 / 60) struck++;
      // (a car that joins a street does so out of sight)
      const was = last.get(v.id);
      if (was && !v.gone && Math.hypot(v.state.x - was[0], v.state.z - was[1]) > 30 && Math.abs(v.state.x) < 5e4) { joined++; assert.ok(d > RESPAWN_HIDDEN - 15, `${v.id} joined a street ${d.toFixed(0)} m from the cab`); }
      last.set(v.id, [v.state.x, v.state.z]);
    }
    most = Math.max(most, n);
  });
  const mine = namedParked(vision, kept);
  let first = -1;
  const ticks = runDrive(vision, (frame, events, tick) => {
    if (first < 0 && JSON.stringify([FRAME_FIELDS.map((k) => frame[k]), mine(events), vision.traffic.vehicles.map(snap)]) !== want[tick]) first = tick;
  });
  assert.equal(first, -1, `the slice's drive leaves the game's at tick ${first}`);
  assert.equal(ticks, want.length);
  assert.ok(most >= AMBIENT_CARS && most <= AMBIENT_CARS + 8, `${most} cars stepped at once`);
  assert.ok(seen.size >= 20, `${seen.size} cars came within sight`);
  assert.ok(joined > 10, `${joined} cars joined a street round the cab`);
  console.log(`traffic on the representative drive: ${ticks} ticks equal on the slice and the whole city; at most ${most} cars stepped at once, ${seen.size} of ${game.traffic.vehicles.length} came within ${DRAWN_M} m, ${joined} joined a street out of sight, the cab struck a traffic car ${struck} times, the nearest came ${nearest.toFixed(1)} m`);
});

test('standing by the road the traffic passes as it does in the whole city, by the Ferry Building, at Pier 39 and on Marina Boulevard', async () => {
  const context = await wholeCity();
  for (const metre of [300, 2150, 4400]) {
    const game = createDriveCore(sliceText, { traffic: true, context: { ...context, traffic: createTraffic(context.world, context.route, context.roads, context.intersections, TRAFFIC_OPTIONS) } });
    const vision = createDriveCore(sliceText, { traffic: true });
    const stand = game.route.at(metre, game.route.lane(metre));
    for (const core of [game, vision]) core.placeCar({ x: stand.x, z: stand.z, heading: stand.heading, y: core.ground(stand.x, stand.z) });
    let passed = new Set(), waited = new Set(), moving = 0, samples = 0;
    for (let tick = 0; tick < 60 * 150; tick++) {
      const a = game.stepAssist({ gas: 0 }), b = vision.stepAssist({ gas: 0 });
      game.takeEvents(); vision.takeEvents();
      if (tick % 20 === 0 || tick < 600) {
        assert.deepEqual(FRAME_FIELDS.map((k) => b[k]), FRAME_FIELDS.map((k) => a[k]), `the cab at metre ${metre}, tick ${tick}`);
        assert.deepEqual(vision.traffic.vehicles.map(snap), game.traffic.vehicles.map(snap), `the traffic round metre ${metre} at tick ${tick}`);
      }
      if (tick % 60 === 0) for (const v of game.traffic.vehicles) {
        if (!v.active) continue;
        samples++;
        if (Math.abs(v.state.speed) > 0.3) moving++;
        if (Math.hypot(v.state.x - a.x, v.state.z - a.z) < 60) passed.add(v.id);
        if (v.wait) waited.add(v.wait);
      }
    }
    assert.deepEqual(vision.traffic.vehicles.map(snap), game.traffic.vehicles.map(snap), `the traffic round metre ${metre} at the end`);
    assert.ok(passed.size >= 2, `${passed.size} cars came by at metre ${metre}`);
    assert.ok(moving > samples * 0.4, `most of the cars round metre ${metre} are moving (${moving} of ${samples})`);
    console.log(`standing at route metre ${metre} for 150 s: ${passed.size} cars came within 60 m, ${(100 * moving / samples).toFixed(0)}% of the cars in range moving, waiting seen for: ${[...waited].sort().join(', ') || 'nothing'}`);
  }
});

test('the bundle the app runs has the traffic too: in a bare JavaScript context it is the module\'s, and without a JIT its tick still fits a frame', () => {
  const context = vm.createContext(Object.create(null));
  vm.runInContext(readFileSync(BUNDLE_FILE, 'utf8'), context, { filename: 'DriveCore.js' });
  context.sliceText = sliceText;
  const bundled = vm.runInContext('FogCityDriveCore.createDriveCore(sliceText, { traffic: true })', context);
  const module = createDriveCore(sliceText, { traffic: true });
  assert.equal(bundled.info().traffic, record.cars);
  for (let tick = 0; tick < 60 * 90; tick++) {
    const a = module.stepAssist({ gas: 1 }), b = bundled.stepAssist({ gas: 1 });
    module.takeEvents(); bundled.takeEvents();
    if (tick % 10) continue;
    assert.deepEqual(FRAME_FIELDS.map((k) => b[k]), FRAME_FIELDS.map((k) => a[k]), `the cab at tick ${tick}`);
    assert.equal(JSON.stringify(bundled.traffic.vehicles.map(snap)), JSON.stringify(module.traffic.vehicles.map(snap)), `the traffic at tick ${tick}`);
  }
  // (as bundle.spec-node.mjs times the drive alone: Node's interpreter stands in for a JSContext, which has no JIT in an app)
  const script = `${PACE_SOURCE}
    const { readFileSync } = require('node:fs');
    const vm = require('node:vm');
    const context = vm.createContext(Object.create(null));
    vm.runInContext(readFileSync(${JSON.stringify(fileURLToPath(BUNDLE_FILE))}, 'utf8'), context);
    context.sliceText = readFileSync(${JSON.stringify(fileURLToPath(SLICE_FILE('embarcadero')))}, 'utf8');
    const out = { pace };
    for (const traffic of [false, true]) {
      context.options = { traffic };
      let t = performance.now();
      const core = vm.runInContext('FogCityDriveCore.createDriveCore(sliceText, options)', context);
      const init = performance.now() - t, times = [];
      let most = 0;
      for (let i = 0; i < 60 * 60; i++) {
        t = performance.now(); core.stepAssist({ gas: 1 }); core.takeEvents(); core.renderPose(0.5, 1 / 90); times.push(performance.now() - t);
        if (traffic) most = Math.max(most, core.traffic.vehicles.filter((v) => v.active).length);
      }
      times.sort((a, b) => a - b);
      out[traffic ? 'with' : 'without'] = { init, most, median: times[times.length >> 1], p99: times[Math.floor(times.length * 0.99)] };
    }
    console.log(JSON.stringify(out));`;
  const out = JSON.parse(execFileSync(process.execPath, ['--jitless', '-e', script], { encoding: 'utf8' }).trim().split('\n').at(-1));
  const line = (o) => `init ${o.init.toFixed(0)} ms, tick median ${o.median.toFixed(2)} ms, p99 ${o.p99.toFixed(2)} ms`;
  // (the bounds were set on a machine this one may be slower than: jitless-pace.mjs)
  const slow = slowness(out.pace);
  console.log(`jitless, a minute's drive from the grid: without traffic ${line(out.without)}; with it (${out.with.most} cars stepped at most) ${line(out.with)} (bounds scaled by ${slow.toFixed(2)} for this machine's pace)`);
  // (main.js keeps eight cars round the player, slice-traffic.mjs TRAFFIC_OPTIONS, where the module's default is AMBIENT_CARS)
  assert.ok(out.with.most >= TRAFFIC_OPTIONS.ambientCars - 2, `${out.with.most} cars stepped`);
  // (my own bound, half a 60 Hz tick on the machine it was set on, and the slowest 1% inside a whole one;
  // until Dec 30 a third and 14 ms: today's game poses its street acts round the Ferry Building every
  // tick near the start, bundle.spec-node.mjs. The headset's cost is a thing to measure there.)
  assert.ok(out.with.median < 8 * slow, `median tick ${out.with.median} ms`);
  assert.ok(out.with.p99 < (1000 / 60) * slow, `p99 tick ${out.with.p99} ms`);
  assert.ok(out.with.init < 15000, `init ${out.with.init} ms`);
});

test('the traffic in sight is told to the app as the game draws it: which cars, each one\'s tier, and its chassis where traffic-view.js places it', () => {
  const core = createDriveCore(sliceText, { traffic: true });
  const info = core.trafficInfo(), cars = core.traffic.vehicles;
  assert.deepEqual(info.view, { drawM: 310, edges: [25, 90], hysteresis: [3, 6] });
  assert.equal(TRAFFIC_VIEW.drawM, 310);
  assert.deepEqual(info.cars.map((c) => [c.id, c.model]), cars.map((v) => [v.id, v.model.id]));
  // (traffic-view.js buildCar: `v.paint ??= STREET_COLORS[i % STREET_COLORS.length]`)
  info.cars.forEach((c, i) => { assert.equal(c.paint, STREET_COLORS[i % STREET_COLORS.length]); assert.match(c.paint, /^#[0-9a-f]{6}$/i); assert.equal(c.wheelRadius, cars[i].model.wheelRadiusM); });
  const width = TRAFFIC_HEAD + POSE_FIELDS.length, at = Object.fromEntries(POSE_FIELDS.map((k, i) => [k, TRAFFIC_HEAD + i]));
  // (main.js vehicleSurface, off the decks: the ground's plane under the car)
  const surface = { deckAt: () => null, plane: (c) => sampleGround(core.world, c.x, c.z, c.heading, c.y) };
  const drawn = new THREE.Object3D(), tiers = [], seen = new Set(), tierSeen = new Set();
  let most = 0, rocked = 0;
  for (let tick = 0; tick < 60 * 150; tick++) {
    const frame = core.stepAssist({ gas: 1 });
    core.takeEvents();
    const packed = core.trafficPacked();
    assert.equal(packed.length % width, 0);
    const told = new Map();
    for (let k = 0; k < packed.length; k += width) told.set(packed[k], packed.slice(k, k + width));
    most = Math.max(most, told.size);
    cars.forEach((v, i) => {
      const c = v.state, distance = Math.hypot(frame.x - c.x, frame.z - c.z);
      const shown = distance < 310 && !v.taken;
      assert.equal(told.has(i), shown, `car ${v.id} at tick ${tick}, ${distance.toFixed(0)} m off`);
      if (!shown) return;
      // (traffic-view.js update: the tier is kept while the car is out of sight, and changes only past an edge's hysteresis)
      tiers[i] = fleetTier(distance, tiers[i]);
      const row = told.get(i);
      assert.equal(row[1], tiers[i], `${v.id}'s tier at tick ${tick}`);
      seen.add(i); tierSeen.add(tiers[i]);
      if (tick % 7 && !v.rock) return;
      placeVehicle(drawn, null, c, null, surface, undefined, v.rock);
      if (v.rock) rocked++;
      assert.deepEqual([row[at.x], row[at.y], row[at.z]], [drawn.position.x, drawn.position.y, drawn.position.z], `${v.id} at tick ${tick}`);
      // (the app's chassis, CockpitRig.swift chassisMatrix: YXZ by pitch, -heading, -roll)
      assert.ok(Math.abs(row[at.pitch] - drawn.rotation.x) < 1e-12 && Math.abs(-row[at.heading] - drawn.rotation.y) < 1e-12 && Math.abs(-row[at.roll] - drawn.rotation.z) < 1e-12, `${v.id} turned as drawn at tick ${tick}`);
      assert.equal(drawn.rotation.order, 'YXZ');
      assert.deepEqual([row[at.steer], row[at.speed], row[at.grounded]], [c.steer ?? 0, c.speed, 1]);
      assert.deepEqual([row[at.springOffset], row[at.springPitch], row[at.springRoll], row[at.tumble]], [0, 0, 0, 0], 'no springs: the game draws a traffic car\'s chassis alone');
    });
  }
  assert.ok(most >= 8 && seen.size >= 15, `${most} cars in sight at once, ${seen.size} in all`);
  assert.deepEqual([...tierSeen].sort(), [0, 1, 2], 'near, middle and far');
  // (without the traffic there is none to tell)
  const bare = createDriveCore(sliceText);
  assert.equal(bare.trafficInfo(), null);
  assert.deepEqual(bare.trafficPacked(), []);
  // -- through the bridge the app calls: the same list and rows, and the wait at a red light in the frame
  const bridge = createBridge(sliceText, { traffic: true }), twin = createDriveCore(sliceText, { traffic: true });
  assert.deepEqual(JSON.parse(bridge.traffic()), twin.trafficInfo());
  assert.equal(createBridge(sliceText).traffic(), 'null');
  assert.deepEqual(FRAME_FIELDS.slice(FRAME_FIELDS.indexOf('waiting'), FRAME_FIELDS.indexOf('waiting') + 2), ['waiting', 'greenIn']);
  const W = FRAME_FIELDS.indexOf('waiting'), G = FRAME_FIELDS.indexOf('greenIn');
  let waited = 0;
  for (let tick = 0; tick < 60 * 120; tick++) {
    const packed = bridge.tick(MODES.assist, 0, 1, 0, 0, 0), frame = twin.stepAssist({ gas: 1 });
    assert.deepEqual(packed, FRAME_FIELDS.map((k) => frame[k]), `tick ${tick}`);
    if (tick % 20 === 0) assert.deepEqual(bridge.trafficPoses(), twin.trafficPacked(), `tick ${tick}`);
    const waiting = twin.waiting();
    assert.equal(packed[W], WAITS[waiting.kind] ?? 0);
    assert.equal(packed[G], waiting.greenIn ?? 0);
    if (packed[W] === WAITS.signal) { waited++; assert.ok(packed[G] >= 1 && Number.isInteger(packed[G])); }
  }
  assert.ok(waited > 60, `${waited} ticks at a red light`);
  // (whoever drives, the rule is read, as main.js reads it every tick: held at the red light by the
  // player's own brake, the frame still counts down to its green)
  const hand = createBridge(sliceText, { traffic: true });
  let stood = null;
  for (let tick = 0; tick < 60 * 200 && !stood; tick++) { const f = hand.tick(MODES.assist, 0, 1, 0, 0, 0); if (f[W] === WAITS.signal) stood = f; }
  assert.ok(stood && stood[G] >= 3, `stood at a light ${stood?.[G]} s before its green`);
  let held = stood;
  for (let tick = 0; tick < 120; tick++) { held = hand.tick(MODES.raw, 0, 0, 1, 0, 0); assert.equal(held[W], WAITS.signal, `tick ${tick} by hand`); }
  assert.equal(held[G], stood[G] - 2, 'two seconds on, two seconds less');
  console.log(`traffic for the app: at most ${most} cars in sight at once, ${seen.size} of ${cars.length} seen in 150 s, ${rocked} rocking poses checked`);
});

test('a moving car\'s stop lamps glow as the game lights them: while it brakes or stands, through the game\'s filament, and dark otherwise on a clear day', () => {
  const core = createDriveCore(sliceText, { traffic: true });
  const info = core.trafficInfo(), cars = core.traffic.vehicles, weather = weatherLamps(DRIVE_WEATHER), full = FLEET_EMISSIVE.brake;
  assert.deepEqual(info.lamps, { tail: '#de180a', full });
  assert.deepEqual({ ...TRAFFIC_LAMPS }, { material: 'light_taillight', tail: '#de180a' });
  // (a row: the car, its tier, its lamps' glow, its pose)
  assert.equal(TRAFFIC_HEAD, 3);
  // (the clear afternoon the scene is exported in: tail lamps off, so a lens glows by the brake alone)
  assert.equal(DRIVE_WEATHER, 'clear');
  assert.equal(weather.tail, 0);
  const width = TRAFFIC_HEAD + POSE_FIELDS.length, LAMP = 2, DT = core.info().dt;
  const rowsOf = (packed) => { const out = new Map(); for (let k = 0; k < packed.length; k += width) out.set(packed[k], packed.slice(k, k + width)); return out; };
  // The game's own lamps for the same cars, a tick a frame (taxi-lighting/fleet.js adopt and its
  // update, called by traffic-view.js update for each car it draws): levels from the weather's
  // tail and no brake, conditions.mjs's targets through its filament, the lens by stopTail.
  function drive(ticks) {
    const levels = cars.map(() => ({ tail: weather.tail, brake: 0 })), run = cars.map(() => ({ lit: 0, dark: 0 })), log = [];
    const met = { stood: new Set(), braked: new Set(), lit: new Set(), most: 0, rose: 0, fell: 0 };
    for (const row of rowsOf(core.trafficPacked()).values()) assert.equal(row[LAMP], 0, 'every lamp dark before the first tick');
    for (let tick = 0; tick < ticks; tick++) {
      core.stepAssist({ gas: 1 });
      core.takeEvents();
      const packed = core.trafficPacked(), told = rowsOf(packed);
      if (tick < 900) log.push(packed);
      let lit = 0;
      cars.forEach((v, i) => {
        const row = told.get(i), c = v.state;
        if (!row) { run[i].lit = run[i].dark = 0; return; }
        const target = fleetTargets({ speed: c.speed, braking: v.braking, weather }), level = levels[i];
        level.tail = filament(level.tail, target.tail, DT);
        level.brake = filament(level.brake, target.brake, DT);
        assert.equal(row[LAMP], stopTail(level.tail, level.brake, FLEET_EMISSIVE.tail, FLEET_EMISSIVE.brake), `${v.id}'s lamps at tick ${tick}`);
        assert.ok(row[LAMP] >= 0 && row[LAMP] <= full + 1e-12);
        // (conditions.mjs: a brake lamp lights in about 0.1 s and fades in about 0.3 s)
        if (target.brake) { run[i].lit++; run[i].dark = 0; } else { run[i].dark++; run[i].lit = 0; }
        if (run[i].lit === 9) { assert.ok(row[LAMP] > 0.98 * full, `${v.id} lit within 0.15 s at tick ${tick}: ${row[LAMP]}`); met.rose++; }
        if (run[i].dark === 30) { assert.ok(row[LAMP] < 0.01 * full, `${v.id} dark within 0.5 s at tick ${tick}: ${row[LAMP]}`); met.fell++; }
        if (Math.abs(c.speed) < HOLD_SPEED) met.stood.add(i);
        if (v.braking && Math.abs(c.speed) > 2) met.braked.add(i);
        if (row[LAMP] > 0.9 * full) { lit++; met.lit.add(i); }
      });
      met.most = Math.max(met.most, lit);
    }
    return { log, met };
  }
  const first = drive(60 * 150), met = first.met;
  assert.ok(met.stood.size >= 4 && met.braked.size >= 4, `${met.stood.size} cars stood and ${met.braked.size} braked on the move`);
  assert.ok(met.lit.size >= 8 && met.most >= 3, `${met.lit.size} cars lit, ${met.most} at once`);
  assert.ok(met.rose >= 8 && met.fell >= 8, `${met.rose} lamps seen to light and ${met.fell} to fade`);
  // -- a new drive: every lamp dark again, and the same drive lights the same lamps on the same ticks
  core.reset();
  const again = drive(900);
  assert.deepEqual(again.log, first.log.slice(0, 900));
  // -- the bundle the app runs tells the same
  const context = vm.createContext(Object.create(null));
  vm.runInContext(readFileSync(BUNDLE_FILE, 'utf8'), context, { filename: 'DriveCore.js' });
  context.sliceText = sliceText;
  assert.equal(vm.runInContext('JSON.stringify([FogCityDriveCore.TRAFFIC_HEAD, FogCityDriveCore.TRAFFIC_LAMPS, FogCityDriveCore.DRIVE_WEATHER])', context), JSON.stringify([TRAFFIC_HEAD, TRAFFIC_LAMPS, DRIVE_WEATHER]));
  const bundled = vm.runInContext('FogCityDriveCore.createDriveCore(sliceText, { traffic: true })', context);
  assert.equal(JSON.stringify(bundled.trafficInfo().lamps), JSON.stringify(info.lamps));
  for (let tick = 0; tick < 900; tick++) {
    bundled.stepAssist({ gas: 1 });
    bundled.takeEvents();
    if (tick % 30 === 0 || tick === 899) assert.deepEqual([...bundled.trafficPacked()], first.log[tick], `the bundle's rows at tick ${tick}`);
  }
  console.log(`stop lamps: ${met.lit.size} cars lit in 150 s (${met.stood.size} stood, ${met.braked.size} braked on the move), ${met.most} lit at once, ${met.rose} seen to light and ${met.fell} to fade`);
});

test('the opening race keeps the street\'s traffic off its course as the game\'s race does, and gives the cars back at its end and to a new drive', () => {
  const core = createDriveCore(sliceText, { traffic: true });
  const fresh = createDriveCore(sliceText, { traffic: true });
  const start = JSON.stringify(fresh.traffic.vehicles.map(snap));
  core.startRace({ rivals: 3, seed: 1 });
  const race = core.raceInfo(), finish = slice.race.finish;
  const on = new Map();
  let hiddenMost = core.hiddenTraffic(), struck = 0, ended = null, crossed = null, longest = 0, checked = 0;
  assert.ok(hiddenMost >= 1, `${hiddenMost} cars stood aside at the grid`);
  for (let tick = 0; tick < 60 * 200 && (ended === null || tick < ended + 120); tick++) {
    const frame = core.stepRaceDriver({ boost: true });
    for (const e of core.takeEvents()) { if (e.type === 'finish') crossed = e; if (e.type === 'race-end') ended = tick; }
    hiddenMost = Math.max(hiddenMost, core.hiddenTraffic());
    for (const v of core.traffic.vehicles) {
      if (v.hitTime > 0) struck++;
      const c = v.state;
      // (race/index.js clearCourse, twice a second while racing: a car on the course within 320 m of the player leaves)
      const near = core.route.nearest(c.x, c.z);
      const there = frame.racePhase === 2 && Math.hypot(c.x - frame.x, c.z - frame.z) <= 300 && leavesForRace(v, near, { start: slice.race.start, finish, north: false, clear: true });
      on.set(v.id, there ? (on.get(v.id) ?? 0) + 1 : 0);
      longest = Math.max(longest, on.get(v.id));
      checked++;
    }
    if (ended !== null && tick === ended) assert.equal(core.hiddenTraffic(), 0, 'every car is back at the race\'s end');
  }
  assert.ok(crossed && ended !== null, 'the race ran to its end');
  assert.ok(longest <= 31, `a traffic car was on the race's street for ${longest} ticks`);
  // (today's page keeps eight cars round the player, TRAFFIC_OPTIONS: two or more of them stand aside at once)
  assert.ok(hiddenMost >= 2, `${hiddenMost} cars stood aside at once`);
  assert.equal(struck, 0, 'the race struck no traffic car');
  for (const v of core.traffic.vehicles) assert.ok(v.gone || Math.abs(v.state.x) < 5e4, `${v.id} is on a street again`);
  // (a race left half way: a new drive has every car on its own street again, as a new core's)
  core.startRace({ rivals: 3, seed: 2 });
  for (let tick = 0; tick < 60 * 30; tick++) { core.stepRaceDriver({ boost: true }); core.takeEvents(); }
  assert.ok(core.hiddenTraffic() > 0);
  core.reset();
  assert.equal(core.hiddenTraffic(), 0);
  assert.equal(JSON.stringify(core.traffic.vehicles.map(snap)), start);
  console.log(`race among traffic: ${race.rivals.length} rivals, ${crossed.title} in ${crossed.clock}; at most ${hiddenMost} traffic cars stood aside, none on the street for more than ${longest} ticks, none struck`);
});

test('in a race a street vehicle passed closely is a near miss and a put-back lets the car through other cars for its grace, as race/index.js counts and filters them', () => {
  const core = createDriveCore(sliceText, { traffic: true });
  core.startRace({ rivals: 3, seed: 7 });
  let frame = core.frame();
  // (to racing pace on the course's first straight)
  for (let tick = 0; tick < 60 * 20 && !(frame.racePhase === 2 && frame.speed > NEAR_MISS.minSpeed + 3); tick++) { frame = core.stepRaceDriver({ boost: true }); core.takeEvents(); }
  assert.ok(frame.racePhase === 2 && frame.speed > NEAR_MISS.minSpeed + 3, `racing at ${frame.speed.toFixed(1)} m/s`);
  // What stands near the car, as main.js lists it for the car's step: a vehicle, a kerb car, a person, a wall's circle, a lamp that breaks.
  const beside = (key, side) => {
    const x = frame.x + Math.cos(frame.heading) * side, z = frame.z + Math.sin(frame.heading) * side;
    return { x, z, r: 1, body: { key, x, z, vx: 0, vz: 0, mass: 1400, box: { heading: frame.heading, hl: 2.2, hw: 0.9 } } };
  };
  // (0.5 m between the bodies: the cab's half width 0.95, the other's 0.9)
  const vehicle = beside('traffic-test', 2.35), kerb = beside('kerb-9999', -2.35);
  const person = { x: frame.x, z: frame.z + 30, r: 0.3, person: true, body: { key: 'someone' } }, wall = { x: frame.x + 40, z: frame.z, r: 1 };
  const lamp = { x: frame.x - 40, z: frame.z, r: 0.16, body: { key: 'lamp-test', breakSpeed: 4, mass: 90 } };
  const list = [vehicle, kerb, person, wall, lamp];
  assert.equal(core.race.filter(list), list, 'every one of them is in the car\'s way while it races');
  frame = core.stepRaceDriver({ boost: true });
  const near = core.takeEvents().filter((e) => e.type === 'near-miss');
  assert.deepEqual(near.map((e) => e.key), ['traffic-test'], 'the vehicle counts, the kerb car beside it does not');
  // (once in four seconds a vehicle: the same car a tick later is no second near miss)
  core.race.filter([beside('traffic-test', 2.35)]);
  frame = core.stepRaceDriver({ boost: true });
  assert.deepEqual(core.takeEvents().filter((e) => e.type === 'near-miss'), []);
  // The put-back: for its grace only the person, the wall and the lamp are in the car's way.
  core.recover();
  assert.ok(core.takeEvents().some((e) => e.type === 'recover'));
  assert.equal(core.frame().raceGrace, 1);
  assert.deepEqual(core.race.filter(list), [person, wall, lamp]);
  let through = 0;
  for (let tick = 0; tick < RESPAWN.graceTicks + 5 && core.frame().raceGrace === 1; tick++) { core.stepRaceDriver({ boost: true }); core.takeEvents(); through++; }
  assert.ok(through >= RESPAWN.graceTicks - 1 && through <= RESPAWN.graceTicks, `the grace ran ${through} ticks`);
  assert.equal(core.race.filter(list), list, 'solid again after it');
  console.log(`race among street vehicles: a near miss of a car 0.5 m off at ${frame.speed.toFixed(1)} m/s, none of a kerb car; after a put-back other cars are passed through for ${through} ticks`);
});
