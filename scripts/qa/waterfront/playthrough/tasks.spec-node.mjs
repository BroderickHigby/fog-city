// tasks.mjs: a failed play names its task on the board and the thread that repairs it.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import { markdown, summarize } from './report.mjs';
import { loadScenarios } from './run.mjs';
import { TASKS, taskLine } from './tasks.mjs';

test('every scenario and every step names a task of the list, with its thread', async () => {
  const folder = new URL('scenarios/', import.meta.url), named = new Set((await loadScenarios()).map((s) => s.task).filter(Boolean));
  assert.ok(named.size > 3);
  for (const name of readdirSync(folder).filter((f) => f.endsWith('.mjs') && !f.includes('.spec-'))) {
    for (const [, id] of readFileSync(new URL(name, folder), 'utf8').matchAll(/\btask: '([^']*)'/g)) named.add(id);
  }
  for (const id of named) assert.match(taskLine(id), new RegExp(`^${id} ".+", thread ".+"$`));
  assert.throws(() => taskLine('FOG-0'), /No task FOG-0/);
  for (const [id, t] of Object.entries(TASKS)) assert.ok(/^FOG-\d+$/.test(id) && t.task && t.thread && !/http/.test(t.task + t.thread), id);
});

test('the report prints the task of a failed step', () => {
  const run = { name: 'x-s1-average', scenario: 'x', seed: 1, skill: 'average', result: 'fail', steps: [{ name: 'Stop', ok: false, error: 'too long', task: taskLine('FOG-4') }], findings: [], errors: [], covered: [] };
  assert.match(markdown(summarize([run])), /- Task: FOG-4 "Sharp turning, strong brakes, real drift", thread "Make races and driving more fun"/);
});
