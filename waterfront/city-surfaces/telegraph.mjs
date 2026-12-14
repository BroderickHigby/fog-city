// Telegraph Hill Blvd, east and west banks of the Coit parking loop. The 10 m
// ground triangles used to carry the hillside straight across both lanes.
// Follow the mapped bends, keeping the surveyed heights along the road.
import { arcLengths, project, smoothstep } from '../marine-drive/corridor.mjs';
import { refineStreetField } from '../marine-drive/field.mjs';

const east = [[-1061.30,-797.99],[-1032.49,-755.75],[-1028.43,-743.12],[-1027.93,-731.94],[-1028.51,-721.56],[-1032.39,-713.89],[-1038.21,-708.07]];
const west = [[-1085.85,-709.46],[-1094.08,-718.88],[-1101.43,-730.02],[-1111.63,-757.77],[-1121.69,-783.86],[-1129.66,-797.37]];
const eastDistances = arcLengths(east), westDistances = arcLengths(west);
const sources = new WeakMap();
export const telegraphSource = field => sources.get(field);

// A plane through two centreline elevations. Extend it through the ends
// before blending so the lane stripes and the stalls sit on the same grade.
function plane([x0, z0], [x1, z1], start, end) {
  const dx = x1 - x0, dz = z1 - z0;
  const slope = (end - start) / (dx * dx + dz * dz);
  return (x, z) => start + slope * ((x - x0) * dx + (z - z0) * dz);
}
const straight = plane(east[0], east[1], 86.92, 82.91);
const bend = plane(east[1], east[4], 82.91, 81.35);
const returnRoad = plane(west[0], west[4], 77.32, 72.04);

function grade(x, z, base) {
  if (x < -1155 || x > -1002 || z < -810 || z > -700) return { y: base };
  const outbound = x > -1073;
  const p = outbound ? project(east, eastDistances, x, z) : project(west, westDistances, x, z);
  // Stop before the junctions with Greenwich and Filbert.
  const along = outbound
    ? smoothstep(-805, -802.5, z) * smoothstep(-7, -1, p.s - p.beyond) * (1 - smoothstep(-723, -711, z))
    : smoothstep(-10, 1, p.s - p.beyond) * (1 - smoothstep(83, 98, p.s)) * (1 - smoothstep(-710, -702.5, z));
  if (!along || p.dist >= 22) return { y: base };
  const first = straight(x, z);
  const road = outbound ? first + (bend(x, z) - first) * smoothstep(48, 65, p.s) : returnRoad(x, z);
  // Carry the grade across both kerbs. Limit the adjoining bank's rise or
  // fall by its distance past the pavement until it meets the old hillside.
  // The east sidewalk narrows against the houses below the first bend.
  const shoulder = outbound && p.d > 0 ? 8 - 1.5 * smoothstep(51, 63, p.s) : 8;
  const limit = .88 * Math.max(0, p.dist - shoulder);
  const cut = Math.max(-limit, Math.min(limit, base - road));
  return { y: base + along * (1 - smoothstep(18, 22, p.dist)) * (road + cut - base) };
}

export function gradeTelegraphTile(tile) {
  if (tile?.tileId !== 't-3_-2' || tile.ground?.cellSizeM !== 10) return tile;
  const { field, changed } = refineStreetField(tile.ground, grade, 2.5);
  sources.set(field, { original: tile.ground, changed });
  return { ...tile, ground: field };
}
