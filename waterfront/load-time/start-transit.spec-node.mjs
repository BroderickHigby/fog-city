// The start draws the rails and stations by the Ferry Building from the few transit records in the game's code
// (start-transit.json), not from the whole muni.json.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { buildAlignment } from '../streetcar/alignment.mjs';
import { metroRoute } from '../metro/route.mjs';
import { MUNI, START_TRANSIT, startTransit } from './start-transit.mjs';

const read = (url) => JSON.parse(readFileSync(url, 'utf8'));
const muni = read(MUNI), start = read(START_TRANSIT);

test('the records of the start are those of muni.json: write them again after it changes', () => {
  assert.deepEqual(start, startTransit(muni), 'run: node waterfront/load-time/start-transit.mjs');
  assert.ok(readFileSync(START_TRANSIT).length < 4000, 'a few records, not the city');
});

test('the N Judah and the F line are the same from them', () => {
  assert.ok(metroRoute(muni).stops.length === 5);
  assert.deepEqual(metroRoute(start), metroRoute(muni));
  const roads = read(new URL('../../public/tiles/sf/roads.json', import.meta.url)), ground = (x, z) => 3 + x / 5000 - z / 9000;
  const plain = (transit) => JSON.stringify(buildAlignment(roads, transit, ground));
  assert.equal(plain(start), plain(muni));
  assert.equal(buildAlignment(roads, start, ground).stops.south.source.length, 2);
});

test('the start asks for the whole file only for the tables near the stops', () => {
  const main = readFileSync(new URL('../main.js', import.meta.url), 'utf8');
  assert.ok(!main.includes('muni.json'), 'main.js would wait for 0.13 MB again');
  assert.match(main, /createEmbarcaderoMetro\(scene, startTransit, ground\)/);
  assert.match(main, /muni: startTransit,/);
});
