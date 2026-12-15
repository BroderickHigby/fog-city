// The hour-long sessions (scenarios/long.mjs) play on request only, and their memory summary reads growth.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultScenarios, loadScenarios } from './run.mjs';
import { memorySummary, memoryVerdict } from './scenarios/long.mjs';

test('long-mix and long-ride play only when --scenario names them', async () => {
  const all = await loadScenarios(), usual = defaultScenarios(all).map((s) => s.id);
  for (const id of ['long-mix', 'long-ride']) {
    const s = all.find((x) => x.id === id);
    assert.ok(s, `${id} is a scenario`);
    assert.equal(s.onRequest, true, `${id} is on request`);
    assert.ok(!usual.includes(id), `${id} is not in a run of every scenario`);
  }
  assert.ok(usual.includes('golden-path'), 'the other scenarios still play by default');
});

test('the memory summary reads growth from the second sample (the city has settled) to the last', () => {
  const at = (t, heapMB, textures) => ({ t, heapMB, textures, long: { gl: { textures } }, browser: { rssMB: 1000 + heapMB } });
  const s = memorySummary([at(0, 100, 10), at(120, 200, 20), at(720, 260, 20), at(1320, 320, 20)]);
  assert.equal(s.samples, 4);
  assert.deepEqual([s.heapMB.from, s.heapMB.to, s.heapMB.max], [200, 320, 320]);
  assert.equal(s.heapMB.perTenMinutes, 60);
  assert.deepEqual([s.heapMB.ups, s.heapMB.downs], [3, 0]);
  assert.equal(s.textures.perTenMinutes, 0);
  assert.deepEqual(memorySummary([at(0, 100, 10)]), { samples: 1 });
});

test('a session whose probe measured too little fails, and so does a heap near the limit', () => {
  const at = (t, heapMB) => ({ t, heapMB, heapLimitMB: 4000 });
  const good = memorySummary(Array.from({ length: 31 }, (_, k) => at(k * 120, 600)));
  assert.equal(memoryVerdict(good, { played: 3600, every: 120 }), null);
  assert.match(memoryVerdict(memorySummary([at(0, 600)]), { played: 3600, failures: 29, error: 'Target closed', every: 120 }), /1 samples, fewer than 15 .*29 failed: Target closed/);
  assert.match(memoryVerdict(memorySummary([]), { played: 100, every: 120 }), /0 samples, fewer than 2/);
  assert.match(memoryVerdict(memorySummary([at(0, 600), at(120, 3500), at(240, 3500)]), { played: 240, every: 120 }), /3500 MB of the 4000 MB limit/);
  assert.equal(memoryVerdict(good, { crashed: true, played: 3600 }), 'The tab crashed during the session');
});
