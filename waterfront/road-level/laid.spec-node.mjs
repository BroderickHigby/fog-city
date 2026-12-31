// The drawn and the driven city read one laid ground, until one of them changes it, and only while somebody asks.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync, readdirSync } from 'node:fs';
import { setHeight } from '../../src/sim/world.ts';
import { keepSmallWhere, levelShare, levelSource, levelTile, restLevels, stats, stillLevel } from './index.mjs';

const shipped = id => JSON.parse(readFileSync(new URL(`../../public/tiles/sf/${id}.collider.json`, import.meta.url)));
/** The same tile twice, as the two worlds have it: equal numbers in different objects. */
const both = id => { const text = shipped(id); return [levelTile(structuredClone(text)).ground, levelTile(text).ground]; };
/** Long enough for everything that nobody asks for to be let go. */
const rest = () => { let n = 0; for (let i = 0; i < 40; i++) n += restLevels(); return n; };

test('a level tile is laid once for both cities, and each question gives its numbers', () => {
  const [drawn, driven] = both('t-14_9'), before = stats.laid;
  assert.equal(drawn.heights, driven.heights);
  assert.equal(drawn.sizes, driven.sizes);
  assert.equal(levelShare(drawn), levelShare(driven));
  assert.equal(stats.laid, before + 1);
  assert.equal(drawn.heights.length, 201 * 201);
  // (another ground at the same place has its own)
  const other = shipped('t-14_9');
  other.ground.heights[1300] += .01;
  assert.notEqual(levelTile(other).ground.heights, drawn.heights);
  assert.equal(stats.laid, before + 2);
});

test('where the streets decide is told without laying the tile, and the laid tile says the same', () => {
  for (const id of ['t-4_-1', 't-3_0', 't-12_9']) {
    const { ground } = levelTile(shipped(id)), before = stats.laid, early = levelShare(ground);
    assert.equal(stats.laid, before, id);
    assert.ok(early.some(v => v === 255) && early.some(v => v === 0), id);
    assert.ok(ground.heights.length === 201 * 201 && stats.laid === before + 1, id);
    assert.deepEqual(Array.from(levelShare(ground)), Array.from(early), id);
  }
});

test('who writes into a height gets a list of his own: the other city keeps the ground as it was', () => {
  const [drawn, driven] = both('t-14_9'), was = Array.from(drawn.heights), at = 77 * 201 + 90;
  setHeight(driven, at, 123.25);
  setHeight(driven, at + 1, 124.5);
  assert.deepEqual([driven.heights[at], driven.heights[at + 1], driven.heights[at + 2]], [123.25, 124.5, was[at + 2]]);
  assert.deepEqual(Array.from(drawn.heights), was);
  // (a copy of a field shares its list: it gets one of its own too)
  const copy = { ...drawn, x0: 0 };
  setHeight(copy, at, 1);
  assert.equal(copy.heights[at], 1);
  assert.deepEqual(Array.from(drawn.heights), was);
  // (and a copy that counts as level still, as a tile with a new shore line does, too: a race course grades it)
  const level = stillLevel({ ground: drawn }, { ground: { ...drawn } }).ground;
  assert.ok(levelSource(level));
  setHeight(level, at, 2);
  assert.equal(level.heights[at], 2);
  assert.deepEqual(Array.from(drawn.heights), was);
  // (the small triangles of the drawn city are its own)
  const sizes = Array.from(driven.sizes);
  assert.equal(keepSmallWhere(drawn, (x, z, h) => (x < drawn.x0 + 250 ? h + 1 : h)), true);
  assert.notDeepEqual(Array.from(drawn.sizes), sizes);
  assert.deepEqual(Array.from(driven.sizes), sizes);
});

test('lists that nobody asks for are let go, and come back with the same numbers', () => {
  const [drawn, driven] = both('t-13_9'), at = 100 * 201 + 100;
  const was = Array.from(drawn.heights), sizes = Array.from(drawn.sizes), share = Array.from(levelShare(drawn));
  setHeight(driven, at, 200.125);
  setHeight(driven, at + 7, 1 / 3); // (a list of 32-bit numbers: it comes back as it was kept)
  const graded = Array.from(driven.heights);
  // While somebody asks, the lists stay.
  const inUse = drawn.heights, own = driven.heights;
  for (let i = 0; i < 5; i++) { restLevels(); assert.equal(drawn.heights, inUse); assert.equal(driven.heights, own); }
  assert.ok(rest() >= 2, 'both lists are let go');
  assert.equal(drawn.level.heights, null);
  assert.equal(driven.own, null);
  assert.ok(driven.changes.at.length === 2, 'only what was written stays');
  assert.deepEqual(Array.from(driven.heights), graded);
  assert.deepEqual(Array.from(drawn.heights), was);
  assert.deepEqual(Array.from(drawn.sizes), sizes);
  assert.deepEqual(Array.from(levelShare(drawn)), share);
  // Written into again after a rest, and let go once more.
  rest();
  setHeight(driven, 5, -1);
  graded[5] = -1;
  assert.deepEqual(Array.from(driven.heights), graded);
  rest();
  assert.deepEqual(Array.from(driven.heights), graded);
  assert.equal(rest() > 0 && rest(), 0);
});

test('the ground below stays reachable: its heights on the fine lattice, and the cells that the streets moved', () => {
  const [field] = both('t-14_9'), { base, changed, original } = levelSource(field), { heights } = field;
  assert.equal(base.length, heights.length);
  assert.ok(changed.size > 100, 'moved cells ' + changed.size);
  for (const k of [0, 50, 113, 200]) for (const i of [0, 4, 77, 200]) if (k % 4 === 0 && i % 4 === 0) assert.equal(base[k * 201 + i], original.heights[k / 4 * 51 + i / 4]);
  rest();
  assert.deepEqual(Array.from(levelSource(field).base), Array.from(base));
});

test('a height is written with setHeight only: a line that writes into a list may write into both cities', () => {
  // (lincoln.mjs fills a field that it has just made)
  const own = new Set(['waterfront/city-surfaces/lincoln.mjs', 'src/sim/world.ts']), found = [], root = new URL('../../', import.meta.url);
  for (const dir of ['waterfront', 'src']) for (const file of readdirSync(new URL(dir, root), { recursive: true })) {
    if (!/\.(m?js|ts)$/.test(file) || /node_modules|spec-node|stations\.mjs/.test(file) || own.has(dir + '/' + file)) continue;
    const text = readFileSync(new URL(dir + '/' + file, root), 'utf8'), write = '\\[[^\\]]*\\]\\s*(=[^=]|[-+*]=|\\+\\+|--)';
    if (new RegExp('\\.heights' + write).test(text)) found.push(dir + '/' + file);
    // (nor into a list that was taken out of a ground by its name: const { heights, nx } = ground)
    else if (/\b(const|let)\s*(\w+\s*=[^;]*,\s*)?\{[^{}=]*\bheights\b(?!\s*:)[^{}]*\}\s*=/.test(text) && new RegExp('(^|[^.\\w])heights' + write, 'm').test(text)) found.push(dir + '/' + file);
  }
  assert.deepEqual(found, []);
});
