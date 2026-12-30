// Mission Bay and China Basin as they stand now. The city's buildings come from the 2010
// DataSF survey, so the blocks built since (Chase Center, opened 2019; Uber's headquarters;
// Mission Rock's towers; the newer UCSF and Mission Bay housing) were open lots in the game.
// buildings.json holds their OpenStreetMap footprints and heights (scripts/data/mission-bay-osm.mjs,
// © OpenStreetMap contributors, ODbL: docs/data-sources.md), only where the survey has nothing.
import { heightOnField } from '../../src/sim/world.ts';
import { housesIn, tileWithMore } from '../../src/sim/pack.ts';
import data from './buildings.json' with { type: 'json' };

export const CHASE_CENTER_ID = 'osm-way-579646390';
/** The 2010 lot's drives through what is now Chase Center and the Uber blocks (Bridgeview Way and an
 * unnamed service road): gone, so neither traffic nor the guide sends anyone into the arena. */
export const GONE_EDGES = new Set(['c15015000', 'c15016000', 'c15052000', 'c15053000']);
export const missionBayBuildings = data.buildings;
/** Their ids: who looks for them asks by id, and the other houses stay packed (src/sim/pack.ts). */
export const missionBayIds = new Set(missionBayBuildings.map(b => b.id));

export function correctMissionBayRoads(roads) {
  if (!roads.edges.some(e => GONE_EDGES.has(e.id))) return roads;
  return { ...roads, edges: roads.edges.filter(e => !GONE_EDGES.has(e.id)) };
}

const tileOf = ([x, z]) => 't' + Math.floor(x / 500) + '_' + Math.floor(z / 500);
const centre = fp => fp.reduce(([sx, sz], [x, z]) => [sx + x / fp.length, sz + z / fp.length], [0, 0]);
/** Each building lives in the tile that holds its centre (the colliders are found by their cells). */
const byTile = new Map();
for (const b of missionBayBuildings) {
  const id = tileOf(centre(b.footprint));
  if (!byTile.has(id)) byTile.set(id, []);
  byTile.get(id).push(b);
}

/** The collider of a building: from the tile's ground under it to its mapped height (the walls reach lower: view.js). */
export function missionBayRecord(b, field) {
  // (a corner on a bay-edge lattice sample reads the water's 0: the dry corners decide)
  const dry = b.footprint.map(([x, z]) => heightOnField(field, x, z)).filter(h => h > .5);
  // (the lowest quarter of its corners: a single sample in a dip would hang the whole block low)
  const ground = dry.length ? dry.sort((p, q) => p - q)[Math.floor(dry.length / 4)] : NaN;
  const baseY = Math.round((Number.isFinite(ground) ? ground : 3) * 100) / 100;
  return {
    id: b.id, footprint: b.footprint, baseY, topY: Math.round((baseY + b.height) * 100) / 100,
    meta: { use: b.use, ...(b.stories ? { stories: b.stories } : {}), year: 2015 },
  };
}
export function addMissionBayTile(tile) {
  const list = byTile.get(tile.tileId);
  if (!list || !tile.ground || housesIn(tile, missionBayIds).length) return tile;
  return tileWithMore(tile, list.map(b => missionBayRecord(b, tile.ground)));
}
