// The rules of the frame cost check (frame-work.mjs). The measurement itself needs a browser and two built sites.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { both, compare, drawn, showsMac, table, uncovered } from './frame-work.mjs';

const counts = { draws: 500, triangles: 1_500_000, programs: 300, textureMB: 2000, ms: 25 };
const run = (change = {}, { late = [], errors = [] } = {}) => ({ places: { 'Pier 39': { ...counts, ...change }, 'Market Street': { ...counts } }, late, errors });
const says = (found) => found.map((f) => `${f.kind}: ${f.place}: ${f.count}`);

test('the same work passes, and so does up to 5 percent more, or less work', () => {
  assert.deepEqual(compare(run(), run()), []);
  assert.deepEqual(compare(run(), run({ draws: 524, triangles: 1_570_000, programs: 314, textureMB: 2090 })), []);
  assert.deepEqual(compare(run(), run({ draws: 200, triangles: 900_000 })), []);
});

test('each count is stopped when it grows by more than 5 percent at one place', () => {
  for (const [key, name] of [['draws', 'draw calls'], ['triangles', 'triangles'], ['programs', 'shader programs'], ['textureMB', 'texture memory']]) {
    assert.deepEqual(says(compare(run(), run({ [key]: counts[key] * 1.06 }))), [`grown: Pier 39: ${name}`]);
  }
  assert.match(compare(run(), run({ triangles: 1_800_000 }))[0].text, /1,500,000 on main, 1,800,000 here \(\+20\.0 %\)/);
});

test('script time is judged over all places together, because one place differs from run to run', () => {
  assert.deepEqual(compare(run(), run({ ms: 27 })), []);
  assert.deepEqual(says(compare(run(), run({ ms: 28 }))), ['grown: all places: script time']);
});

test('a program compiled after a place has settled, and a new page error, are stopped', () => {
  assert.deepEqual(says(compare(run(), run({}, { late: ['Pier 39: paint'] }))), ['compiled in play: Pier 39: shader programs']);
  assert.deepEqual(compare(run({}, { late: ['Pier 39: paint'] }), run({}, { late: ['Pier 39: paint'] })), []);
  assert.deepEqual(says(compare(run(), run({}, { errors: ['x is not a function', 'x is not a function'] }))), ['page error: the page: page error']);
});

test('only what the second measurement shows again counts', () => {
  const first = compare(run(), run({ draws: 600, triangles: 1_800_000 })), second = compare(run(), run({ triangles: 1_790_000 }));
  assert.deepEqual(says(both(first, second)), ['grown: Pier 39: triangles']);
  assert.deepEqual(both(first, []), []);
});

test('a reason lets a grown count past when it names that count; an error or a compile in play never passes', () => {
  const found = compare(run(), run({ triangles: 1_800_000, draws: 600 }, { errors: ['boom'], late: ['Pier 39: paint'] }));
  const open = (reasons) => says(uncovered(found, reasons));
  assert.equal(open([]).length, 4);
  assert.equal(open(['- triangles']).length, 4);
  assert.deepEqual(open(['- triangles: the piers have real roofs now, 60 fps on the Mac as before']), ['grown: Pier 39: draw calls', 'compiled in play: Pier 39: shader programs', 'page error: the page: page error']);
  assert.equal(open(['- triangles, draw calls, page error and shader programs: this is how it has to be']).length, 2);
});

test('texts and tests are not part of the picture; the game, its files and its libraries are', () => {
  for (const path of ['docs/testing.md', 'waterfront/gigs/offer.spec-node.mjs', 'tests/ui/map.test.ts', '.github/workflows/ci.yml', 'macos/App.swift', 'server/net/room.ts', 'waterfront/README.md']) assert.equal(drawn(path), false, path);
  for (const path of ['waterfront/main.js', 'public/models/cab.glb', 'src/sim/car.ts', 'package.json', 'waterfront/index.html', 'scripts/qa/waterfront/frame-work.mjs']) assert.equal(drawn(path), true, path);
});

test('the table shows both numbers of every place', () => {
  assert.match(table(run(), run({ draws: 550 })), /\| Pier 39 \| 500 → 550 \(\+10\.0 %\) \|/);
});

test('the frame rate of a Mac needs two numbers under its heading', () => {
  assert.equal(showsMac('## Frame rate on the Mac\n\n61 fps before, 62 fps after'), true);
  for (const body of ['', 'Mac: 61 before, 62 after', '## Frame rate on the Mac\n\nto come', '## Frame rate on the Mac\n\n60 fps']) assert.equal(showsMac(body), false, body);
});

test('the release check runs it on pull requests only, and it can fail the check', () => {
  const step = /- name: The work of a frame, compared with main\n([\s\S]*?)\n {6}- /.exec(readFileSync(new URL('../../../.github/workflows/waterfront-pages.yml', import.meta.url), 'utf8'))[1];
  assert.match(step, /if: github\.event_name == 'pull_request'\n/);
  assert.doesNotMatch(step, /continue-on-error|\|\| true/);
});
