import test from 'node:test';
import assert from 'node:assert/strict';
import { WANT, alike, judge, stillPicture, wrong } from './still-picture.mjs';

const N = 200, all = new Array(N).fill(true);
const street = Array.from({ length: N }, (_, i) => 120 + 60 * Math.sin(i / 7)), later = Array.from({ length: N }, (_, i) => 120 + 60 * Math.cos(i / 5));

test('the picture of what the game drew last is right, also when it is a little lighter', () => {
  assert.equal(wrong(judge(street, street, all)), null);
  assert.equal(wrong(judge(street, street.map((v) => v * .9 + 12), all)), null);
});
test('an old picture, an empty one and one from the wrong way round are wrong', () => {
  assert.match(wrong(judge(street, later, all)), /not what the game drew last/);
  assert.match(wrong(judge(street, new Array(N).fill(80), all)), /not what the game drew last/);
  assert.match(wrong(judge(street, street.map((v) => 255 - v), all)), /not what the game drew last/);
  assert.equal(alike(street, new Array(N).fill(80)), 0);
});
test('a game that draws nothing is wrong, also when the picture shows the same nothing', () => {
  const nothing = new Array(N).fill(30);
  assert.match(wrong(judge(nothing, nothing, all)), /empty frame/);
});
test('buttons and words are left out, and a screen full of them is wrong', () => {
  const free = all.map((_, i) => i < N / 2), shown = street.map((v, i) => (free[i] ? v : 255));
  assert.equal(wrong(judge(street, shown, free)), null);
  assert.match(wrong(judge(street, street, all.map((_, i) => i < N * WANT.free / 2))), /lies over the game/);
  assert.match(wrong(judge(street, street, all.map(() => false))), /lies over the game/);
});
test('the game is let go also when the picture fails', async () => {
  const asked = [], page = { evaluate: async (f) => { asked.push(f.name || 'let go'); return { gray: [], free: [], asked: 1 }; } };
  await assert.rejects(stillPicture(page, async () => { throw Error('no picture'); }), /no picture/);
  assert.deepEqual(asked, ['holdFrames', 'let go']);
});
