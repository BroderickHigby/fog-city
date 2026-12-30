// The numbers and the verdict of a pair of rides (frame-pair.mjs). The rides themselves need a real computer.
import test from 'node:test';
import assert from 'node:assert/strict';
import { rideNumbers, order, compare, table, exitCode } from './frame-pair.mjs';

const steady = (ms, seconds = 60) => Array(Math.round(seconds * 1000 / ms)).fill(ms);
/** A play: one ride 'marina' at `fps`, with stops and errors as given. */
const play = (side, round, fps, more = {}) => ({ side, round, errors: more.errors ?? [], rides: [{ id: 'marina', name: 'Marina Boulevard', numbers: rideNumbers(steady(1000 / fps)), stops: more.stops ?? [] }] });
const four = (m1, c1, c2, m2, more = {}) => [play('main', 1, m1, more.m1), play('change', 1, c1, more.c1), play('change', 2, c2, more.c2), play('main', 2, m2, more.m2)];

test('the numbers of a ride: frames a second, the slow ones, and the longest', () => {
  const even = rideNumbers(steady(20));
  assert.deepEqual([even.frames, even.seconds, even.fps, even.median, even.worst, even.over50, even.over100], [3000, 60, 50, 20, 20, 0, 0]);
  const one = rideNumbers([...steady(10, 10), 250]);
  assert.equal(one.worst, 250);
  assert.deepEqual([one.over50, one.over100], [1, 1]);
  assert.ok(one.fps < 100 && one.fps > 97, 'a stop takes its time out of the count: ' + one.fps);
  assert.ok(one.low < one.fps / 3, 'the slowest frame of a hundred shows the stop: ' + one.low);
  assert.equal(rideNumbers([]), null, 'no frames: not measured');
});

test('the plays: each build as often at the start as at the end, so that a computer that gets warm favors none', () => {
  assert.deepEqual(order(2).map((p) => p.side + p.round), ['main1', 'change1', 'change2', 'main2']);
  assert.deepEqual(order(4).map((p) => p.side + p.round), ['main1', 'change1', 'change2', 'main2', 'main3', 'change3', 'change4', 'main4']);
});

test('slower in both pairs by more than two rides of one build differ: a loss', () => {
  const r = compare(four(60, 55, 56, 61))[0];
  assert.equal(r.loss, true);
  assert.match(r.why, /slower/);
  assert.equal(exitCode([r]), 1);
});

test('no loss: slower by less than a frame a second, or faster', () => {
  for (const [m1, c1, c2, m2] of [[60, 59.4, 59.5, 60.1], [60, 66, 67, 60], [60, 60, 60, 60]]) {
    const r = compare(four(m1, c1, c2, m2))[0];
    assert.equal(r.loss, false, [m1, c1, c2, m2].join(' '));
    assert.equal(exitCode([r]), 0);
  }
});

test('slower, but two rides of one build differ as much, or slower in one pair only: not certain, and it says to ride again', () => {
  for (const rides of [[70, 57, 53, 60], [60, 55, 61, 60]]) {
    const r = compare(four(...rides))[0];
    assert.equal(r.loss, false, rides.join(' '));
    assert.equal(r.unsure, true, rides.join(' '));
    assert.match(r.why, /again/);
    assert.equal(exitCode([r]), 2, 'not a "no loss"');
  }
});

test('a stop that is new: at the same place in both rides of the change and in none of main', () => {
  const at = (x, t, ms = 160) => ({ t, ms, x, z: -1200 });
  const fresh = compare(four(60, 60, 60, 60, { c1: { stops: [at(-4000, 12)] }, c2: { stops: [at(-4030, 14)] } }))[0];
  assert.equal(fresh.loss, true);
  assert.match(fresh.why, /stop/);
  const old = compare(four(60, 60, 60, 60, { m1: { stops: [at(-4010, 12.5)] }, c1: { stops: [at(-4000, 12)] }, c2: { stops: [at(-4030, 14)] } }))[0];
  assert.equal(old.loss, false, 'main has it too');
  const once = compare(four(60, 60, 60, 60, { c1: { stops: [at(-4000, 12)] } }))[0];
  assert.equal(once.loss, false, 'a stop of one ride: the browser cleans its memory at another moment each time');
  const apart = compare(four(60, 60, 60, 60, { c1: { stops: [at(-4000, 12)] }, c2: { stops: [at(-4900, 55)] } }))[0];
  assert.equal(apart.loss, false, 'two stops at two places are not one stop');
});

test('a page error that main does not have is a loss, one that both have is not', () => {
  const fresh = compare(four(60, 60, 60, 60, { c2: { errors: ['x is not a function'] } }));
  assert.equal(exitCode(fresh), 1);
  assert.match(fresh.at(-1).why, /x is not a function/);
  const both = compare(four(60, 60, 60, 60, { m1: { errors: ['x is not a function'] }, c2: { errors: ['x is not a function'] } }));
  assert.equal(exitCode(both), 0);
});

test('a ride that is missing on one side is never "no loss"', () => {
  const plays = four(60, 60, 60, 60);
  plays[2].rides = [];
  const r = compare(plays)[0];
  assert.equal(r.missing, true);
  assert.equal(exitCode([r]), 2);
  assert.equal(exitCode([]), 2, 'nothing measured');
});

test('the table for the text of the pull request: a line for each ride with all four numbers', () => {
  const text = table(compare(four(60, 55, 56, 61)));
  const line = text.split('\n').find((l) => l.includes('Marina Boulevard'));
  assert.match(line, /60\.0, 61\.0/);
  assert.match(line, /55\.0, 56\.0/);
  assert.match(line, /loss/i);
});
