import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COMPARE_TEXTS } from '../graphics-check/shadow-compare.mjs';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AT_LOW, PHOTO_MS, joinStarts, listOf, playsOf, withJoined, writeLists } from './program-files.mjs';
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

test('the recorded lists hold only programs that three.js makes: nobody asks for the game\'s own small ones, and they would be made twice', () => {
  const all = JSON.parse(readFileSync(new URL('./programs.json', import.meta.url), 'utf8')), texts = readTexts(all);
  for (const [, pixel] of all.programs) assert.ok(texts[pixel].includes('#define SHADER_TYPE '), texts[pixel].slice(0, 200));
});

test('each start has a second list, for the lowest picture level: there the game draws straight to the screen', async () => {
  const all = JSON.parse(readFileSync(new URL('./programs.json', import.meta.url), 'utf8')), ids = Object.keys(all.starts), usual = ids.filter((id) => !id.endsWith(AT_LOW));
  assert.deepEqual(ids, [...usual, ...usual.map((id) => id + AT_LOW)]);
  for (const id of usual) {
    const high = listOf(all, id), low = listOf(all, id + AT_LOW), samples = ({ states }) => new Set(states.map((s) => s.into.at[0x8ce0]?.[1]));
    assert.ok(low.photo > 50 && low.photo <= low.programs.length, `${id}: the photo waits for ${low.photo} of ${low.programs.length}`);
    assert.ok(samples(high).has(4) && !samples(low).has(4), `${id}: a picture with four samples a point is for the better levels`);
    // (a program without a state is only linked, and the chip makes its own version of it in the drive)
    assert.ok(low.programs.every((p) => p.length > 3), id);
  }
  // The build gives each its file. The joined pixel texts are for a better level.
  const dist = mkdtempSync(join(tmpdir(), 'lists-')), ferry = Object.fromEntries(ids.filter((id) => /^ferry/.test(id)).map((id) => [id, all.starts[id]]));
  const { mkdir } = await import('node:fs/promises');
  try {
    await mkdir(join(dist, 'assets'));
    const names = await writeLists({ ...all, starts: ferry }, dist), read = (id) => JSON.parse(readFileSync(join(dist, names[id]), 'utf8'));
    assert.deepEqual(Object.keys(names), ['ferry', 'ferry' + AT_LOW]);
    assert.ok(read('ferry').joined && !read('ferry' + AT_LOW).joined);
    assert.deepEqual(readPrograms(read('ferry' + AT_LOW)), readPrograms(listOf(all, 'ferry' + AT_LOW)));
  } finally { rmSync(dist, { recursive: true }); }
});

test('the page asks for the list of its level, and for each of them once', async () => {
  const build = readFileSync(new URL('../build.mjs', import.meta.url), 'utf8'), from = build.indexOf('window.__fcProgramList = (() => {'), text = build.slice(from, build.indexOf('})();', from) + 5).replace('${AT_LOW}', AT_LOW);
  const asked = [], window = { __fcStart: 'market', __fcPrograms: { market: './m.json', ['market' + AT_LOW]: './l.json' } };
  const get = async (file) => { asked.push(file); return { ok: file !== './l.json' || asked.length > 2, json: async () => file }; }, onceMore = (ask) => ask('', null);
  new Function('window', 'get', 'onceMore', 'navigator', 'matchMedia', text)(window, get, onceMore, { vendor: 'Google Inc.' }, () => ({ matches: false }));
  assert.deepEqual([await window.__fcProgramList('low'), await window.__fcProgramList()], ['./m.json', './m.json']);
  assert.deepEqual([await window.__fcProgramList('low', true), await window.__fcProgramList(undefined, true)], [null, './l.json'], 'a list that did not come is asked for again');
  assert.deepEqual(asked, ['./m.json', './l.json', './l.json']);
});
