// The hands of the robot that plays the guns. Run: node --test --test-reporter=tap scripts/qa/waterfront/playthrough/scenarios/guns.spec-node.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAim } from '../../../../../waterfront/robot-uprising/aim.js';
import { betterGun, finger, fromSeat, harmed, mark, mouseMoves, needsPack, only, scenarios, stickFor, taps, toRobot } from './guns.mjs';

const near = (a, b, by = 1e-6) => assert.ok(Math.abs(a - b) <= by, `${a} is not ${b}`);
/** The game's own sight, on a page of nothing: `send(type, event)` is what the browser would tell it. */
function sight() {
  const heard = {}, doc = { pointerLockElement: null, addEventListener: (k, f) => { heard[k] = f; }, removeEventListener() {} }, canvas = { ownerDocument: doc };
  return { ...createAim(canvas, { armed: () => true, playing: () => true }), send: (type, event) => heard[type]({ target: canvas, button: 0, movementX: 0, movementY: 0, ...event }) };
}

test('the way to a robot: right is more, up is more, and never the long way round', () => {
  const eye = [0, 1.6, 0];
  near(toRobot(eye, { yaw: 0, pitch: 0 }, { x: 0, y: .5, z: -10 }).turn, 0);
  near(toRobot(eye, { yaw: 0, pitch: 0 }, { x: 0, y: .5, z: -10 }).tilt, 0);
  near(toRobot(eye, { yaw: 0, pitch: 0 }, { x: 10, y: .5, z: -10 }).turn, Math.PI / 4);
  near(toRobot(eye, { yaw: 3, pitch: 0 }, { x: Math.sin(-3) * 5, y: .5, z: -Math.cos(-3) * 5 }).turn, 2 * Math.PI - 6);
  assert.ok(toRobot(eye, { yaw: 0, pitch: 0 }, { x: 0, y: 3, z: -10 }).tilt > 0);
});

test('from the driver\'s seat the sight turns from the car\'s own heading, also to a robot behind it', () => {
  const car = { x: 100, z: 50, heading: Math.PI / 2 };
  near(fromSeat(car, { yaw: 0, pitch: 0 }, { x: 120, z: 50 }).turn, 0);
  near(fromSeat(car, { yaw: 0, pitch: 0 }, { x: 100, z: 60 }).turn, Math.PI / 2);
  near(fromSeat(car, { yaw: Math.PI / 2, pitch: 0 }, { x: 100, z: 60 }).turn, 0);
  near(Math.abs(fromSeat(car, { yaw: 0, pitch: 0 }, { x: 90, z: 50 }).turn), Math.PI);
});

test('the mouse brings the game\'s own sight onto the robot, in moves that the game takes whole', () => {
  for (const want of [{ turn: .5, tilt: .1 }, { turn: -.7, tilt: -.2 }, { turn: .01, tilt: 0 }]) {
    const s = sight();
    let at = [640, 360];
    for (const p of mouseMoves(at, [1280, 720], want)) { s.send('pointermove', { movementX: p[0] - at[0], movementY: p[1] - at[1] }); at = p; }
    near(s.aim.yaw, want.turn, .003); near(s.aim.pitch, want.tilt, .003);
  }
  assert.deepEqual(mouseMoves([640, 360], [1280, 720], { turn: 0, tilt: 0 }), []);
});

// (issue 417, seen 2026-12-30: GitHub's machines play in a window of 480 x 300. At its edge the hand went back to the middle, and the game
// took that for a turn the other way: a robot more than 28 degrees to the side was never reached, and wave 4 took 238 s there, 26 s here)
test('in a small window, too, the hand turns the sight right round, and up and down', () => {
  for (const size of [[1280, 720], [480, 300], [480, 260], [320, 200]]) for (const want of [{ turn: 3.1, tilt: 0 }, { turn: -3.1, tilt: .3 }, { turn: 1.2, tilt: -.6 }, { turn: -.5, tilt: .7 }]) {
    const s = sight();
    let at = [size[0] / 2, size[1] / 2], looks = 0;
    const left = () => ({ turn: want.turn - s.aim.yaw, tilt: want.tilt - s.aim.pitch });
    for (; looks < 12 && Math.hypot(left().turn, left().tilt) > .004; looks++) {
      const was = Math.hypot(left().turn, left().tilt);
      for (const p of mouseMoves(at, size, left())) {
        assert.ok(p[0] >= 10 && p[0] <= size[0] - 10 && p[1] >= 10 && p[1] <= size[1] - 10, `${p} is not in a window of ${size}`);
        s.send('pointermove', { movementX: p[0] - at[0], movementY: p[1] - at[1] }); at = p;
      }
      assert.ok(Math.hypot(left().turn, left().tilt) < was, `a look at ${JSON.stringify(want)} in ${size} brought nothing: ${JSON.stringify(left())} left`);
    }
    // (a look is a picture, a tenth of a second: half a turn in half a second)
    assert.ok(looks <= 5, `${looks} looks for ${JSON.stringify(want)} in a window of ${size}`);
  }
});

test('the right stick brings the game\'s own sight onto the robot in the time that it is held', () => {
  for (const turn of [.05, .2, -.3]) {
    const s = sight(), x = stickFor(turn, .12);
    for (let k = 0; k < 12; k++) s.step(.01, { axes: [0, 0, x, 0] });
    near(s.aim.yaw, turn, .02);
  }
  assert.equal(stickFor(0, .12), 0);
  assert.equal(stickFor(9, .12), 1);
});

test('the finger lets go after each robot, and when nothing fires any more', () => {
  const look = { t: 5, onFoot: false, ready: 4, target: null, broken: 1, shots: 6 };
  assert.equal(finger(look, null), true);
  assert.equal(finger(look, { press: true, broken: 1, shots: 5, since: 4 }), true);
  assert.equal(finger(look, { press: true, broken: 0, shots: 5, since: 4.9 }), false, 'a robot broke: a new press for the next one');
  assert.equal(finger(look, { press: false, broken: 1, shots: 6, since: 4.9 }), true);
  assert.equal(finger(look, { press: true, broken: 1, shots: 6, since: 4.5 }), true, 'between two shots of a slow gun');
  assert.equal(finger(look, { press: true, broken: 1, shots: 6, since: 3.9 }), false, 'held for a second, and no shot');
  assert.equal(finger({ ...look, ready: 0 }, null), false);
  assert.equal(finger({ ...look, onFoot: true }, null), false, 'on foot the sight must stand on a robot first');
});

test('the robot stays with one target until another is much nearer', () => {
  const near = [{ id: 'a', metres: 4 }, { id: 'b', metres: 6 }, { id: 'c', metres: 9 }];
  assert.equal(mark(near, 'b').id, 'b');
  assert.equal(mark(near, 'c').id, 'a');
  assert.equal(mark(near, 'gone').id, 'a');
  assert.equal(mark([], 'a'), null);
});

test('one scenario for the keys and the mouse, one for the controller', () => {
  assert.deepEqual(scenarios.map((x) => x.id), ['guns-keys', 'guns-pad']);
});

test('harm counts from the first look on: a robot an earlier shot broke is not harmed again, a neighbor that loses anything is', () => {
  const r = (id, hp, phase = 'hunt') => ({ id, hp, phase }), before = [r(573, 2.4), r(574, 2.4), r(575, 1.6, 'down'), r(42, 2.4, 'down')];
  assert.deepEqual(harmed(before, [r(573, 0, 'down'), r(574, 2.4, 'stagger'), r(575, 1.6, 'down'), r(42, 2.4, 'down')], 2.4), [573]);
  assert.deepEqual(harmed(before, [r(573, 0, 'down'), r(574, 1.6, 'stagger'), r(575, 1.6, 'down')], 2.4), [573, 574]);
  // (hurt before and hurt again; somebody of the street who turns out to be a robot, whole as they are; one that came in later)
  assert.deepEqual(harmed([r(1, 1.6), r(2, 2.4)], [r(1, .8), r(2, 2.4, 'down'), r(3, 1.6), r(4, 2.4)], 2.4), [1, 2, 3]);
});

test('a careful hand stays with its robot while it stands, also when another one comes much nearer', () => {
  const near = [{ id: 2, metres: 4 }, { id: 1, metres: 16 }];
  assert.equal(only(near, 1).id, 1); assert.equal(mark(near, 1).id, 2); assert.equal(only(near, 9).id, 2); assert.equal(only([], 1), null);
  // (it shoots at that robot alone, and sees one shot land before the next)
  assert.ok(taps({ target: 1, t: 8 }, 1, -9)); assert.ok(!taps({ target: 2, t: 8 }, 1, -9)); assert.ok(!taps({ target: 1, t: 8 }, 1, 7.9)); assert.ok(taps({ target: 1, t: 8 }, 1, 7.8)); assert.ok(!taps({ target: undefined, t: 8 }, undefined, -9));
});

test('with an empty battery he takes the shotgun, and the ray gun again when it is half full', () => {
  const v = (gun, charge, o) => ({ gun, charge, reloading: false, ...o });
  assert.equal(betterGun(v('ray', 1)), null);
  assert.equal(betterGun(v('ray', .2)), null);
  assert.equal(betterGun(v('ray', .02))?.id, 'shotgun');
  assert.equal(betterGun(v('shotgun', .02)), null); // (a second later: he does not change to and fro)
  assert.equal(betterGun(v('shotgun', .3)), null);
  assert.equal(betterGun(v('shotgun', .55))?.id, 'ray');
  assert.equal(betterGun(v('pistol', .02)), null); // (a gun that somebody chose stays)
  assert.equal(betterGun(v(null, .02)), null);
});

test('with limited ammo he takes the next gun that has a shot left, goes for a blue pack when none has, and takes the ray gun again after it', () => {
  const v = (gun, charge, left, spare, pause = false) => ({ gun, charge, pause, ammo: { left, spare } });
  assert.equal(betterGun(v('ray', .05, 4, 0))?.id, 'shotgun');
  assert.equal(betterGun(v('shotgun', .05, 2, 0)), null);
  assert.equal(betterGun(v('shotgun', .05, 0, 6)), null); // (a magazine goes in)
  assert.equal(betterGun(v('shotgun', .05, 0, 0))?.id, 'pistol');
  assert.equal(betterGun(v('pistol', .05, 0, 0)), null);
  assert.equal(betterGun(v('pistol', 1, 12, 36))?.id, 'ray');
  assert.equal(needsPack(v('pistol', .05, 0, 0)), true);
  assert.equal(needsPack(v('shotgun', .05, 0, 0)), false); // (the pistol first)
  assert.equal(needsPack(v('ray', .3, 9, 18)), false);
  assert.equal(needsPack(v('ray', .3, 9, 18, true)), true); // (in the pause he fills up)
  assert.equal(needsPack(v('ray', .9, 9, 72, true)), false);
  assert.equal(needsPack({ gun: 'shotgun', charge: .02, pause: true }), false); // (a game without limited ammo)
});
