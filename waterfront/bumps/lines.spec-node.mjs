// What a passenger shouts at a bump (issue 585): short, never the same twice in a row, and always the line that fits the tip.
import test from 'node:test';
import assert from 'node:assert/strict';
import { RIDERS, riderOf } from '../voices/riders.mjs';
import { riderLines, shoutFor, shoutsOf } from './lines.mjs';
import { answerFor } from './sounds.mjs';
import { changeOf, tipOf } from './rules.mjs';

const BUMPS = Array.from({ length: 14 }, (_, i) => i + 1);

test('each line has at most five words, no line is said by two riders, and nobody is hurt', () => {
  const all = riderLines();
  assert.equal(new Set(all.map((l) => l.text)).size, all.length);
  for (const l of all) {
    assert.ok(l.text.split(/\s+/).length <= 5, l.text); assert.match(l.text, /[.!?]$/);
    assert.doesNotMatch(l.text, /[0-9]|\b(hurts?|kill|dead|blood|leg|arm|neck|hip)\b/i, l.text);
  }
});

test('a careful rider has another line for each bump, and the last one when the tip is gone; then there is silence', () => {
  for (const rider of RIDERS) {
    const heard = BUMPS.map((n) => shoutFor(rider, false, n)), said = heard.filter(Boolean);
    assert.deepEqual(said, shoutsOf(rider, false)); assert.equal(new Set(said).size, said.length);
    assert.equal(heard.findIndex((t) => t === null), BUMPS.findIndex((n) => tipOf(false, n - 1) === 0), rider);
  }
});

test('a wild rider never says the same line twice in a row, and has a line of their own for the full tip', () => {
  for (const rider of RIDERS) {
    const said = BUMPS.map((n) => shoutFor(rider, true, n)).filter(Boolean);
    for (let i = 1; i < said.length; i++) assert.notEqual(said[i], said[i - 1], rider);
    assert.equal(said.at(-1), shoutsOf(rider, true).at(-1)); assert.equal(said.indexOf(said.at(-1)), said.length - 1, 'only once');
  }
});

test('there are words exactly when there is a short sound, which stands for them while somebody else speaks', () => {
  for (const wild of [false, true]) for (const n of BUMPS) assert.equal(Boolean(shoutFor('rider-2', wild, n)), Boolean(answerFor(wild, tipOf(wild, n), changeOf(wild, n))), `${wild} ${n}`);
});

test('a rider keeps one voice for the whole ride, and all three voices ride along', () => {
  assert.equal(riderOf('trip-9'), riderOf('trip-9'));
  assert.deepEqual([...new Set(Array.from({ length: 40 }, (_, i) => riderOf('trip-' + i)))].sort(), [...RIDERS]);
});
