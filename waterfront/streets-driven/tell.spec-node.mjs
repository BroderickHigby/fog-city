import test from 'node:test';
import assert from 'node:assert/strict';
import { boxDistricts, gridRoads } from './test-city.mjs';
import { createBlocks } from './blocks.mjs';
import { createTally } from './tally.mjs';
import { tellBlock } from './tell.mjs';
import { districtPay } from './rules.mjs';

// The grid of tally.spec: "EW 0..2" 4 blocks each (400 m), "NS 0..4" 2 blocks each; west 1,200 m, east 1,000 m.
const roads = gridRoads({ nx: 5, nz: 3 });
const districts = boxDistricts([['west', -50, -50, 225, 250], ['east', 225, -50, 450, 250]]);
const blocks = createBlocks(roads, districts).finish();
const of = (name) => roads.edges.filter((e) => e.name === name).map((e) => blocks.indexOf(e.id));
const money = (c) => '$' + (c / 100).toLocaleString('en-US');
/** Add a block and tell it, as index.js does. */
const tell = (tally, i) => { const news = tally.add(i); return news ? tellBlock(news, tally.stats(), { money }) : null; };

test('every new block is one street event with exactly the agreed fields', () => {
  const tally = createTally(blocks);
  const out = tell(tally, of('EW 0')[0]);
  const street = out.events.filter((e) => e.type === 'street');
  assert.equal(street.length, 1);
  assert.deepEqual(Object.keys(street[0].detail).sort(), ['district', 'id', 'metres', 'name', 'newName']);
  assert.deepEqual(street[0].detail, { id: 'c1000', name: 'EW 0', district: 'west', metres: 100, newName: true });
  const second = tell(tally, of('EW 0')[1]);
  assert.deepEqual(second.events.map((e) => e.type), ['street']);
  assert.equal(second.events[0].detail.newName, false);
});

test('the first street of a record explains itself; later new streets are routine notes that merge', () => {
  const tally = createTally(blocks);
  const first = tell(tally, of('EW 0')[0]).notes.filter((n) => n.kind === 'street'); // (in this small city the first block is also 1% of it)
  assert.equal(first.length, 1);
  assert.equal(first[0].title, 'New street · EW 0');
  assert.equal(first[0].priority, 1);
  assert.equal(first[0].key, 'street-first', 'not merged away by the next new street');
  assert.match(first[0].line, /counts/);
  const next = tell(tally, of('NS 0')[0]).notes.filter((n) => n.kind === 'street');
  assert.equal(next.length, 1);
  assert.deepEqual([next[0].title, next[0].key, next[0].priority, next[0].kind], ['New street · NS 0', 'street', 0, 'street']);
  assert.match(next[0].line, /^West \d+(\.\d)?% driven$/, next[0].line);
  // (a block of a street already begun says nothing on the HUD)
  assert.deepEqual(tell(tally, of('EW 0')[1]).notes.filter((n) => n.kind === 'street'), []);
});

test('a finished street is news only when it is a street of some length', () => {
  const tally = createTally(blocks);
  let out = null;
  for (const i of of('EW 1')) out = tell(tally, i);
  const done = out.notes.find((n) => n.key === 'street-done');
  assert.equal(done.title, 'Every block of EW 1');
  assert.equal(done.priority, 1);
  assert.match(done.line, /^4 blocks · 0\.4 km · 1 streets? done$/, done.line);
  for (const i of of('NS 1')) out = tell(tally, i);
  assert.equal(out.notes.some((n) => n.key === 'street-done'), false, 'two blocks, 200 m: no news');
});

test('a freeway is "All of", not "Every block of"', () => {
  const free = { nodes: [], edges: [0, 1, 2].map((k) => ({ id: 'c' + (10 + k), a: 'n' + k, b: 'n' + (k + 1), kind: 'freeway', name: 'Hwy 9', widthM: 14, oneway: true, points: [[k * 200, 0], [(k + 1) * 200, 0]] })) };
  const b = createBlocks(free, null).finish();
  const tally = createTally(b);
  let out = null;
  for (let i = 0; i < 3; i++) out = tellBlock(tally.add(i), tally.stats(), { money });
  assert.equal(out.notes.find((n) => n.key === 'street-done').title, 'All of Hwy 9');
});

test('district milestones: an event each with exactly the agreed fields, the pay once, one note', () => {
  const tally = createTally(blocks);
  const west = [...Array(blocks.count).keys()].filter((i) => blocks.districtAt(i)?.id === 'west');
  const told = [];
  for (const i of west) told.push(tell(tally, i));
  const events = told.flatMap((o) => o.events.filter((e) => e.type === 'district'));
  assert.deepEqual(events.map((e) => e.detail), [25, 50, 75, 100].map((percent) => ({ district: 'west', percent })));
  const pay = told.flatMap((o) => o.pay).filter((p) => p.id.startsWith('streets:district:'));
  assert.deepEqual(pay, [25, 50, 75, 100].map((s) => ({ id: 'streets:district:west:' + s, cents: districtPay(1200, s) })));
  const quarter = told.find((o) => o.events.some((e) => e.type === 'district' && e.detail.percent === 25)).notes.find((n) => n.kind === 'district');
  assert.equal(quarter.title, 'West 25% driven');
  assert.equal(quarter.priority, 1);
  assert.equal(quarter.line, '+' + money(districtPay(1200, 25)) + ' · next at 50%');
  const all = told.at(-1).notes.find((n) => n.kind === 'district' && n.title.startsWith('West'));
  assert.equal(all.title, 'West: every block driven');
  assert.equal(all.priority, 2);
  assert.match(all.line, /1 of 2 districts done/);
});

test('city milestones pay once under their own id and say so', () => {
  const tally = createTally(blocks);
  const out = tell(tally, of('EW 2')[0]);
  assert.deepEqual(out.pay.find((p) => p.id === 'streets:city:1'), { id: 'streets:city:1', cents: 5_000 });
  const note = out.notes.find((n) => n.title === '1% of San Francisco driven');
  assert.ok(note, 'the city note');
  assert.match(note.line, /^\+\$50 · /);
});

test('driving all of the city pays every milestone exactly once, under ids unique for ever', () => {
  const tally = createTally(blocks);
  const pay = [], events = [];
  for (let i = 0; i < blocks.count; i++) { const o = tell(tally, i); pay.push(...o.pay); events.push(...o.events); }
  assert.equal(new Set(pay.map((p) => p.id)).size, pay.length, 'no id twice');
  assert.ok(pay.every((p) => Number.isSafeInteger(p.cents) && p.cents > 0));
  assert.equal(pay.filter((p) => p.id.startsWith('streets:city:')).length, 7);
  assert.equal(pay.filter((p) => p.id.startsWith('streets:district:')).length, 8);
  assert.equal(events.filter((e) => e.type === 'street').length, blocks.count);
  assert.equal(events.filter((e) => e.type === 'street' && e.detail.newName).length, blocks.names.length);
  // The end of the city is a big note.
  const last = tellBlock({ ...tally.add(0) ?? { index: 0, id: 'c1000', name: 'EW 0', metres: 100, district: 'west', districtName: 'West', newName: false, street: null, districtSteps: [], citySteps: [{ step: 100, cents: 100_000 }] } }, tally.stats(), { money });
  assert.equal(last.notes.find((n) => n.title === 'Every street in San Francisco driven').priority, 2);
});
