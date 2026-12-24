import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FAST_LINE_BYTES_PER_S, MIN_LINE_BYTES, lineRate, slowLine } from './line-rate.mjs';

const MB = 1e6;
/** A download: bytes over the wire, from its start to its last byte (ms, performance.now() time). */
const got = (bytes, startTime, responseEnd) => ({ transferSize: bytes, startTime, responseEnd });

/**
 * The start's files before 'world' at 12 Mbit/s (Mac, Chrome, PR 330, 2026-12-24: 7.62 MB in before 'world',
 * 5.3 s after Play Online at 1000 ms): the line carries them side by side, and the taxi and the sky picture
 * come last.
 */
const slowStart = [
  got(1.71 * MB, 1000, 2400), // game.js
  got(1.90 * MB, 1000, 3800), // streets-start
  got(0.99 * MB, 1010, 4100), // street-tables-start
  got(0.39 * MB, 2600, 4300), // the start song's opening
  got(0.30 * MB, 2650, 4400), // small start models and data
  got(1.32 * MB, 4400, 6100), // cab-grid
  got(0.46 * MB, 4420, 6300), // the cab's sky picture
  got(0.55 * MB, 4500, 6250), // the rest before 'world'
];

test('the start at 12 Mbit/s reads as a slow line, though its files took only 5.3 s', () => {
  const rate = lineRate(slowStart, 1000);
  assert.ok(rate > 1.3 * MB && rate < 1.5 * MB, `rate ${rate}`);
  assert.equal(slowLine(slowStart, 1000), true);
});

test('a fast line reads as fast however long the processor builds between the downloads', () => {
  // the same bytes at about 100 Mbit/s, with 3 s of building between the two groups of downloads
  const fast = [
    got(1.71 * MB, 1000, 1200), got(1.90 * MB, 1000, 1290), got(0.99 * MB, 1010, 1330), got(0.69 * MB, 1100, 1360),
    got(1.32 * MB, 4400, 4560), got(0.46 * MB, 4410, 4480), got(0.55 * MB, 4420, 4540),
  ];
  const rate = lineRate(fast, 1000);
  assert.ok(rate > 10 * MB, `rate ${rate}`);
  assert.equal(slowLine(fast, 1000), false);
});

test('overlapping downloads share their time and an idle line does not count', () => {
  assert.equal(lineRate([got(1 * MB, 0, 1000), got(1 * MB, 500, 1500)]), 2 * MB / 1.5);
  assert.equal(lineRate([got(1 * MB, 0, 1000), got(1 * MB, 3000, 4000)]), 1 * MB);
  // one inside the other, given in any order
  assert.equal(lineRate([got(1 * MB, 200, 400), got(1 * MB, 0, 1000)]), 2 * MB);
});

test('the cache, downloads from before the press and unfinished ones do not count', () => {
  const line = [got(1 * MB, 1000, 2000), got(1 * MB, 1500, 2500)];
  const base = lineRate(line, 1000);
  assert.equal(lineRate([...line, got(0, 900, 9000), { startTime: 1200, responseEnd: 8000 }], 1000), base); // cache answers
  assert.equal(lineRate([...line, got(5 * MB, 0, 1900)], 1000), base); // began before `since`
  assert.equal(lineRate([...line, got(5 * MB, 1200, 0)], 1000), base); // still on the line
});

test('too few bytes cannot tell the line: no rate, and no slow line', () => {
  const cached = [got(MIN_LINE_BYTES - 1, 0, 5000)];
  assert.equal(lineRate(cached), null);
  assert.equal(slowLine(cached), false);
  assert.equal(lineRate([]), null);
  assert.equal(lineRate([got(MIN_LINE_BYTES, 0, 1000)]), MIN_LINE_BYTES);
});

test('the limit sits between 12 Mbit/s and the lines that carry the fast start in time (40 Mbit/s)', () => {
  assert.equal(FAST_LINE_BYTES_PER_S, 5e6);
  assert.equal(slowLine([got(4.9 * MB, 0, 1000)]), true);
  assert.equal(slowLine([got(5 * MB, 0, 1000)]), false);
});
