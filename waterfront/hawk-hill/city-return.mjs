// Where "Back to the city" (the finish card, finish.mjs) puts the car: in the right-hand lane of a surface street near
// the Welcome Center, at the start of a straight run, facing along it, with the body and the road ahead clear of
// walls, trees and anything standing (MacBook check of 61dd84e: the nearest lane put the car just before a bend, and
// driving straight on took it into the Presidio's trees and the game's "Stuck").
import { isSurfaceStreet } from '../city-dispatch.mjs';
import { groundWater, circleBlockedBand } from '../../src/sim/world.ts';

/** The straight run ahead of the car that must be road and clear (m), and how far from `from` to look (m). */
export const RUN_M = 40, LOOK_M = 400;

/** { x, y, z, heading } or null. roads: { edges }, world: the colliders, height(x, z), nearby({ x, y, z }) → circles. */
export function cityReturn(from, roads, world, height, nearby = () => []) {
  const found = [];
  for (const edge of roads.edges) {
    if (!isSurfaceStreet(edge)) continue;
    for (let i = 1; i < edge.points.length; i++) {
      for (const flip of edge.oneway ? [false] : [false, true]) {
        let [ax, az] = edge.points[i - 1], [bx, bz] = edge.points[i];
        if (flip) [ax, az, bx, bz] = [bx, bz, ax, az];
        const length = Math.hypot(bx - ax, bz - az);
        if (length < RUN_M + 8) continue;
        const dx = (bx - ax) / length, dz = (bz - az) / length;
        // (the right-hand lane: 1.6 m right of the middle, as recovery.mjs; 4 m into the run)
        const x = ax - 1.6 * dz + dx * 4, z = az + 1.6 * dx + dz * 4;
        const d = Math.hypot(x - from.x, z - from.z);
        if (d < LOOK_M) found.push({ x, z, dx, dz, d });
      }
    }
  }
  found.sort((a, b) => a.d - b.d);
  for (const { x, z, dx, dz } of found) {
    const y = height(x, z);
    if (!Number.isFinite(y)) continue;
    let ok = true;
    for (let along = -2; along <= RUN_M && ok; along += 2) {
      const px = x + dx * along, pz = z + dz * along, h = height(px, pz);
      ok = Number.isFinite(h) && Math.abs(h - y) < .7 + Math.abs(along) * .2 && !groundWater(world, px, pz)
        && !circleBlockedBand(world, px, pz, 1.3, h + .18, h + 1.75)
        && nearby({ x: px, y: h, z: pz }).every((o) => Math.hypot(o.x - px, o.z - pz) > 1.3 + o.r);
    }
    if (ok) return { x, y, z, heading: Math.atan2(dx, -dz) };
  }
  return null;
}
