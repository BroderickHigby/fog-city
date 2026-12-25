// The baked houses end just under the ground they were made on. Where a level street cut into the hill beside
// one (surface.mjs), its walls go down to the new ground; otherwise the house would hang above the bank.
import { Vector3 } from 'three';
import { heightOnField } from '../../src/sim/world.ts';
import { levelSource } from './index.mjs';

/** A wall ends this far under the lowest ground near its corner; that ground is looked for this far around it. */
const UNDER_M = .2, AROUND_M = 3;
/** A wall's lower edge is at the old ground or under it; a tower on a podium, or a deck, is not. */
const FOOT_M = .06;

/**
 * As steps (the streamer builds a tile inside its frame budget): lowers the wall feet of the tile's building
 * mesh. `field`: the tile's ground now; `height(x, z)`: the ground of the drawn city. Returns the vertices moved.
 */
export function* lowerFootings(geometry, matrix, field, height) {
  const source = field && levelSource(field), original = source?.original;
  if (!original) return 0;
  // A house around which the ground did not move keeps its walls.
  const { changed } = source, cells = original.nx - 1, cell = (v, v0) => Math.max(0, Math.min(cells - 1, Math.floor((v - v0) / original.cellSizeM)));
  const kept = (x, z) => {
    if (x - AROUND_M < original.x0 || z - AROUND_M < original.z0 || x + AROUND_M > original.x0 + cells * original.cellSizeM || z + AROUND_M > original.z0 + cells * original.cellSizeM) return false;
    const i0 = cell(x - AROUND_M, original.x0), i1 = cell(x + AROUND_M, original.x0), k0 = cell(z - AROUND_M, original.z0), k1 = cell(z + AROUND_M, original.z0);
    return !changed.has(k0 * cells + i0) && !changed.has(k0 * cells + i1) && !changed.has(k1 * cells + i0) && !changed.has(k1 * cells + i1);
  };
  const position = geometry.getAttribute('position'), uv = geometry.getAttribute('uv');
  const point = new Vector3(), local = new Vector3(), inverse = matrix.clone().invert();
  // (the walls of a house share their corners: each is asked for once, to the centimeter)
  const lows = new Map();
  let moved = 0;
  for (let i = 0; i < position.count; i++) {
    if (i % 2048 === 2047) yield;
    point.fromBufferAttribute(position, i).applyMatrix4(matrix);
    const { x, y, z } = point;
    if (y > heightOnField(original, x, z) + FOOT_M) continue;
    const corner = (Math.round(x * 100) + 5e6) * 1e7 + Math.round(z * 100) + 5e6;
    let low = lows.get(corner);
    if (low === undefined) lows.set(corner, low = kept(x, z) ? Infinity : Math.min(height(x, z), height(x + AROUND_M, z), height(x - AROUND_M, z), height(x, z + AROUND_M), height(x, z - AROUND_M)));
    if (!(low - UNDER_M < y)) continue;
    // (the wall's v is in metres above the house's ground: windows and doors stay where they are)
    if (uv) uv.setY(i, uv.getY(i) - (y - (low - UNDER_M)));
    local.set(x, low - UNDER_M, z).applyMatrix4(inverse);
    position.setY(i, local.y);
    moved++;
  }
  if (moved) { position.needsUpdate = true; if (uv) uv.needsUpdate = true; geometry.computeBoundingBox(); geometry.computeBoundingSphere(); }
  return moved;
}
