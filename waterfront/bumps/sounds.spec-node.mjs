// The passenger's answers to a bump (issue 585): down for a tip that shrinks, up for one that grows, and short.
import test from 'node:test';
import assert from 'node:assert/strict';
import { answerFor, FULL, GONE, OUCH, WHEE } from './sounds.mjs';
import { changeOf, tipOf } from './rules.mjs';

const first = (score) => [score.parts[0].hz].flat()[0], end = (score) => { const p = score.parts.at(-1); return p.glide ? p.glide[0] : [p.hz].flat()[0]; };

test('a careful passenger goes down, a wild one goes up, and nobody talks for more than a second and a quarter', () => {
  for (const s of [OUCH, GONE]) assert.ok(end(s) < first(s), s.id + ' ends lower than it starts');
  for (const s of [WHEE, FULL]) assert.ok(end(s) > first(s), s.id + ' ends higher than it starts');
  for (const s of [OUCH, GONE, WHEE, FULL]) assert.ok(s.seconds > .2 && s.seconds < 1.25, `${s.id} takes ${s.seconds} s`);
});

test('each bump that changes the tip has its answer; once the tip is gone, or full, there is silence', () => {
  const heard = (wild) => Array.from({ length: 12 }, (_, i) => answerFor(wild, tipOf(wild, i + 1), changeOf(wild, i + 1))?.id ?? '-');
  assert.deepEqual(heard(false), ['bump-ouch', 'bump-ouch', 'bump-ouch', 'bump-ouch', 'bump-gone', '-', '-', '-', '-', '-', '-', '-']);
  assert.deepEqual(heard(true), [...Array(9).fill('bump-whee'), 'bump-full', '-', '-']);
});
