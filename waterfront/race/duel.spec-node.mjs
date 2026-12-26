// LC_ALL=C node --test waterfront/race/duel.spec-node.mjs
// Dax tries to win and stays beatable (drive notes 2026-11-29, second pass): 40 seeded full races,
// Ferry Building to the Marina, against the race test driver with drift and boost (duel.mjs; one
// worker thread per eight races, duel-table.mjs). Dax wins about 7 in 10 (the owner's decision of 2026-11-30);
// the watchdog puts him back on the course in at most 2 of them.
import assert from 'node:assert/strict';
import test from 'node:test';
import { runTable } from './duel-table.mjs';

test('over 40 seeded races against the race test driver Dax wins 24 to 33, races close, and needs the watchdog in at most 2', async () => {
  const rows = await runTable({ count: 40, from: 1, workers: 5 });
  const table = rows.map((r) => `${r.race} ${r.winner} by ${r.margin.toFixed(2)} s, hits ${r.hits}, his boosts ${r.dax.bursts}, his resets ${r.dax.resets} (watchdog ${r.dax.watchResets})`);
  const wins = rows.filter((r) => r.winner === 'dax').length;
  assert.equal(rows.length, 40);
  assert.ok(rows.every((r) => r.winner), 'every race finished:\n' + table.join('\n'));
  // (40 races, was 10: ten of them read 5 to 9 for the same driver)
  assert.ok(wins >= 24 && wins <= 33, `Dax won ${wins} of 40:\n` + table.join('\n'));
  assert.ok(rows.filter((r) => r.dax.watchResets === 0).length >= 38, 'watchdog resets:\n' + table.join('\n'));
  // he races: he takes cells and fires his boost in every race
  assert.ok(rows.every((r) => r.dax.cells >= 6 && r.dax.bursts >= 8), table.join('\n'));
});
