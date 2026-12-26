// The touch player's pure parts (touch-core.mjs): the sticks it pushes for a driving input, and the thumb rules.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { steerStick, driveStick, walkStick, stickPixels, fingersFor, wantKey, layoutProblems } from './touch-core.mjs';
import { thumbTravel, thumbWalk, touchDrivingInput } from '../../../../waterfront/touch-driving.mjs';

test('the steering stick gives the wheel the bot wants, at any speed', () => {
  for (const speed of [0, 5, 12, 30]) for (const want of [-1, -.6, -.2, 0, .1, .45, 1]) {
    const t = steerStick(want, speed);
    // (touch-driving.mjs: the wheel's target for a stick at t)
    const road = Math.min(Math.abs(speed) / 16, 1), target = t * (1 - .58 * road * (1 - Math.abs(t)));
    assert.ok(Math.abs(target - want) < 1e-9, `speed ${speed}, want ${want}: target ${target}`);
  }
});

test('the thumb travel in pixels gives the stick value back (thumbTravel)', () => {
  for (const size of [96, 140, 220]) for (const v of [-1, -.5, -.07, 0, .3, 1]) {
    assert.ok(Math.abs(thumbTravel(stickPixels(v, size), size) - v) < .02, `size ${size}, value ${v}`);
  }
});

test('the drive stick: gas up, brake down while rolling, Drift at a standstill, reverse down', () => {
  assert.equal(driveStick({ throttle: 1 }, 5).drive, 1);
  assert.equal(driveStick({ throttle: 0 }, 5).drive, 0);
  assert.ok(driveStick({ throttle: .3 }, 5).drive > 0);
  assert.ok(driveStick({ brake: 1 }, 8).drive < 0);
  assert.deepEqual(driveStick({ brake: 1 }, 0), { drive: 0, buttons: ['drift'] });
  assert.deepEqual(driveStick({ brake: 1 }, 0, { race: true, tune: true }), { drive: 0, buttons: [] });
  assert.ok(driveStick({ reverse: .7 }, 0).drive <= -.7);
  // (the race's auto gas: no thumb for the gas, a pull to brake)
  assert.equal(driveStick({ throttle: 1 }, 20, { race: true }).drive, 0);
  assert.ok(driveStick({ brake: 1 }, 20, { race: true }).drive < 0);
  assert.deepEqual(driveStick({ foot: true, forward: 1 }, 0), { drive: 0, buttons: [] });
  // (a race's Rocket button: the right thumb leaves Boost for it, and never the brake)
  assert.deepEqual(driveStick({ throttle: 1, rocket: true, boost: true }, 20, { race: true, tune: true }), { drive: 0, buttons: ['rocket'] });
  // (on the street Boost is the gas as well: the right thumb goes from the stick to the button)
  assert.deepEqual(driveStick({ throttle: 1, boost: true }, 20), { drive: 0, buttons: ['shift'] });
  assert.deepEqual(driveStick({ throttle: 1, brake: 1, boost: true }, 20), { drive: -1, buttons: [] });
  assert.deepEqual(driveStick({ brake: 1, rocket: true }, 20, { race: true, tune: true }).buttons, []);
});

test('on foot the left stick walks and turns as the bot asked, with one thumb', () => {
  const pad = { x: 20, y: 280, width: 150, height: 72 }, rects = { steer: pad, drive: { x: 600, y: 280, width: 72, height: 150 }, buttons: {} };
  for (const forward of [-1, 0, .2, 1]) for (const steer of [-1, -.3, 0, .08, .6, 1]) {
    const f = fingersFor({ foot: true, steer, forward }, rects), across = (f.steer.x - f.steer.land.x), up = f.steer.land.y - f.steer.y;
    // (what the game makes of that finger: thumbTravel for each way, then thumbWalk)
    const got = thumbWalk(thumbTravel(across, pad.width), thumbTravel(up, pad.height));
    assert.ok(Math.abs(got.steer - steer) < .04 && Math.abs(got.throttle - forward) < .04, `steer ${steer}, forward ${forward}: ${JSON.stringify(got)}`);
    assert.deepEqual(Object.keys(f), ['steer']);
  }
  // (a step back or a slow walk is another touch)
  assert.notEqual(wantKey({ foot: true, steer: 0, forward: 1 }, 0), wantKey({ foot: true, steer: 0, forward: .2 }, 0));
});

test('the touch input the game makes from those sticks drives as the bot asked', () => {
  const pedals = new Set();
  // gas: the game's touch input gives throttle and no brake
  let input = { steer: 0, throttle: 0 };
  for (let k = 0; k < 60; k++) input = touchDrivingInput(input, 0, pedals, 5, 1 / 60, false, false, driveStick({ throttle: 1 }, 5).drive);
  assert.ok(input.throttle > .3 && input.brake === 0);
  // a pull while rolling brakes
  input = touchDrivingInput(input, 0, pedals, 8, 1 / 60, false, false, driveStick({ brake: 1 }, 8).drive);
  assert.ok(input.brake > .5 && input.throttle === 0);
  // Drift held at a standstill is the hand brake
  input = touchDrivingInput(input, 0, new Set(driveStick({ brake: 1 }, 0).buttons), 0, 1 / 60, false, false, 0);
  assert.equal(input.handbrake, true);
});

test('fingers land at the middle of each stick and move by the value', () => {
  const rects = { steer: { x: 20, y: 200, width: 150, height: 150 }, drive: { x: 600, y: 200, width: 150, height: 150 }, buttons: { drift: { x: 500, y: 300, width: 60, height: 50 } } };
  const f = fingersFor({ steer: .5, throttle: 1 }, rects, { speed: 0 });
  assert.deepEqual(f.steer.land, { x: 95, y: 275 });
  assert.ok(f.steer.x > 95 && f.steer.y === 275);
  assert.ok(f.drive.y < 275 && f.drive.x === 675);
  assert.equal(f['key:drift'], undefined);
  const stop = fingersFor({ steer: 0, brake: 1 }, rects, { speed: 0 });
  assert.deepEqual(stop['key:drift'], { x: 530, y: 325 });
  assert.equal(stop.drive.y, 275);
  assert.deepEqual(fingersFor(null, rects), {});
});

test('a want key changes only when the touches must change', () => {
  assert.equal(wantKey({ steer: .101, throttle: 1 }, 5), wantKey({ steer: .102, throttle: 1 }, 5));
  assert.notEqual(wantKey({ steer: .1, throttle: 1 }, 5), wantKey({ steer: .3, throttle: 1 }, 5));
  assert.notEqual(wantKey({ brake: 1 }, 5), wantKey({ brake: 1 }, 0));
});

test('layout rules: off the screen, outside the safe area, small, covered, overlapping, cut text', () => {
  const vp = { width: 844, height: 390 }, safe = { top: 0, right: 47, bottom: 21, left: 47 };
  const ok = { label: 'ok', rect: { x: 100, y: 100, width: 60, height: 60 }, hit: true };
  assert.deepEqual(layoutProblems([ok], vp, safe), []);
  const rules = (c) => layoutProblems([c], vp, safe).map((p) => p.rule);
  assert.deepEqual(rules({ label: 'a', rect: { x: 900, y: 10, width: 50, height: 50 }, hit: null }), ['off-screen']);
  assert.deepEqual(rules({ label: 'a', rect: { x: 10, y: 10, width: 50, height: 50 }, hit: true }), ['outside-safe-area']);
  assert.deepEqual(rules({ label: 'a', rect: { x: 100, y: 10, width: 40, height: 50 }, hit: true }), ['too-small']);
  // (a small sign with a larger area round it that presses it)
  assert.deepEqual(rules({ label: 'a', rect: { x: 100, y: 10, width: 30, height: 12 }, tap: { width: 54, height: 44 }, hit: true }), []);
  assert.deepEqual(rules({ label: 'a', rect: { x: 100, y: 10, width: 30, height: 12 }, tap: { width: 54, height: 30 }, hit: true }), ['too-small']);
  assert.deepEqual(rules({ label: 'a', rect: { x: 100, y: 10, width: 50, height: 50 }, hit: false, cover: '#x' }), ['covered']);
  assert.deepEqual(rules({ label: 'a', rect: { x: 100, y: 10, width: 50, height: 50 }, hit: true, cut: 'text spills' }), ['text-cut']);
  const both = layoutProblems([ok, { label: 'b', rect: { x: 150, y: 150, width: 60, height: 60 }, hit: true }], vp, safe);
  assert.deepEqual(both.map((p) => p.rule), ['overlap']);
  // (a gap of a pixel is not an overlap)
  assert.deepEqual(layoutProblems([ok, { label: 'c', rect: { x: 161, y: 100, width: 60, height: 60 }, hit: true }], vp, safe), []);
});
