import assert from 'node:assert/strict';
import test from 'node:test';
import { backPay, readOld, BACK, OLD_KEYS } from './backpay.mjs';
import { createCareer } from './record.mjs';
import { RANKS, MAX_RANK } from './ranks.mjs';

const rival = (beats, rematch = null) => ({ beats, step: beats >= 3 ? 2 : beats ? 1 : 0, rematch, tries: 0 });
const seven = (...beats) => Object.fromEntries(['dax', 'priya', 'moss', 'juno', 'tobias', 'lark', 'wes'].map((id, i) => [id, rival(beats[i] ?? 0)]));
const part = (pay, kind) => pay.parts.find((p) => p.kind === kind) ?? null;

test('a new player has no back pay', () => {
  for (const old of [{}, undefined, null, 'x', { rides: 0, bests: {}, postcards: [], days: [], rivals: seven(), opening: { runs: 0, best: null, bestPlace: null } }]) {
    const pay = backPay(old);
    assert.equal(pay.xp, 0);
    assert.deepEqual(pay.parts, []);
    assert.deepEqual(pay.counts, { fares: 0, races: 0, wins: 0, runs: 0, dailies: 0 });
  }
});

test('fares, medals, postcards and daily shifts at today\'s prices', () => {
  const pay = backPay({
    rides: 14,
    bests: { 'jump-1': { score: 31, medal: 'gold', tries: 4 }, 'drift-beach': { score: 800, medal: 'bronze', tries: 1 }, 'trial-1': { score: 5, medal: null, tries: 30 } },
    postcards: ['pc-1', 'pc-2', 'pc-2'],
    days: ['2026-12-10', '2026-12-12', 'soon'],
  });
  assert.deepEqual(part(pay, 'fare'), { kind: 'fare', label: 'Fares', count: 14, xp: 14 * 80 });
  // (each challenge: 40 for the first run, 15 for each later one, ten of them at most)
  assert.deepEqual(part(pay, 'challenge'), { kind: 'challenge', label: 'Playground runs', count: 3, xp: (40 + 45) + 40 + (40 + 150) });
  assert.deepEqual(part(pay, 'medal'), { kind: 'medal', label: 'Medals', count: 2, xp: 800 + 150 });
  assert.deepEqual(part(pay, 'postcard'), { kind: 'postcard', label: 'Postcards', count: 2, xp: 120 });
  assert.deepEqual(part(pay, 'daily'), { kind: 'daily', label: 'Daily shifts', count: 2, xp: 800 });
  assert.equal(part(pay, 'race'), null);
  assert.equal(pay.xp, 1120 + 315 + 950 + 120 + 800);
  assert.deepEqual(pay.medals, { 'jump-1': 3, 'drift-beach': 1 });
  assert.deepEqual(pay.postcards, ['pc-1', 'pc-2']);
  assert.deepEqual(pay.days, ['2026-12-10', '2026-12-12']);
  assert.deepEqual(pay.counts, { fares: 14, races: 0, wins: 0, runs: 35, dailies: 2 });
});

test('races from the rival stories: beaten by all is a win, beaten by some a finish', () => {
  // (ten races: Dax beaten twice, Wes nine times)
  const pay = backPay({ rivals: seven(2, 3, 5, 4, 6, 5, 9), opening: { runs: 3, best: 88.2, bestPlace: 4 } });
  assert.deepEqual(pay.counts, { fares: 0, races: 9, wins: 2, runs: 0, dailies: 0 });
  assert.equal(part(pay, 'race').xp, 2 * 500 + 7 * 150);

  // (the opening race alone: three runs, the best of them won)
  const opening = backPay({ rivals: seven(), opening: { runs: 3, best: 80, bestPlace: 1 } });
  assert.deepEqual([opening.counts.races, opening.counts.wins, opening.xp], [3, 1, 500 + 2 * 150]);

  // (a rematch won is a win of its own, and not one of the field races)
  const rivals = seven(4, 1, 1, 1, 1, 1, 1);
  rivals.dax = rival(4, 'won');
  const rematch = backPay({ rivals });
  assert.deepEqual([rematch.counts.races, rematch.counts.wins, rematch.xp], [3 + 1, 1 + 1, 2 * 500 + 2 * 150]);

  // (fewer rivals on record than the field has: no win can be told from them)
  const few = backPay({ rivals: { dax: rival(5), wes: rival(7) } });
  assert.deepEqual([few.counts.races, few.counts.wins, few.xp], [7, 0, 7 * 150]);
});

test('the back pay is bounded: an edited record cannot buy the top rank', () => {
  const bests = Object.fromEntries(Array.from({ length: 5000 }, (_, i) => ['c' + i, { medal: 'gold', tries: 1e6 }]));
  const pay = backPay({
    rides: 1e9, bests, postcards: Array.from({ length: 5000 }, (_, i) => 'pc' + i),
    days: Array.from({ length: 400 }, (_, i) => '2026-' + String(1 + (i % 12)).padStart(2, '0') + '-' + String(1 + Math.floor(i / 12) % 28).padStart(2, '0')),
    rivals: Object.fromEntries(Array.from({ length: 50 }, (_, i) => ['r' + i, rival(1e6, 'won')])), opening: { runs: 1e6, bestPlace: 1 },
  });
  assert.equal(pay.counts.fares, BACK.fares);
  assert.equal(Object.keys(pay.medals).length, BACK.bests);
  assert.equal(pay.postcards.length, BACK.postcards);
  assert.ok(pay.days.length <= 60);
  assert.equal(pay.counts.wins, BACK.wins + BACK.rivals);
  assert.equal(pay.counts.races, BACK.races + BACK.rivals);
  assert.ok(pay.xp < RANKS[MAX_RANK - 1].xp * 0.6, pay.xp + ' XP is far from the top rank');
  for (const bad of [{ rides: -5, bests: [1, 2], postcards: 'all', days: {}, rivals: [3], opening: 7 }, { bests: { a: null, b: 'gold', c: { medal: 'platinum', tries: -1 } }, rivals: { dax: null } }]) {
    assert.doesNotThrow(() => backPay(bad));
  }
  assert.equal(backPay({ bests: { a: null, b: 'gold', c: { medal: 'platinum', tries: -1 } } }).xp, 40, 'one best with no medal known');
});

test('what back pay counted is not paid again by the career', () => {
  const career = createCareer(null);
  const pay = backPay({ rides: 3, bests: { 'jump-1': { medal: 'silver', tries: 2 } }, postcards: ['pc-1'], days: ['2026-12-12'] });
  assert.equal(career.backPay(pay), true);
  assert.equal(career.get().xp, pay.xp);
  assert.equal(career.take('challenge', { id: 'jump-1', medal: 'silver', isNew: false }).xp, 15);
  assert.equal(career.take('challenge', { id: 'jump-1', medal: 'gold', isNew: true }).xp, 40 + 400);
  assert.equal(career.take('postcard', { id: 'pc-1' }), null);
  assert.equal(career.take('daily', { day: '2026-12-12', streak: 1 }).xp, 100);
  assert.deepEqual([career.get().counts.fares, career.get().counts.runs, career.get().counts.dailies], [3, 2 + 2, 1 + 1]);
});

test('readOld takes each record from the game\'s hook', () => {
  const hooks = {
    playground: { state: () => ({ phase: 'free', bests: { 'jump-1': { score: 31, medal: 'gold', tries: 4 } } }) },
    album: { info: () => ({ open: false, found: ['pc-1', 'pc-2'], total: 40 }) },
    progress: { info: () => ({ store: { rivals: seven(1, 1, 1, 1, 1, 1, 1) } }) },
    sticky: { info: () => ({ store: { bestShift: 0, shifts: [], rides: 0, opening: { runs: 2, best: 90, bestPlace: 3 } } }) },
    daily: { info: () => ({ day: '2026-12-13', record: { days: { '2026-12-12': { best: 100, finishes: 1 } } } }) },
  };
  const old = readOld({ wallet: { cents: 5000, rides: 7, recent: {} }, hooks, storage: null });
  assert.equal(old.rides, 7);
  assert.deepEqual(Object.keys(old.bests), ['jump-1']);
  assert.deepEqual(old.postcards, ['pc-1', 'pc-2']);
  assert.deepEqual(old.days, ['2026-12-12']);
  assert.equal(old.rivals.dax.beats, 1);
  assert.deepEqual(old.opening, { runs: 2, best: 90, bestPlace: 3 });
  const pay = backPay(old);
  assert.equal(pay.xp, 7 * 80 + (40 + 45) + 800 + 120 + 400 + (500 + 150));
});

test('readOld reads a module\'s own store when its hook is missing or broken', () => {
  const store = new Map([
    [OLD_KEYS.playground, JSON.stringify({ bests: { 'drift-beach': { score: 9, medal: 'bronze', tries: 1 } }, runs: 1 })],
    [OLD_KEYS.album, JSON.stringify({ v: 1, found: { 'pc-9': { at: '2026-12-01T10:00:00.000Z' } }, roll: [] })],
    [OLD_KEYS.progress, JSON.stringify({ version: 1, rivals: seven(0, 0, 0, 0, 0, 0, 2) })],
    [OLD_KEYS.sticky, JSON.stringify({ bestShift: 0, shifts: [], 'opening-ferry-marina-v3': { runs: 1, best: 95, bestPlace: 6 }, name: null, rides: 0 })],
    [OLD_KEYS.daily, JSON.stringify({ version: 1, days: { '2026-12-11': { best: 1, finishes: 2 } }, lastDay: '2026-12-11', streak: 1 })],
  ]);
  let writes = 0;
  const storage = { getItem: (k) => store.get(k) ?? null, setItem() { writes++; } };
  const broken = { playground: { state() { throw new Error('not ready'); } }, album: { info: () => ({}) }, progress: null, daily: { info: () => null } };
  const old = readOld({ wallet: { rides: 2 }, hooks: broken, storage });
  assert.deepEqual(Object.keys(old.bests), ['drift-beach']);
  assert.deepEqual(old.postcards, ['pc-9']);
  assert.deepEqual(old.days, ['2026-12-11']);
  assert.equal(old.rivals.wes.beats, 2);
  assert.deepEqual(old.opening, { runs: 1, best: 95, bestPlace: 6 });
  assert.equal(writes, 0, 'read only');
  assert.equal(backPay(old).xp, 2 * 80 + 40 + 150 + 60 + 400 + 2 * 150);
});

test('readOld with nothing to read gives nothing, and never throws', () => {
  const empty = { rides: 0, bests: {}, postcards: [], days: [], rivals: {}, opening: null };
  assert.deepEqual(readOld(), empty);
  assert.deepEqual(readOld({ wallet: null, hooks: {}, storage: null }), empty);
  const bad = { getItem: () => '{{{' };
  assert.deepEqual(readOld({ wallet: { rides: 'many' }, hooks: {}, storage: bad }), empty);
  const throws = { getItem() { throw new Error('blocked'); } };
  assert.deepEqual(readOld({ wallet: { get rides() { throw new Error('x'); } }, hooks: {}, storage: throws }), empty);
  const odd = { getItem: (k) => (k === OLD_KEYS.album ? '{"v":1,"found":[1,2]}' : k === OLD_KEYS.playground ? '{"bests":"none"}' : '[]') };
  assert.equal(backPay(readOld({ hooks: {}, storage: odd })).xp, 0, 'records of the wrong shape count for nothing');
});
