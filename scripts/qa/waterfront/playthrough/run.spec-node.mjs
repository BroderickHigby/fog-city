// run.mjs: a report directory holds the runs of one invocation only, a merge counts each run once, and an option
// with a missing or bad value is an error, not a default (CodeRabbit on PR 249).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { cpSync, mkdtempSync, mkdirSync, writeFileSync, existsSync, readFileSync, readdirSync } from 'node:fs';
import { freshRuns, loadScenarios, main, merge, parseOptions, planRuns, runName, skillFor } from './run.mjs';
import { addonScript } from './session.mjs';

test('the page files that a scenario names are there', async () => {
  for (const { id, page } of await loadScenarios()) for (const file of [page ?? []].flat()) assert.doesNotThrow(() => addonScript(file), `${id}: ${file}`);
});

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

test('an option with no value, or a bad number, is an error and not a default', () => {
  const bad = [
    [['--scenario'], /--scenario needs a value/],
    [['--scenario', '--seed', '1'], /--scenario needs a value/],
    [['--skill'], /--skill needs a value/],
    [['--skill', 'novcie'], /--skill takes average, novice, expert, not "novcie"/],
    [['--url='], /--url needs a value/],
    [['--workers', 'nope'], /--workers takes a whole number from 1/],
    [['--workers', '0'], /--workers takes a whole number from 1/],
    [['--seeds', '2.5'], /--seeds takes a whole number/],
    [['--seeds', '1,,3'], /--seeds takes a whole number/],
    [['--seed', 'x'], /--seed takes a whole number/],
    [['--shard', '1.5/18'], /--shard takes K\/N, whole numbers/],
    [['--shard', '3/2'], /--shard takes K\/N/],
    [['--shard', '1/2/3'], /--shard takes K\/N/],
    [['--slice', '0'], /--slice must be a number of seconds/],
    [['--max-speed', 'fast'], /--max-speed must be a number/],
    [['--minutes', 'Infinity'], /--minutes must be a number/],
  ];
  for (const [argv, why] of bad) assert.throws(() => parseOptions(argv), why, argv.join(' '));
  const o = parseOptions(['--url=http://127.0.0.1:4321/waterfront/?view=marina', '--scenario', 'golden-path', '--seeds', '3', '--workers', '2', '--shard', '2/18', '--slice', '.2', '--minutes', '1.5']);
  assert.equal(o.url, 'http://127.0.0.1:4321/waterfront/?view=marina');
  assert.equal(o.scenario, 'golden-path');
  assert.deepEqual(o.seeds, [1, 2, 3]);
  assert.equal(o.workers, 2);
  assert.deepEqual(o.shard, { k: 2, n: 18 });
  assert.equal(o.slice, .2);
  assert.equal(o.minutes, 1.5);
  assert.deepEqual(parseOptions(['--seeds', '0,7']).seeds, [0, 7], 'a list of seeds may hold 0');
  assert.deepEqual(parseOptions(['--seed=0']).seeds, [0]);
  assert.equal(parseOptions(['--draw', '--list']).list, true, 'flags take no value');
  assert.equal(parseOptions(['--skill=expert']).skill, 'expert');
});

test('a seed without a named skill takes one by turns, seed 0 too; a run asked for twice is refused', () => {
  assert.deepEqual([0, 1, 2, 3, 4, 7].map(skillFor), ['expert', 'average', 'novice', 'expert', 'average', 'average']);
  const a = { id: 'golden-path' }, b = { id: 'fares-marina' };
  assert.deepEqual(planRuns([a, b], [0, 1]).map(runName), ['golden-path-s0-expert', 'fares-marina-s0-expert', 'golden-path-s1-average', 'fares-marina-s1-average']);
  assert.deepEqual(planRuns([a], [1, 2], 'novice').map(runName), ['golden-path-s1-novice', 'golden-path-s2-novice']);
  assert.throws(() => planRuns([a, b], [1, 1]), /The run golden-path-s1-average is asked for twice/);
  assert.throws(() => planRuns([a, b, a], [2]), /The run golden-path-s2-novice is asked for twice/);
});

/** A run record as Session.report() writes it, small. */
const record = (name) => ({ name, scenario: name.replace(/-s\d+-\w+$/, ''), seed: 1, skill: 'average', result: 'pass', failedSteps: [], steps: [], findings: [], errors: [], pictures: [], simSeconds: 10, wallSeconds: 12 });
function reportDir(runs, pictures = []) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'pt-in-'));
  mkdirSync(path.join(dir, 'runs'));
  mkdirSync(path.join(dir, 'pictures'));
  for (const r of runs) writeFileSync(path.join(dir, 'runs', r + '.json'), JSON.stringify(record(r)));
  for (const p of pictures) writeFileSync(path.join(dir, 'pictures', p), 'jpeg');
  return dir;
}

test('a merge counts each run once: a run file or picture in two inputs is refused', () => {
  const log = console.log;
  console.log = () => {};
  try {
    const a = reportDir(['golden-path-s1-average'], ['golden-path-s1-average-1-x.jpg']);
    const b = reportDir(['fares-marina-s1-average'], ['fares-marina-s1-average-1-x.jpg']);
    const out = mkdtempSync(path.join(os.tmpdir(), 'pt-out-'));
    assert.equal(merge({ out, merge: [a, b] }), 0);
    assert.equal(JSON.parse(readFileSync(path.join(out, 'report.json'), 'utf8')).runs.length, 2);
    assert.equal(readdirSync(path.join(out, 'runs')).length, 2);
    assert.equal(readdirSync(path.join(out, 'pictures')).length, 2);
    // (the same input twice, or two inputs with the same run: one file would be kept and two runs counted)
    assert.throws(() => merge({ out: mkdtempSync(path.join(os.tmpdir(), 'pt-out-')), merge: [a, a] }), /runs\/golden-path-s1-average\.json is in both/);
    const c = reportDir(['ride-ferry-s1-average'], ['golden-path-s1-average-1-x.jpg']);
    assert.throws(() => merge({ out: mkdtempSync(path.join(os.tmpdir(), 'pt-out-')), merge: [a, c] }), /pictures\/golden-path-s1-average-1-x\.jpg is in both/);
  } finally { console.log = log; }
});

test('a merge takes the folder that the machines\' files were downloaded to, also when one machine was alone', () => {
  const log = console.log;
  console.log = () => {};
  try {
    const empty = () => mkdtempSync(path.join(os.tmpdir(), 'pt-out-'));
    const count = (dir) => { const out = empty(); assert.equal(merge({ out, merge: [dir] }), 0); return JSON.parse(readFileSync(path.join(out, 'report.json'), 'utf8')).runs.length; };
    // (GitHub's download gives each machine a folder of its own name)
    const parts = empty();
    cpSync(reportDir(['golden-path-s1-average']), path.join(parts, 'playthrough-1'), { recursive: true });
    cpSync(reportDir(['fares-marina-s1-average', 'ride-ferry-s1-average']), path.join(parts, 'playthrough-2'), { recursive: true });
    assert.equal(count(parts), 3);
    // (the files of a machine that was alone lie in the folder itself: Safari's one machine of a pull request, whose three plays the summary
    // counted as "0 of 0" on 2026-12-29)
    assert.equal(count(reportDir(['menu-start-keys-s1-average', 'sound-s1-average'], ['sound-s1-average-1-x.jpg'])), 2);
    // (a folder that holds no play is no good result)
    assert.throws(() => merge({ out: empty(), merge: [empty()] }), /no runs and no plan/);
    assert.throws(() => merge({ out: empty(), merge: [path.join(empty(), 'not-there')] }), /no runs and no plan/);
  } finally { console.log = log; }
});

test('a merge counts a run of a plan that did not come back, and a machine with no plan, as failed runs', () => {
  const log = console.log;
  console.log = () => {};
  try {
    // (machine 1 of 3 played one of its two runs; machine 3 had no runs; machine 2 sent nothing)
    const one = reportDir(['golden-path-s1-average']);
    writeFileSync(path.join(one, 'plan.json'), JSON.stringify({ shard: { k: 1, n: 3 }, runs: ['golden-path-s1-average', 'fares-marina-s1-average'] }));
    const three = mkdtempSync(path.join(os.tmpdir(), 'pt-in-'));
    writeFileSync(path.join(three, 'plan.json'), JSON.stringify({ shard: { k: 3, n: 3 }, runs: [] }));
    const out = mkdtempSync(path.join(os.tmpdir(), 'pt-out-'));
    assert.equal(merge({ out, merge: [one, three] }), 1, 'a lost run fails the merged report');
    const report = JSON.parse(readFileSync(path.join(out, 'report.json'), 'utf8'));
    assert.deepEqual(report.runs.map((r) => [r.name, r.result]), [['fares-marina-s1-average', 'fail'], ['golden-path-s1-average', 'pass'], ['machine-2-of-3', 'fail']]);
    assert.equal(report.passed, 1);
    assert.equal(report.failed, 2);
    const lost = report.runs.find((r) => r.name === 'fares-marina-s1-average');
    assert.equal(lost.scenario, 'fares-marina');
    assert.equal(lost.seed, 1);
    assert.equal(lost.skill, 'average');
    assert.match(report.failures.find((f) => f.scenario === 'fares-marina').errors[0].text, /^Machine 1 of 3 stopped before this run ended/);
    assert.match(report.failures.find((f) => f.scenario === 'machines').errors[0].text, /^Machine 2 of 3 sent no plan and no runs/);
    assert.match(readFileSync(path.join(out, 'REPORT.md'), 'utf8'), /1 of 3 runs passed/);
    // (the lost runs are run files of the merged report too: a merge of it keeps them failed)
    assert.deepEqual(readdirSync(path.join(out, 'runs')).sort(), ['fares-marina-s1-average.json', 'golden-path-s1-average.json', 'machine-2-of-3.json']);
    const out2 = mkdtempSync(path.join(os.tmpdir(), 'pt-out-'));
    assert.equal(merge({ out: out2, merge: [out] }), 1, 'a merge of a merged report keeps its lost runs');
    assert.deepEqual(JSON.parse(readFileSync(path.join(out2, 'report.json'), 'utf8')).runs.map((r) => [r.name, r.result]), report.runs.map((r) => [r.name, r.result]));
    // (with every plan's runs back, nothing is added; reports with no plan, as before, merge as before)
    const two = mkdtempSync(path.join(os.tmpdir(), 'pt-in-'));
    writeFileSync(path.join(two, 'plan.json'), JSON.stringify({ shard: { k: 2, n: 2 }, runs: [] }));
    const whole = reportDir(['golden-path-s1-average']);
    writeFileSync(path.join(whole, 'plan.json'), JSON.stringify({ shard: { k: 1, n: 2 }, runs: ['golden-path-s1-average'] }));
    assert.equal(merge({ out: mkdtempSync(path.join(os.tmpdir(), 'pt-out-')), merge: [whole, two] }), 0);
    assert.equal(merge({ out: mkdtempSync(path.join(os.tmpdir(), 'pt-out-')), merge: [reportDir(['ride-ferry-s1-average'])] }), 0);
    // (two plans that name one run: the same machine's part merged twice)
    const again = mkdtempSync(path.join(os.tmpdir(), 'pt-in-'));
    writeFileSync(path.join(again, 'plan.json'), JSON.stringify({ shard: { k: 1, n: 2 }, runs: ['golden-path-s1-average'] }));
    assert.throws(() => merge({ out: mkdtempSync(path.join(os.tmpdir(), 'pt-out-')), merge: [whole, again] }), /plans\/golden-path-s1-average is in both/);
    // (plans that count different machines, in either order: the missing machines cannot be told)
    const ofThree = mkdtempSync(path.join(os.tmpdir(), 'pt-in-'));
    writeFileSync(path.join(ofThree, 'plan.json'), JSON.stringify({ shard: { k: 1, n: 3 }, runs: [] }));
    assert.throws(() => merge({ out: mkdtempSync(path.join(os.tmpdir(), 'pt-out-')), merge: [ofThree, two] }), /is machine 2 of 2, but another plan counts 3 machines/);
    assert.throws(() => merge({ out: mkdtempSync(path.join(os.tmpdir(), 'pt-out-')), merge: [two, ofThree] }), /is machine 1 of 3, but another plan counts 2 machines/);
  } finally { console.log = log; }
});

test('--merge loads no scenario: the Report job of the workflow has no packages for the game code they import', async () => {
  const log = console.log;
  console.log = () => {};
  try {
    const out = mkdtempSync(path.join(os.tmpdir(), 'pt-out-'));
    const loads = () => { throw new Error('a merge loaded the scenarios'); };
    assert.equal(await main(['--merge', reportDir(['golden-path-s1-average']), '--out', out], loads), 0);
    assert.equal(JSON.parse(readFileSync(path.join(out, 'report.json'), 'utf8')).runs.length, 1);
    // (a play still loads them)
    await assert.rejects(main(['--list'], loads), /a merge loaded the scenarios/);
  } finally { console.log = log; }
});
