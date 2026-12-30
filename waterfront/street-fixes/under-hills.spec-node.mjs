// Issue 828: the hillside under the cliff of Telegraph Hill lay over the west side of Sansome Street, 2 m high at the curb and as high as
// a roof behind it. The same on the streets above it, and on McDowell Avenue under the bluff of Fort Mason (../road-level/keeps.mjs underHills).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadRaceCity } from '../race/field-table.mjs';
import { useStations } from '../road-level/index.mjs';
import { underHills } from '../road-level/keeps.mjs';

const OVER_ROAD = .4; // m: how far the ground may stand over the middle of the road at its curb
const WALK = 2.3;     // m: the sidewalk
const CROSSING = 6;   // m from each end, where a steep street may begin beside this one

/** How high the ground stands over the middle of the road beside it, at most, at `past` metres behind the curb: [m, x, z]. */
function highest({ roads, ground }, id, past) {
  const { points, widthM } = roads.edges.find(e => e.id === id), side = widthM / 2 + past, from = points[0], to = points.at(-1);
  let top = [0];
  for (let i = 1; i < points.length; i++) {
    const [ax, az] = points[i - 1], dx = points[i][0] - ax, dz = points[i][1] - az, long = Math.hypot(dx, dz);
    for (let s = 1; s < long; s += 2.5) for (const d of [side, -side]) {
      const x = ax + dx * s / long, z = az + dz * s / long, over = ground(x - dz / long * d, z + dx / long * d) - ground(x, z);
      if (Math.min(Math.hypot(x - from[0], z - from[1]), Math.hypot(x - to[0], z - to[1])) < CROSSING) continue;
      if (over > top[0]) top = [over, Math.round(x), Math.round(z)];
    }
  }
  return top;
}

const city = await loadRaceCity();
city.ground(0, 0);
const SANSOME = ['c11557000', 'c11558000'];

test('no hillside lies over a road under Telegraph Hill or Fort Mason', () => {
  const streets = city.roads.edges.filter(underHills);
  assert.equal(streets.length, 21);
  assert.deepEqual(streets.map(e => [e.name, e.id, ...highest(city, e.id, -.3)]).filter(([,, over]) => over > OVER_ROAD), []);
});

test('Sansome Street: the cliff begins behind the sidewalk', () => {
  for (const id of SANSOME) assert.ok(highest(city, id, WALK)[0] < OVER_ROAD, `${id}: ${highest(city, id, WALK)}`);
});

test('(on the ground of the survey it lies there: this test would see it)', async () => {
  useStations('');
  const survey = await loadRaceCity();
  assert.ok(highest(survey, SANSOME[1], -.3)[0] > 2);
  assert.ok(highest(survey, 'c7774000', -.3)[0] > 8);
});
