import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { prepareWorld } from '../world.mjs';
import { createParked } from '../parked.mjs';
import { NB_EMBARCADERO, SB_BIKE_LANE } from '../street-repairs/sites.mjs';
import { planKerb } from './plan.mjs';

const read = name => readFileSync(new URL('../../public/tiles/sf/' + name, import.meta.url));
const { roads, route, world } = prepareWorld(read('world.colliders.bin'), JSON.parse(read('roads.json')), JSON.parse(read('boundary.json')));

test('street-life infill keeps the cycle lane and transit median clear from Mission to North Point', () => {
  const { cars } = planKerb([-1210, -1330, 120, 210], { roads, degree: new Map(), ground: () => 0, cameras: [] });
  assert(cars.length > 100, 'the surrounding streets still have parked cars');
  for (const edge of [...NB_EMBARCADERO, SB_BIKE_LANE.edge]) {
    assert(!cars.some(c => c.id.startsWith(edge + 'R:')), edge + ' bike lane');
    assert(!cars.some(c => c.id.startsWith(edge + 'L:')), edge + ' transit median');
  }
});

test('a permissive block rule cannot put a drivable car into the protected lane', () => {
  const rules = [...NB_EMBARCADERO, SB_BIKE_LANE.edge].flatMap(edge => ['R', 'L'].map(side => ({ edge, side, kind: 'time-limited' })));
  const { cars } = createParked(world, roads, route, { rules });
  assert.equal(cars.length, 0);
});
