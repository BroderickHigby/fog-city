import assert from 'node:assert/strict';
import test from 'node:test';
import { loadRaceCity } from '../race/field-table.mjs';
import { racedStreets } from '../road-level/keeps.mjs';
import { useStations } from '../road-level/index.mjs';
import { driveStreet } from './road-drive.mjs';
import { findSteeper, findUneven, notChecked } from './road-level.mjs';
import known from './road-level.json' with { type: 'json' };

const city = await loadRaceCity(), { roads, ground } = city;
const byId = new Map(roads.edges.map(e => [e.id, e]));

test('every street is level from curb to curb, but for the listed places, and that list only gets shorter', () => {
  const found = findUneven(roads, ground), worse = [];
  for (const f of found.streets) {
    const [tilt, ridge, bump] = known.streets[f.id] ?? [0, 0, 0];
    if (f.tilt > tilt || f.ridge > ridge || f.bump > bump) worse.push(`${f.name} ${f.id} at (${f.x}, ${f.z}): ${f.tilt} tilted, ${f.ridge} ridges, ${f.bump} bumps (listed ${tilt}, ${ridge}, ${bump})`);
  }
  assert.deepEqual(worse, []);
  assert.ok(found.places > 357000, 'places checked ' + found.places);
  assert.ok(found.faulty <= 900, 'uneven places ' + found.faulty);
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
  const NAMED = /^(Long Ave|Kobbe Ave|Patten Rd|Patton St|Crissy Field Ave|Hoffman Ave|Point Lobos Ave)$/;
  const streets = roads.edges.filter(e => NAMED.test(e.name) && !notChecked(e));
  assert.ok(streets.length > 20);
  const bad = [];
  for (const e of streets) for (const back of e.oneway ? [false] : [false, true]) for (const mph of [20, 40]) {
    const r = driveStreet(city, e, { back, mph });
    if (!r.whole || r.air > 14) bad.push([e.name, e.id, back, mph, r.driven, r.air, r.walls]);
  }
  assert.deepEqual(bad, []);
  for (const id of ['c19490000', 'c19595000']) assert.ok(byId.has(id) && !(id in known.streets), id);
});
