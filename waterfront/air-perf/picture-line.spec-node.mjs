// The pictures behind the loading photo: a slow graphics chip gets the next one only when it is not far behind, a quick one gets them all.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createPictureLine, installPictureLine, LATE_MS } from './picture-line.mjs';
import { PHOTO_COST_MS } from './first-draw-pace.mjs';

/** 8 s behind the photo: a picture every 100 ms, with `asks` only when the chip is not late. Each takes the chip `ms`; the page stands still where `stops` says so ([from, for how long]). */
function behindPhoto(ms, asks, stops = []) {
  let t = 0, freeAt = 0, pictures = 0, last = -Infinity, longest = 0;
  const line = createPictureLine({ now: () => t, fence: () => freeAt, passed: (at) => t >= at });
  for (; t < 8000; t += 16) {
    for (const s of stops) if (!s.over && t >= s[0]) { s.over = true; t += s[1]; }
    if (t - last >= 100 && !(asks && line.late())) { last = t; pictures++; freeAt = Math.max(freeAt, t) + ms; line.sent(); }
    longest = Math.max(longest, freeAt - t); // (so long a question of the page would wait now)
  }
  return { pictures, longest };
}

test('a quick chip gets every picture, also one that makes the programs of a picture meanwhile', () => {
  assert.ok(LATE_MS > PHOTO_COST_MS);
  for (const ms of [8, 60, 90]) assert.deepEqual(behindPhoto(ms, true), behindPhoto(ms, false), `${ms} ms a picture`);
});

test('a page that stood still does not take a quick chip for a slow one', () => {
  const stops = () => [[1000, 700], [3000, 1500], [6000, 300]];
  assert.ok(behindPhoto(8, true, stops()).pictures >= behindPhoto(8, false, stops()).pictures - 1);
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

test('the game asks before each picture behind the photo, also where the browser has no shader gate, and marks each one', () => {
  const main = readFileSync(new URL('../main.js', import.meta.url), 'utf8');
  assert.match(main, /function pictureDue\(\) \{\s*(?:\/\/[^\n]*\n\s*)*if \(photoHides\(\) && unseenLine\?\.late\(\)\) return false;/);
  assert.match(main, /sceneLook\.render\(scene, camera\);\s*if \(photoHides\(\)\) unseenLine\?\.sent\(\);/);
  // (a frame without a picture must not count as one: the photo would go before the last of the race cars was drawn, menu-starts/curtain.mjs)
  assert.match(main, /const drew = isAsked\(\) \? pictureDue\(\) : airPhase\.draws;\s*if \(drew\) \{/);
  assert.match(main, /if \(curtain\.step\([^\n]*, drew\)\) showGame\(\);/);
});
