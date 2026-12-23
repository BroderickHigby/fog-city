// The cab's street map for the visionOS app: the web game's dashboard paints a heading-up map of
// the streets round the cab (waterfront/instruments.js drawMap over waterfront/street-map.js, whose
// sheets src/ui/map-atlas.ts paints from the game's own geography: each tile's ground and water,
// its buildings' footprints shaded by height, the streets at their widths with their names, the
// shore, the parks, and the coast's meadows, wetlands and sand). This tool writes the part of that
// geography the map can show from anywhere the drive's streets go
// (visionos/FogCityVision/Resources/embarcadero.map.json); the drive core paints the game's own
// sheets from it (visionos/core/street-map.mjs).
//
// What it keeps, in the game's own order (MapAtlas indexes features in the order it is given them,
// and the order decides which streets get their names): every tile whose square comes within
// MAP_REACH_M of a street of the slice, with its ground's water mask; every building with a corner
// within MAP_REACH_M of those streets, once (the atlas skips a building a tile has already given);
// every street, stretch of shore and park within MAP_ROAD_REACH_M (a sheet queries a square 1.42
// times its 343 m radius each way, and every street in it may take a name before another).
// Footprints and streets keep their centimetres exactly (footprints as whole centimetres, each
// corner after the first as the step from the one before).
//
//   node visionos/tools/export-map.mjs           write the record
//   node visionos/tools/export-map.mjs --check   fail if the record is not what the game's data gives now
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadWorld } from '../../waterfront/world.mjs';
import { SLICE_FILE } from './export-slice.mjs';

const root = new URL('../../', import.meta.url);
export const MAP_FILE = new URL('visionos/FogCityVision/Resources/embarcadero.map.json', root);
export const MAP_FORMAT = 'fog-city-vision-street-map';
export const MAP_FORMAT_VERSION = 1;
/** Buildings and ground within this of the drive's streets (m): the dash shows at most 231 m from the
 * car, on a sheet painted up to 112 m back (street-map.js), and the cab keeps within some 30 m of a street. */
export const MAP_REACH_M = 420;
/** Streets, shore and parks within this (m): a sheet's query square reaches 1.42 x 343 m each way. */
export const MAP_ROAD_REACH_M = 760;
const TILE = 500, CELL = 50;
const PARK_NAMES = new Set(['Golden Gate Park', 'Presidio', 'McLaren Park', 'Lincoln Park']);

/** The 50 m cells within `reach` of the slice's streets. */
function cellsNear(edges, reach) {
  const spine = new Set();
  for (const e of edges) for (let i = 1; i < e.points.length; i++) {
    const [ax, az] = e.points[i - 1], [bx, bz] = e.points[i], l = Math.hypot(bx - ax, bz - az);
    for (let s = 0; s <= l + 1e-9; s += 10) {
      const t = l ? Math.min(1, s / l) : 0;
      spine.add(`${Math.floor((ax + (bx - ax) * t) / CELL)},${Math.floor((az + (bz - az) * t) / CELL)}`);
    }
    spine.add(`${Math.floor(bx / CELL)},${Math.floor(bz / CELL)}`);
  }
  const near = new Set(), r = Math.ceil(reach / CELL) + 1;
  for (const key of spine) {
    const [cx, cz] = key.split(',').map(Number);
    for (let dx = -r; dx <= r; dx++) for (let dz = -r; dz <= r; dz++) {
      // (the nearest points of the two cells within reach)
      const gx = Math.max(0, Math.abs(dx) - 1) * CELL, gz = Math.max(0, Math.abs(dz) - 1) * CELL;
      if (Math.hypot(gx, gz) <= reach) near.add(`${cx + dx},${cz + dz}`);
    }
  }
  return near;
}
const cellOf = (x, z) => `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`;
/** Whether a polyline passes through one of the cells (sampled every 10 m). */
function lineIn(cells, points) {
  for (let i = 0; i < points.length; i++) {
    const [x, z] = points[i];
    if (cells.has(cellOf(x, z))) return true;
    if (i) {
      const [ax, az] = points[i - 1], l = Math.hypot(x - ax, z - az);
      for (let s = 10; s < l; s += 10) if (cells.has(cellOf(ax + (x - ax) * s / l, az + (z - az) * s / l))) return true;
    }
  }
  return false;
}
/** Whether a 500 m tile's square holds one of the cells. */
function tileIn(cells, ix, iz) {
  for (let cx = ix * TILE / CELL; cx < (ix + 1) * TILE / CELL; cx++) for (let cz = iz * TILE / CELL; cz < (iz + 1) * TILE / CELL; cz++) if (cells.has(`${cx},${cz}`)) return true;
  return false;
}
/** A 0/1 mask as runs: the first value, then the length of each run. */
function runs(mask) {
  const out = [mask.length ? mask[0] : 0];
  let run = 0, value = out[0];
  for (const v of mask) { if (v === value) run++; else { out.push(run); value = v; run = 1; } }
  out.push(run);
  return out;
}
/** A footprint as whole centimetres, each corner after the first as the step from the one before;
 * or, for one the game has worked out finer than that, its corners as they are. */
function building(height, footprint) {
  const out = [height];
  let px = 0, pz = 0;
  for (const [i, [x, z]] of footprint.entries()) {
    const cx = Math.round(x * 100), cz = Math.round(z * 100);
    if (cx / 100 !== x || cz / 100 !== z) return { height, footprint };
    out.push(i ? cx - px : cx, i ? cz - pz : cz);
    px = cx; pz = cz;
  }
  return out;
}

export async function exportMap() {
  const read = (file) => readFileSync(new URL(`public/tiles/sf/${file}`, root));
  const loaded = await loadWorld(async (url) => new Response(read(url.split('/').at(-1))));
  const { world, roads, boundary, districts } = loaded;
  const slice = JSON.parse(readFileSync(SLICE_FILE('embarcadero'), 'utf8'));
  const near = cellsNear(slice.roads.edges, MAP_REACH_M), wide = cellsNear(slice.roads.edges, MAP_ROAD_REACH_M);
  // (a building two tiles list is the first's: MapAtlas skips it in the second; so a tile is kept
  // when its square comes near the streets or it is the first to list a building near them)
  const seen = new Set(), first = new Map();
  for (const tile of world.tiles) {
    const mine = [];
    for (const b of tile.buildings) {
      if (seen.has(b.id)) continue;
      seen.add(b.id);
      if (b.footprint.some(([x, z]) => near.has(cellOf(x, z)))) mine.push(b);
    }
    first.set(tile, mine);
  }
  const tiles = [];
  let buildingCount = 0;
  for (const tile of world.tiles) {
    const mine = first.get(tile);
    if (!mine.length && !tileIn(near, tile.ix, tile.iz)) continue;
    const g = tile.ground;
    // (map-atlas.ts: shaded 2 over 45 m tall, 1 over 15 m, else 0)
    const buildings = mine.map((b) => building(b.topY - b.baseY, b.footprint));
    buildingCount += buildings.length;
    tiles.push({
      id: tile.tileId, ix: tile.ix, iz: tile.iz,
      ground: g && g.nx > 1 && g.nz > 1 ? { x0: g.x0, z0: g.z0, cellSizeM: g.cellSizeM, nx: g.nx, nz: g.nz, water: g.water ? runs(Array.from(g.water)) : null } : null,
      buildings,
    });
  }
  const streets = roads.edges.filter((e) => e.points.length >= 2 && lineIn(wide, e.points))
    .map((e) => ({ name: e.name ?? '', kind: e.kind, ...(e.widthM != null ? { widthM: e.widthM } : {}), lanes: e.lanes, points: e.points.flat() }));
  const shore = (boundary?.shore ?? []).filter((s) => lineIn(wide, s.points)).map((s) => ({ closed: Boolean(s.closed), points: s.points.flat() }));
  const parks = (districts?.districts ?? []).filter((d) => PARK_NAMES.has(d.name) && (d.polygons ?? []).some((rings) => rings[0] && lineIn(wide, rings[0])))
    .map((d) => ({ name: d.name, polygons: d.polygons }));
  return {
    format: MAP_FORMAT, formatVersion: MAP_FORMAT_VERSION,
    source: 'waterfront/street-map.js createStreetMap over src/ui/map-atlas.ts MapAtlas: loadWorld world.tiles (ground, buildings), roads.json, boundary.json shore, districts.json parks',
    slice: slice.sliceVersion ?? null,
    reach: { buildings: MAP_REACH_M, streets: MAP_ROAD_REACH_M },
    building: ['height (topY - baseY, m)', 'x cm', 'z cm', 'then each corner as the step from the one before (cm); or { height, footprint } as it is'],
    tiles, streets, shore, parks,
    counts: { tiles: tiles.length, buildings: buildingCount, streets: streets.length, shore: shore.length, parks: parks.length },
  };
}

export const serializeMap = (record) => JSON.stringify(record) + '\n';

/** The record as committed, or null. */
export function readMap() {
  return existsSync(MAP_FILE) ? JSON.parse(readFileSync(MAP_FILE, 'utf8')) : null;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const text = serializeMap(await exportMap());
  if (process.argv.includes('--check')) {
    if (!existsSync(MAP_FILE) || readFileSync(MAP_FILE, 'utf8') !== text) { console.error('the street map is stale: run node visionos/tools/export-map.mjs'); process.exit(1); }
    console.log('street map up to date');
  } else {
    writeFileSync(MAP_FILE, text);
    const r = JSON.parse(text);
    console.log(`wrote ${fileURLToPath(MAP_FILE)} (${(text.length / 1e6).toFixed(2)} MB): ${JSON.stringify(r.counts)}`);
  }
}
