import assert from 'node:assert/strict';
import test from 'node:test';
import { makePath, pathPoint } from '../../src/sim/roads.ts';
import { loadRaceCity } from '../race/field-table.mjs';
import { inSouth, inWest, racedStreets } from '../road-level/keeps.mjs';
import { useStations } from '../road-level/index.mjs';
import { driveStreet } from './road-drive.mjs';
import { findSteeper, findUneven, isRaised, notChecked, raisedPlaces } from './road-level.mjs';
import known from './road-level.json' with { type: 'json' };

const city = await loadRaceCity(), { roads, ground } = city;
const byId = new Map(roads.edges.map(e => [e.id, e])), raised = raisedPlaces(roads);

test('every street is level from curb to curb, but for the listed places, and that list only gets shorter', () => {
  const found = findUneven(roads, ground, { raised }), worse = [];
  for (const f of found.streets) {
    const [tilt, ridge, bump] = known.streets[f.id] ?? [0, 0, 0];
    if (f.tilt > tilt || f.ridge > ridge || f.bump > bump) worse.push(`${f.name} ${f.id} at (${f.x}, ${f.z}): ${f.tilt} tilted, ${f.ridge} ridges, ${f.bump} bumps (listed ${tilt}, ${ridge}, ${bump})`);
  }
  assert.deepEqual(worse, []);
  assert.ok(found.places > 357000, 'places checked ' + found.places);
  // (level so far: the west, the south and the islands, road-level/keeps.mjs; the rest of the city has the ground of the survey)
  const west = findUneven(roads, ground, { only: new Set(roads.edges.filter(inWest).map(e => e.id)) });
  assert.ok(west.places > 100000 && west.faulty <= 250, `uneven places in the west ${west.faulty} of ${west.places}`);
  const south = findUneven(roads, ground, { only: new Set(roads.edges.filter(inSouth).map(e => e.id)) });
  assert.ok(south.places > 100000 && south.faulty <= 650, `uneven places in the south ${south.faulty} of ${south.places}`);
  assert.ok(found.faulty <= 9200, 'uneven places ' + found.faulty);
});

test('the check leaves out only the jumps that a race adds, and at 40 mph a car passes them as it passes any street', () => {
  // (Twin Peaks: four. Grant Ave and Stockton St: three, on the ladder's race and on the same race as a start)
  const spots = new Map(raised.map(r => [r.name, r]));
  assert.ok(spots.size <= 7 && raised.every(r => r.reach < 31), [...spots.keys()].join(', '));
  const HILL = { c3534000: 36 }; // (California St at Grant Ave: its own hill throws a car there, just as long without these jumps)
  const bad = [];
  let drives = 0;
  for (const spot of spots.values()) for (const e of roads.edges) for (const back of notChecked(e) ? [] : e.oneway ? [false] : [false, true]) {
    const points = back ? [...e.points].reverse() : e.points, path = makePath(points.map(p => p[0]), points.map(p => p[1])), on = [];
    for (let s = 0; s <= path.len; s += 2) { const p = pathPoint(path, s); if (isRaised([spot], p.x, p.z)) on.push(s); }
    // (a run that would start just past the head of its street starts at the head: on Rex Ave it set the car down flat on the far side of the crest)
    const from = on[0] - 40 < 20 ? 3 : on[0] - 40, stop = Math.min(path.len - 3, on.at(-1) + 40) - from;
    if (!(stop > 10)) continue;
    const r = driveStreet(city, e, { back, mph: 40, from, stop });
    drives++;
    if (!r.whole || r.air > (HILL[e.id] ?? 18)) bad.push([spot.name, e.name, e.id, back, +r.driven.toFixed(), r.air]);
  }
  assert.ok(drives >= 40, 'drives ' + drives);
  assert.deepEqual(bad, []);
});

test('leveling makes no hump along a street: hardly any climbs steeper than on the surveyed hill, and none on a race course', async () => {
  useStations('');
  const survey = (await loadRaceCity()).ground, steeper = findSteeper(roads, ground, survey), raced = racedStreets(roads);
  assert.deepEqual(steeper.filter(f => raced.has(f.id)), []);
  assert.ok(steeper.length <= 120, 'streets with a steeper place ' + steeper.length);
  assert.ok(steeper[0].more < .17, JSON.stringify(steeper[0]));
});

test('the check leaves out only the roads with a reason, and never more of them', () => {
  const skipped = {};
  for (const e of roads.edges) { const why = notChecked(e); if (why) skipped[why] = (skipped[why] ?? 0) + 1; }
  for (const [why, n] of Object.entries(skipped)) assert.ok(n <= (known.skipped[why] ?? 0), `${why}: ${n}`);
});

test('the streets that players named stay whole: a car holds 20 and 40 mph over them, both ways', () => {
  // (Hoffman Avenue lies in the part of the city that is not level yet)
  const NAMED = /^(Long Ave|Kobbe Ave|Patten Rd|Patton St|Crissy Field Ave|Hoffman Ave|Point Lobos Ave)$/;
  const streets = roads.edges.filter(e => NAMED.test(e.name) && !notChecked(e) && inWest(e));
  assert.ok(streets.length > 20);
  const bad = [];
  for (const e of streets) for (const back of e.oneway ? [false] : [false, true]) for (const mph of [20, 40]) {
    const r = driveStreet(city, e, { back, mph });
    if (!r.whole || r.air > 14) bad.push([e.name, e.id, back, mph, r.driven, r.air, r.walls]);
  }
  assert.deepEqual(bad, []);
  for (const id of ['c19490000', 'c19595000']) assert.ok(byId.has(id) && !(id in known.streets), id);
});
