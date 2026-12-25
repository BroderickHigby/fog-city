// node --test waterfront/robot-uprising/street-spots.spec-node.mjs
// The battery packs on the city's own streets: none in a wall, a car or the water, and each can be reached.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { circleBlocked, groundWater, surfaceHeight } from '../../src/sim/world.ts';
import { prepareWorld } from '../world.mjs';
import { PACK, createPacks, stepPacks } from './packs.mjs';
import { createStreetSpots } from './street-spots.mjs';

const get = (f) => readFileSync(new URL('../../public/tiles/sf/' + f, import.meta.url)), json = (f) => JSON.parse(get(f));
const { world, roads } = prepareWorld(get('world.colliders.bin'), json('roads.json'), json('boundary.json'));
const ground = (x, z, y = Infinity) => surfaceHeight(world, x, z, y), solid = (x, z) => circleBlocked(world, x, z, .6) || groundWater(world, x, z);
const parked = { x: 0, z: 0, radius: 1.2 };
const spot = createStreetSpots({ edges: roads.edges, ground, solid, cars: () => [parked] });
const places = roads.edges.filter((e, i) => i % 311 === 0 && e.kind !== 'freeway' && e.kind !== 'ramp').map((e) => e.points[0]).filter(([x, z]) => !solid(x, z));

test('200 packs all over the city: none in a wall, a car or the water, and none out of reach', () => {
  let n = 0, thin = 0;
  for (const [i, [x, z]] of places.entries()) {
    const player = { x, z, y: ground(x, z, 400) }, p = createPacks(i + 1);
    Object.assign(parked, { x: x + 20, z });
    for (let t = 0; t < 120; t++) stepPacks(p, 1 / 60, { player, car: null, fight: true, empty: false, spot: (r) => spot(player, r) });
    if (p.list.length < 3) thin++;
    for (const k of p.list) {
      n++;
      assert.ok(!circleBlocked(world, k.x, k.z, .5), `in a wall at ${k.x}, ${k.z}`);
      assert.ok(!groundWater(world, k.x, k.z), `in the water at ${k.x}, ${k.z}`);
      assert.ok(Math.hypot(k.x - parked.x, k.z - parked.z) > parked.radius + .6, 'in a car');
      assert.ok(Math.abs(k.y - ground(k.x, k.z, k.y + 1)) < .05, 'not on the ground');
      assert.ok(Math.hypot(k.x - x, k.z - z) <= PACK.far && Math.abs(k.y - player.y) < 2 + PACK.far * .5);
    }
  }
  assert.ok(n >= 150 && places.length >= 40, `${n} packs at ${places.length} places`);
  assert.ok(thin <= places.length * .03, `${thin} of ${places.length} places had fewer than three`);
});
