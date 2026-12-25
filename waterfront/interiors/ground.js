// The hill inside a house: where a building is dug into a slope, the drawn ground is cut open along its floor.
import * as THREE from 'three';
import { openFloor } from '../city-facades/mira/floor-ground.js';
import { HOUSES } from './houses.mjs';

/** The houses with a `dug`: [outline, ...], rectangles [[u0, v0], [u0, v1], [u1, v1], [u1, v0]] in the house's own plan. */
const DUG = HOUSES.filter((house) => house.dug);

/** Cut them out of one tile's ground, before the tile is drawn. */
export function digFloors(geometry, matrixWorld, houses = DUG) {
  if (!houses.length) return;
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  const box = new THREE.Box3().copy(geometry.boundingBox).applyMatrix4(matrixWorld);
  for (const house of houses) {
    const { at, reach } = house;
    if (at.x + reach < box.min.x || at.x - reach > box.max.x || at.z + reach < box.min.z || at.z - reach > box.max.z) continue;
    for (const [[u0, v0], , [u1, v1]] of house.dug) openFloor(geometry, matrixWorld, (x, z) => { const [u, d] = house.toPlan(x, z); return { u, d }; }, [(p) => p.u - u0, (p) => u1 - p.u, (p) => p.d - v0, (p) => v1 - p.d]);
  }
}
