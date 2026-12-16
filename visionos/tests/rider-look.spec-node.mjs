// The fare's rider looking about while seated (waterfront/occupants: seat-pose.mjs pose turns the
// seated rider's head about the cab's up by a sum of slow sines of the seconds since they sat). The
// app draws each body the game seats skinned (rider-<body>.skin, fcskin.mjs) and turns its head
// joint by the look the scene carries (read from the game's own line, game-occupants.mjs
// riderLook). This file holds the skins and the look to the game's own seated riders, drawn frame
// after frame by the game's own code.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as T from 'three';
import { riderFrames, riderLook, lookAt, RIDER_FILES } from '../tools/game-occupants.mjs';
import { cabCabin } from '../tools/cab-model.mjs';
import { readSkin, jointPlaces, skinned } from '../tools/fcskin.mjs';
import { readFCMesh } from '../tools/fcmesh.mjs';
import { RIDER_LOOK_REFERENCE_FILE, RIDER_LOOK_STEPS } from '../tools/export-reference.mjs';

const sceneDir = new URL('../FogCityVision/Resources/Scene/embarcadero/', import.meta.url);
const scene = JSON.parse(readFileSync(new URL('scene.json', sceneDir), 'utf8'));
const rider = scene.rider;
const skinOf = (body) => readSkin(readFileSync(new URL(body.skin, sceneDir)));

/** The head's turn in its parent's frame for a look of `angle`, as the app turns it (SkinFile.turn). */
function turn(look, angle) {
  return new T.Quaternion().setFromAxisAngle(new T.Vector3(...look.axis).normalize(), angle).multiply(new T.Quaternion(...look.rest));
}
const quatGap = (a, b) => Math.min(...[1, -1].map((sign) => Math.max(...a.map((v, k) => Math.abs(sign * v - b[k])))));

test('the scene carries the game\'s own look about, read from its line', () => {
  const look = riderLook();
  assert.deepEqual(rider.look, look);
  assert.equal(look.source, 'waterfront/occupants/seat-pose.mjs pose');
  assert.deepEqual(look.terms, [[0.28, 0.21, 0], [0.14, 0.57, 1.3]]);
  assert.equal(look.offset, -0.18);
  // (a slow look: over a quarter of an hour it goes from about 0.6 rad one way to 0.24 the other)
  let low = Infinity, high = -Infinity;
  for (let t = 0; t < 900; t += 0.25) { const a = lookAt(look, t); low = Math.min(low, a); high = Math.max(high, a); }
  assert.ok(low < -0.55 && low > -0.61, `${low}`);
  assert.ok(high > 0.2 && high < 0.25, `${high}`);
});

test('every body\'s skin goes with its node, and at rest is the body the game seats', () => {
  assert.equal(rider.bodies.length, RIDER_FILES.length);
  for (const body of rider.bodies) {
    assert.equal(body.skin, body.file.replace(/\.fcm$/, '.skin'));
    const skin = skinOf(body), mesh = readFCMesh(readFileSync(new URL(body.file, sceneDir)));
    assert.equal(skin.header.format, 'fog-city-skin');
    assert.equal(skin.header.node, rider.node);
    assert.equal(skin.header.source, body.source);
    const node = mesh.header.nodes.find((n) => n.name === rider.node);
    assert.equal(skin.parts.length, node.parts.length, body.file);
    const parts = node.parts.map((p) => mesh.part(p));
    skin.header.joints.forEach((j, i) => assert.ok(j.parent < i, `${body.file}: ${j.name} after its parent`));
    assert.equal(skin.header.look.name, 'Bip01_Head');
    // (the first seated frame's look turns the head as the posed node has it)
    const places = jointPlaces(skin.header.joints, new Map([[skin.header.look.joint, { r: turn(skin.header.look, lookAt(rider.look, 0)).toArray() }]]));
    for (const [i, part] of skin.parts.entries()) {
      assert.equal(part.vertexCount, node.parts[i].vertexCount, `${body.file} part ${i}`);
      assert.equal(part.tangents !== null, parts[i].tangents !== null, `${body.file} part ${i}: tangents where the node has them`);
      const at = skinned(part, skin.header.joints, places);
      let gap = 0;
      for (let k = 0; k < at.length; k++) gap = Math.max(gap, Math.abs(at[k] - parts[i].positions[k]));
      assert.ok(gap < 2e-5, `${body.file} part ${i}: ${gap} m off the posed node`);
      for (let v = 0; v < part.vertexCount; v++) {
        const sum = part.weights[v * 4] + part.weights[v * 4 + 1] + part.weights[v * 4 + 2] + part.weights[v * 4 + 3];
        assert.ok(Math.abs(sum - 1) < 0.01, `${body.file} part ${i} vertex ${v}: weights sum to ${sum}`);
      }
    }
  }
});

test('frame after frame, every skinned body turns its head and moves its vertices as the game\'s seated rider does', async () => {
  const frames = await riderFrames(cabCabin());
  try {
    assert.equal(frames.seatId, rider.seat);
    for (const body of rider.bodies) {
      const skin = skinOf(body), look = skin.header.look;
      await frames.seat(body.source.replace(/^public\//, ''));
      let t = 0, moved = 0;
      const first = frames.skins();
      for (const dt of [0, ...RIDER_LOOK_STEPS]) {
        if (dt) { frames.step(dt); t += dt; }
        const q = turn(look, lookAt(rider.look, t));
        assert.ok(quatGap(q.toArray(), frames.head().quaternion.toArray()) < 1e-7, `${body.file} at ${t} s: the head's turn`);
        const places = jointPlaces(skin.header.joints, new Map([[look.joint, { r: q.toArray() }]]));
        const drawn = frames.skins();
        for (const [i, part] of skin.parts.entries()) {
          const at = skinned(part, skin.header.joints, places);
          let gap = 0;
          for (let k = 0; k < at.length; k++) {
            gap = Math.max(gap, Math.abs(at[k] - drawn[i].positions[k]));
            moved = Math.max(moved, Math.abs(drawn[i].positions[k] - first[i].positions[k]));
          }
          assert.ok(gap < 1e-6, `${body.file} part ${i} at ${t} s: ${gap} m off the game's drawn body`);
        }
      }
      assert.ok(moved > 0.03, `${body.file}: the face moves as the head turns (${moved} m)`);
    }
  } finally {
    frames.dispose();
  }
});

test('the kit\'s reference rider is the game\'s first seated body, drawn as the skin and the look give it', () => {
  const ref = JSON.parse(readFileSync(RIDER_LOOK_REFERENCE_FILE, 'utf8'));
  const body = rider.bodies.find((b) => b.source === ref.body);
  assert.ok(body, ref.body);
  assert.equal(ref.body, 'public/' + RIDER_FILES[0]);
  const skin = skinOf(body), look = skin.header.look;
  assert.equal(ref.joint, look.name);
  assert.equal(ref.frames.length, RIDER_LOOK_STEPS.length + 1);
  for (const f of ref.frames) {
    assert.ok(Math.abs(f.look - lookAt(rider.look, f.t)) < 1e-9);
    const q = turn(look, f.look);
    assert.ok(quatGap(q.toArray(), f.head) < 1e-7, `${f.t} s`);
    const places = jointPlaces(skin.header.joints, new Map([[look.joint, { r: q.toArray() }]]));
    for (const [k, [p, v]] of ref.picks.entries()) {
      const at = skinned(skin.parts[p], skin.header.joints, places);
      for (let c = 0; c < 3; c++) assert.ok(Math.abs(at[v * 3 + c] - f.vertices[k][c]) < 1e-6, `${f.t} s, pick ${k}`);
    }
  }
  // (the face swings several centimetres; the still vertex stays put)
  const face = ref.frames.map((f) => f.vertices[0][0]), still = ref.frames.map((f) => f.vertices[2]);
  assert.ok(Math.max(...face) - Math.min(...face) > 0.05);
  assert.ok(still.every((p) => p.every((c, k) => Math.abs(c - still[0][k]) < 1e-9)));
});
