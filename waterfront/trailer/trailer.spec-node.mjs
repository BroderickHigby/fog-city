// Trailer shots: the presets, their rigs and the taxi's driver (node --test). The wreck: wreck.spec-node.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PRESETS, PRESET_IDS, ALIASES, trailerFrom, cameraPose, followPath, padFor, driveStart, shiftPolyline, pathAhead, frameOf, roundCorners, POWELL } from './presets.mjs';

const near = (a, b, e = 1e-6) => Math.abs(a - b) < e;

test('ten presets, each with two to seven angles, a weather the game knows and a duration', () => {
  assert.deepEqual(PRESET_IDS, ['powell-crest', 'sutro-fog', 'dax-wreck', 'drift-palace', 'drift-coit', 'drift-lombard', 'drift-ferry', 'drift-cityhall', 'race-start-ferry', 'taxi-wins']);
  for (const id of PRESET_IDS) {
    const p = PRESETS[id], names = Object.keys(p.angles);
    assert.ok(names.length >= 2 && names.length <= 7, id);  // (drift-palace: the smoke test's low, side, drone and drift-takes-1's lowFinal, wide)
    assert.ok(['morning', 'clear', 'dusk', 'blue-hour', 'night', 'fog'].includes(p.weather), id);
    // (the wreck runs 13.5 s: Dax climbs out of his window after the car is at rest)
    // (taxi-wins runs 36 s from its grid: the takes film its last stretch, job startAt)
    assert.ok(p.duration >= 4 && p.duration <= (p.kind === 'wreck' ? 14 : p.kind === 'finish' ? 40 : 10), id);
    const road = (a, c) => ({ x: -a * .58 + c * .8, y: 3, z: -a * .8 - c * .58 });
    for (const n of names) {
      const pose = cameraPose(p.angles[n], { t: p.duration / 2, car: { x: -1300, y: 70, z: 380, heading: -1.4 }, pack: { x: -1290, y: 70, z: 381, heading: -1.4 }, dax: { x: 200, y: 2, z: -900, heading: -.3 }, fixedHeading: -1.4, road }, p.duration);
      assert.ok(pose.eye.every(Number.isFinite) && pose.target.every(Number.isFinite), id + ' ' + n);
      assert.ok(pose.fov >= 5 && pose.fov <= 70, id + " " + n + " fov " + pose.fov); // (long lenses down to 5 degrees: taxi-wins line, 5.5)
      assert.ok(Math.hypot(...pose.eye.map((v, i) => v - pose.target[i])) > 1, 'the eye is not on its target');
    }
  }
});

test('the URL picks the preset and angle; unknown ones fall back or do nothing', () => {
  const q = (s) => new URLSearchParams(s);
  assert.equal(trailerFrom(q('trailer=powell-crest&angle=street')).angle, 'street');
  assert.equal(trailerFrom(q('trailer=powell-crest&angle=nope')).angle, 'front');
  assert.equal(trailerFrom(q('trailer=nope')), null);
  assert.equal(trailerFrom(q('')), null);
  // the cable car jump is another shot's: not one of these
  assert.equal(trailerFrom(q('trailer=cablecar-jump')), null);
});

test('powell-crest: the taxi climbs California St westbound in the north lane, over Powell St', () => {
  const p = PRESETS['powell-crest'];
  const start = driveStart(p);
  const f = frameOf(start.heading);
  assert.ok(f.fx < -.95, 'heading west');
  assert.ok(start.x > POWELL.x + 25 && start.x < POWELL.x + 120, 'starts down the hill east of Powell St');
  // the lane is right of the centre line going west: north (smaller z)
  const centre = [[-1217, 361], [-1363, 384]], lane = shiftPolyline(centre, 2.6);
  assert.ok(lane[0][1] < centre[0][1] - 2.4 && lane[0][1] > centre[0][1] - 2.8);
  // the front rig is ahead of the car, looking back at it
  const car = { x: start.x, y: 50, z: start.z, heading: start.heading };
  const pose = cameraPose(p.angles.front, { t: 0, car }, p.duration);
  const ahead = (pose.eye[0] - car.x) * f.fx + (pose.eye[2] - car.z) * f.fz;
  assert.ok(ahead > 10, 'in front of the taxi');
  const look = (pose.target[0] - pose.eye[0]) * f.fx + (pose.target[2] - pose.eye[2]) * f.fz;
  assert.ok(look < 0, 'looking back at it, down the hill to the east');
  // the drone and corner rigs look east (toward the Ferry Building and Salesforce Tower)
  for (const n of ['drone', 'street']) {
    const q = cameraPose(p.angles[n], { t: 3, car: { x: POWELL.x + 40, y: 68, z: 378, heading: start.heading }, fixedHeading: start.heading }, p.duration);
    assert.ok(q.target[0] > q.eye[0], n + ' looks east');
  }
});

test('the path driver follows the lane and holds the speed', () => {
  const p = PRESETS['powell-crest'];
  let car = { ...driveStart(p), lateral: 0, yawRate: 0 };
  // a simple kinematic car: the steer turns the velocity
  for (let i = 0; i < 60 * 40; i++) {
    const input = followPath(car, p.path, p.want);
    const dt = 1 / 60;
    car.speed += (input.throttle * 4 - input.brake * 9 - .3) * dt;
    car.heading += input.steer * .55 * car.speed / 4.5 * dt * 2;
    const f = frameOf(car.heading);
    car.x += f.fx * car.speed * dt; car.z += f.fz * car.speed * dt;
    if (car.x < -1500) break;
    const off = Math.abs(pathAhead(p.path, car.x, car.z).across);
    assert.ok(off < 1.2, 'stays in the lane: ' + off.toFixed(2) + ' m at x ' + car.x.toFixed(0));
  }
  assert.ok(car.x < -1450, 'over the crest and on toward Mason St');
  assert.ok(Math.abs(car.speed - p.want) < 2, 'speed ' + car.speed.toFixed(1));
});

test('the virtual pad gives main.js manualInput back the same input', () => {
  // (main.js: wheel = sign(a) * (|a| - 0.1) / 0.9 past the 0.1 dead zone; throttle = RT - LT; brake = RB)
  const manual = (pad) => { const a = pad.axes[0]; const wheel = Math.abs(a) > .1 ? Math.sign(a) * (Math.abs(a) - .1) / .9 : 0;
    return { steer: wheel, throttle: (pad.buttons[7] ?? 0) - (pad.buttons[6] ?? 0), brake: pad.buttons[5] ?? 0 }; };
  for (const input of [{ throttle: .7, steer: -.35, brake: 0 }, { throttle: 0, steer: .02, brake: 1 }, { throttle: -.5, steer: 1, brake: 0 }]) {
    const back = manual(padFor(input));
    assert.ok(near(back.steer, input.steer) && near(back.throttle, input.throttle) && near(back.brake, input.brake), JSON.stringify([input, back]));
  }
});

test('the old name dax-roll gives the new wreck; the drift presets want the race tune and a drift track', () => {
  const q = (x) => new URLSearchParams(x);
  assert.equal(ALIASES['dax-roll'], 'dax-wreck');
  assert.equal(trailerFrom(q('trailer=dax-roll&angle=front')).id, 'dax-wreck');
  assert.equal(trailerFrom(q('trailer=dax-roll&angle=front')).angle, 'front');
  for (const id of ['drift-palace', 'drift-coit', 'drift-lombard', 'drift-ferry', 'drift-cityhall']) {
    const p = PRESETS[id];
    assert.equal(p.tune, 'race');
    assert.ok(p.drift.keys.length >= 1 && p.drift.keys.every((k) => k.to > k.from && Math.abs(k.side) === 1), id);
    // the drift starts after the shot does, with a handle of 2 s or more at the speed asked
    assert.ok((p.drift.keys[0].from - p.start.along) / p.want >= 1.5, id + ' handle');
  }
  assert.deepEqual([PRESETS['dax-wreck'].scene, PRESETS['drift-palace'].scene, PRESETS['drift-coit'].scene], ['S28', 'S14', 'S11']);
  assert.equal(PRESETS['dax-wreck'].weather, 'dusk');
  assert.equal(PRESETS['dax-wreck'].fps, 120);
});

test('rounded corners stay tangent to both legs and close to the corner', () => {
  const p = roundCorners([[0, 0], [0, -50], [50, -50]], 12);
  assert.ok(p.length > 5);
  const near = p.reduce((m, q) => Math.min(m, Math.hypot(q[0], q[1] + 50)), Infinity);
  assert.ok(near > 2 && near < 8, 'the arc passes inside the corner: ' + near.toFixed(1));
  assert.deepEqual(p[0], [0, 0]); assert.deepEqual(p.at(-1), [50, -50]);
});

test('the road rig stands on the race route (route metres and offsets)', () => {
  const road = (a, c) => ({ x: a, y: 2, z: c });
  const pose = cameraPose({ kind: 'road', eye: [905, 1, 1.5], target: [830, -3, 1.4], fov: 26 }, { t: 0, road }, 9);
  assert.deepEqual(pose.eye, [905, 3.5, 1]);
  assert.deepEqual(pose.target, [830, 3.4, -3]);
});

test('the race test hooks for the trailer: the wreck pin, Dax out of the race, the field and traffic off (race/index.js)', () => {
  const src = fs.readFileSync(new URL('../race/index.js', import.meta.url), 'utf8');
  assert.match(src, /daxPin: pin, daxGone: gone, field, trafficClear, quiet/);
  assert.match(src, /const daxDriving = \(\) => Boolean\(dax\) && !daxGone && !daxPin/);
  assert.match(src, /if \(daxPin\) \{ daxOut = true/);
  assert.match(src, /if \(daxGone\) daxOut = true/);
  assert.match(src, /dax && !daxGone && \(inTaxi/);
  assert.match(src, /lane: auto\.lane\?\.\(car, pos\)/);
});

test('drift-takes-1: the S14 dolly stays on its keys and rests on the last, turns to its end framing; S11 lenses over the ground; props kept off', () => {
  const rig = PRESETS['drift-palace'].angles.lowFinal, keys = rig.keys;
  const car = { x: -4692.2, y: 4.2, z: -889.9, heading: -.16 }, ground = () => 4.2;
  for (const k of keys) {
    const p = cameraPose(rig, { t: k.t, car, pathHeading: -.16, ground }, 8);
    assert.ok(near(p.eye[0], k.eye[0], 1e-6) && near(p.eye[2], k.eye[2], 1e-6), 'through key ' + k.t);
    assert.ok(near(p.eye[1], 4.2 + k.eye[1], 1e-6), 'up over the ground');
  }
  // (between keys the curve moves on: no stop at a key; after the last it rests)
  const a = cameraPose(rig, { t: 3.49, car, ground }, 8).eye, b = cameraPose(rig, { t: 3.51, car, ground }, 8).eye;
  assert.ok(Math.hypot(a[0] - b[0], a[2] - b[2]) > .1, 'moving through a key');
  const last = keys[keys.length - 1];
  assert.deepEqual(cameraPose(rig, { t: 7.5, car, ground }, 8).eye.map((v) => +v.toFixed(6)), [last.eye[0], 4.2 + last.eye[1], last.eye[2]].map((v) => +v.toFixed(6)));
  // (from end.to the target is the end framing, wherever the car is)
  const end = cameraPose(rig, { t: 7, car: { ...car, x: 0, z: 0 }, ground }, 8);
  assert.deepEqual(end.target, rig.end.target);
  // (the eye stays in the carriageway at the T: never on the north-east corner where the test camera met a pole)
  for (let t = 3; t <= 4.2; t += .05) { const e = cameraPose(rig, { t, car, ground }, 8).eye; assert.ok(!(e[0] > -4683.5 && e[2] < -870.5), 'off the corner at ' + t.toFixed(2)); }
  // (S11 fixed lenses: heights over the ground under the eye)
  const low = PRESETS['drift-coit'].angles.low, p = cameraPose(low, { t: 1, car, ground: () => 27 }, 8);
  assert.equal(p.eye[1], 27 + low.eye[1]); assert.equal(p.target[1], 27 + low.target[1]);
  for (const id of ['drift-palace', 'drift-coit']) for (const z of PRESETS[id].clearProps) assert.ok(z.length === 3 && z[2] > 0 && z[2] < 3, id);
});

test('drift-takes-2: S12, S10, S17 drifts with the stunt tune and two lenses each; the S02b race start; the spline rig', async () => {
  const { lampsAt } = await import('./start-lights.js').catch(() => ({}));
  for (const [id, scene, lenses] of [['drift-lombard', 'S12', []], ['drift-ferry', 'S10', ['low', 'crane']], ['drift-cityhall', 'S17', ['low', 'crane']]]) {
    const p = PRESETS[id];
    assert.equal(p.scene, scene); assert.equal(p.stunt, true);
    for (const n of lenses) assert.equal(p.angles[n].kind, 'fixed', id + ' ' + n);
    // the slide's corner lies within the shot at the speed asked (the drift ends before the take does)
    assert.ok(p.start.along + p.duration * p.want > p.drift.keys[0].from + 40, id);
  }
  const r = PRESETS['race-start-ferry'];
  assert.equal(r.kind, 'start'); assert.equal(r.scene, 'S02b');
  assert.ok(r.go > 3.6 && r.go < r.duration - 2, 'Go after the countdown, with 2 s after it');
  // the spline: starts on S02 air v2's last pose, rests on its last key, never jumps
  const push = r.angles.push, k = push.keys;
  assert.deepEqual(cameraPose(push, { t: 0 }).eye, k[0].eye);
  assert.deepEqual(cameraPose(push, { t: 9 }).eye, k[k.length - 1].eye);
  let prev = cameraPose(push, { t: 0 });
  for (let t = 1 / 60; t <= 8; t += 1 / 60) {
    const c = cameraPose(push, { t });
    assert.ok(Math.hypot(...c.eye.map((v, i) => v - prev.eye[i])) < .6, 'no jump at ' + t.toFixed(2));
    prev = c;
  }
  // its first steps carry on at S02's end speed (v0)
  const a = cameraPose(push, { t: 1 / 120 });
  assert.ok(near((a.eye[0] - k[0].eye[0]) * 120, push.v0[0], 1.5));
  if (lampsAt) {
    assert.deepEqual(lampsAt('grid', 50), { reds: 0, green: false });
    assert.deepEqual(lampsAt('countdown', 59), { reds: 0, green: false });
    assert.deepEqual(lampsAt('countdown', 60), { reds: 1, green: false });
    assert.deepEqual(lampsAt('countdown', 180), { reds: 3, green: false });
    assert.deepEqual(lampsAt('racing', 0), { reds: 0, green: true });
  }
  const src = fs.readFileSync(new URL('../race/index.js', import.meta.url), 'utf8');
  assert.match(src, /input\.gridReady = \(!arrival \|\| arrival\.done\) && !trailerGridHold/);
  assert.match(src, /gridHold, gridStart, launchBurn \} = \{\}\)/);
});

test('takes-4: new low lenses (S02b low, S10, S17), S12 low pans toward Coit, S02b push ends lower, the truss gantry', async () => {
  const vfov = (mm) => 2 * Math.atan(18 / (mm * 16 / 9)) * 180 / Math.PI;
  // S10 and S17: 0.5 m up, a 28 to 35 mm lens, 8 to 14 m from the corner node (S17: 11 m from the cab at its apex)
  for (const [id, corner] of [['drift-ferry', [38.4, 141.0]], ['drift-cityhall', [-2160.2, 1888.1]]]) {
    const low = PRESETS[id].angles.low;
    assert.equal(low.kind, 'fixed'); assert.equal(low.fromGround, true); assert.equal(low.eye[1], .5, id);
    assert.ok(low.fov >= vfov(35) - .1 && low.fov <= vfov(28) + .1, id + ' lens');
    const d = Math.hypot(low.eye[0] - corner[0], low.eye[2] - corner[1]);
    assert.ok(d >= 8 && d <= 14, id + ' ' + d.toFixed(1));
    assert.ok(low.target[1] > low.eye[1] + 5, id + ' tilted up');
  }
  // S02b: the low lens 0.4 m up; the push rests 6 m over the road (ground about 2.9 m)
  const r = PRESETS['race-start-ferry'];
  assert.equal(r.angles.low.eye[1], .4);
  assert.ok(r.angles.low.fov >= vfov(35) - .1 && r.angles.low.fov <= vfov(28) + .1);
  const end = r.angles.push.keys.at(-1);
  assert.ok(end.eye[1] - 2.9 > 5 && end.eye[1] - 2.9 < 7, 'push ends about 6 m up');
  // S12: the bend lens dropped; the slide starts at 166; the low lens pans with the cab a third of the way to Coit
  const l = PRESETS['drift-lombard'];
  assert.deepEqual(Object.keys(l.angles), ['low', 'chase']);
  assert.equal(l.drift.keys[0].from, 166);
  const ground = () => 53;
  const car = { x: -2130.5, y: 52.85, z: -739.3, heading: .94 };
  const p = cameraPose(l.angles.low, { t: 5, car, ground }, 8);
  assert.deepEqual(p.eye, [-2140, 56, -748]);
  const ang = (q) => Math.atan2(q[2] - p.eye[2], q[0] - p.eye[0]);
  const toCar = ang([car.x, 0, car.z]), toCoit = ang(l.angles.low.toward), mid = ang(p.target);
  assert.ok(mid < toCar && mid > toCoit, 'the lens looks between the cab and the tower');
  assert.ok(Math.abs(mid - toCar) < Math.abs(mid - toCoit), 'nearer the cab');
  // no `toward`: the watch rig looks at the subject as before
  const w = cameraPose({ kind: 'watch', eye: [0, 2, 0], subject: 'car', lookUp: 1 }, { t: 0, car: { x: 10, y: 0, z: 0, heading: 0 } });
  assert.deepEqual(w.target, [10, 1, 0]);
  // the gantry's truss: four chords, a rung round each panel end and a diagonal on each face of each panel
  const { trussMembers, TRUSS } = await import('./start-lights.js').catch(() => ({}));
  if (trussMembers) {
    const m = trussMembers([0, 0, 0], [0, 6, 0], [1, 0, 0], [0, 0, 1]);
    const n = Math.round(6 / TRUSS.panel);
    assert.equal(m.length, 4 + 4 * (n + 1) + 4 * n);
    for (const t of m) for (const q of [t.a, t.b]) { assert.ok(Math.abs(q[0]) <= TRUSS.box / 2 + 1e-9 && Math.abs(q[2]) <= TRUSS.box / 2 + 1e-9); assert.ok(q[1] >= -1e-9 && q[1] <= 6 + 1e-9); }
    assert.ok(m.every((t) => t.r <= TRUSS.chord), 'slim tubes');
  }
});
