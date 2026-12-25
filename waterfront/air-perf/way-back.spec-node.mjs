// The way back up from Low: one slow first drive must not keep a fast computer at Low, and a slow computer still gets it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Worker } from 'node:worker_threads';
import { createWayBack, smoothWindow, STEADY_MS } from './governor.js';
import { createTries, SMOOTH_VISITS, TRIES_KEY } from '../load-time/quality-tries.mjs';

const LEVEL = 'fogcity.quality.auto';
const storageOf = (map) => ({ getItem: (key) => map.get(key) ?? null, setItem: (key, value) => { map.set(key, String(value)); } });

/** One visit of the game with the real watch and the real choice of the level (way-back-visit.mjs). */
function visit(options) {
  const worker = new Worker(new URL('./way-back-visit.mjs', import.meta.url), { workerData: { gpu: 'Apple GPU', stored: [], ...options } });
  return new Promise((done, stop) => worker.once('message', done).once('error', stop)).finally(() => worker.terminate());
}
/** The next visit in the same browser. */
const again = (before, options) => visit({ stored: before.stored, ...options });
const stored = (seen) => new Map(seen.stored).get(LEVEL) ?? null;

const FAST = 1000 / 60, SLOW = 50;
const drive = { shows: true, plays: true };
const smoothDrive = [{ ...drive, seconds: 40, ms: FAST, note: 'end' }, { ends: true }];
const slowDrive = [{ ...drive, seconds: 90, ms: SLOW, note: 'end' }, { ends: true }];

test('a first drive that is slow only while programs are made: the full picture is back within 20 s, and the next visit is at Medium', async () => {
  const first = await visit({ visit: [
    { ...drive, seconds: 30, ms: SLOW, news: true, note: 'slow' },
    { seconds: 20, ms: FAST, note: 'smooth' },
    { ends: true },
  ] });
  assert.equal(first.level, 'medium');
  const [slow, smooth] = first.log;
  assert.deepEqual([slow.ratio, slow.msaa, slow.ao], [1, 0, false], 'the drive was helped while it was slow');
  assert.deepEqual({ ratio: smooth.ratio, msaa: smooth.msaa, ao: smooth.ao }, first.began, 'the picture it began with');
  assert.deepEqual(smooth.steps, ['pixel-ratio', 'look', 'back']);
  assert.equal(stored(first), null);
  assert.equal((await again(first, { visit: [] })).level, 'medium');
});

test('programs of a new district in minute three do not lower the next visit either', async () => {
  const seen = await visit({ visit: [
    { ...drive, seconds: 120, ms: FAST },
    { seconds: 30, ms: SLOW, news: true },
    { seconds: 30, ms: FAST },
    { ends: true },
  ] });
  assert.notEqual(stored(seen), 'low');
});

test('a slow computer gets Low at the next visit, and Medium again only after three smooth visits', async () => {
  let seen = await visit({ visit: slowDrive });
  assert.deepEqual([seen.level, stored(seen)], ['medium', 'low']);
  for (let n = 1; n <= 3; n++) {
    seen = await again(seen, { visit: smoothDrive });
    assert.equal(seen.level, 'low', `smooth visit ${n}`);
  }
  seen = await again(seen, { visit: slowDrive });
  assert.equal(seen.level, 'medium', 'the try');
  assert.equal(stored(seen), 'low', 'it was slow again');
  assert.equal((await again(seen, { visit: [] })).level, 'low');
});

test('a computer that is smooth only with the smaller picture keeps what it has today: Low at the next visit', async () => {
  const seen = await visit({ visit: [
    { ...drive, seconds: 28.2, ms: SLOW },  // (both steps)
    { seconds: 18, ms: FAST, note: 'light' }, // (smooth: the full picture gets its second chance)
    { seconds: 15, ms: SLOW },
    { ends: true },
  ] });
  assert.deepEqual(seen.log[0].steps, ['pixel-ratio', 'look', 'back']);
  assert.equal(stored(seen), 'low');
});

test('a computer left at Low by an earlier version starts at Medium at once, and stays there when it is smooth', async () => {
  let seen = await visit({ stored: [[LEVEL, 'low']], visit: smoothDrive });
  assert.equal(seen.level, 'medium');
  seen = await again(seen, { visit: [] });
  assert.notEqual(seen.level, 'low');
  assert.deepEqual(JSON.parse(new Map(seen.stored).get(TRIES_KEY)), { failed: 0, smooth: 0 });
});

test('a try whose page is stopped goes back to Low, also when the system loads the page again', async () => {
  const before = [[LEVEL, 'low']];
  const stopped = await visit({ stored: before, visit: [{ ...drive, seconds: 5, ms: FAST }] });
  assert.equal(stopped.level, 'medium');
  assert.equal((await again(stopped, { visit: [] })).level, 'low', 'opened again');
  const reloaded = await again(stopped, { search: stopped.search, state: stopped.state, visit: [] });
  assert.deepEqual([reloaded.level, reloaded.source], ['low', 'auto'], 'loaded again with our own flag in the address');
  assert.match(reloaded.search, /quality=low/);
  // a page that ran smoothly for a while and was stopped then
  const later = await visit({ stored: before, visit: [{ ...drive, seconds: 60, ms: FAST }] });
  assert.equal((await again(later, { visit: [] })).level, 'low');
  // graphics that stopped, although the page came to a normal end
  const lost = await visit({ stored: before, visit: [{ ...drive, seconds: 20, ms: FAST }, { graphicsStop: true }, { ends: true }] });
  assert.equal((await again(lost, { visit: [] })).level, 'low');
  // an ordinary short visit says nothing: the try is made again
  const short = await visit({ stored: before, visit: [{ ...drive, seconds: 5, ms: FAST }, { ends: true }] });
  assert.equal((await again(short, { visit: [] })).level, 'medium');
});

test('a window that is not in front is not judged', async () => {
  const seen = await visit({ visit: [{ ...drive, focus: false, seconds: 180, ms: 100, note: 'behind' }, { ends: true }] });
  assert.deepEqual([seen.log[0].steps, stored(seen)], [[], null]);
  const smooth = await visit({ stored: [[LEVEL, 'low'], [TRIES_KEY, '{"failed":1,"smooth":0}']], visit: [{ ...drive, focus: false, seconds: 60, ms: FAST }, { ends: true }] });
  assert.equal(JSON.parse(new Map(smooth.stored).get(TRIES_KEY)).smooth, 0);
});

test('the player\'s own choice, an address and a weak graphics chip are left alone', async () => {
  const low = [[LEVEL, 'low']];
  const chosen = await visit({ stored: [...low, ['fogcity.quality', 'low']], visit: smoothDrive });
  assert.deepEqual([chosen.level, chosen.source, chosen.stored], ['low', 'saved', [...low, ['fogcity.quality', 'low']]]);
  const asked = await visit({ stored: low, search: 'quality=low', visit: smoothDrive });
  assert.deepEqual([asked.level, asked.source, asked.stored], ['low', 'flag', low]);
  const weak = await visit({ gpu: 'Intel Iris', visit: smoothDrive });
  assert.deepEqual([weak.level, weak.stored], ['low', []]);
});

test('the waits between two tries grow: 3, 6, 12, 24 smooth visits', () => {
  const map = new Map(), tries = createTries(storageOf(map), LEVEL);
  tries.lower('low');
  const waits = [];
  for (let n = 0; n < 5; n++) {
    let visits = 0;
    while (map.get(LEVEL) === 'low') { tries.begin(); tries.smooth('low'); tries.end(); visits++; }
    waits.push(visits);
    tries.begin(); // (the try: too slow again)
    tries.lower('low');
    tries.end();
  }
  assert.deepEqual(waits, [3, 6, 12, 24, 24]);
  assert.deepEqual(waits.slice(0, 4), SMOOTH_VISITS.slice(1));
});

test('a browser that refuses storage, or holds something else there, stops nothing', () => {
  const refuses = createTries({ getItem() { throw Error('refused'); }, setItem() { throw Error('refused'); } }, LEVEL);
  for (const run of [() => refuses.begin(), () => refuses.smooth('low'), () => refuses.smooth('medium'), () => refuses.lower('low'), () => refuses.lower('medium'), () => refuses.stopped(), () => refuses.end()]) assert.doesNotThrow(run);
  for (const odd of ['', 'x', '7', 'null', '[]', '{"failed":-3,"smooth":"a","try":"later"}']) {
    const map = new Map([[TRIES_KEY, odd], [LEVEL, 'low']]), tries = createTries(storageOf(map), LEVEL);
    assert.doesNotThrow(() => { tries.begin(); tries.smooth('low'); tries.end(); }, odd);
  }
});

test('smooth and slow windows: what counts for the way back and for the next visit', () => {
  assert.equal(smoothWindow(Array(180).fill(FAST)), true);
  assert.equal(smoothWindow(Array.from({ length: 180 }, (_, i) => (i % 25 === 0 ? 120 : FAST))), true, 'a long frame now and then');
  assert.equal(smoothWindow(Array.from({ length: 180 }, (_, i) => (i % 10 === 0 ? 50 : FAST))), false);
  assert.equal(smoothWindow(Array(40).fill(FAST)), false, 'too few frames');
  const window = { ms: 3000, slow: false, smooth: false, driving: true, newPrograms: false, step: 2 };
  const feed = (way, n, more) => { let last; for (let i = 0; i < n; i++) last = way.window({ ...window, ...more }); return last; };
  // slow in the first minute only: nothing for the next visit
  const early = createWayBack();
  assert.equal(feed(early, STEADY_MS / 3000, { slow: true }).lower, false);
  assert.equal(feed(early, 3, { slow: true }).lower, true, 'and still slow after it');
  // the menu is no drive
  const menu = createWayBack();
  feed(menu, 60, { slow: true, driving: false });
  assert.deepEqual([menu.info().lowered, menu.info().drivenMs], [false, 0]);
  // a step after the first minute is not taken back; one of a phone never is
  const late = createWayBack();
  feed(late, 30); late.stepped();
  assert.equal(feed(late, 5, { smooth: true }).back, false);
  const phone = createWayBack({ handheld: true });
  phone.stepped();
  assert.equal(feed(phone, 9, { smooth: true }).back, false);
  // taken back once in a page
  const once = createWayBack();
  once.stepped();
  assert.equal(feed(once, 5, { smooth: true }).back, true);
  once.stepped();
  assert.equal(feed(once, 9, { smooth: true }).back, false);
});
