// Wharf west: the Hyde Street Pier historic ships and the Jefferson Street postcard props
// (Hyde to Powell: crab stands, signs, street furniture, people). Building fronts are not here.
//
//   import {addWharfWest} from './wharf-west/index.js';
//   addWharfWest(scene, world, hydePier);   // after addHydePier()
//
// Walking contact for the props joins the Hyde pier's `nearby` list, so main.js needs no
// second hook.
import * as T from 'three';
import {meshGroundHeight} from '../../src/sim/world.ts';
import {addShips} from './ships.js';
import {addJefferson} from './jefferson.js';
import {fcUniforms} from '../../src/render/materials.ts';

export function addWharfWest(scene, world, hydePier = null) {
  const group = new T.Group();
  group.name = 'Wharf west: Hyde pier fleet and Jefferson Street';
  scene.add(group);
  const ships = addShips(group);
  const ground = (x, z) => meshGroundHeight(world, x, z);
  const street = addJefferson(group, ground);
  if (hydePier?.nearby) {
    const own = hydePier.nearby;
    hydePier.nearby = (p) => [...own(p), ...street.nearby(p)];
  }
  // Night: cabin glass, stand lamps and signs follow the game's night factor, once a frame.
  let night = -1;
  street.crowd.onFrame.push(() => {
    const n = fcUniforms.fcNight.value;
    if (n === night) return;
    night = n; ships.setNight(n); street.setNight(n);
  });
  const api = {group, ships, street, nearby: street.nearby, update(camera) { street.update(); street.crowd.update(camera); }};
  // Read-only probe for capture scripts and specs (counts, levels).
  if (typeof window !== 'undefined') window.__wharfWest = api;
  return api;
}
