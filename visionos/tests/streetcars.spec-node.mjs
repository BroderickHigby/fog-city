// The F line's two streetcars in the Embarcadero's median. The drive core runs the web game's own
// service (waterfront/streetcar: alignment.mjs, service.mjs, physics.mjs) as its index.js glue runs
// it, on the slice's roads and ground. This file holds it to that service: the same track on the
// slice as on the game's whole city, the same cars on every tick of a drive among the traffic,
// the cab's blow taken along the rails, a race's hold on the track, the boarding island under the
// tyres, and what the app is handed to draw them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createDriveCore, STREETCARS, STREETCAR_FIELDS, STREETCAR_LEGS, STREETCAR_RIDER_ROW, STREETCAR_RIDER_POSES, STREETCAR_RIDERS, islandContact, characterFor as coreCharacterFor } from '../core/drive-core.mjs';
import { createBridge } from '../core/bridge.mjs';
import { restoreWorld } from '../core/slice-world.mjs';
import { BUNDLE_FILE } from '../tools/build-core.mjs';
import { sliceText, slice, city } from './traffic-city.mjs';
import { meshGroundHeight } from '../../src/sim/world.ts';
import { buildAlignment, frameLocal } from '../../waterfront/streetcar/alignment.mjs';
import { LAYOUT, SERVICE } from '../../waterfront/streetcar/layout.mjs';
import { CAB_KEY, initialState, stepStreetcars, carPose, vehicleBox } from '../../waterfront/streetcar/service.mjs';
import { railHoldFor } from '../../waterfront/race/rail-hold.mjs';
import { createStreetcarRiders, stoneTop, ID_BASE, ID_SPAN, ridersDigest } from '../../waterfront/streetcar/riders/index.mjs';
import { PEOPLE_FILE } from '../tools/export-people.mjs';
import { createAboard } from '../../waterfront/streetcar/cabin/aboard.mjs';
import { FLOOR, SEATS, SEAT, cushionTopAt } from '../../waterfront/streetcar/cabin/layout.mjs';
import { HEAD_LIMIT } from '../../waterfront/streetcar/cabin/pose.mjs';
import { RIDER_FILES } from '../../waterfront/occupants/roster.mjs';
import { createStandIns } from '../../waterfront/promenade/tumble.mjs';
import { characterFor } from '../../src/render/crowd-humans.ts';
import { cabinRiders } from '../tools/game-occupants.mjs';
import { CABIN_RIDER_NODES, SCENE_DIR } from '../tools/export-scene.mjs';
import { DT } from '../../src/sim/contract.ts';

const world = restoreWorld(slice);
/** The track as index.js builds it, on the slice: the game's ground mesh under it. */
const rails = buildAlignment(slice.roads, null, (x, z) => meshGroundHeight(world, x, z));
const read = (path) => readFileSync(new URL('../../' + path, import.meta.url), 'utf8');

test('the track on the slice is the track on the game\'s whole city: the same paths and rail heights, and the same service for five minutes', async () => {
  const loaded = await city;
  const muni = JSON.parse(read('public/tiles/sf/muni.json'));
  // (main.js: createStreetcars(scene, { world, roads, muni, ... }), its ground the world's mesh)
  const whole = buildAlignment(loaded.roads, muni, (x, z) => meshGroundHeight(loaded.world, x, z));
  for (const id of STREETCAR_LEGS) {
    const a = rails.legs[id], b = whole.legs[id];
    assert.deepEqual([a.s0, a.s1, a.crossover, a.destination], [b.s0, b.s1, b.crossover, b.destination], id);
    assert.deepEqual(Array.from(a.path.x), Array.from(b.path.x));
    assert.deepEqual(Array.from(a.path.z), Array.from(b.path.z));
  }
  for (let a = LAYOUT.south - 12; a <= LAYOUT.north + 12; a += 0.5) for (let d = -22; d <= -7; d += 0.5) assert.equal(rails.railTop(a, d), whole.railTop(a, d), `rail top at ${a}, ${d}`);
  assert.deepEqual(rails.fixtures, whole.fixtures);
  // (the stops' records name the platforms only: the slice leaves them out, the game's service never reads them)
  assert.ok(whole.stops.south.source.length > 0 && rails.stops.south.source.length === 0);
  let here = initialState(rails), there = initialState(whole);
  for (let i = 0; i < 300 * 60; i++) { here = stepStreetcars(rails, here, {}); there = stepStreetcars(whole, there, {}); }
  assert.deepEqual(here, there);
  assert.ok(here.cars.every((c) => c.trip >= 4), 'both cars shuttle');
});

test('the core runs the game\'s service among the traffic: on every tick of a drive its cars are the ones service.mjs makes with every car of the city', () => {
  const core = createDriveCore(sliceText, { traffic: true });
  assert.equal(core.info().streetcars, 2);
  assert.deepEqual(core.streetcars, initialState(rails));
  let ref = initialState(rails), met = 0, ran = 0;
  for (let t = 0; t < 150 * 60; t++) {
    core.stepAssist({ gas: 1 });
    // (index.js update, as main.js steps it: the cab, then every traffic car as railVehicles has them)
    const vehicles = [vehicleBox(CAB_KEY, core.car)];
    for (const v of core.traffic.vehicles) if (v?.state) vehicles.push(vehicleBox(v.id, v.state, v.model?.dimensions));
    ref = stepStreetcars(rails, ref, { contacts: [], bodies: {}, vehicles });
    assert.deepEqual(core.streetcars, ref, `tick ${t + 1}`);
    if (ref.cars.some((c) => c.hold === 'vehicle')) met++;
    if (ref.cars.some((c) => c.mode === 'run')) ran++;
  }
  assert.ok(ref.cars.every((c) => c.impacts === 0), 'the assisted cab never touched one');
  assert.ok(ran > 60 * 60, 'the cars ran');
  console.log(`  ${ran} ticks with a car running, ${met} with one standing off a vehicle; trips ${ref.cars.map((c) => c.trip)}`);
});

test('a streetcar stops the cab as a 20 t body and takes the blow along its rails only, as physics.mjs answers the cab\'s contact', () => {
  const core = createDriveCore(sliceText);
  // The cab in the median beside the Ferry Building platform, facing the waiting car's side.
  const car = core.streetcars.cars[0], pose = carPose(rails, car);
  assert.equal(car.mode, 'dwell');
  const side = { x: -pose.tz, z: pose.tx };
  const from = { x: pose.x + side.x * 9, z: pose.z + side.z * 9 };
  const heading = Math.atan2(-side.x, side.z);
  core.placeCar({ x: from.x, z: from.z, heading, y: meshGroundHeight(world, from.x, from.z), speed: 9 });
  let hit = null, heard = null;
  for (let t = 0; t < 120 && !heard; t++) {
    core.step({ throttle: 1, steer: 0 });
    const c = core.streetcars.cars[0];
    if (c.impacts && !hit) hit = c.lastImpact;
    // (impacts.mjs: a body of 6 t or more is a streetcar; crash-sounds.mjs plays it lower, as steel)
    for (const e of core.takeEvents()) if (e.type === 'sound' && e.kind === 'streetcar') heard = e;
  }
  assert.ok(hit, 'the cab met the car');
  assert.ok(heard && heard.layers.length && heard.layers.every((l) => l.clip.startsWith('crash-')), JSON.stringify(heard));
  // (at a right angle the blow is across the rails: the rails take it, the car barely moves along them)
  assert.ok(Math.abs(hit.across) > 5 * Math.abs(hit.along), JSON.stringify(hit));
  assert.ok(hit.impulse > 1000, JSON.stringify(hit));
  // (today's cab meets it at 15 m/s and is still pressing on as the blow is heard: a fifth of a second on, foot down)
  for (let t = 0; t < 12; t++) { core.step({ throttle: 1, steer: 0 }); core.takeEvents(); }
  assert.ok(Math.abs(core.car.speed) < 3, `the cab stopped against it (${core.car.speed.toFixed(2)} m/s)`);
  const after = carPose(rails, core.streetcars.cars[0]);
  assert.ok(Math.hypot(after.x - pose.x, after.z - pose.z) < 0.05, 'still on its rails at its platform');
});

test('a race holds the streetcars short of its course from the grid, as race/index.js does with rail-hold.mjs, and a new drive lets them go', () => {
  const core = createDriveCore(sliceText);
  for (let t = 0; t < 30 * 60; t++) core.stepAssist({ gas: 0 });
  assert.ok(core.streetcars.cars.some((c) => c.mode === 'run'), 'running before the race');
  core.startRace({ rivals: 3, seed: 9 });
  // (startRace starts the drive again: the cars at their terminals; the course holds the track)
  const held = railHoldFor(core.race.course);
  let ref = initialState(rails);
  assert.deepEqual(core.streetcars, ref);
  const holds = new Set();
  for (let t = 0; t < 40 * 60; t++) {
    core.stepRaceDriver({ boost: true });
    const vehicles = [vehicleBox(CAB_KEY, core.car)];
    ref = stepStreetcars(rails, ref, { contacts: [], bodies: {}, vehicles, held });
    assert.deepEqual(core.streetcars, ref, `tick ${t + 1}`);
    for (const c of ref.cars) holds.add(c.hold);
  }
  assert.ok(holds.has('race'));
  assert.ok(ref.cars.every((c) => c.hold === 'race' && c.v === 0), 'both wait for the race');
  core.reset();
  assert.deepEqual(core.streetcars, initialState(rails));
  for (let t = 0; t < 30 * 60; t++) core.stepAssist({ gas: 0 });
  assert.ok(core.streetcars.cars.every((c) => c.hold !== 'race') && core.streetcars.cars.some((c) => c.mode === 'run'), 'running again');
});

test('the Washington St boarding island lifts the tyres as index.js islandContact does, and the core\'s tyres meet it', () => {
  // index.js's own function, run as it stands (its module draws with three.js)
  const text = read('waterfront/streetcar/index.js');
  const from = text.indexOf('export function islandContact(alignment, x, z) {');
  const to = text.indexOf('\n}\n', from);
  const ramp = Number(/const ISLAND_RAMP = ([\d.]+);/.exec(text)?.[1]);
  assert.ok(from > 0 && to > from && ramp === STREETCARS.islandRamp);
  const game = new Function('LAYOUT', 'frameLocal', 'ISLAND_RAMP', text.slice(from + 'export '.length, to + 2) + '\nreturn islandContact;')(LAYOUT, frameLocal, ramp);
  const core = createDriveCore(sliceText);
  const I = LAYOUT.island, middle = rails.frameWorld((I.a0 + I.a1) / 2, (I.inner + I.outer) / 2);
  let raised = 0;
  for (let dx = -20; dx <= 20; dx += 0.25) for (let dz = -20; dz <= 20; dz += 0.25) {
    const x = middle.x + dx, z = middle.z + dz, h = game(rails, x, z);
    assert.equal(islandContact(rails, x, z), h);
    if (h > 0) {
      raised++;
      if (!core.curbs.contact(x, z)) assert.equal(core.tireHeight(x, z), h);
    }
  }
  assert.ok(raised > 500, `${raised} points on the island`);
});

test('the app is handed the streetcars as index.js draws them: each car\'s body on its trucks, its doors open only at a terminal, its leg\'s destination', () => {
  const bridge = createBridge(sliceText);
  const info = JSON.parse(bridge.streetcars());
  assert.deepEqual(info.cars, ['pcc-1', 'pcc-2']);
  assert.deepEqual(info.legs, [{ id: 'nb', destination: 'Washington St' }, { id: 'sb', destination: 'Ferry Building' }]);
  assert.deepEqual(info.fields, STREETCAR_FIELDS);
  assert.equal(info.view.rangeM, (LAYOUT.north - LAYOUT.south) / 2 + 900);
  assert.equal(info.view.cabinM, 70);
  assert.deepEqual(info.doors, { swing: 1.45, inset: 0.02 });
  let opened = 0, shut = 0;
  for (let t = 0; t < 60 * 60; t++) {
    bridge.tick(2, 0, 0, 0, 0, 0);
    const packed = bridge.streetcarPoses(), state = bridge.core.streetcars;
    assert.equal(packed.length, STREETCAR_FIELDS.length * 2);
    state.cars.forEach((c, i) => {
      const row = packed.slice(i * STREETCAR_FIELDS.length, (i + 1) * STREETCAR_FIELDS.length), p = carPose(rails, c);
      assert.deepEqual(row, [p.x, p.y, p.z, p.heading, p.pitch, c.mode === 'dwell' ? c.door : 0, STREETCAR_LEGS.indexOf(c.leg)]);
      if (row[5] > 0) opened++; else shut++;
    });
  }
  assert.ok(opened > 600 && shut > 600, `${opened} open, ${shut} shut`);
  // (and the bundle the app runs hands the same)
  const context = vm.createContext(Object.create(null));
  vm.runInContext(readFileSync(BUNDLE_FILE, 'utf8'), context);
  context.sliceText = sliceText;
  const bundled = vm.runInContext('FogCityDriveCore.createBridge(sliceText)', context);
  const plain = createBridge(sliceText);
  for (let t = 0; t < 600; t++) { bundled.tick(2, 0, 0, 0, 0, 0); plain.tick(2, 0, 0, 0, 0, 0); }
  assert.deepEqual(Array.from(bundled.streetcarPoses()), plain.streetcarPoses());
  assert.equal(bundled.streetcars(), plain.streetcars());
  // (the headless race has none: the game's field-race runs without the street)
  assert.equal(createDriveCore(sliceText, { harness: true }).streetcarInfo(), null);
  assert.equal(SERVICE.lineSpeed, 11.2);
});

test('the F line\'s riders come to its platforms, board, ride and get off as the game\'s riders do, among the pavements\' people, heard and drawn', () => {
  const core = createDriveCore(sliceText, { traffic: true });
  // (empty pavements, empty platforms: the riders walk only with the crowd)
  for (let t = 0; t < 30; t++) core.stepAssist({ cruise: 13.41 });
  assert.equal(core.transitPeople.length, 0);
  core.populate(readFileSync(PEOPLE_FILE('embarcadero'), 'utf8'));
  // (main.js: `const transit = createStreetcarRiders(streetcars,{ground,stripTop:curbTop});` with
  // `const curbTop = stoneTop(routeCurbs.segments);`, stepped after the streetcars with the cab)
  const alongside = createStreetcarRiders({ alignment: core.rails, get state() { return core.streetcars; } }, { ground: core.ground, stripTop: stoneTop(core.curbs.segments) });
  // (main.js: `const keepRiders = createStandIns();` and `transitPeople=keepRiders(transit.people())`, promenade/tumble.mjs:
  // each rider kept as one person the cab can knock over, `knockable` and with no `fall` while standing)
  const keep = createStandIns();
  const riders = () => keep(alongside.people());
  // (the crowd walks among the riders and writes what each remembers of the cab on them, crowd.mjs cabThreat and
  // promenade/reaction.mjs watchCab's `cabSeen`, which keepRiders keeps as main.js has it; the crowd's own check,
  // people.spec, holds that to the game's: here the riders are compared without it)
  const seen = (list) => list.map(({ cabSeen, ...w }) => w);
  const ours = () => seen(core.transitPeople);
  assert.deepEqual(ours(), riders(), 'before the first tick');
  assert.ok(core.transitPeople.length > 10, `${core.transitPeople.length} on the platforms at the start`);
  const states = {}, steps = new Set();
  let boarded = 0, gone = 0, most = 0;
  for (let tick = 0; tick < 3600; tick++) {
    core.stepAssist({ cruise: 13.41 });
    for (const e of core.takeEvents()) if (e.type === 'footstep' && e.person >= ID_BASE) steps.add(e.person);
    const before = new Set(alongside.state.riders.filter((r) => r.state === 'aboard').map((r) => r.id));
    const was = alongside.state.riders.length;
    alongside.step(core.frame());
    if (tick % 4 === 0 || tick < 60) assert.deepEqual(ours(), seen(riders()), `tick ${tick}`);
    for (const r of alongside.state.riders) { states[r.state] = (states[r.state] ?? 0) + 1; if (r.state === 'aboard' && !before.has(r.id)) boarded++; }
    if (alongside.state.riders.length < was) gone += was - alongside.state.riders.length;
    most = Math.max(most, alongside.state.riders.length);
    // (view.js lookOf picks a rider's look by their id alone: no look, jog, dog, group or track of
    // the crowd's, and none of the roles its canDress dresses; game-figures.mjs TRANSIT_RIDERS)
    for (const w of core.transitPeople) {
      assert.ok(w.id >= ID_BASE && w.id < ID_BASE + ID_SPAN);
      assert.ok(['boarder', 'alighter', 'rider'].includes(w.role), w.role);
      for (const key of ['look', 'jog', 'dog', 'leader', 'mate', 'track', 'dodge']) assert.equal(w[key], undefined, key);
    }
  }
  assert.deepEqual(ours(), seen(riders()), 'after a minute');
  assert.ok(boarded > 5 && gone > 2, `${boarded} boarded, ${gone} went on their way`);
  assert.ok(states.waiting > 0 && states.aboard > 0 && states.leaving > 0, JSON.stringify(states));
  // (their steps are heard as the game hears its guests', from a walker near the cab)
  assert.ok(steps.size > 0, 'a rider\'s steps were heard');
  // -- a new drive: the platforms as they were at the start
  const digest = ridersDigest(alongside.state);
  core.reset();
  const fresh = createStreetcarRiders({ alignment: core.rails, get state() { return core.streetcars; } }, { ground: core.ground, stripTop: stoneTop(core.curbs.segments) });
  assert.deepEqual(ours(), createStandIns()(fresh.people()));
  assert.notEqual(ridersDigest(fresh.state), digest);
  // -- and none beside a race that keeps the pavements empty
  core.populate(readFileSync(PEOPLE_FILE('embarcadero'), 'utf8'), { race: false });
  core.startRace();
  core.stepAssist({ cruise: 13.41 });
  assert.equal(core.transitPeople.length, 0);
});

test('the riders inside the cars sit, stand and queue for the door as the game\'s cabin places them, each in the body they wore on the platform', () => {
  const core = createDriveCore(sliceText, { traffic: true });
  core.populate(readFileSync(PEOPLE_FILE('embarcadero'), 'utf8'));
  assert.deepEqual(core.streetcarRidersPacked(), [], 'before the first tick');
  // (main.js, each drawn frame: `streetcars.passengers(transitPeople, camera)`, index.js handing the
  // cabin's aboard.mjs the riders, the cars and each car's carPose, with the frame's seconds)
  const aboard = createAboard();
  const seen = { seated: 0, standing: 0, doorway: 0 }, bodies = new Set();
  let most = 0, walked = 0;
  for (let tick = 0; tick < 7200; tick++) {
    core.stepAssist({ cruise: 13.41 });
    core.takeEvents();
    const cars = core.streetcars.cars, poses = cars.map((c) => carPose(core.rails, c));
    const want = aboard.update(core.transitPeople, cars, poses, DT);
    assert.deepEqual(core.streetcarRiders, want, `tick ${tick}`);
    const packed = core.streetcarRidersPacked(), W = STREETCAR_RIDER_ROW.length;
    assert.equal(packed.length, want.length * W);
    want.forEach((b, i) => {
      const row = packed.slice(i * W, i * W + W);
      // (the cabin's character: `RIDER_FILES[characterFor(id, RIDER_FILES.length)]`)
      assert.deepEqual(row, [b.car ?? -1, STREETCAR_RIDER_POSES.indexOf(b.pose), characterFor(b.id, RIDER_FILES.length), b.x, b.y, b.z, b.yaw], `tick ${tick} rider ${i}`);
      bodies.add(row[2]);
      if (b.car === null) seen.doorway++; else seen[b.pose]++;
      if (b.moving) walked++;
      if (b.pose === 'seated') {
        // (on one of the car's 36 places, at the floor's height, facing along the car)
        assert.ok(SEATS.some((p) => p.x === b.x && p.z === b.z), `tick ${tick}: a seat at ${b.x}, ${b.z}`);
        assert.equal(b.y, FLOOR);
        assert.ok(b.yaw === 0 || b.yaw === Math.PI);
      }
    });
    most = Math.max(most, want.length);
  }
  assert.ok(most >= 8 && seen.seated > 10000 && seen.standing > 1000 && seen.doorway > 200 && walked > 500, `${most} at most; ${JSON.stringify(seen)}; ${walked} walking`);
  assert.ok(bodies.size >= 10, `${bodies.size} bodies`);
  assert.deepEqual(STREETCAR_RIDER_POSES, ['seated', 'standing']);
  // -- the bridge says the same, and the info says how the cabin draws them
  const bridge = createBridge(sliceText, { traffic: true });
  bridge.populate(readFileSync(PEOPLE_FILE('embarcadero'), 'utf8'));
  for (let t = 0; t < 1200; t++) { bridge.tick(2, 13.41, 0, 0, 0, 0); bridge.events(); }
  const again = createDriveCore(sliceText, { traffic: true });
  again.populate(readFileSync(PEOPLE_FILE('embarcadero'), 'utf8'));
  for (let t = 0; t < 1200; t++) { again.stepAssist({ cruise: 13.41 }); again.takeEvents(); }
  assert.ok(again.streetcarRidersPacked().length > 0);
  assert.deepEqual(bridge.streetcarRiders(), again.streetcarRidersPacked());
  const info = JSON.parse(bridge.streetcars());
  assert.deepEqual(info.riders, { source: 'waterfront/streetcar/cabin', row: STREETCAR_RIDER_ROW, poses: STREETCAR_RIDER_POSES, cap: 12, bodies: RIDER_FILES.length });
  assert.equal(STREETCAR_RIDERS.bodies, RIDER_FILES.length);
  // -- a new drive empties the cars
  core.reset();
  assert.deepEqual(core.streetcarRidersPacked(), []);
  // -- the character as crowd-humans.ts picks it, which the core copies (it does not carry three.js)
  for (let id = 0; id < 3000; id++) assert.equal(coreCharacterFor(id, 13), characterFor(id, 13), `id ${id}`);
  for (let id = ID_BASE; id < ID_BASE + ID_SPAN; id += 7) assert.equal(coreCharacterFor(id, 13), characterFor(id, 13), `id ${id}`);
  for (const n of [8, 14, 24]) for (let id = 0; id < 500; id++) assert.equal(coreCharacterFor(id, n), characterFor(id, n));
});

test('the bodies the riders inside wear are the game\'s, seated and standing as its cabin poses them', async () => {
  const bodies = await cabinRiders();
  assert.deepEqual(bodies.map((b) => b.file), [...RIDER_FILES]);
  const scene = JSON.parse(readFileSync(new URL('scene.json', SCENE_DIR('embarcadero')), 'utf8'));
  assert.deepEqual(scene.rider.streetcar, { source: 'waterfront/streetcar/cabin/pose.mjs', nodes: CABIN_RIDER_NODES });
  assert.deepEqual(scene.rider.bodies.map((b) => b.source), RIDER_FILES.map((f) => 'public/' + f), 'the cabin\'s characters in its order');
  const triangles = (skins) => skins.reduce((t, k) => t + k.indices.length / 3, 0);
  for (const [i, b] of bodies.entries()) {
    const name = b.file.replace(/.*\//, '');
    const { seated, standing } = b;
    // (pose.spec-node.mjs's own bounds: the soles on the floor, the head under the ceiling, nothing into the row ahead)
    assert.ok(Math.abs(seated.measures.soleY) <= 0.015, `${name} seated soles ${seated.measures.soleY}`);
    assert.ok(seated.measures.headTop >= 1.05 && seated.measures.headTop <= HEAD_LIMIT, `${name} seated head ${seated.measures.headTop}`);
    assert.ok(seated.measures.minZ >= -0.32, `${name} reaches ${seated.measures.minZ} toward the row ahead`);
    assert.ok(Math.abs(standing.measures.soleY) < 1e-9 && standing.measures.headTop > 1.6 && standing.measures.headTop < 1.95, `${name} stands ${standing.measures.headTop} m`);
    // (every skin baked as the cabin bakes it: the same vertices, both poses)
    assert.equal(seated.skins.length, standing.skins.length);
    for (const [k, skin] of seated.skins.entries()) {
      assert.equal(skin.positions.length, standing.skins[k].positions.length);
      assert.ok(skin.positions.every(Number.isFinite) && skin.normals.every(Number.isFinite));
    }
    // (the seated body sits on the cushion: its lowest point under the knees is at the cushion's top)
    let low = Infinity;
    for (const skin of seated.skins) for (let v = 0; v < skin.positions.length; v += 3) {
      const [x, y, z] = [skin.positions[v], skin.positions[v + 1], skin.positions[v + 2]];
      if (z > 0.1 && z < SEAT.depth - 0.05 && Math.abs(x) < 0.15) low = Math.min(low, y - cushionTopAt(z));
    }
    assert.ok(low > -0.04 && low < 0.03, `${name}: ${low} over the cushion`);
    const listed = scene.rider.bodies[i];
    assert.deepEqual(listed.streetcar.triangles, { seated: triangles(seated.skins), standing: triangles(standing.skins) }, name);
  }
});
