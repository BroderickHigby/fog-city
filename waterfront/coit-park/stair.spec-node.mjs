import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { makeFoot, stepFoot } from '../../src/sim/foot.ts';
import { meshGroundHeight } from '../../src/sim/world.ts';
import { prepareWorld } from '../world.mjs';
import { coitPoint } from './stair.mjs';

test('a walking player can climb from the parking court to the Coit Tower landing', () => {
  const root = new URL('../../public/tiles/sf/', import.meta.url);
  const load = name => fs.readFileSync(new URL(name, root));
  const {world} = prepareWorld(load('world.colliders.bin'), JSON.parse(load('roads.json')), JSON.parse(load('boundary.json')));
  const [x,z] = coitPoint(.8,26.4), [endX,endZ] = coitPoint(.8,10.75);
  const heading = Math.atan2(endX-x, z-endZ);
  const ground = meshGroundHeight(world,x,z);
  let walker = makeFoot(x, ground,z,heading);
  for(let i=0;i<700;i++) walker = stepFoot(world,walker,{throttle:.65, steer:0, brake:0, actions:0},[],[]);
  assert.ok(Math.hypot(walker.x-endX,walker.z-endZ)<1, JSON.stringify(walker));
  assert.ok(walker.grounded && walker.y-ground>3.8 && walker.y-ground<4.6, 'arrived on the landing');
});

test('the Columbus statue is solid: a walker heading into it stops at the plinth', async () => {
  const { STATUE } = await import('./stair.mjs');
  const root = new URL('../../public/tiles/sf/', import.meta.url);
  const load = name => fs.readFileSync(new URL(name, root));
  const {world} = prepareWorld(load('world.colliders.bin'), JSON.parse(load('roads.json')), JSON.parse(load('boundary.json')));
  const statue = world.tiles.flatMap(t => t.buildings).find(b => b.id.endsWith(':columbus'));
  assert.ok(statue, 'the statue has a collider');
  const ground = meshGroundHeight(world, STATUE.x, STATUE.z);
  assert.ok(statue.topY - ground > 6 && statue.baseY < ground, JSON.stringify({ground, statue}));
  // From 7 m out on each side, walk straight at the statue's centre for 10 s (without the collider
  // the walker crosses the centre and ends 13 to 15 m away on the far side).
  for (const a of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
    const x = STATUE.x + Math.sin(a) * 7, z = STATUE.z - Math.cos(a) * 7;
    let walker = makeFoot(x, meshGroundHeight(world, x, z), z, a + Math.PI), nearest = Infinity;
    for (let i = 0; i < 600; i++) {
      walker = stepFoot(world, walker, {throttle: .65, steer: 0, brake: 0, actions: 0}, [], []);
      nearest = Math.min(nearest, Math.hypot(walker.x - STATUE.x, walker.z - STATUE.z));
    }
    assert.ok(nearest > 1.3 && nearest < 2.5, 'from ' + a.toFixed(2) + ' the walker came within ' + nearest.toFixed(2) + ' m');
  }
});
