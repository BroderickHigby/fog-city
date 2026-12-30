import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { COMPARE_TEXTS } from '../graphics-check/shadow-compare.mjs';
import { PHOTO_MS, joinStarts, listOf, playsOf, withJoined } from './program-files.mjs';
import { readPrograms, readTexts } from './program-list.mjs';

test('each start gets its own programs from the file of all of them, in its own order', () => {
  const state = (kind) => ({ kind, blend: null, mask: 15, cover: false, into: { at: {}, colors: [true] }, shape: [] });
  const program = (pixel, at, kind = 4) => ({ vertex: 'v', pixel, first: 'position', at, states: at === null ? [] : [state(kind)] });
  const plays = {
    ferry: { shownAt: 1000, seen: [program('road', 100), program('ferry', 200), program('car', 300), program('far', 1000 + PHOTO_MS + 1), program('never', null)] },
    market: { shownAt: 500, seen: [program('car', 50), program('tower', 60), program('road', 500 + PHOTO_MS, 1)] },
  };
  const all = JSON.parse(JSON.stringify(joinStarts(plays))), names = (list) => { const texts = readTexts(list); return list.programs.map(([, f]) => texts[f]); };
  assert.equal(all.programs.length, 5);
  assert.deepEqual(names(listOf(all, 'ferry')), ['road', 'ferry', 'car', 'far']);
  assert.equal(listOf(all, 'ferry').photo, 3);
  assert.deepEqual(names(listOf(all, 'market')), ['car', 'tower', 'road']);
  assert.equal(listOf(all, 'market').photo, 3);
  // (a program that two starts draw in two ways is made ready for both)
  const { programs, states } = listOf(all, 'market');
  assert.deepEqual(programs[2].slice(3).map((n) => states[n].kind).sort(), [1, 4]);
});

test('one start is played again: the others stay as they were', () => {
  const state = { kind: 4, blend: null, mask: 15, cover: false, into: { at: {}, colors: [true] }, shape: [] };
  const program = (pixel, at) => ({ vertex: 'v', pixel, first: null, at, states: [state] });
  const all = joinStarts({
    ferry: { shownAt: 1000, seen: [program('road', 100), program('ferry', 200), program('far', 1000 + PHOTO_MS + 1), program('farther', 1000 + PHOTO_MS + 2)] },
    market: { shownAt: 500, seen: [program('car', 50), program('road', 60)] },
  });
  const { ferry } = playsOf(JSON.parse(JSON.stringify(all))), next = joinStarts({ ferry, market: { shownAt: 9, seen: [program('new', 1)] } });
  const plain = (list) => { const texts = readTexts(list); return { photo: list.photo, programs: list.programs.map(([v, f, first, ...states]) => [texts[v], texts[f], first, states.map((n) => list.states[n])]) }; };
  assert.deepEqual(plain(listOf(next, 'ferry')), plain(listOf(all, 'ferry')));
  assert.deepEqual(plain(listOf(next, 'market')).programs.map(([, f]) => f), ['new']);
});

test('the page gets the joined pixel texts beside the own ones: each browser takes those that it is quicker with', () => {
  const list = listOf(JSON.parse(readFileSync(new URL('./programs.json', import.meta.url), 'utf8')), 'market'), both = JSON.parse(JSON.stringify(withJoined(list)));
  const own = readPrograms(list), plain = readPrograms(both), joined = readPrograms(both, true);
  assert.deepEqual(plain, own);
  assert.equal(joined.filter((p) => p.made).length, both.joined.programs.length);
  joined.forEach(({ made, cost, ...p }, i) => { assert.deepEqual({ ...p, cost: own[i].cost }, own[i]); if (made) assert.ok(made.vertex && made.pixel.includes('fcOn0') && made.on >= 0 && made.pixel !== p.pixel); });
  assert.deepEqual(readPrograms(list, true), own, 'a list without them');
  const size = (its) => JSON.stringify(its).length;
  assert.ok(size(both) < size(list) * 1.3, `${size(list)} and ${size(both)} characters`);
});

test('the recorded lists are without the small test of the chip: the page has made that one before it reads its list', () => {
  const texts = readTexts(JSON.parse(readFileSync(new URL('./programs.json', import.meta.url), 'utf8')));
  assert.ok(texts.length > 600);
  for (const text of COMPARE_TEXTS) assert.ok(!texts.includes(text));
});
