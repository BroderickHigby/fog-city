// A person near the cab knocked over, as the web game draws them: in the air over the bonnet, on the
// ground and getting up, their skinned body follows the tumble's fourteen joints after its clips
// (view.js: `fallers.get(rigId).pose((w.jog?runners:humans).rootOf(rigId),w)`; run-club.js
// `if(down)a.body.pose(a.model,w)`; promenade/tumble-body.js over skateboard/body.js). The drive core
// runs the game's tumble with its crowd and hands each fall over (core/near-falls.mjs NEAR_FALL); the
// app poses the bones from it (FogCityDriveKit TumblePose.swift; tools/near-pose.mjs nearTumble is
// the same in JavaScript). Here: the pose is the game's own on the game's own bodies through whole
// falls; the core hands over what view.js hands the tumble's pose, the stand-ins as the game's
// bodies; the drive's cab knocks a walker over at the Ferry Building and the bundle tells the fall as
// the module does; a run club runner the cab knocks over is posed so too.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import vm from 'node:vm';
import { createDriveCore } from '../core/drive-core.mjs';
import { NEAR_ROW, NEAR_PLAY } from '../core/near-bodies.mjs';
import { NEAR_FALL, readNearFalls } from '../core/near-falls.mjs';
import { RUN_CLUB } from '../core/run-club.mjs';
import { gameNearBodies, gameNearMaker, nearCore, readNearClips, posedBones, NEAR_CLIPS_FILE } from '../tools/game-near-bodies.mjs';
import { nearPoser, shoesOf, nearPose, bonePlaces, multiply, nearTumble } from '../tools/near-pose.mjs';
import { readSkin } from '../tools/fcskin.mjs';
import { SLICE_FILE } from '../tools/export-slice.mjs';
import { PEOPLE_FILE } from '../tools/export-people.mjs';
import { BUNDLE_FILE } from '../tools/build-core.mjs';
import { knockOver, leapAway } from '../../waterfront/promenade/tumble.mjs';
import { createTumbleBody } from '../../waterfront/promenade/tumble-body.js';
import { J } from '../../waterfront/skateboard/points.mjs';

const dir = new URL('../FogCityVision/Resources/Scene/embarcadero/', import.meta.url);
const scene = JSON.parse(readFileSync(new URL('scene.json', dir), 'utf8'));
const onDisk = existsSync(new URL(NEAR_CLIPS_FILE, dir)) && scene.nearBodies && scene.nearBodies.bodies.every((b) => existsSync(new URL(b.skin, dir)));
const skip = onDisk ? false : 'the scene is not exported (node visionos/tools/export-scene.mjs)';
const sliceText = readFileSync(SLICE_FILE('embarcadero'), 'utf8'), peopleText = readFileSync(PEOPLE_FILE('embarcadero'), 'utf8');
const cruise = { cruise: 13.41, gas: 0, brake: 0, lane: 0, boost: 0 };
const near = await gameNearBodies();
const record = nearCore(near);
const WIDTH = NEAR_FALL.head.length + NEAR_FALL.joints * 3;

/** A body's rows from a packed list (NEAR_ROW, then NEAR_PLAY each). */
function rowsOf(packed) {
  const out = [];
  for (let i = 0; i < packed.length;) {
    const n = packed[i + NEAR_ROW.length - 1], row = Array.from(packed.slice(i, i + NEAR_ROW.length + n * NEAR_PLAY.length));
    out.push(row);
    i += row.length;
  }
  return out;
}
/** tumble-body.js's own reading of a fall: the joints, the look, the shoes' way. */
function fallOf(w) {
  const f = w.fall, ahead = [Math.sin(w.heading), 0, -Math.cos(w.heading)];
  return { points: f.points, look: f.look ?? null, shoes: f.phase === 'air' || f.phase === 'lie' || (f.phase === 'up' && !(f.shoes > 0)) ? null : ahead };
}
/** One the crowd's tumble may knock over (crowd.mjs stepPerson: `if(state.tumble&&!w.dog&&!state.taken?.(w.id)){`). */
const tumbles = (core, w) => !w.dog && !core.crowd.taken?.(w.id);
/** A cab `speed` m/s coming up behind `w` (crowd.mjs meetPlayer's car at the moment it reaches them). */
const behind = (w, speed) => ({ x: w.x - Math.sin(w.heading) * 2.4, z: w.z + Math.cos(w.heading) * 2.4, heading: w.heading, speed });

test('the tumble\'s pose on a near body is the game\'s own tumble-body.js on the game\'s own bodies, through whole falls', { skip, timeout: 900_000 }, () => {
  const poser = nearPoser(readNearClips(readFileSync(new URL(NEAR_CLIPS_FILE, dir))));
  const skins = scene.nearBodies.bodies.map((b) => readSkin(readFileSync(new URL(b.skin, dir))));
  const shoes = skins.map(shoesOf);
  const core = createDriveCore(sliceText, { traffic: true, nearBodies: record, nearGame: gameNearMaker(near) });
  core.populate(peopleText);
  const worst = { position: 0, turn: 0, scale: 0, world: 0 }, phases = new Map();
  // (thrown by a cab coming up behind them at so many m/s, shoved at a walking pace and over the bonnet faster; or
  // leaping so many metres out of a fast cab's way, their eyes on it as they wind up and land)
  const acts = [['knock', 9], ['knock', 4], ['leap', 2.4], ['knock', 13], ['knock', 6.5], ['leap', 3.2], ['knock', 16]];
  let compared = 0, knocked = 0, leapt = 0, looked = 0, shod = 0;
  const acted = [];
  for (let tick = 0; tick < 2200; tick++) {
    core.stepAssist(cruise); core.takeEvents();
    const rows = rowsOf(core.nearPacked());
    for (const row of rows) {
      const w = core.crowd.people.find((p) => p.id === row[0]);
      if (!w?.fall?.points) continue;
      const b = row[1], body = poser.header.bodies[b], fall = fallOf(w);
      const pose = nearPose(poser, skins[b], shoes[b], row);
      assert.ok(nearTumble(poser.header, body, pose.locals, pose.root, fall), 'the body has the bones the tumble turns');
      // (the game's: its tumble-body.js on its own body after the clips, put back before the next tick's mixer as view.js does)
      const game = core.nearBodies.bodyOf(row[0]), tumble = createTumbleBody();
      assert.ok(tumble.pose(game.root, w));
      game.root.updateMatrixWorld(true);
      const bones = posedBones(game.root), places = bonePlaces(body, pose.locals), m = new Float64Array(16);
      for (const [j, bone] of bones.entries()) {
        const l = pose.locals.subarray(j * 10, j * 10 + 10), q = bone.quaternion;
        for (let i = 0; i < 3; i++) worst.position = Math.max(worst.position, Math.abs(l[i] - bone.position.getComponent(i)));
        for (let i = 0; i < 3; i++) worst.scale = Math.max(worst.scale, Math.abs(l[7 + i] - bone.scale.getComponent(i)));
        const dot = Math.abs(l[3] * q.x + l[4] * q.y + l[5] * q.z + l[6] * q.w) / Math.hypot(l[3], l[4], l[5], l[6]) / q.length();
        worst.turn = Math.max(worst.turn, 2 * Math.acos(Math.min(1, dot)));
        multiply(m, 0, pose.root, 0, places, j * 16);
        for (let i = 12; i < 15; i++) worst.world = Math.max(worst.world, Math.abs(m[i] - bone.matrixWorld.elements[i]));
      }
      tumble.restore();
      compared++;
      if (fall.look) looked++;
      if (fall.shoes) shod++;
      phases.set(w.fall.phase, (phases.get(w.fall.phase) ?? 0) + 1);
    }
    const act = acts[knocked + leapt];
    if (tick % 250 === 120 && act) {
      // (the near body nearest the cab of those the crowd's tumble takes: crowd.mjs stepPerson leaves out one walking a dog)
      const car = core.frame(), ground = (p) => p.y ?? core.crowd.surface(p.x, p.z, p.base ?? 0);
      const w = rows.map((row) => core.crowd.people.find((p) => p.id === row[0])).filter((p) => p && !p.fall && tumbles(core, p))
        .sort((a, b) => Math.hypot(a.x - car.x, a.z - car.z) - Math.hypot(b.x - car.x, b.z - car.z))[0];
      if (w && act[0] === 'knock') { knockOver(w, behind(w, act[1]), ground(w)); knocked++; }
      if (w && act[0] === 'leap') { leapAway(w, Math.cos(car.heading), Math.sin(car.heading), act[1]); leapt++; }
      if (w) acted.push(`${act[0]} ${act[1]} on tick ${tick}: ${w.fall.phase}`);
    }
  }
  console.log(`# near falls: ${knocked} knocked over and ${leapt} leaping, ${compared} bodies posed in a tumble (${JSON.stringify(Object.fromEntries(phases))}; ${looked} looking, ${shod} with their shoes set): worst position ${worst.position.toExponential(1)} (the bone's own frame), turn ${worst.turn.toExponential(1)} rad, scale ${worst.scale.toExponential(1)}, bone in the world ${worst.world.toExponential(1)} m`);
  console.log(`# ${acted.join('; ')}`);
  assert.equal(knocked + leapt, acts.length);
  for (const phase of ['stagger', 'air', 'lie', 'up', 'windup', 'land']) assert.ok(phases.has(phase), `a fall through ${phase}`);
  assert.ok(looked > 0 && shod > 0, 'falls with a look and with the shoes set');
  // (the hips' place is in their frame's centimetres, under the 0.01 scale of the model's Bip01: 1e-4 there is a micrometre)
  assert.ok(worst.position < 1e-4 && worst.scale < 1e-9, 'positions and scales');
  assert.ok(worst.turn < 1e-6, 'turns');
  assert.ok(worst.world < 1e-9, 'the bones in the world');
});

test('the core hands the app each near body\'s fall as view.js hands it to the tumble\'s pose, the stand-ins as the game\'s own bodies', { timeout: 900_000 }, () => {
  const mine = createDriveCore(sliceText, { traffic: true, nearBodies: record });
  const theirs = createDriveCore(sliceText, { traffic: true, nearBodies: record, nearGame: gameNearMaker(near) });
  mine.populate(peopleText); theirs.populate(peopleText);
  const glance = NEAR_ROW.indexOf('glance');
  let falls = 0, knocked = 0, quiet = 0;
  for (let tick = 0; tick < 1500; tick++) {
    mine.stepAssist(cruise); theirs.stepAssist(cruise); mine.takeEvents(); theirs.takeEvents();
    const a = rowsOf(mine.nearPacked()), b = rowsOf(theirs.nearPacked());
    assert.equal(a.length, b.length, `tick ${tick}: as many near bodies`);
    for (const [k, row] of a.entries()) {
      assert.ok(Math.abs(row[glance] - b[k][glance]) < 1e-7, `tick ${tick}: glance`);
      assert.deepEqual(row.filter((_, c) => c !== glance), b[k].filter((_, c) => c !== glance), `tick ${tick}: body ${row[0]}`);
    }
    const packed = Array.from(mine.nearFallsPacked());
    assert.deepEqual(packed, Array.from(theirs.nearFallsPacked()), `tick ${tick}: the stand-ins' falls are the game bodies'`);
    assert.equal(packed.length % WIDTH, 0);
    const byId = readNearFalls(packed);
    // (each body drawn whose person has the tumble's joints, and none else: as view.js's `falling`)
    const down = a.filter((row) => mine.crowd.people.find((p) => p.id === row[0])?.fall?.points);
    assert.deepEqual([...byId.keys()], down.map((row) => row[0]), `tick ${tick}: the falls are the fallen bodies', in their order`);
    for (const row of down) {
      const w = mine.crowd.people.find((p) => p.id === row[0]), want = fallOf(w), got = byId.get(row[0]);
      assert.deepEqual(got.points, want.points.map((p) => [...p]), `tick ${tick}: the tumble's joints`);
      assert.deepEqual(got.look, want.look && [...want.look]);
      assert.deepEqual(got.shoes, want.shoes);
      // (view.js: a body in a tumble goes on before its glance: the head is the tumble's)
      assert.equal(row[glance], 0, `tick ${tick}: no glance for one in a tumble`);
      falls++;
    }
    if (!down.length) quiet++;
    if (tick % 300 === 120) {
      const car = mine.frame();
      const w = a.map((row) => mine.crowd.people.find((p) => p.id === row[0])).filter((p) => p && !p.fall && tumbles(mine, p))
        .sort((x, y) => Math.hypot(x.x - car.x, x.z - car.z) - Math.hypot(y.x - car.x, y.z - car.z))[0];
      if (w) {
        for (const core of [mine, theirs]) { const p = core.crowd.people.find((q) => q.id === w.id); knockOver(p, behind(p, [9, 4, 12, 7, 15][knocked % 5]), p.y ?? core.crowd.surface(p.x, p.z, p.base ?? 0)); }
        knocked++;
      }
    }
  }
  console.log(`# near falls handed over: ${knocked} knocked over, ${falls} falls over ${1500 - quiet} ticks, the stand-ins as the game's bodies`);
  assert.ok(knocked >= 4 && falls > 600, `falls handed over (${falls})`);
});

test('the drive\'s cab knocks a walker over by the Ferry Building, their body follows the tumble until they are up again, and the bundle tells it as the module does', { timeout: 900_000 }, () => {
  const module = createDriveCore(sliceText);
  module.populate(peopleText);
  assert.ok(module.nearPeople(record) > 0);
  const context = vm.createContext(Object.create(null));
  vm.runInContext(readFileSync(BUNDLE_FILE, 'utf8'), context, { filename: 'DriveCore.js' });
  context.sliceText = sliceText;
  const bridge = vm.runInContext('FogCityDriveCore.createBridge(sliceText)', context);
  bridge.populate(peopleText);
  assert.ok(bridge.nearPeople(JSON.stringify(record)) > 0);
  const both = (fn) => { fn(module); fn(bridge.core); };
  for (let t = 0; t < 30; t++) both((c) => c.step({ throttle: 0, steer: 0 }));
  // (a walker drawn as a body near the cab, on their feet: the cab put 3 m behind them, heading where they walk, at 8 m/s)
  const car = module.car;
  const w = rowsOf(module.nearPacked()).map((row) => module.crowd.people.find((p) => p.id === row[0]))
    .filter((p) => p && !p.fall && !p.jog && tumbles(module, p) && Math.hypot(p.x - car.x, p.z - car.z) < 40)
    .sort((a, b) => Math.hypot(a.x - car.x, a.z - car.z) - Math.hypot(b.x - car.x, b.z - car.z))[0];
  assert.ok(w, 'a walker near the cab at the start');
  const id = w.id, heading = w.heading, x = w.x - Math.sin(heading) * 3, z = w.z + Math.cos(heading) * 3;
  both((c) => c.placeCar({ x, z, y: c.ground(x, z), heading, speed: 8 }));
  let hit = -1, up = -1, compared = 0;
  const phases = new Set();
  for (let t = 0; t < 60 * 40; t++) {
    const input = { throttle: hit < 0 ? 0.2 : 0, steer: 0, brake: hit >= 0 ? 1 : 0 };
    both((c) => c.step(input));
    const falls = Array.from(module.nearFallsPacked());
    if (t % 15 === 0) {
      assert.deepEqual(Array.from(bridge.nearFalls()), falls, `tick ${t}: the bundle's falls`);
      assert.deepEqual(Array.from(bridge.nearPoses()), Array.from(module.nearPacked()), `tick ${t}: the bundle's near bodies`);
      compared++;
    }
    const person = module.crowd.people.find((p) => p.id === id), mineFall = readNearFalls(falls).get(id);
    if (hit < 0 && person.fall) hit = t;
    if (person.fall?.points) {
      phases.add(person.fall.phase);
      const row = rowsOf(module.nearPacked()).find((r) => r[0] === id);
      if (row) assert.ok(mineFall, `tick ${t}: their body follows the tumble`);
    } else if (hit >= 0 && !person.fall && up < 0) { up = t; assert.equal(mineFall, undefined); }
    if (up >= 0 && t > up + 60) break;
  }
  console.log(`# knocked over by the Ferry Building: walker ${id} hit on tick ${hit}, up again on tick ${up} (${[...phases].join(', ')}; ${compared} ticks compared with the bundle)`);
  assert.ok(hit >= 0 && hit < 40, 'knocked over as the cab reached them');
  for (const phase of ['air', 'lie', 'up']) assert.ok(phases.has(phase), `through ${phase}`);
  assert.ok(up > hit + 120, 'and on their feet again');
});

test('after the opening race the cab drives into the Marina run club\'s ring: each runner it knocks over is handed over as run-club.js poses them, their body after the jumping jacks following the tumble until they are up again', { skip, timeout: 900_000 }, () => {
  const poser = nearPoser(readNearClips(readFileSync(new URL(NEAR_CLIPS_FILE, dir))));
  const skins = scene.nearBodies.bodies.map((b) => readSkin(readFileSync(new URL(b.skin, dir))));
  const shoes = skins.map(shoesOf);
  const core = createDriveCore(sliceText, { traffic: true });
  core.populate(peopleText);
  assert.ok(core.nearPeople(record) > 0);
  // (the club is some 600 m past the course's end: the free drive reaches it on the park ride's way once the race is left)
  core.startRace({ rivals: 3, seed: 1 });
  let left = -1;
  for (let t = 0; t < 60 * 60 * 6 && left < 0; t++) {
    core.stepRaceDriver();
    for (const e of core.takeEvents()) if (e.type === 'leave') left = t;
  }
  assert.ok(left > 0, 'the opening race left at its line');
  // (the cab stopped on Marina Blvd beside the club's green, 33 m from its bench: the club drawn, nobody down)
  const [bx, bz] = RUN_CLUB.bench, at = core.route.at(core.route.nearest(bx, bz).s, 0);
  core.placeCar({ x: at.x, z: at.z, y: core.ground(at.x, at.z), heading: at.heading, speed: 0 });
  core.takeEvents();
  for (let t = 0; t < 30; t++) core.step({ throttle: 0, steer: 0, brake: 1 });
  const club = core.runClub, runner = club.people()[10];
  assert.ok(runner && rowsOf(core.nearPacked()).some((r) => r[0] === runner.id), 'the club drawn');
  assert.equal(core.nearFallsPacked().length, 0, 'nobody down');
  // (the cab put 6 m west of a runner of the ring, heading at them at 8 m/s, braking once they are hit)
  const x = runner.x - 6, z = runner.z;
  core.placeCar({ x, z, y: core.ground(x, z), heading: Math.PI / 2, speed: 8 });
  core.takeEvents();
  let hit = -1, down = 0;
  const struck = new Set();
  for (let t = 0; t < 60 * 12; t++) {
    core.step({ throttle: hit < 0 ? 0.2 : 0, steer: 0, brake: hit < 0 ? 0 : 1 });
    if (hit < 0 && runner.fall) hit = t;
    const falls = readNearFalls(Array.from(core.nearFallsPacked())), people = club.people(), rows = rowsOf(core.nearPacked());
    // (every runner with the tumble's joints, as run-club.js's `down`, and none else)
    assert.deepEqual([...falls.keys()], people.filter((p) => p.fall?.points).map((p) => p.id), `tick ${t}: the runners who are down`);
    for (const [id, fall] of falls) {
      const w = people.find((p) => p.id === id), want = fallOf(w);
      assert.deepEqual([fall.points, fall.look, fall.shoes], [want.points.map((p) => [...p]), want.look && [...want.look], want.shoes], `tick ${t}: ${id}'s fall`);
      const row = rows.find((r) => r[0] === id);
      assert.ok(row, `tick ${t}: ${id} drawn among the near bodies`);
      const b = row[1], body = poser.header.bodies[b], pose = nearPose(poser, skins[b], shoes[b], row);
      assert.ok(nearTumble(poser.header, body, pose.locals, pose.root, fall));
      // (the hips where the tumble puts them: midway between its hip joints)
      const places = bonePlaces(body, pose.locals), m = new Float64Array(16), mid = [0, 0, 0];
      for (const name of ['Bip01_L_Thigh', 'Bip01_R_Thigh']) {
        const j = body.skeleton.findIndex((g) => poser.header.bones[g] === name);
        multiply(m, 0, pose.root, 0, places, j * 16);
        for (let i = 0; i < 3; i++) mid[i] += m[12 + i] / 2;
      }
      for (let i = 0; i < 3; i++) assert.ok(Math.abs(mid[i] - (fall.points[J.hipL][i] + fall.points[J.hipR][i]) / 2) < 1e-9, `tick ${t}: ${id}'s hips`);
      struck.add(id);
      down++;
    }
  }
  console.log(`# the run club after the race (left on tick ${left}): runner ${runner.id} hit on tick ${hit}, ${struck.size} runners knocked over (${[...struck].join(', ')}), ${down} bodies posed in the tumble`);
  assert.ok(hit >= 0 && hit < 60, 'the runner hit as the cab reached them');
  assert.ok(struck.has(runner.id) && down > 200, `their bodies in the tumble (${down})`);
  assert.ok(!club.people().some((p) => p.fall?.points), 'and all up again');
});
