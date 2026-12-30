// LC_ALL=C node --test waterfront/cablecar-jump/crest.spec-node.mjs
// The Hyde St crest at Chestnut St (crest.mjs): the race taxi at 40 m/s gets about 4.5 m (15 ft) of air over
// the inbound cable track, clears a cable car standing under its apex, lands on Hyde St upright, and the
// cable car's collision circles let a car over its roof pass.
import assert from 'node:assert/strict';
import test from 'node:test';
import { loadRaceCity } from '../race/field-table.mjs';
import { isLevelled, tileIdAt } from '../road-level/index.mjs';
import { hydeRoute, lipMetre, HYDE_CREST } from './crest.mjs';
import { jumpOver } from './jump-sim.mjs';
import { TRAILER } from './index.js';
import * as site from '../hyde-pier/turnaround-site.mjs';
import { buildCableRoute, poseAt } from '../cable-car/route.mjs';
import { CAR } from '../cable-car/model.js';

const city = await loadRaceCity();
const { world, roads, ground } = city;
const { route, marks } = hydeRoute(roads);
const lip = lipMetre(marks);

test('the crest is graded in the world: Hyde St level across Chestnut St, then the lip', () => {
  // (where the streets are laid level, ../road-level, their stations carry the crest and no sample is graded after them)
  const top = route.at(lip);
  assert.ok(isLevelled(tileIdAt(top.x, top.z)) || world.hydeCrest?.changed > 20, 'graded samples: ' + world.hydeCrest?.changed);
  assert.ok(world.hydeCrest.maxRaise < 2.5 && world.hydeCrest.maxDrop > -2.5);
  const h = (u) => { const p = route.at(lip + u); return ground(p.x, p.z); };
  // (level over the crossing, about 1 in 3 down the first metres past the lip, the street's own grade on)
  assert.ok(Math.abs(h(-2) - h(-20)) < 0.4, `table ${h(-20).toFixed(2)} .. ${h(-2).toFixed(2)}`);
  assert.ok((h(-1) - h(9)) / 10 > 0.2, 'lip ' + ((h(-1) - h(9)) / 10).toFixed(2));
  assert.ok(marks.francisco - marks.chestnut > 95 && marks.francisco - marks.chestnut < 120);
  assert.deepEqual([...HYDE_CREST.table], [18, 8]);
});

test('the race taxi at 40 m/s flies about 4.5 m over the inbound track and lands upright on Hyde St', () => {
  const rows = {};
  for (const v of [37, 40, 45]) {
    const r = jumpOver({ world, route, ground, lip, v, offset: TRAILER.lane });
    rows[v] = { air: +r.air.toFixed(2), peak: +r.peak.toFixed(2), peakAt: +r.peakAt.toFixed(1), land: +r.land?.toFixed(1), lost: +(r.lost * 100).toFixed(1) };
    assert.ok(r.reached && r.upright && r.walls === 0, v + ': ' + JSON.stringify(rows[v]));
    // (it lands on this block, short of the Francisco St crossing, and keeps most of its speed)
    assert.ok(r.land > 20 && r.land < marks.francisco - lip, v + ' lands at ' + r.land);
    assert.ok(r.lost < 0.08, v + ' lost ' + r.lost);
  }
  console.log(JSON.stringify(rows));
  assert.ok(rows[40].peak >= 4.1 && rows[40].peak <= 5.0, '40 m/s: ' + rows[40].peak + ' m');
  assert.ok(Math.abs(rows[40].peakAt - TRAILER.apex) < 3, 'apex at ' + rows[40].peakAt);
  assert.ok(rows[37].peak > 3.3 && rows[45].peak > rows[40].peak);
});

test('Hyde St comes into the Lombard St crossing level from side to side, and drops nowhere', () => {
  // (the bank of the corner house lay on the west lane as a hump of 0.6 to 0.9 m, which fell off onto the crossing: a jolt at 30 mph)
  const a = [-2270, -641], L = Math.hypot(19, 120), at = (d, o) => [a[0] - 19 / L * d + 120 / L * o, a[1] - 120 / L * d - 19 / L * o];
  for (let d = 50; d <= 75; d += 1) for (const o of [-6, -4, -2, 2, 4, 6]) {
    const y = ground(...at(d, o)), where = at(d, o).map((n) => n.toFixed(0)).join(', ');
    assert.ok(Math.abs(y - ground(...at(d, 0))) < 0.35, `${where}: ${(y - ground(...at(d, 0))).toFixed(2)} m off the middle of the street`);
    assert.ok(Math.abs(y - ground(...at(d + 1, o))) < 0.16, `${where}: a drop of ${(y - ground(...at(d + 1, o))).toFixed(2)} m in one metre`);
  }
});

test('a cable car under the apex: the taxi passes over its roof, never through it', () => {
  const cable = buildCableRoute(roads, ground, site);
  const r = jumpOver({ world, route, ground, lip, v: 40, offset: TRAILER.lane });
  // the inbound car centred under the apex
  const a = route.at(lip + r.peakAt, TRAILER.lane);
  let s0 = cable.outbound, bd = Infinity;
  for (let s = cable.outbound; s < cable.length; s += 0.25) { const p = poseAt(cable, s), d = Math.hypot(p.x - a.x, p.z - a.z); if (d < bd) { bd = d; s0 = s; } }
  assert.ok(bd < 1.22 - 0.3, 'the taxi flies over the cable car roof (its centre from the track): ' + bd.toFixed(2));
  let worst = Infinity;
  for (const q of r.path) {
    // (the taxi's 4.6 m over the car's 8.4 m: their footprints overlap along the street)
    if (Math.abs(q.u - r.peakAt) > CAR.length / 2 + 2.3) continue;
    const roof = q.g + 0.245 + CAR.height;
    worst = Math.min(worst, q.y - roof);
  }
  assert.ok(worst > 0.4, 'the tyres clear the roof by ' + worst.toFixed(2) + ' m at the least');
  console.log('roof clearance', worst.toFixed(2));
});
