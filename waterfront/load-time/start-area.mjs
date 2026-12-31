// Start-area street pack. The build cuts the citywide FCWC v1 collider pack
// into two valid FCWC v1 packs: the whole city's ground with the buildings
// near the start, and the other buildings. The page builds a start world from
// the first and the full world from both.
// Every record is copied byte for byte, so the merged tiles are the same
// values decodeColliderPack gives for the citywide pack.
import { runSteps } from '../air-perf/steps.mjs';
import { tileWith } from '../../src/sim/pack.ts';
import { HouseCells } from '../../src/sim/house-cells.ts';

const TILE = 12, BUILDING = 20, ESCAPE = -32768;
const align4 = n => (n + 3) & ~3;

function parse(bytes) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (String.fromCharCode(...bytes.subarray(0, 4)) !== 'FCWC' || dv.getUint16(4, true) !== 1)
    throw Error('Expected an FCWC v1 pack');
  const header = dv.getUint16(6, true), tiles = dv.getUint32(8, true), buildings = dv.getUint32(12, true);
  const vertexBytes = dv.getUint32(16, true), side = dv.getUint16(20, true), samples = side * side;
  const waterBytes = (samples + 7) >> 3;
  const heights = align4(header + tiles * TILE);
  const water = align4(heights + tiles * samples * 2);
  const records = align4(water + tiles * waterBytes);
  const vertices = align4(records + buildings * BUILDING);
  if (vertices + vertexBytes !== bytes.length) throw Error('Inconsistent FCWC pack');
  return { dv, header, tiles, buildings, vertexBytes, samples, waterBytes, heights, water, records, vertices };
}

/** Byte offset of each building's vertex run in the vertex stream (length buildings + 1). */
function vertexRuns(bytes, p) {
  const runs = new Uint32Array(p.buildings + 1);
  let off = 0;
  for (let b = 0; b < p.buildings; b++) {
    runs[b] = off;
    const n = p.dv.getUint16(p.records + b * BUILDING + 6, true);
    for (let i = 1; i < n; i++) off += p.dv.getInt16(p.vertices + off, true) === ESCAPE ? 12 : 4;
  }
  runs[p.buildings] = off;
  if (off !== p.vertexBytes) throw Error('FCWC vertex stream does not match the building records');
  return runs;
}

/** The tile coordinates of a pack, in pack order. */
export function packTiles(bytes) {
  const p = parse(bytes);
  return Array.from({ length: p.tiles }, (_, t) => {
    const r = p.header + t * TILE;
    return { ix: p.dv.getInt16(r, true), iz: p.dv.getInt16(r + 2, true),
      first: p.dv.getUint32(r + 4, true), count: p.dv.getUint32(r + 8, true) };
  });
}

/**
 * Split a pack into [start, rest] FCWC v1 packs. keep(ix, iz) picks the tiles
 * whose buildings come first. The start pack has every tile's ground and water
 * (so every ground query is exact from the start) and the kept tiles'
 * buildings. The rest pack has the other tiles' buildings; its ground and
 * water are zero (they compress to almost nothing) and are not used.
 */
export function cutColliderPack(bytes, keep) {
  const p = parse(bytes), tiles = packTiles(bytes), runs = vertexRuns(bytes, p);
  const write = (list, withBuildings, withGround) => {
    const count = t => withBuildings(t) ? t.count : 0;
    const buildings = list.reduce((n, t) => n + count(t), 0);
    const vertexBytes = list.reduce((n, t) => n + (count(t) ? runs[t.first + t.count] - runs[t.first] : 0), 0);
    const heights = align4(p.header + list.length * TILE);
    const water = align4(heights + list.length * p.samples * 2);
    const records = align4(water + list.length * p.waterBytes);
    const vertices = align4(records + buildings * BUILDING);
    const out = new Uint8Array(vertices + vertexBytes), dv = new DataView(out.buffer);
    out.set(bytes.subarray(0, p.header));
    dv.setUint32(8, list.length, true);
    dv.setUint32(12, buildings, true);
    dv.setUint32(16, vertexBytes, true);
    let b = 0, v = 0;
    list.forEach((t, i) => {
      const old = tiles.indexOf(t), n = count(t);
      out.set(bytes.subarray(p.header + old * TILE, p.header + old * TILE + 4), p.header + i * TILE);
      dv.setUint32(p.header + i * TILE + 4, b, true);
      dv.setUint32(p.header + i * TILE + 8, n, true);
      if (withGround) {
        out.set(bytes.subarray(p.heights + old * p.samples * 2, p.heights + (old + 1) * p.samples * 2), heights + i * p.samples * 2);
        out.set(bytes.subarray(p.water + old * p.waterBytes, p.water + (old + 1) * p.waterBytes), water + i * p.waterBytes);
      }
      if (!n) return;
      out.set(bytes.subarray(p.records + t.first * BUILDING, p.records + (t.first + n) * BUILDING), records + b * BUILDING);
      const from = runs[t.first], to = runs[t.first + n];
      out.set(bytes.subarray(p.vertices + from, p.vertices + to), vertices + v);
      b += n; v += to - from;
    });
    return out;
  };
  const kept = t => keep(t.ix, t.iz);
  return [write(tiles, kept, true), write(tiles.filter(t => !kept(t)), () => true, false)];
}

/**
 * The citywide tiles from the opened (or decoded) start and rest packs: the
 * start pack's tiles (pack order, with ground) with the rest pack's buildings
 * where the start pack has none. Same values and key order as a pack of its
 * own gives, and the buildings stay packed (src/sim/pack.ts).
 */
export function mergeTiles(start, rest) {
  const others = new Map(rest.map(t => [t.tileId, t]));
  return start.map(t => others.has(t.tileId) ? tileWith(others.get(t.tileId), { ground: t.ground }) : t);
}

// The start area: the 500 m tiles whose buildings the default Ferry Building
// start reads before the full world arrives. It covers the opening course and
// the whole north route (Ferry Building to Crissy Field, x -8000 to 1500,
// z -2000 to 1000) with the Fisherman's Wharf and Marina sites and the blocks
// south of Market the ground cover tints around the start. Ground and water
// are citywide from the start.
export const START_AREA = Object.freeze({ ix0: -16, ix1: 2, iz0: -4, iz1: 1 });
export const inStartArea = (ix, iz, a = START_AREA) => ix >= a.ix0 && ix <= a.ix1 && iz >= a.iz0 && iz <= a.iz1;

// Tiles outside the start area whose building records the start itself reads,
// once, by id or from a tile (not through the world's cells): the models that
// stand in for a surveyed building, and the list of surveyed buildings the city
// hides. Without these records the start would build the city without Museum
// Parc, would plan Piers 26 and 28 without their sheds, and would leave the
// surveyed ballpark, bridge keeper's houses and Peace Pagoda under the models.
// The start-area spec compares these readers with the citywide world.
export const START_EXTRA_TILES = Object.freeze([
  't-1_2', // Museum Parc and the Third Street podium (soma-streets)
  't1_2', 't1_3', // Piers 26 and 28 (south-waterfront/sites.mjs)
  't0_3', 't0_4', // the ballpark and the Lefty O'Doul Bridge keeper's houses (ballpark, crossings)
  't-7_2', // the Peace Pagoda (district-landmarks)
]);
const extraTiles = new Set(START_EXTRA_TILES);
/** Does the start pack hold the buildings of this tile? The start area, and the tiles above. */
export const inStartPack = (ix, iz) => inStartArea(ix, iz) || extraTiles.has('t' + ix + '_' + iz);

/** Are the streets of a route there, with 60 m to both sides of it, between metres from and to? has(ix, iz): which tiles are (world.startArea.has). */
export function routeInStart(route, from = 0, to = route.length, has = inStartArea) {
  for (let s = Math.max(0, from - 200); s <= Math.min(route.length, to + 200); s += 20) {
    const p = route.at(s);
    for (const dx of [-60, 60]) for (const dz of [-60, 60]) if (!has(Math.floor((p.x + dx) / 500), Math.floor((p.z + dz) / 500))) return false;
  }
  return true;
}

const plain = value => value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype;

/** Entries moved between two pauses, and the size from which a map is moved in steps. */
const STEP_ENTRIES = 1500, LARGE_MAP = 3000;

/**
 * Give `target` the contents of `source` without new container objects: Maps
 * and arrays keep their identity and get the new entries, plain objects (the
 * walls) are adopted one level deeper, everything else (non-enumerable
 * course grades included) is copied by descriptor. Modules that hold the
 * world, its Maps or its tile list then see the full world. Keys that only
 * `target` has (props added after prepareWorld) stay.
 *
 * In steps, for a game that goes on meanwhile: the large maps (the building
 * cells and their boxes) come first, entry by entry and side by side, so a cell
 * always has its own boxes and no cell is missing between two steps. All the
 * rest follows in one go. (Cells that are made when somebody asks for them,
 * src/sim/house-cells.ts, have nothing to move: they turn in that last step too.)
 */
export function* adoptSteps(target, source, depth = 2) {
  const large = new Map();
  for (const key of Reflect.ownKeys(source)) {
    const s = Object.getOwnPropertyDescriptor(source, key).value, t = Object.getOwnPropertyDescriptor(target, key)?.value;
    if (t !== s && t instanceof Map && s instanceof Map && !(s instanceof HouseCells) && s.size > LARGE_MAP) large.set(key, [t, s, s.entries()]);
  }
  for (let n = 1, moved = large.size > 0; moved; n++) {
    moved = false;
    for (const [t, , entries] of large.values()) {
      const { done, value } = entries.next();
      if (done) continue;
      moved = true;
      t.delete(value[0]); // (so the entries end in the order of the source)
      t.set(value[0], value[1]);
    }
    if (n % STEP_ENTRIES === 0) yield;
  }
  // (what only the old map had now stands at its front)
  for (const [t, s] of large.values()) for (const k of t.keys()) { if (s.has(k)) break; t.delete(k); }
  for (const key of Reflect.ownKeys(source)) {
    if (large.has(key)) continue;
    const from = Object.getOwnPropertyDescriptor(source, key);
    const to = Object.getOwnPropertyDescriptor(target, key);
    const s = from.value, t = to?.value;
    if (to && 'value' in to && t !== s) {
      if (t instanceof HouseCells && s instanceof HouseCells) {
        t.become(s);
        continue;
      }
      if (t instanceof Map && s instanceof Map) {
        t.clear();
        for (const [k, v] of s) t.set(k, v);
        continue;
      }
      if (Array.isArray(t) && Array.isArray(s)) {
        t.length = 0;
        for (let i = 0; i < s.length; i++) t.push(s[i]);
        continue;
      }
      if (depth > 1 && plain(t) && plain(s)) {
        adopt(t, s, depth - 1);
        continue;
      }
    }
    Object.defineProperty(target, key, from);
  }
  return target;
}
/** The same in one go. */
export const adopt = (target, source, depth = 2) => runSteps(adoptSteps(target, source, depth));

const unkey = key => [Math.floor(key / 2097152) - 1048576, key % 2097152 - 1048576];

/**
 * Diagnosis (?startAreaAudit=1): record every lookup the start world gets
 * outside the start pack before the full world is in, with the calling code:
 * through the cells ('buildings', 'boxes') and straight from a far tile's
 * building list ('tile'). Each record: { what, x, z, stack, count }. (A question by id, housesIn in src/sim/pack.ts,
 * goes past both and is not noted: the repairs of the map ask that way, once, while the world is made.)
 * (Build with `minify: false` for readable names in the stacks.)
 */
export function auditStartWorld(world, has = inStartPack) {
  const misses = new Map();
  const far = (ix, iz) => !has(ix, iz);
  const note = (name, x, z) => {
    const stack = (Error().stack ?? '').split('\n').slice(3, 10).map(s => s.trim()).join(' < ');
    const id = name + ' ' + stack;
    const seen = misses.get(id);
    if (seen) seen.count++;
    else misses.set(id, { what: name, x, z, stack, count: 1 });
  };
  const watch = (name, map, size) => {
    if (!(map instanceof Map)) return;
    const get = map.get.bind(map);
    map.get = key => {
      if (world.startArea) {
        const [cx, cz] = unkey(key);
        if (far(Math.floor(cx * size / 500), Math.floor(cz * size / 500))) note(name, cx * size, cz * size);
      }
      return get(key);
    };
  };
  watch('buildings', world.cells, 50);
  watch('boxes', world.cellBoxes, 50);
  // Building lists read straight from a far tile, not through the cells: a reader here that looks for a far building
  // needs its tile in the start (START_EXTRA_TILES). (To watch them makes the houses of the far tiles, which stay packed without the diagnosis.)
  for (const tile of world.tiles ?? []) {
    if (!far(tile.ix, tile.iz)) continue;
    let list = tile.buildings;
    Object.defineProperty(tile, 'buildings', { configurable: true, enumerable: true,
      get() { if (world.startArea) note('tile', tile.ix * 500, tile.iz * 500); return list; },
      set(value) { list = value; } });
  }
  return () => [...misses.values()];
}

// Street tables (load-time/street-tables.mjs) split the same way: the records
// within TABLE_MARGIN_M of the start area come first, the others after the
// first frame.
export const TABLE_MARGIN_M = 100;
/** [table, list, bounds of a record [x0, z0, x1, z1] (null: the record is about nothing in the tables)] */
const TABLE_SPLITS = [
  ['street-markings.json', 'junctions', r => [r.x, r.z, r.x, r.z]],
  ['street-furniture.json', 'signals', r => [r.x, r.z, r.x, r.z]],
  ['street-furniture.json', 'stopSigns', r => [r.x, r.z, r.x, r.z]],
  ['street-trees.json', 'trees', r => [r[1], r[2], r[1], r[2]]],
  ['street-signs.json', 'corners', r => [r.x, r.z, r.x, r.z]],
  ['street-signs.json', 'curb', r => [r.x, r.z, r.x, r.z]],
  ['storefronts.json', 'storefronts', r => [r.x, r.z, r.x, r.z]],
  // (by shop: { <shop id>: { name } }, each with its shop)
  ['storefront-names.json', 'names', ([id], tables) => { const shop = shopsOf(tables).get(id); return shop ? [shop.x, shop.z, shop.x, shop.z] : null; }],
  ['hydrants.json', 'hydrants', r => [r.x, r.z, r.x, r.z]],
];
const shops = new WeakMap();
function shopsOf(tables) {
  const list = tables['storefronts.json']?.storefronts ?? [];
  if (!shops.has(list)) shops.set(list, new Map(list.map(shop => [shop.id, shop])));
  return shops.get(list);
}
// (lawns stay whole: 0.3 MB, and the grass layer and the driving surface index them citywide at start)
/** Does a record stand in the start area, or within TABLE_MARGIN_M of it? */
function nearStart(at, a = START_AREA, m = TABLE_MARGIN_M) {
  if (at === null) return false;
  const [x0, z0, x1, z1] = at;
  return x1 >= a.ix0 * 500 - m && x0 <= (a.ix1 + 1) * 500 + m && z1 >= a.iz0 * 500 - m && z0 <= (a.iz1 + 1) * 500 + m;
}
/** The same of the tiles that own(ix, iz) names. */
function nearTiles(at, own, m = TABLE_MARGIN_M) {
  if (at === null) return false;
  const [x0, z0, x1, z1] = at;
  for (let ix = Math.floor((x0 - m) / 500); ix <= Math.floor((x1 + m) / 500); ix++)
    for (let iz = Math.floor((z0 - m) / 500); iz <= Math.floor((z1 + m) / 500); iz++) if (own(ix, iz)) return true;
  return false;
}

/**
 * The records beside the start's that mine(bounds) names, as a part of the whole tables: { runs, records }. records[file][list] are its own;
 * runs[file][list] says where the start's records and its own stand in the whole list, both as run lengths that begin with a gap: [gap, run,
 * gap, run, ...]. So mergeTablesSteps puts each record in its place, whichever parts are there. (A list may be an object: its entries are the records.)
 */
function tablePart(tables, mine) {
  const part = { runs: {}, records: {} };
  for (const [file, list, bounds] of TABLE_SPLITS) {
    const whole = tables[file]?.[list], named = plain(whole);
    if (!named && !Array.isArray(whole)) continue;
    const runs = [[], []], ends = [0, 0], records = [];
    (named ? Object.entries(whole) : whole).forEach((item, i) => {
      const at = bounds(item, tables), own = nearStart(at) ? 0 : 1;
      if (own && !mine(at)) return;
      if (own) records.push(item);
      if (runs[own].length && ends[own] === i) runs[own][runs[own].length - 1]++; else runs[own].push(i - ends[own], 1);
      ends[own] = i + 1;
    });
    (part.runs[file] ??= {})[list] = runs;
    (part.records[file] ??= {})[list] = named ? Object.fromEntries(records) : records;
  }
  return part;
}

/** Split the parsed street tables ({ file: table }) into start tables (same shape, only the records near the start area) and the rest, a part. */
export function splitTables(tables) {
  const start = { ...tables };
  for (const [file, list, bounds] of TABLE_SPLITS) {
    const whole = tables[file]?.[list], named = plain(whole);
    if (!named && !Array.isArray(whole)) continue;
    const kept = (named ? Object.entries(whole) : whole).filter(item => nearStart(bounds(item, tables)));
    start[file] = { ...start[file], [list]: named ? Object.fromEntries(kept) : kept };
  }
  return { start, rest: tablePart(tables, () => true) };
}
/** The part with the records in the tiles that own(ix, iz) names, and near them: what a start outside the start area has beside the start tables. */
export const ownTables = (tables, own) => tablePart(tables, at => nearTiles(at, own));

/**
 * The start tables with the records of these parts in their places: with the rest the citywide tables again. (Of a record that two parts have, the later part's
 * stays.) In steps (../air-perf/steps.mjs), a list at a time: the rest comes while the player drives.
 */
export function* mergeTablesSteps(start, ...parts) {
  const out = { ...start };
  for (const [file, lists] of Object.entries(parts[0].runs)) {
    const table = { ...out[file] };
    for (const list of Object.keys(lists)) {
      const named = plain(table[list]), records = part => named ? Object.entries(part) : part;
      const all = [[lists[list][0], records(table[list])], ...parts.map(part => [part.runs[file][list][1], records(part.records[file][list])])];
      const items = new Array(Math.max(...all.map(([runs]) => runs.reduce((sum, run) => sum + run, 0))));
      for (const [runs, from] of all) {
        let at = 0, next = 0;
        runs.forEach((run, i) => { if (i % 2) for (const end = at + run; at < end; at++) items[at] = from[next++]; else at += run; });
        if (next !== from.length) throw Error('Street table ' + file + ' ' + list + ' does not match its part');
      }
      yield;
      const placed = items.filter(() => true); // (without the gaps: records that none of these parts has)
      table[list] = named ? Object.fromEntries(placed) : placed;
      yield;
    }
    out[file] = table;
  }
  return out;
}
