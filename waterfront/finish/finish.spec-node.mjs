// Run: node --test waterfront/finish/finish.spec-node.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { HOME, PODIUM, SHOW_S, TRIUMPH, celebrates, easeOff, finishLook, payLine } from './look.mjs';
import { createStarts } from '../missions/starts.mjs';

test('every place is celebrated; the first three get more, each a color of its own', () => {
  const looks = Array.from({ length: 24 }, (_, i) => finishLook(i + 1));
  assert.deepEqual([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 24].map((n) => n + finishLook(n).suffix), ['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '23rd', '24th']);
  for (const l of looks) assert.ok(l.pieces >= 30 && l.score.parts.length, 'place ' + l.number);
  assert.ok(looks[0].pieces > looks[1].pieces && looks[1].pieces > looks[2].pieces && looks[2].pieces > looks[3].pieces);
  assert.equal(new Set(looks.slice(0, 4).map((l) => l.color)).size, 4);
  assert.deepEqual([looks[0].score, looks[1].score, looks[2].score, looks[3].score, looks[23].score], [TRIUMPH, PODIUM, PODIUM, HOME, HOME]);
  assert.ok(finishLook(1, { small: true }).pieces < 60, 'fewer on a phone');
  for (const s of [TRIUMPH, PODIUM, HOME]) assert.ok(s.seconds < SHOW_S + 1.2, s.id + ' ' + s.seconds + ' s');
});

test('only a race that was driven to the line; no money, no words', () => {
  assert.equal(celebrates({ position: 6, how: 'line' }), true);
  for (const e of [{ position: 6, how: 'forfeit' }, { position: 6, how: 'time' }, { how: 'line' }, null]) assert.equal(celebrates(e), false);
  assert.deepEqual([payLine(0), payLine(-500), payLine(100000)], ['', '', '+$1,000']);
});

test('after the line an untouched car brakes to walking pace, and the first touch of the controls ends that', () => {
  const none = { throttle: 0, steer: 0, brake: 0, actions: 0 };
  assert.ok(easeOff(none, 27).throttle < -0.5);
  assert.equal(easeOff(none, 1), none, 'it does not reverse');
  for (const input of [{ ...none, throttle: 1 }, { ...none, throttle: -1 }, { ...none, steer: 0.3 }, { ...none, brake: 1 }, { ...none, boost: true }]) assert.equal(easeOff(input, 27), input);
});

test('after a finish the next game is offered at once, not minutes later', () => {
  const spot = { id: 'getaway', spot: 0, x: 400, z: 0, meters: 400 }, starts = createStarts({ called: 1 });
  const step = (seconds) => { for (let t = 0; t < seconds; t += 0.1) { const o = starts.step({ dt: 0.1, free: true, foot: false, x: 0, z: 0, speed: 20, spots: [spot], pick: () => spot }); if (o.offer) return true; } return false; };
  assert.equal(step(20), false);
  starts.soon(0.5);
  assert.equal(step(1), true);
});
