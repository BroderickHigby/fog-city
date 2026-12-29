// Upper Market Street lies level from Octavia Boulevard to Douglass Street (issue 733). On the survey its lanes tilted and humped
// up to 2 m on the block past Castro Street; road-level/keeps.mjs onUpperMarket lays that stretch level.
import assert from 'node:assert/strict';
import test from 'node:test';
import { findUneven, raisedPlaces } from '../city-surfaces/road-level.mjs';
import { driveStreet } from '../city-surfaces/road-drive.mjs';
import { loadRaceCity } from '../race/field-table.mjs';
import { onUpperMarket } from '../road-level/keeps.mjs';

const city = await loadRaceCity();
const market = city.roads.edges.filter(onUpperMarket);

test('upper Market from Octavia to Douglass is laid level, the block past Castro with it', () => {
  assert.ok(market.length >= 20, 'edges ' + market.length);
  for (const id of ['c8768201', 'c8769201', 'c8769101']) assert.ok(market.some(e => e.id === id), id);
  const { streets } = findUneven(city.roads, city.ground, { only: new Set(market.map(e => e.id)), raised: raisedPlaces(city.roads) });
  assert.deepEqual(streets.map(f => [f.id, f.x, f.z, f.worst]), []);
});

test('a car holds 30 and 45 mph along every block of it, both ways', () => {
  const bad = [];
  for (const e of market) for (const back of e.oneway ? [false] : [false, true]) for (const mph of [30, 45]) {
    const r = driveStreet(city, e, { back, mph });
    if (!r.whole || r.air > 14) bad.push([e.id, back, mph, +r.driven.toFixed(), r.air, r.walls]);
  }
  assert.deepEqual(bad, []);
});
