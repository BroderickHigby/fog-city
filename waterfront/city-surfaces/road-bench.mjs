// Streets on a hillside, with the ground under them level across the lanes.
//
// The surveyed ground is a 10 m lattice. Where a street is cut into a steep hill the lattice has
// samples on the bluff and samples on the street, and its triangles carry the bluff straight over
// the inner lanes: on Point Lobos Avenue below the Cliff House the road stood up in folded sheets,
// 6 m over 9 m. bake-road-bench.mjs lays each listed street on its own profile on a 2.5 m lattice,
// level across the lanes and the sidewalks, and meets the hill with a bank behind them.
// road-bench.json holds the corrections in centimetres, so both the driven and the drawn ground
// add the same numbers to the shipped survey.
import table from './road-bench.json' with { type: 'json' };
import { heightOnField } from '../../src/sim/world.ts';
import { tileWith } from '../../src/sim/pack.ts';
import { refineStreetFieldSteps } from '../marine-drive/field.mjs';
import { runSteps } from '../air-perf/steps.mjs';
import { flatten } from '../road-level/surface.mjs';

export const BENCH_M = 2.5;
const NODES = 201; // 500 m / 2.5 m + 1
const sources = new WeakMap(), fields = new Map();
export const benchSource = field => sources.get(field);

// Each run is [first lattice node, cm, cm, ...] along a row of the tile.
function correction(id) {
  if (!table[id]) return null;
  if (!fields.has(id)) {
    const [tx, tz] = id.slice(1).split('_').map(Number);
    const heights = new Float32Array(NODES * NODES);
    for (const [first, ...run] of table[id]) run.forEach((cm, i) => { heights[first + i] = cm / 100; });
    fields.set(id, { x0: tx * 500, z0: tz * 500, nx: NODES, nz: NODES, cellSizeM: BENCH_M, heights });
  }
  return fields.get(id);
}

/** Metres the correction adds to the surveyed ground at (x, z). */
export function benchDelta(x, z) {
  const field = correction('t' + Math.floor(x / 500) + '_' + Math.floor(z / 500));
  return field ? heightOnField(field, x, z) : 0;
}

/** The surveyed height under each node of the correction's lattice. */
function surveyed(ground, field) {
  const base = new Float32Array(field.heights.length);
  for (let j = 0; j < base.length; j++) base[j] = heightOnField(ground, field.x0 + j % NODES * BENCH_M, field.z0 + Math.floor(j / NODES) * BENCH_M);
  return base;
}

/** One tile with its corrected ground; the same object where there is nothing to correct. */
export function gradeBenchTile(tile) { return runSteps(benchTile(tile)); }
/** The steps in which a tile is corrected (air-perf/steps.mjs), or the tile itself. */
export const benchTile = (tile) => (!tile?.ground || !table[tile.tileId] || sources.has(tile.ground) ? tile : tileSteps(tile));
function* tileSteps(tile) {
  const ground = tile.ground, delta = correction(tile.tileId);
  // (a tile that already has a finer lattice keeps it, when the correction fits on it)
  const spacing = Math.min(BENCH_M, ground.cellSizeM);
  // (on the correction's own lattice each node has its number in the table)
  const { field, changed } = yield* refineStreetFieldSteps(ground, spacing === BENCH_M ? (x, z, base, i, k) => ({ y: base + delta.heights[k * NODES + i] })
    : (x, z, base) => ({ y: base + heightOnField(delta, x, z) }), spacing);
  // (as the level streets do, road-level/surface.mjs: what is flat enough lies on larger triangles, and what hardly
  // moved goes back to the survey, so the drawn ground has a third of the triangles)
  if (field.cellSizeM === BENCH_M && field.nx === NODES) {
    yield;
    const base = surveyed(ground, field);
    yield;
    field.sizes = flatten(field.heights, base);
  }
  sources.set(field, { original: ground, changed });
  return tileWith(tile, { ground: field });
}

/** Is this tile, or one beside it, corrected? (a neighbour's road ribbon can reach over the border) */
export function nearBench(ground) {
  if (!ground) return false;
  const tx = Math.round(ground.x0 / 500), tz = Math.round(ground.z0 / 500);
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) if (table['t' + (tx + i) + '_' + (tz + j)]) return true;
  return false;
}
