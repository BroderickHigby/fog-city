// The level streets (surface.mjs) in the game: a tile's ground in, the same tile with its streets laid out.
import { heightOnField } from '../../src/sim/world.ts';
import { telegraphSource } from '../city-surfaces/telegraph.mjs';
import { benchSource } from '../city-surfaces/road-bench.mjs';
import { unpackStreets } from './pack.mjs';
import { LEVEL_M, indexStations, levelHeights } from './surface.mjs';
import { STATIONS } from './stations.mjs';

let index = null;
const tiles = () => index ??= indexStations(unpackStreets(STATIONS));
/** For the bake: the world as it is without them (''), or with others. */
export const useStations = text => { index = indexStations(text ? unpackStreets(text) : []); };
const sources = new WeakMap();
/** {original, changed}: the shipped ground under a levelled field, and its 10 m cells that moved. */
export const levelSource = field => sources.get(field);
export const isLevelled = id => tiles().has(id);
export const tileIdAt = (x, z) => 't' + Math.floor(x / 500) + '_' + Math.floor(z / 500);
export const stats = { laid: 0, ms: 0 };

/**
 * The tile on a 2.5 m lattice with its streets level. The heights are worked out when they are first
 * asked for: the driven world holds every tile of the city, and a game sees a few of them. `shipped`:
 * the ground the drawn mesh was made on, when that is not the tile's own.
 */
export function levelTile(tile, shipped = null) {
  const ground = tile?.ground, list = ground && tiles().get(tile.tileId);
  if (!list || sources.has(ground) || !Number.isInteger(ground.cellSizeM / LEVEL_M)) return tile;
  const original = shipped ?? benchSource(ground)?.original ?? telegraphSource(ground)?.original ?? ground;
  const n = 500 / LEVEL_M + 1, step = ground.cellSizeM / LEVEL_M;
  const field = { x0: ground.x0, z0: ground.z0, cellSizeM: LEVEL_M, nx: n, nz: n, sizes: null };
  lazy(field, 'heights', () => {
    const t = performance.now();
    const { heights, sizes } = levelHeights(list, ground.x0 / 500, ground.z0 / 500, (x, z) => heightOnField(ground, x, z));
    field.sizes = sizes; // (surface.mjs flatten: how large the drawn triangles may be)
    stats.laid++; stats.ms += performance.now() - t;
    return heights;
  });
  if (ground.water) lazy(field, 'water', () => {
    const near = i => Math.min(ground.nx - 1, Math.floor(i / step + .5)), out = new Array(n * n);
    for (let k = 0; k < n; k++) for (let i = 0; i < n; i++) out[k * n + i] = ground.water[near(k) * ground.nx + near(i)];
    return out;
  });
  if (ground.surveyedWater) field.surveyedWater = ground.surveyedWater;
  const source = { original };
  lazy(source, 'changed', () => {
    const changed = new Set(), cells = original.nx - 1, per = original.cellSizeM / LEVEL_M, h = field.heights;
    for (let k = 0; k < n; k++) for (let i = 0; i < n; i++) {
      if (Math.abs(h[k * n + i] - heightOnField(original, field.x0 + i * LEVEL_M, field.z0 + k * LEVEL_M)) < .002) continue;
      for (const a of [Math.ceil(i / per) - 1, Math.floor(i / per)]) for (const b of [Math.ceil(k / per) - 1, Math.floor(k / per)]) if (a >= 0 && b >= 0 && a < cells && b < cells) changed.add(b * cells + a);
    }
    return changed;
  });
  sources.set(field, source);
  return { ...tile, ground: field };
}

/** Small triangles wherever a later grade (`more(x, z, h)`: a race course, the wharf) moves the surface again. */
export function keepSmallWhere(field, more) {
  if (!sources.has(field) || field.checked) return;
  Object.defineProperty(field, 'checked', { value: true });
  const { heights, sizes, nx, x0, z0 } = field, half = (nx - 1) / 2;
  const moved = new Uint8Array(half * half);
  for (let k = 0; k < nx; k++) for (let i = 0; i < nx; i++) {
    const h = heights[k * nx + i], y = more(x0 + i * LEVEL_M, z0 + k * LEVEL_M, h);
    if (Math.abs(y - h) < 1e-4) continue;
    for (const a of [(i - 1) >> 1, i >> 1]) for (const b of [(k - 1) >> 1, k >> 1]) if (a >= 0 && b >= 0 && a < half && b < half) moved[b * half + a] = 1;
  }
  for (let c = 0; c < moved.length; c++) if (moved[c]) {
    const i = c % half, k = Math.floor(c / half);
    if (sizes[c] === 4) for (const [a, b] of [[0, 0], [1, 0], [0, 1], [1, 1]]) sizes[((k & ~1) + b) * half + (i & ~1) + a] = 1;
    else sizes[c] = 1;
  }
}

function lazy(object, name, make) {
  Object.defineProperty(object, name, { configurable: true, enumerable: true, get() {
    const value = make();
    Object.defineProperty(object, name, { value, configurable: true, enumerable: true, writable: true });
    return value;
  } });
}
