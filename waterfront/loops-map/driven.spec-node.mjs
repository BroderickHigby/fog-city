// The streets driven on the map: the cache follows the streets module's version() and nothing else, holds every
// point of every driven block (the whole city in about a millisecond), and the districts' lines read as the
// Streets page reads. The real tally (streets-driven) on a grid city, then the real road file and districts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createBlocks } from '../streets-driven/blocks.mjs';
import { createTally } from '../streets-driven/tally.mjs';
import { CLOSED } from '../streets-driven/closed.mjs';
import { boxDistricts, gridRoads } from '../streets-driven/test-city.mjs';
import { FREEWAY, MAIN, STREET, classOf, createDrivenCache, districtAt, districtLine, districtPlaces, districtRows, sideOrder } from './driven.mjs';

const lookup = (roads) => { const byId = new Map(roads.edges.map((e) => [e.id, e])); return (id) => byId.get(id) ?? null; };

test('the cache follows version(): made again when it moves, never in between', () => {
  const roads = gridRoads({ nx: 5, nz: 3 });
  const B = createBlocks(roads, boxDistricts([['west', -50, -50, 225, 250], ['east', 225, -50, 450, 250]])).finish();
  const tally = createTally(B);
  const cache = createDrivenCache(lookup(roads));
  assert.equal(cache.update(tally.version(), tally.driven()), true, 'the first look makes it');
  assert.deepEqual([cache.count, cache.points], [0, 0], 'nothing driven: nothing to draw');
  assert.equal(cache.update(tally.version(), tally.driven()), false, 'the same version: nothing is made');
  tally.add(B.indexOf('c1000')); tally.add(B.indexOf('c1001'));
  assert.equal(cache.update(tally.version(), tally.driven()), true);
  assert.deepEqual([cache.count, cache.points, cache.builds], [2, 4, 2]);
  assert.deepEqual([...cache.xs.subarray(0, 4)], [0, 100, 100, 200], 'the points, one block after another');
  assert.deepEqual([...cache.start.subarray(0, 3)], [0, 2, 4]);
  assert.deepEqual([...cache.box.subarray(0, 4)], [0, 0, 100, 0], 'a box per block');
  assert.equal(cache.seen(0, -10, -10, 50, 50), true);
  assert.equal(cache.seen(1, -10, -10, 50, 50), false, 'the second block is out of that view');
  assert.equal(cache.update(tally.version(), tally.driven()), false);
  tally.add(B.indexOf('c1000'));
  assert.equal(cache.update(tally.version(), tally.driven()), false, 'a block driven again changes nothing');
  const before = cache.xs;
  tally.add(B.indexOf('c1002'));
  assert.equal(cache.update(tally.version(), tally.driven()), true);
  assert.equal(cache.count, 3);
  assert.equal(cache.xs, before, 'the arrays had room: none is made again');
  assert.equal(cache.update(99, ['c1000', 'gone', 'c1001']), true, 'an id this road graph does not have is skipped');
  assert.deepEqual([cache.count, cache.missing], [2, 1]);
  assert.equal(cache.update(100, null), true);
  assert.equal(cache.count, 0);
});

test('a block\'s line is as wide as its class on the map', () => {
  assert.deepEqual(['residential', 'alley', 'other', 'collector', 'arterial', 'freeway', 'ramp', undefined].map(classOf), [STREET, STREET, STREET, MAIN, MAIN, FREEWAY, FREEWAY, STREET]);
});

test('the whole city driven: every point in the cache, fast enough to make while the map is open', (t) => {
  const tile = (name) => JSON.parse(readFileSync(new URL('../../public/tiles/sf/' + name, import.meta.url)));
  const roads = tile('roads.json'), districts = tile('districts.json');
  const B = createBlocks(roads, districts, { closed: CLOSED }).finish();
  const tally = createTally(B);
  for (let i = 0; i < B.count; i++) tally.add(i);
  const ids = tally.driven();
  const edgeOf = lookup(roads), cache = createDrivenCache(edgeOf);
  const t0 = performance.now();
  cache.update(tally.version(), ids);
  const first = performance.now() - t0;
  const t1 = performance.now();
  for (let k = 0; k < 5; k++) cache.update(-k, ids);
  const again = (performance.now() - t1) / 5;
  const points = ids.reduce((n, id) => n + edgeOf(id).points.length, 0);
  t.diagnostic(ids.length + ' blocks, ' + points + ' points: made in ' + first.toFixed(1) + ' ms, again in ' + again.toFixed(1) + ' ms');
  assert.equal(cache.count, ids.length, ids.length + ' blocks');
  assert.equal(cache.points, points);
  assert.ok(again < 25, 'made again in ' + again.toFixed(1) + ' ms (first ' + first.toFixed(1) + ' ms)');

  // the districts: every name stands on its district, and the lines read as the Streets page reads them
  const places = districtPlaces(districts);
  assert.equal(places.size, districts.districts.length);
  let own = 0;
  for (const d of districts.districts) if (districtAt(districts, places.get(d.id).x, places.get(d.id).z) === d.id) own++;
  assert.ok(own >= districts.districts.length - 2, own + ' of ' + districts.districts.length + ' names stand on their own district');
  assert.equal(districtAt(districts, 0, 0), 'financial-district-south-beach', 'the Ferry Building');
  assert.equal(districtAt(districts, -3760, -692), 'marina');
  assert.equal(districtAt(districts, 5000, -5000), null, 'the bay');
  const all = districtRows({ ready: true, ...tally.stats() });
  assert.equal(all.size, districts.districts.length);
  assert.ok([...all.values()].every((r) => r.done && r.line === 'Every block driven' && r.text === '100%'));
});

test('the districts\' lines: a percent as the Streets page writes it, never 0 once driven, never 100 before all', () => {
  assert.equal(districtLine(0), '0% driven');
  assert.equal(districtLine(0.04), '0.1% driven');
  assert.equal(districtLine(62.35), '62.3% driven');
  assert.equal(districtLine(99.97), '99.9% driven');
  assert.equal(districtLine(99.97, true), 'Every block driven');
  assert.equal(districtLine(100), 'Every block driven');
  assert.equal(districtRows({ ready: false }).size, 0, 'not ready: no lines');
  assert.equal(districtRows(null).size, 0);
  const rows = districtRows({ ready: true, districts: { list: [
    { id: 'marina', name: 'Marina', percent: 62.35, done: false, drivenBlocks: 200, blocks: 410 },
    { id: 'nob-hill', name: 'Nob Hill', percent: 0, done: false, drivenBlocks: 0, blocks: 254 },
    { id: 'x', name: 'X', percent: NaN, done: false }, null,
  ] } });
  assert.deepEqual(rows.get('marina'), { id: 'marina', name: 'Marina', percent: 62.35, text: '62.3%', line: '62.3% driven', done: false, driven: 200, blocks: 410 });
  assert.equal(rows.get('nob-hill').line, '0% driven');
  assert.equal(rows.get('x').text, '0%', 'a broken percent reads 0');
  const places = new Map([['marina', { x: 0, z: 0 }], ['nob-hill', { x: 500, z: 0 }], ['x', { x: 100, z: 0 }]]);
  assert.deepEqual(sideOrder(rows.values(), places, { x: 450, z: 0 }).map((r) => r.id), ['nob-hill', 'x', 'marina'], 'nearest first');
  assert.deepEqual(sideOrder(rows.values(), places, { x: 450, z: 0 }, 'marina').map((r) => r.id), ['marina', 'nob-hill', 'x'], 'where the player is, first');
  assert.deepEqual(sideOrder(rows.values(), places, null).map((r) => r.id), ['marina', 'nob-hill', 'x'], 'no place known: by name');
});

test('the nearest new street: the middle of the nearest block not driven yet', async () => {
  const { blockMiddles, middleOf, nearestUndriven } = await import('./driven.mjs');
  assert.deepEqual(middleOf([[0, 0], [100, 0]]), [50, 0]);
  assert.deepEqual(middleOf([[0, 0], [30, 0], [30, 40]]), [30, 5], 'halfway along the street, not between its ends');
  assert.equal(middleOf([[5, 5]]), null);
  const roads = gridRoads({ nx: 4, nz: 2 });
  roads.edges.push({ id: 'w1', kind: 'path', points: [[0, 0], [0, -50]] });
  const counted = (id) => id !== 'w1';
  const mids = blockMiddles(roads.edges, counted);
  assert.equal(mids.n, roads.edges.length - 1, 'a walk that is no block of the count has no middle');
  const driven = new Set();
  const at = (x, z) => { const i = nearestUndriven(mids, (id) => driven.has(id), x, z); return i < 0 ? null : mids.ids[i]; };
  assert.equal(at(40, 10), 'c1000', 'EW 0 from 0 to 100: its middle is at (50, 0)');
  driven.add('c1000');
  assert.equal(at(40, 10), 'c1006', 'driven: the next nearest, NS 0 (middle at (0, 50))');
  for (const id of mids.ids) driven.add(id);
  assert.equal(at(40, 10), null, 'every block driven');
  assert.equal(nearestUndriven(mids, () => false, NaN, 0), -1, 'no player: no answer');
});
