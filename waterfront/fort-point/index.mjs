// Fort Point: the public API for the sim world, the city and neighbouring layers (roads,
// bridge lighting). No three.js here; the drawn model is in render.js. README.md and the QA
// folder's API.md give the integration hooks.
import {
  FOOTPRINT, FORT_POINT_SOURCE_IDS, FORT_POINT_SOURCE_RECORDS, FORT_POINT_SPOTS, FLOOR_Y, LEVELS,
  LIGHTHOUSE, FLAGPOLE, STAIR_TOWERS, partOutlines, pointInRing, ringDistance, toFort, toWorld,
} from './site.mjs';

export { replaceFortPointCollider, replaceFortPointTiles, fortPointReplacements } from './replace.mjs';
export { fortPointColliders, toFort, toWorld } from './site.mjs';
export { FORT_POINT_SOURCE_IDS, FORT_POINT_SOURCE_RECORDS, FORT_POINT_SPOTS };

/** Names and facts for labels, overlays and info(). */
export const FORT_POINT = Object.freeze({
  id: 'fort-point',
  name: 'Fort Point National Historic Site',
  historicName: 'Fort Winfield Scott',
  built: '1853–1861',
  light: 'Fort Point Light (1864)',
  world: 'sf',
  tileId: 't-15_-4',
  floorY: FLOOR_Y,
  /** Highest surface of the walls (gorge parapet), metres above sea level. */
  wallTopY: FLOOR_Y + LEVELS.gorgeParapet,
  /** Top of the lighthouse finial and of the flagpole, metres above sea level. */
  lighthouseTopY: FLOOR_Y + LIGHTHOUSE.top,
  flagpoleTopY: FLOOR_Y + FLAGPOLE.top,
});

/** The surveyed outer footprint, world [x, z] pairs (a fresh copy). */
export function fortPointFootprint() {
  return FOOTPRINT.map(([x, z]) => [x, z]);
}

/** Inside the footprint, or within `marginM` metres of its walls. */
export function isInsideFortPoint(x, z, marginM = 0) {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return false;
  return pointInRing(FOOTPRINT, x, z) || (marginM > 0 && ringDistance(FOOTPRINT, x, z) <= marginM);
}

/** Signed distance to the outer walls: negative inside the fort, positive outside. */
export function fortPointDistance(x, z) {
  const d = ringDistance(FOOTPRINT, x, z);
  return pointInRing(FOOTPRINT, x, z) ? -d : d;
}

/**
 * The highest drawn surface of the fort over (x, z), metres above sea level, or null outside
 * it. Wall parts use their parapet tops; the lighthouse and flagpole add their own columns.
 * Use it to keep lamps, cables or cameras clear of the structure.
 */
export function fortPointTopAt(x, z) {
  if (!pointInRing(FOOTPRINT, x, z)) return null;
  const [u, v] = toFort(x, z);
  let top = 0;
  for (const p of partOutlines()) if (pointInRing(p.ring, u, v)) top = Math.max(top, p.top);
  for (const t of STAIR_TOWERS) if (Math.hypot(u - t.u, v - t.v) <= t.r) top = Math.max(top, t.top === 'lighthouse' ? LIGHTHOUSE.top : LEVELS.barbette + 2.9);
  if (Math.hypot(u - FLAGPOLE.u, v - FLAGPOLE.v) <= 0.3) top = Math.max(top, FLAGPOLE.top);
  return FLOOR_Y + top;
}

/** Bounding box of the footprint, world { minX, maxX, minZ, maxZ }. */
export function fortPointBounds() {
  const xs = FOOTPRINT.map((p) => p[0]), zs = FOOTPRINT.map((p) => p[1]);
  return { minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs) };
}

/** A world point of the fort plan, for cameras: (u, v) along the gorge and toward the channel. */
export function fortPointAt(u, v) {
  return toWorld(u, v);
}
