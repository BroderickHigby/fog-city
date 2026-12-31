// A Marina trail or bike lane cyclist thrown off their bicycle by the cab (the web game's
// waterfront/marina-trail: view.js update gives each drawn rider a person promenade/tumble.mjs may
// throw, and stops a fallen rider with their bike; bikes.js createBicycle `points` reads the rider's
// joints as drawn, `fallen` tips the machine over, poses the body to the fall's joints and keeps the
// helmet on). The drive core keeps a skeleton for each bike of the pool from the scene's record and
// runs bikes.js's own lines on it (core/trail-falls.mjs); view.js's are mirrored in core/trail-life.mjs.
// Here: the record's bodies are the game's, the joints read and the fallen bike drawn are the game's
// own bike's through a whole fall (thrown, lying, getting up, a fist or a laugh, back to the bike,
// which stands up again), the trail life stops and draws a fallen rider as the game's does tick for
// tick and lets them ride on, and the drive's cab throws a bike lane rider off on the Embarcadero.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { Matrix4 } from 'three';
import { createDriveCore } from '../core/drive-core.mjs';
import { createTrailFalls, TRAIL_FALL_HEAD, TRAIL_FALL_JOINT } from '../core/trail-falls.mjs';
import { createTrailLife, trailOf, TRAIL_ROW } from '../core/trail-life.mjs';
import { gameTrailLife, gameTrailModule, gameCyclists, cyclistRig, trailRecord } from '../tools/game-trail-life.mjs';
import { SCENE_DIR, TRAIL_LIFE_CORE } from '../tools/export-scene.mjs';
import { SLICE_FILE } from '../tools/export-slice.mjs';
import { PEOPLE_FILE } from '../tools/export-people.mjs';
import { BUNDLE_FILE } from '../tools/build-core.mjs';
import { jointPlaces } from '../tools/cyclist-pose.mjs';
import { knockOver, stepTumble } from '../../waterfront/promenade/tumble.mjs';
import { DT } from '../../src/sim/contract.ts';

const record = () => JSON.parse(readFileSync(new URL(TRAIL_LIFE_CORE, SCENE_DIR('embarcadero')), 'utf8'));

/** Each bone of the game's drawn `body` in the bike's frame (`group`'s), as a column-major 4x4, by name. */
function gamePlaces(group, body) {
  group.updateMatrixWorld(true);
  const inverse = new Matrix4().copy(group.matrixWorld).invert(), out = new Map();
  body.traverse((o) => { if (o.isBone) out.set(o.name, new Matrix4().multiplyMatrices(inverse, o.matrixWorld).elements); });
  return out;
}

/** A packed fall row at `o` of `packed`, read: the machine, the helmet and each joint's place and turn. */
function readFall(packed, o) {
  const n = packed[o + 12], joints = [];
  for (let j = 0; j < n; j++) {
    const at = o + TRAIL_FALL_HEAD + j * TRAIL_FALL_JOINT;
    joints.push({ t: packed.slice(at, at + 3), r: packed.slice(at + 3, at + 7) });
  }
  return { place: packed[o], tilt: packed[o + 1], machine: packed.slice(o + 2, o + 5), helmet: packed.slice(o + 5, o + 8), helmetTurn: packed.slice(o + 8, o + 12), joints, end: o + TRAIL_FALL_HEAD + n * TRAIL_FALL_JOINT };
}

/** The worst difference between a packed fall and the game's bike as it stands drawn. */
function fallGap(fall, bike, body) {
  const [machine, , drawn, helmet] = bike.group.children;
  const places = jointPlaces(body.joints, fall.joints.map((j, i) => ({ t: j.t, r: j.r, s: body.joints[i].rest.s })));
  const game = gamePlaces(bike.group, drawn);
  let bones = 0;
  body.joints.forEach((j, i) => { const g = game.get(j.name); for (let k = 0; k < 16; k++) bones = Math.max(bones, Math.abs(g[k] - places[i][k])); });
  return {
    machine: Math.max(Math.abs(machine.rotation.z - fall.tilt), ...machine.position.toArray().map((v, k) => Math.abs(v - fall.machine[k]))),
    helmet: Math.max(...helmet.position.toArray().map((v, k) => Math.abs(v - fall.helmet[k])), ...helmet.quaternion.toArray().map((v, k) => Math.abs(v - fall.helmetTurn[k]))),
    bones,
  };
}

test('the record\'s cyclists are the game\'s, and a thrown one is drawn as the game\'s own bike draws one, from the throw until they ride on', { timeout: 600_000 }, async () => {
  const { prototypes, bikes } = await gameCyclists(4);
  const { bodies } = record();
  assert.equal(bodies.length, 2);
  for (let n = 0; n < 2; n++) {
    const rig = await cyclistRig(prototypes[n]);
    assert.deepEqual(bodies[n], { joints: rig.joints.map(({ name, parent, rest }) => ({ name, parent, rest })), pedal: rig.pedal }, `body ${n}: the game's skeleton and pedalling`);
  }
  const falls = createTrailFalls(bodies);
  const worst = { points: 0, machine: 0, helmet: 0, bones: 0 };
  const phases = new Set();
  let tipped = 0, stoodUp = 0;
  for (let place = 0; place < 4; place++) {
    const bike = bikes[place], body = bodies[place % 2];
    const x = -3690 + place * 3.7, y = 3.1 + place * 0.05, z = -1190 - place * 2.1, heading = place * 1.4 - 2.2, phase = place * 1.13 - 4, roll = place * 0.7;
    bike.group.position.set(x, y, z); bike.group.rotation.y = -heading; bike.pose(phase, roll);
    falls.riding(place, x, y, z, heading, phase);
    // (view.js: `w.pointsNow = bike.points`, read by tumble.mjs knockOver as the throw starts)
    const want = bike.points(), got = falls.points(place);
    for (let j = 0; j < 14; j++) for (let c = 0; c < 3; c++) worst.points = Math.max(worst.points, Math.abs(got[j][c] - want[j][c]));
    // The game's rider, thrown by a cab from behind and to one side at 7 to 13 m/s, and the tumble (tumble.mjs, the game's)
    // run to its end; the core's rider is the game's state each tick.
    const w = { id: 907000 + place, type: 'cyclist', knockable: true, rides: true, v: 0, x, y, z, heading, pointsNow: bike.points };
    const speed = 7 + place * 2, car = { x: x - Math.sin(heading) * 2.4 + Math.cos(heading) * 0.9, z: z + Math.cos(heading) * 2.4 + Math.sin(heading) * 0.9, heading, speed };
    knockOver(w, car, y);
    const away = { ...car, x: car.x - 40, speed: 0 };
    const env = { height: () => y, wall: () => false, car: away, player: null, back: true, tick: 0 };
    let ticks = 0, was = null;
    while (w.fall && ticks < 60 * 30) {
      phases.add(w.fall.phase);
      bike.fallen(w, y, DT);
      falls.fallen(place, { ...w, fall: { ...w.fall } }, x, y, z, heading, phase, DT);
      const packed = falls.pack(place, []);
      assert.equal(packed.length, TRAIL_FALL_HEAD + body.joints.length * TRAIL_FALL_JOINT);
      const gap = fallGap(readFall(packed, 0), bike, body);
      for (const k of ['machine', 'helmet', 'bones']) worst[k] = Math.max(worst[k], gap[k]);
      const tilt = Math.abs(packed[1]);
      if (tilt > 1.4) tipped++;
      if (was !== null && was > 1.4 && tilt < 0.05) stoodUp++;
      was = tilt;
      env.tick++; ticks++;
      stepTumble(w, env);
    }
    assert.equal(w.fall, null, `rider ${place}: on their way again after ${ticks} ticks`);
    // (back on: bikes.js pose puts the machine and the helmet back, and the body pedals again)
    bike.pose(phase, roll); falls.riding(place, x, y, z, heading, phase);
    assert.deepEqual(falls.pack(place, []), [], 'a bike ridden packs no fall');
    const again = falls.points(place), drawn = bike.points();
    for (let j = 0; j < 14; j++) for (let c = 0; c < 3; c++) worst.points = Math.max(worst.points, Math.abs(again[j][c] - drawn[j][c]));
  }
  console.log(`# trail falls: phases ${[...phases].join(', ')}; the machine on its side ${tipped} ticks, stood up ${stoodUp} times; worst ${JSON.stringify(worst)}`);
  for (const phase of ['air', 'lie', 'up', 'mood', 'back']) assert.ok(phases.has(phase), `the fall went through '${phase}'`);
  assert.ok(tipped > 200, 'the bicycles lay on their sides');
  assert.equal(stoodUp, 0, 'and stood up again only gradually, as the rider came back to them');
  assert.ok(worst.points < 1e-6, `the joints read as the game's bike reads them (${worst.points})`);
  assert.ok(worst.machine < 1e-12, `the machine tipped and pushed as the game's (${worst.machine})`);
  assert.ok(worst.helmet < 1e-6, `the helmet on the head as the game's (${worst.helmet})`);
  assert.ok(worst.bones < 1e-5, `every bone where the game's fallen body has it (${worst.bones})`);
});

test('the trail life stops a thrown rider with their bike and draws the fall as the game\'s own does, tick for tick, until they ride on', { timeout: 600_000 }, async () => {
  // (the trail's own points from the record, 100 of them, the paving on a tilted ground as the game's makeSections lays it)
  const scene = record(), points = scene.points.slice(40, 140), trail = trailOf(points), width = scene.width;
  const ground = (x, z) => 4 + 0.002 * x - 0.0015 * z;
  const { gameMakeSections } = await gameTrailModule();
  const sections = gameMakeSections(trail, ground, () => null, { drawnGround: () => -Infinity });
  const half = width / 2;
  const rows = Array.from({ length: sections.count + 1 }, (_, i) => [sections.height(i * sections.step, -half), sections.height(i * sections.step, half)]);
  const made = trailRecord({ trail, points, width }, rows, scene.bodies);
  assert.deepEqual(made.bodies, scene.bodies);
  const core = createTrailLife(made), game = await gameTrailLife({ trail, sections, ground });
  assert.deepEqual(createTrailLife(trailRecord({ trail, points, width }, rows)).fallsPacked(), new Float64Array(0), 'none without the bodies');
  const at = trail.at(trail.length / 2, 6), car = { x: at.x, z: at.z, heading: at.heading, speed: 0 };
  const env = { height: ground, wall: () => false, car: null, player: null, back: true, tick: 0 };
  let thrown = null, mine = null, fallTicks = 0, rodeOn = -1, phases = new Set();
  const worst = { points: 0, machine: 0, helmet: 0, bones: 0 };
  for (let tick = 0; tick < 60 * 25; tick++) {
    // (main.js frame: the crowd's step first, its tumble on the cyclists as the last frame drew them: here the game's rider is
    // thrown and their fall run by tumble.mjs, the game's, and the core's rider is the game's state each tick)
    if (tick === 120) {
      const theirs = game.life.cyclists(), ours = core.cyclists();
      assert.deepEqual(ours.map(({ id, type, knockable, rides, x, y, z, heading }) => ({ id, type, knockable, rides, x, y, z, heading })),
        theirs.map(({ id, type, knockable, rides, x, y, z, heading }) => ({ id, type, knockable, rides, x, y, z, heading })), 'the drawn cyclists are the game\'s people');
      thrown = theirs[0]; mine = ours[0];
      const want = thrown.pointsNow(), got = mine.pointsNow();
      for (let j = 0; j < 14; j++) for (let c = 0; c < 3; c++) worst.points = Math.max(worst.points, Math.abs(got[j][c] - want[j][c]));
      const hit = { x: thrown.x - Math.sin(thrown.heading) * 2.4, z: thrown.z + Math.cos(thrown.heading) * 2.4, heading: thrown.heading, speed: 9 };
      knockOver(thrown, hit, thrown.y);
      env.car = { x: hit.x + 30, z: hit.z, heading: 0, speed: 0 };
    } else if (thrown?.fall) { env.tick++; stepTumble(thrown, env); }
    if (thrown) { mine.fall = thrown.fall; for (const k of ['x', 'z', 'heading', 'v', 'groundSpeed', 'thrill']) mine[k] = thrown[k]; }
    core.step(DT, car, car, []);
    await game.update(DT, car, car, []);
    const bikes = game.bikes().map((b, place) => ({ ...b, place })).filter((b) => b.visible), packed = core.packed();
    assert.equal(packed.length / TRAIL_ROW, bikes.length, `tick ${tick}: as many bikes`);
    const rowOf = new Map();
    for (let i = 0; i < packed.length; i += TRAIL_ROW) rowOf.set(packed[i], packed.slice(i, i + TRAIL_ROW));
    for (const b of bikes) {
      const row = rowOf.get(b.place);
      assert.deepEqual([row[2], row[4], -row[5]], [b.position[0], b.position[2], b.rotationY], `tick ${tick} bike ${b.place}`);
    }
    const falls = Array.from(core.fallsPacked());
    if (thrown?.fall) {
      fallTicks++; phases.add(thrown.fall.phase);
      const fall = readFall(falls, 0), b = bikes.find((g) => g.place === fall.place);
      assert.equal(fall.end, falls.length, `tick ${tick}: one fall`);
      assert.ok(b, `tick ${tick}: the fallen rider keeps their bike, drawn`);
      assert.equal(rowOf.get(fall.place)[1] + 907000, thrown.id, 'the thrown rider\'s');
      assert.equal(core.riders.concat(core.laneRiders).find((r) => r.person === mine).speed, 0, 'stopped');
      const gap = fallGap(fall, b, made.bodies[fall.place % 2]);
      for (const k of ['machine', 'helmet', 'bones']) worst[k] = Math.max(worst[k], gap[k]);
      assert.equal(core.info().fallen, 1);
    } else {
      assert.deepEqual(falls, [], `tick ${tick}: no fall`);
      if (thrown && rodeOn < 0) rodeOn = tick;
    }
  }
  console.log(`# thrown on the trail: ${fallTicks} ticks off the bike (${[...phases].join(', ')}), riding on at tick ${rodeOn}; worst ${JSON.stringify(worst)}`);
  assert.ok(fallTicks > 300 && rodeOn > 0, 'thrown, and on their way again');
  assert.ok(core.riders.find((r) => r.person === mine).speed > 1, 'riding again');
  assert.ok(worst.points < 1e-6 && worst.machine < 1e-12 && worst.helmet < 1e-6 && worst.bones < 1e-5, JSON.stringify(worst));
});

test('the drive\'s cab throws a bike lane rider off on the Embarcadero, their bike lies on its side until they have walked back to it and ride on, and the bundle tells it as the module does', { timeout: 900_000 }, async () => {
  const sliceText = readFileSync(SLICE_FILE('embarcadero'), 'utf8'), peopleText = readFileSync(PEOPLE_FILE('embarcadero'), 'utf8');
  const recordText = readFileSync(new URL(TRAIL_LIFE_CORE, SCENE_DIR('embarcadero')), 'utf8');
  const module = createDriveCore(sliceText);
  module.populate(peopleText);
  assert.equal(module.trailRiders(recordText), 26);
  const context = vm.createContext(Object.create(null));
  vm.runInContext(readFileSync(BUNDLE_FILE, 'utf8'), context, { filename: 'DriveCore.js' });
  context.sliceText = sliceText;
  const bridge = vm.runInContext('FogCityDriveCore.createBridge(sliceText)', context);
  bridge.populate(peopleText);
  assert.equal(bridge.trailLife(recordText), 26);
  const both = (fn) => { fn(module); fn(bridge.core); };
  for (let t = 0; t < 30; t++) both((c) => c.step({ throttle: 0, steer: 0 }));
  const rows = (packed) => Array.from({ length: packed.length / TRAIL_ROW }, (_, i) => Array.from(packed.slice(i * TRAIL_ROW, (i + 1) * TRAIL_ROW)));
  // (the bike lane's riders beside the cab at the start, up the northbound Embarcadero: the one ahead of it)
  const ahead = rows(module.trailPacked()).find((b) => b[1] >= 100 && (b[2] - module.car.x) * Math.sin(module.car.heading) - (b[4] - module.car.z) * Math.cos(module.car.heading) > 20);
  assert.ok(ahead, 'a bike lane rider ahead of the cab');
  const id = ahead[1], heading = ahead[5], x = ahead[2] - Math.sin(heading) * 3.2, z = ahead[4] + Math.cos(heading) * 3.2;
  // (the cab put 3.2 m behind them in the lane at 9 m/s, on at a little gas for 1.5 s past the hit, then braking to a stop)
  both((c) => c.placeCar({ x, z, y: c.ground(x, z), heading, speed: 9 }));
  let thrown = -1, back = -1, tipped = 0, stillAt = null, moved = 0, compared = 0;
  for (let t = 0; t < 60 * 30; t++) {
    const input = { throttle: thrown < 0 || t < thrown + 90 ? 0.2 : 0, steer: 0, brake: thrown >= 0 && t >= thrown + 90 ? 1 : 0 };
    both((c) => c.step(input));
    const falls = Array.from(module.trailFallsPacked()), bike = rows(module.trailPacked()).find((b) => b[1] === id);
    if (t % 15 === 0) {
      assert.deepEqual(Array.from(bridge.trailFalls()), falls, `tick ${t}: the bundle's falls`);
      assert.deepEqual(Array.from(bridge.trailBikes()), Array.from(module.trailPacked()), `tick ${t}: the bundle's bikes`);
      compared++;
    }
    if (thrown < 0 && module.trailInfo().fallen) thrown = t;
    if (thrown >= 0 && back < 0) {
      if (!module.trailInfo().fallen) { back = t; stillAt = [bike[2], bike[4]]; continue; }
      const fall = readFall(falls, 0);
      assert.equal(fall.end, falls.length, `tick ${t}: one fall`);
      assert.ok(bike && bike[0] === fall.place, `tick ${t}: on the thrown rider's bike, drawn where they left it`);
      assert.equal(fall.joints.length, JSON.parse(recordText).bodies[fall.place % 2].joints.length);
      if (Math.abs(fall.tilt) > 1.4) tipped++;
      stillAt ??= [bike[2], bike[4]];
      assert.deepEqual([bike[2], bike[4]], stillAt, `tick ${t}: the bike stays where it fell`);
    }
    if (back >= 0) {
      assert.deepEqual(falls, [], `tick ${t}: no fall once they are back on`);
      if (bike) moved = Math.hypot(bike[2] - stillAt[0], bike[4] - stillAt[1]);
      if (t > back + 180) break;
    }
  }
  console.log(`# thrown on the Embarcadero: rider ${id} thrown on tick ${thrown} after the cab was put behind them, the bike on its side ${tipped} ticks, back on at tick ${back}, ${moved.toFixed(2)} m on 3 s later (${compared} ticks compared with the bundle)`);
  assert.ok(thrown >= 0 && thrown < 30, 'thrown off as the cab reached the bicycle');
  assert.ok(tipped > 300, 'the bicycle lay on its side');
  assert.ok(back > thrown + 300, 'until the rider had got up and walked back to it');
  // (on toward the cab, which stands in the lane 20 m ahead of them: they ride up to it slowly, as a rider eases for what is ahead)
  assert.ok(moved > 1, 'and they rode on');
});
