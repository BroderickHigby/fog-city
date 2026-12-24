// The outlines of the citywide pack's buildings, kept together. The pack holds 177,921 buildings
// with 1.65 million corners. As lists of [x, z] pairs they are 1.8 million small arrays: about
// 100 MB in the page, and every garbage collection looks at each of them. Here the corners of a
// whole pack lie in one Int32Array, in the pack's own centimetres, and a building only knows
// which ring is its own.
//
// Such a building is still a BuildingCollider. `footprint` is an own, enumerable property that
// gives the list of [x, z] pairs, so copies ({...b}), JSON and comparisons see plain data. The
// first read makes the list and the building keeps it: from then on it is a plain building, and
// a list that somebody changes or replaces stays changed.
//
// Code that looks at many buildings, or at the same ones every tick, reads the corners where
// they are: outlineOf() gives a list that nobody keeps, and the functions on a PackedBuilding
// are the loops of world.ts over the packed ring. They do the same arithmetic in the same order
// on the same values, so the answers are bit-identical (tests/sim/outlines.test.ts).

import type { BuildingCollider } from "./world.ts";

/** The corners of many rings in one list. */
export interface Rings {
  /** Whole centimetres: corner i is (corners[2 * i], corners[2 * i + 1]). */
  corners: Int32Array;
  /** Ring r has the corners from starts[r] up to, not including, starts[r + 1]. */
  starts: Uint32Array;
}

// Where a packed building keeps its place. Not enumerable, so a copy of the building does not
// carry them: the copy has the plain list, and may change it.
const RINGS = Symbol("rings");
/** The ring's number; -1 once `footprint` is a plain list. */
const RING = Symbol("ring");

/** A building that still reads its outline from the pack's corners. */
export interface PackedBuilding extends BuildingCollider {
  readonly [RINGS]: Rings;
  readonly [RING]: number;
}

function listOf(b: PackedBuilding): Array<[number, number]> {
  const { corners, starts } = b[RINGS];
  const list: Array<[number, number]> = [];
  for (let i = 2 * starts[b[RING]]!, end = 2 * starts[b[RING] + 1]!; i < end; i += 2) list.push([corners[i]! / 100, corners[i + 1]! / 100]);
  return list;
}

/** From here on the building has a plain list. */
function keep(b: PackedBuilding, list: Array<[number, number]>): void {
  Object.defineProperty(b, "footprint", { value: list, writable: true, enumerable: true, configurable: true });
  Object.defineProperty(b, RING, { value: -1 });
}

// One descriptor for every building: they all share these two functions and one shape.
const FOOTPRINT: PropertyDescriptor & ThisType<PackedBuilding> = {
  get() {
    const list = listOf(this);
    if (Object.isExtensible(this)) keep(this, list); // (a frozen building makes the list again each time)
    return list;
  },
  set(list: Array<[number, number]>) {
    keep(this, list);
  },
  enumerable: true,
  configurable: true,
};
// Used again for every building: a new descriptor for each would be 356,000 objects to throw away.
// (configurable: a start world's building takes over the full city's one property by property: adopt() in
// waterfront/load-time/start-area.mjs)
const hiddenRings: PropertyDescriptor = { value: undefined, writable: false, enumerable: false, configurable: true };
const hiddenRing: PropertyDescriptor = { value: -1, writable: true, enumerable: false, configurable: true };

/** A building whose outline is ring `ring` of `rings`. */
export function packedBuilding(rings: Rings, ring: number, id: string, baseY: number, topY: number): BuildingCollider {
  const b = { id } as BuildingCollider;
  Object.defineProperty(b, "footprint", FOOTPRINT);
  b.baseY = baseY;
  b.topY = topY;
  hiddenRings.value = rings;
  Object.defineProperty(b, RINGS, hiddenRings);
  hiddenRings.value = undefined;
  hiddenRing.value = ring;
  Object.defineProperty(b, RING, hiddenRing);
  return b;
}

/** Does this building still read its outline from the pack's corners? */
export function isPacked(b: BuildingCollider): b is PackedBuilding {
  return (b as PackedBuilding)[RING] >= 0; // (undefined for a plain building, -1 for one that was read)
}

/**
 * The building's outline as a list that the building does not keep: for code that reads the
 * outlines of many buildings once. It may be the building's own list, so do not change it.
 */
export function outlineOf(b: BuildingCollider): ReadonlyArray<readonly [number, number]> {
  return isPacked(b) ? listOf(b) : b.footprint;
}

/** The number of corners of a packed building's ring. */
export function ringLength(b: PackedBuilding): number {
  const { starts } = b[RINGS];
  return starts[b[RING] + 1]! - starts[b[RING]]!;
}

/** Write the bounding box of a packed building's ring to `out`: [minX, minZ, maxX, maxZ]. */
export function ringBox(b: PackedBuilding, out: [number, number, number, number]): void {
  const { corners, starts } = b[RINGS];
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (let i = 2 * starts[b[RING]]!, end = 2 * starts[b[RING] + 1]!; i < end; i += 2) {
    const x = corners[i]!, z = corners[i + 1]!;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  out[0] = minX / 100;
  out[1] = minZ / 100;
  out[2] = maxX / 100;
  out[3] = maxZ / 100;
}

/** pointInPolygon (world.ts) for a packed building's ring. */
export function pointInRing(x: number, z: number, b: PackedBuilding): boolean {
  const { corners, starts } = b[RINGS];
  const end = 2 * starts[b[RING] + 1]!;
  let inside = false;
  let xj = corners[end - 2]! / 100, zj = corners[end - 1]! / 100;
  for (let i = 2 * starts[b[RING]]!; i < end; i += 2) {
    const xi = corners[i]! / 100, zi = corners[i + 1]! / 100;
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
    xj = xi;
    zj = zi;
  }
  return inside;
}

/** circleTouchesPolygon (world.ts) for a packed building's ring. */
export function circleTouchesRing(x: number, z: number, r2: number, b: PackedBuilding): boolean {
  const { corners, starts } = b[RINGS];
  const end = 2 * starts[b[RING] + 1]!;
  let inside = false;
  let xj = corners[end - 2]! / 100, zj = corners[end - 1]! / 100;
  for (let i = 2 * starts[b[RING]]!; i < end; i += 2) {
    const xi = corners[i]! / 100, zi = corners[i + 1]! / 100;
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
    const ex = xi - xj;
    const ez = zi - zj;
    const len2 = ex * ex + ez * ez;
    let t = len2 > 0 ? ((x - xj) * ex + (z - zj) * ez) / len2 : 0;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const px = xj + ex * t;
    const pz = zj + ez * t;
    if ((x - px) * (x - px) + (z - pz) * (z - pz) < r2) return true;
    xj = xi;
    zj = zi;
  }
  return inside;
}

/** Is meets(a, b, corner, next corner) true for a side of a packed building's ring? */
export function anySideOfRing(
  b: PackedBuilding,
  meets: (ax: number, az: number, bx: number, bz: number, cx: number, cz: number, dx: number, dz: number) => boolean,
  ax: number,
  az: number,
  bx: number,
  bz: number,
): boolean {
  const { corners, starts } = b[RINGS];
  const end = 2 * starts[b[RING] + 1]!;
  let xj = corners[end - 2]! / 100, zj = corners[end - 1]! / 100;
  for (let i = 2 * starts[b[RING]]!; i < end; i += 2) {
    const xi = corners[i]! / 100, zi = corners[i + 1]! / 100;
    if (meets(ax, az, bx, bz, xj, zj, xi, zi)) return true;
    xj = xi;
    zj = zi;
  }
  return false;
}
