// run.mjs: a report directory holds the runs of one invocation only (CodeRabbit on PR 249).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { mkdtempSync, mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { freshRuns } from './run.mjs';

test('a new --out gets an empty runs/; one with the run files of an earlier run is refused', () => {
  const out = mkdtempSync(path.join(os.tmpdir(), 'pt-run-'));
  assert.equal(freshRuns(out), path.join(out, 'runs'));
  assert.ok(existsSync(path.join(out, 'runs')));
  assert.doesNotThrow(() => freshRuns(out), 'an empty runs/ is fine');
  writeFileSync(path.join(out, 'runs', 'golden-path-s1-average.json'), '{}');
  assert.throws(() => freshRuns(out), /already has the run files of an earlier run/);
  const other = mkdtempSync(path.join(os.tmpdir(), 'pt-run-'));
  mkdirSync(path.join(other, 'runs'));
  writeFileSync(path.join(other, 'runs', 'notes.txt'), 'not a run');
  assert.doesNotThrow(() => freshRuns(other), 'only run files count');
});
