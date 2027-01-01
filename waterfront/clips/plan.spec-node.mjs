// LC_ALL=C node --test waterfront/clips/plan.spec-node.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { CLIP, clipFile, clipLabel, createPace, createPlan, crop, keepClip } from './plan.mjs';

/** A ride at 60 frames a second: [seconds, phase, m left at its start, m/s]. A clip runs 30 s. Returns [why, at s]. */
function ride(legs, { id = () => 'r1' } = {}) {
  const plan = createPlan(), out = [];
  let t = 0, until = -1;
  for (const [seconds, phase, from = 0, speed = 20] of legs) for (let k = 0; k < seconds * 60; k++) {
    const why = plan.step({ dt: 1 / 60, ride: id(t), phase, left: Math.max(0, from - speed * k / 60), speed, recording: t < until });
    if (why) { assert.ok(t >= until, 'never two at once'); out.push([why, Math.round(t)]); until = t + CLIP.seconds; }
    t += 1 / 60;
  }
  return out;
}

test('a race: its first half minute and its finish', () => {
  assert.deepEqual(ride([[5, 'countdown'], [100, 'racing', 2000, 20]]), [['start', 5], ['finish', 83]]);
});
test('a short race: the finish clip waits for the first one, or stays out', () => {
  assert.deepEqual(ride([[45, 'racing', 900, 20]]), [['start', 0], ['finish', 30]]);
});
test('free riding: after a minute, then every five', () => assert.deepEqual(ride([[700, 'idle']]), [['ride', 60], ['ride', 360], ['ride', 660]]));
test('no ride, no clip; at most eight a ride, and a new ride has its own', () => {
  assert.deepEqual(ride([[400, 'idle'], [100, 'racing', 2000]], { id: () => null }), []);
  assert.equal(ride([[4000, 'idle']]).length, CLIP.perRide);
  assert.equal(ride([[3000, 'idle'], [100, 'idle']], { id: (t) => (t < 3000 ? 'a' : 'b') }).length, CLIP.perRide + 1);
});
const run = (p, dt, s, rec) => { for (let t = 0; t < s; t += dt) p.frame(dt, rec); };
test('the frame rate goes first', () => {
  const p = createPace();
  assert.equal(p.ready(), false, 'nothing is known yet');
  run(p, 1 / 60, 5, false);
  assert.equal(p.ready(), true);
  for (let k = 0; k < 2; k++) { assert.equal(p.ready(), true); p.begin(); run(p, 1 / 45, 4, true); assert.equal(p.slow(), true); }
  assert.equal(p.off(), true);
  assert.equal(p.ready(), false);
  const slow = createPace();
  run(slow, 1 / 30, 5, false);
  assert.equal(slow.ready(), false, 'a slow game is not filmed');
});
test('a hitch, a denser street at 75 frames a second, or one bad clip does not end the filming', () => {
  const p = createPace();
  run(p, 1 / 110, 5, false);
  p.begin(); run(p, 1 / 110, 2, true); p.frame(.3, true); p.frame(.2, true); run(p, 1 / 110, 1, true);
  assert.equal(p.slow(), false, 'a hitch');
  run(p, 1 / 75, 4, true);
  assert.equal(p.slow(), false, 'still smooth');
  for (let k = 0; k < 3; k++) {
    p.begin(); run(p, 1 / 40, 4, true); assert.equal(p.slow(), true);
    p.begin(); run(p, 1 / 100, 4, true); assert.equal(p.slow(), false);
    assert.equal(p.off(), false);
  }
});
test('the picture is cut to 16:9, not stretched; names say what and when', () => {
  assert.deepEqual(crop(1600, 1000), [0, 50, 1600, 900]);
  assert.deepEqual(crop(2000, 900), [200, 0, 1600, 900]);
  const c = { at: new Date(2026, 11, 30, 19, 5, 9).getTime(), why: 'finish', seconds: 28.4 };
  assert.equal(clipFile(c), 'fog-city-race-finish-2026-12-30-190509.mp4');
  assert.match(clipLabel(c), /^Dec 30, 7:05.PM · race finish · 28 s$/);
});
test('a full disk drops the oldest clips; another error drops none', async () => {
  const shelf = (ids, room, name = 'QuotaExceededError') => {
    let list = [...ids];
    return { ids: () => list, all: async () => list.map((id) => ({ id })), remove: async (id) => { list = list.filter((x) => x !== id); },
      put: async (c) => { if (list.length >= room) throw Object.assign(new Error(name), { name }); list = [c.id, ...list]; } };
  };
  const plenty = shelf(['c', 'b', 'a'], 99);
  await keepClip(plenty, { id: 'd' }, 3);
  assert.deepEqual(plenty.ids(), ['d', 'c', 'b']);
  const full = shelf(['c', 'b', 'a'], 2);
  await keepClip(full, { id: 'd' }, 16);
  assert.deepEqual(full.ids(), ['d', 'c']);
  const stuck = { ...shelf(['c', 'b', 'a'], 99), remove: async () => { throw new Error('locked'); } };
  await keepClip(stuck, { id: 'd' }, 3); // (stored: no error for the caller)
  assert.deepEqual(stuck.ids(), ['d', 'c', 'b', 'a']);
  const broken = shelf(['c', 'b', 'a'], 0, 'UnknownError');
  await assert.rejects(keepClip(broken, { id: 'd' }, 3));
  assert.deepEqual(broken.ids(), ['c', 'b', 'a']);
  await assert.rejects(keepClip(shelf([], 0), { id: 'd' }), 'no room at all: it says so, and does not go round for ever');
});
