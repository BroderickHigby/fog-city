// LC_ALL=C node --test waterfront/foot-moves/moves.spec-node.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  G, JUMP, HOLD, RIDE, airTime, blockingBoxes, carry, climbTarget, crouchTime, findGrip, holdBreaks, holdPlace, idleMove,
  jumpHeight, landing, losesFooting, movePrompt, poseFor, profileAt, startJump, takeoffSpeed, topHeightAt, toLocal, toWorld,
  vehicleMotion, vehicleTop,
} from './moves.mjs';

const near = (a, b, e = 1e-6) => Math.abs(a - b) <= e;

test('a jump reaches a real height: about 0.5 m standing, about 0.9 m at a run, under 9.81 m/s^2', () => {
  assert.ok(near(jumpHeight(0), 0.5));
  assert.ok(near(jumpHeight(6.24), 0.9));
  const v = takeoffSpeed(0);
  assert.ok(near(v * v / (2 * G), 0.5, 1e-9));
  // Air time of a real standing jump (about 0.64 s) and a running one (about 0.86 s).
  assert.ok(airTime(0) > 0.6 && airTime(0) < 0.68);
  assert.ok(airTime(6) > 0.82 && airTime(6) < 0.9);
  // The run-up matters, and the crouch before take-off is longer from a standstill.
  assert.ok(jumpHeight(3) > jumpHeight(0) && jumpHeight(6) > jumpHeight(3));
  assert.ok(crouchTime(0) > crouchTime(6) && crouchTime(6) > 0.05);
});

test('a landing bends the knees more and recovers longer after a longer fall', () => {
  const small = landing(-2), big = landing(-6);
  assert.ok(big.depth > small.depth && big.dur > small.dur);
  assert.ok(big.depth <= JUMP.landDepthMax);
  assert.ok(landing(0).depth > 0);
});

test('a jump starts with a crouch from the ground only, and each phase has a pose', () => {
  const crouch = startJump(idleMove(), 0);
  assert.equal(crouch.phase, 'crouch');
  assert.equal(startJump({ phase: 'air', t: 0 }, 0).phase, 'air');
  assert.equal(startJump({ phase: 'hold', t: 0 }, 0).phase, 'hold');
  const foot = { vy: 0 };
  assert.ok(poseFor({ ...crouch, t: crouch.dur }, foot).drop > 0.15);
  assert.ok(poseFor({ phase: 'air', t: 0, air: 1 }, { vy: 0 }).tuck > 0.8);
  assert.ok(poseFor({ phase: 'air', t: 0, air: 1 }, { vy: 4 }).tuck < poseFor({ phase: 'air', t: 0, air: 1 }, { vy: 0 }).tuck);
  const land = landing(-4);
  assert.ok(poseFor({ phase: 'land', t: land.dur * 0.2, ...land }, foot).drop > 0.9 * land.depth);
  assert.ok(poseFor({ phase: 'land', t: land.dur, ...land }, foot).drop < 1e-6);
  assert.equal(poseFor(idleMove(), foot), null);
  assert.equal(poseFor({ phase: 'hold', t: 0, feet: true }, foot).arms, 'grip');
});

test('a sedan has a bonnet, a walkable windscreen up to the roof, and a boot at believable heights', () => {
  const top = vehicleTop('sedan', 2.15, 0.9, 1.48);
  assert.ok(near(profileAt(top, 0.8), 0.84, 0.03), 'bonnet');
  assert.ok(near(profileAt(top, 2.5), 1.48), 'roof');
  assert.ok(near(profileAt(top, 4.0), 0.99, 0.02), 'boot');
  // The windscreen climbs no steeper than 1:1, so a walker walks from the bonnet to the roof.
  for (let a = 1.16; a < 1.94; a += 0.05) assert.ok(profileAt(top, a + 0.05) - profileAt(top, a) <= 0.05 + 1e-9);
  // A pickup's bed, a van's roof, a streetcar's end step.
  assert.ok(near(profileAt(vehicleTop('short-pickup', 2.29, 0.94, 1.72), 3.6), 0.9));
  assert.ok(near(profileAt(vehicleTop('service-van', 2.29, 0.95, 2.35), 3), 2.35));
  const tram = vehicleTop('streetcar', 7.685, 1.37, 3.07);
  assert.ok(near(profileAt(tram, 15.2), 0.45) && near(profileAt(tram, 7), 3.07));
});

test('heights and frames: a top under a point, local and world agree', () => {
  const pose = { x: 10, y: 2, z: -5, heading: 0.7 };
  const top = vehicleTop('sedan', 2.15, 0.9, 1.48);
  const w = toWorld(pose, 1.5, 0.2);
  const l = toLocal(pose, w.x, w.z);
  assert.ok(near(l.along, 1.5) && near(l.across, 0.2));
  assert.ok(near(topHeightAt(top, pose, w.x, w.z), 2 + profileAt(top, 0.65)));
  const off = toWorld(pose, 0, 1.2);
  assert.equal(topHeightAt(top, pose, off.x, off.z), null);
});

test('a vehicle blocks a walker on the ground whole, and only above its reach once the walker is up', () => {
  const pose = { x: 0, y: 0, z: 0, heading: 0 };
  const top = vehicleTop('sedan', 2.15, 0.9, 1.48);
  const ground = blockingBoxes(top, pose, 0, 0.5);
  assert.equal(ground.length, 1);
  assert.ok(near(ground[0].hl, 2.15, 1e-9) && near(ground[0].hw, 0.9));
  // Feet on the bonnet: the bonnet itself no longer blocks, the roof still does (until climbed).
  const bonnet = blockingBoxes(top, pose, 0.86, 0.5);
  assert.equal(bonnet.length, 1);
  assert.ok(bonnet[0].hl < 1 && bonnet[0].z > 0);
  // On the roof nothing blocks.
  assert.equal(blockingBoxes(top, pose, 1.48, 0.5).length, 0);
  // A jump whose tucked feet clear the bonnet passes over the front.
  assert.ok(blockingBoxes(top, pose, 0.6, JUMP.tuck).every(b => b.z > -2.15 + 0.6));
});

test('grips: the hands take the nearest edge in reach, and a pull-up lands on the top behind it', () => {
  const pose = { x: 0, y: 0, z: 0, heading: 0 };
  const pickup = { key: 'p', top: vehicleTop('short-pickup', 2.29, 0.94, 1.72), pose };
  // Behind the tailgate (heading 0: the rear is +z).
  const behind = findGrip([pickup], 0, 2.29 + 0.6, 0);
  assert.equal(behind?.label, 'tailgate');
  assert.equal(behind.feet, 0.55);
  assert.ok(behind.climb);
  const c = climbTarget(pickup.top, behind.along, behind.across, behind.side, behind.h);
  assert.ok(near(c.h, 0.9), 'into the bed');
  // Out of reach: nothing.
  assert.equal(findGrip([pickup], 0, 2.29 + 1.6, 0), null);
  // Beside a sedan's cabin: the roof edge, and a pull-up onto the roof.
  const sedan = { key: 's', top: vehicleTop('sedan', 2.15, 0.9, 1.48), pose };
  const beside = findGrip([sedan], -0.9 - 0.6, 0.1, 0);
  assert.equal(beside?.label, 'roof edge');
  assert.ok(near(climbTarget(sedan.top, beside.along, beside.across, beside.side, beside.h).h, 1.48));
  // A streetcar's grab bar: feet on the end step, no climbing onto the roof.
  const tram = { key: 't', top: vehicleTop('streetcar', 7.685, 1.37, 3.07), pose };
  const bar = findGrip([tram], 0, 7.685 + 0.6, 0);
  assert.equal(bar?.label, 'grab bar');
  assert.equal(bar.feet, 0.45);
  assert.equal(bar.climb, false);
});

test('a hold puts the body outside the edge facing the vehicle, feet on the step, and rides with it', () => {
  const pose = { x: 0, y: 1, z: 0, heading: 0 };
  const tram = { key: 't', top: vehicleTop('streetcar', 7.685, 1.37, 3.07), pose };
  const grip = findGrip([tram], 0, 8.3, 1);
  const p = holdPlace(grip, pose, 1);
  assert.ok(p.z > 7.685 && p.z < 8.2, 'behind the rear end');
  assert.ok(near(p.y, 1.45));
  // Facing the car: heading 0 faces -z, toward it.
  assert.ok(near(Math.cos(p.heading), 1, 1e-9));
  const moved = { x: 3, y: 1, z: -4, heading: 0.3 };
  const q = holdPlace(grip, moved, 1);
  const l = toLocal(moved, q.x, q.z);
  const l0 = toLocal(pose, p.x, p.z);
  assert.ok(near(l.along, l0.along) && near(l.across, l0.across));
});

test('riding and holding: a vehicle carries its rider; speed or a hard turn throws it off; holds break harder', () => {
  const a = { x: 0, y: 0, z: 0, heading: 0 }, b = { x: 0, y: 0, z: -0.1, heading: 0.01 };
  const c = carry(a, b, 0.5, 1, 0);
  assert.ok(near(c.heading, 0.01));
  const m = vehicleMotion(a, b, 1 / 60);
  assert.ok(near(m.speed, 6, 1e-9));
  assert.equal(losesFooting({ speed: 3, turn: 0, accel: 0 }), false);
  assert.equal(losesFooting({ speed: RIDE.slideSpeed + 0.1, turn: 0, accel: 0 }), true);
  assert.equal(losesFooting({ speed: 3, turn: RIDE.slideTurn + 0.1, accel: 0 }), true);
  assert.equal(holdBreaks({ speed: 8, turn: 0, accel: 0 }, true), null);
  assert.equal(holdBreaks({ speed: HOLD.breakSpeedFeet + 0.1, turn: 0, accel: 0 }, true), 'speed');
  assert.equal(holdBreaks({ speed: 6, turn: 0, accel: 0 }, false), 'speed');
  assert.equal(holdBreaks({ speed: 4, turn: HOLD.breakTurn + 1, accel: 0 }, true), 'swerve');
});

test('the prompt says what Space does now, and names no grab key (drive notes 2026-11-29, item 9)', () => {
  assert.deepEqual(movePrompt({ phase: 'hold', canClimb: true }), { jump: 'Space · Climb up', grab: '' });
  assert.deepEqual(movePrompt({ phase: 'hold', canClimb: false }), { jump: 'Space · Let go', grab: '' });
  assert.deepEqual(movePrompt({ phase: 'ground', grip: { label: 'tailgate' } }), { jump: '', grab: '' });
  assert.deepEqual(movePrompt({ phase: 'ground', vault: { key: 'v1' } }), { jump: 'Space · Jump on', grab: '' });
  assert.equal(movePrompt({ phase: 'ground', onTop: true }).jump, 'Space · Jump down');
  assert.deepEqual(movePrompt({ phase: 'ground' }), { jump: '', grab: '' });
});

test('every module function is deterministic: the same inputs give the same outputs', () => {
  const top = vehicleTop('cargo-van', 2.29, 0.95, 2.06);
  const pose = { x: 1, y: 0.2, z: 3, heading: 2 };
  assert.deepEqual(blockingBoxes(top, pose, 1.1, 0.5), blockingBoxes(top, pose, 1.1, 0.5));
  assert.deepEqual(findGrip([{ key: 'v', top, pose }], 1 + 2.29 * Math.sin(2) * -1.2, 3 - 2.29 * -Math.cos(2) * -1.2, 0.2), findGrip([{ key: 'v', top, pose }], 1 + 2.29 * Math.sin(2) * -1.2, 3 - 2.29 * -Math.cos(2) * -1.2, 0.2));
});
