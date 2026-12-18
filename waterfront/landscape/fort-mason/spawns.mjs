// Named start positions at Fort Mason's Great Meadow, for QA and for the `view` URL parameter.
// Each view is a fixed point in the project frame (metres, +x east, +z south) and a compass
// heading in radians. The road views sit in the kerb lane of the drive (route metres 4678 and
// 4400 on 2026-11-26), fixed so that a change of route length does not move them.
import { makeCar } from '../../../src/sim/car.ts';
import { meshGroundHeight } from '../../../src/sim/world.ts';

export const FORT_MASON_VIEWS = Object.freeze({
  // Laguna St, northbound kerb lane, 25 m before the Marina Blvd turn. The Great Meadow's west
  // slope rises on the right: the view of the reported screenshot.
  'meadow-road': Object.freeze({ x: -3373.53, z: -1053.31, heading: -0.1568 }),
  // Bay St, westbound kerb lane between Octavia St and Laguna St, the meadow on the right.
  'meadow-bay': Object.freeze({ x: -3262.3, z: -879.86, heading: -1.762 }),
  // On the west slope lawn, 16 m from the nearest path, facing up the slope to the Great Meadow.
  'meadow-lawn': Object.freeze({ x: -3338, z: -1022, heading: 1.75 }),
});

/** The car for a named Fort Mason view, or null when `name` is not one of them. */
export function fortMasonStart(name, world) {
  const view = Object.hasOwn(FORT_MASON_VIEWS, name ?? '') ? FORT_MASON_VIEWS[name] : null;
  if (!view) return null;
  return makeCar(view.x, view.z, view.heading, meshGroundHeight(world, view.x, view.z));
}
