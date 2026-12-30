// The waterfront draws ground-level GLB ribbons (pipeline/lib/mesh.ts) and asphalt
// fans at junctions (src/render/street-markings.ts). Test the trunk, not the crown.
import { roadHalfWidth } from '../../src/render/roads.ts';
import { ringOf } from '../../src/render/junction-rows.ts';
import { realTreeProp } from '../../src/sim/props.ts';
import { approachHeight, approachTraces } from '../bay-bridge/approach.mjs';
import { numberGrid, squareOf } from '../../src/sim/number-grid.ts';
import { streetGrid } from '../street-pieces.mjs';

const CELL = 40;
const approach = new Map(Object.entries(approachTraces).flatMap(([direction, edges]) =>
  edges.map(([id]) => ['c' + id, direction])));

function touchesSegment(x, z, ax, az, bx, bz, radius) {
  const dx = bx - ax, dz = bz - az;
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
  return (x - ax - dx * t) ** 2 + (z - az - dz * t) ** 2 <= radius * radius;
}

// Offsets are local to the fan centre. Check each fan triangle, including the
// edges of irregular junctions where a simple point-in-polygon can miss asphalt.
const outline = [];
function touchesPatch(row, px, pz, radius) {
  const ring = ringOf(row, outline), u = px - row.x, v = pz - row.z;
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
  const edges = roads?.edges ?? [], half = new Float64Array(edges.length);
  edges.forEach((edge, i) => {
    // Freeway classification alone doesn't lift a GLB ribbon. The Bay Bridge
    // approaches replace their ground ribbons with actual elevated decks.
    half[i] = edge.pedestrian || edge.tunnel || !edge.points?.length ? NaN : approach.has(edge.id) ? 10 : roadHalfWidth(edge);
  });
  const { grid, pieces } = streetGrid(edges, CELL, (edge, i) => half[i]);
  const patches = (markings?.junctions ?? []).filter((row) => ringOf(row, outline).length >= 6);
  // (the box of each patch of asphalt: x0, z0, x1, z1)
  const boxes = new Float64Array(patches.length * 4), patchGrid = numberGrid(patches.length, CELL, (n, box) => {
    const { x, z } = patches[n], ring = ringOf(patches[n], outline);
    let x0 = 0, z0 = 0, x1 = 0, z1 = 0;
    for (let i = 0; i < ring.length; i += 2) {
      x0 = Math.min(x0, ring[i]); z0 = Math.min(z0, ring[i + 1]);
      x1 = Math.max(x1, ring[i]); z1 = Math.max(z1, ring[i + 1]);
    }
    box[0] = x + x0; box[1] = z + z0; box[2] = x + x1; box[3] = z + z1;
    boxes.set(box, n * 4);
  });
  function clear(x, z, height, diameter = 0, renderedRadius = 0) {
    // The scaled model can be wider than both the collider and the survey.
    const r = Math.max(.35, realTreeProp('', x, z, height).r, diameter * .5, renderedRadius) + .02;
    for (let i = Math.floor((x - r) / CELL); i <= Math.floor((x + r) / CELL); i++) {
      for (let j = Math.floor((z - r) / CELL); j <= Math.floor((z + r) / CELL); j++) {
        for (let s = squareOf(grid, i, j), n = grid.starts[s]; n < grid.starts[s + 1]; n++) {
          const k = grid.items[n], e = pieces.edge[k];
          if (!touchesSegment(x, z, pieces.ax[k], pieces.az[k], pieces.bx[k], pieces.bz[k], half[e] + r)) continue;
          const direction = approach.get(edges[e].id);
          if (direction && ground && ground(x, z) + height < approachHeight(direction, z) - 1) continue;
          return false;
        }
        for (let s = squareOf(patchGrid, i, j), n = patchGrid.starts[s]; n < patchGrid.starts[s + 1]; n++) {
          const p = patchGrid.items[n], b = p * 4;
          if (x + r >= boxes[b] && x - r <= boxes[b + 2] && z + r >= boxes[b + 1] && z - r <= boxes[b + 3] && touchesPatch(patches[p], x, z, r)) return false;
        }
      }
    }
    return true;
  }
  if (roads) cache.set(roads, { markings, ground, clear });
  return clear;
}
