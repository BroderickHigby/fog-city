// LC_ALL=C node --test waterfront/california-jump/jump.spec-node.mjs
// The California St crest at Powell St (crest.mjs) and the jump of the trailer preset (index.js CALIFORNIA): the
// race taxi climbing at the preset's speed leaves the road at the level crossing, flies over the climbing cable car's
// roof (about 1.4 s of air: the least that clears a 3.4 m car in real gravity on this street), lands upright and
// short of Mason St; at city speeds the crossing is a small hop or nothing.
import assert from 'node:assert/strict';
import test from 'node:test';
import { loadRaceCity } from '../race/field-table.mjs';
import { isLevelled, tileIdAt } from '../road-level/index.mjs';
import { CAL_CREST, californiaRoute, lipMetre } from './crest.mjs';
import { californiaLine, LINE } from './line.mjs';
import { overCar } from './jump-sim.mjs';
import { jumpOver } from '../cablecar-jump/jump-sim.mjs';
import { CALIFORNIA } from './index.js';
import { worldHold } from '../trailer/hold-world.js';

const city = await loadRaceCity();
const { world, roads, ground } = city;
const { route, marks } = californiaLine(roads);
const lip = marks.powell - CAL_CREST.table[0];

test('the crest is graded: California St level across Powell St, the climb from Stockton St meets it at the lip', () => {
  // (the California Street race, race/california.mjs, grades most of the crossing first, with the same table)
  const crossing = [world.californiaCrest, ...world.courseGrades].flatMap((c) => c.undo).filter(([g, k]) => { const p = route.at(marks.powell); return Math.hypot(g.x0 + (k % g.nx) * g.cellSizeM - p.x, g.z0 + Math.floor(k / g.nx) * g.cellSizeM - p.z) < 80; }).length;
  // (where the streets are laid level, ../road-level, their stations carry the crest and no sample is graded after them)
  const top = route.at(marks.powell);
  assert.ok(isLevelled(tileIdAt(top.x, top.z)) || world.californiaCrest.changed > 0 && crossing > 20, 'graded samples ' + crossing);
  assert.ok(world.californiaCrest.maxRaise < 2 && world.californiaCrest.maxDrop > -2);
  const h = (u) => { const p = route.at(lip + u); return ground(p.x, p.z); };
  assert.ok(Math.abs(h(6) - h(24)) < 0.4, `table ${h(6).toFixed(2)} .. ${h(24).toFixed(2)}`);
  assert.ok((h(0) - h(-8)) / 8 > 0.15, 'the climb to the lip ' + ((h(0) - h(-8)) / 8).toFixed(2));
  // (the eastbound frame names the same lip from the other side)
  const east = californiaRoute(roads);
  assert.ok(Math.abs(lipMetre(east.marks, CAL_CREST, false) - lipMetre(east.marks) ) < 1e-9);
  assert.equal(route.street(lip).name, 'California St');
});

test('the taxi flies over the climbing cable car: about 1.4 s of air, the roof cleared, an upright landing', () => {
  const r = overCar({ world, route, ground, lip, v: CALIFORNIA.speed, under: CALIFORNIA.under });
  console.log(JSON.stringify({ air: +r.air.toFixed(2), peak: +r.peak.toFixed(2), land: +r.land.toFixed(1), clear: +r.clear.toFixed(2), clearAt: r.clearAt }));
  assert.ok(r.reached && r.upright && r.walls === 0);
  assert.ok(r.air > 1.2 && r.air < 1.6, 'air ' + r.air);
  assert.ok(r.clear > 0.2, 'the tyres clear the roof by ' + r.clear.toFixed(2));
  assert.ok(r.land > 40 && r.land < marks.mason - lip, 'lands at ' + r.land);
  assert.ok(r.lost < 0.08);
});

test('at city speeds the crossing is sane: nothing at 11 m/s, a short hop at 15 m/s, either way', () => {
  for (const [rt, lp] of [[route, lip], [californiaRoute(roads).route, lipMetre(californiaRoute(roads).marks)]]) {
    const slow = jumpOver({ world, route: rt, ground, lip: lp, v: 11, offset: 2.6, tow: 60, after: 60 });
    const brisk = jumpOver({ world, route: rt, ground, lip: lp, v: 15, offset: 2.6, tow: 60, after: 60 });
    assert.ok(slow.air < 0.1 && slow.upright, 'slow ' + slow.air);
    assert.ok(brisk.air < 0.5 && brisk.peak < 0.35 && brisk.upright, 'brisk ' + brisk.air + ' ' + brisk.peak);
  }
});

test('the world hold centres streaming on the shot and gives it back', () => {
  const car = { x: 1, z: 2 };
  assert.equal(worldHold.focus(car), car);
  worldHold.set({ x: -1390, z: 388 });
  assert.deepEqual(worldHold.focus(car), { x: -1390, z: 388, speed: 0 });
  worldHold.set(null);
  assert.equal(worldHold.focus(car), car);
  assert.equal(LINE.speed, 4.25);
});
