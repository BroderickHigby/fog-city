// The streets of the city cut into their straight pieces, as numbers. Many parts of the game ask which street is near a point, and each of
// them had its own list of 33,000 small objects for it. They share these numbers now, and each has only its own squares of the ground.
// (One set of numbers for each list of streets: the curbs' list has 18 streets of its own, presidio-frontages/site.mjs curbRoads, and so a second one.)
import { numberGrid } from '../src/sim/number-grid.ts';

const kept = new WeakMap();
/** Piece k runs from (ax[k], az[k]) to (bx[k], bz[k]), and its street is edges[edge[k]]: the streets in their order, each from its first point to its last. */
export function streetPieces(edges) {
  let pieces = kept.get(edges);
  if (pieces) return pieces;
  let count = 0;
  for (const e of edges) if (Array.isArray(e?.points)) count += Math.max(0, e.points.length - 1);
  const [ax, az, bx, bz] = Array.from({ length: 4 }, () => new Float64Array(count));
  const edge = edges.length > 65536 ? new Uint32Array(count) : new Uint16Array(count);
  let k = 0;
  edges.forEach((e, i) => {
    if (Array.isArray(e?.points)) for (let n = 1; n < e.points.length; n++, k++) {
      [ax[k], az[k]] = e.points[n - 1]; [bx[k], bz[k]] = e.points[n]; edge[k] = i;
    }
  });
  kept.set(edges, pieces = { count, edge, ax, az, bx, bz });
  return pieces;
}

/** The pieces by squares of `cell` m. `reach(edge, number)`: how far to each side of its middle line this list has a street (m), or null when it leaves the street out. */
export function streetGrid(edges, cell, reach) {
  const pieces = streetPieces(edges), { edge, ax, az, bx, bz } = pieces, far = new Float64Array(edges.length);
  edges.forEach((e, i) => { far[i] = reach(e, i) ?? NaN; });
  const grid = numberGrid(pieces.count, cell, (k, box) => {
    const r = far[edge[k]];
    box[0] = Math.min(ax[k], bx[k]) - r; box[1] = Math.min(az[k], bz[k]) - r;
    box[2] = Math.max(ax[k], bx[k]) + r; box[3] = Math.max(az[k], bz[k]) + r;
  });
  return { pieces, grid };
}

class StreetTable {
  constructor(edges) {
    this.edges = edges;
    this.numbers = new Map();
    edges.forEach((e, i) => this.numbers.set(e.id, i));
  }
  get(id) { const n = this.numbers.get(id); return n === undefined ? undefined : this.edges[n]; }
  has(id) { return this.numbers.has(id); }
  /** Its place in the list of the streets. */
  number(id) { return this.numbers.get(id); }
}
const tables = new WeakMap();
/** The streets by their id, one table for everybody who asks (each `new Map` of all the streets takes half a megabyte of the page). */
export function streetsById(edges) {
  let table = tables.get(edges);
  if (!table) tables.set(edges, table = new StreetTable(edges));
  return table;
}
