import surveyed from './alignment.json' with { type: 'json' };
import { makePath, pathPoint } from '../../src/sim/roads.ts';

import { makeRoute } from '../route.mjs';
import { sidewalkWidth } from '../curbs.mjs';

export const TRAIL_WIDTH = 3.6;

/** Fit the SFMTA centreline to the curb of the rendered street. The dataset locally
 * puts the trail inside the widened game carriageway along Marina and Old Mason. */
export function makeMarinaTrail(route, roads) {
  // The guided corridor stops partway down Mason. Continue along the same two
  // westbound street edges to fit the surveyed cycling path past that point.
  const westernEdges = ['c15113000', 'c15112000'].map((id) => roads.edges.find((e) => e.id === id));
  const west = makeRoute({
    districts: [],
    edges: westernEdges.map((edge) => ({
      ...edge,
      width: edge.widthM,
      points: edge.points.slice().reverse(),
    })),
  });
  const samples = [];
  for (let i = 1; i < surveyed.length; i++) {
    const [ax, az] = surveyed[i - 1],
      [bx, bz] = surveyed[i];
    const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 3));
    for (let j = i === 1 ? 0 : 1; j <= steps; j++) {
      let x = ax + ((bx - ax) * j) / steps,
        z = az + ((bz - az) * j) / steps;
      let road = route,
        pos = route.nearest(x, z);
      const furtherWest = west.nearest(x, z);
      if (furtherWest.dist < pos.dist) {
        road = west;
        pos = furtherWest;
      }
      const street = road.street(pos.s);
      if (['Marina Blvd', 'Mason St', 'Old Mason St'].includes(street.name) && pos.dist < 20 && pos.d > 0) {
        const curbNormalZ = Math.sin(road.at(pos.s).heading);
        const lane = street.width / 2 + sidewalkWidth(street.name, curbNormalZ) + TRAIL_WIDTH / 2 + 0.72;
        if (pos.d < lane) {
          const p = road.at(pos.s, lane);
          x = p.x;
          z = p.z;
        }
      }
      if (!samples.length || Math.hypot(x - samples.at(-1)[0], z - samples.at(-1)[1]) > 0.25) samples.push([x, z]);
    }
  }
  const path = makePath(
    samples.map((p) => p[0]),
    samples.map((p) => p[1]),
  );
  const clearance = samples.slice(1).map(([x, z], i) => [...samples[i], x, z, TRAIL_WIDTH / 2 + 0.2]);
  return {
    length: path.len,
    clearance,
    at(s, offset = 0) {
      const p = pathPoint(path, s),
        a = pathPoint(path, Math.max(0, s - 1.6)),
        b = pathPoint(path, Math.min(path.len, s + 1.6));
      const dx = b.x - a.x,
        dz = b.z - a.z,
        len = Math.hypot(dx, dz) || 1,
        tx = dx / len,
        tz = dz / len;
      return { x: p.x - tz * offset, z: p.z + tx * offset, heading: Math.atan2(tx, -tz) };
    },
  };
}
