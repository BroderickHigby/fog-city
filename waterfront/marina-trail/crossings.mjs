// Where the shore path crosses a street: the curb strip stops, the paving comes up level with the road, and
// no parked car, bin or hydrant stands in the way. Pure and small, so the curb builder can import it.
// The points are where the path's middle (alignment.mjs) meets the curb lines of roads.json; a test
// compares them with the path.
import { TRAIL_WIDTH } from './width.mjs';

export const TRAIL_CROSSINGS = Object.freeze(
  [
    { street: 'Marina Green Dr', a: [-3721, -1230.3], b: [-3731.2, -1235] },
    { street: 'Marina Green Dr', a: [-4268.2, -1160], b: [-4279, -1157.3] },
    { street: 'Yacht Rd', a: [-4807.7, -1073], b: [-4818.4, -1068.9] },
    { street: 'Unnamed 64', a: [-4969.3, -1036.6], b: [-4976.9, -1035.4] },
    { street: 'Crook St', a: [-5037.2, -1025.9], b: [-5044.8, -1024.7] },
  ].map((c) => Object.freeze(c)),
);

/** Place of (x, z) at a crossing: { along: meters from curb a, across, length } or null farther than `reach` away. */
function at(c, x, z, reach) {
  const dx = c.b[0] - c.a[0],
    dz = c.b[1] - c.a[1],
    length = Math.hypot(dx, dz);
  const along = ((x - c.a[0]) * dx + (z - c.a[1]) * dz) / length,
    across = ((z - c.a[1]) * dx - (x - c.a[0]) * dz) / length;
  return along < -reach || along > length + reach ? null : { along, across, length };
}

/** Does the path cross a street at (x, z), give or take `beyond` meters past the curbs? */
export function onTrailCrossing(x, z, beyond = 0) {
  return TRAIL_CROSSINGS.some((c) => Math.abs(at(c, x, z, beyond)?.across ?? Infinity) <= TRAIL_WIDTH / 2 + 0.3);
}

/** Is (x, z) in the gap that the raised curb strips leave for the path? */
export function trailCurbCut(x, z) {
  return onTrailCrossing(x, z, 3.2);
}

/** Circles { x, z, r } over the crossings and their ramps, with room for something of half size `half`. */
export function crossingCircles(half) {
  return TRAIL_CROSSINGS.flatMap((c) => {
    const dx = c.b[0] - c.a[0],
      dz = c.b[1] - c.a[1],
      length = Math.hypot(dx, dz);
    const out = [];
    for (let m = -3; m <= length + 3; m += 1.5)
      out.push({ x: c.a[0] + (dx * m) / length, z: c.a[1] + (dz * m) / length, r: TRAIL_WIDTH / 2 + half });
    return out;
  });
}
