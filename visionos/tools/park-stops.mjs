// Where the drive stops by the street acts for the park bodies' tests and reference (tests/park-bodies.spec-node.mjs,
// export-reference.mjs exportParkBodiesReference): for each act, the one of its kind nearest a road of the slice that
// the cab can be set on and stay (a road off the drive's course sets it back on its course).
import { cellKey } from '../../src/sim/world.ts';
import { TILE_SIZE_M } from '../../src/geo/project.ts';

/** The acts to stop by: friends with cups, a cart's line with cones, a duel with baguettes and phones, a disco on skates, a guitar player, a tour, skaters. */
export const PARK_STOP_ACTS = Object.freeze(['town-friends', 'cart-line', 'silly-duel', 'silly-disco', 'town-player', 'tour-group', 'silly-skaters']);

/** The point of the slice's roads nearest (x, z): { d, x, z, heading } (the way the road runs there). */
export function roadBy(slice, x, z) {
  const { nodes, edges } = slice.roads;
  const P = (n) => (Array.isArray(n) ? [n[0], n[n.length === 3 ? 2 : 1]] : [n.x, n.z]);
  let best = null;
  for (const e of edges) {
    const line = e.points ?? e.line ?? e.pts ?? (e.a !== undefined ? [nodes[e.a], nodes[e.b]] : e.nodes ? e.nodes.map((i) => nodes[i]) : null);
    if (!line) continue;
    for (let i = 1; i < line.length; i++) {
      const [ax, az] = P(line[i - 1]), [bx, bz] = P(line[i]), dx = bx - ax, dz = bz - az, l = dx * dx + dz * dz;
      const t = l ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l)) : 0, px = ax + t * dx, pz = az + t * dz, d = Math.hypot(px - x, pz - z);
      if (!best || d < best.d) best = { d, x: px, z: pz, heading: Math.atan2(dx, -dz) };
    }
  }
  return best;
}

/** The drive core's park's test of ground the slice holds (a group off it is never drawn, nor in a body). */
export const parkGrounded = (core) => (x, z) => !core.world.tileGround || core.world.tileGround.has(cellKey(Math.floor(x / TILE_SIZE_M), Math.floor(z / TILE_SIZE_M)));

/**
 * Sets the cab, stopped, by the act of `activity` nearest a road (within 15 m) where it stays after half a second,
 * and gives that road point and the group, or null when there is none.
 */
export function parkStop(core, slice, activity) {
  const grounded = parkGrounded(core);
  const candidates = core.parkLife.groups.filter((g) => g.activity === activity && grounded(g.x, g.z)).map((g) => ({ g, road: roadBy(slice, g.x, g.z) }))
    .filter((c) => c.road.d < 15).sort((a, b) => a.road.d - b.road.d);
  return candidates.find(({ road }) => {
    core.placeCar({ x: road.x, y: core.ground(road.x, road.z), z: road.z, heading: road.heading, speed: 0 });
    for (let t = 0; t < 30; t++) { core.stepDigital({}); core.takeEvents(); }
    return Math.hypot(core.frame().x - road.x, core.frame().z - road.z) < 3;
  }) ?? null;
}
