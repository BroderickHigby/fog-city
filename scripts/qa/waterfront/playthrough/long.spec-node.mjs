// The hour-long sessions (scenarios/long.mjs) play on request only, and their memory summary reads growth.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultScenarios, loadScenarios } from './run.mjs';
import { memorySummary } from './scenarios/long.mjs';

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
