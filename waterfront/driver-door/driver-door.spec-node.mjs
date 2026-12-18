// node --test waterfront/driver-door/driver-door.spec-node.mjs
// The driver getting out of and into the parked cab: the pure timeline (door angle path, length,
// the side chosen when one is blocked, the springs' kick, the camera) and the motion itself on the
// real four-door convertible (cab-cross-open.glb) and the real driver body, in vehicle.js's tree.
// GLB images are dropped (no DOM).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { TIMING, EXIT, ENTER, OVERSHOOT, SWINGS, exitDoor, enterDoor, swingTo, layout, choosePlan, durationOf, doorAt, eventsIn,
  suspensionKick, cameraWeight, cameraSubject, approachPath, walkToward, carXZ } from './script.mjs';
import { exitKeys, enterKeys, sample, gripAt } from './choreography.mjs';
import { createDriverDoor, readDoors } from './index.js';
import { createOccupants } from '../occupants/index.js';
import { createPassengerHandoff } from '../boarding/handoff.mjs';
import { eachVertex } from '../boarding/pose.mjs';
import { stepCurb, restingSuspension } from '../suspension.mjs';

const root = new URL('../../', import.meta.url);
function withoutImages(buf) {
  const len = buf.readUInt32LE(12), json = JSON.parse(buf.subarray(20, 20 + len).toString());
  delete json.images; delete json.textures; delete json.samplers;
  for (const m of json.materials ?? []) { delete m.pbrMetallicRoughness?.baseColorTexture; delete m.pbrMetallicRoughness?.metallicRoughnessTexture; delete m.normalTexture; delete m.occlusionTexture; delete m.emissiveTexture; }
  let text = JSON.stringify(json); while (text.length % 4) text += ' ';
  const rest = buf.subarray(20 + len), out = Buffer.alloc(20 + text.length + rest.length);
  buf.copy(out, 0, 0, 12); out.writeUInt32LE(text.length, 12); out.writeUInt32LE(0x4E4F534A, 16); out.write(text, 20); rest.copy(out, 20 + text.length);
  out.writeUInt32LE(out.length, 8); return out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength);
}
const load = (file) => new GLTFLoader().parseAsync(withoutImages(fs.readFileSync(new URL(file, root))), '');
const FPS = 60, DT = 1 / FPS;

// ---- a plain vehicle for the pure tests: the four-door cab's own numbers
const SPEC = Object.freeze({
  driverSide: 'L', seat: [-0.37, 0.463, -0.096], farSeatX: 0.37,
  doors: {
    L: { hinge: [-0.945, 0.27, -0.997], openAngle: -1.1868, length: 1.34, beltY: 1.017, thickness: 0.21 },
    R: { hinge: [0.945, 0.27, -0.997], openAngle: 1.1868, length: 1.34, beltY: 1.017, thickness: 0.21 },
  },
});
const BODY = Object.freeze({ hipH: 0.93, ankleH: 0.09, hipXZ: [0, 0.01], standFeet: { L: [-0.1, 0.09, 0.02], R: [0.1, 0.09, 0.02] },
  seatHip: SPEC.seat, seatFeet: { L: [-0.48, 0.37, -0.7], R: [-0.26, 0.37, -0.7] } });
const open = { clear: () => true, stand: (x, z) => ({ x, y: 0, z, heading: 0, speed: 0, sprint: false, vy: 0, grounded: true, dodge: null }) };
/** A wall along the car's side at car x = `at` (on the side of its sign): nothing may reach past it. */
const wall = (at) => ({
  clear: (x, z, r) => (at < 0 ? x - r > at : x + r < at),
  stand: (x, z) => ((at < 0 ? x - 0.35 > at : x + 0.35 < at) ? open.stand(x, z) : null),
});
const both = (a, b) => ({ clear: (x, z, r) => a.clear(x, z, r) && b.clear(x, z, r), stand: (x, z) => (a.stand(x, z) && b.stand(x, z)) });

// ---------------------------------------------------------------- the timeline
test('the door swings open eased, overshoots its stop a little and settles; it shuts at speed with a small rebound', () => {
  for (const [name, door, E] of [['exit', exitDoor, EXIT], ['enter', enterDoor, ENTER]]) {
    let peak = 0, prev = 0, maxStep = 0, rebound = 0;
    for (let i = 0; i <= Math.round(TIMING[name] * 600); i++) {
      const t = i / 600, f = door(t);
      assert.ok(f >= 0, `${name} ${t}: the door never goes through the body`);
      if (t <= E.latch) assert.equal(f, 0, `${name} ${t}: shut until the latch`);
      if (t > E.latch && t <= E.close) peak = Math.max(peak, f);
      if (t > E.close && t < E.shut) assert.ok(f <= prev + 1e-9, `${name} ${t}: closing never reverses`);
      if (t > E.shut) rebound = Math.max(rebound, f);
      maxStep = Math.max(maxStep, Math.abs(f - prev));
      prev = f;
    }
    assert.ok(peak > 1.02 && peak <= 1 + OVERSHOOT + 0.005, `${name}: overshoot ${peak}`);
    assert.ok(Math.abs(door(E.open) - 1) < 1e-9 && Math.abs(door(E.close) - 1) < 1e-9, `${name}: settled on the stop`);
    assert.ok(rebound > 0.004 && rebound < 0.02, `${name}: the seal's rebound ${rebound}`);
    assert.equal(door(E.settle), 0); assert.equal(door(TIMING[name]), 0);
    // eased: no jump at 600 Hz, and the door starts from rest
    assert.ok(maxStep < 0.012, `${name}: largest step ${maxStep}`);
    assert.ok(door(E.latch + 0.02) < 0.04 && door(E.latch + 0.005) < 0.004, `${name}: it starts gently`);
    // it is still moving when it meets the seal
    assert.ok(door(E.shut - 0.02) > 0.02, `${name}: shuts at speed`);
  }
  assert.equal(swingTo(0), 0); assert.equal(swingTo(1), 1); assert.equal(swingTo(2), 1);
});

test('each way takes 2 to 2.5 seconds, less with a move key held, and never more than 3', () => {
  const near = choosePlan(SPEC, open), far = choosePlan(SPEC, wall(-1.2));
  assert.equal(near.side, 'L'); assert.equal(far.side, 'R');
  for (const kind of ['exit', 'enter']) {
    assert.ok(durationOf(kind, near) >= 2 && durationOf(kind, near) <= 2.5, `${kind} ${durationOf(kind, near)}`);
    assert.ok(durationOf(kind, far) <= TIMING.maxLock, `${kind} by the far door ${durationOf(kind, far)}`);
    assert.ok(durationOf(kind, near) / TIMING.fastRate < 1.6);
    // the keys end exactly on the sequence's length
    const lay = (kind === 'exit' ? near : far).layout;
    for (const plan of [near, far]) assert.equal((kind === 'exit' ? exitKeys(plan.layout) : enterKeys(plan.layout)).at(-1).t, durationOf(kind, plan));
    void lay;
  }
  assert.ok(TIMING.fastRate > 1.2 && TIMING.maxLock <= 3);
});

test('the events come once each, in order', () => {
  const plan = choosePlan(SPEC, open);
  for (const [kind, want] of [['exit', ['latch', 'weight-off', 'shut']], ['enter', ['latch', 'weight-on', 'shut']]]) {
    const seen = [];
    for (let t = 0; t < durationOf(kind, plan); t += DT) seen.push(...eventsIn(kind, plan, t, t + DT));
    assert.deepEqual(seen, want, kind);
  }
});

// ---------------------------------------------------------------- the side and the swing
test('the stances are clear of the door: the end stance is outside its sweep, the standing point behind it', () => {
  for (const side of ['L', 'R']) for (const swing of SWINGS) for (const tight of [false, true]) {
    const lay = layout(SPEC, side, { swing, tight });
    assert.ok(lay.endClear >= 0.3, `${side} ${swing}: end ${lay.endClear} m outside the sweep`);
    assert.ok(lay.gap >= 0.6, `${side} ${swing}: gap ${lay.gap}`);
    // the standing point is behind the open door's line by more than a body's half depth
    const a = lay.angle * swing * (1 + OVERSHOOT), du = lay.stand.u - lay.uBody, dz = lay.stand.z - lay.zh;
    const behind = du * Math.cos(a) * -1 + dz * Math.sin(a);
    assert.ok(behind > 0.25, `${side} ${swing}: standing ${behind} m behind the door`);
    assert.ok(lay.end.u - lay.uBody >= 0.36, 'walking begins clear of the body');
  }
});

test('a blocked driver side shortens the swing, then moves the end stance in, then uses the other door', () => {
  const free = choosePlan(SPEC, open);
  assert.deepEqual([free.side, free.swing, free.tight], ['L', 1, false]);
  // the full door needs room to x -2.46; a wall at -2.3 leaves room for a shorter swing
  const shorter = choosePlan(SPEC, wall(-2.3));
  assert.equal(shorter.side, 'L'); assert.ok(shorter.swing < 1 && shorter.swing >= 0.5, `swing ${shorter.swing}`);
  // something stands on the normal end stance (a post, a person): end against the car's side, behind the door
  const post = { x: -1.9, z: 0.35, r: 0.25 }, off = (x, z, r) => Math.hypot(x - post.x, z - post.z) > r + post.r;
  const narrow = choosePlan(SPEC, { clear: off, stand: (x, z) => (off(x, z, 0.35) ? open.stand(x, z) : null) });
  assert.deepEqual([narrow.side, narrow.swing, narrow.tight], ['L', 1, true]);
  // no room to open it at all: the far door, with a slide across
  const other = choosePlan(SPEC, wall(-1.5));
  assert.equal(other.side, 'R'); assert.equal(other.layout.far, true);
  assert.ok(Math.abs(other.layout.shift - 0.74) < 1e-9, 'the slide is the distance between the seats');
  // both sides shut in: no door (the caller keeps the old switch)
  assert.equal(choosePlan(SPEC, both(wall(-1.5), wall(1.5))), null);
  // a car with one door on the far side only uses it
  assert.equal(choosePlan({ ...SPEC, doors: { R: SPEC.doors.R } }, open).side, 'R');
  assert.equal(choosePlan({ ...SPEC, doors: {} }, open), null);
  // getting in from the right side tries that door first
  assert.equal(choosePlan(SPEC, { ...open, prefer: 'R' }).side, 'R');
});

// ---------------------------------------------------------------- the feet, on the pure sampler
test('the shoes stay on the ground or over the sill, one leg at a time, and a planted shoe does not slide', () => {
  for (const [side, far] of [['L', false], ['R', true]]) {
    const plan = far ? choosePlan(SPEC, wall(-1.2)) : choosePlan(SPEC, open), lay = plan.layout;
    assert.equal(lay.side, side);
    const body = { ...BODY };
    for (const kind of ['exit', 'enter']) {
      const keys = kind === 'exit' ? exitKeys(lay) : enterKeys(lay), T1 = durationOf(kind, plan);
      let prev = null, both = 0;
      for (let i = 0; i <= Math.round(T1 * 240); i++) {
        const t = Math.min(T1, i / 240), s = sample(keys, t, body);
        let airborne = 0;
        for (const f of ['L', 'R']) {
          const [x, y, z] = s.feet[f].ankle, u = lay.sx * x;
          // never below the ground: the ankle joint is never lower than it stands
          assert.ok(y >= body.ankleH - 1e-6, `${kind} ${side} ${t.toFixed(3)} ${f}: ankle ${y} under the ground`);
          // never inside the sill: over the body's floor and sill the sole is above the sill's top
          if (u < lay.uBody + 0.02 && u > lay.seatU - 0.05 + (far ? -lay.shift : 0) && z > lay.zh && z < lay.zr)
            assert.ok(y - body.ankleH >= lay.sillY - 0.002, `${kind} ${side} ${t.toFixed(3)} ${f}: sole ${(y - body.ankleH).toFixed(3)} in the sill (${lay.sillY})`);
          // outside the body a shoe is either on the ground or in a step
          if (u > lay.uBody + 0.2 && s.feet[f].planted) assert.ok(Math.abs(y - body.ankleH) < 1e-6, `${kind} ${t}: planted shoe on the ground`);
          if (prev && s.feet[f].planted && prev.feet[f].planted && prev.i === s.i)
            assert.ok(Math.hypot(x - prev.feet[f].ankle[0], z - prev.feet[f].ankle[2]) < 1e-6, `${kind} ${side} ${t.toFixed(3)} ${f}: a planted shoe slid`);
          if (u > lay.uBody + 0.05 && y > body.ankleH + 0.02) airborne++;
        }
        // outside the car, both shoes are never in the air together
        if (airborne === 2) both++;
        prev = { ...s, i: keys.findLastIndex((k) => k.t <= t) };
      }
      assert.equal(both, 0, `${kind} ${side}: both shoes off the ground outside the car`);
    }
  }
});

test('getting in starts on the very point the walker stands on, and getting out ends on the end stance', () => {
  const plan = choosePlan(SPEC, open), lay = plan.layout;
  const from = { u: lay.end.u + 0.11, z: lay.end.z - 0.07, out: -0.12 };
  const first = sample(enterKeys(lay, from), 0, BODY);
  assert.ok(Math.abs(first.hips[0] - lay.sx * from.u) < 0.03 && Math.abs(first.hips[2] - from.z) < 0.03, 'the first key is the walker');
  assert.ok(Math.abs(first.yaw - lay.sx * from.out) < 1e-9);
  const last = sample(exitKeys(lay), TIMING.exit, BODY);
  assert.ok(Math.abs(last.hips[0] - lay.sx * lay.end.u) < 0.03 && Math.abs(last.hips[2] - lay.end.z) < 0.03);
  assert.equal(last.seat, 0); assert.equal(last.exact, 0); assert.ok(Math.abs(last.hips[1] - BODY.hipH) < 1e-9, 'standing');
  const seated = sample(enterKeys(lay), TIMING.enter, BODY);
  assert.equal(seated.exact, 1); assert.deepEqual(seated.hips, [...SPEC.seat]);
});

test('the grips ride the door: the same point of the door at every angle, on the correct side', () => {
  for (const side of ['L', 'R']) {
    const lay = layout(SPEC, side);
    for (const name of ['pushOpen', 'pullShut', 'top', 'pullOpen']) {
      const shut = gripAt(lay, name, 0), wide = gripAt(lay, name, 1);
      const r0 = Math.hypot(shut.p[0] - lay.hinge[0], shut.p[2] - lay.hinge[2]), r1 = Math.hypot(wide.p[0] - lay.hinge[0], wide.p[2] - lay.hinge[2]);
      assert.ok(Math.abs(r0 - r1) < 1e-9, `${name}: the radius from the hinge holds`);
      assert.equal(shut.p[1], wide.p[1]);
      // open, every point of the door is further out than shut
      assert.ok(lay.sx * wide.p[0] > lay.sx * shut.p[0], `${side} ${name}: it swings outward`);
    }
    assert.ok(lay.sx * gripAt(lay, 'pushOpen', 0).p[0] < lay.uBody - 0.15, 'the armrest is inside the car');
  }
});

// ---------------------------------------------------------------- the springs
test('the body dips and settles when the weight goes in, and rises when it comes out', () => {
  const car = { x: 0, y: 0, z: 0, heading: 0, speed: 0, lateral: 0, yawRate: 0, pitch: 0, roll: 0, grounded: true };
  const flat = () => 0;
  for (const [event, sign] of [['weight-on', -1], ['weight-off', 1]]) {
    let s = suspensionKick(restingSuspension(), event, -0.37, -0.1);
    assert.equal(s.atRest, false);
    assert.ok(sign * s.velocity > 0 && sign * s.rollRate < 0, `${event}: heave ${s.velocity}, roll rate ${s.rollRate}`);
    let peak = 0, roll = 0, rest = -1;
    for (let i = 0; i < 4 * FPS; i++) {
      s = stepCurb(car, s, flat, DT, car).suspension;
      if (sign * s.offset > sign * peak) peak = s.offset;
      if (Math.abs(s.roll) > Math.abs(roll)) roll = s.roll;
      if (rest < 0 && s.atRest) rest = i / FPS;
    }
    // a visible, gentle move: 4 to 20 mm of heave, under 1 degree of roll, the driver's side moving with the weight
    assert.ok(Math.abs(peak) > 0.004 && Math.abs(peak) < 0.02 && sign * peak > 0, `${event}: heave peak ${peak}`);
    assert.ok(Math.abs(roll) > 0.002 && Math.abs(roll) < 0.0175, `${event}: roll peak ${roll}`);
    // weight on the left sinks the left side: the right rises (positive roll)
    assert.ok(sign * roll < 0, `${event}: roll ${roll}`);
    assert.ok(rest > 0.3 && rest < 2.5, `${event}: at rest after ${rest} s`);
    assert.ok(Math.abs(s.offset) < 1e-6 && Math.abs(s.roll) < 1e-6);
  }
  assert.equal(suspensionKick(restingSuspension(), 'latch').atRest, true, 'only weight and the door shutting kick it');
  assert.equal(suspensionKick(restingSuspension(), 'shut', -0.37).atRest, false);
});

// ---------------------------------------------------------------- the camera
test('the camera subject moves once from the car to the walker and has arrived before control changes', () => {
  const car = { x: 10, y: 2, z: -4, heading: 3.0 }, foot = { x: 8.4, y: 2.1, z: -3.4, heading: -3.0 };
  for (const kind of ['exit', 'enter']) {
    let prev = cameraWeight(kind, 0, 2.3);
    assert.equal(prev, kind === 'exit' ? 0 : 1);
    for (let i = 1; i <= 230; i++) {
      const w = cameraWeight(kind, i / 100, 2.3);
      assert.ok(kind === 'exit' ? w >= prev - 1e-12 : w <= prev + 1e-12, 'one way only');
      assert.ok(Math.abs(w - prev) < 0.02, 'no cut');
      prev = w;
    }
    // settled for the last fifth, so the camera's own easing has caught up when control changes
    assert.equal(cameraWeight(kind, 2.3 * 0.8, 2.3), kind === 'exit' ? 1 : 0);
  }
  const a = cameraSubject(car, 0.01, foot, 0.25, 0), b = cameraSubject(car, 0.01, foot, 0.25, 1), mid = cameraSubject(car, 0.01, foot, 0.25, 0.5);
  assert.deepEqual([a.pose.x, a.pose.z, a.pose.heading, a.lift], [10, -4, 3.0, 0.01]);
  assert.ok(Math.abs(b.pose.x - 8.4) < 1e-12 && Math.abs(b.lift - 0.25) < 1e-12);
  // the heading takes the short way round (3.0 to -3.0 is 0.28 rad, through PI)
  assert.ok(Math.abs(Math.abs(mid.pose.heading) - Math.PI) < 0.01, `mid heading ${mid.pose.heading}`);
});

test('the walk to the door goes round the body, never through it', () => {
  const crosses = (a, b) => { for (let k = 0; k <= 40; k++) { const x = a[0] + (b[0] - a[0]) * k / 40, z = a[1] + (b[1] - a[1]) * k / 40; if (Math.abs(x) < 0.95 && Math.abs(z) < 2.2) return true; } return false; };
  for (const from of [[1.7, 0.4], [0.2, 3.3], [0.3, -3.4], [-2.6, -1.2], [2.9, -2.9], [-1.5, 2.5]]) {
    const path = approachPath(from[0], from[1], -1.545, 0.583);
    assert.deepEqual(path.at(-1), [-1.545, 0.583]);
    let at = from;
    for (const p of path) { assert.equal(crosses(at, p), false, `from ${from} via ${p}`); at = p; }
    assert.ok(path.length <= 3);
  }
  // steering: turn first, then walk, and stop on the last point
  const facingAway = walkToward({ x: 0, z: 0, heading: Math.PI }, 0, -5);
  assert.equal(facingAway.throttle, 0); assert.ok(Math.abs(facingAway.steer) === 1);
  // a point a short way behind is reached by stepping back, with no turn
  const behind = walkToward({ x: 0, z: 0, heading: Math.PI }, 0.05, -1.2);
  assert.ok(behind.back && behind.throttle < 0 && Math.abs(behind.steer) < 1, JSON.stringify(behind));
  assert.ok(walkToward({ x: 0, z: 0, heading: 0 }, 0, -2).throttle > 0.5);
  assert.equal(walkToward({ x: 0, z: 0, heading: 0 }, 0, -0.1, { last: true }).arrived, true);
});

// ---------------------------------------------------------------- the real cab and driver
const cab = (await load('waterfront/assets/cab/cab-cross-open.glb')).scene;
const scene = new T.Scene(), chassis = new T.Group(), body = new T.Group();
scene.add(chassis); chassis.add(body); body.add(cab);
chassis.position.set(0, 0.205, 0); body.position.y = -0.205; scene.updateMatrixWorld(true);
const cabin = cab.getObjectByName('cab').userData.cabin;
const occupants = createOccupants({ cabin,
  bytes: async (p) => new Uint8Array(withoutImages(fs.readFileSync(new URL('public/' + p, root)))),
  compact: async (s) => { let k = null; s.traverse((o) => { if (!k && o.isSkinnedMesh) k = o; }); return k; } });
body.add(occupants.group);
await occupants.ready;
const driverDoor = createDriverDoor({ occupants, model: cab, cabin });
const car = { x: 0, y: 0, z: 0, heading: 0, speed: 0, lateral: 0, steer: 0 };
const space = (blocked = () => false) => ({
  clearAt: (c, x, z, r) => !blocked(x, z, r),
  standAt: (c, x, z, heading) => (blocked(x, z, 0.35) ? null : { x, y: 0, z, heading, speed: 0, sprint: false, vy: 0, grounded: true, dodge: null }),
});
const driverRoot = () => occupants.group.getObjectByName('occupant:driver');
const inv = new T.Matrix4();
function joints() {
  const r = driverRoot(), J = {};
  inv.copy(occupants.group.matrixWorld).invert(); r.updateMatrixWorld(true);
  r.traverse((o) => { if (o.isBone) J[o.name.replace('Bip01_', '')] = o.getWorldPosition(new T.Vector3()).applyMatrix4(inv); });
  return J;
}
function vertices() { const out = []; eachVertex(driverRoot(), (v) => out.push(v.x, v.y, v.z)); return Float64Array.from(out); }
const maxDelta = (a, b) => { let m = 0; for (let i = 0; i < a.length; i += 3) m = Math.max(m, Math.hypot(a[i] - b[i], a[i + 1] - b[i + 1], a[i + 2] - b[i + 2])); return m; };
/** One frame as main.js runs it: a sim tick, the doors, the driver, the occupants. */
function frame(walking = false) {
  const played = driverDoor.tick(DT, false);
  driverDoor.setAlpha(1); driverDoor.poseDoors(); scene.updateMatrixWorld(true);
  driverDoor.update();
  occupants.update(DT, { driverSeated: !walking, steer: 0 });
  scene.updateMatrixWorld(true);
  return played;
}
const TRUNK = ['Pelvis', 'Spine', 'Spine1', 'Spine2', 'Neck', 'Head', 'L_Thigh', 'R_Thigh', 'L_Calf', 'R_Calf', 'L_Foot', 'R_Foot'];
/** How deep (m) a car-frame point is inside the door's slab at its drawn angle (0 when outside). */
function inDoor(d, p) {
  const a = d.node.rotation.y, c = Math.cos(a), s = Math.sin(a), dx = p.x - d.hinge[0], dz = p.z - d.hinge[2];
  // into the door's own frame (the inverse of three.js rotation.y)
  const lx = dx * c - dz * s, lz = dx * s + dz * c, sx = d.hinge[0] < 0 ? -1 : 1, depth = -sx * lx;
  if (lz < 0.02 || lz > d.length - 0.02 || p.y > d.beltY - 0.02 || depth < 0.02 || depth > d.thickness - 0.07) return 0;
  return Math.min(depth, d.thickness - 0.05 - depth, lz, d.length - lz);
}

test('the doors, the sill and the seat are read from the GLB', () => {
  const doors = readDoors(cab);
  assert.deepEqual(Object.keys(doors).sort(), ['L', 'R']);
  for (const [side, sx] of [['L', -1], ['R', 1]]) {
    const d = doors[side];
    assert.deepEqual(d.hinge.map((v) => +v.toFixed(3)), [sx * 0.945, 0.27, -0.997]);
    assert.equal(d.openAngle, d.node.userData.openAngle);
    assert.equal(Math.sign(d.openAngle), sx, 'a left door stores a negative angle');
    assert.ok(Math.abs(d.length - 1.34) < 0.01 && d.beltY > 0.95 && d.beltY < 1.2 && Math.abs(d.thickness - 0.212) < 0.01, JSON.stringify([d.length, d.beltY, d.thickness]));
    assert.equal(d.sillY, 0.27);
  }
  const v = driverDoor.spec();
  assert.equal(v.driverSide, 'L');
  assert.ok(Math.abs(v.seat[0] + 0.37) < 0.005 && v.seat[1] > 0.4 && v.seat[1] < 0.6, `the driver's own seated hip ${v.seat}`);
  assert.ok(Math.abs(v.farSeatX - 0.37) < 0.005);
});

test('getting out: one body from the seat to the street, no pop, the feet on the ground, not through the door', (t) => {
  const plan = driverDoor.plan('exit', car, space());
  assert.deepEqual([plan.side, plan.swing, plan.tight], ['L', 1, false]);
  occupants.update(DT, { driverSeated: true, steer: 0 }); scene.updateMatrixWorld(true);
  const seated = vertices(), handoff = createPassengerHandoff();
  assert.equal(driverDoor.start('exit', plan, { car }), true);
  scene.updateMatrixWorld(true);
  assert.ok(maxDelta(vertices(), seated) < 1e-3, 'the first frame is the seated driver');
  const d = driverDoor.doors.L, lay = plan.layout, ankleH = 0.0;
  let prev = seated, worst = 0, worstAt = 0, n = 0, done = false, peakDoor = 0, low = Infinity, deep = 0, deepAt = '', through = '';
  while (!done && n < 400) {
    done = frame().done; n++;
    assert.equal(driverRoot().visible, true, 'the driver is visible on every frame');
    assert.equal(occupants.info().driver.claimed, true);
    const now = vertices(), step = maxDelta(now, prev);
    if (step > worst) { worst = step; worstAt = driverDoor.t; }
    prev = now;
    const fraction = d.node.rotation.y / d.node.userData.openAngle;
    peakDoor = Math.max(peakDoor, fraction);
    assert.equal(driverDoor.doors.R.node.rotation.y, 0, 'the other door stays shut');
    const J = joints();
    for (const name of TRUNK) {
      const k = inDoor(d, J[name]);
      if (k > deep) { deep = k; deepAt = `${name} at ${driverDoor.t.toFixed(2)}`; }
      // through the opening only: beside the door's opening nothing below the belt is in the body's side
      const u = -J[name].x;
      if (u > lay.uBody - 0.12 && u < lay.uBody - 0.02 && J[name].y < d.beltY - 0.05 && (J[name].z < lay.zh + 0.03 || J[name].z > lay.zr - 0.01)) through = `${name} at ${driverDoor.t.toFixed(2)}`;
    }
    for (const s of ['L_Foot', 'R_Foot']) low = Math.min(low, J[s].y);
    void ankleH;
  }
  assert.ok(n >= 2 * FPS && n <= 2.5 * FPS, `${n} ticks`);
  assert.ok(peakDoor > 1.02 && peakDoor < 1.06, `the door's overshoot ${peakDoor}`);
  assert.equal(d.node.rotation.y, 0, 'the door ends shut');
  t.diagnostic(`exit: ${n} ticks, largest vertex step ${worst.toFixed(3)} m at ${worstAt.toFixed(2)} s, lowest ankle ${low.toFixed(3)}, deepest in door ${deep.toFixed(3)} (${deepAt})`);
  assert.ok(worst < 0.2, `largest vertex step ${worst.toFixed(3)} m at ${worstAt.toFixed(2)} s`);
  assert.ok(low > 0.07, `lowest ankle ${low.toFixed(3)} m over the ground`);
  assert.ok(deep < 0.03, `${deepAt}: ${deep.toFixed(3)} m into the door`);
  assert.equal(through, '', 'a joint passed through the body side');
  // the end: standing on the end stance, the walker takes this pose over
  const J = joints(), mid = J.L_Foot.clone().add(J.R_Foot).multiplyScalar(0.5);
  assert.ok(Math.hypot(mid.x - plan.end.x, mid.z - plan.end.z) < 0.08, `the feet are on the end stance (${mid.x.toFixed(3)}, ${mid.z.toFixed(3)})`);
  assert.ok(J.Head.y > 1.5, 'standing');
  driverDoor.finish(handoff);
  assert.deepEqual(handoff.info().seed?.id, 'driver');
  assert.equal(driverDoor.active, false);
  occupants.update(DT, { driverSeated: false }); assert.equal(driverRoot().visible, false, 'the seat is empty while walking');
});

test('getting in: from the walker to the exact seated pose, hands on the wheel, door shut', (t) => {
  const foot = { x: -1.6, y: 0, z: 0.62, heading: 0.2, speed: 0 };
  const plan = driverDoor.plan('enter', car, space(), { from: foot });
  assert.equal(plan.side, 'L'); { const [px, pz] = plan.path.at(-1); assert.ok(Math.abs(px + 1.545) < 0.02 && Math.abs(pz - 0.583) < 0.02, JSON.stringify([px, pz])); }
  assert.equal(driverDoor.start('enter', plan, { car, foot }), true);
  scene.updateMatrixWorld(true);
  let J = joints(), mid = J.L_Foot.clone().add(J.R_Foot).multiplyScalar(0.5);
  assert.ok(Math.hypot(mid.x - foot.x, mid.z - foot.z) < 0.06, `the first frame stands where the walker stood (${mid.x.toFixed(3)}, ${mid.z.toFixed(3)})`);
  const d = driverDoor.doors.L;
  let prev = vertices(), worst = 0, worstAt = 0, n = 0, done = false, deep = 0, deepAt = '', latched = true, low = Infinity;
  while (!done && n < 400) {
    done = frame().done; n++;
    const now = vertices(), step = maxDelta(now, prev);
    if (step > worst) { worst = step; worstAt = driverDoor.t; }
    prev = now;
    if (driverDoor.t <= ENTER.latch && d.node.rotation.y !== 0) latched = false;
    J = joints();
    for (const name of TRUNK) { const k = inDoor(d, J[name]); if (k > deep) { deep = k; deepAt = `${name} at ${driverDoor.t.toFixed(2)}`; } }
    for (const s of ['L_Foot', 'R_Foot']) low = Math.min(low, J[s].y);
  }
  t.diagnostic(`enter: ${n} ticks, largest vertex step ${worst.toFixed(3)} m at ${worstAt.toFixed(2)} s, lowest ankle ${low.toFixed(3)}, deepest in door ${deep.toFixed(3)} (${deepAt})`);
  assert.ok(latched, 'the door does not move before the hand is on it');
  assert.ok(n >= 2 * FPS && n <= 2.5 * FPS, `${n} ticks`);
  assert.ok(worst < 0.2, `largest vertex step ${worst.toFixed(3)} m at ${worstAt.toFixed(2)} s`);
  assert.ok(deep < 0.03, `${deepAt}: ${deep.toFixed(3)} m into the door`);
  assert.ok(low > 0.07, `lowest ankle ${low.toFixed(3)}`);
  assert.equal(d.node.rotation.y, 0, 'the door ends shut');
  const last = vertices();
  driverDoor.finish(null, 0);
  occupants.update(DT, { driverSeated: true, steer: 0 }); scene.updateMatrixWorld(true);
  assert.ok(maxDelta(vertices(), last) < 1e-3, 'the last frame is the occupants\' seated driver');
  const grip = occupants.info().driver.grip;
  assert.equal(occupants.info().driver.claimed, false);
  assert.ok(grip === null || Math.max(...grip.palmGapM) < 0.03, 'the palms are on the rim');
});

test('a wall on the driver side: out by the far door after a slide across, in under 3 seconds', () => {
  const plan = driverDoor.plan('exit', car, space((x, z, r) => x - r < -1.5));
  assert.equal(plan.side, 'R'); assert.equal(plan.layout.far, true);
  assert.ok(plan.end.x > 1.3);
  assert.equal(driverDoor.start('exit', plan, { car }), true);
  let n = 0, done = false, prev = vertices(), worst = 0, peak = 0;
  while (!done && n < 400) {
    done = frame().done; n++;
    const now = vertices(); worst = Math.max(worst, maxDelta(now, prev)); prev = now;
    peak = Math.max(peak, driverDoor.doors.R.node.rotation.y / driverDoor.doors.R.node.userData.openAngle);
    assert.equal(driverDoor.doors.L.node.rotation.y, 0, 'the blocked door stays shut');
  }
  assert.ok(n * DT <= TIMING.maxLock, `${(n * DT).toFixed(2)} s`);
  assert.ok(peak > 1, 'the far door opens');
  assert.ok(worst < 0.2, `largest vertex step ${worst.toFixed(3)}`);
  const J = joints(), mid = J.L_Foot.clone().add(J.R_Foot).multiplyScalar(0.5);
  assert.ok(Math.hypot(mid.x - plan.end.x, mid.z - plan.end.z) < 0.08);
  driverDoor.cancel(0);
  occupants.update(DT, { driverSeated: true }); assert.equal(driverRoot().visible, true);
});

test('a move key held plays it faster; the same time gives the same pose', () => {
  const plan = driverDoor.plan('exit', car, space());
  driverDoor.start('exit', plan, { car });
  let n = 0;
  while (!driverDoor.tick(DT, true).done) n++;
  assert.ok(n * DT < 1.6 && n * DT > 1.2, `${(n * DT).toFixed(2)} s with the key held`);
  driverDoor.cancel(0);
  const at = (t) => { driverDoor.start('exit', plan, { car }); while (driverDoor.t < t) driverDoor.tick(DT); driverDoor.setAlpha(1); driverDoor.poseDoors(); driverDoor.update(); scene.updateMatrixWorld(true); const v = vertices(); driverDoor.cancel(0); return v; };
  assert.ok(maxDelta(at(1.2), at(1.2)) < 1e-9);
});

test('the two-seat roadster (one hinged door, on the far side) uses that door', async () => {
  const model = (await load('waterfront/assets/cab/cab-open.glb')).scene;
  const doors = readDoors(model);
  assert.deepEqual(Object.keys(doors), ['R']);
  assert.ok(doors.R.length > 1 && doors.R.length < 1.8 && doors.R.beltY > 0.8);
  const seat = [-0.37, 0.32, 0.68];
  const plan = choosePlan({ doors, driverSide: 'L', seat, farSeatX: 0.37 }, open);
  assert.equal(plan.side, 'R'); assert.equal(plan.layout.far, true);
  // the stances follow that door's own hinge and length
  assert.ok(plan.layout.end.z > doors.R.hinge[2] + doors.R.length);
  const keys = exitKeys(plan.layout);
  assert.equal(keys.at(-1).t, TIMING.exit + TIMING.slide);
});
