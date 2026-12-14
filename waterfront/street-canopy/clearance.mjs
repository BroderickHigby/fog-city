// The waterfront draws ground-level GLB ribbons (pipeline/lib/mesh.ts) and asphalt
// fans at junctions (src/render/street-markings.ts). Test the trunk, not the crown.
import { roadHalfWidth } from '../../src/render/roads.ts';
import { realTreeProp } from '../../src/sim/props.ts';
import { approachHeight, approachTraces } from '../bay-bridge/approach.mjs';

const CELL = 40;
const key = (i, j) => i * 65536 + j;
const approach = new Map(Object.entries(approachTraces).flatMap(([direction, edges]) =>
  edges.map(([id]) => ['c' + id, direction])));

function touchesSegment(x, z, ax, az, bx, bz, radius) {
  const dx = bx - ax, dz = bz - az;
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
  return (x - ax - dx * t) ** 2 + (z - az - dz * t) ** 2 <= radius * radius;
}

// Offsets are local to the fan centre. Check each fan triangle, including the
// edges of irregular junctions where a simple point-in-polygon can miss asphalt.
function touchesPatch({ ring, x, z }, px, pz, radius) {
  const u = px - x, v = pz - z;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    const ax = ring[j], az = ring[j + 1], bx = ring[i], bz = ring[i + 1];
    const a = ax * v - az * u, b = u * bz - v * bx, c = ax * bz - az * bx - a - b;
    if ((a >= 0 && b >= 0 && c >= 0 || a <= 0 && b <= 0 && c <= 0) && a + b + c !== 0) return true;
    if (touchesSegment(u, v, ax, az, bx, bz, radius) || touchesSegment(u, v, 0, 0, ax, az, radius)) return true;
  }
  return false;
}

// Standalone kerb planners can revisit the same graph tile by tile.
const cache = new WeakMap();

/** Build once per world, after the waterfront's road and intersection corrections. */
export function createTreeClearance(roads, markings, ground) {
  const cached = cache.get(roads);
  if (cached && cached.markings === markings && cached.ground === ground) return cached.clear;
  const cells = new Map();
  function add(item, x0, z0, x1, z1) {
    for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++) {
      for (let j = Math.floor(z0 / CELL); j <= Math.floor(z1 / CELL); j++) {
        const k = key(i, j), list = cells.get(k);
        if (list) list.push(item);
        else cells.set(k, [item]);
      }
    }
  }
  for (const edge of roads?.edges ?? []) {
    if (edge.pedestrian || edge.tunnel || !edge.points?.length) continue;
    // Freeway classification alone doesn't lift a GLB ribbon. The Bay Bridge
    // approaches replace their ground ribbons with actual elevated decks.
    const direction = approach.get(edge.id);
    const half = direction ? 10 : roadHalfWidth(edge);
    for (let i = 1; i < edge.points.length; i++) {
      const [ax, az] = edge.points[i - 1], [bx, bz] = edge.points[i];
      add({ ax, az, bx, bz, half, direction }, Math.min(ax, bx) - half, Math.min(az, bz) - half,
        Math.max(ax, bx) + half, Math.max(az, bz) + half);
    }
  }
  for (const patch of markings?.junctions ?? []) {
    const { x, z, ring } = patch;
    if (!ring || ring.length < 6) continue;
    let x0 = 0, z0 = 0, x1 = 0, z1 = 0;
    for (let i = 0; i < ring.length; i += 2) {
      x0 = Math.min(x0, ring[i]); z0 = Math.min(z0, ring[i + 1]);
      x1 = Math.max(x1, ring[i]); z1 = Math.max(z1, ring[i + 1]);
    }
    add({ patch, x0: x + x0, z0: z + z0, x1: x + x1, z1: z + z1 }, x + x0, z + z0, x + x1, z + z1);
  }
  function clear(x, z, height, diameter = 0, renderedRadius = 0) {
    // The scaled model can be wider than both the collider and the survey.
    const r = Math.max(.35, realTreeProp('', x, z, height).r, diameter * .5, renderedRadius) + .02;
    for (let i = Math.floor((x - r) / CELL); i <= Math.floor((x + r) / CELL); i++) {
      for (let j = Math.floor((z - r) / CELL); j <= Math.floor((z + r) / CELL); j++) {
        for (const s of cells.get(key(i, j)) ?? []) {
          if (s.patch) {
            if (x + r >= s.x0 && x - r <= s.x1 && z + r >= s.z0 && z - r <= s.z1 && touchesPatch(s.patch, x, z, r)) return false;
          } else if (touchesSegment(x, z, s.ax, s.az, s.bx, s.bz, s.half + r)) {
            if (s.direction && ground && ground(x, z) + height < approachHeight(s.direction, z) - 1) continue;
            return false;
          }
        }
      }
    }
    return true;
  }
  if (roads) cache.set(roads, { markings, ground, clear });
  return clear;
}
