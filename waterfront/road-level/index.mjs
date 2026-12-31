// The level streets (surface.mjs) in the game: a tile's ground in, the same tile with its streets laid out.
import { tileWith } from '../../src/sim/pack.ts';
import { heightOnField } from '../../src/sim/world.ts';
import { telegraphSource } from '../city-surfaces/telegraph.mjs';
import { benchSource } from '../city-surfaces/road-bench.mjs';
import { gradedSource } from '../marine-drive/index.mjs';
import { somaSource } from '../soma-streets/grade.mjs';
import { bryantShare, bryantSource } from '../bay-bridge/bryant-grade.mjs';
import { unpackStations, unpackStationsSteps } from './pack.mjs';
import { LEVEL_M, indexStations, indexStationsSteps, levelHeights, onLattice, shares } from './surface.mjs';
import { STATIONS } from './stations.mjs';
import { gradeHighway, gradesTile } from '../highway/index.mjs';

let index = null;
const tiles = () => index ??= indexStations(unpackStations(STATIONS));
/** The streets by tile, in steps (air-perf/steps.mjs), before the first tile asks for them: the start menu is never held for long. */
export function* readStreetsSteps() {
  if (index) return;
  const read = yield* indexStationsSteps(yield* unpackStationsSteps(STATIONS));
  index ??= read;
}
/** For the bake: the world as it is without them (''), or with others. */
export const useStations = text => { index = indexStations(unpackStations(text)); };
const sources = new WeakMap();
/** {original, changed, base, from}: the shipped ground under a levelled field, and its 10 m cells that moved. */
export const levelSource = field => sources.get(field);
/** A tile's ground made anew from a level one (`{ ...ground, water }`) is level still: without this a race course would grade it as surveyed ground. */
export function stillLevel(before, after) {
  if (before?.ground !== after?.ground && sources.has(before?.ground) && !sources.has(after?.ground)) sources.set(after.ground, sources.get(before.ground));
  return after;
}
export const isLevelled = id => tiles().has(id) || gradesTile(id);
export const tileIdAt = (x, z) => 't' + Math.floor(x / 500) + '_' + Math.floor(z / 500);
export const stats = { laid: 0, again: 0, ms: 0, rested: 0 };

/** The ground as shipped, under the grades of single places (the drawn mesh was made on it). */
export function shippedGround(ground) {
  for (let g = ground; ;) {
    const next = [benchSource, telegraphSource, gradedSource, somaSource, bryantSource].map(f => f(g)?.original).find(o => o && o !== g);
    if (!next) return g;
    g = next;
  }
}

// --- one laid ground for the drawn and the driven world ---
// Both lay the same tiles. What the streets make of a tile's ground is worked out when one of them asks for it, and both read
// the same lists. Who writes into a height gets a list of his own first (setHeight in src/sim/world.ts: a race course grades the
// driven ground further). restLevels lets go the lists that nobody asked for since its last call: they are 210 KB a tile, a long
// drive passes all 204 tiles, and laying one again takes 3 ms on a slow computer.
const levels = new WeakMap(); // stations -> Map: keyOf the ground below -> { heights, sizes, share, asked }, the lists null while nobody needs them
const held = new Set();       // those that have their lists
const number = new Float64Array(1), bits = new Uint32Array(number.buffer);
/** Two grounds with the same numbers at the same place have the same key: the two worlds hold different objects. */
function keyOf(ground) {
  const { heights } = ground;
  let a = 0x811c9dc5, b = heights.length;
  for (let j = 0; j < heights.length; j++) {
    number[0] = heights[j];
    a = Math.imul(Math.imul(a ^ bits[0], 0x01000193) ^ bits[1], 0x01000193);
    b = Math.imul(b, 0x5bd1e995) + (bits[0] ^ Math.imul(bits[1], 0x9e3779b1)) | 0;
  }
  return ground.x0 + ',' + ground.z0 + ',' + a + ',' + b;
}

/** What the streets make of a field's ground, worked out now if nobody has it. */
function levelOf(field) {
  let { level } = field;
  const source = sources.get(field);
  if (!level) {
    const key = keyOf(source.from), known = levels.get(source.streets) ?? new Map();
    levels.set(source.streets, known);
    level = field.level = known.get(key);
    if (level?.heights) stats.again++;
    else if (!level) known.set(key, level = field.level = { heights: null, sizes: null, share: null, asked: true });
  }
  if (!level.heights) {
    const t = performance.now();
    Object.assign(level, lay(field, source));
    held.add(level);
    stats.laid++; stats.ms += performance.now() - t;
  }
  level.asked = true;
  return level;
}
/** How much of each height a level street decides (surface.mjs levelHeights), or null on a ground that has a finer lattice of its own. It does not lay the tile: a race
 * course asks this first, and most courses run on streets that are level from end to end. */
export function levelShare(field) {
  if (field.level?.heights) return levelOf(field).share;
  if (field.cellSizeM < LEVEL_M) return null;
  if (!shared.has(field)) { const { id, streets } = sources.get(field); shared.set(field, shares(streets.of(id) ?? [], field.x0 / 500, field.z0 / 500)); }
  return shared.get(field);
}
const shared = new Map(); // (field -> its share, asked before it was laid; restLevels lets go all of them)

function lay({ x0, z0, nx: n, cellSizeM: M }, { id, streets, from: ground }) {
  const { heights, sizes, share } = levelHeights(streets.of(id) ?? [], x0 / 500, z0 / 500, ground);
  if (M < LEVEL_M) {
    // (bay-bridge/bryant-grade.mjs has two streets and the wall between them on a finer lattice: it keeps them, and
    // the change is laid over the rest)
    const at = 500 / LEVEL_M + 1, x = i => x0 + i * LEVEL_M, z = k => z0 + k * LEVEL_M;
    const change = { x0, z0, cellSizeM: LEVEL_M, nx: at, nz: at, heights: heights.map((h, j) => h - heightOnField(ground, x(j % at), z(Math.floor(j / at)))) };
    // (on its edge it follows the lattice, which the next tile has: between two of those points the finer ones would stand off it)
    const laid = { ...change, heights }, last = n - 1;
    return { heights: Array.from(ground.heights, (h, j) => {
      const i = j % n, k = Math.floor(j / n), px = x0 + i * M, pz = z0 + k * M, own = bryantShare(px, pz);
      if (i === 0 || k === 0 || i === last || k === last) return h + (1 - own) * (heightOnField(laid, px, pz) - h);
      return h + (1 - own) * heightOnField(change, px, pz);
    }), sizes: null, share: null };
  }
  keepSmallNodes(gradeHighway(id, heights, x0, z0, n, M), n, sizes); // (cut and fill beside the highway)
  return { heights, sizes, share }; // (sizes: surface.mjs flatten, how large the drawn triangles may be)
}

// (one pair of functions for all fields, so that the engine sees one kind of object: cars, wheels and people ask for the height
// of the ground some thousand times a frame, and own functions made each question twice as slow)
const slots = {
  heights: {
    enumerable: true, configurable: true,
    get() {
      if (this.own === null) {
        if (this.changes === null) {
          const { level } = this;
          if (level === null || level.heights === null) return levelOf(this).heights;
          level.asked = true;
          return level.heights;
        }
        writeAgain(this);
      }
      this.asked = true;
      return this.own;
    },
    set(heights) { this.own = heights; this.changes = null; },
  },
  sizes: { enumerable: true, configurable: true, get() { return this.ownSizes ?? levelOf(this).sizes; }, set(sizes) { this.ownSizes = sizes; } },
};

const written = new Set(); // fields with a list of their own that restLevels may let go
function ownHeights() {
  // (a copy, { ...field }: it took the shared list along. It may be in `sources` as well, stillLevel, so ask the copy itself: only a field of levelTile has `own`)
  if (!Object.hasOwn(this, 'own')) { this.ownHeights = undefined; this.heights = this.heights.slice(); return; }
  if (this.own !== null) return;
  if (this.changes === null) { this.own = levelOf(this).heights.slice(); written.add(this); } else writeAgain(this);
  this.asked = true;
}
/** The list of a field that was written into and then let go: the laid ground, and the changes on it. */
function writeAgain(field) {
  const { at, to } = field.changes, own = levelOf(field).heights.slice();
  for (let i = 0; i < at.length; i++) own[at[i]] = to[i];
  field.own = own;
  field.changes = null;
  written.add(field);
}
/** Only what was written into a field stays: which heights, and their numbers. */
function keepChanges(field) {
  const { heights } = levelOf(field), { own } = field, at = [];
  for (let j = 0; j < own.length; j++) if (own[j] !== heights[j]) at.push(j);
  field.changes = { at: Uint32Array.from(at), to: Float64Array.from(at, j => own[j]) };
  field.own = null;
  written.delete(field);
}

/** Lets go the lists that nobody asked for since the last call, and tells how many. (`most`: so many written ones a call; one whose laid ground is gone already counts for all of them.) */
export function restLevels(most = 3) {
  const before = stats.rested;
  shared.clear();
  let left = most;
  for (const field of written) {
    const { level } = field;
    if (field.asked) field.asked = false;
    else if (left > 0) { left -= level.heights ? 1 : most; keepChanges(field); stats.rested++; }
    else level.asked = true; // (its turn comes: then the laid list is still there)
  }
  for (const level of held) {
    if (level.asked) level.asked = false;
    else { level.heights = level.sizes = level.share = null; held.delete(level); stats.rested++; }
  }
  return stats.rested - before;
}

/**
 * The tile on a 2.5 m lattice with its streets level. The heights are worked out when they are first
 * asked for: the driven world holds every tile of the city, and a game sees a few of them. `shipped`:
 * the ground the drawn mesh was made on, when that is not the tile's own.
 */
export function levelTile(tile, shipped = null) {
  const ground = tile?.ground, streets = tiles();
  if (!ground || !isLevelled(tile.tileId) || sources.has(ground)) return tile;
  const original = shippedGround(shipped ?? ground), M = Math.min(LEVEL_M, ground.cellSizeM);
  const n = 500 / M + 1, step = ground.cellSizeM / M;
  const field = { x0: ground.x0, z0: ground.z0, cellSizeM: M, nx: n, nz: n, ownHeights };
  for (const [name, value] of [['level', null], ['own', null], ['changes', null], ['asked', false], ['ownSizes', null]]) Object.defineProperty(field, name, { value, writable: true });
  Object.defineProperty(field, 'heights', slots.heights);
  Object.defineProperty(field, 'sizes', slots.sizes);
  // (base: the original's heights on this lattice)
  const source = { original, from: ground, streets, id: tile.tileId, get base() { return onLattice(original, field); } };
  // The shore stays where the survey's own cells have it: a sample between two cells is water if either is, and
  // surveyedWater says where such a sample's surroundings are land.
  const cell = (v, v0, most) => Math.min(most - 1, Math.max(0, Math.floor((v - v0) / ground.cellSizeM + .5)));
  if (ground.water) {
    lazy(field, 'water', () => {
      const out = new Uint8Array(n * n), wet = (i, k) => ground.water[k * ground.nx + i] === 1, most = ground.nx - 1;
      const lo = i => Math.min(most, Math.ceil(i / step - .5)), hi = i => Math.min(most, Math.floor(i / step + .5));
      for (let k = 0; k < n; k++) for (let i = 0; i < n; i++) out[k * n + i] = wet(lo(i), lo(k)) || wet(hi(i), lo(k)) || wet(lo(i), hi(k)) || wet(hi(i), hi(k)) ? 1 : 0;
      return out;
    });
    field.neverSea = !ground.surveyedWater;
    field.surveyedWater = (x, z) => ground.surveyedWater?.(x, z) ?? (ground.water[cell(z, ground.z0, ground.nz) * ground.nx + cell(x, ground.x0, ground.nx)] === 1 ? null : false);
  } else if (ground.surveyedWater) field.surveyedWater = ground.surveyedWater;
  lazy(source, 'changed', () => {
    const changed = new Set(), cells = original.nx - 1, per = original.cellSizeM / M, h = field.heights, { base } = source;
    for (let k = 0; k < n; k++) for (let i = 0; i < n; i++) {
      if (Math.abs(h[k * n + i] - base[k * n + i]) < .002) continue;
      for (const a of [Math.ceil(i / per) - 1, Math.floor(i / per)]) for (const b of [Math.ceil(k / per) - 1, Math.floor(k / per)]) if (a >= 0 && b >= 0 && a < cells && b < cells) changed.add(b * cells + a);
    }
    return changed;
  });
  sources.set(field, source);
  return tileWith(tile, { ground: field });
}

/** (true when this was the field's first time, which lays its ground.) Small triangles wherever a later grade (`more(x, z, h)`: a race course, the wharf) moves the surface again. */
export function keepSmallWhere(field, more) {
  if (!sources.has(field) || field.checked) return false;
  Object.defineProperty(field, 'checked', { value: true });
  const { heights, nx, x0, z0 } = field;
  if (!field.sizes) return true;
  const sizes = field.sizes = field.sizes.slice(); // (its own from now on: the driven world has the others)
  const authored = new Float64Array(nx * nx), nodes = new Uint8Array(nx * nx);
  for (let j = 0; j < nodes.length; j++) {
    const h = heights[j], y = authored[j] = more(x0 + j % nx * LEVEL_M, z0 + Math.floor(j / nx) * LEVEL_M, h);
    if (Math.abs(y - h) >= 1e-4) nodes[j] = 1;
  }
  Object.defineProperty(field, 'authored', { value: { by: more, heights: authored }, writable: true }); // (city/terrain.js conformField needs them next, and then lets them go)
  keepSmallNodes(nodes, nx, sizes);
  return true;
}

/** The cells that touch a marked node of the lattice get the smallest triangles. */
function keepSmallNodes(nodes, nx, sizes) {
  if (!nodes) return;
  const half = (nx - 1) / 2, moved = new Uint8Array(half * half);
  for (let k = 0; k < nx; k++) for (let i = 0; i < nx; i++) {
    if (!nodes[k * nx + i]) continue;
    for (const a of [(i - 1) >> 1, i >> 1]) for (const b of [(k - 1) >> 1, k >> 1]) if (a >= 0 && b >= 0 && a < half && b < half) moved[b * half + a] = 1;
  }
  for (let c = 0; c < moved.length; c++) if (moved[c]) {
    const i = c % half, k = Math.floor(c / half);
    if (sizes[c] === 4) for (const [a, b] of [[0, 0], [1, 0], [0, 1], [1, 1]]) sizes[((k & ~1) + b) * half + (i & ~1) + a] = 1;
    else sizes[c] = 1;
  }
}

// (every field gets its late values through the same two functions, so that the engine sees one kind of object: cars, wheels and
// people ask for the height of the ground some thousand times a frame, and own functions made each question twice as slow)
const late = {};
function lazy(object, name, make) {
  const slot = '_' + name, { get, set } = late[name] ??= {
    get() { const value = this[slot](); Object.defineProperty(this, name, { value, writable: true, enumerable: true, configurable: true }); return value; },
    set(value) { Object.defineProperty(this, name, { value, writable: true, enumerable: true, configurable: true }); },
  };
  Object.defineProperty(object, slot, { value: make, writable: true });
  Object.defineProperty(object, name, { get, set, enumerable: true, configurable: true });
}
