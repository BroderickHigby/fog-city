// The streets count on the real road graph of San Francisco (the world the game builds: world.mjs prepareWorld).
// One heavy file, so the city is loaded once (about 6 s); the rest takes a few seconds more.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { along, drive, linePoints, loadCity, streetRun, throughLine } from './test-city.mjs';
import { createBlocks } from './blocks.mjs';
import { createDetector } from './detect.mjs';
import { createTally } from './tally.mjs';
import { CLOSED, CUT_OFF, IN_TUNNEL, SHUT } from './closed.mjs';
import { shutBlocks } from './survey.mjs';

const { roads, world, districts, blocks: B, edge } = await loadCity();
const at = (id) => B.indexOf(id);
/** Drive a line once with a fresh tally; the ids counted. */
const counted = (points, o = {}) => drive(B, createTally(B), points, o).map((n) => n.id);
/** Where the car can be on block i: up to 2 m right of the middle line, on the roadway. */
const side = (i, want = 2) => Math.sign(want) * Math.min(Math.abs(want), Math.max(0, B.halfW[i] - 1.2));

test('the city as blocks: what counts, its length, its names and its districts', () => {
  assert.ok(B.count > 15_000, B.count + ' blocks');
  assert.equal(B.total.blocks, B.count - CLOSED.length, 'everything but the closed list counts');
  assert.ok(B.total.metres > 1_900_000 && B.total.metres < 2_000_000, (B.total.metres / 1000).toFixed(0) + ' km');
  assert.ok(B.names.length > 2_300, B.names.length + ' street names');
  assert.ok(!B.names.some((s) => /^unnamed/i.test(s.name)), '"Unnamed 42" is no street name');
  assert.equal(B.districts.length, districts.districts.length);
  for (let i = 0; i < B.count; i++) if (B.open[i]) assert.ok(B.districtOf[i] >= 0, B.idOf(i) + ' has a district');
  const sum = B.districts.reduce((s, d) => s + d.metres, 0);
  assert.ok(Math.abs(sum - B.total.metres) < 1, 'the districts add up to the city');
  assert.equal(B.districtAt(at('c8708101')).id, 'marina', 'Marina Blvd');
  assert.equal(B.districtAt(at('c8448000')).id, 'russian-hill', 'the crooked block of Lombard St');
  assert.equal(B.districtAt(at('c4665000')).id, 'south-of-market', 'Decatur St');
});

test('the lookup is built in many small steps (index.js runs them in idle time)', () => {
  const b = createBlocks(roads, districts, { closed: CLOSED });
  assert.equal(b.ready, false, 'creating it does no work');
  let steps = 0;
  while (!b.step()) steps++;
  assert.ok(steps > 800, steps + ' steps for the whole city');
  assert.equal(b.count, B.count);
});

test('every block counts when the car drives through it, as the game samples it (12 ticks)', () => {
  const flags = new Uint8Array(B.count);
  for (let i = 0; i < B.count; i++) if (!B.open[i]) flags[i] = 2;
  const missed = [];
  for (let i = 0; i < B.count; i++) {
    if (!B.open[i]) continue;
    const det = createDetector(B, flags);
    let hit = false, n = 0;
    for (const [x, z] of along(throughLine(B.edges[i]), 15, side(i))) {
      if (++n % 12) continue;
      const k = det.step(12, true, x, z, 15);
      for (let q = 0; q < k; q++) if (det.hit(q) === i) hit = true;
    }
    if (!hit) missed.push(B.idOf(i));
  }
  assert.deepEqual(missed, [], 'missed ' + missed.length);
});

test('a two-way block counts driven either way, in slow frames too (4 ticks, 20 m/s)', () => {
  const flags = new Uint8Array(B.count);
  for (let i = 0; i < B.count; i++) if (!B.open[i]) flags[i] = 2;
  const missed = [];
  for (let i = 0; i < B.count; i++) {
    if (!B.open[i] || B.oneway[i]) continue;
    const det = createDetector(B, flags);
    let hit = false, n = 0;
    for (const [x, z] of along(throughLine(B.edges[i], { back: true }), 20, side(i))) {
      if (++n % 4) continue;
      const k = det.step(4, true, x, z, 20);
      for (let q = 0; q < k; q++) if (det.hit(q) === i) hit = true;
    }
    if (!hit) missed.push(B.idOf(i));
  }
  assert.deepEqual(missed, [], 'missed ' + missed.length);
});

test('driving a street through its crossings counts that street and none of the streets it crosses', () => {
  // Chestnut St, 21 blocks from the Marina to North Beach, crossing a street at every corner.
  const run = streetRun(roads, 'c3986000', { back: true });
  assert.equal(run.length, 21);
  const got = counted(linePoints(run), { ticks: 12 });
  assert.deepEqual(new Set(got), new Set(run.map((e) => e.id)));
});

test('a block counts only when the car gets through its middle: half of it and a U-turn is not a block', () => {
  for (const id of ['c3976000', 'c10266101', 'c4665000']) {
    const e = edge(id), pts = e.points, a = pts[0], b = pts.at(-1);
    const near = [a[0] + (b[0] - a[0]) * 0.42, a[1] + (b[1] - a[1]) * 0.42];
    assert.deepEqual(counted([a, near, a]).filter((x) => x === id), [], id + ' half and back');
    assert.ok(counted(throughLine(e)).includes(id), id + ' through');
  }
});

test('a long freeway piece counts at its middle, not before', () => {
  const e = edge('c19343000'); // I-280 Southbound, 2.65 km
  assert.ok(B.len[at(e.id)] > 2_500);
  const third = e.points.slice(0, Math.max(2, Math.floor(e.points.length / 3)));
  assert.equal(counted(third, { speed: 30, side: 3, ticks: 12 }).includes(e.id), false);
  assert.equal(counted(e.points, { speed: 30, side: 3, ticks: 12 }).includes(e.id), true);
  const beach = edge('c6436201'); // the Great Highway, 3.2 km
  assert.equal(counted(beach.points, { speed: 25, side: 3, ticks: 12 }).includes(beach.id), true);
});

test('the shortest blocks count when the car drives straight through them', () => {
  const shortest = [...B.len.keys()].filter((i) => B.open[i]).sort((a, b) => B.len[a] - B.len[b]).slice(0, 40);
  assert.ok(B.len[shortest[0]] < 3, 'the shortest is ' + B.len[shortest[0]].toFixed(1) + ' m');
  for (const i of shortest) assert.ok(counted(throughLine(B.edges[i], { lead: 30 }), { speed: 12, side: 1.5 }).includes(B.idOf(i)), B.idOf(i) + ' ' + B.edges[i].name);
});

test('of two parallel streets about 20 m apart only the one under the car counts', () => {
  for (const [a, b] of [['c4665000', 'c7745000'], ['c3582000', 'c4409000'], ['c811000', 'c8768101'], ['c7924000', 'c8510000']]) {
    const gap = Math.hypot(B.gx[at(a)] - B.gx[at(b)], B.gz[at(a)] - B.gz[at(b)]);
    assert.ok(gap > 15 && gap < 26, a + ' and ' + b + ' are ' + gap.toFixed(1) + ' m apart');
    for (const [mine, theirs] of [[a, b], [b, a]]) {
      const got = counted(throughLine(edge(mine)), { side: side(at(mine)) });
      assert.ok(got.includes(mine), edge(mine).name + ' counts');
      assert.equal(got.includes(theirs), false, edge(theirs).name + ' does not');
    }
  }
});

test('a divided boulevard counts the carriageway of the car\'s direction', () => {
  for (const [a, b] of [['c10266101', 'c10266201'], ['c10665101', 'c10665201']]) {
    assert.equal(B.oneway[at(a)] && B.oneway[at(b)], 1);
    for (const [mine, theirs] of [[a, b], [b, a]]) {
      const got = counted(throughLine(edge(mine)), { side: side(at(mine)) });
      assert.ok(got.includes(mine), mine + ' with the arrow');
      assert.equal(got.includes(theirs), false, theirs + ', the other carriageway, does not count');
    }
  }
});

test('a one-way street with nothing beside it counts against the arrow too', () => {
  const id = 'c10118000'; // Pacific Ave in the Financial District, one way
  assert.equal(B.oneway[at(id)], 1);
  assert.ok(counted(throughLine(edge(id), { back: true })).includes(id));
});

test('a jump (act.travel, a restart, a race grid) starts the count fresh: nothing between counts', () => {
  const run = streetRun(roads, 'c3986000', { back: true });
  const line = linePoints(run);
  const tally = createTally(B), det = createDetector(B, tally.flags);
  // At 30% of the first block, then at once 400 m on along the street: no block between counts.
  const start = along(line, 15, 2).next().value;
  det.step(1, true, start[0], start[1], 15);
  let total = 0, far = null;
  for (const p of along(line, 15, 2)) { total += 0.25; if (total > 400) { far = p; break; } }
  assert.equal(det.step(12, true, far[0], far[1], 15), 0);
  assert.equal(det.step(12, true, far[0] + 0.1, far[1], 0), 0);
  assert.equal(tally.stats().city.drivenBlocks, 0);
  // Driving on from there counts again.
  assert.ok(drive(B, tally, linePoints(run.slice(6)), { detector: det, ticks: 12 }).length > 5);
});

test('nothing counts while the player does not drive, and driving again starts where the car is', () => {
  const e = edge('c3976000');
  const tally = createTally(B), det = createDetector(B, tally.flags);
  for (const [x, z] of along(throughLine(e), 15, 2)) assert.equal(det.step(1, false, x, z, 15), 0);
  assert.equal(tally.stats().city.drivenBlocks, 0, 'the autopilot drove it, not the player');
  // (back at the wheel on the far side: the step from the last place before does not count)
  const pts = throughLine(e);
  det.step(1, true, pts[0][0], pts[0][1], 0);
  det.step(1, false, 0, 0, 0);
  const end = pts.at(-1);
  det.step(1, true, end[0], end[1], 0);
  assert.equal(det.step(12, true, end[0] + 1, end[1], 5), 0);
});

test('the closed list is up to date: no block that counts is shut', () => {
  const shut = shutBlocks(world, B);
  const listed = new Set(SHUT);
  const newlyShut = shut.filter((id) => !listed.has(id));
  assert.deepEqual(newlyShut, [], 'these blocks can no longer be driven: run node waterfront/streets-driven/survey.mjs --write');
  // (a listed block that a car can drive again only goes uncounted: not an error, but worth a new survey)
  const open = SHUT.filter((id) => !shut.includes(id));
  if (open.length) console.log('[streets] listed as shut but open now (run the survey again):', open.join(' '));
  for (const id of [...SHUT, ...CUT_OFF, ...IN_TUNNEL]) if (at(id) < 0) console.log('[streets] a closed block is no longer in the road file:', id);
  assert.equal(new Set(CLOSED).size, CLOSED.length, 'no id twice');
});

test('a whole street of a real record: Chestnut St done once, never told again after a reload', () => {
  const run = streetRun(roads, 'c3986000', { back: true });
  const tally = createTally(B);
  const got = drive(B, tally, linePoints(run), { ticks: 12 });
  const chestnut = B.names.find((s) => s.name === 'Chestnut St');
  assert.equal(got.filter((n) => n.newName).map((n) => n.name)[0], 'Chestnut St');
  assert.ok(tally.stats().city.percent > 0 && tally.stats().city.percent < 1);
  assert.equal(got.length, 21);
  if (chestnut.blocks.length === 21) assert.equal(got.at(-1).street?.name, 'Chestnut St');
  assert.ok(JSON.parse(readFileSync(new URL('../../public/tiles/sf/districts.json', import.meta.url))).districts.some((d) => d.id === got[0].district));
});
