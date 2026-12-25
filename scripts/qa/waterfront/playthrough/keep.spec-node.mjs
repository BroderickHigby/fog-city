// The keep list (keep-list.mjs, keep.mjs): every line has a robot or a unit test, and a line that got worse is found and named.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { report } from './keep.mjs';
import { KEEP, LOOKS, QUICK, compare, keep, kept, measure, read, worse } from './keep-list.mjs';
import { scenarioFiles } from './run.mjs';
import { taskLine } from './tasks.mjs';

const run = (scenario, steps) => ({ scenario, seed: 1, steps: Object.entries(steps).map(([name, result]) => (typeof result === 'string' ? { name, ok: false, error: result } : { name, ok: true, result })) });
const turns = (g, drift = { '45 mph': { rearFeet: 24.7, frontFeet: 3.4, times: 7.2 } }, more = {}) => run('car-turns', {
  'Open the game, take the wheel, and turn on the Great Highway': { g }, 'Under 25 mph no drift starts': {}, 'In a drift the rear slides at least three times as far as the front': drift,
  'The car leaves a drift within a second after letting go': { '45 mph': .15 }, 'The same turns in a race': { g }, 'The same turn after a crash at 70 mph': { right: { mph: 70, g: g['40 mph right'] } }, ...more });

test('the seventeen lines: each has a robot with these very steps and pictures, or a unit test, and a thread that repairs it', async () => {
  assert.deepEqual(KEEP.map((l) => l.line), Array.from({ length: 17 }, (_, k) => k + 1));
  const source = {};
  for (const [file, own] of await scenarioFiles()) for (const s of own) source[s.id] = readFileSync(new URL(`scenarios/${file}`, import.meta.url), 'utf8').replaceAll("\\'", "'");
  for (const { line, what, scenario, checks = [], pictured = scenario, pictures = [], test: unit } of KEEP) {
    assert.match(taskLine(`keep ${line}`), new RegExp(`^#529 "line ${line}, `));
    if (unit) { assert.ok(existsSync(new URL(`../../../../${unit}`, import.meta.url)), unit); continue; }
    assert.ok([...QUICK, ...LOOKS].includes(scenario) && source[scenario], `${what}: ${scenario}`);
    assert.ok(checks.length + pictures.length, what);
    // (the copy before is played by these robots alone: waterfront-playthrough.yml, job `keep`)
    assert.ok(!pictures.length || LOOKS.includes(pictured), `${what}: ${pictured} takes its pictures`);
    for (const c of checks) assert.ok(source[scenario].includes(c.step), `${scenario} has no step "${c.step}"`);
    // (`night-…`, `car-…`, `drive-…` and `kites-…` pictures are named by their place, their car or their street)
    for (const p of pictures) assert.ok(source[pictured].includes(`'${p}'`) || source[pictured].includes(`'${p.replace(/^(car|drive|kites)-/, '')}'`) || source[pictured].includes(`${p.replace(/^(car|drive|kites)-/, '')}:`), `${scenario} takes no picture "${p}"`);
  }
});

test('numbers are read out of a step by their path', () => {
  assert.deepEqual(read({ g: { right: 2, left: 3, note: 'x' } }, 'g.*'), { right: 2, left: 3 });
  assert.deepEqual(read({ '45 mph': { times: 7 }, '60 mph': { times: 6 } }, '*.times'), { '45 mph': 7, '60 mph': 6 });
  assert.deepEqual(read({ kinds: 10 }, 'kinds'), { '': 10 });
  assert.deepEqual(read({ g: null }, 'g.*'), {});
});

test('a rule says why a number is not good enough, and says nothing about one that is', () => {
  assert.equal(worse({ within: 2 }, 2.6, 2.64), null);
  assert.match(worse({ within: 2 }, 2.6, 2.7), /^2.7 instead of 2.6, 3.85 percent away \(2 are allowed\)$/);
  assert.match(worse({ within: 2 }, 2.6, 2.5), /percent away/);
  assert.match(worse({ least: 3 }, undefined, 2.9), /at least 3 is needed/);
  assert.match(worse({ most: 1 }, .2, 1.1), /at most 1 is allowed/);
  assert.equal(worse({ drop: 0 }, 12, 12), null);
  assert.match(worse({ drop: 0 }, 12, 11), /^11 instead of 12$/);
  assert.equal(worse({ drop: 25 }, 9, 7), null);
  assert.match(worse({ drop: 25 }, 9, 6), /more than 25 percent less/);
  assert.equal(worse({ within: 2 }, undefined, 9), null); // (the copy before has no such number)
});

test('a weaker drift, a wider turn and a robot that did not come through are found, with the line and who repairs it', () => {
  const g = { '40 mph right': 2.6, '40 mph left': 2.62 }, before = measure([turns(g)]);
  assert.deepEqual(compare(before, measure([turns(g)])).filter((r) => r.bad), []);
  const weak = compare(before, measure([turns(g, { '45 mph': { rearFeet: 20, frontFeet: 7.2, times: 2.8 } })])).filter((r) => r.bad);
  assert.deepEqual([...new Set(weak.map((r) => r.line))], [1]);
  assert.match(report(weak), /1 line of the keep list got worse:\n- #529 "line 1, drifting", thread "Make races and driving more fun"/);
  const wide = compare(before, measure([turns({ '40 mph right': 2.5, '40 mph left': 2.62 })])).filter((r) => r.bad);
  assert.deepEqual([...new Set(wide.map((r) => r.line))], [2]);
  const lost = compare(before, measure([turns(g, undefined, { 'The same turn after a crash at 70 mph': 'No car was hit' })])).filter((r) => r.bad);
  assert.deepEqual(lost.map((r) => [r.line, r.bad]), [[2, 'No car was hit']]);
  assert.match(report(compare(before, before)), /Every measured line of the keep list is as good as before/);
});

test('the file of numbers holds what a run measured, and is a copy to compare with', () => {
  const g = { '40 mph right': 2.6 }, now = measure([turns(g)]), file = JSON.parse(JSON.stringify({ made: '2026-12-25', lines: keep(now) }));
  assert.deepEqual(file.lines[2]['g at full lock'], g);
  assert.deepEqual(compare(kept(file), now).filter((r) => r.bad), []);
  assert.ok(compare(kept(file), measure([turns({ '40 mph right': 2 })])).some((r) => r.line === 2 && r.bad));
  // (a run of other robots says nothing about these lines)
  assert.deepEqual(compare(kept(file), measure([run('sound', {})])), []);
});

test('keep-numbers.json: the numbers of the copy that he liked fit the table, and every check that needs a copy before has one', () => {
  const file = JSON.parse(readFileSync(new URL('keep-numbers.json', import.meta.url), 'utf8')), copy = kept(file);
  for (const [line, checks] of Object.entries(file.lines)) {
    const own = KEEP.find((l) => l.line === +line);
    assert.ok(own && file.from[line], `line ${line}: in the table, and from which copy`);
    for (const name of Object.keys(checks)) assert.ok(own.checks.some((c) => c.name === name), `line ${line} has no check "${name}"`);
  }
  for (const { line, checks = [] } of KEEP) for (const { name, within, drop } of checks) if (within !== undefined || drop !== undefined) assert.ok(Object.keys(copy[line]?.[name]?.numbers ?? {}).length, `line ${line}: no number for "${name}"`);
  assert.deepEqual(compare(copy, copy).filter((r) => r.key !== null && r.bad), []); // (it passes its own list)
});
