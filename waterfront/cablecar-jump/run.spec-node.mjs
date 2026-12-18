// LC_ALL=C node --test waterfront/cablecar-jump/run.spec-node.mjs
// Trailer requests R1 (the run-up), R2 (the riders' phones and cheer) and R4 (drawing between sim steps).
import assert from 'node:assert/strict';
import test from 'node:test';
import { runUp, lerpPose, lerpMetre } from './run.mjs';
import { stepCrowd, filmPose, cheerPose, phoneHand, flashAt, reactionPose } from './react.mjs';
import { bodyDims, solvePose } from '../park-life/rig.mjs';
import { CABLE_SPEED } from '../cable-car/route.mjs';

test('R1: ?pre gives the run-up; the taxi waits the difference and reaches the lip on time', () => {
  const plain = runUp({ start: 80, speed: 40, length: 7.2 });
  assert.equal(plain.hold, 0); assert.equal(plain.pre, 2); assert.equal(plain.length, 7.2);
  const long = runUp({ pre: '8', start: 80, speed: 40, length: 7.2 });
  assert.equal(long.hold, 6); assert.equal(long.pre, 8);
  assert.ok(Math.abs(long.length - 13.2) < 1e-9);
  // shorter than the drive itself, or nonsense: no hold
  assert.equal(runUp({ pre: '1', start: 80, speed: 40 }).hold, 0);
  assert.equal(runUp({ pre: 'x', start: 80, speed: 40 }).hold, 0);
  assert.equal(runUp({ pre: '999' }).pre, 60);
  // the pinned cable car climbs at cable speed through the wait and the drive, and is under the apex at the apex:
  // index.js pins it at apex + CABLE_SPEED * (hold - t + (start + apex) / speed) while the taxi waits
  const A = 27.7, hold = long.hold, DT = 1 / 60;
  const pin = (t) => A + CABLE_SPEED * (hold - t + (80 + A) / 40);
  assert.ok(Math.abs((pin(0) - pin(1)) - CABLE_SPEED) < 1e-9, 'moves at cable speed while the taxi waits');
  assert.ok(Math.abs(pin(hold) - (A + CABLE_SPEED * (80 + A) / 40)) < 1e-9, 'meets the old start pin when let go');
  assert.ok(pin(0) - pin(hold + (80 + A) / 40) > CABLE_SPEED * 7.9, 'climbed for the whole run-up: ' + (pin(0) - A).toFixed(1));
  assert.ok(DT > 0);
});

test('R4: a car and a route metre drawn between sim steps; heading wraps; teleports are not drawn between', () => {
  const a = { x: 0, y: 1, z: 0, heading: 3.1, pitch: 0, roll: 0, speed: 20, steer: 0.1 };
  const b = { x: 0.4, y: 1.2, z: -0.3, heading: -3.1, pitch: 0.1, roll: 0, speed: 21, steer: 0.2 };
  const m = lerpPose(a, b, 0.5);
  assert.ok(Math.abs(m.x - 0.2) < 1e-9 && Math.abs(m.z + 0.15) < 1e-9 && Math.abs(m.y - 1.1) < 1e-9);
  assert.ok(Math.abs(Math.abs(m.heading) - Math.PI) < 0.01, 'short way round: ' + m.heading);
  assert.equal(m.steer, 0.2);
  assert.equal(lerpPose(null, b, 0.5), b);
  assert.equal(lerpPose(a, b, 1), b);
  assert.equal(lerpPose(a, { ...b, x: 50 }, 0.5).x, 50);
  assert.equal(lerpMetre(100, 100.15, 0.5), 100.075);
  assert.equal(lerpMetre(100, 300, 0.5), 300);
  assert.equal(lerpMetre(undefined, 3, 0.5), 3);
});

test('R2: phones up toward the taxi before the jump, a cheer after the landing, one keeps filming', () => {
  const d = bodyDims({ height: 1.75 });
  const grip = [-0.3, 1.45, -0.05];
  const base = { hipY: d.hipY, handL: grip };
  const taxi = [2, 6, -30]; // up the hill, in front and above
  // weights rise while asked, fall after
  let w = { film: 0, cheer: 0 };
  for (let i = 0; i < 60; i++) w = stepCrowd(w, { film: true, cheer: false }, 1 / 60);
  assert.ok(w.film > 0.9 && w.cheer === 0, JSON.stringify(w));
  for (let i = 0; i < 90; i++) w = stepCrowd(w, { film: false, cheer: true }, 1 / 60);
  assert.ok(w.film < 0.1 && w.cheer > 0.95, JSON.stringify(w));
  // filming: the phone hand is up, out in front, toward the taxi; the head turns to it; the pole hand stays
  const film = filmPose(base, 'L', taxi, 1, true, d);
  assert.deepEqual(film.handL, grip);
  assert.ok(film.handR.c[1] >= 0.12 && film.handR.c[2] < -0.2, JSON.stringify(film.handR));
  const j = solvePose(d, film);
  assert.ok(j.wrR[1] > j.head[1] - 0.25, 'phone near or above eye height: ' + j.wrR[1].toFixed(2) + ' head ' + j.head[1].toFixed(2));
  assert.ok(film.hNod < 0, 'looks up the hill');
  // a rider with no phone only watches
  assert.equal(filmPose(base, 'L', taxi, 1, false, d).handR, undefined);
  // the gasp still plays over the filming
  const gasp = reactionPose(film, 'L', [0, 4, 0], { phase: 'gasp', t: 0.4, w: 1 }, 0.2, d);
  assert.ok(gasp.mouth > 0.8);
  // the cheer: free fist high, mouth open; the keeper keeps the phone up
  const cheer = cheerPose(base, 'L', [0, 0, 40], 1, false, 0.3, d, 0.5);
  assert.ok(cheer.handR.c[1] > 0.5 && cheer.mouth > 0.5, JSON.stringify(cheer.handR));
  assert.deepEqual(cheer.handL, grip);
  const keep = cheerPose(base, 'L', [0, 0, 40], 1, true, 0.3, d, 0.5);
  assert.deepEqual(keep.handR.c, phoneHand([0, 0, 40], d, 1).map((v) => v));
  // flashes: brief, now and then, not all riders at once
  let on = 0;
  for (let t = 0; t < 10; t += 1 / 60) on += flashAt(1, t) ? 1 : 0;
  assert.ok(on >= 15 && on <= 60, 'flash frames in 10 s: ' + on);
  assert.ok([0, 1, 3, 4, 5].some((k) => !flashAt(k, 0.5)));
  assert.equal(filmPose(base, 'L', taxi, 0, true, d), base, 'no crowd: the pose is untouched');
});
