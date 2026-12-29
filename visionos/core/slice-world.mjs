// Restore the sim's World for a slice exported by visionos/tools/export-slice.mjs. Every index is
// rebuilt by the sim's own code (src/sim/world.ts buildWorld, src/sim/props.ts propIndex); the wall
// index is the game's own, kept with its order (src/sim/boundary.ts wallsNear returns ascending
// indices, and the export renumbers them in the same order). Pure: no three.js, no DOM.
import { buildWorld, groundWater } from '../../src/sim/world.ts';
import { propIndex } from '../../src/sim/props.ts';
import { surveyPier41WaterTile } from '../../waterfront/pier41/water.mjs';
import { replaceHydeClubsTile, clubSourceIds } from '../../waterfront/hyde-pier/clubs-site.mjs';
import { pierWater } from '../../waterfront/harbor-grade/scott-pier.mjs';
import { highwayLevel } from '../../waterfront/highway/index.mjs';

export const SLICE_FORMAT = 'fog-city-vision-slice';
export const SLICE_FORMAT_VERSION = 1;

/**
 * The Dolphin and South End clubs' shore (waterfront/hyde-pier/clubs-site.mjs). The game attaches
 * this survey while it replaces the clubs' surveyed buildings with their parts, and to no other
 * tile. A slice already holds the parts, so the game's function is given a tile that has only one
 * of the buildings it looks for and this tile's ground: the survey it returns is the game's own
 * closure (launch ramps and yards dry, the sand by its own surface, else the tile's earlier survey).
 */
function surveyHydeClubsTile(tile) {
  if (!tile.ground) return tile;
  const [id] = clubSourceIds;
  const surveyed = replaceHydeClubsTile({ buildings: [{ id }], ground: tile.ground }).ground.surveyedWater;
  return { ...tile, ground: { ...tile.ground, surveyedWater: surveyed } };
}

/**
 * The Scott St pier's basin in the Marina. The game attaches this survey to one tile, t-9_-3, and
 * changes nothing else of it (waterfront/landscape/north-grades.mjs gradeNorthWaterfrontTiles; a
 * drift guard holds its line): the pier's own answer, else the tile's earlier survey. The traffic's
 * ground reaches that tile; the cab's does not.
 */
const SCOTT_PIER_TILE = 't-9_-3';
function surveyScottPierTile(tile) {
  const field = tile.ground;
  if (!field || tile.tileId !== SCOTT_PIER_TILE) return tile;
  return { ...tile, ground: { ...field, surveyedWater: (x, z) => pierWater(x, z) ?? field.surveyedWater?.(x, z) ?? null } };
}

/**
 * The level streets' shore (waterfront/road-level/index.mjs levelTile; a drift guard holds its
 * lines). A levelled tile keeps the survey it had, and where that says nothing, the shipped ground's
 * own cells answer: a wet cell leaves it to the levelled lattice (null), a dry one says dry. The
 * slice keeps those shipped cells as the tile's `levelWater`. Without an earlier survey the field
 * never says sea, and the height of the ground need not ask it (neverSea).
 */
function surveyLevelTile(tile, record) {
  const ground = tile.ground, from = record?.levelWater;
  if (!ground || !from) return tile;
  const inner = ground.surveyedWater, water = from.water;
  const cell = (v, v0, most) => Math.min(most - 1, Math.max(0, Math.floor((v - v0) / from.cellSizeM + .5)));
  const surveyedWater = (x, z) => inner?.(x, z) ?? (water[cell(z, from.z0, from.nz) * from.nx + cell(x, from.x0, from.nx)] === 1 ? null : false);
  return { ...tile, ground: { ...ground, neverSea: !inner, surveyedWater } };
}

/**
 * The game attaches some tile water surveys as functions (tile.ground.surveyedWater). A slice
 * names them and the core attaches them again with the game's own function, in the slice's order.
 * The exporter refuses a slice whose tiles carry a survey that is not listed here (it tells which
 * of these a tile carries by the function itself, or by its answers across the whole tile).
 */
export const WATER_SURVEYS = Object.freeze({
  pier41: surveyPier41WaterTile,
  hydeClubs: surveyHydeClubsTile,
  scottPier: surveyScottPierTile,
  level: surveyLevelTile,
});
/** The order in which the game attaches them (waterfront/world.mjs: the Marina's grades, the level streets, then the piers' sites). */
export const WATER_SURVEY_ORDER = Object.freeze(['scottPier', 'level', 'pier41', 'hydeClubs']);

function restoreField(g) {
  if (!g) return null;
  const field = { ...g };
  if (g.heightsType === 'Float32Array') field.heights = Float32Array.from(g.heights);
  if (g.water && g.waterType === 'Uint8Array') field.water = Uint8Array.from(g.water);
  delete field.heightsType;
  delete field.waterType;
  return field;
}

export function checkSlice(slice) {
  if (slice?.format !== SLICE_FORMAT) throw Error('not a Fog City vision slice');
  if (slice.formatVersion !== SLICE_FORMAT_VERSION)
    throw Error(`slice format ${slice.formatVersion}, this core reads ${SLICE_FORMAT_VERSION}`);
  return slice;
}

export function restoreWorld(slice) {
  checkSlice(slice);
  const tiles = slice.tiles.map((t) => {
    let tile = { tileId: t.tileId, ix: t.ix, iz: t.iz, buildings: t.buildings, ground: restoreField(t.ground) };
    for (const name of t.waterSurveys ?? []) {
      const survey = WATER_SURVEYS[name];
      if (!survey) throw Error('unknown water survey ' + name);
      tile = survey(tile, t);
    }
    return tile;
  });
  const world = buildWorld(tiles);
  // (the shore near the course: boundary.ts buildShoreIndex's own segments and cells, renumbered in
  // order; farther than SHORE_SEARCH_M from every shore, the ground's water mask, as
  // waterfront/world.mjs loadWorld gives buildWalls; and the road corridors over water near it)
  const shore = slice.walls.shore ?? null;
  world.walls = {
    segments: slice.walls.segments,
    cells: new Map(slice.walls.cells),
    gaps: 0,
    corridors: slice.walls.corridors ?? [],
    shore: shore ? { segs: Float64Array.from(shore.segs), cells: new Map(shore.cells), farWater: (x, z) => groundWater(world, x, z) } : null,
  };
  world.props = slice.props;
  propIndex(world);
  // (waterfront/world.mjs loadWorld: `world.level = highwayLevel; // US 101 and Highway 1 pass over and under the
  // streets`: surfaceHeight puts a body on the Presidio's viaducts and in its tunnels from the game's own baked lines,
  // and the walls under a deck block nothing on the street below; the walls themselves, addHighwayWalls, came with
  // the tiles' buildings)
  world.level = highwayLevel;
  return world;
}
