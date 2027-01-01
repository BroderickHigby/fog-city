// The street's furnishings: lamp posts, the Ferry Building's granite bollards, and the light
// furniture a car knocks about (bins, benches, news and bike racks). Where each one stands comes
// from the running game by the scenery capture; this file holds that record to the game's own
// placement modules where they can run in Node, and holds what the car does to each to the game's
// own rules (breakable-props.mjs, knockables/knocks.mjs, knockables/pose.js, falling-lamps.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import * as T from 'three';
import { createDriveCore, FURNISHINGS } from '../core/drive-core.mjs';
import { SLICE_FILE } from '../tools/export-slice.mjs';
import { BUNDLE_FILE } from '../tools/build-core.mjs';
import { SCENERY_DIR, corridorOf } from '../tools/capture-scenery.mjs';
import { PROP_SPECS } from '../../src/sim/props.ts';
import { CAR } from '../../src/sim/car.ts';
import { DT } from '../../src/sim/contract.ts';
import { meshGroundHeight, circleBlocked } from '../../src/sim/world.ts';
import { marinaLamps, surveyedMarinaBlock } from '../../waterfront/marina-landmarks/residential-lamps.mjs';
import { crossingStones } from '../../waterfront/embarcadero/ferry-lamps.js';
import { ferryTransform } from '../../waterfront/south-waterfront/plan.mjs';
import { createFallingLamps } from '../../waterfront/falling-lamps.js';
import { createKnocks } from '../../waterfront/knockables/knocks.mjs';
import { knockedMatrix } from '../../waterfront/knockables/pose.js';
import { CURB_BASE_LIFT } from '../../waterfront/curbs.mjs';

const sliceText = readFileSync(SLICE_FILE('embarcadero'), 'utf8');
const slice = JSON.parse(sliceText);
const manifest = JSON.parse(readFileSync(new URL('scenery.json', SCENERY_DIR('embarcadero')), 'utf8'));
const listed = manifest.furnishings;

/** A core at the grid, and places ahead of the car: `d` m on, `side` m to its right. */
function atTheGrid(options = {}) {
  const core = createDriveCore(sliceText, options);
  const grid = { x: core.car.x, z: core.car.z, heading: core.car.heading };
  const fx = Math.sin(grid.heading), fz = -Math.cos(grid.heading);
  const ahead = (d, side = 0) => ({ x: grid.x + fx * d - fz * side, z: grid.z + fz * d + fx * side });
  const along = () => (core.car.x - grid.x) * fx + (core.car.z - grid.z) * fz;
  /** The car on the grid again, rolling at `speed`. */
  const roll = (speed) => core.placeCar({ ...grid, y: core.ground(grid.x, grid.z), speed });
  return { core, grid, ahead, along, roll };
}
/** `ticks` of the drive with the wheel straight; `each(frame, events, tick)`. */
function drive(core, ticks, throttle, each = () => {}) {
  for (let t = 0; t < ticks; t++) {
    const frame = core.step({ throttle, steer: 0 });
    each(frame, core.takeEvents(), t);
  }
}

test('the pack\'s record of the street lists each furnishing once, by a name that says what and where', () => {
  assert.ok(listed, 'scenery.json has furnishings (capture-scenery.mjs)');
  const all = [...listed.lamps, ...listed.stones, ...listed.knockables];
  assert.equal(new Set(all.map((e) => e.id)).size, all.length, 'each named once');
  for (const e of all) {
    assert.match(e.id, /^[a-z-]+@-?\d+\.\d,-?\d+\.\d$/);
    assert.ok([e.x, e.y, e.z].every(Number.isFinite), e.id);
    const [, x, z] = /@(.+),(.+)$/.exec(e.id);
    assert.ok(Math.abs(Number(x) - e.x) <= 0.051 && Math.abs(Number(z) - e.z) <= 0.051, `${e.id} is named for where it stands`);
  }
  const core = createDriveCore(sliceText);
  const corridor = corridorOf(core, slice);
  for (const e of all) assert.ok(corridor(e.x, e.z), `${e.id} is within the capture's reach of the road`);
  // (the whole course: a lamp about every 29 m of it, and furniture on most blocks)
  assert.ok(listed.lamps.length > 120, `${listed.lamps.length} lamp posts`);
  assert.ok(listed.knockables.length > 300, `${listed.knockables.length} light things`);
  assert.deepEqual([...new Set(listed.knockables.map((k) => k.kind))].sort(), [...FURNISHINGS.knocked].sort(), 'the furniture layer\'s knockable kinds, all four along this course');
  for (const k of listed.knockables) assert.ok(Number.isFinite(k.yaw) && Math.abs(k.yaw) <= Math.PI, k.id);
  // (the roadside's four styles: since Dec 24 the Embarcadero's own twin lamps past the Ferry Building's; and the
  // south waterfront's posts by the Ferry Building within reach of the road)
  assert.deepEqual([...new Set(listed.lamps.map((l) => l.style))].sort(), ['embarcadero', 'ferry', 'lantern', 'mast', 'south']);
  // the core takes them all
  assert.deepEqual(core.furnish(manifest), { lamps: listed.lamps.length, stones: listed.stones.length, knockables: listed.knockables.length, kerbCars: manifest.kerbCars.cars.length });
  assert.deepEqual(core.furnish(JSON.stringify(listed)), { lamps: listed.lamps.length, stones: listed.stones.length, knockables: listed.knockables.length, kerbCars: 0 }, 'as the whole record or its furnishings, as text or not (the kerb cars are the whole record\'s: kerb-cars.spec-node.mjs)');
  assert.deepEqual(core.furnish('not a record'), { lamps: 0, stones: 0, knockables: 0, kerbCars: 0 });
});

test('the bollards the pack draws are the game\'s crossing stones (embarcadero/ferry-lamps.js)', () => {
  const core = createDriveCore(sliceText);
  const corridor = corridorOf(core, slice);
  const stones = crossingStones(ferryTransform(), (x, z) => meshGroundHeight(core.world, x, z));
  assert.equal(stones.length, 16);
  for (const s of stones) assert.equal(s.r, FURNISHINGS.stoneR, 'the circle the core gives a bollard');
  const near = stones.filter((s) => corridor(s.x, s.z));
  assert.equal(listed.stones.length, near.length, 'every stone within reach of the road, and no other');
  for (const s of near) {
    const got = listed.stones.find((e) => Math.hypot(e.x - s.x, e.z - s.z) < 0.01);
    assert.ok(got, `${s.id} is drawn where the game stands it`);
    // (the game draws a stone as a ball with its middle 0.288 m over the ground: graniteBollards `p.y+.288`)
    assert.ok(Math.abs(got.y - (s.y + 0.288)) < 0.01, `${s.id}: on the game's ground`);
  }
});

test('the lamp posts the pack draws stand where the game\'s roadside puts lamps (roadside.js, marina-landmarks/residential-lamps.mjs)', () => {
  const core = createDriveCore(sliceText);
  const ground = (x, z) => meshGroundHeight(core.world, x, z);
  // The route's own lamps (roadside.js createRoadside: every 29 m from metre 16, 1.3 m behind the
  // kerb line, the Ferry Building's pendants within 250 m of its tower, the old twin lamps along the rest of The
  // Embarcadero, one-armed masts on the other streets) and the Marina's (the
  // surveyed poles and the residential lanterns). The game leaves out those with no kerb under
  // them or with a wall in the way, which needs its drawn scene: so every lamp drawn must be one
  // of these, and most of these within reach must be drawn.
  const planned = [];
  for (let s = 16; s < core.route.length - 6; s += 29) {
    const street = core.route.street(s);
    if (street.id === surveyedMarinaBlock) continue;
    const p = core.route.at(s, street.width / 2 + 1.3);
    planned.push({ x: p.x, z: p.z, y: ground(p.x, p.z) + 0.38, style: Math.hypot(p.x, p.z) < 250 ? 'ferry' : street.name === 'The Embarcadero' ? 'embarcadero' : 'mast' });
  }
  for (const p of marinaLamps(slice.roads, core.route)) planned.push({ x: p.x, z: p.z, y: ground(p.x, p.z) + 0.32, style: p.style });
  for (const lamp of listed.lamps.filter((l) => l.style !== 'south')) {
    const plan = planned.find((p) => Math.hypot(p.x - lamp.x, p.z - lamp.z) < 0.01);
    assert.ok(plan, `${lamp.id} is one of the game's lamps`);
    assert.equal(lamp.style, plan.style, lamp.id);
    assert.ok(Math.abs(lamp.y - plan.y) < 0.01, `${lamp.id}: its foot at the height the game gives it (${lamp.y} against ${plan.y})`);
  }
  const corridor = corridorOf(core, slice);
  const within = planned.filter((p) => corridor(p.x, p.z));
  assert.ok(listed.lamps.length >= within.length * 0.8, `${listed.lamps.length} drawn of the ${within.length} planned within reach`);
  // The south waterfront's (south-waterfront/index.js: its lamp poles and lanterns, one instance a
  // post of plan.lamps, standing on the post's foot): each drawn one is a post the slice carries
  // (the capture reads round its stations, so not every post within the corridor is drawn). The
  // core names a fall of one by the piece drawn.
  const south = listed.lamps.filter((l) => l.style === 'south');
  for (const lamp of south) {
    const post = slice.southContacts.lamps.find((p) => Math.hypot(p.x - lamp.x, p.z - lamp.z) < 0.01);
    assert.ok(post, `${lamp.id} is one of the south waterfront's posts`);
    assert.ok(Math.abs(lamp.y - post.y) < 0.01, `${lamp.id}: on the post's foot`);
  }
  const reachable = slice.southContacts.lamps.filter((p) => corridor(p.x, p.z));
  assert.ok(south.length > 0 && south.length <= reachable.length, `${south.length} of the ${reachable.length} south waterfront posts within the corridor drawn`);
});

test('a lamp post stops a slow car and goes over under a fast one, by the game\'s rule for a lamp', () => {
  const { core, ahead, along, roll } = atTheGrid();
  const lamp = { id: 'lamp@test', ...ahead(10) };
  assert.deepEqual(core.furnish({ lamps: [lamp] }), { lamps: 1, stones: 0, knockables: 0, kerbCars: 0 });
  // under the lamp's break speed (src/sim/props.ts) it is a post in the road
  assert.equal(PROP_SPECS.lamp.breakSpeed, 6);
  // (today's player car pulls past it on a tenth of the pedal: this one rolls in on none)
  roll(4.5);
  let events = [];
  drive(core, 360, 0, (f, e) => { events.push(...e); assert.ok(f.speed < PROP_SPECS.lamp.breakSpeed, `this car never reaches the break speed (${f.speed})`); });
  assert.ok(!events.some((e) => e.type === 'topple'), 'still standing');
  assert.ok(events.some((e) => e.type === 'hit'), 'the car struck it');
  assert.ok(along() < 10 - CAR.halfLength + 0.5, `the car is held short of the lamp (${along().toFixed(2)} m on)`);
  // at speed it goes over, away from the car, and is out of the way
  roll(14);
  events = [];
  const speeds = [];
  drive(core, 240, 1, (f, e) => { events.push(...e); speeds.push(f.speed); });
  const fell = events.filter((e) => e.type === 'topple');
  assert.equal(fell.length, 1);
  assert.deepEqual([fell[0].id, fell[0].kind, fell[0].x, fell[0].z], ['lamp@test', 'lamp', lamp.x, lamp.z]);
  const fx = Math.sin(core.car.heading), fz = -Math.cos(core.car.heading);
  assert.ok(fell[0].nx * fx + fell[0].nz * fz > 0.9, 'pushed over the way the car was going');
  assert.equal(core.frame().toppled, 1);
  assert.ok(along() > 40, 'the car drove on');
  // (heard as the game's impact tracker names a 180 kg body that gives way: a panel strike)
  assert.ok(events.some((e) => e.type === 'sound' && e.kind === 'vehicle'));
  // a new drive stands it up again
  core.reset();
  roll(4.5);
  events = [];
  drive(core, 360, 0, (f, e) => events.push(...e));
  assert.ok(events.some((e) => e.type === 'hit') && along() < 10 - CAR.halfLength + 0.5, 'standing again after reset');
});

test('a granite bollard stands fast at any speed', () => {
  const { core, ahead, along, roll } = atTheGrid();
  core.furnish({ stones: [{ id: 'stone@test', ...ahead(14) }] });
  roll(14);
  const events = [];
  drive(core, 300, 1, (f, e) => events.push(...e));
  assert.ok(!events.some((e) => e.type === 'topple' || e.type === 'knock'));
  assert.ok(events.some((e) => e.type === 'hit'));
  assert.ok(along() < 14 + CAR.halfLength, `the car did not get past it (${along().toFixed(2)} m on)`);
});

test('a light thing in the car\'s way is thrown, tumbles and comes to rest as the game\'s knockables have it', () => {
  // (the car each tick as its body step left it, which the knocks take)
  let tapped = null;
  const run = (furnished) => {
    const { core, ahead } = atTheGrid(furnished ? { knockTap: (car) => { tapped = car; } } : {});
    const y = core.ground(ahead(12).x, ahead(12).z) + 0.16;
    const bin = { id: 'litter-bin@test', kind: 'litter-bin', ...ahead(12, 0.4), y, yaw: 0.7 };
    // (a hydrant comes off its bolts too (knockables/knocks.mjs, 2026-12-25): this one well off the car's line)
    const hydrant = { id: 'hydrant@test', kind: 'hydrant', ...ahead(13, 9), y, yaw: 0 };
    if (furnished) assert.deepEqual(core.furnish({ knockables: [bin, hydrant] }), { lamps: 0, stones: 0, knockables: 2, kerbCars: 0 });
    return { core, bin, hydrant };
  };
  const { core, bin, hydrant } = run(true), plain = run(false).core;
  // The game's own knockables as main.js makes them (`createKnocks({ floor: streetFloor, blocked, people })`: the street's
  // floor, its walls, and nobody on foot near this grid), with the layer's items (street-furniture-layer.js near), stepped
  // beside the core's with the car each tick left the body step with.
  const items = [bin, hydrant].map((k) => ({ key: k.id, kind: k.kind, x: k.x, z: k.z, y: k.y, yaw: k.yaw }));
  const game = createKnocks({ floor: (x, z) => core.ground(x, z) + CURB_BASE_LIFT + core.tireHeight(x, z), blocked: (x, z, r) => circleBlocked(core.world, x, z, r), people: () => [] });
  game.add({ near: (point, reach) => items.filter((it) => !(Math.abs(it.x - point.x) > reach + 1 || Math.abs(it.z - point.z) > reach + 1)) });
  let struck = -1, rested = -1, checked = 0, first = null;
  for (let t = 0; t < 600 && rested < 0; t++) {
    const frame = core.step({ throttle: 1, steer: 0 });
    const events = core.takeEvents().filter((e) => e.type === 'knock');
    const bare = plain.step({ throttle: 1, steer: 0 });
    plain.takeEvents();
    if (struck < 0) {
      // until the car reaches it the thing changes nothing: the two drives are one
      assert.deepEqual(tapped, plain.car);
      const after = game.step(tapped, DT);
      if (!game.knocked(bin.id)) {
        assert.equal(events.length, 0);
        assert.deepEqual([frame.x, frame.z, frame.speed], [bare.x, bare.z, bare.speed], `tick ${t}`);
        continue;
      }
      struck = t;
      // the strike costs the car what the game's blow takes, off its speed and its sideways slip
      assert.ok(after.speed < bare.speed && after.speed > bare.speed * 0.9, `${bare.speed} m/s to ${after.speed}`);
      assert.deepEqual([core.car.speed, core.car.lateral, core.car.x, core.car.z], [after.speed, after.lateral, after.x, after.z]);
      first = events[0];
    } else game.step(tapped, DT);
    // each tick it moves, the app is told where the game's own knockables have it
    const pose = game.pose(bin.id);
    assert.equal(events.length, 1, `tick ${t}: one line for the one thing moving`);
    const e = events[0];
    assert.deepEqual([e.id, e.kind, e.rest], [bin.id, 'litter-bin', pose.rest]);
    // ... drawn as the game draws it (knockables/pose.js knockedMatrix, as street-furniture-layer.js calls it): the app's
    // model of the thing already stands at the thing's own turn, so the app sets its base and the body's turn past that
    const want = knockedMatrix(pose, new T.Matrix4());
    const got = new T.Matrix4().compose(new T.Vector3(e.x, e.y, e.z), new T.Quaternion().fromArray(e.q), new T.Vector3(1, 1, 1))
      .multiply(new T.Matrix4().makeRotationY(bin.yaw));
    for (let i = 0; i < 16; i++) assert.ok(Math.abs(got.elements[i] - want.elements[i]) < 1e-12, `tick ${t}: element ${i} of its drawn pose`);
    checked++;
    if (pose.rest) rested = t;
  }
  assert.ok(struck > 60 && struck < 140, `struck on tick ${struck}`);
  assert.ok(rested - struck > 30 && rested - struck < 240, `it flew and slid for ${rested - struck} ticks`);
  assert.equal(checked, rested - struck + 1);
  assert.ok(!game.knocked(hydrant.id), 'the hydrant off the line stays on its bolts');
  const lying = game.pose(bin.id);
  assert.ok(Math.hypot(lying.x - bin.x, lying.z - bin.z) > 2, 'it lies some metres from where it stood');
  const [qx, , qz] = lying.q;
  assert.ok(Math.abs(1 - 2 * (qx * qx + qz * qz)) < 1e-3, 'on its side');
  // once it lies still the app hears no more of it
  let more = 0;
  drive(core, 120, 1, (f, e) => { more += e.filter((x) => x.type === 'knock').length; });
  assert.equal(more, 0);
  // a new drive stands it up again, to be knocked again from its place, the same way
  core.reset();
  let again = null;
  drive(core, 200, 1, (f, e) => { again ??= e.find((x) => x.type === 'knock') ?? null; });
  assert.deepEqual(again, first);
  // (the line comes after the blow's first tick of flight, as the game's knocks step it: 5.5 cm from its spot since main 00232d1e)
  assert.ok(Math.hypot(first.x - bin.x, first.z - bin.z) < 0.1 && Math.abs(first.q[3] - 1) < 1e-12 && !first.rest, 'struck where it stood, upright');
});

test('the street the pack records does not move the car until it is struck, and a drive along it knocks things about', () => {
  // the game's cautious driver down the first kilometre, with the street as the pack has it and without
  const furnished = createDriveCore(sliceText), bare = createDriveCore(sliceText);
  furnished.furnish(manifest);
  let same = 0, knocks = 0;
  for (let t = 0; t < 60 * 60; t++) {
    const a = furnished.stepAssist({ gas: 1 }), b = bare.stepAssist({ gas: 1 });
    knocks += furnished.takeEvents().filter((e) => e.type === 'knock' || e.type === 'kerb' || (e.type === 'topple' && e.kind === 'lamp')).length;
    bare.takeEvents();
    if (a.x === b.x && a.z === b.z && a.speed === b.speed) same++;
  }
  // (Ride Along's driver keeps to the lane: the furniture is on the kerb, the lamps behind it, and
  // the record's kerb cars, which the core is handed with it, on the side streets)
  assert.equal(knocks, 0, 'the assisted driver touches none of it');
  assert.equal(same, 60 * 60, 'and the drive is the same drive, tick for tick');
});

test('a fallen lamp turns as waterfront/falling-lamps.js turns it', () => {
  // The game's own fall, stepped at 90 Hz on one pole standing at its foot.
  const foot = { x: 5, y: 0.38, z: -3 };
  const mesh = () => {
    const m = new T.Matrix4().makeTranslation(foot.x, foot.y, foot.z);
    return { m, getMatrixAt(i, out) { out.copy(this.m); }, setMatrixAt(i, pose) { this.m = pose.clone(); }, instanceMatrix: {} };
  };
  const pole = mesh(), pool = mesh();
  const falls = createFallingLamps([foot], [pole], [pool]);
  assert.equal(falls.topple({ index: 0 }, 0, 0), false, 'no push, no fall');
  assert.equal(falls.topple({ index: 0 }, 0.6, -0.8), true);
  assert.deepEqual(pool.m.elements.filter((v, i) => i % 5 === 0).slice(0, 3), [0, 0, 0], 'its light goes out');
  const angleOf = () => {
    // (a point 1 m up the pole: how far it has turned about the foot, and about which level axis)
    const tip = new T.Vector3(foot.x, foot.y + 1, foot.z).applyMatrix4(pole.m.clone().multiply(new T.Matrix4().makeTranslation(-foot.x, -foot.y, -foot.z)));
    const v = tip.sub(new T.Vector3(foot.x, foot.y, foot.z));
    return { angle: Math.acos(Math.max(-1, Math.min(1, v.y))), v };
  };
  const rest = Math.PI * 0.49;
  let age = 0, restedAt = null;
  const seen = [];
  for (let k = 1; k <= 90; k++) {
    falls.update(1 / 90);
    age += 1 / 90;
    const { angle, v } = angleOf();
    const want = Math.min(rest, 0.60 * age + 2.25 * age ** 2);
    assert.ok(Math.abs(angle - want) < 1e-9, `after ${age.toFixed(3)} s: ${angle} against ${want}`);
    // it falls the way it was pushed: over the level axis (dz, 0, -dx), as the app turns it (y cross the push)
    if (angle > 0.01) assert.ok(Math.abs(v.x / Math.hypot(v.x, v.z) - 0.6) < 1e-9 && Math.abs(v.z / Math.hypot(v.x, v.z) + 0.8) < 1e-9);
    if (restedAt === null && angle === rest) restedAt = age;
    if (k % 15 === 0) seen.push(+angle.toFixed(6));
  }
  // (LampFall in the app's kit holds these: the time to the ground, and the turn on the way)
  const seconds = (-0.60 + Math.sqrt(0.60 ** 2 + 4 * 2.25 * rest)) / (2 * 2.25);
  assert.ok(Math.abs(seconds - 0.704489) < 1e-6, String(seconds));
  assert.ok(restedAt > seconds - 1e-9 && restedAt < seconds + 1 / 90 + 1e-9, `down after ${restedAt} s`);
  assert.deepEqual(seen, [0.1625, 0.45, 0.8625, 1.4, 1.53938, 1.53938]);
});

test('the bundle\'s bridge takes the street from the pack\'s record as text, as DriveCore.swift hands it over', () => {
  const context = vm.createContext(Object.create(null));
  vm.runInContext(readFileSync(BUNDLE_FILE, 'utf8'), context, { filename: 'DriveCore.js' });
  context.sliceText = sliceText;
  context.sceneryText = JSON.stringify(manifest);
  const { ahead } = atTheGrid();
  context.testText = JSON.stringify({ furnishings: { lamps: [{ id: 'lamp@test', ...ahead(60) }], stones: [], knockables: [{ id: 'bench@test', kind: 'bench', ...ahead(12), y: 3, yaw: 0 }] } });
  const all = listed.lamps.length + listed.stones.length + listed.knockables.length;
  assert.equal(vm.runInContext('var bridge = FogCityDriveCore.createBridge(sliceText); bridge.furnish(sceneryText)', context), all);
  assert.equal(vm.runInContext('bridge.furnish("")', context), 0, 'no pack, no furnishings');
  assert.equal(vm.runInContext('bridge.furnish(testText)', context), 2);
  // raw controls, full throttle from the grid: the bench is thrown, then the lamp goes over
  const told = JSON.parse(vm.runInContext('var out = []; for (var t = 0; t < 300; t++) { bridge.tick(3, 1, 0, 0, 0, 0, 0); out.push.apply(out, JSON.parse(bridge.events())); } JSON.stringify(out)', context));
  const module = createDriveCore(sliceText);
  module.furnish(JSON.parse(context.testText));
  const want = [];
  drive(module, 300, 1, (f, e) => want.push(...e));
  assert.deepEqual(told, JSON.parse(JSON.stringify(want)), 'the same events as the core module gives');
  const kinds = told.filter((e) => e.type === 'knock' || e.type === 'topple').map((e) => `${e.type} ${e.id}`);
  assert.equal(kinds[0], 'knock bench@test');
  // (the bench, dropped from 3 m, still slides when the lamp goes over)
  assert.ok(kinds.includes('topple lamp@test'));
  for (const e of told.filter((x) => x.type === 'knock')) assert.ok([e.x, e.y, e.z].every(Number.isFinite) && e.q.length === 4 && e.q.every(Number.isFinite) && typeof e.rest === 'boolean');
});
