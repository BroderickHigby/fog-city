// The pictures behind the loading photo: a slow graphics chip gets the next one only when it is not far behind, a quick one gets them all.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createPictureLine, installPictureLine, LATE_MS } from './picture-line.mjs';
import { PHOTO_COST_MS } from './first-draw-pace.mjs';
import { BESIDE } from './ready-made.mjs';

/**
 * 8 s behind the photo: a picture every 100 ms, with `asks` only when the chip is not late. Each takes the chip `ms`; the page stands still where
 * `stops` says so ([from, for how long]). `programs`: until 6 s the graphics process also makes the programs of the list, always so many ms of them
 * on their way (ready-made.mjs); `first`: every tenth picture brings new programs of its own, so many ms (first-draw-pace.mjs).
 */
function behindPhoto(ms, asks, { stops = [], programs = 0, first = 0 } = {}) {
  let t = 0, freeAt = 0, pictures = 0, last = -Infinity, longest = 0, rested = 0;
  const line = createPictureLine({ now: () => t, fence: () => freeAt, passed: (at) => t >= at }), way = [...stops];
  for (; t < 8000; t += 16) {
    if (t >= way[0]?.[0]) t += way.shift()[1];
    if (programs && t < 6000) freeAt = Math.max(freeAt, t + programs);
    const due = t - last >= 100, goes = due && !(asks && line.late());
    if (due && !goes && freeAt <= t) rested++; // (a picture was held back, and the chip had nothing to do)
    if (goes) { last = t; freeAt = Math.max(freeAt, t) + ms + (pictures % 10 ? 0 : first); pictures++; line.sent(); }
    longest = Math.max(longest, freeAt - t); // (so long a question of the page would wait now)
  }
  return { pictures, longest, rested };
}

test('a quick chip gets every picture, also while it makes the programs of the list', () => {
  assert.ok(LATE_MS > PHOTO_COST_MS);
  // (behind the programs of the list each marker comes back late, but one after the other: that is no slow chip)
  for (const programs of [0, BESIDE.ahead]) for (const ms of [8, 60, 90]) assert.deepEqual(behindPhoto(ms, true, { programs }), behindPhoto(ms, false, { programs }), `${ms} ms a picture`);
});

test('where the next picture would stand in the line behind many programs, it waits, but never beside a chip that rests', () => {
  const load = { programs: BESIDE.ahead, first: PHOTO_COST_MS }, all = behindPhoto(8, false, load), now = behindPhoto(8, true, load);
  assert.equal(now.rested, 0);
  assert.ok(now.pictures >= 0.75 * all.pictures, `${now.pictures} of ${all.pictures} pictures`);
});

test('a page that stood still does not take a quick chip for a slow one', () => {
  const stops = [[1000, 700], [3000, 1500], [6000, 300]];
  assert.ok(behindPhoto(8, true, { stops }).pictures >= behindPhoto(8, false, { stops }).pictures - 1);
});

test('on a slow chip the pictures do not pile up, and it never rests', () => {
  const before = behindPhoto(1000, false), now = behindPhoto(1000, true);
  assert.ok(before.longest > 60_000, `${before.longest} ms`);
  assert.ok(now.longest <= 7000, `a question waits ${now.longest} ms`); // (the first ones go out before anybody knows how slow it is)
  assert.ok(now.pictures >= 8, `${now.pictures} pictures`);
  const crawl = behindPhoto(300, true);
  assert.ok(crawl.longest <= 1800 && crawl.pictures >= 24, `${crawl.longest} ms, ${crawl.pictures} pictures`);
});

test('on a context: one marker behind each picture, gone when it is passed; nothing in Safari\'s engine, where a marker stops the page', () => {
  let made = 0, gone = 0, done = false;
  const gl = { SYNC_GPU_COMMANDS_COMPLETE: 1, SYNC_STATUS: 2, SIGNALED: 3, fenceSync: () => ({ n: ++made }), flush() {}, isContextLost: () => false, getSyncParameter: () => (done ? 3 : 0), deleteSync() { gone++; } };
  let t = 0;
  const line = installPictureLine(gl, { safari: false, now: () => t });
  line.sent(); assert.equal(made, 1); assert.equal(line.late(), false);
  t = LATE_MS + 1; assert.equal(line.late(), true); // (not passed for so long)
  done = true; assert.equal(line.late(), false); assert.equal(gone, 1);
  // (the graphics were lost and came back while the city loaded: a marker from before answers nothing any more, and must not hold the pictures)
  done = false; line.sent(); t += LATE_MS + 1; assert.equal(line.late(), true);
  gl.getSyncParameter = () => null; assert.equal(line.late(), false);
  assert.equal(installPictureLine(gl, { safari: true }), null);
  assert.equal(installPictureLine({}, { safari: false }), null);
});

test('once the game is seen again the line is empty: the next photo begins without the markers and the times of the last one', () => {
  let t = 0, done = false;
  const gone = [], marks = [], line = createPictureLine({ now: () => t, fence: () => marks.push(t), passed: () => done, drop: (mark) => gone.push(mark) });
  line.sent(); line.sent(); t = 5000; assert.equal(line.late(), true); // (a slow chip)
  line.clear(); assert.deepEqual(gone.sort(), [1, 2]); // (each marker is given back)
  t = 200_000; assert.equal(line.late(), false); // (minutes of play later: a jump)
  line.sent(); t += 100; assert.equal(line.late(), false);
  line.sent(); done = true; t += 100; assert.equal(line.late(), false);
});

test('the game asks before each picture that nobody sees, also where the browser has no shader gate, and marks each one', () => {
  const main = readFileSync(new URL('../main.js', import.meta.url), 'utf8');
  // (behind the loading photo, under the cover of a jump, and under the open city map)
  assert.match(main, /const canvasCovered = \(\) => photoHides\(\) \|\| hopHeld \|\| mapCovers;/);
  assert.match(main, /function pictureDue\(\) \{\s*(?:\/\/[^\n]*\n\s*)*if \(canvasCovered\(\) && unseenLine\?\.late\(\)\) return false;/);
  assert.match(main, /sceneLook\.render\(scene, camera\);\s*if \(canvasCovered\(\)\) unseenLine\?\.sent\(\); else unseenLine\?\.clear\(\);/);
  // (a frame without a picture must not count as one: the photo would go before the last of the race cars was drawn, menu-starts/curtain.mjs)
  assert.match(main, /const drew = isAnswered\(\) \? pictureDue\(\) : airPhase\.draws;\s*if \(drew\) \{/);
  assert.match(main, /if \(curtain\.step\([^\n]*, drew\)\) showGame\(\);/);
  // (behind the start menu none goes while a question to the graphics process waits for a gap: ready-made.mjs hold)
  assert.match(main, /airPhase\.draws = !isAnswered\(\) && !rehearsal && !\(canvasCovered\(\) && performance\.now\(\) < airPhase\.sendsAgainAt\) && pictureDue\(\);/);
});
