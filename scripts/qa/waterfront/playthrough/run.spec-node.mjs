// run.mjs: a report directory holds the runs of one invocation only, a merge counts each run once, and an option
// with a missing or bad value is an error, not a default (CodeRabbit on PR 249).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, readFileSync, readdirSync } from 'node:fs';
import { freshRuns, merge, parseOptions } from './run.mjs';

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
