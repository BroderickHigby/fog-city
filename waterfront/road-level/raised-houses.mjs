// Houses on a bank that a level street filled: they stand on the new ground, not in it (issue 828). The small brick
// house below McDowell Avenue at Fort Mason reaches to 3 m from the middle of the avenue, 3.5 m under it on the survey.
import { Vector3 } from 'three';
import { pointInPolygon } from '../../src/sim/world.ts';

export const RAISED = [{
  id: '201006.0166676', tile: 't-6_-3', up: 3.3,
  footprint: [[-2994.28, -1406.57], [-2995.73, -1407.24], [-2997.17, -1406.84], [-2997.91, -1401.5], [-2993.91, -1401.22], [-2993.8, -1405.08]],
}];
const NEAR = .3; // m: a wall lies on the outline, a roof may reach a little over it

const inside = ({ footprint }, x, z) => [[0, 0], [NEAR, 0], [-NEAR, 0], [0, NEAR], [0, -NEAR]].some(([a, b]) => pointInPolygon(x + a, z + b, footprint));

/** The tile's records with these houses raised; the same tile where there are none. */
export function raiseHouses(tile) {
  const here = RAISED.filter(r => r.tile === tile.tileId);
  if (!here.length) return tile;
  const up = new Map(here.map(r => [r.id, r.up]));
  return { ...tile, buildings: tile.buildings.map(b => up.has(b.id) ? { ...b, baseY: b.baseY + up.get(b.id), topY: b.topY + up.get(b.id) } : b) };
}

/** Their walls and roofs in the tile's building mesh. Returns the vertices moved. */
export function raiseWalls(id, geometry, matrix) {
  const here = RAISED.filter(r => r.tile === id), position = geometry.getAttribute('position'), p = new Vector3();
  if (!here.length) return 0;
  const inverse = matrix.clone().invert();
  let moved = 0;
  for (let i = 0; i < position.count; i++) {
    p.fromBufferAttribute(position, i).applyMatrix4(matrix);
    const r = here.find(r => inside(r, p.x, p.z));
    if (!r) continue;
    p.y += r.up;
    p.applyMatrix4(inverse);
    position.setXYZ(i, p.x, p.y, p.z);
    moved++;
  }
  if (moved) { position.needsUpdate = true; geometry.computeBoundingBox(); geometry.computeBoundingSphere(); }
  return moved;
}
