// Fort Point's record replacement, shared by the sim world (world.mjs) and the streamed city
// colliders (city.js). Pure: no three.js, no clock, no randomness.
//
// The shipped pack has Fort Point as one 15.7 m footprint prism, 201006.0000856, plus a
// 64.6 m "-tower" record, 201006.0000856-tower. The tower is not a building: the pipeline's
// two-tier split (pipeline/lib/buildings.ts) read the LiDAR maximum inside the fort's
// footprint, 64.18 m over the ground, which is the Golden Gate Bridge deck passing over the
// fort's west half. This module removes both records and puts the fort's own walls in their
// place: the gorge block, the two casemate wings and a low parade slab. The four parts cover
// the surveyed footprint exactly.
import { FORT_POINT_SOURCE_IDS, fortPointColliders } from './site.mjs';

const SOURCE = new Set(FORT_POINT_SOURCE_IDS);
const PODIUM = FORT_POINT_SOURCE_IDS[0];

/** Every replacement made in this context, by tile id (for info() and QA). */
const made = new Map();

/**
 * One tile (a TileCollider: { tileId, ground, buildings }) with Fort Point replaced. Returns
 * the same object when the tile holds neither source record. The new parts stand on the
 * podium's own street level (its baseY). Throws on a tile that has the LiDAR tower but not
 * the podium: that pack is not the one this site was surveyed against.
 */
export function replaceFortPointCollider(tile, world = 'sf') {
  if (world !== 'sf' || !tile || !Array.isArray(tile.buildings)) return tile;
  const sources = tile.buildings.filter((b) => SOURCE.has(b.id));
  if (sources.length === 0) return tile;
  const podium = sources.find((b) => b.id === PODIUM);
  if (!podium) throw new Error(`Fort Point: tile ${tile.tileId} has ${sources.map((b) => b.id).join(', ')} without the podium ${PODIUM}`);
  const colliders = fortPointColliders(podium.baseY);
  made.set(tile.tileId, { tileId: tile.tileId, sources: sources.map((b) => b.id), parts: colliders.map((c) => c.id) });
  return { ...tile, buildings: [...tile.buildings.filter((b) => !SOURCE.has(b.id)), ...colliders] };
}

/**
 * Every tile of a world with Fort Point replaced (world.mjs prepareWorld, after
 * replaceLandmarkWorld). Returns { tiles, replacement } where `replacement` has the
 * LandmarkWorldReplacement shape ({ id, version, sources, colliders }) or is null when the
 * world does not contain the site. Unchanged tiles keep their identity.
 */
export function replaceFortPointTiles(tiles, world = 'sf') {
  let replacement = null;
  const out = tiles.map((tile) => {
    const next = replaceFortPointCollider(tile, world);
    if (next !== tile) {
      replacement = {
        id: 'fort-point',
        version: 1,
        sources: tile.buildings.filter((b) => SOURCE.has(b.id)),
        colliders: next.buildings.filter((b) => b.id.startsWith('fort-point:')),
      };
    }
    return next;
  });
  return { tiles: out, replacement };
}

/** Replacements made so far in this page or process. */
export function fortPointReplacements() {
  return [...made.values()].map((r) => ({ ...r, sources: [...r.sources], parts: [...r.parts] }));
}
