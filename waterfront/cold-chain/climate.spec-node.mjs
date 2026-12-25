// The microclimates on the real city: every district of the districts file has its air and belt, the fog belt is the
// coolest and the east the warmest, every weather of the game is known, the bay breeze lies along the water and not
// inland, and a place's district is found the same with and without the hint.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { WEATHER_CHOICES } from '../art/presets.js';
import { BELTS, BREEZY, DEFAULT_WEATHER, DISTRICT_AIR, NOWHERE, WEATHER, climate, createBreeze, districtAt, toC, toF } from './climate.mjs';
import { RUNS } from './runs.mjs';

const source = (name) => readFileSync(new URL('../../public/tiles/sf/' + name, import.meta.url));
const districts = JSON.parse(source('districts.json')).districts;
const roads = JSON.parse(source('roads.json'));

test('every district has its air and its belt, and nothing else does', () => {
  const ids = districts.map((d) => d.id).sort();
  assert.equal(ids.length, 41);
  assert.deepEqual(Object.keys(DISTRICT_AIR).sort(), ids);
  for (const [id, [air, belt]] of Object.entries(DISTRICT_AIR)) {
    assert.ok(BELTS.includes(belt), id);
    assert.ok(Number.isInteger(air) && air >= 14 && air <= 25, id + ' ' + air);
  }
  assert.ok(BELTS.includes(NOWHERE[1]));
});

test('the fog belt is the coolest, the sunny east the warmest; the Mission warmest of all', () => {
  const mean = (belt) => { const a = Object.values(DISTRICT_AIR).filter((v) => v[1] === belt).map((v) => v[0]); return a.reduce((s, x) => s + x, 0) / a.length; };
  assert.ok(mean('west') + 2.5 < mean('middle'), 'west ' + mean('west') + ' middle ' + mean('middle'));
  assert.ok(mean('middle') + 1.5 < mean('east'), 'middle ' + mean('middle') + ' east ' + mean('east'));
  const hottest = Math.max(...Object.values(DISTRICT_AIR).map((v) => v[0]));
  assert.equal(DISTRICT_AIR.mission[0], hottest);
  for (const id of ['outer-richmond', 'sunset-parkside', 'presidio']) assert.equal(DISTRICT_AIR[id][1], 'west', id);
  for (const id of ['mission', 'potrero-hill', 'bernal-heights', 'south-of-market']) assert.equal(DISTRICT_AIR[id][1], 'east', id);
});

test('every weather of the game is known, the default is clear, and the weather never turns the map around', () => {
  assert.deepEqual(Object.keys(WEATHER).sort(), Object.keys(WEATHER_CHOICES).sort());
  assert.equal(DEFAULT_WEATHER, 'clear');
  for (const [id, w] of Object.entries(WEATHER)) {
    assert.equal(w.sun.length, 3, id);
    for (let b = 1; b < 3; b++) assert.ok(w.sun[b] >= w.sun[b - 1], id + ': the east never sees less sun than the west');
    const west = climate('outer-richmond', false, id), east = climate('mission', false, id);
    assert.ok(west.air < east.air, id);
    assert.ok(w.air <= 0, id + ': no preset is warmer than a clear afternoon');
  }
  // (an unknown weather reads as clear; an unknown district as the middle of the bay)
  assert.deepEqual(climate('mission', false, 'snow'), climate('mission', false, 'clear'));
  const off = climate('atlantis', false, 'clear');
  assert.equal(off.district, null);
  assert.equal(off.air, NOWHERE[0]);
  assert.equal(off.belt, NOWHERE[1]);
});

test('the bay breeze: cooler air and wind on the waterfront streets only', () => {
  const breeze = createBreeze(roads);
  assert.ok(breeze.segments > 300, breeze.segments + ' segments');
  assert.ok(breeze.lines().length > 20);
  const names = new Set(roads.edges.map((e) => e.name));
  for (const n of BREEZY) assert.ok(names.has(n), n + ' is a street of the road file');
  // the bricks' pier on the Embarcadero is breezy, the two drops and the streets inland are not
  assert.equal(breeze.at(RUNS.bricks.pickup.x, RUNS.bricks.pickup.z), true);
  assert.equal(breeze.at(RUNS.dough.pickup.x, RUNS.dough.pickup.z), true, 'Jefferson St at the Wharf');
  assert.equal(breeze.at(RUNS.dough.drop.x, RUNS.dough.drop.z), false);
  assert.equal(breeze.at(RUNS.bricks.drop.x, RUNS.bricks.drop.z), false);
  for (const name of ['Valencia St', 'Mission St', 'Columbus Ave', '24th St']) {
    const edges = roads.edges.filter((q) => q.name === name && q.points.length >= 2);
    const [x, z] = edges[Math.floor(edges.length / 2)].points[0];
    assert.equal(breeze.at(x, z), false, name);
  }
  assert.equal(breeze.at(NaN, 0), false);
  const calm = climate('financial-district-south-beach', false, 'clear'), windy = climate('financial-district-south-beach', true, 'clear');
  assert.ok(windy.air < calm.air && windy.wind > calm.wind && calm.wind === 0);
  assert.equal(windy.breeze, 1);
});

test('the district of a place: the runs\u2019 places, with and without the hint, and off the map', () => {
  for (const r of Object.values(RUNS)) {
    for (const p of [r.pickup, r.drop]) {
      assert.equal(districtAt(districts, p.x, p.z), p.district, r.id);
      assert.equal(districtAt(districts, p.x, p.z, 'mission'), p.district, r.id + ' with a wrong hint');
      assert.equal(districtAt(districts, p.x, p.z, p.district), p.district, r.id + ' with the hint');
    }
  }
  assert.equal(districtAt(districts, 0, -40000), null);
  assert.equal(districtAt(null, 0, 0), null);
  assert.equal(districtAt(districts, NaN, 0), null);
});

test('°C and °F', () => {
  assert.equal(toF(0), 32);
  assert.equal(toF(100), 212);
  assert.ok(Math.abs(toC(toF(24.3)) - 24.3) < 1e-12);
});
