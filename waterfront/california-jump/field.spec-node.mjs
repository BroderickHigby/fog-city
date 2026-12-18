// LC_ALL=C node --test waterfront/california-jump/field.spec-node.mjs
// The field over the crest (field.mjs, trailer request R3): Dax first, then six more cars, two of them sideways,
// each over the crest in a short real-gravity hop, past the climbing cable car without touching it, inside the
// travel lanes where parked cars line the kerbs.
import assert from 'node:assert/strict';
import test from 'node:test';
import { loadRaceCity } from '../race/field-table.mjs';
import { CAL_CREST } from './crest.mjs';
import { californiaLine, carPose, LINE } from './line.mjs';
import { fieldPlan, fieldPose, flightsOf, FIELD } from './field.mjs';
import { CALIFORNIA } from './index.js';

const city = await loadRaceCity();
const { roads, ground } = city;
const { route, marks } = californiaLine(roads);
const lip = marks.powell - CAL_CREST.table[0];
const lipAt = 2.5, passAt = lipAt + CALIFORNIA.under / CALIFORNIA.speed;
const carU = (t) => CALIFORNIA.under + LINE.speed * (t - passAt);
const plan = fieldPlan({ route, ground, lip, release: lipAt, until: 14 });

test('seven cars on cue: Dax first, then six, two of them sideways', () => {
  assert.equal(plan.length, 7);
  assert.equal(plan[0].key, 'dax');
  assert.equal(plan[0].entry.model, 'riptide-spider');
  for (let i = 1; i < plan.length; i++) assert.ok(plan[i].tLip - plan[i - 1].tLip >= 0.35, 'gap ' + plan[i].key);
  assert.ok(plan[0].tLip > lipAt + 0.8, 'Dax after the taxi');
  assert.equal(FIELD.filter((f) => Math.abs(f.slip ?? 0) > 0.4).length, 2);
  // the sideways ones are sideways over the crest
  for (const r of plan.filter((r) => r.field.slip)) {
    const p = fieldPose(r, r.tLip + 0.4);
    assert.ok(Math.abs(p.slip) > 0.4, r.key + ' slip ' + p.slip);
  }
});

test('each car hops the crest in about a second and lands', () => {
  for (const r of plan) {
    const f = flightsOf(r, ground).find((q) => q.from > -3 && q.from < 6);
    assert.ok(f, r.key + ' leaves the road at the lip');
    assert.ok(f.t > 0.6 && f.t < 1.4, r.key + ' air ' + f.t);
    assert.ok(f.peak > 0.5 && f.peak < 3, r.key + ' peak ' + f.peak);
    assert.ok(f.to > 15 && f.to < 50, r.key + ' lands at ' + f.to);
  }
});

test('nobody touches the cable car, and past the crossing everyone keeps inside the travel lanes', () => {
  for (const r of plan) {
    for (const p of r.poses) {
      const c = carPose(route, ground, lip + carU(p.t));
      const dx = p.x - c.x, dz = p.z - c.z, along = dx * c.tx + dz * c.tz, across = -dx * c.tz + dz * c.tx;
      if (Math.abs(along) < LINE.length / 2 + 2.4) assert.ok(Math.abs(across) - 1.22 - 0.95 - Math.abs(Math.sin(p.slip)) * 1.6 > 0.1, r.key + ' at ' + p.t.toFixed(2));
      if (p.u > 24 && p.u < 120) { const n = route.nearest(p.x, p.z); assert.ok(n.d > -2.8 && n.d < 0.1, r.key + ' off ' + n.d.toFixed(2) + ' at ' + p.u.toFixed(0)); }
    }
  }
});
