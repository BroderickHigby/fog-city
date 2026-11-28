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
