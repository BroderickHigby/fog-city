import { test } from 'node:test';
import assert from 'node:assert/strict';
import { listPrograms, packTexts, readPrograms, readTexts } from './program-list.mjs';

/** Texts that share pieces, as shaders do: whole parts, parts with a line changed, the same part twice, and short ones. */
function shaders(n) {
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647, pick = (list) => list[Math.floor(random() * list.length)];
  const parts = Array.from({ length: 12 }, (_, p) => Array.from({ length: 3 + Math.floor(random() * 40) }, (_, i) => (i % 5 === 4 ? '}' : `  part ${p} line ${i};`)));
  return Array.from({ length: n }, () => Array.from({ length: 1 + Math.floor(random() * 6) }, () => { const part = pick(parts).slice(); if (random() < 0.4) part[Math.floor(random() * part.length)] = `#define SIZE ${Math.floor(random() * 9)}`; return part; }).flat().join('\n'));
}

test('every text comes back as it was, and what repeats is there once', () => {
  const texts = ['', 'one line', '\n', 'a\nb\nc\nd\ne', 'a\nb\nc\nd\ne', ...shaders(60)], packed = JSON.parse(JSON.stringify(packTexts(texts)));
  assert.deepEqual(readTexts(packed), texts);
  assert.equal(new Set(packed.lines).size, packed.lines.length);
  assert.ok(JSON.stringify(packed).length < texts.join('').length / 4, `${JSON.stringify(packed).length} of ${texts.join('').length}`);
});

test('the programs stand in the order of their first draws, each once with all its states; what was never drawn stays out', () => {
  const state = (kind) => ({ kind, blend: null, mask: 15, cover: false, into: { at: {}, colors: [true] }, shape: [] });
  const list = listPrograms([
    { vertex: 'v', pixel: 'late', first: 'position', at: 900, states: [state(4)] },
    { vertex: 'v', pixel: 'never', first: 'position', at: null, states: [] },
    { vertex: 'v', pixel: 'soon', first: null, at: 100, states: [state(4), state(0)] },
    { vertex: 'v', pixel: 'late', first: 'position', at: 1000, states: [state(4), state(1)] }, // (another player's start made it too)
    { vertex: 'v', pixel: 'late', first: null, at: 1100, states: [state(4)] }, // (another name at place 0: another program)
  ]);
  const texts = readTexts(list);
  assert.deepEqual(list.programs.map(([v, f, first, ...states]) => [texts[v], texts[f], first, states.map((s) => list.states[s].kind)]),
    [['v', 'soon', 0, [4, 0]], ['v', 'late', 'position', [4, 1]], ['v', 'late', 0, [4]]]);
  assert.equal(list.states.length, 3);
  assert.equal(texts.length, 3);
});

test('what the picture showed comes first, then what was only made ready; the photo waits for what was seen until its time', () => {
  const p = (pixel, at, asideAt) => ({ vertex: 'v', pixel, first: null, at, asideAt, states: [] });
  const list = listPrograms([p('never', null, null), p('aside', null, 50), p('late', 900, 60), p('soon', 400, 40), p('now', 100, null), p('aside first', null, 20)], 500), texts = readTexts(list);
  assert.deepEqual(list.programs.map(([, f]) => texts[f]), ['now', 'soon', 'late', 'aside first', 'aside']);
  assert.equal(list.photo, 2);
});

test('a program costs what is new in it: most for the text of a lit surface, little for a known one', () => {
  const lit = (n) => `lit ${n} RE_IndirectSpecular`, list = { ...packTexts(['v', 'w', lit(1), lit(2), 'plain', 'joined RE_IndirectSpecular']), states: [], programs: [[0, 2, 0], [1, 2, 0], [0, 3, 0], [0, 4, 0], [1, 3, 0]], photo: 5 };
  const costs = (programs) => programs.map(({ cost }) => Math.round(100 * cost));
  assert.deepEqual(costs(readPrograms(list)), [101, 21, 81, 21, 1]);
  const both = { ...list, texts: list.texts.slice(0, 5), joined: { texts: list.texts.slice(5), programs: [[0, 0, 5, 1], [1, 1, 5, 1], [2, 0, 5, 2], [4, 1, 5, 2]] } };
  assert.deepEqual(costs(readPrograms(both)), [101, 21, 81, 21, 1], 'without the joined texts');
  const joined = readPrograms(both, true);
  assert.deepEqual(costs(joined), [101, 21, 1, 21, 1]);
  assert.deepEqual(joined.map(({ made }) => made && [made.vertex, made.on]), [['v', 1], ['w', 1], ['v', 2], undefined, ['w', 2]]);
  assert.deepEqual(joined.map(({ pixel }) => pixel), [lit(1), lit(1), lit(2), 'plain', lit(2)]);
});
