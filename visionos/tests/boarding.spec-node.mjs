// The fare getting into and out of the cab as the web game draws it (waterfront/boarding): the
// rider walks to the curbside rear door, pulls it open, ducks in and sits, and at the drop vaults
// out over the side. The drive core runs the game's own createBoarding (core/boarding.mjs) on
// stand-in bodies: each the game's body as its occupants seat it, its skins cut to the vertices the
// boarding's rig measures (tools/game-boarding.mjs). Here: the scene's record is the game's bodies;
// the stand-ins get in and out as the game's own bodies do, every bone, for every body the game
// seats and every way in and out; in a taxi shift the core poses its rider as the game's boarding
// does on the game's own body, the cab where the tick left it; and the bundle does what the module does.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import vm from 'node:vm';
import * as T from 'three';
import { createDriveCore } from '../core/drive-core.mjs';
import { createSliceBoarding, BOARDING_ROW, BOARDING_JOINT, BOARDING_MODES } from '../core/boarding.mjs';
import { gameBoarding, gameBoardingRun, BOARDING_FILE, BOARDING_SOURCE } from '../tools/game-boarding.mjs';
import { idFor } from '../tools/game-occupants.mjs';
import { readSkin } from '../tools/fcskin.mjs';
import { SLICE_FILE } from '../tools/export-slice.mjs';
import { PEOPLE_FILE } from '../tools/export-people.mjs';
import { BUNDLE_FILE } from '../tools/build-core.mjs';
import { RIDER_FILES, riderFileFor } from '../../waterfront/occupants/index.js';
import { keysFor } from '../../waterfront/boarding/choreography.mjs';
import { doorFor } from '../../waterfront/boarding/script.mjs';
import { placeVehicle } from '../../waterfront/vehicle-ground.mjs';
import { crossingBlend } from '../../waterfront/soma-streets/crossing.mjs';

const dir = new URL('../FogCityVision/Resources/Scene/embarcadero/', import.meta.url);
const scene = JSON.parse(readFileSync(new URL('scene.json', dir), 'utf8'));
const onDisk = !!scene.boarding && existsSync(new URL(BOARDING_FILE, dir)) && scene.rider.bodies.every((b) => existsSync(new URL(b.skin, dir)));
const skip = onDisk ? false : 'the scene is not exported (node visionos/tools/export-scene.mjs)';
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const slice = readFileSync(SLICE_FILE('embarcadero'), 'utf8'), people = readFileSync(PEOPLE_FILE('embarcadero'), 'utf8');
/** The reference shift's pace (export-reference.mjs REFERENCE_FARES: the game's guide asks this of the assisted driver). */
const shiftPace = { cruise: 23.8, gas: 0, brake: 0, lane: 0, boost: 0 };

const record = await gameBoarding();
const recordText = JSON.stringify(record);

/**
 * A body's bones as boardingPacked lists them (BOARDING_ROW's header aside): each joint of `names`
 * in its parent's frame, the top joint (whose parent is none of them) in `group`'s frame.
 */
function posedOf(root, group, names) {
  root.updateMatrixWorld(true);
  const byName = new Map();
  root.traverse((o) => { if (o.isBone) byName.set(o.name, o); });
  const bones = names.map((n) => byName.get(n)), inverse = new T.Matrix4().copy(group.matrixWorld).invert();
  const p = new T.Vector3(), q = new T.Quaternion(), s = new T.Vector3(), out = [];
  for (const bone of bones) {
    if (bones.includes(bone.parent)) { p.copy(bone.position); q.copy(bone.quaternion); s.copy(bone.scale); }
    else new T.Matrix4().multiplyMatrices(inverse, bone.matrixWorld).decompose(p, q, s);
    out.push(p.x, p.y, p.z, q.x, q.y, q.z, q.w, s.x, s.y, s.z);
  }
  return out;
}

/**
 * The rider's skin (rider-<body>.skin) posed by a boarding's numbers, as the app gives them to
 * RealityKit (each joint in its parent's frame, the top joint in the frame the skin is drawn in:
 * the cab's sprung body), skinned on the CPU: part `p`'s vertex `v`.
 */
function skinnedOf(skin, packed) {
  const places = [];
  for (const [j, joint] of skin.header.joints.entries()) {
    const a = 4 + j * 10, n = (k) => packed[a + k];
    const local = new T.Matrix4().compose(new T.Vector3(n(0), n(1), n(2)), new T.Quaternion(n(3), n(4), n(5), n(6)), new T.Vector3(n(7), n(8), n(9)));
    places.push(joint.parent < 0 ? local : new T.Matrix4().multiplyMatrices(places[joint.parent], local));
  }
  const skins = places.map((place, j) => new T.Matrix4().multiplyMatrices(place, new T.Matrix4().fromArray(skin.header.joints[j].inverseBind)));
  return (p, v) => {
    const part = skin.parts[p], at = new T.Vector3(), sum = new T.Vector3();
    for (let k = 0; k < 4; k++) {
      const w = part.weights[v * 4 + k];
      if (w) sum.addScaledVector(at.fromArray(part.positions, v * 3).applyMatrix4(skins[part.joints[v * 4 + k]]), w);
    }
    return sum;
  };
}

/**
 * Where three.js skins the game's own mesh's vertex `v`, in `group`'s frame: its skinning
 * (SkinnedMesh.applyBoneTransform, bound 'attached'), each bone's place taken in that frame. (Three
 * sums the bones' places in the world: a vertex whose weights come to a hair under one is drawn a
 * hair toward the world's origin, 0.1 mm at 2.5 km, which RealityKit, skinning in the body's own
 * frame, does not do.)
 */
function drawnIn(mesh, v, group) {
  const inverse = new T.Matrix4().copy(group.matrixWorld).invert(), g = mesh.geometry;
  const base = new T.Vector3().fromBufferAttribute(g.getAttribute('position'), v).applyMatrix4(mesh.bindMatrix), sum = new T.Vector3(), at = new T.Vector3();
  for (let k = 0; k < 4; k++) {
    const w = g.getAttribute('skinWeight').getComponent(v, k), j = g.getAttribute('skinIndex').getComponent(v, k);
    if (w) sum.addScaledVector(at.copy(base).applyMatrix4(new T.Matrix4().multiplyMatrices(inverse, mesh.skeleton.bones[j].matrixWorld).multiply(mesh.skeleton.boneInverses[j])), w);
  }
  // (back from the bind frame: in 'attached' binding, the mesh's own frame within the group)
  return sum.applyMatrix4(new T.Matrix4().multiplyMatrices(inverse, mesh.matrixWorld).multiply(mesh.bindMatrixInverse).multiply(new T.Matrix4().copy(group.matrixWorld)));
}

/** vehicle.js's draw lift over the tyres' plane, less the crossing's drop (as core/boarding.mjs places the cab). */
const lift = (car) => 0.205 - 0.172 * crossingBlend(car.x, car.z);

test('the scene\'s boarding record is the game\'s bodies, each joint list the rider\'s skin\'s', { skip }, () => {
  assert.equal(scene.boarding.file, BOARDING_FILE);
  assert.equal(scene.boarding.source, BOARDING_SOURCE);
  assert.deepEqual(scene.boarding.row, [...BOARDING_ROW]);
  assert.equal(scene.boarding.joint, BOARDING_JOINT);
  assert.deepEqual(scene.boarding.modes, [...BOARDING_MODES]);
  assert.equal(scene.boarding.bodies, RIDER_FILES.length);
  // (the door the hands follow: the one the scene's cab swings, by the model's own angle)
  assert.deepEqual(record.door, { node: scene.cab.door.node, openAngle: scene.cab.door.openAngle });
  assert.equal(scene.files[BOARDING_FILE], sha256(Buffer.from(recordText + '\n')), 'stale boarding record: run node visionos/tools/export-scene.mjs');
  assert.deepEqual(record.bodies.map((b) => 'public/' + b.file), scene.rider.bodies.map((b) => b.source));
  for (const [i, body] of record.bodies.entries()) {
    const skin = readSkin(readFileSync(new URL(scene.rider.bodies[i].skin, dir)));
    assert.deepEqual(body.joints, skin.header.joints.map((j) => j.name), body.file);
    // (the cut skins: only the shoe's lowest point and the head's outline)
    const vertices = body.skins.reduce((n, s) => n + s.vertices.length / 11, 0);
    assert.ok(vertices >= 2 && vertices <= 14, `${body.file}: ${vertices} vertices kept`);
  }
});

test('the stand-ins get in and out as the game\'s own bodies do, every bone, every body, every way', async () => {
  const game = await gameBoardingRun();
  const core = createSliceBoarding(record, { fileFor: riderFileFor });
  // (the cab at the kerb, a little off level, its springs settled)
  const car = { x: 120.5, y: 1.3, z: -48.2, heading: 0.7, pitch: 0.01, roll: -0.004, speed: 0 };
  const springs = { offset: 0.012, pitch: 0.003, roll: -0.002, wheels: [0, 0, 0, 0] };
  let frames = 0, worst = 0;
  try {
    for (const file of RIDER_FILES) {
      const id = idFor(file);
      assert.ok(await game.occupants.prepare(id), file);
      for (const [m, mode] of BOARDING_MODES.entries()) {
        const entry = mode === 'board' || mode === 'vault';
        const end = keysFor(mode).at(-1).t;
        for (let t = 0; t <= end + 1e-9; t += 1 / 20) {
          const passenger = { id, state: entry ? 'boarding' : 'exiting', entryMode: entry ? mode : 'board', exitMode: entry ? 'alight' : mode, t, y: 1.12 };
          // (the door as passenger-door.mjs swings it for the way in or out)
          const fraction = doorFor(mode, t) ?? 0;
          placeVehicle(game.chassis, game.body, car, springs, null, lift(car));
          game.swing(fraction);
          game.boarding.update(0, { id, mode, t, groundY: passenger.y, handoff: null });
          core.step(passenger, car, springs, fraction);
          const packed = core.packed(), joints = record.bodies[RIDER_FILES.indexOf(file)].joints;
          assert.deepEqual(packed.slice(0, 4), [RIDER_FILES.indexOf(file), m + 1, t, joints.length], `${file} ${mode} ${t}`);
          const claim = game.occupants.claimRider(id);
          const theirs = posedOf(claim.root, game.occupants.group, joints);
          for (let k = 0; k < theirs.length; k++) worst = Math.max(worst, Math.abs(packed[4 + k] - theirs[k]));
          frames++;
        }
        core.step(null, car, springs);
        game.boarding.update(0, { id, mode: null });
        assert.deepEqual(core.packed(), [], 'no one is posed once no one gets in or out');
      }
    }
  } finally {
    game.dispose();
  }
  process.stdout.write(`boarding: ${frames} frames over ${RIDER_FILES.length} bodies and ${BOARDING_MODES.length} ways, worst bone number off by ${worst}\n`);
  assert.equal(worst, 0, 'every bone as the game poses it');
  assert.ok(frames > RIDER_FILES.length * 4 * 20);
});

test('in a taxi shift the core poses its rider as the game\'s boarding poses the game\'s body', async () => {
  const core = createDriveCore(slice, { traffic: true });
  core.populate(people);
  core.startShift({});
  assert.equal(core.boardingRecord(recordText), RIDER_FILES.length);
  const game = await gameBoardingRun();
  let posed = 0, prepared = null, worst = 0, vertex = 0, vertices = 0;
  const seen = new Map(), skins = [];
  try {
    for (let tick = 0; tick < 60 * 150 && !(seen.get('board') > 60 && seen.get('vault-out') > 60); tick++) {
      core.stepAssist(shiftPace); core.takeEvents();
      const rider = core.shift.rider();
      if (rider && rider.id !== prepared) { assert.ok(await game.occupants.prepare(rider.id)); prepared = rider.id; }
      // (main.js, each frame: the passenger's state into the game's boarding, the cab placed by vehicle.js)
      const mode = rider?.state === 'boarding' ? rider.entryMode : rider?.state === 'exiting' ? rider.exitMode : null;
      if (mode) placeVehicle(game.chassis, game.body, core.car, core.suspension, null, lift(core.car));
      game.swing(core.shift.door);
      game.boarding.update(0, { id: rider?.id, mode, t: rider?.t ?? 0, groundY: rider?.y, handoff: null });
      const packed = Array.from(core.boardingPacked());
      if (!mode) { assert.deepEqual(packed, [], `tick ${tick}: no one getting in or out`); continue; }
      const body = RIDER_FILES.indexOf(riderFileFor(rider.id)), joints = record.bodies[body].joints;
      assert.deepEqual(packed.slice(0, 4), [body, BOARDING_MODES.indexOf(mode) + 1, Math.max(0, rider.t), joints.length], `tick ${tick}`);
      const theirs = posedOf(game.occupants.claimRider(rider.id).root, game.occupants.group, joints);
      assert.equal(packed.length, 4 + theirs.length);
      for (let k = 0; k < theirs.length; k++) worst = Math.max(worst, Math.abs(packed[4 + k] - theirs[k]));
      if (onDisk && posed % 10 === 0) {
        // (the rider's skin posed by those numbers lies where three.js draws the game's own body)
        const skin = skins[body] ??= readSkin(readFileSync(new URL(scene.rider.bodies[body].skin, dir)));
        const at = skinnedOf(skin, packed), root = game.occupants.claimRider(rider.id).root, meshes = [];
        root.traverse((o) => { if (o.isSkinnedMesh) meshes.push(o); });
        assert.equal(meshes.length, skin.parts.length);
        for (const [p, mesh] of meshes.entries()) {
          for (let v = 0; v < skin.parts[p].positions.length / 3; v += 61) {
            vertex = Math.max(vertex, at(p, v).distanceTo(drawnIn(mesh, v, game.occupants.group)));
            vertices++;
          }
        }
      }
      seen.set(mode, (seen.get(mode) ?? 0) + 1);
      posed++;
    }
  } finally {
    game.dispose();
  }
  process.stdout.write(`boarding in a shift: ${posed} ticks posed (${JSON.stringify([...seen])}), worst bone number off by ${worst}; the skin as drawn ${vertex.toExponential(1)} m off over ${vertices} vertices\n`);
  assert.ok(seen.get('board') > 60 && seen.get('vault-out') > 60, 'a rider got in and another got out');
  assert.equal(worst, 0);
  if (onDisk) assert.ok(vertices > 1000 && vertex < 1e-6, 'the skin drawn where the game draws the body');
});

test('the bundle poses the boarding as the core module does', () => {
  const context = vm.createContext(Object.create(null));
  vm.runInContext(readFileSync(BUNDLE_FILE, 'utf8'), context, { filename: 'DriveCore.js' });
  Object.assign(context, { sliceText: slice, peopleText: people, recordText });
  const bundled = vm.runInContext('const c = FogCityDriveCore.createDriveCore(sliceText, { traffic: true }); c.populate(peopleText); c.startShift({}); c.boardingRecord(recordText); c', context);
  const module = createDriveCore(slice, { traffic: true });
  module.populate(people); module.startShift({}); module.boardingRecord(recordText);
  let posed = 0;
  for (let tick = 0; tick < 60 * 150 && posed < 120; tick++) {
    bundled.stepAssist(shiftPace); module.stepAssist(shiftPace); bundled.takeEvents(); module.takeEvents();
    const a = Array.from(bundled.boardingPacked()), b = Array.from(module.boardingPacked());
    assert.deepEqual(a, b, `tick ${tick}`);
    if (a.length) posed++;
  }
  assert.ok(posed >= 120, `the rider posed on ${posed} ticks`);
});

test('without the record no one is posed, and a new drive lets the body go', () => {
  const core = createDriveCore(slice, { traffic: true });
  core.populate(people); core.startShift({});
  assert.equal(core.boardingRecord(null), 0);
  let tick = 0;
  for (; tick < 60 * 150 && core.shift.rider()?.state !== 'boarding'; tick++) { core.stepAssist(shiftPace); core.takeEvents(); }
  assert.equal(core.shift.rider()?.state, 'boarding', 'a rider gets in');
  assert.equal(core.boardingPacked().length, 0, 'nothing posed without the record');
  // (given now, the rider is posed from the next tick)
  assert.equal(core.boardingRecord(recordText), RIDER_FILES.length);
  core.stepAssist(shiftPace); core.takeEvents();
  assert.ok(core.boardingPacked().length > 4);
  assert.equal(core.boarding.info().active, true);
  core.reset();
  assert.equal(core.boardingPacked().length, 0, 'a new drive starts with no one getting in');
  assert.equal(core.boarding.info().active, false);
});
