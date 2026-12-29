// The control hints (hints.mjs): when "Hold RB to drift" and "Hold LT to back up" show, and when they go.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HINTS, cornerSpeed, createHints, hintText, nextCorner, onRouteAt, stepHints } from './hints.mjs';

const DT = 1 / 60;
const car = (o = {}) => ({ x: 0, z: 0, speed: 0, yawRate: 0, grounded: true, sinceContact: 999, ...o });
/** Run `seconds` of ticks of `s` (a function of the tick's index, or a fixed state) and return the last result and every shown kind. */
function run(h, seconds, s) {
  let r = { h, show: null, used: null };
  const seen = [], used = [];
  for (let k = 0; k < Math.round(seconds / DT); k++) {
    r = stepHints(r.h, { driving: true, dt: DT, ...(typeof s === 'function' ? s(k) : s) });
    seen.push(r.show);
    if (r.used) used.push(r.used);
  }
  return { ...r, seen, used };
}
// (full lock at 60 mph: the car corners at about 2.5 g, as measured in the release build on 2026-12-29)
const FAST_FULL_LOCK = { car: car({ speed: 26.8, yawRate: .9 }), steer: 1, throttle: 1, brake: 0, drifting: false };
const PUSHED_AT_WALL = { car: car({ speed: .2, sinceContact: 0 }), steer: 0, throttle: 1, brake: 0, drifting: false };

test('the button is named for what the player holds: RB on a controller, Space on the keys, Drift on a touch screen', () => {
  assert.deepEqual(hintText('drift', 'pad'), { verb: 'Hold', key: 'RB', words: 'to drift' });
  assert.deepEqual(hintText('drift', 'keys'), { verb: 'Hold', key: 'Space', words: 'to drift' });
  assert.deepEqual(hintText('drift', 'touch'), { verb: 'Hold', key: 'Drift', words: 'to drift' });
  assert.deepEqual(hintText('reverse', 'pad'), { verb: 'Hold', key: 'LT', words: 'to back up' });
  assert.deepEqual(hintText('reverse', 'keys'), { verb: 'Hold', key: 'S', words: 'to back up' });
  assert.deepEqual(hintText('reverse', 'touch'), { verb: 'Pull down to', key: null, words: 'back up' });
});

test('full lock held at 60 mph shows the drift hint within half a second, and pressing drift takes it away', () => {
  const a = run(createHints(), .5, FAST_FULL_LOCK);
  assert.equal(a.show, 'drift');
  const b = run(a.h, .1, { ...FAST_FULL_LOCK, drifting: true });
  assert.equal(b.show, null);
  assert.deepEqual(b.used, ['drift']);
  // (the player knows it now: it does not come back at the next corner at once)
  assert.equal(run(b.h, 5, FAST_FULL_LOCK).seen.includes('drift'), false);
  assert.equal(run(b.h, HINTS.afterUse + 1, FAST_FULL_LOCK).show, 'drift');
});

test('no drift hint at town speed, with a gentle steer, while drifting, or with the steering at its end against a wall', () => {
  assert.equal(run(createHints(), 2, { ...FAST_FULL_LOCK, car: car({ speed: 11, yawRate: 1.8 }) }).seen.includes('drift'), false); // 25 mph
  assert.equal(run(createHints(), 2, { ...FAST_FULL_LOCK, steer: .5 }).seen.includes('drift'), false);
  assert.equal(run(createHints(), 2, { ...FAST_FULL_LOCK, drifting: true }).seen.includes('drift'), false);
  assert.equal(run(createHints(), 2, { ...FAST_FULL_LOCK, car: car({ speed: 26.8, yawRate: 0 }) }).seen.includes('drift'), false);
});

test('a square corner close ahead on the route at 50 mph shows the drift hint before the player steers', () => {
  const s = { car: car({ speed: 22.4 }), steer: 0, throttle: 1, brake: 0, drifting: false, corner: { metres: 40, angle: Math.PI / 2 }, onRoute: true };
  assert.equal(run(createHints(), .3, s).show, 'drift');
  // (not off the route, not far away, not slow enough to take it)
  assert.equal(run(createHints(), 1, { ...s, onRoute: false }).seen.includes('drift'), false);
  assert.equal(run(createHints(), 1, { ...s, corner: { metres: 200, angle: Math.PI / 2 } }).seen.includes('drift'), false);
  assert.equal(run(createHints(), 1, { ...s, car: car({ speed: 14 }) }).seen.includes('drift'), false);
  // (a gentle bend at 40 mph is taken without a drift)
  assert.equal(run(createHints(), 1, { ...s, car: car({ speed: 17.9 }), corner: { metres: 30, angle: .9 } }).seen.includes('drift'), false);
});

test('a corner takes about 35 mph square and about 50 mph as a gentle bend', () => {
  assert.ok(Math.abs(cornerSpeed(Math.PI / 2) * 2.237 - 33) < 3);
  assert.ok(Math.abs(cornerSpeed(.9) * 2.237 - 47) < 4);
});

test('the drift hint stays a little after the corner, then goes, and does not flicker', () => {
  const a = run(createHints(), .6, FAST_FULL_LOCK);
  const b = run(a.h, 3, { ...FAST_FULL_LOCK, steer: 0, car: car({ speed: 26.8 }) });
  const up = b.seen.filter((k) => k === 'drift').length * DT;
  assert.ok(up >= HINTS.linger - .05 && up <= HINTS.linger + .7, `up ${up}`);
  assert.equal(b.show, null);
  // (once gone it stays gone though the steer comes back for a moment)
  const c = run(b.h, .5, FAST_FULL_LOCK);
  assert.equal(c.seen.includes('drift'), false);
});

test('gas held against a wall for a second shows "back up"; backing up takes it away', () => {
  const a = run(createHints(), 1, PUSHED_AT_WALL);
  assert.equal(a.show, 'reverse');
  assert.ok(a.seen.indexOf('reverse') * DT >= HINTS.reverse.after - .02);
  const b = run(a.h, .5, (k) => ({ car: car({ speed: -Math.min(2, k * .2), sinceContact: 40 }), steer: 0, throttle: 0, brake: 1, drifting: false }));
  assert.equal(b.show, null);
  assert.deepEqual(b.used, ['reverse']);
});

test('a car at rest against a wall stops reporting contacts, and "back up" still shows', () => {
  // (seen in the release build on 2026-12-29: nose to a wall on the keys, speed 0, the last contact 22 to 300 ticks old)
  const a = run(createHints(), 1.5, (k) => ({ ...PUSHED_AT_WALL, car: car({ speed: 0, sinceContact: k }) }));
  assert.equal(a.show, 'reverse');
});

test('no "back up" for a car that waits at a light, drives on, or creeps along a wall', () => {
  assert.equal(run(createHints(), 3, { ...PUSHED_AT_WALL, throttle: 0, brake: 1 }).seen.includes('reverse'), false);
  assert.equal(run(createHints(), 3, { ...PUSHED_AT_WALL, car: car({ speed: .2 }) }).seen.includes('reverse'), false); // (touches nothing)
  assert.equal(run(createHints(), 3, (k) => ({ ...PUSHED_AT_WALL, car: car({ speed: .8, z: -k * .02, sinceContact: 0 }) })).seen.includes('reverse'), false);
});

test('letting go of the gas puts the "back up" hint away', () => {
  const a = run(createHints(), 1, PUSHED_AT_WALL);
  const b = run(a.h, HINTS.linger + .2, { ...PUSHED_AT_WALL, throttle: 0 });
  assert.equal(b.show, null);
  assert.deepEqual(b.used, []);
});

test('nothing shows while the player does not drive by hand, and a shown hint goes at once', () => {
  assert.equal(run(createHints(), 2, { ...FAST_FULL_LOCK, driving: false }).seen.some(Boolean), false);
  const a = run(createHints(), .6, FAST_FULL_LOCK);
  assert.equal(stepHints(a.h, { ...FAST_FULL_LOCK, driving: false, dt: DT }).show, null);
  assert.equal(run(a.h, HINTS.air + .05, { ...FAST_FULL_LOCK, car: car({ speed: 26.8, yawRate: .9, grounded: false }) }).show, null);
});

test('the next corner past the car, and whether the car is on the route', () => {
  const turns = [{ s: 100, angle: 1.5 }, { s: 300, angle: -1.4 }];
  assert.deepEqual(nextCorner(turns, 50), { metres: 50, angle: 1.5 });
  assert.deepEqual(nextCorner(turns, 100), { metres: 200, angle: -1.4 });
  assert.equal(nextCorner(turns, 400), null);
  const route = { at: () => ({ heading: 0 }), lane: () => 1.8 };
  assert.equal(onRouteAt(route, { s: 10, d: 2 }, .1), true);
  assert.equal(onRouteAt(route, { s: 10, d: 9 }, 0), false);
  assert.equal(onRouteAt(route, { s: 10, d: 2 }, Math.PI), false);
});

test('in a drift zone "Hold RB and steer to drift" shows from the start, goes while drifting, and comes back after a while', () => {
  const zone = { car: car({ speed: 12 }), steer: 0, throttle: 1, brake: 0, drifting: false, teach: 'drift' };
  assert.deepEqual(hintText('drift-how', 'pad'), { verb: 'Hold', key: 'RB', words: 'and steer to drift' });
  const a = run(createHints(), .1, zone);
  assert.equal(a.show, 'drift-how');
  const b = run(a.h, .5, { ...zone, drifting: true });
  assert.equal(b.show, null);
  assert.deepEqual(b.used, ['drift']);
  const c = run(b.h, HINTS.teachIdle - .2, zone);
  assert.equal(c.seen.includes('drift-how'), false);
  assert.equal(run(c.h, .4, zone).show, 'drift-how');
  // (the other drift hint stays away there; "back up" still comes when the car is stuck)
  assert.equal(run(createHints(), 2, { ...FAST_FULL_LOCK, teach: 'drift' }).seen.includes('drift'), false);
  assert.equal(run(createHints(), 1, { ...PUSHED_AT_WALL, teach: 'drift' }).show, 'reverse');
  // (out of the zone it goes)
  assert.equal(run(a.h, .1, { ...zone, teach: null }).show, null);
});

test('a hint stays up while a wheel leaves the ground over a kerb for a moment, and goes in a real flight', () => {
  const a = run(createHints(), .6, FAST_FULL_LOCK);
  const air = { ...FAST_FULL_LOCK, car: car({ speed: 26.8, yawRate: .9, grounded: false }) };
  assert.equal(run(a.h, .2, air).show, 'drift');
  assert.equal(run(a.h, .2, air).seen.every((k) => k === 'drift'), true);
  assert.equal(run(a.h, HINTS.air + .1, air).show, null);
  // (and pressing drift right after the bump still counts as done)
  const b = run(run(a.h, .1, air).h, .1, { ...FAST_FULL_LOCK, drifting: true });
  assert.deepEqual(b.used, ['drift']);
});

test('a drift pressed in the air over a kerb puts the hint away and waits, as on the ground', () => {
  const a = run(createHints(), .6, FAST_FULL_LOCK);
  const air = { ...FAST_FULL_LOCK, drifting: true, car: car({ speed: 26.8, yawRate: .9, grounded: false }) };
  const b = run(a.h, .1, air);
  assert.equal(b.show, null);
  assert.deepEqual(b.used, ['drift']);
  assert.ok(b.h.wait.drift > HINTS.again);
});

test('no drift hint right after a drift the player did unasked', () => {
  const a = run(createHints(), 1, { ...FAST_FULL_LOCK, drifting: true });
  assert.equal(run(a.h, 1, FAST_FULL_LOCK).seen.includes('drift'), false);
});

test('a drift zone that begins while "Hold RB to drift" is up shows its own hint', () => {
  const a = run(createHints(), .6, FAST_FULL_LOCK);
  assert.equal(a.show, 'drift');
  assert.equal(run(a.h, .1, { ...FAST_FULL_LOCK, teach: 'drift' }).show, 'drift-how');
});

test('a drift done unasked in the air over a kerb also keeps the drift hint away', () => {
  const air = { ...FAST_FULL_LOCK, drifting: true, car: car({ speed: 26.8, yawRate: .9, grounded: false }) };
  const a = run(createHints(), .1, air);
  assert.equal(run(a.h, 1, FAST_FULL_LOCK).seen.includes('drift'), false);
});
