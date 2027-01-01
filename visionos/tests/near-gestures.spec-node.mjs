// The arms of the people near the street as the web game raises them (waterfront/promenade/
// gestures.mjs createGestures, which view.js lays over each near body's clips after the head's
// glance: `if(w.thrill&&!w.robot&&gestures.apply(root,w.thrill.kind,thrillWeight(w,state.tick),
// -root.rotation.y,time,w.id%6,phoneAt)){phones.setMatrixAt(films++,phoneAt);}`): when a car goes by
// fast (thrills.mjs: past 14 m/s within 13 m of them) some cheer with their arms up, some film it
// on a phone held up between their hands; and one the cab has knocked over shakes a fist, throws up
// both hands or laughs once they are up (tumble.mjs `cheer`). Who reacts and how is the crowd's own;
// the drive core hands over the gesture, its weight (the arms going up and coming down), the view's
// clock and the person's offset (core/near-bodies.mjs NEAR_GESTURE); the app aims the arms over its
// bones and holds the phone (FogCityDriveKit GesturePose.swift; tools/near-pose.mjs nearGesture is
// the same in JavaScript) and draws the game's own phone (export-scene.mjs exportPhone, view.js's
// own line). Here: the arms, the phone and a carrier's tote are the game's own on the game's own
// bodies along a fast drive and a stop where the cab knocks people over; the stand-ins hand over
// the same gestures; the bundle tells them as the module does; the phone is view.js's.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import vm from 'node:vm';
import * as THREE from 'three';
import { createDriveCore } from '../core/drive-core.mjs';
import { NEAR_ROW, NEAR_PLAY, NEAR_GESTURE, GESTURE_KINDS } from '../core/near-bodies.mjs';
import { gameNearBodies, gameNearMaker, nearCore, readNearClips, NEAR_CLIPS_FILE, posedBones } from '../tools/game-near-bodies.mjs';
import { nearPoser, shoesOf, nearPose, bonePlaces, multiply, nearGesture, nearTote, GESTURE_FILM } from '../tools/near-pose.mjs';
import { readSkin } from '../tools/fcskin.mjs';
import { readFCMesh } from '../tools/fcmesh.mjs';
import { SLICE_FILE } from '../tools/export-slice.mjs';
import { PEOPLE_FILE } from '../tools/export-people.mjs';
import { BUNDLE_FILE } from '../tools/build-core.mjs';
import { PHONE_FILE, PHONE_LINE } from '../tools/export-scene.mjs';
import { thrillWeight } from '../../waterfront/promenade/thrills.mjs';
import { knockOver } from '../../waterfront/promenade/tumble.mjs';
import { createMarketBags } from '../../waterfront/promenade/market-bags.js';

const dir = new URL('../FogCityVision/Resources/Scene/embarcadero/', import.meta.url);
const scene = JSON.parse(readFileSync(new URL('scene.json', dir), 'utf8'));
const onDisk = existsSync(new URL(NEAR_CLIPS_FILE, dir)) && scene.nearBodies && scene.nearBodies.bodies.every((b) => existsSync(new URL(b.skin, dir)));
const skip = onDisk ? false : 'the scene is not exported (node visionos/tools/export-scene.mjs)';
const sliceText = readFileSync(SLICE_FILE('embarcadero'), 'utf8'), peopleText = readFileSync(PEOPLE_FILE('embarcadero'), 'utf8');
/** Fast enough past the people for thrills.mjs (FAST_MPS 14): the people's own cruise (13.41) is not. */
const FAST = { cruise: 20, gas: 0, brake: 0, lane: 0, boost: 0 };
const near = await gameNearBodies();
const record = nearCore(near);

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
/** A packed gesture list's gestures (NEAR_GESTURE each). */
const gesturesOf = (packed) => Array.from({ length: packed.length / NEAR_GESTURE.length }, (_, i) => Array.from(packed.slice(i * NEAR_GESTURE.length, (i + 1) * NEAR_GESTURE.length)));
/**
 * Whom view.js hands gestures.mjs among the near bodies drawn, in its order, and with what: one with
 * a thrill who is no robot (`w.thrill&&!w.robot`), not in a tumble (view.js `continue`s before),
 * not a jogger and not the fare's rider (`if(!w.jog&&w!==pas)`), whose gesture gestures.mjs has
 * (POSES: a 'look' has none) and whose arms are up at all (`weight>.01`).
 */
const gestured = (core, rows) => rows.map((row) => core.crowd.people.find((p) => p.id === row[0]))
  .filter((w) => w && w.thrill && !w.robot && !w.fall?.points && !w.jog && w !== (core.crowd.passenger ?? null))
  .map((w) => [w.id, GESTURE_KINDS.indexOf(w.thrill.kind), thrillWeight(w, core.crowd.tick)])
  .filter(([, kind, weight]) => kind >= 0 && weight > .01);
/** One the crowd's tumble may knock over (crowd.mjs stepPerson: `if(state.tumble&&!w.dog&&!state.taken?.(w.id)){`). */
const tumbles = (core, w) => !w.dog && !core.crowd.taken?.(w.id);
/** A cab `speed` m/s coming up behind `w` (crowd.mjs meetPlayer's car at the moment it reaches them). */
const behind = (w, speed) => ({ x: w.x - Math.sin(w.heading) * 2.4, z: w.z + Math.cos(w.heading) * 2.4, heading: w.heading, speed });
/**
 * The drive: fast from the Ferry Building past the people, then the cab slows to a stop
 * (`stop`) and knocks over the near body nearest it every second (`knocks` of them), who get up
 * and shake a fist, throw up their hands or laugh at it.
 */
const STOP = { at: 1000, knockFrom: 1120, every: 60, knocks: 6, until: 3000 };
function drive(core, tick) {
  core.stepAssist(tick < STOP.at ? FAST : { ...FAST, cruise: 0 }); core.takeEvents();
  const k = (tick - STOP.knockFrom) / STOP.every;
  if (!Number.isInteger(k) || k < 0 || k >= STOP.knocks) return null;
  const car = core.frame(), rows = rowsOf(core.nearPacked());
  const w = rows.map((row) => core.crowd.people.find((p) => p.id === row[0])).filter((p) => p && !p.fall && !p.jog && tumbles(core, p))
    .sort((a, b) => Math.hypot(a.x - car.x, a.z - car.z) - Math.hypot(b.x - car.x, b.z - car.z))[0];
  // (at 3 m/s: since main 00232d1e's crowd a cab at 6 threw the one who shakes a fist to 13 m from the stopped cab, where
  // they stood up outside the 14 nearest bodies and shook it unseen)
  if (w) knockOver(w, behind(w, 3), w.y ?? core.crowd.surface(w.x, w.z, w.base ?? 0));
  return w ?? null;
}

test('the arms of one who cheers or films a fast cab, or shakes a fist at it once up, and their phone and tote, are the game\'s own gestures.mjs on the game\'s own bodies', { skip, timeout: 900_000 }, () => {
  const poser = nearPoser(readNearClips(readFileSync(new URL(NEAR_CLIPS_FILE, dir))));
  const skins = scene.nearBodies.bodies.map((b) => readSkin(readFileSync(new URL(b.skin, dir))));
  const shoes = skins.map(shoesOf);
  const core = createDriveCore(sliceText, { traffic: true, nearBodies: record, nearGame: gameNearMaker(near) });
  core.populate(peopleText);
  const group = new THREE.Group(), bags = createMarketBags(group, 64), mesh = group.children[0];
  const worst = { world: 0, turn: 0, phone: 0, tote: 0, screen: -1 }, kinds = new Map(), people = new Set();
  let compared = 0, phones = 0, totes = 0, knocked = 0;
  for (let tick = 0; tick < STOP.until; tick++) {
    if (drive(core, tick)) knocked++;
    const rows = rowsOf(core.nearPacked()), gestures = gesturesOf(core.nearGesturesPacked());
    // (the time and offset are the view's own: compared below through the arms)
    assert.deepEqual(gestures.map((g) => g.slice(0, 3)), gestured(core, rows), `tick ${tick}: the gestures among the near bodies, in view.js's order`);
    for (const gesture of gestures) {
      const [id, kind, weight, time, phase] = gesture, row = rows.find((r) => r[0] === id), b = row[1], body = poser.header.bodies[b];
      assert.equal(phase, id % 6);
      const pose = nearPose(poser, skins[b], shoes[b], row);
      const phone = nearGesture(poser.header, body, pose.locals, pose.root, gesture, row[5]);
      assert.notEqual(phone, false, `tick ${tick}: ${id}'s body has the arms gestures.mjs aims`);
      // (the game's: its gestures on its own body, laid over after the glance in the core's step, as view.js lays them)
      const game = core.nearBodies.bodyOf(id);
      game.root.updateMatrixWorld(true);
      const bones = posedBones(game.root), m = new Float64Array(16);
      pose.places = bonePlaces(body, pose.locals);
      assert.equal(bones.length, body.skeleton.length);
      for (const [j, bone] of bones.entries()) {
        const l = pose.locals.subarray(j * 10, j * 10 + 10), q = bone.quaternion;
        const dot = Math.abs(l[3] * q.x + l[4] * q.y + l[5] * q.z + l[6] * q.w) / Math.hypot(l[3], l[4], l[5], l[6]) / q.length();
        worst.turn = Math.max(worst.turn, 2 * Math.acos(Math.min(1, dot)));
        multiply(m, 0, pose.root, 0, pose.places, j * 16);
        for (let i = 12; i < 15; i++) worst.world = Math.max(worst.world, Math.abs(m[i] - bone.matrixWorld.elements[i]));
      }
      const theirs = core.nearBodies.phoneOf(id);
      assert.equal(!!phone, !!theirs, `tick ${tick}: ${id} holds a phone as the game's does`);
      if (phone) {
        for (let i = 0; i < 16; i++) worst.phone = Math.max(worst.phone, Math.abs(phone[i] - theirs[i]));
        // (the lit screen, the box's +z face, toward its owner: against the way they face)
        worst.screen = Math.max(worst.screen, phone[8] * Math.sin(row[5]) - phone[10] * Math.cos(row[5]));
        phones++;
      }
      // (a carrier's tote from the hand the gesture moved: view.js hangs it after the gestures)
      const w = core.crowd.people.find((p) => p.id === id);
      if (w.tote) {
        bags.begin(); bags.add(w, game.root); bags.end();
        const tote = nearTote(poser.header, body, pose, row);
        if (tote) {
          const e = mesh.instanceMatrix.array;
          for (let i = 0; i < 16; i++) worst.tote = Math.max(worst.tote, Math.abs(tote.matrix[i] - e[i]));
          totes++;
        }
      }
      kinds.set(GESTURE_KINDS[kind], (kinds.get(GESTURE_KINDS[kind]) ?? 0) + 1);
      people.add(id);
      assert.ok(weight > .01 && weight <= 1 && Number.isFinite(time));
      compared++;
    }
  }
  console.log(`# gestures: ${compared} arms raised on ${people.size} people (${JSON.stringify(Object.fromEntries(kinds))}), ${phones} phones held up, ${totes} totes carried while gesturing, ${knocked} knocked over: worst turn ${worst.turn.toExponential(1)} rad, bone in the world ${worst.world.toExponential(1)} m, phone ${worst.phone.toExponential(1)}, tote ${worst.tote.toExponential(1)}`);
  assert.equal(knocked, STOP.knocks);
  for (const kind of GESTURE_KINDS) assert.ok(kinds.get(kind) > 0, `someone ${kind === 'film' ? 'films' : `gestures ${kind}`}`);
  assert.ok(people.size > 20 && phones > 100, 'cheering and filming along the drive');
  assert.ok(worst.turn < 1e-6, 'the bones\' turns');
  // (all bones share HumanFeet's lift, which the spec reads off the float32 skin: within a micrometre, near-bodies.spec-node.mjs)
  assert.ok(worst.world < 1e-6, 'the bones in the world');
  assert.ok(worst.phone < 1e-6, 'the phone where the game holds it');
  assert.ok(worst.screen < -0.99, 'the phone\'s screen toward its owner');
  // (three.js's instance matrices are float32)
  assert.ok(totes > 0 && worst.tote < 5e-4, 'a carrier\'s tote from the raised hand');
});

test('the stand-ins hand over the same gestures as the game\'s own bodies', { timeout: 900_000 }, () => {
  const mine = createDriveCore(sliceText, { traffic: true, nearBodies: record });
  const theirs = createDriveCore(sliceText, { traffic: true, nearBodies: record, nearGame: gameNearMaker(near) });
  mine.populate(peopleText); theirs.populate(peopleText);
  let handed = 0;
  for (let tick = 0; tick < 1600; tick++) {
    mine.stepAssist(FAST); theirs.stepAssist(FAST); mine.takeEvents(); theirs.takeEvents();
    const a = Array.from(mine.nearGesturesPacked());
    assert.deepEqual(a, Array.from(theirs.nearGesturesPacked()), `tick ${tick}: the gestures`);
    assert.equal(mine.nearBodies.phoneOf(a[0] ?? -1), null, 'a stand-in has no arms to hold a phone');
    handed += a.length / NEAR_GESTURE.length;
  }
  console.log(`# gestures: ${handed} handed over in 1600 ticks at ${FAST.cruise} m/s, the stand-ins as the game's bodies`);
  assert.ok(handed > 500);
});

test('the bundle tells the gestures as the module does, and at the people\'s own cruise nobody cheers', { timeout: 900_000 }, () => {
  const module = createDriveCore(sliceText);
  module.populate(peopleText);
  assert.ok(module.nearPeople(record) > 0);
  const context = vm.createContext(Object.create(null));
  vm.runInContext(readFileSync(BUNDLE_FILE, 'utf8'), context, { filename: 'DriveCore.js' });
  context.sliceText = sliceText;
  const bridge = vm.runInContext('FogCityDriveCore.createBridge(sliceText)', context);
  bridge.populate(peopleText);
  assert.ok(bridge.nearPeople(JSON.stringify(record)) > 0);
  let compared = 0, handed = 0;
  for (let t = 0; t < 900; t++) {
    for (const c of [module, bridge.core]) c.stepAssist(FAST);
    if (t % 5) continue;
    const mine = Array.from(module.nearGesturesPacked());
    assert.deepEqual(Array.from(bridge.nearGestures()), mine, `tick ${t}: the bundle's gestures`);
    handed += mine.length / NEAR_GESTURE.length;
    compared++;
  }
  assert.ok(compared > 100 && handed > 50, 'gestures through the bundle');
  // (the people's cruise, 13.41 m/s, is under thrills.mjs's FAST_MPS: nobody's arms go up)
  const slow = createDriveCore(sliceText);
  slow.populate(peopleText);
  slow.nearPeople(record);
  let raised = 0;
  for (let t = 0; t < 900; t++) {
    slow.stepAssist({ ...FAST, cruise: 13.41 });
    raised += slow.nearGesturesPacked().length;
  }
  assert.equal(raised, 0);
});

test('the phone is view.js\'s own: its box, its dark slab and its screen lit toward its owner', { skip: existsSync(new URL(PHONE_FILE, dir)) ? false : skip || 'the scene is not exported' }, () => {
  const view = readFileSync(new URL('../../waterfront/promenade/view.js', import.meta.url), 'utf8');
  const line = view.split('\n').map((l) => l.trim()).filter((l) => l.startsWith(PHONE_LINE));
  assert.equal(line.length, 1, 'view.js makes its phones in one line');
  const game = new Function('T', 'nearCap', `${line[0]}\nreturn phones;`)(THREE, 1), box = game.geometry.parameters;
  const entry = scene.nearBodies.phone, file = readFCMesh(readFileSync(new URL(PHONE_FILE, dir)));
  assert.deepEqual(entry.size, [box.width, box.height, box.depth]);
  assert.equal(entry.castsShadow, game.castShadow);
  const node = file.header.nodes.find((n) => n.name === entry.node);
  const parts = node.parts.map((p) => ({ ...file.part(p), material: file.header.materials[p.material] }));
  assert.equal(parts.reduce((n, p) => n + p.indices.length / 3, 0), game.geometry.index.count / 3);
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const p of parts) for (let i = 0; i < p.positions.length; i++) { lo[i % 3] = Math.min(lo[i % 3], p.positions[i]); hi[i % 3] = Math.max(hi[i % 3], p.positions[i]); }
  for (const [i, size] of entry.size.entries()) assert.ok(Math.abs(hi[i] - lo[i] - size) < 1e-6 && Math.abs(hi[i] + lo[i]) < 1e-6, 'the box about its middle');
  for (const [g, group] of game.geometry.groups.entries()) {
    const m = game.material[group.materialIndex], mine = parts[g].material;
    for (const [i, c] of ['r', 'g', 'b'].entries()) {
      assert.ok(Math.abs(mine.base[i] - m.color[c]) < 1e-5 && Math.abs(mine.emissive[i] - m.emissive[c] * m.emissiveIntensity) < 1e-5, `face ${g}: the game's colours`);
    }
    assert.equal(mine.roughness, m.roughness);
    const lit = mine.emissive.some((v) => v > 0), n = [parts[g].normals[0], parts[g].normals[1], parts[g].normals[2]];
    if (lit) assert.deepEqual(n, [0, 0, 1], 'the screen the +z face, which GESTURE_FILM\'s phone turns toward its owner');
  }
  assert.deepEqual(entry.screen, [0, 0, 1]);
  assert.equal(parts.filter((p) => p.material.emissive.some((v) => v > 0)).length, 1, 'one lit face');
  assert.equal(GESTURE_FILM, GESTURE_KINDS.indexOf('film'));
});
