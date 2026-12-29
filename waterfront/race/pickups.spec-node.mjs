// Race Dax M3: the pickups (race plan 2.5) on the real city, and Dax's scripted bursts (2.3).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { prepareWorld } from '../world.mjs';
import { circleBlocked } from '../../src/sim/world.ts';
import { COURSE, finishMetre } from './course.mjs';
import { PICKUPS, layoutPickups, crosswalksNear, crosswalkDistance, createPickups, stepPickups, available } from './pickups.mjs';
import { DAX_BOOST, DAX_TUNE, buildProfile, createRail, stepRail, createDaxBoost, stepDaxBoost, profileSpeed } from './rival-rail.mjs';
import { BOOST, gainBoost } from './boost.mjs';

const load = (f) => fs.readFileSync(new URL('../../public/tiles/sf/' + f, import.meta.url));
const city = prepareWorld(load('world.colliders.bin'), JSON.parse(load('roads.json')), JSON.parse(load('boundary.json')));
const route = city.route;
const finish = finishMetre(route);
const crosswalks = crosswalksNear(route, JSON.parse(load('street-markings.json')).junctions, COURSE.start, finish);
const cells = layoutPickups(route, crosswalks, { blocked: (x, z) => circleBlocked(city.world, x, z, 1.2) });

test('the course: 15 rows of boost cells (three across, one where the road is narrow) and 3 gold cells', () => {
  const boost = cells.filter((c) => c.type === 'boost'), gold = cells.filter((c) => c.type === 'gold');
  const rows = new Set(boost.map((c) => Math.round(c.s)));
  assert.equal(rows.size, 15);
  assert.equal(gold.length, 3);
  assert.ok(boost.length >= 43, String(boost.length));
  // Each row within 45 m of its plan metre; gold near 1,594, 3,311 and 4,830.
  for (const s of PICKUPS.rows) assert.ok(boost.some((c) => Math.abs(c.s - s) <= PICKUPS.slide), String(s));
  for (const s of PICKUPS.gold) assert.ok(gold.some((c) => Math.abs(c.s - s) <= PICKUPS.slide), String(s));
  assert.ok(crosswalks.length > 50, 'the city\'s crosswalks along the route are read');
});

test('every cell is on the carriageway, clear of colliders and 6 m or more from every crosswalk', () => {
  for (const c of cells) {
    const near = route.nearest(c.x, c.z);
    const st = route.street(near.s);
    assert.ok(Math.abs(c.offset) <= st.width / 2 - PICKUPS.kerb + 1e-9, 'on the road: ' + c.id);
    assert.equal(circleBlocked(city.world, c.x, c.z, 1.2), false, 'clear: ' + c.id);
    const nearest = Math.min(...crosswalks.map((cw) => crosswalkDistance(cw, c.x, c.z)));
    assert.ok(nearest >= PICKUPS.crosswalk + PICKUPS.cell - 1e-9, 'crosswalk: ' + c.id + ' ' + nearest);
  }
});

test('gold cells stand on the risky line: inside the bends at 1,594 and 4,830, wide on the Bay St hill', () => {
  const gold = cells.filter((c) => c.type === 'gold');
  for (const c of gold) assert.ok(Math.abs(c.offset) >= 3, c.s + ': ' + c.offset);
});

test('collecting: 2.2 m from the car centre; a boost cell is back after 8 s, a gold cell after 20 s; the player first', () => {
  const two = [{ id: 0, type: 'boost', x: 0, z: 0 }, { id: 1, type: 'gold', x: 10, z: 0 }];
  let p = createPickups(two);
  let r = stepPickups(p, [{ who: 'player', x: 2.3, z: 0 }], 0);
  assert.equal(r.taken.length, 0, 'outside 2.2 m');
  r = stepPickups(p, [{ who: 'player', x: 2.1, z: 0 }, { who: 'dax', x: 0, z: 0 }], 5);
  assert.deepEqual(r.taken.map((t) => [t.who, t.type, t.units]), [['player', 'boost', 25]]);
  p = r.pickups;
  assert.equal(available(p, 0, 5 + 8 * 60 - 1), false);
  assert.equal(available(p, 0, 5 + 8 * 60), true);
  r = stepPickups(p, [{ who: 'dax', x: 10, z: 1 }], 10);
  assert.deepEqual(r.taken.map((t) => [t.who, t.type, t.units]), [['dax', 'gold', 100]]);
  assert.equal(available(r.pickups, 1, 10 + 20 * 60 - 1), false);
  assert.equal(available(r.pickups, 1, 10 + 20 * 60), true);
  assert.deepEqual(r.pickups.taken, { player: 1, dax: 1 });
  // The same inputs give the same state.
  assert.deepEqual(stepPickups(p, [{ who: 'dax', x: 10, z: 1 }], 10), r);
});

test('Dax\'s bursts: one press at each burst metre when he holds a pip; thrust lifts him over the profile on a straight, then bleeds off', () => {
  // With no meter he never boosts.
  let d = createDaxBoost(), thrust = 0;
  for (let s = 1000; s < 1200; s += .5) thrust = Math.max(thrust, stepDaxBoost(d, s, 1 / 60).thrust);
  assert.equal(thrust, 0, 'no pip, no burst: the band never gives him boost');
  d = { ...createDaxBoost(), boost: gainBoost(createDaxBoost().boost, 50, 'cell') };
  let fired = 0, s = DAX_BOOST.at[0] - 1;
  const thrusts = [];
  for (let i = 0; i < 180; i++) { const r = stepDaxBoost(d, s, 1 / 60); d = r.dax; thrusts.push(r.thrust); if (r.fired) fired++; s += .4; }
  assert.equal(fired, 1);
  assert.equal(thrusts.filter((t) => t > 0).length, Math.round(BOOST.rivalSeconds * 60), 'one 1.4 s burst');
  assert.ok(Math.abs(d.boost.units - 25) < 1e-9);
  // He fills through his drift corners.
  let g = createDaxBoost();
  for (let i = 0; i < 120; i++) g = stepDaxBoost(g, DAX_BOOST.driftCorners[2], 1 / 60).dax;
  assert.ok(Math.abs(g.boost.units - 20) < 1e-6, String(g.boost.units));
  // On the Embarcadero straight a burst lifts him over his profile, inside his boost ceiling, and it bleeds off.
  const profile = buildProfile(route, COURSE.start, 2000);
  const off = (x) => route.lane(x) - 1.8;
  let rail = { ...createRail(450, -1.8), v: profileSpeed(profile, 453) };
  let top = 0;
  for (let i = 0; i < 60; i++) rail = stepRail(rail, { profile, dt: 1 / 60, targetOffset: off, thrust: 6 });
  top = rail.v;
  assert.ok(top > profileSpeed(profile, rail.s + 3) + 3, top + ' over ' + profileSpeed(profile, rail.s + 3));
  assert.ok(top <= DAX_BOOST.ceiling + 1e-9);
  for (let i = 0; i < 240; i++) rail = stepRail(rail, { profile, dt: 1 / 60, targetOffset: off, thrust: 0 });
  assert.ok(rail.extra < 6 - 3.1, 'the extra speed bleeds off at 0.8 m/s per s');
  assert.ok(DAX_TUNE.top <= 46 && DAX_BOOST.ceiling <= 54);
});
