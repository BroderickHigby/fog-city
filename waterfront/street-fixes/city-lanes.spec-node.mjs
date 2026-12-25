// Every street of the city, every 5 m: no wall and no post in a lane (scripts/qa/waterfront/route-audit/city-lanes.mjs).
// Before the streets were fitted between their buildings (scripts/assets/street-fit-widths.mjs) 1,418 streets had a
// wall more than 0.3 m inside the curb line, and 1,051 signals, signs and lamps stood in the road.
import assert from 'node:assert/strict';
import test from 'node:test';
import { BRIDGES } from '../../scripts/assets/street-fit-widths.mjs';
import { createNeighborhoodCurbs } from '../neighborhood-curbs.mjs';
import { loadCity, objectsInLanes, solidsInLanes, streetsOf } from '../../scripts/qa/waterfront/route-audit/city-lanes.mjs';

/** The streets that still have a wall in them, by the reason. Take a street out of the list when it is repaired; add none. */
const LEFT = {
  'Pier 70: the street is new or planned, and the shipyard halls of the survey still stand on it':
    'c15227000 c15322000 c15233000 c15234000 c15235000 c15240000 c12935002',
  'Treasure Island: the new street grid passes the three old halls that were kept':
    'c14252000 c15318000 c14256000 c14257000 c14317000 c14318000 c14357000',
  'the street goes under or through one building (a garage, a hall, a deck) that has no opening in the model':
    'c13686201 c13686101 c2951000 c15003000 c15006000 c15089000 c5186000 c15354000 c19814000 c19815000 c7896000 c7897000 c4082000 c15248000 c15345000 c5203000 c19956000',
  'the bridge of a building over the street, solid down to the asphalt in the survey (BRIDGES in scripts/assets/street-fit-widths.mjs): opened next':
    'c2756000 c2757000 c7038000 c7759000 c8776102 c8776203 c13539101 c13539201',
  'the Presidio has its own street correction here (waterfront/presidio)': 'c13745000',
  'a dead end or an alley whose houses stand closer than a car is wide, or over its last yards; drawn narrow, and no traffic uses it':
    `c6893000 c9043000 c13592000 c15095000 c15342000 c19966000 c6226000 c8685000 c2507000 c2748000 c11801000 c15088000 c19964000 c2266000 c2546000
    c4891000 c6774000 c7026000 c7156000 c7181000 c8587000 c9327000 c9329000 c11090000 c10591000 c10961000 c15085000 c4367000 c4666000 c4794000 c5228000
    c5461000 c6290000 c6933000 c7180000 c9027000 c9606000 c4261000 c10601000 c12109000 c2129000 c2554000 c3092000 c4568000 c5044000 c5080000 c6687000
    c8309000 c8736000 c9717000 c13395000 c2722000 c15078000 c19846000 c2749000 c4226000 c8078000 c6869000 c10774000 c19660000 c2301000 c3372000 c3687000
    c4688000 c5602000 c2723000 c5046000`,
};
/** Posts on corners laid out by hand (the Embarcadero, Pier 45's plaza, Bay Street), where the plaza's own paving counts as road. */
const POSTS_LEFT = ['corner:n24819000:4', 'corner:n25594000:2', 'sig:n25474000:c7776000', 'sig:n25533000:c4306000', 'sig:n25594000:c12466000', 'sig:n26705000:c2785001'];

const city = loadCity(), streets = streetsOf(city.roads);

test('no wall stands in a lane of any street, but for the listed ones', () => {
  const { rows, places } = solidsInLanes(city.world, streets), known = new Set(Object.values(LEFT).flatMap((ids) => ids.split(/\s+/)));
  assert.ok(streets.length > 15000 && places > 370000, `${streets.length} streets, ${places} places`);
  assert.deepEqual([...new Set(rows.map((r) => r.edge))].filter((id) => !known.has(id)), [], 'a wall in a street that is not in the list');
  const busy = rows.filter((r) => (r.kind === 'arterial' || r.kind === 'collector') && !BRIDGES.some((b) => b.id === r.id));
  assert.deepEqual([...new Set(busy.map((r) => r.name))], [], 'no busy street has one, but for the bridges');
});

test('no tree, hydrant, signal, sign or lamp stands in a lane or on the open middle of a junction', () => {
  const { rows, total } = objectsInLanes(city, streets);
  assert.ok(total > 150000, `${total} objects`);
  assert.deepEqual(rows.map((r) => r.id).filter((id) => !POSTS_LEFT.includes(id)), []);
});

test('Grant Avenue at California Street has a sidewalk along all of both sides', () => {
  const stream = createNeighborhoodCurbs(city.roads, city.world, { markings: city.tables.markings }), strips = [];
  for (let x = -20; x <= -17; x++) for (let z = -5; z <= 0; z++) strips.push(...stream.inspectChunk(x, z).segments);
  for (const edge of ['c6397000', 'c6398000', 'c6399000']) for (const side of [-1, 1]) {
    const pieces = strips.filter((s) => s.edge === edge && s.side === side).length;
    assert.ok(pieces > stream.edge(edge).K * 0.9, `${edge} side ${side}: ${pieces} pieces`); // (half of them before)
  }
});
