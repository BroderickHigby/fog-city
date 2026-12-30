// The "Starting area" list is played in parts (scenarios/starts.mjs), and no scenario of a usual run has a
// limit near the limit of the workflow's job: a run that reaches the job's limit loses the machine's report.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { defaultScenarios, loadScenarios } from './run.mjs';
import { STARTS_PARTS, STARTS_PART_MINUTES, arrowToward, partOfList, startsParts } from './scenarios/starts.mjs';
import { WATERFRONT_STARTS } from '../../../../waterfront/menu-starts/pick.mjs';
import { cityStarts } from '../../../../waterfront/city-dispatch.mjs';

const workflow = () => readFileSync(new URL('../../../../.github/workflows/waterfront-playthrough.yml', import.meta.url), 'utf8');
// (the first limit of the file is the Play job's)
const jobLimit = () => Number(/timeout-minutes:\s*(\d+)/.exec(workflow())[1]);
/** The machines of the workflow's Play job (the second list of its matrix; the first is a pull request's). */
const machines = () => [...workflow().matchAll(/'\[([\d,\s]+)\]'/g)].map((m) => m[1].split(',').length)[1];

test('the parts of the "Starting area" list play each entry once, in the list\'s order', () => {
  // (the menu's own two groups: start-menu.js)
  const list = [...Object.keys(WATERFRONT_STARTS), ...Object.keys(cityStarts)];
  assert.ok(list.length > 40, 'the list is longer than the 40 presses the one scenario allowed');
  const parts = Array.from({ length: STARTS_PARTS }, (_, k) => partOfList(list, k));
  assert.deepEqual(parts.flat(), list);
  for (const part of parts) assert.ok(part.length > 0 && part.length <= Math.ceil(list.length / STARTS_PARTS), `a part has ${part.length} entries`);
  // (a short list, and a list shorter than the number of parts: no entry is lost or played twice)
  for (const n of [1, 5, 6, 7, 13]) {
    const short = list.slice(0, n);
    assert.deepEqual(Array.from({ length: STARTS_PARTS }, (_, k) => partOfList(short, k)).flat(), short);
  }
});

test('the list turns toward an entry above the shown one with the left arrow, below it with the right arrow', () => {
  assert.equal(arrowToward(3, 0), 'ArrowLeft');
  assert.equal(arrowToward(3, 58), 'ArrowRight');
});

test('each part is a scenario of a usual run, and "starts-all" is gone', async () => {
  const usual = defaultScenarios(await loadScenarios());
  assert.equal(startsParts.length, STARTS_PARTS);
  for (const part of startsParts) {
    assert.ok(usual.some((s) => s.id === part.id), `${part.id} plays in a usual run`);
    assert.equal(part.minutes, STARTS_PART_MINUTES);
  }
  assert.ok(!usual.some((s) => s.id === 'starts-all'));
});

test('no scenario of a usual run has a limit within 30 minutes of the limit of the workflow job', async () => {
  const limit = jobLimit();
  assert.ok(limit >= 60, `the job's limit reads as ${limit} minutes`);
  const near = defaultScenarios(await loadScenarios()).filter((s) => (s.minutes ?? 30) > limit - 30).map((s) => `${s.id}: ${s.minutes}`);
  assert.deepEqual(near, [], `the job's limit is ${limit} minutes (setup takes about 10 of them)`);
});

test('one seed of a usual run fits in the limit of each machine of the workflow', async () => {
  // The workflow plays one seed for each scenario, and machine K plays every Nth run. A run takes 6.7 minutes
  // on average and 14 at most (189 runs on GitHub's runners, Dec 13 and 14), and the setup takes 2 to 8.
  // When this fails, give the workflow more machines: with fewer, a machine reaches its limit and loses its report.
  const limit = jobLimit(), n = machines();
  assert.equal(n, 22, 'the matrix of the Play job'); // (22 since the four long races, issue 840)
  const runs = Math.ceil(defaultScenarios(await loadScenarios()).length / n);
  assert.ok(runs * 10 <= limit - 10, `${runs} runs for each of ${n} machines, at 10 minutes for each run, do not fit in ${limit} minutes`);
  // (and the workflow asks for one seed: two seeds of every scenario were 16 runs for each machine)
  assert.ok(!/inputs\.seeds\s*\|\|\s*'[2-9]'/.test(workflow()), 'the workflow plays more than one seed of every scenario by default');
});
