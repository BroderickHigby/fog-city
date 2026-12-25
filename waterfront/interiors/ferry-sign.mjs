// The market hall of the Ferry Building was open to walkers before the houses of this folder (../south-waterfront/): it
// only needs the sign that shows the way in. The sign hangs in front of the middle arch of the Embarcadero side.
import { meshGroundHeight } from '../../src/sim/world.ts';
import { ferryMarketAt } from '../south-waterfront/ferry-arcade-foot.mjs';
import { ferryTransform } from '../south-waterfront/plan.mjs';

const OUT = -8.2, UP = 3.9; // meters in front of the clock tower's middle, meters over the ground
export function ferrySign(world) {
  const ferry = ferryTransform(), [x, z] = ferry.toWorld(0, OUT);
  return { id: 'ferry-building', at: [x, meshGroundHeight(world, ferry.x, ferry.z) + UP, z], within: (p) => ferryMarketAt(p) === 'Ferry Building Marketplace' };
}

/** The same questions one asks a house, for the browser's check. */
export function ferryAsHouse() {
  const { x, z, rotationY, toWorld } = ferryTransform(), c = Math.cos(rotationY), s = Math.sin(rotationY);
  const toPlan = (a, b) => [(a - x) * c - (b - z) * s, (a - x) * s + (b - z) * c];
  return { id: 'ferry-building', toWorld, toPlan, doors: [{ at: [0, 1.68] }], plan: { floor: 0 }, floor: (world) => () => meshGroundHeight(world, x, z),
    insideAt: (u, v, y) => { const [a, b] = toWorld(u, v); return ferryMarketAt({ x: a, y, z: b }) === 'Ferry Building Marketplace'; } };
}
