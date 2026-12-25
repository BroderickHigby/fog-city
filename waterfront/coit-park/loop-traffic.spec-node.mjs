// The nose-in stalls of Coit Tower's parking loop take the whole lane on the tower side: no traffic car drives there.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createTraffic } from '../traffic.mjs';
import { prepareWorld } from '../world.mjs';
import { parkedInStalls } from './plaza.js';

const read = (name) => readFileSync(new URL('../../public/tiles/sf/' + name, import.meta.url));
const { world, roads, route } = prepareWorld(read('world.colliders.bin'), JSON.parse(read('roads.json')), JSON.parse(read('boundary.json')));

test('no traffic car drives through the cars parked in the stalls at Coit Tower', () => {
  const parked = parkedInStalls();
  // (down the hill from the loop, where a car that joins a street out of sight may start at the top of it)
  for (const [x, z] of [[-1296, -987], [-1228, -1032], [-1069, -1073]]) {
    const traffic = createTraffic(world, route, roads, null), player = { x, y: 20, z, heading: 0, speed: 0, lateral: 0 };
    traffic.reset();
    let active = 0;
    for (let tick = 1; tick <= 60 * 40; tick++) {
      traffic.nearby(player);
      traffic.update([], player, tick);
      if (tick % 10) continue;
      active = Math.max(active, traffic.vehicles.filter((v) => v.active).length);
      const inside = traffic.vehicles.find((v) => !v.gone && parked.some((c) => Math.hypot(c.x - v.state.x, c.z - v.state.z) < 2));
      assert.ok(!inside, inside && `${inside.id} is inside a parked car at ${inside.state.x.toFixed(0)}, ${inside.state.z.toFixed(0)}`);
    }
    assert.ok(active >= 8, 'the streets round the hill keep their traffic: ' + active);
  }
});
