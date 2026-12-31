// The bot runs of a pull request: some of each scenario file it changes, one of each kind of play, 24 at most.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { COURSES } from '../../../../waterfront/race/courses.mjs';
import { defaultScenarios, loadScenarios, scenarioFiles } from './run.mjs';
import { EACH_KIND, PULL_REQUEST_RUNS, pullRequestScenarios } from './pull-request.mjs';
import { SAFARI, SAFARI_PR } from './safari.mjs';

const files = await scenarioFiles();
const folder = 'scripts/qa/waterfront/playthrough/';
const idsOf = (file) => defaultScenarios(files.find(([name]) => name === file)[1]).map((s) => s.id);

test('the runs of each kind of play are scenarios of a usual run, each named once', async () => {
  const usual = new Set(defaultScenarios(await loadScenarios()).map((s) => s.id));
  assert.deepEqual(EACH_KIND.filter((id) => !usual.has(id)), []);
  assert.equal(new Set(EACH_KIND).size, EACH_KIND.length);
  assert.ok(EACH_KIND.length < PULL_REQUEST_RUNS, 'room for the files that a pull request changes');
});

test('a change to the runner, or to a file outside this folder, plays one of each kind', () => {
  for (const changed of [[folder + 'session.mjs'], [folder + 'README.md', 'waterfront/main.js', ''], []]) assert.deepEqual(pullRequestScenarios(changed, files), EACH_KIND);
});

test('a change to one scenario file plays its scenarios first, then one of each kind', () => {
  const own = idsOf('progress.mjs'), ids = pullRequestScenarios([folder + 'scenarios/progress.mjs'], files);
  assert.ok(own.length >= 5 && own.length <= PULL_REQUEST_RUNS - EACH_KIND.length, own.join(' '));
  assert.deepEqual(ids, [...own, ...EACH_KIND]);
  // (its page script counts as the file itself)
  assert.deepEqual(pullRequestScenarios([folder + 'scenarios/progress.page.js'], files), ids);
});

test('a change to a long file, or to every file, stays within the runs, with some of each file and none twice', () => {
  const long = pullRequestScenarios([folder + 'scenarios/damage.mjs'], files);
  assert.equal(long.length, PULL_REQUEST_RUNS);
  const ids = pullRequestScenarios(files.map(([file]) => folder + 'scenarios/' + file), files);
  assert.equal(ids.length, PULL_REQUEST_RUNS);
  assert.equal(new Set(ids).size, ids.length);
  for (const id of EACH_KIND) assert.ok(ids.includes(id) && long.includes(id), id);
  const from = new Set(ids.map((id) => files.find(([, list]) => list.some((s) => s.id === id))[0]));
  assert.ok(from.size >= 12, `runs of ${from.size} files`);
});

test('a scenario that plays only on request is not in the runs of a pull request', () => {
  const asked = files.flatMap(([, list]) => list.filter((s) => s.onRequest).map((s) => s.id));
  assert.ok(asked.length > 0);
  const ids = pullRequestScenarios([folder + 'scenarios/long.mjs'], files);
  assert.deepEqual(ids.filter((id) => asked.includes(id)), []);
});

test('the command reads the changed files and prints the ids for --scenario, and the workflow gives them 3 machines', () => {
  const out = execFileSync(process.execPath, [fileURLToPath(new URL('./pull-request.mjs', import.meta.url))], { input: folder + 'scenarios/shift-last-fare.mjs\nREADME.md\n', encoding: 'utf8' });
  assert.deepEqual(out.trim().split(','), pullRequestScenarios([folder + 'scenarios/shift-last-fare.mjs'], files));
  const workflow = readFileSync(new URL('../../../../.github/workflows/waterfront-playthrough.yml', import.meta.url), 'utf8');
  assert.match(workflow, /git diff --name-only HEAD\^1 HEAD \| node scripts\/qa\/waterfront\/playthrough\/pull-request\.mjs/);
  assert.match(workflow, /fetch-depth: 2/);
  const machines = /github\.event_name == 'pull_request' && '\[([\d, ]+)\]'/.exec(workflow)[1].split(',').length;
  const limit = Number(/timeout-minutes:\s*(\d+)/.exec(workflow)[1]);
  // (a run takes 7 minutes on average, and 14 at most: starts.spec-node.mjs)
  assert.ok(Math.ceil(PULL_REQUEST_RUNS / machines) * 10 <= limit - 10, `${PULL_REQUEST_RUNS} runs on ${machines} machines`);
});

test('the night in Safari\'s engine: real scenarios, each once, every race, no touch; the workflow plays the list and reports it', () => {
  const known = new Set(files.flatMap(([, list]) => list.map((s) => s.id)));
  assert.deepEqual(SAFARI.filter((id) => !known.has(id)), []);
  assert.equal(new Set(SAFARI).size, SAFARI.length);
  const races = [...known].filter((id) => /^race-/.test(id) && COURSES.some((c) => id === 'race-' + c.id));
  assert.equal(races.length, COURSES.length);
  assert.deepEqual(races.filter((id) => !SAFARI.includes(id)), []);
  // (WebKitGTK has no phone sizes and no fingers: webdriver.mjs)
  assert.deepEqual(SAFARI.filter((id) => id.startsWith('touch-')), []);
  assert.deepEqual(SAFARI_PR.filter((id) => !SAFARI.includes(id)), []);
  const workflow = readFileSync(new URL('../../../../.github/workflows/waterfront-playthrough.yml', import.meta.url), 'utf8');
  assert.match(workflow, /PLAYTHROUGH_BROWSER: webkitgtk/);
  assert.match(workflow, /node scripts\/qa\/waterfront\/playthrough\/safari\.mjs \$\{\{ github\.event_name == 'pull_request' && 'pr'/);
  assert.match(workflow, /needs: \[play, safari\]/);
});

test('a job that runs a second time replaces its files, and the report is made of the machines\' files, not of an older report', () => {
  const workflow = readFileSync(new URL('../../../../.github/workflows/waterfront-playthrough.yml', import.meta.url), 'utf8');
  const uploads = workflow.split(/\n(?= +- )/).filter((step) => step.includes('actions/upload-artifact@'));
  assert.equal(uploads.length, 4);
  for (const step of uploads) assert.match(step, /\n +overwrite: true/, step);
  const names = uploads.map((step) => /name: (\S+-(?:\$\{\{ matrix\.shard \}\}|\S+))/.exec(step)[1].replace('${{ matrix.shard }}', '3'));
  assert.deepEqual(names, ['playthrough-3', 'safari-3', 'keep-list', 'playthrough-report']);
  const taken = [...workflow.matchAll(/\n +pattern: (\S+)/g)].map(([, glob]) => names.filter((name) => new RegExp(`^${glob.replaceAll('*', '.*')}$`).test(name)));
  assert.deepEqual(taken, [['playthrough-3'], ['safari-3']]);
  // (run.mjs finds the machines' folders in the download's folder, also when one machine was alone: run.spec-node.mjs)
  for (const parts of ['parts', 'safari-parts']) assert.ok(workflow.includes(`--merge "$RUNNER_TEMP/${parts}"`) && workflow.includes(`path: \${{ runner.temp }}/${parts}\n`), parts);
});
