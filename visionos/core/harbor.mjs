// The Marina harbour's grade as the drive meets it (waterfront/harbor-grade, made by main.js
// `createHarborGrade(scene, { world, roads, routeCurbs, ... })`): the cast-concrete walkways along
// the harbour's sea walls and their steel railing. Within reach of the drive's ways that is the
// Gashouse Cove walkway, by the course's end and the park ride's first metres, 49 m off the line at
// the nearest.
//
// Two things of it reach the car, as index.js has them:
// - its `contact(x, z)`: on a walkway, the deck's top over the kerb's base (grade.mjs harborSurfaces
//   contact, 0.16 m where the lattice is graded flat), which main.js puts before its kerbs
//   (`harborGrade.wrapCurbs`: the `curbs.contact` the tyres, the trails and the cones stand on);
// - its railing (`nearby(car, r = 9)`: grade.mjs railingCircles within 9 m), which main.js puts after
//   the roadside's fixtures, props and cones (`harborGrade.wrapRoadside`): a car cannot pass it, nor a
//   1.7 m gangway gate in it.
//
// Both come from the game's own model (grade.mjs buildGradeModel) over the slice's roads, measured,
// as world.mjs gradeHarborWorld measures it, on the ground as it was before the game graded the
// lattice under the walkways and lots: the slice's `harbor` record holds the samples that grade or
// a later one (the course grades, the crests) changed on the slice's tiles, as they were when the
// harbour's grade read them (`original`: [tile id, sample index, height]), and the slice's ground is
// the graded one. visionos/tools/export-slice.mjs fails unless what this gives
// equals the game's own createHarborGrade along the drive's ways; the lines of index.js followed
// here are pinned by visionos/tests/drift-guard.spec-node.mjs.
import { buildGradeModel, harborSurfaces, railingCircles, circleIndex, originalGround } from '../../waterfront/harbor-grade/grade.mjs';
import { meshGroundHeight, heightOnField, cellKey } from '../../src/sim/world.ts';
import { TILE_SIZE_M } from '../../src/geo/project.ts';

/** index.js: `const nearby = (car, r = 9) => near(car.x, car.z, r);` (metres). */
export const HARBOR = Object.freeze({ nearM: 9 });

/**
 * The ground before the grade, as gradeHarborWorld reads it to build its model (world.ts
 * meshGroundReader on the ungraded world: a tile's lattice where its survey does not say sea, else
 * 0): each field the record names copied with its samples put back, the slice's ground elsewhere.
 */
export function harborGroundBefore(record, world) {
  const fields = new Map(world.tiles.filter((t) => t.ground).map((t) => [t.tileId, t.ground]));
  const original = new Map();
  for (const [tileId, k, height] of record.original) {
    const g = fields.get(tileId);
    if (!g) continue;
    if (!original.has(g)) original.set(g, { ...g, heights: g.heights.slice() });
    original.get(g).heights[k] = height;
  }
  const before = Object.create(world, { harborGrade: { value: { original } } });
  if (!world.tileGround) return originalGround(before);
  return (x, z) => {
    const g = world.tileGround.get(cellKey(Math.floor(x / TILE_SIZE_M), Math.floor(z / TILE_SIZE_M)));
    if (!g) return meshGroundHeight(world, x, z);
    return g.surveyedWater?.(x, z) !== true ? heightOnField(original.get(g) ?? g, x, z) : 0;
  };
}

/**
 * The harbour's grade over the slice (`record`: the slice's `harbor`; `world`: its world, graded;
 * `roads`: its streets). Returns { model, contact(x, z), nearby(point), circles } as index.js makes
 * them, or null without a record.
 */
export function createHarbor(record, world, roads) {
  if (!record) return null;
  const model = buildGradeModel({ roads, ground: harborGroundBefore(record, world) });
  return harborOf(model, world);
}

/**
 * index.js over a model: the contact and the railing (its `ground` the world's drawn ground now;
 * `circles` the railing's, `near` their grid). The game's own model serves a whole-city context.
 */
export function harborOf(model, world) {
  const ground = (x, z) => meshGroundHeight(world, x, z);
  const surfaces = harborSurfaces(model, world, ground);
  const circles = railingCircles(model), near = circleIndex(circles);
  const nearby = (car, r = HARBOR.nearM) => near(car.x, car.z, r);
  // (`drawnGround`: index.js's own, which main.js's trail edge asks where other paving lies: the sidewalks' backs, drive-core.mjs)
  return Object.freeze({ model, contact: surfaces.contact, drawnGround: surfaces.drawnGround, nearby, circles });
}
