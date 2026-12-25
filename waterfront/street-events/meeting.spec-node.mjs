// How the player meets an event (meeting.mjs): drove by it, saw it and turned off, or never saw it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MEETING, createMeeting } from './meeting.mjs';

const DT = 1 / 60, AT = { x: 0, z: -200 };
/** Drives with `way(t)` -> { x, z, heading }; what the meeting said and when (once at most: it is stepped on after that). */
function meet(way, seconds, options) {
  const m = createMeeting(options), said = [];
  for (let t = 0; t < seconds; t += DT) { const how = m.step(DT, AT, way(t)); if (how) said.push({ how, t }); }
  assert.ok(said.length <= 1, 'it says so once');
  return { m, how: said[0]?.how ?? null, t: said[0]?.t };
}
const north = (t) => ({ x: 0, z: -15 * t, heading: 0 });

test('driven by: passed, a car length or two behind it, not before', () => {
  const { how, t, m } = meet(north, 30);
  assert.equal(how, 'passed');
  assert.ok(15 * t > 200 + MEETING.by && 15 * t < 200 + MEETING.by + 3, 'at ' + 15 * t);
  assert.ok(m.met && m.ahead < 0);
});

test('turned off after it was in sight: left; before that: lost', () => {
  const off = (from) => (t) => (15 * t < from ? north(t) : { x: 15 * t - from, z: -from, heading: Math.PI / 2 });
  assert.equal(meet(off(100), 40).how, 'left');
  assert.equal(meet(off(100), 40, { sees: () => false }).how, 'lost');
  assert.equal(meet(off(15), 40).how, 'lost'); // (in sight for one second only)
});

test('it is only seen in front of the car', () => {
  const back = (t) => ({ x: 0, z: 15 * t - 100, heading: Math.PI }); // (they drive away from it from the start)
  const { how, m } = meet(back, 20);
  assert.equal(how, 'lost');
  assert.equal(m.seen, 0);
});

test('a player who stops in front of it, or backs up a little, has not decided yet', () => {
  assert.equal(meet((t) => ({ x: 0, z: -Math.min(150, 15 * t), heading: 0 }), 120).how, null);
  assert.equal(meet((t) => ({ x: 0, z: -(t < 10 ? 15 * t : 150 - 3 * Math.min(10, t - 10)), heading: 0 }), 60).how, null);
  // (stops right at it: met, and not over before they go on)
  const { m, how } = meet((t) => ({ x: 0, z: -Math.min(195, 15 * t), heading: 0 }), 60);
  assert.ok(m.met && how === null);
});

test('its reach is the kind\'s own', () => {
  const beside = (t) => ({ x: 14, z: -15 * t, heading: 0 });
  assert.equal(meet(beside, 30, { reach: 12 }).how, 'left');
  assert.equal(meet(beside, 30, { reach: 16 }).how, 'passed');
});

test('an event that moves is met where it is', () => {
  const m = createMeeting({ reach: 10 });
  let how = null, t = 0;
  for (; t < 60 && !how; t += DT) how = m.step(DT, { x: 0, z: -100 - 10 * t }, north(t)); // (it drives ahead at 10 m/s, the player at 15 comes up and goes by)
  assert.equal(how, 'passed');
  assert.ok(t > 20 && t < 30, 'at ' + t);
});
