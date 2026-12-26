import test from 'node:test';
import assert from 'node:assert/strict';
import { createPlayClock } from './play-clock.mjs';

/** A clock with its own time: go(seconds) lets time pass with a tick every 10 s, as in the page. */
function setup() {
  const sent = [];
  let t = 0;
  const clock = createPlayClock({ send: (seconds, leaving) => sent.push([seconds, leaving]), now: () => t });
  return { sent, clock, go(seconds) { for (let s = 0; s < seconds; s += 10) { t += 10_000; clock.tick(); } }, skip(seconds) { t += seconds * 1000; } };
}

test('nothing is counted before the game starts', () => {
  const { sent, clock, go } = setup();
  go(300);
  clock.hide(); clock.show();
  go(300);
  assert.deepEqual(sent, []);
});

test('the total is reported each minute, so a lost goodbye costs a minute at most', () => {
  const { sent, clock, go } = setup();
  clock.start();
  go(190);
  assert.deepEqual(sent, [[60, false], [120, false], [180, false]]);
});

test('leaving reports the rest, once', () => {
  const { sent, clock, go, skip } = setup();
  clock.start();
  go(60);
  skip(37);
  clock.hide(); // (visibilitychange)
  clock.hide(); // (then pagehide)
  assert.deepEqual(sent, [[60, false], [97, true]]);
});

test('time out of sight is not play, and a quick switch of tabs sends nothing', () => {
  const { sent, clock, go, skip } = setup();
  clock.start();
  skip(3); clock.hide();
  assert.deepEqual(sent, []);
  go(600); clock.show();
  go(60);
  assert.deepEqual(sent, [[63, false]]);
});

test('a second start in the same visit does not start the count again', () => {
  const { sent, clock, go } = setup();
  clock.start(); go(60); clock.start(); go(60);
  assert.deepEqual(sent, [[60, false], [120, false]]);
});

test('a game that starts out of sight counts from the first look', () => {
  const { sent, clock, go } = setup();
  clock.start(false);
  go(120);
  assert.deepEqual(sent, []);
  clock.show(); go(60);
  assert.deepEqual(sent, [[60, false]]);
});
