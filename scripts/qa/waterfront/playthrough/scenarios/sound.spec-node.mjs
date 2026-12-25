// The sound scenario's ears (sound.mjs): what counts as a song that plays, and as a fault.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LOUD, QUIET, hear, songFaults } from './sound.mjs';

const tenths = (n, db, from = 0) => Array.from({ length: n }, (_, i) => [from + i / 10, db]);

test('the level is the mean of the power, not of the decibels', () => {
  assert.deepEqual(hear(tenths(20, -20)), { seconds: 2, level: -20, hole: 0, heard: 1 });
  // (half of the time 20 dB louder: the mean lies 3 dB under the loud half)
  assert.equal(hear([...tenths(10, -20), ...tenths(10, -40)]).level, -23);
  assert.deepEqual(hear([]), { seconds: 0, level: null, hole: 0, heard: 0 });
});

test('the longest silence counts, not the sum of short ones', () => {
  const gaps = [...tenths(5, -90), ...tenths(5, -20), ...tenths(12, -90), ...tenths(5, -20), ...tenths(3, -90)];
  assert.equal(hear(gaps).hole, 1.2);
  assert.equal(hear(gaps).heard, .33);
  assert.ok(QUIET < LOUD);
});

const at = (seconds, more = {}) => ({ now: seconds * 1000, time: seconds, state: 'running', radio: { title: 'Bay', elapsed: seconds, playing: true }, ...more });

test('a song that plays on has no fault', () => {
  assert.deepEqual(songFaults(at(0), at(25), hear(tenths(250, -22))), []);
  // (the song ended meanwhile, and the next one is at its third second)
  assert.deepEqual(songFaults(at(0), at(25, { radio: { title: 'Next', elapsed: 3, playing: true } }), hear(tenths(250, -22))), []);
});

test('each way a song can fail has its own words', () => {
  const words = (a, b, sound) => songFaults(a, b, sound).join('; ');
  assert.match(words(at(0), at(25, { state: 'suspended' }), hear(tenths(250, -22))), /the sound is "suspended"/);
  assert.match(words(at(0), at(25, { time: 9 }), hear(tenths(90, -22))), /the sound clock went on for 9\.0 s in 25\.0 s/);
  assert.match(words(at(0), at(25), hear([...tenths(100, -22), ...tenths(30, -100), ...tenths(120, -22)])), /silent for 3 s/);
  assert.match(words(at(0), at(25), hear(tenths(250, -66))), /its level is -66 dB/);
  // (it says that it plays and stands still: WebKit did that on 2026-12-24, fogcity-song-start)
  assert.match(words(at(0), at(25, { radio: { title: 'Bay', elapsed: 2, playing: true } }), hear(tenths(250, -22))), /"Bay" went on for 2\.0 s in 25\.0 s/);
});
