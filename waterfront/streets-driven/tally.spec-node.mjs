import test from 'node:test';
import assert from 'node:assert/strict';
import { boxDistricts, gridRoads } from './test-city.mjs';
import { createBlocks } from './blocks.mjs';
import { createTally } from './tally.mjs';
import { formatRecord, parseRecord } from './store.mjs';
import { cityPay, districtPay } from './rules.mjs';

// A grid of 5 by 3 nodes 100 m apart: "EW 0..2" are 4 blocks each (400 m), "NS 0..4" 2 blocks each (200 m);
// 22 blocks, 2,200 m. West (x < 225): 12 blocks, 1,200 m; east: 10 blocks, 1,000 m.
const roads = gridRoads({ nx: 5, nz: 3 });
const districts = boxDistricts([['west', -50, -50, 225, 250], ['east', 225, -50, 450, 250]]);
const build = (o = {}) => createBlocks(o.roads ?? roads, 'districts' in o ? o.districts : districts, o).finish();
const blocks = build();
const at = (id) => blocks.indexOf(id);
/** The ids of the blocks of a street name, west to east or north to south. */
const of = (name) => roads.edges.filter((e) => e.name === name).map((e) => e.id);
const inDistrict = (b, id) => [...Array(b.count).keys()].filter((i) => b.districtAt(i)?.id === id);

test('the grid is what the specs think it is', () => {
  assert.equal(blocks.count, 22);
  assert.equal(blocks.total.blocks, 22);
  assert.equal(Math.round(blocks.total.metres), 2200);
  assert.deepEqual(blocks.districts.map((d) => [d.id, d.blocks, Math.round(d.metres)]), [['west', 12, 1200], ['east', 10, 1000]]);
  assert.equal(blocks.names.length, 8);
});

test('a block counts once, with its street, its district and its length', () => {
  const tally = createTally(blocks);
  const news = tally.add(at('c1000'));
  assert.equal(news.id, 'c1000');
  assert.equal(news.name, 'EW 0');
  assert.equal(news.metres, 100);
  assert.equal(news.district, 'west');
  assert.equal(news.districtName, 'West');
  assert.equal(news.newName, true);
  assert.equal(news.street, null);
  assert.equal(tally.add(at('c1000')), null, 'driven before');
  assert.equal(tally.add(-1), null);
  assert.equal(tally.add(999), null);
  assert.equal(tally.add(1.5), null);
  const s = tally.stats();
  assert.equal(s.city.drivenBlocks, 1);
  assert.equal(Math.round(s.city.driven), 100);
  assert.ok(Math.abs(s.city.percent - 100 / 22) < 1e-9);
  assert.equal(tally.isDriven('c1000'), true);
  assert.equal(tally.isDriven('c1001'), false);
  assert.equal(tally.isDriven('nope'), false);
  assert.deepEqual(tally.driven(), ['c1000']);
});

test('the first block of a name is new, and a street is done when every block of its name is', () => {
  const tally = createTally(blocks);
  const ew = of('EW 0').map((id) => tally.add(at(id)));
  assert.deepEqual(ew.map((n) => n.newName), [true, false, false, false]);
  assert.deepEqual(ew.slice(0, 3).map((n) => n.street), [null, null, null]);
  assert.deepEqual(ew[3].street, { name: 'EW 0', blocks: 4, metres: 400, free: false, news: true });
  const ns = of('NS 0').map((id) => tally.add(at(id)));
  assert.equal(ns[1].street.name, 'NS 0');
  assert.equal(ns[1].street.news, false, 'a street of two blocks and 200 m is no news');
  const s = tally.stats();
  assert.equal(s.streets.started, 2);
  assert.equal(s.streets.done, 2);
  assert.equal(s.streets.total, 8);
});

test('district milestones are told once each, lowest first, with their pay', () => {
  const tally = createTally(blocks);
  const steps = [];
  for (const i of inDistrict(blocks, 'west')) { const n = tally.add(i); steps.push(...n.districtSteps.map((d) => d.step)); }
  assert.deepEqual(steps, [25, 50, 75, 100]);
  assert.equal(tally.district('west').done, true);
  assert.equal(tally.district('west').percent, 100);
  assert.equal(tally.district('east').percent, 0);
  // (the pay is the rule's)
  const t2 = createTally(blocks);
  const west = inDistrict(blocks, 'west');
  let n = null;
  for (const i of west.slice(0, 3)) n = t2.add(i);
  assert.deepEqual(n.districtSteps, [{ step: 25, cents: districtPay(1200, 25) }]);
  assert.equal(t2.stats().districts.done, 0);
});

test('city milestones: the first block of a small city passes 1%, then 5% and 10%', () => {
  const tally = createTally(blocks);
  const ids = of('EW 1');
  assert.deepEqual(tally.add(at(ids[0])).citySteps, [{ step: 1, cents: cityPay(1) }]);
  assert.deepEqual(tally.add(at(ids[1])).citySteps.map((c) => c.step), [5]);
  assert.deepEqual(tally.add(at(ids[2])).citySteps.map((c) => c.step), [10]);
  assert.deepEqual(tally.add(at(ids[3])).citySteps, []);
  assert.equal(tally.stats().city.reached, 10);
});

test('a stored record loads without telling anything again, and goes on where it stopped', () => {
  const a = createTally(blocks);
  for (const i of inDistrict(blocks, 'west')) a.add(i);
  a.add(at(of('EW 0')[3]));
  const text = formatRecord(a.snapshot());
  const b = createTally(blocks);
  b.load(parseRecord(text));
  assert.deepEqual(b.stats().city, a.stats().city);
  assert.deepEqual(b.stats().streets, a.stats().streets);
  assert.equal(b.district('west').reached, 100);
  assert.equal(b.add(at('c1000')), null, 'a block of the record is driven');
  // (the next block in the east tells only what is new)
  const n = b.add(at(of('EW 1')[3]));
  assert.deepEqual(n.citySteps, []);
  assert.deepEqual(n.districtSteps, [], 'east: 2 of 10 blocks is under 25%');
  assert.ok(b.version() > 0);
});

test('a record that passed a milestone without telling it pays it on the next block (late pay)', () => {
  const east = inDistrict(blocks, 'east');
  const ids = east.slice(0, 4).map((i) => blocks.idOf(i));
  const b = createTally(blocks);
  b.load({ ids, d: {}, c: 0 });
  assert.equal(b.district('east').reached, 0);
  const n = b.add(east[4]);
  assert.deepEqual(n.districtSteps.map((d) => d.step), [25, 50], 'two at once');
  assert.deepEqual(n.citySteps.map((c) => c.step), [1, 5, 10], '500 of 2,200 m');
});

test('ids of another road graph and milestones of unknown districts are kept for the next save', () => {
  const b = createTally(blocks);
  b.load({ ids: ['c1000', 'c999999', 'x-weird', 'c1000'], d: { west: 25, atlantis: 50 }, c: 1 });
  assert.equal(b.stats().city.drivenBlocks, 1);
  const snap = b.snapshot();
  assert.deepEqual([...snap.nums], [1000, 999999]);
  assert.deepEqual(snap.odd, ['x-weird']);
  assert.deepEqual(snap.d, { atlantis: 50, west: 25 });
  assert.equal(snap.c, 1);
  const again = parseRecord(formatRecord(snap));
  assert.deepEqual(new Set(again.ids), new Set(['c1000', 'c999999', 'x-weird']));
});

test('the percent is 100 only when every block is driven', () => {
  const long = { nodes: [], edges: [
    { id: 'c1', a: 'a', b: 'b', kind: 'residential', name: 'Long St', widthM: 10, points: [[0, 0], [10_000, 0]] },
    { id: 'c2', a: 'b', b: 'c', kind: 'residential', name: 'Short St', widthM: 10, points: [[10_000, 0], [10_000, 0.6]] },
  ] };
  const b = build({ roads: long, districts: null });
  const t = createTally(b);
  t.add(b.indexOf('c1'));
  assert.ok(t.cityPercent() < 100, 'all but 0.6 m of 10 km is not 100%');
  assert.ok(t.cityPercent() >= 99.99 - 1e-9);
  t.add(b.indexOf('c2'));
  assert.equal(t.cityPercent(), 100);
});

test('closed blocks and walk-only edges do not count anywhere', () => {
  const extra = { nodes: roads.nodes, edges: [...roads.edges, { id: 'c5000', a: 'n0_0', b: 'n0_1', kind: 'stairs', name: 'Some Steps', widthM: 3, points: [[5, 0], [5, 100]] }] };
  const b = build({ roads: extra, closed: ['c1001'] });
  assert.equal(b.count, 22, 'the stairs are no block');
  assert.equal(b.indexOf('c5000'), -1);
  assert.equal(b.total.blocks, 21, 'the closed block is not in the totals');
  const t = createTally(b);
  assert.equal(t.add(b.indexOf('c1001')), null);
  const news = ['c1000', 'c1002', 'c1003'].map((id) => t.add(b.indexOf(id)));
  assert.equal(news[2].street.name, 'EW 0', 'the street is done without its closed block');
  assert.equal(news[2].street.blocks, 3);
});

test('a block with no real name counts for the percent, not as a street', () => {
  const named = { nodes: [], edges: [
    { id: 'c1', a: 'a', b: 'b', kind: 'other', name: 'Unnamed 42', widthM: 8, points: [[0, 0], [100, 0]] },
    { id: 'c2', a: 'b', b: 'c', kind: 'other', name: '', widthM: 8, points: [[100, 0], [200, 0]] },
    { id: 'c3', a: 'c', b: 'd', kind: 'residential', name: 'Unnamed Way', widthM: 8, points: [[200, 0], [300, 0]] },
  ] };
  const b = build({ roads: named, districts: null });
  assert.deepEqual(b.names.map((n) => n.name), ['Unnamed Way'], 'a real name that begins with "Unnamed" is still a name');
  const t = createTally(b);
  const n = t.add(b.indexOf('c1'));
  assert.equal(n.name, '');
  assert.equal(n.newName, false);
  assert.equal(n.district, null);
  assert.equal(t.add(b.indexOf('c2')).newName, false);
  assert.equal(t.stats().streets.started, 0);
  assert.ok(Math.abs(t.cityPercent() - 200 / 3) < 1e-9);
});

test('close to done: streets begun with one or two blocks left, nearest first', () => {
  const t = createTally(blocks);
  for (const id of of('EW 0').slice(0, 3)) t.add(at(id));   // one left: the block from x 300 to 400 on z 0
  for (const id of of('EW 2').slice(0, 2)) t.add(at(id));   // two left: x 200 to 400 on z 200
  for (const id of of('EW 1').slice(0, 1)) t.add(at(id));   // three left: not close
  t.add(at(of('NS 4')[0]));                                  // one left: x 400, z 100 to 200
  const close = t.closeToDone(390, 10);
  assert.deepEqual(close.map((c) => [c.name, c.left]), [['EW 0', 1], ['NS 4', 1], ['EW 2', 2]]);
  assert.equal(close[0].id, 'c1003');
  assert.deepEqual([Math.round(close[0].x), Math.round(close[0].z)], [350, 0], 'the middle of the block left');
  assert.ok(close[0].away < close[1].away);
  assert.equal(t.closeToDone(0, 0, { max: 1 }).length, 1);
  // Far away (5 km): only the streets within 3 km show, and when none is, the two nearest anywhere.
  assert.deepEqual(t.closeToDone(5_000, 0).map((c) => c.name), ['NS 4', 'EW 0']);
  assert.deepEqual(t.closeToDone(390, 10, { within: 150 }).map((c) => c.name), ['EW 0', 'NS 4'], 'within 150 m: the two that are');
  assert.deepEqual(t.closeToDone(390, 10, { within: 50 }).map((c) => c.name), ['EW 0']);
  assert.deepEqual(createTally(blocks).closeToDone(0, 0), [], 'nothing begun, nothing close');
});
