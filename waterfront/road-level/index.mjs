// The level streets (surface.mjs) in the game: a tile's ground in, the same tile with its streets laid out.
import { tileWith } from '../../src/sim/pack.ts';
import { heightOnField } from '../../src/sim/world.ts';
import { telegraphSource } from '../city-surfaces/telegraph.mjs';
import { benchSource } from '../city-surfaces/road-bench.mjs';
import { gradedSource } from '../marine-drive/index.mjs';
import { somaSource } from '../soma-streets/grade.mjs';
import { bryantShare, bryantSource } from '../bay-bridge/bryant-grade.mjs';
import { eachStreet } from './pack.mjs';
import { LEVEL_M, indexStations, levelHeights } from './surface.mjs';
import { STATIONS } from './stations.mjs';
import { gradeHighway, gradesTile } from '../highway/index.mjs';

let index = null;
const tiles = () => index ??= indexStations(eachStreet(STATIONS));
/** For the bake: the world as it is without them (''), or with others. */
export const useStations = text => { index = indexStations(text ? eachStreet(text) : []); };
const sources = new WeakMap();
/** {original, changed}: the shipped ground under a levelled field, and its 10 m cells that moved. */
export const levelSource = field => sources.get(field);
/** A tile's ground made anew from a level one (`{ ...ground, water }`) is level still: without this a race course would grade it as surveyed ground. */
export function stillLevel(before, after) {
  if (before?.ground !== after?.ground && sources.has(before?.ground) && !sources.has(after?.ground)) sources.set(after.ground, sources.get(before.ground));
  return after;
}
export const isLevelled = id => tiles().has(id) || gradesTile(id);
export const tileIdAt = (x, z) => 't' + Math.floor(x / 500) + '_' + Math.floor(z / 500);
export const stats = { laid: 0, again: 0, ms: 0 };

/** The ground as shipped, under the grades of single places (the drawn mesh was made on it). */
export function shippedGround(ground) {
  for (let g = ground; ;) {
    const next = [benchSource, telegraphSource, gradedSource, somaSource, bryantSource].map(f => f(g)?.original).find(o => o && o !== g);
    if (!next) return g;
    g = next;
  }
}

// The drawn and the driven world lay the same tiles, one soon after the other: the second takes the heights of the first
// (its own copy: a race course grades the driven ground further). Only for the same streets on the same ground.
const LAID = 40, laid = new Map(), laidKey = ground => ground.x0 + ',' + ground.z0;
function laidBefore(list, ground) {
  const one = laid.get(laidKey(ground)), old = one?.ground;
  if (!one || one.list !== list || old.nx !== ground.nx || old.cellSizeM !== ground.cellSizeM) return null;
  for (let j = 0; j < one.from.length; j++) if (one.from[j] !== ground.heights[j]) return null;
  return one;
}
function keepLaid(list, ground, heights, sizes, share) {
  let old = null;
  if (laid.size >= LAID) { const first = laid.keys().next().value; old = laid.get(first); laid.delete(first); }
  // (the oldest one's tables are used again: nobody else holds them)
  const copy = (of, into) => { if (into?.length !== of.length || into.constructor !== of.constructor) return of.slice(); into.set(of); return into; };
  laid.set(laidKey(ground), { list, ground: { nx: ground.nx, cellSizeM: ground.cellSizeM }, from: Array.isArray(ground.heights) ? ground.heights.slice() : copy(ground.heights, old?.from), heights: copy(heights, old?.heights), sizes: copy(sizes, old?.sizes), share });
}

/**
 * The tile on a 2.5 m lattice with its streets level. The heights are worked out when they are first
 * asked for: the driven world holds every tile of the city, and a game sees a few of them. `shipped`:
 * the ground the drawn mesh was made on, when that is not the tile's own.
 */
export function levelTile(tile, shipped = null) {
  const ground = tile?.ground, list = ground && (tiles().get(tile.tileId) ?? (gradesTile(tile.tileId) ? [] : null));
  if (!list || sources.has(ground)) return tile;
  // (bay-bridge/bryant-grade.mjs has two streets and the wall between them on a finer lattice: it keeps them, and
  // the change is laid over the rest)
  const original = shippedGround(shipped ?? ground), M = Math.min(LEVEL_M, ground.cellSizeM), fine = M < LEVEL_M;
  const n = 500 / M + 1, step = ground.cellSizeM / M;
  const field = { x0: ground.x0, z0: ground.z0, cellSizeM: M, nx: n, nz: n, sizes: null };
  // (base: the original's heights on this lattice, once `changed` was asked for; share: surface.mjs levelHeights, once the heights were)
  const source = { original, base: null, share: null, from: ground };
  lazy(field, 'heights', () => {
    const t = performance.now(), known = !fine && laidBefore(list, ground);
    if (known) {
      field.sizes = known.sizes.slice();
      source.share = known.share;
      stats.again++;
      return known.heights.slice();
    }
    const { heights, sizes, share } = levelHeights(list, ground.x0 / 500, ground.z0 / 500, (x, z) => heightOnField(ground, x, z));
    if (fine) {
      const at = 500 / LEVEL_M + 1, x = i => ground.x0 + i * LEVEL_M, z = k => ground.z0 + k * LEVEL_M;
      const change = { x0: ground.x0, z0: ground.z0, cellSizeM: LEVEL_M, nx: at, nz: at, heights: heights.map((h, j) => h - heightOnField(ground, x(j % at), z(Math.floor(j / at)))) };
      // (on its edge it follows the lattice, which the next tile has: between two of those points the finer ones would stand off it)
      const laid = { ...change, heights }, last = n - 1;
      return Array.from(ground.heights, (h, j) => {
        const i = j % n, k = Math.floor(j / n), px = ground.x0 + i * M, pz = ground.z0 + k * M, own = bryantShare(px, pz);
        if (i === 0 || k === 0 || i === last || k === last) return h + (1 - own) * (heightOnField(laid, px, pz) - h);
        return h + (1 - own) * heightOnField(change, px, pz);
      });
    }
    keepSmallNodes(gradeHighway(tile.tileId, heights, ground.x0, ground.z0, n, M), n, sizes); // (cut and fill beside the highway)
    source.share = share;
    field.sizes = sizes; // (surface.mjs flatten: how large the drawn triangles may be)
    keepLaid(list, ground, heights, sizes, share);
    stats.laid++; stats.ms += performance.now() - t;
    return heights;
  });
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
    const changed = new Set(), cells = original.nx - 1, per = original.cellSizeM / M, h = field.heights, base = source.base = new Float64Array(n * n);
    for (let k = 0; k < n; k++) for (let i = 0; i < n; i++) {
      if (Math.abs(h[k * n + i] - (base[k * n + i] = heightOnField(original, field.x0 + i * M, field.z0 + k * M))) < .002) continue;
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
  const { heights, sizes, nx, x0, z0 } = field;
  if (!sizes) return true;
  const authored = new Float64Array(nx * nx), nodes = new Uint8Array(nx * nx);
  for (let j = 0; j < nodes.length; j++) {
    const h = heights[j], y = authored[j] = more(x0 + j % nx * LEVEL_M, z0 + Math.floor(j / nx) * LEVEL_M, h);
    if (Math.abs(y - h) >= 1e-4) nodes[j] = 1;
  }
  Object.defineProperty(field, 'authored', { value: { by: more, heights: authored }, writable: true }); // (city/terrain.js conformField needs them next)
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
