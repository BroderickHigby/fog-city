// Marine Drive, Torpedo Wharf to Fort Point: the public API for the sim world and the city.
// No three.js here (world.mjs and the node specs import it); the drawn-tile and bridge parts are
// in render.js. API.md (QA folder) and README.md give the exact staging hooks.
import { heightOnField } from '../../src/sim/world.ts';
import { tileWith } from '../../src/sim/pack.ts';
import { gradeFieldSteps, TILES } from './field.mjs';
import { runSteps } from '../air-perf/steps.mjs';
import treeFile from './trees.json' with { type: 'json' };

/**
 * Trees on the bluff above Marine Dr and along Long Ave, as street-tree records
 * ([treeid, x, z, class, height]; classes as street-trees.json). Append them where world.mjs
 * builds street-trees.json, so the foliage layer draws them and the props collide.
 */
export const MARINE_DRIVE_TREES = Object.freeze(treeFile.trees.map((t) => Object.freeze(t)));

const sources = new WeakMap();
/** The latest graded field per tile id, so a point near a tile border finds its own tile's grade. */
const byTile = new Map();
const stats = { tiles: {}, graded: 0 };

/** The shipped 10 m field a graded field was made from, and the 10 m cells that changed; or null. */
export function gradedSource(field) {
  return (field && sources.get(field)) ?? null;
}

function* gradeSteps(tileId, field) {
  if (!field || sources.has(field)) return null; // already graded: run once per field
  const out = yield* gradeFieldSteps(tileId, field);
  if (!out) return null;
  sources.set(out.field, { original: field, changed: out.changed });
  byTile.set(tileId, { original: field, graded: out.field });
  stats.tiles[tileId] = { ...out.stats, changedCells: out.changed.size, cellSizeM: out.field.cellSizeM };
  stats.graded++;
  return out.field;
}

/**
 * The sim's tiles with the Marine Drive grade (world.mjs prepareWorld, after the landmark
 * record replacements). Returns a new array; tiles the correction does not reach are the same
 * objects. Run it once.
 */
export function correctMarineDriveTiles(tiles) { return tiles.map((t) => runSteps(marineDriveTile(t))); }
/** One of these tiles: the steps in which it gets its grade (air-perf/steps.mjs), or the tile itself where the correction does not reach. */
export const marineDriveTile = (t) => (TILES.includes(t.tileId) ? tileSteps(t) : t);
function* tileSteps(t) {
  const ground = yield* gradeSteps(t.tileId, t.ground);
  return ground ? tileWith(t, { ground }) : t;
}

/** One streamed collider with the same grade (city.js TerrainCache transform). Same object if untouched. */
export function correctMarineDriveCollider(collider) {
  return collider ? runSteps(marineDriveTile(collider)) : collider;
}

const inField = (f, x, z) => x >= f.x0 && z >= f.z0 && x <= f.x0 + (f.nx - 1) * f.cellSizeM && z <= f.z0 + (f.nz - 1) * f.cellSizeM;

/**
 * The shipped and graded ground at (x, z) from whichever graded tile covers it: {base, graded},
 * or null where no graded tile does (the ground there is as shipped). Pavement baked by one tile
 * can reach a few metres into the next, so the drawn-tile pass reads its neighbours through this.
 */
export function gradeUnder(x, z) {
  const e = byTile.get(`t${Math.floor(x / 500)}_${Math.floor(z / 500)}`);
  if (!e || !inField(e.original, x, z)) return null;
  return { base: heightOnField(e.original, x, z), graded: heightOnField(e.graded, x, z) };
}

/** Counters for overlays and QA: graded tiles, moved lattice nodes, largest cut and fill. */
export function marineDriveStats() {
  return JSON.parse(JSON.stringify(stats));
}

export { TILES as MARINE_DRIVE_TILES };
