// The way back up from Low: one slow first drive must not keep a fast computer at Low, and a slow computer still gets it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Worker } from 'node:worker_threads';
import { createWayBack, shouldRaise, smoothWindow, STEADY_MS } from './governor.js';
import { createTries, SMOOTH_VISITS, TRIES_KEY } from '../load-time/quality-tries.mjs';

const LEVEL = 'fogcity.quality.auto';
const storageOf = (map) => ({ getItem: (key) => map.get(key) ?? null, setItem: (key, value) => { map.set(key, String(value)); }, removeItem: (key) => { map.delete(key); } });

/** One visit of the game with the real watch and the real choice of the level (way-back-visit.mjs). */
function visit(options) {
  const worker = new Worker(new URL('./way-back-visit.mjs', import.meta.url), { workerData: { gpu: 'Apple GPU', stored: [], ...options } });
  return new Promise((done, stop) => worker.once('message', done).once('error', stop)).finally(() => worker.terminate());
}
/** The next visit in the same browser. */
const again = (before, options) => visit({ stored: before.stored, ...options });
const stored = (seen) => new Map(seen.stored).get(LEVEL) ?? null;

const FAST = 1000 / 60, SLOW = 50;
const TWO = 2 * FAST, THREE = 3 * FAST; // (frames that take two or three pictures of a 60 Hz screen)
const tries = (seen) => JSON.parse(new Map(seen.stored).get(TRIES_KEY) ?? 'null');
/** The second in which the story has this step for the nth time. */
const when = (seen, what, nth = 1) => seen.story.filter(([, step]) => step === what)[nth - 1]?.[0];
const whole = (seen) => { const { ratio, msaa, ao } = seen.log.at(-1); return ratio === seen.began.ratio && msaa >= seen.began.msaa && ao === seen.began.ao; };
const drive = { shows: true, plays: true };
const smoothDrive = [{ ...drive, seconds: 40, ms: FAST, note: 'end' }, { ends: true }];
const slowDrive = [{ ...drive, seconds: 90, ms: SLOW, note: 'end' }, { ends: true }];

test('a first drive that is slow only while programs are made: the full picture is back within 20 s, and the next visit is at Medium', async () => {
  const first = await visit({ visit: [
    { ...drive, seconds: 30, ms: SLOW, news: 1, note: 'slow' },
    { seconds: 20, ms: FAST, note: 'smooth' },
    { ends: true },
  ] });
  assert.equal(first.level, 'medium');
  const [slow, smooth] = first.log;
  assert.deepEqual([slow.ratio, slow.msaa, slow.ao], [1, 2, false], 'the drive was helped while it was slow');
  assert.deepEqual({ ratio: smooth.ratio, msaa: smooth.msaa, ao: smooth.ao }, first.began, 'the picture it began with');
  assert.deepEqual(smooth.steps, ['pixel-ratio', 'look', 'back']);
  assert.equal(stored(first), null);
  assert.equal((await again(first, { visit: [] })).level, 'medium');
});

test('the long frames of a city that is built behind the start menu say nothing about the drive', async () => {
  const behind = { shows: true, builds: true, seconds: 40 }, race = { builds: false, plays: true };
  const fast = await visit({ visit: [{ ...behind, ms: SLOW }, { ...race, seconds: 30, ms: FAST, note: 'end' }, { ends: true }] });
  assert.deepEqual(fast.log[0].steps, ['raise'], 'the race begins with the picture of its level, and a fast one goes up from there');
  assert.equal(whole(fast), true);
  const slow = await visit({ visit: [{ ...behind, ms: FAST }, { ...race, seconds: 60, ms: SLOW, note: 'end' }, { ends: true }] });
  assert.deepEqual(slow.log[0].steps, ['pixel-ratio', 'look'], 'a slow drive is still helped');
});

test('a slow spell while programs are made costs the picture 20 s, whenever and however often it comes, and the next visit nothing', async () => {
  const spell = { seconds: 30, ms: SLOW, news: 2 };
  for (const [what, visits, spells] of [
    ['a new district in minute three', [{ ...drive, seconds: 120, ms: FAST }, spell, { seconds: 60, ms: FAST, note: 'end' }, { ends: true }], [150]],
    ['two in the first drive', [{ ...drive, ...spell }, { seconds: 40, ms: FAST }, spell, { seconds: 60, ms: FAST, note: 'end' }, { ends: true }], [30, 100]],
    ['one right after the picture came back, twice', [{ ...drive, ...spell }, { seconds: 20, ms: FAST }, spell, { seconds: 20, ms: FAST }, spell, { seconds: 60, ms: FAST, note: 'end' }, { ends: true }], [30, 80, 130]],
  ]) {
    const seen = await visit({ visit: visits });
    assert.equal(whole(seen), true, `${what}: the picture at the end`);
    assert.ok(!['low', 'medium'].includes(stored(seen)), `${what}: the next visit`);
    spells.forEach((end, i) => assert.ok(when(seen, 'back', i + 1) - end <= 20, `${what}: ${when(seen, 'back', i + 1) - end} s after the frames were smooth again`));
  }
});

test('a fast computer whose drive is slow in bursts while programs are made keeps its level, and gets its picture back', async () => {
  const start = { ...drive, seconds: 30, ms: SLOW, news: 4 }, calm = { seconds: 40, ms: FAST, note: 'end' };
  for (const [good, bad, burst] of [
    [12, 3, { ms: SLOW, news: 4 }], [12, 6, { ms: SLOW, news: 4 }], [9, 3, { ms: SLOW, news: 4 }], [14, 4, { ms: SLOW, news: 4 }], [6, 9, { ms: SLOW, news: 4 }],
    [12, 3, { ms: TWO, news: 2 }],
    [12, 3, { ms: 40 }], // (something else on the computer, every 15 s)
  ]) {
    const what = `${good} s smooth, ${bad} s at ${burst.ms} ms with ${burst.news ?? 0} programs a second`;
    const seen = await visit({ visit: [start, ...Array.from({ length: 10 }, () => [{ seconds: good, ms: FAST }, { seconds: bad, ...burst }]).flat(), { seconds: 20, ms: FAST, note: 'after' }, calm, { ends: true }] });
    const [after] = seen.log;
    assert.deepEqual([after.ratio, after.ao], [seen.began.ratio, seen.began.ao], `${what}: the full picture 20 s after the last burst`);
    assert.equal(whole(seen), true, `${what}: and at the end`);
    assert.ok(!seen.story.some(([, step]) => step === 'next: low'), `${what}: the next visit`);
    assert.equal(tries(seen), null, what);
  }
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

test('a try of Medium by a computer that is slow whatever it draws ends after 30 s with the smaller picture, not after a minute', async () => {
  const before = [[LEVEL, 'low'], [TRIES_KEY, '{"failed":1,"smooth":2}']], next = [[LEVEL, 'medium'], [TRIES_KEY, '{"failed":1,"smooth":0,"try":"next"}']];
  const short = { ...drive, seconds: 55, ms: 40 };
  const attempt = await visit({ stored: next, visit: [short, { ends: true }] });
  assert.deepEqual([attempt.level, stored(attempt), tries(attempt)], ['medium', 'low', { failed: 2, smooth: 0 }]);
  const first = await visit({ visit: [short, { ends: true }] });
  assert.equal(stored(first), null, 'a visit that is no try: too short to tell');
  assert.equal((await visit({ stored: before, visit: [short, { ends: true }] })).level, 'low');
  // a fast computer keeps its try, also when its first drive is slow while programs are made
  const fast = await visit({ stored: next, visit: [{ ...drive, seconds: 40, ms: SLOW, news: 4 }, { seconds: 15, ms: FAST }, { ends: true }] });
  assert.deepEqual([stored(fast), tries(fast)], ['medium', { failed: 1, smooth: 0, try: 'next' }]);
});

// What a computer needs for a frame with the full picture, with the first step down and with both (ms, or a list that repeats).
const TOO_SLOW = [
  ['36 pictures a second, 50 with the smaller picture', { full: [TWO, TWO, FAST], one: [TWO, TWO, FAST], both: [FAST, FAST, FAST, FAST, TWO] }],
  ['the same, on a screen of any rate', { full: 28, one: 24, both: 20 }],
  ['30, and 53 with three stops of 50 ms a second with the smaller picture', { full: TWO, one: 28, both: [...Array(14).fill(FAST), THREE] }],
  ['20 whatever it draws', { full: SLOW, one: SLOW, both: SLOW }],
  ['40, and 46 with the smaller picture: neither slow nor smooth', { full: 25, one: 23, both: 21.7 }],
  ['smooth with the first step', { full: 28, one: FAST, both: FAST }],
  ['30, and smooth for six seconds of nine with the smaller picture', { full: TWO, one: TWO, both: [...Array(360).fill(FAST), ...Array(120).fill(25)] }],
];
test('a computer that is too slow for its level starts one level lower the next time, however fast the smaller picture is', async () => {
  for (const [what, ms] of TOO_SLOW) {
    const seen = await visit({ visit: [{ ...drive, seconds: 100, ms }, { seconds: 80, ms, note: 'end' }, { ends: true }] });
    assert.equal(seen.level, 'medium');
    assert.equal(stored(seen), 'low', what);
    assert.ok(when(seen, 'next: low') <= 100, `${what}: known after ${when(seen, 'next: low')} s`);
    assert.ok(!seen.story.some(([, step]) => step === 'raise'), `${what}: no step up`);
    assert.ok(seen.story.filter(([, step]) => step === 'back').length <= 2, `${what}: its picture does not go up and down again and again`);
    // the same computer at High, by its chip or by an earlier step up
    for (const from of [{ gpu: 'Apple M5 Max' }, { gpu: 'Apple M2', stored: [[LEVEL, 'high']] }]) {
      const high = await visit({ ...from, visit: [{ ...drive, seconds: 180, ms }, { ends: true }] });
      assert.deepEqual([high.level, stored(high)], ['high', 'medium'], what);
    }
  }
});

test('a computer that is fast enough stays at its level', async () => {
  for (const [what, ms] of [
    ['60 pictures a second', FAST],
    ['120', FAST / 2],
    ['a screen of 50', 20],
    ['55, with a stop of 45 ms in every twentieth frame', [...Array(19).fill(FAST), 45]],
    ['48', 20.8],
  ]) {
    const slowStart = await visit({ visit: [{ ...drive, seconds: 30, ms: SLOW, news: 4 }, { seconds: 60, ms, note: 'end' }, { ends: true }] });
    assert.equal(whole(slowStart), true, `${what}: the picture after a slow start`);
    assert.ok(when(slowStart, 'back') <= 50, `${what}: back after ${when(slowStart, 'back')} s`);
    assert.ok([null, 'high'].includes(stored(slowStart)), what);
    // and one that an earlier version, or a failed try, left at Low
    const left = await visit({ stored: [[LEVEL, 'low'], [TRIES_KEY, '{"failed":0,"smooth":0}']], visit: [{ ...drive, seconds: 60, ms }, { ends: true }] });
    assert.deepEqual([left.level, (await again(left, { visit: [] })).level], ['low', 'medium'], `${what}: one smooth visit at Low is enough`);
  }
});

test('after a slow spell the full picture is on trial: slow again, and the smaller one is back at once', async () => {
  const seen = await visit({ visit: [{ ...drive, seconds: 180, ms: { full: 28, one: 24, both: 20 }, note: 'end' }, { ends: true }] });
  const back = when(seen, 'back');
  assert.ok(when(seen, 'pixel-ratio', 2) - back <= 10 && when(seen, 'look', 2) === when(seen, 'pixel-ratio', 2), 'both steps in one');
  assert.equal(when(seen, 'next: low'), when(seen, 'look', 2));
  assert.ok(when(seen, 'back', 2) - when(seen, 'look', 2) >= 60, 'then a minute until its last chance in this drive');
  assert.deepEqual([seen.log[0].ratio, seen.log[0].ao], [1, false]);
  assert.deepEqual(seen.fits.map((f) => f.dropped), seen.fits.map(() => false), 'main.js fits the full picture to the window');
  assert.equal(seen.fits.length, 2);
});

test('a drive that was slow for long and then proves the full picture for three minutes says nothing against its computer', async () => {
  const busy = { ...drive, seconds: 100, ms: SLOW }; // (another program had the computer)
  const short = await visit({ visit: [busy, { seconds: 45, ms: FAST, note: 'end' }, { ends: true }] });
  assert.deepEqual([stored(short), tries(short)], ['low', { failed: 1, smooth: 0 }], '45 smooth seconds are not enough');
  const long = await visit({ visit: [busy, { seconds: 300, ms: FAST, note: 'end' }, { ends: true }] });
  assert.deepEqual([whole(long), stored(long), tries(long)], [true, null, null]);
  assert.ok(!long.story.some(([, step]) => step === 'raise'), 'and it does not step up to High');
  // a try: what it was before, and a good one now
  const attempt = await visit({ stored: [[LEVEL, 'low']], visit: [busy, { seconds: 300, ms: FAST }, { ends: true }] });
  assert.notEqual((await again(attempt, { visit: [] })).level, 'low');
});

test('a step up to High is taken back to what was there before it', async () => {
  const seen = await visit({ stored: [[LEVEL, 'low']], visit: [{ ...drive, seconds: 40, ms: FAST, note: 'raised' }, { seconds: 10, ms: 24, note: 'own' }, { ends: true }] });
  assert.deepEqual(seen.log.map((l) => [l.level, l.taps]), [['high', 12], ['medium', 8]]);
  const raise = { level: 'medium', step: 0, raised: false, wasRaised: false, fastWindows: 5 };
  assert.deepEqual([shouldRaise(raise), shouldRaise({ ...raise, lowered: true })], [true, false], 'not in a page that was too slow for its own level');
});

// Metal makes every graphics program for one number of samples. Another number asks for all of them again in one picture, and Safari gives
// the graphics up after 15 s without an answer (#967).
const SAFARI = 'Apple GPU', CHROME = 'ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version)', NO_NAME = '';
const INTEL_MAC = 'ANGLE (AMD, ANGLE Metal Renderer: AMD Radeon Pro 5500M, Unspecified Version)';
const WINDOWS = { platform: 'Win32', gpu: 'ANGLE (NVIDIA, NVIDIA GeForce GTX 1650 (0x00001F82) Direct3D11 vs_5_0 ps_5_0, D3D11)' };
const spells = [{ ...drive, seconds: 60, ms: SLOW, note: 'slow' }, { seconds: 30, ms: FAST, note: 'back' }, { ends: true }];
const upAndBack = [{ ...drive, seconds: 40, ms: FAST, note: 'raised' }, { seconds: 15, ms: 24, note: 'own' }, { ends: true }];
const shown = (seen) => seen.log.map(({ note, ratio, msaa, ao, taps, sharp }) => [note, ratio, msaa, ao && taps, sharp]);

test('on a Mac the smoothing of edges keeps its number of samples as long as the page lives, and all other steps are taken', async () => {
  for (const [gpu, stored, level, samples] of [[SAFARI, [], 'medium', 2], [CHROME, [], 'medium', 2], [SAFARI, [[LEVEL, 'high']], 'high', 4], ['Apple M5 Max', [], 'high', 4], [INTEL_MAC, [], 'high', 4], [NO_NAME, [], 'high', 4]]) {
    const seen = await visit({ gpu, stored, visit: spells }), what = `${gpu || 'no name'} at ${level}`, own = [1.5, samples, level === 'high' ? 12 : 8, level === 'high' ? 16 : 8];
    assert.equal(seen.level, level, what);
    assert.deepEqual(seen.log.at(-1).steps.slice(0, 3), ['pixel-ratio', 'look', 'back'], what);
    assert.deepEqual(shown(seen), [['slow', 1, samples, false, own[3]], ['back', ...own]], what);
    assert.deepEqual(seen.samples, [samples], what);
  }
  for (const gpu of [SAFARI, CHROME]) {
    const seen = await visit({ gpu, visit: upAndBack });
    assert.deepEqual(seen.log.at(-1).steps, ['raise', 'unraise'], gpu);
    assert.deepEqual(shown(seen), [['raised', 1.5, 2, 12, 16], ['own', 1.5, 2, 8, 8]], gpu);
    assert.deepEqual(seen.samples, [2], gpu);
    const next = await again(await visit({ gpu, visit: smoothDrive }), { gpu, visit: [] });
    assert.deepEqual([next.level, next.began.msaa], ['high', 4], `${gpu}: the next visit begins with four`);
  }
});

test('every other computer takes the steps of the smoothing as before', async () => {
  const slow = await visit({ ...WINDOWS, visit: spells });
  assert.deepEqual(shown(slow), [['slow', 1, 0, false, 16], ['back', 1.5, 4, 12, 16]]);
  const up = await visit({ ...WINDOWS, stored: [[LEVEL, 'medium']], visit: upAndBack });
  assert.deepEqual(shown(up), [['raised', 1.5, 4, 12, 16], ['own', 1.5, 2, 8, 8]]);
  const tablet = await visit({ gpu: SAFARI, touch: 5, search: 'geomFree=0', visit: spells }); // (an iPad calls itself a Mac)
  assert.deepEqual([tablet.level, tablet.samples], ['low', [0]]);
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

test('a try that fails twice in one page, its graphics and then its frames, failed once', async () => {
  const next = [[LEVEL, 'medium'], [TRIES_KEY, '{"failed":0,"smooth":0,"try":"next"}']];
  const seen = await visit({ stored: next, visit: [{ ...drive, seconds: 20, ms: FAST }, { graphicsStop: true }, { seconds: 100, ms: SLOW }, { ends: true }] });
  assert.deepEqual([stored(seen), tries(seen)], ['low', { failed: 1, smooth: 0 }]);
});

const lost = [{ ...drive, seconds: 20, ms: FAST }, { graphicsStop: 'for good' }];

test('graphics that stop for good count as a try that did not work: three smooth visits at Low with smaller pictures, then the usual level', async () => {
  // (with nothing to draw the frames are fast: they must not send the next visit up to High)
  let seen = await visit({ visit: [...lost, { seconds: 200, ms: FAST, note: 'end' }, { ends: true }] });
  assert.deepEqual([seen.level, seen.lighter], ['medium', false]);
  assert.deepEqual([stored(seen), tries(seen), seen.log[0].steps], ['low', { failed: 1, smooth: 0, light: true }, []]);
  for (let n = 1; n <= 3; n++) {
    seen = await again(seen, { visit: smoothDrive });
    assert.deepEqual([seen.level, seen.source, seen.lighter], ['low', 'auto', true], `visit ${n} after it`);
  }
  // the try: a loss makes the wait longer, frames that are too slow leave the pictures small, and a good one ends it
  const next = seen, good = await again(next, { visit: smoothDrive });
  assert.deepEqual([good.level, good.lighter, stored(good) === 'low', tries(good)], ['medium', false, false, { failed: 0, smooth: 0 }]);
  const twice = await again(next, { visit: lost });
  assert.deepEqual([stored(twice), tries(twice)], ['low', { failed: 2, smooth: 0, light: true }]);
  assert.deepEqual(tries(await again(next, { visit: slowDrive })), { failed: 2, smooth: 0, light: true });
  const stopped = await again(await again(next, { visit: [{ ...drive, seconds: 5, ms: FAST }] }), { visit: [] });
  assert.deepEqual([stopped.level, stopped.lighter], ['low', true], 'a try that the system stopped');
});

test('a lighter visit whose graphics stop again was not a smooth one', async () => {
  let seen = await visit({ visit: [...lost, { ends: true }] });
  for (let n = 1; n <= 2; n++) seen = await again(seen, { visit: smoothDrive });
  assert.deepEqual(tries(seen), { failed: 1, smooth: 2, light: true });
  seen = await again(seen, { visit: [...smoothDrive.slice(0, 1), { graphicsStop: 'for good' }, { ends: true }] });
  assert.deepEqual([stored(seen), tries(seen)], ['low', { failed: 1, smooth: 0, light: true }], 'the wait begins anew');
});

test('behind the start menu, before anybody has pressed, a stop counts as it does in the game', () => {
  const map = new Map([[LEVEL, 'low'], [TRIES_KEY, '{"failed":1,"smooth":1,"light":true}']]), page = createTries(storageOf(map), LEVEL);
  page.stopped(true); page.begin(); page.stopped(true);
  assert.deepEqual([map.get(LEVEL), JSON.parse(map.get(TRIES_KEY))], ['low', { failed: 1, smooth: 0, light: true }]);
});

test('one visit fails once: too slow and then without graphics, or a pause in a try and then the button', async () => {
  const slow = await visit({ visit: [...slowDrive.slice(0, 1), { graphicsStop: 'for good' }, { triesAgain: true }, { ends: true }] });
  assert.deepEqual([slow.log[0].level, stored(slow), tries(slow)], ['low', 'low', { failed: 1, smooth: 0, light: true }]);
  const next = [[LEVEL, 'medium'], [TRIES_KEY, '{"failed":1,"smooth":0,"try":"next"}']];
  const paused = await visit({ stored: next, visit: [{ ...drive, seconds: 5, ms: FAST }, { graphicsStop: true }, { triesAgain: true }, { ends: true }] });
  assert.deepEqual([paused.level, stored(paused), tries(paused)], ['medium', 'low', { failed: 2, smooth: 0, light: true }]);
});

test('a tab that is opened again, or a computer that wakes, shows a stop of the time before: it lowers nothing', async () => {
  const away = [{ ...drive, seconds: 20, ms: FAST }, { hidden: true, focus: false }, { seconds: 600, ms: 1000 }, { hidden: false, focus: true }];
  const woke = await visit({ visit: [...away, { graphicsStop: 'for good' }, { ends: true }] });
  assert.deepEqual([woke.level, woke.stored], ['medium', []]);
  const later = await visit({ visit: [...away, { seconds: 10, ms: FAST }, { graphicsStop: 'for good' }, { ends: true }] });
  assert.deepEqual(tries(later), { failed: 1, smooth: 0, light: true }, 'ten seconds later it is a stop like any other');
  // (a try of Medium goes on when its page is seen again: a stop of the time before is no answer to it)
  const next = [[LEVEL, 'medium'], [TRIES_KEY, '{"failed":1,"smooth":0,"try":"next","light":true}']], tried = await visit({ stored: next, visit: [...away, { graphicsStop: 'for good' }, { ends: true }] });
  assert.deepEqual([tried.level, tried.stored], ['medium', next], 'the next visit is the try');
});

test('graphics that come back by themselves, or stop while nobody sees the page, lower nothing', async () => {
  const away = [{ ...drive, seconds: 20, ms: FAST }, { hidden: true, focus: false }, { graphicsStop: 'for good' }, { ends: true }];
  for (const part of [away, [{ ...drive, seconds: 20, ms: FAST }, { graphicsStop: true }, { ends: true }]]) {
    const seen = await visit({ visit: part });
    assert.deepEqual([seen.level, seen.stored], ['medium', []]);
  }
});

test('"Try again" starts lighter on Auto, also on a weak graphics chip and when the graphics might still come back', async () => {
  const press = [...lost, { triesAgain: true }, { ends: true }];
  const reload = (seen, options) => again(seen, { search: seen.search.slice(1), state: seen.state, visit: [], ...options });
  let seen = await visit({ visit: press });
  assert.deepEqual([tries(seen).failed, seen.log], [1, ['loads again']], 'the loss and the press count once');
  seen = await reload(seen);
  assert.deepEqual([seen.level, seen.source, seen.lighter], ['low', 'auto', true]);
  // it came back by itself, but not soon enough for the player
  const early = await reload(await visit({ visit: [{ ...drive, seconds: 5, ms: FAST }, { graphicsStop: true }, { triesAgain: true }, { ends: true }] }));
  assert.deepEqual([early.level, early.source, early.lighter], ['low', 'auto', true]);
  // Low by its graphics chip: smaller pictures until three visits were smooth
  let weak = await reload(await visit({ gpu: 'Intel Iris', visit: press }), { gpu: 'Intel Iris' });
  assert.deepEqual([weak.level, weak.source, weak.lighter], ['low', 'auto', true]);
  for (let n = 0; n < 3; n++) weak = await again(weak, { gpu: 'Intel Iris', visit: smoothDrive });
  const usual = await again(weak, { gpu: 'Intel Iris', visit: smoothDrive });
  assert.deepEqual([weak.lighter, usual.level, usual.lighter, tries(usual)], [true, 'low', false, { failed: 0, smooth: 0 }], 'the try of its usual Low was good');
});

test('a level that the player chose stays saved: one address says Low, and the next visit has the saved level again', async () => {
  const high = [['fogcity.quality', 'high']];
  const seen = await visit({ stored: high, visit: [...lost, { triesAgain: true }, { ends: true }] });
  assert.deepEqual([seen.level, seen.source, seen.stored], ['high', 'saved', high]);
  const next = await again(seen, { search: seen.search.slice(1), state: seen.state, visit: [{ ...lost[0], note: 'end' }, { ends: true }] });
  assert.deepEqual([next.level, next.lighter, next.stored], ['low', true, high]);
  const later = await again(next, { visit: [] });
  assert.deepEqual([later.level, later.source, later.lighter], ['high', 'saved', false]);
  // the same page loaded again, or brought back by the browser with its tab: a new visit too
  const same = (seen, options) => again(seen, { search: seen.search.slice(1), state: seen.state, visit: [], ...options });
  const loaded = await same(next);
  assert.deepEqual([loaded.level, loaded.source, loaded.lighter, /quality=/.test(loaded.search)], ['high', 'saved', false, false]);
  // it stopped again, and the button starts it lighter again
  const twice = await same(await same(seen, { visit: [...lost, { triesAgain: true }, { ends: true }] }));
  assert.deepEqual([twice.level, twice.lighter, twice.stored, (await same(twice)).level], ['low', true, high, 'high']);
  // an address that names Medium names it again
  const named = await same(await visit({ search: 'quality=medium', visit: [...lost, { triesAgain: true }, { ends: true }] })), back = await same(named);
  assert.deepEqual([named.level, named.lighter, back.level, back.source, back.lighter], ['low', true, 'medium', 'flag', false]);
  // a link with Low in it is an ordinary Low
  const link = await visit({ search: 'quality=low', visit: [] });
  assert.deepEqual([link.level, link.lighter], ['low', false]);
});

test('a browser that keeps nothing starts lighter once, and on Auto after that', async () => {
  const seen = await visit({ refuses: true, visit: [...lost, { triesAgain: true }, { ends: true }] });
  const next = await visit({ refuses: true, search: seen.search.slice(1), state: seen.state, visit: [] });
  const last = await visit({ refuses: true, search: next.search.slice(1), state: next.state, visit: [] });
  assert.deepEqual([seen, next, last].map(({ level, source, lighter }) => [level, source, lighter]), [['medium', 'auto', false], ['low', 'flag', true], ['medium', 'auto', false]]);
});

test('a phone or tablet is at its lightest already; one whose player picked more starts there once', async () => {
  const seen = await visit({ touch: 5, search: 'geomFree=0', visit: [...lost, { ends: true }] });
  assert.deepEqual([seen.level, seen.lighter, seen.stored], ['low', false, []]);
  const medium = [['fogcity.quality', 'medium']], picked = await visit({ touch: 5, stored: medium, visit: [...lost, { triesAgain: true }, { ends: true }] });
  const next = await again(picked, { touch: 5, search: `${picked.search.slice(1)}&geomFree=0`, state: picked.state, visit: [] });
  assert.deepEqual([picked.level, next.level, next.lighter, next.stored], ['medium', 'low', true, medium]);
});

test('main.js gives the watch its own way to fit the picture to the window, and keeps the smaller picture on a resize', () => {
  const main = readFileSync(new URL('../main.js', import.meta.url), 'utf8');
  assert.match(main, /\bairPerf\.fit = resizeView;/);
  assert.match(main, /frameRatio\([^;]*airPerf\.dropped === true\)/);
});

test('a window that is not in front is not judged', async () => {
  const seen = await visit({ visit: [{ ...drive, focus: false, seconds: 180, ms: 100, note: 'behind' }, { ends: true }] });
  assert.deepEqual([seen.log[0].steps, stored(seen)], [[], null]);
  const smooth = await visit({ stored: [[LEVEL, 'low'], [TRIES_KEY, '{"failed":1,"smooth":0}']], visit: [{ ...drive, focus: false, seconds: 60, ms: FAST }, { ends: true }] });
  assert.equal(JSON.parse(new Map(smooth.stored).get(TRIES_KEY)).smooth, 0);
});

test('a display that sleeps is no slow computer, and no smooth one', async () => {
  const gap = 600; // (seconds without a picture)
  for (const [what, asleep] of [['one picture a second', { seconds: 90, ms: 1000 }], ['none for ten minutes, again and again', { seconds: 5 * gap, ms: gap * 1000 }], ['a gap in every fourth second', { seconds: 200, ms: [...Array(180).fill(FAST), 1000] }]]) {
    const seen = await visit({ visit: [{ ...drive, seconds: 16, ms: FAST }, asleep, { seconds: 8, ms: 40, note: 'end' }, { ends: true }] });
    assert.deepEqual([seen.log[0].steps.filter((step) => step !== 'raise'), stored(seen) === 'low'], [[], false], what);
  }
});

test('a try that nobody sees any more is over: a page that is stopped behind other windows did not fail', async () => {
  const before = [[LEVEL, 'low'], [TRIES_KEY, '{"failed":2,"smooth":5}']], next = [[LEVEL, 'medium'], [TRIES_KEY, '{"failed":2,"smooth":0,"try":"next"}']];
  const good = { ...drive, seconds: 60, ms: FAST }, away = { hidden: true, focus: false, note: 'away' }, here = { hidden: false, focus: true, note: 'here' };
  // it ran smoothly, went behind another window, and was stopped there
  const stopped = await visit({ stored: next, visit: [good, away] });
  assert.equal((await again(stopped, { visit: [] })).level === 'low', false);
  assert.deepEqual(tries(stopped), { failed: 0, smooth: 0 });
  // it was too short to tell: the try is made again
  assert.deepEqual(tries(await visit({ stored: next, visit: [{ ...drive, seconds: 5, ms: FAST }, away] })), { failed: 2, smooth: 0, try: 'next' });
  // it comes to the front again: the try goes on, and counts when it is stopped there
  const back = await visit({ stored: next, visit: [good, away, here] });
  assert.equal(tries(back).try, 'good');
  assert.equal((await again(back, { visit: [] })).level, 'low');
  // graphics that stopped while nobody saw it
  assert.equal(stored(await visit({ stored: next, visit: [good, away, { graphicsStop: true }, here, { ends: true }] })) === 'low', false);
  // a page that starts behind another window is the try once it is seen
  const late = await visit({ stored: next, visit: [{ hidden: true, note: 'behind' }, { hidden: false, note: 'seen' }] });
  assert.deepEqual(late.log.map((l) => JSON.parse(l.tries).try), ['next', 'open']);
  // a second tab: the first one is hidden when it opens, so the try has not failed; and what the second one writes stays
  const second = await visit({ stored: (await visit({ stored: next, visit: [good, away] })).stored, visit: [] });
  assert.notEqual(second.level, 'low');
  const other = await visit({ stored: next, visit: [good, away, { writes: before }, here, { ends: true }] });
  assert.deepEqual([stored(other), tries(other)], ['low', { failed: 2, smooth: 5 }]);
});

test('a try is good only when the full picture was smooth', async () => {
  const seen = await visit({ stored: [[LEVEL, 'low']], visit: [{ ...drive, seconds: 50, ms: { full: 40, one: 30, both: FAST } }, { ends: true }] });
  assert.equal(seen.level, 'medium');
  assert.deepEqual([stored(seen), tries(seen)], ['medium', { failed: 0, smooth: 0, try: 'next' }], 'the player left before it was known: the try is made again');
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

// (High draws more than the step up in a visit at Medium has tried: more pixels, and on a Mac more samples)
test('a computer that is quick at Medium and too slow at High starts there again only after three quick visits (#969)', async () => {
  let seen = await visit({ visit: smoothDrive });
  const levels = [seen.level];
  while (levels.length < 6) { seen = await again(seen, { visit: stored(seen) === 'high' ? slowDrive : smoothDrive }); levels.push(seen.level); }
  assert.deepEqual(levels, ['medium', 'high', 'medium', 'medium', 'medium', 'high']);
});

/** Visits in one browser, each with its beginning and its end. quick(): visits at Medium that were fast enough for High, until one starts there. */
function visits(map = new Map()) {
  const at = (what, end = true) => { const tries = createTries(storageOf(map), LEVEL), level = tries.next(); tries.begin(); assert.equal(map.get(LEVEL) ?? null, level); what(tries); if (end) tries.end(); };
  const quick = () => { let n = 0; do { at((tries) => { tries.smooth('medium'); tries.raise(); }); n++; } while (map.get(LEVEL) !== 'high'); return n; };
  return { map, at, quick };
}

test('the waits between two visits at High that were too slow grow: 3, 6, 12, 24 quick visits', () => {
  const { map, at, quick } = visits(), waits = [quick()];
  for (let n = 0; n < 5; n++) { at((tries) => tries.lower('medium')); waits.push(quick()); }
  assert.deepEqual(waits, [1, 3, 6, 12, 24, 24]);
  // (smooth at first and too slow later in the same visit: too slow all the same)
  at((tries) => { tries.smooth('high'); tries.lower('medium'); });
  assert.equal(quick(), 24);
  // a visit at High that stays smooth ends it
  at((tries) => tries.smooth('high'));
  assert.equal(map.get(LEVEL), 'high');
  at((tries) => tries.lower('medium'));
  assert.equal(quick(), 3);
});

test('High again after it was too slow is a try, as Medium is after Low: one without a normal end failed, one too short to tell is made again', () => {
  const { map, at, quick } = visits();
  quick();
  at(() => {}, false); // (the first visit at High is no try: a browser that is quit with the game in it says nothing)
  at((tries) => tries.lower('medium'));
  quick();
  at(() => {}); // (left at once)
  assert.equal(map.get(LEVEL), 'high');
  at((tries) => tries.smooth('high'), false); // (the browser stops the page)
  at(() => {});
  assert.equal(map.get(LEVEL), 'medium');
  assert.equal(quick(), 6);
});

test('what the watch takes back leaves the count of High as it was, and a time at Low does not forget it', () => {
  const { map, at, quick } = visits(new Map([[LEVEL, 'high']]));
  at((tries) => {
    const before = [...map], takeBack = tries.lower('medium');
    assert.equal(map.get(LEVEL), 'medium');
    assert.equal(takeBack(), true); // (three good minutes later in the same visit)
    assert.deepEqual([...map], before);
    tries.lower('medium');
  });
  at((tries) => { const before = [...map]; assert.equal(tries.raise()(), true); assert.deepEqual([...map], before); }); // (the step up was too slow in its own visit)
  at((tries) => tries.lower('low'));
  while (map.get(LEVEL) === 'low') at((tries) => tries.smooth('low'));
  assert.equal(quick(), 3); // (the first of them is the try of Medium)
  at((tries) => tries.lower('medium')); // (six quick visits now)
  // one try at a time: the visit that shows that Medium works starts no try of High, however many quick ones there were before
  for (let n = 0; n < 5; n++) at((tries) => tries.raise());
  at((tries) => tries.lower('low'));
  while (map.get(LEVEL) === 'low') at((tries) => tries.smooth('low'));
  at((tries) => { tries.smooth('medium'); tries.raise(); });
  assert.deepEqual([map.get(LEVEL), JSON.parse(map.get(TRIES_KEY))], ['medium', { failed: 0, smooth: 0, high: 2, quick: 6 }]);
  assert.equal(quick(), 1);
  at((tries) => tries.stopped(false, 'high')); // (graphics that came back by themselves in a try of High: Medium)
  assert.deepEqual([map.get(LEVEL), JSON.parse(map.get(TRIES_KEY))], ['medium', { failed: 0, smooth: 0, high: 3, quick: 0 }]);
});

test('graphics that stop at High: the lighter visits are as they were, and High waits like one that was too slow (#969)', async () => {
  const { map, at, quick } = visits(), now = () => [map.get(LEVEL), JSON.parse(map.get(TRIES_KEY))];
  const lighter = () => { let n = 0; for (; map.get(LEVEL) === 'low'; n++) at((tries) => { assert.equal(tries.light(), true); tries.smooth('low'); }); return n; };
  quick(); // (the first visit at High is no try)
  at((tries) => tries.stopped(true, 'high'));
  assert.deepEqual(now(), ['low', { failed: 1, smooth: 0, light: true, high: 1, quick: 0 }]);
  assert.deepEqual([lighter(), quick()], [3, 3]);
  assert.deepEqual(now(), ['high', { failed: 0, smooth: 0, try: 'next', high: 1, quick: 3, top: true }]); // (whole pictures again)
  // a try of High counts once in a visit, whatever came first
  for (const [wait, stop] of [[6, [(tries) => tries.stopped(true, 'high')]], [12, [(tries) => tries.stopped(false, 'high'), (tries) => tries.stopped(true, 'high')]], [24, [(tries) => tries.lower('medium'), (tries) => tries.stopped(true, 'high')]]]) {
    at((tries) => { for (const step of stop) step(tries); });
    assert.deepEqual(now(), ['low', { failed: 1, smooth: 0, light: true, high: SMOOTH_VISITS.indexOf(wait), quick: 0 }]);
    assert.deepEqual([lighter(), quick()], [3, wait]);
  }
  // the whole game: a strong graphics chip begins at High with nothing stored, and the button after a pause counts like a stop for good
  for (const stop of [[{ graphicsStop: 'for good' }], [{ graphicsStop: true }, { triesAgain: true }]]) {
    const strong = await visit({ gpu: 'Apple M5 Max', visit: [{ ...drive, seconds: 5, ms: FAST }, ...stop, { ends: true }] });
    assert.deepEqual([strong.level, stored(strong), tries(strong)], ['high', 'low', { failed: 1, smooth: 0, light: true, high: 1, quick: 0 }]);
  }
});

test('a try of High is a visit at High like any other: its picture changes at the same moments, and a smooth one ends the count (#969)', async () => {
  const usual = [[LEVEL, 'high']], attempt = [...usual, [TRIES_KEY, '{"failed":0,"smooth":0,"try":"next","high":1,"quick":3,"top":true}']];
  for (const [first, then] of [[SLOW, SLOW], [SLOW, FAST], [FAST, FAST]]) {
    const drives = { visit: [{ ...drive, seconds: 60, ms: first }, { seconds: 75, ms: then }, { ends: true }] };
    const one = await visit({ stored: usual, ...drives }), other = await visit({ stored: attempt, ...drives });
    assert.deepEqual([one.level, other.level, other.story], ['high', 'high', one.story]);
    assert.deepEqual([stored(other), tries(other)?.high], then === SLOW ? ['medium', 2] : ['high', undefined]);
  }
  // a visit that ends before the watch has judged it changes nothing
  const counted = [[LEVEL, 'medium'], [TRIES_KEY, '{"failed":0,"smooth":0,"high":2,"quick":4}']], short = { visit: [{ ...drive, seconds: 12, ms: FAST }, { ends: true }] };
  for (const before of [counted, attempt]) assert.deepEqual((await visit({ stored: before, ...short })).stored, before);
});

test('a browser that refuses storage, or holds something else there, stops nothing', () => {
  const refuses = createTries({ getItem() { throw Error('refused'); }, setItem() { throw Error('refused'); } }, LEVEL);
  for (const run of [() => refuses.begin(), () => refuses.smooth('low'), () => refuses.smooth('medium'), () => refuses.lower('low'), () => refuses.lower('medium'), () => refuses.stopped(), () => refuses.end()]) assert.doesNotThrow(run);
  for (const odd of ['', 'x', '7', 'null', '[]', '{"failed":-3,"smooth":"a","try":"later"}', '{"failed":0,"smooth":0,"high":"a","quick":-2}']) {
    const map = new Map([[TRIES_KEY, odd], [LEVEL, 'low']]), tries = createTries(storageOf(map), LEVEL);
    assert.doesNotThrow(() => { tries.begin(); tries.smooth('low'); tries.raise(); tries.lower('medium'); tries.end(); }, odd);
  }
});

test('smooth and slow windows: what counts for the way back and for the next visit', () => {
  assert.equal(smoothWindow(Array(180).fill(FAST)), true);
  assert.equal(smoothWindow(Array(150).fill(20)), true, 'a screen of 50 pictures a second');
  assert.equal(smoothWindow(Array.from({ length: 180 }, (_, i) => (i % 60 === 0 ? 120 : FAST))), true, 'a long frame each second');
  assert.equal(smoothWindow(Array.from({ length: 180 }, (_, i) => (i % 5 === 0 ? 50 : FAST))), false, '43 pictures a second');
  assert.equal(smoothWindow(Array(40).fill(FAST)), false, 'too few frames');
  const window = { ms: 3000, slow: false, smooth: false, driving: true, programs: false, step: 2 };
  const feed = (way, n, more) => { let last; for (let i = 0; i < n; i++) last = way.window({ ...window, ...more }); return last; };
  const minute = STEADY_MS / 3000;
  // a minute of driving with the smaller picture; windows with many programs count for nothing
  const small = createWayBack();
  assert.equal(feed(small, minute - 1).lower, false);
  assert.equal(feed(small, 40, { programs: true }).lower, false);
  assert.equal(feed(small, 1).lower, true);
  assert.equal(feed(small, 40).lower, false, 'said once');
  // a minute of which a quarter was not smooth, and never one in which only programs were in the way
  const cycle = (way, n, ...parts) => { const seen = []; for (let i = 0; i < n; i++) for (const more of parts) seen.push(way.window({ ...window, ...more })); return { lower: seen.some((v) => v.lower), back: seen.some((v) => v.back) }; };
  const smooth = { smooth: true }, rough = {}, news = { slow: true, programs: true };
  assert.deepEqual(cycle(createWayBack(), 7, smooth, smooth, rough), { lower: true, back: false }, 'two of three smooth');
  assert.deepEqual(cycle(createWayBack(), 4, smooth, smooth, smooth, rough), { lower: false, back: true }, 'three of four: the full picture gets its trial');
  assert.deepEqual(cycle(createWayBack({ handheld: true }), 60, smooth, smooth, smooth, smooth, news), { lower: false, back: false }, 'bursts of programs');
  assert.deepEqual(cycle(createWayBack(), 2, smooth, smooth, smooth, news), { lower: false, back: true }, 'they do not put the way back off');
  // the full picture, and the menu, are no reason
  for (const more of [{ step: 0 }, { step: 0, slow: true }, { driving: false }]) assert.equal(feed(createWayBack(), 3 * minute, more).lower, false);
  // a trial that began in the menu says nothing about the drive after it
  const fly = createWayBack();
  assert.equal(feed(fly, 5, { smooth: true, driving: false }).back, true);
  feed(fly, 3, { step: 0, slow: true });
  assert.equal(fly.stepped(), false);
  // the same in a drive does; and then no minutes in the menu take it back, but three of driving
  const road = createWayBack();
  assert.equal(feed(road, 5, { smooth: true }).back, true);
  feed(road, 3, { step: 0, slow: true });
  assert.equal(road.stepped(), true);
  assert.equal(feed(road, 19, { smooth: true }).back, false);
  assert.equal(feed(road, 1, { smooth: true }).back, true, 'after a minute');
  assert.equal(feed(road, 200, { step: 0, smooth: true, driving: false }).held, false);
  assert.equal(feed(road, 59, { step: 0, smooth: true }).held, false);
  assert.deepEqual([feed(road, 1, { step: 0, smooth: true }).held, road.info().lowered], [true, false]);
  // the way back of a phone is its own (governor.js: the trial of a pixel ratio)
  const phone = createWayBack({ handheld: true });
  assert.equal(feed(phone, 9, { smooth: true }).back, false);
});
