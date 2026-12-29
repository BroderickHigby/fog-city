import assert from 'node:assert/strict';
import test from 'node:test';
import { trialScore } from './score.mjs';
import { createBests } from './bests.mjs';

for (const fps of [30, 60]) {
  for (const offset of [-1, 0, 1]) test('107 s trial at ' + fps + ' fps, offset ' + offset + ' frame', () => {
    const par = 107;
    let seconds = 0;
    for (let i = 0; i < par * fps + offset; i++) {
      seconds += ((i + 1) * 1000 / fps - i * 1000 / fps) / 1000;
    }
    const result = trialScore(seconds, par);
    assert.equal(result.medal, offset > 0 ? 'silver' : 'gold');
    assert.equal(result.score, 1000);
    if (offset === 0) assert.match(result.detail, /^1:47\.0/);
    const data = new Map();
    const storage = { getItem: (k) => data.get(k), setItem: (k, v) => data.set(k, v) };
    createBests(storage).record('trial', result);
    const saved = createBests(storage).get('trial');
    for (const key of ['detail', 'medal', 'score']) assert.equal(saved[key], result[key]);
  });
}

test('one microsecond beyond par is still late', () => {
  assert.equal(trialScore(107.000001, 107).medal, 'silver');
});
