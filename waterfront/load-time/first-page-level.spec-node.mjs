// The first page reads the picture level. Until the game begins to load (behind the menu, or with Start race: menu-starts/online.js) it leaves no
// trace of that: not in the address, which somebody may copy for a friend, and not in the tries of the way back up from Low (quality-tries.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { Worker } from 'node:worker_threads';
import { TRIES_KEY } from './quality-tries.mjs';

const LEVEL = 'fogcity.quality.auto', M3 = 'Apple M3', MAX = 'Apple M5 Max', INTEL = 'Intel(R) Iris(R) Xe Graphics';
/** Somebody opens the first page, and the game begins to load (the real quality.js, with a made-up browser). */
function visit(options) {
  const worker = new Worker(new URL('../air-perf/way-back-visit.mjs', import.meta.url), { workerData: { gpu: M3, stored: [], visit: [], firstPage: true, ...options } });
  return new Promise((done, stop) => worker.once('message', done).once('error', stop)).finally(() => worker.terminate());
}
const flag = (search) => new URLSearchParams(search).get('quality');
const tries = (stored) => JSON.parse(new Map(stored).get(TRIES_KEY) ?? 'null');

test('the address stays as it came until the game loads, and the first page knows the level that the game will have', async () => {
  for (const [gpu, level] of [[INTEL, 'low'], [M3, 'medium'], [MAX, 'high']]) {
    const { page, ...game } = await visit({ gpu });
    assert.deepEqual([flag(page.search), page.state, page.level, page.game], [null, null, level, level === 'high' ? null : level], gpu);
    assert.deepEqual([game.level, flag(game.search)], [level, page.game], gpu);
    assert.deepEqual(game.state?.fcAutoQuality ?? null, page.game, 'the game knows it for its own');
  }
});

test('a level that somebody chose stays, on both pages', async () => {
  const link = await visit({ gpu: MAX, search: 'quality=low' });
  assert.deepEqual([flag(link.page.search), link.page.level, link.level, link.source], ['low', 'low', 'low', 'flag']);
  const saved = await visit({ gpu: MAX, stored: [['fogcity.quality', 'medium']] });
  assert.deepEqual([flag(saved.page.search), saved.page.level, flag(saved.search), saved.source, saved.state], [null, 'medium', 'medium', 'saved', null]);
});

test('a page that loads again drops the level of its last game from the address at once', async () => {
  const { page, ...game } = await visit({ search: 'quality=low', state: { fcAutoQuality: 'low' } });
  assert.deepEqual([flag(page.search), page.level], [null, 'medium']);
  assert.deepEqual([flag(game.search), game.state.fcAutoQuality], ['medium', 'medium']);
});

test('to look at the first page uses up no try of the way back up from Low', async () => {
  const next = [[LEVEL, 'medium'], [TRIES_KEY, JSON.stringify({ failed: 1, smooth: 0, try: 'next' })]];
  const { page, ...game } = await visit({ gpu: MAX, stored: next });
  assert.deepEqual([page.stored, page.level], [next, 'medium']);
  assert.deepEqual([game.level, tries(game.stored)], ['medium', { failed: 1, smooth: 0, try: 'open' }]);
});

test('what the start of the game will make of the tries, the first page knows before', async () => {
  // (a Low from before there were tries gets one at once; a try without a normal end has failed)
  const old = await visit({ gpu: MAX, stored: [[LEVEL, 'low']] });
  assert.deepEqual([old.page.level, old.page.stored, old.level], ['medium', [[LEVEL, 'low']], 'medium']);
  const stopped = [[LEVEL, 'medium'], [TRIES_KEY, JSON.stringify({ failed: 0, smooth: 0, try: 'open' })]];
  const failed = await visit({ gpu: MAX, stored: stopped });
  assert.deepEqual([failed.page.level, failed.page.stored, failed.level, tries(failed.stored)], ['low', stopped, 'low', { failed: 1, smooth: 0 }]);
  // (a try of High that had no normal end: Medium, not Low)
  const high = [[LEVEL, 'high'], [TRIES_KEY, JSON.stringify({ failed: 0, smooth: 0, try: 'open', high: 1, quick: 0, top: true })]];
  const slower = await visit({ gpu: MAX, stored: high });
  assert.deepEqual([slower.page.level, slower.page.stored, slower.level, tries(slower.stored)], ['medium', high, 'medium', { failed: 0, smooth: 0, high: 2, quick: 0 }]);
});

test('another tab changed the level while somebody looked at the first page: the game takes the new one', async () => {
  const { page, ...game } = await visit({ firstPage: { writes: [[LEVEL, 'low'], [TRIES_KEY, JSON.stringify({ failed: 1, smooth: 0 })]] } });
  assert.equal(page.level, 'medium');
  assert.deepEqual([game.level, flag(game.search), game.state.fcAutoQuality], ['low', 'low', 'low']);
});

test('the game began to load before this part of the page came, and the offer still stands: the level is fixed at once', async () => {
  // (a phone had the sky and the sun shadows of the best computer: nothing said its level to the game, because the word that the game loads was over)
  for (const [gpu, level] of [[INTEL, 'low'], [M3, 'medium'], [MAX, 'high']]) {
    const { page, ...game } = await visit({ gpu, firstPage: { begun: true } });
    const said = level === 'high' ? null : level;
    assert.deepEqual([flag(page.search), page.level, flag(game.search), game.state?.fcAutoQuality ?? null], [said, level, said, said], gpu);
  }
  const { page } = await visit({ gpu: MAX, stored: [[LEVEL, 'medium'], [TRIES_KEY, JSON.stringify({ failed: 1, smooth: 0, try: 'next' })]], firstPage: { begun: true } });
  assert.deepEqual(tries(page.stored), { failed: 1, smooth: 0, try: 'open' }, 'the visit counts for the way back up');
});
