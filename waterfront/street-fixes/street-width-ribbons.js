// The drawn pavement of the corrected streets (street-widths.mjs). The tiles bake each street's ribbon
// from the graph's own record; at tile load this replaces the ribbons of the corrected edges with ones
// of the corrected width and line, as presidio/pavement.js does for Mason St.
import { groundAt, onOldRibbon, replaceRibbonSteps, ribbonTriangles, tileBox } from '../presidio/pavement.js';
import { WIDTH_FIXES } from './street-widths.mjs';

/** Past a ribbon's line, metres: which tiles to look at. */
const REACH_M = 12;

/** The streets fitted between their buildings (scripts/assets/street-fit-widths.mjs), as corrections like WIDTH_FIXES, by tile cell. */
const fitted = new WeakMap(), TILE_M = 500;
function fittedIn(roads, box) {
  let cells = fitted.get(roads);
  if (!cells) {
    fitted.set(roads, cells = new Map());
    for (const e of roads.edges) {
      if (!e.bakedWidthM) continue;
      const fix = { id: e.id, lanes: e.lanes, was: e.bakedWidthM, before: e.bakedPoints ?? e.points, widthM: e.widthM, after: e.gradeSeparated ? [] : e.points };
      const xs = fix.before.map((p) => p[0]), zs = fix.before.map((p) => p[1]);
      for (let x = Math.floor((Math.min(...xs) - REACH_M) / TILE_M); x <= Math.floor((Math.max(...xs) + REACH_M) / TILE_M); x++)
        for (let z = Math.floor((Math.min(...zs) - REACH_M) / TILE_M); z <= Math.floor((Math.max(...zs) + REACH_M) / TILE_M); z++) {
          const k = x + ',' + z;
          if (cells.has(k)) cells.get(k).push(fix); else cells.set(k, [fix]);
        }
    }
  }
  return cells.get(Math.floor((box[0] + box[2]) / 2 / TILE_M) + ',' + Math.floor((box[1] + box[3]) / 2 / TILE_M)) ?? [];
}

/** The corrections whose old or new ribbon reaches into a tile box [x0, z0, x1, z1]. */
export function widthFixesIn(box, roads) {
  return [...WIDTH_FIXES, ...(roads ? fittedIn(roads, box) : [])].filter(({ before, after }) => {
    const p = [...before, ...after], xs = p.map((q) => q[0]), zs = p.map((q) => q[1]);
    return Math.max(...xs) + REACH_M > box[0] && Math.min(...xs) - REACH_M < box[2] && Math.max(...zs) + REACH_M > box[1] && Math.min(...zs) - REACH_M < box[3];
  });
}

/**
 * Apply the corrections to one streamed tile group (`tile:<id>`), before any other surface pass.
 * `fields`: the collider heightfields the tile and its neighbours were draped on. `roads`: the game's road
 * graph; without it only WIDTH_FIXES apply.
 */
export function correctStreetWidthTile(group, fields, roads = null) {
  const steps = streetWidthSteps(group, fields, roads);
  for (;;) { const { done, value } = steps.next(); if (done) return value; }
}

/** Past the ribbon's own edge a baked corner still counts as on it (onOldRibbon), metres. */
const NEAR_M = 1;
/** Side of a map square of the corrections, metres. */
const SQUARE_M = 25;
/** correctStreetWidthTile in steps, for the streamer's frame budget. */
export function* streetWidthSteps(group, fields, roads = null) {
  const box = tileBox(group?.name), out = { tile: group?.name ?? null, removed: 0, added: 0 };
  if (!box) return out;
  const inBox = ([x, z]) => x >= box[0] && x <= box[2] && z >= box[1] && z <= box[3];
  const near = fields.filter((g) => g.x0 < box[2] + REACH_M && g.z0 < box[3] + REACH_M && g.x0 + (g.nx - 1) * g.cellSizeM > box[0] - REACH_M && g.z0 + (g.nz - 1) * g.cellSizeM > box[1] - REACH_M);
  // (without ground under the new line a ribbon has no height: that street stays as shipped)
  const fixes = widthFixesIn(box, roads).filter((f) => !f.after.some((p) => inBox(p) && groundAt(near, ...p) === null)).map((f) => {
    const xs = f.before.map((p) => p[0]), zs = f.before.map((p) => p[1]), r = f.was / 2 + NEAR_M;
    return { ...f, x0: Math.min(...xs) - r, x1: Math.max(...xs) + r, z0: Math.min(...zs) - r, z1: Math.max(...zs) + r };
  });
  if (!fixes.length) return out;
  yield;
  const within = (f, c) => c.x > f.x0 && c.x < f.x1 && c.z > f.z0 && c.z < f.z1;
  // The corrections by square of the map: a corner asks only those whose box reaches its square.
  const squares = new Map(), square = (x, z) => Math.floor(x / SQUARE_M) + ',' + Math.floor(z / SQUARE_M);
  for (const f of fixes) for (let x = Math.floor(f.x0 / SQUARE_M); x <= Math.floor(f.x1 / SQUARE_M); x++)
    for (let z = Math.floor(f.z0 / SQUARE_M); z <= Math.floor(f.z1 / SQUARE_M); z++) {
      const k = x + ',' + z;
      if (squares.has(k)) squares.get(k).push(f); else squares.set(k, [f]);
    }
  const isOld = (corners) => (squares.get(square(corners[0].x, corners[0].z)) ?? []).some((f) => corners.every((c) => within(f, c)) && corners.every((c) => onOldRibbon(f.before, f.was / 2, c.x, c.z, c.u, c.s)));
  group.updateMatrixWorld(true);
  const ribbons = function* () {
    const tris = [];
    for (const f of fixes) if (f.after.length) { for (const t of ribbonTriangles(f.after, f.widthM, box, near)) tris.push(t); yield; }
    return tris;
  };
  const meshes = [];
  // three's GLTFLoader names a one-primitive mesh after its glb node ("roads").
  group.traverse((o) => { if (o.isMesh && (o.name === 'roads' || o.parent?.name === 'roads') && !o.geometry.userData.streetWidths) meshes.push(o); });
  for (const o of meshes) {
    const r = yield* replaceRibbonSteps(o.geometry, o.matrixWorld, near, isOld, ribbons);
    if (r.removed) o.geometry.userData.streetWidths = r;
    out.removed += r.removed; out.added += r.added;
  }
  return out;
}
