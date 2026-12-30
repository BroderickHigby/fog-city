// Which things stand in which square of the ground, as numbers.
//
// Many parts of the game ask a list over the whole city what is near a point: the pieces of the streets, the trees,
// the lawns. As a Map from the name of a square to an array of objects each such list was a hundred thousand small
// objects, 5 to 11 MB of the page. Here the things are numbers, 0 to count - 1. Those of square s stand in `items` from
// starts[s] to starts[s + 1], in the order of the things, so a walk over them meets the same things in the same
// order as the walk over the array did:
//
//   const s = squareAt(grid, x, z);
//   for (let k = grid.starts[s]!; k < grid.starts[s + 1]!; k++) look(things[grid.items[k]!]);

export interface NumberGrid {
  /** Side of a square, metres. */
  readonly cell: number;
  /** The first square, and how many there are along x and along z. */
  readonly i0: number;
  readonly j0: number;
  readonly ni: number;
  readonly nj: number;
  /** Entries in all: a thing counts once in each square that it reaches. */
  readonly size: number;
  readonly starts: Uint32Array;
  readonly items: Uint16Array | Uint32Array;
}

/**
 * `box(n, out)` writes the box of thing n in metres: the least x and z, the greatest x and z. A thing that writes nothing, or
 * something that is no number, stands in no square. The table takes four bytes a square, the empty ones too: half a
 * megabyte for the whole city in squares of 40 m, so do not take much smaller ones for a list over the whole city.
 */
export function numberGrid(count: number, cell: number, box: (n: number, out: Float64Array) => void): NumberGrid {
  const steps = numberGridSteps(count, cell, box);
  for (;;) { const step = steps.next(); if (step.done) return step.value; }
}

/** The things that one step of numberGridSteps looks at: some two milliseconds, because the start menu answers between two steps. */
const STEP = 16384;

/** The same table made in steps of a few milliseconds: for a list over the whole city that is read again while one drives. */
export function* numberGridSteps(count: number, cell: number, box: (n: number, out: Float64Array) => void): Generator<undefined, NumberGrid> {
  const at = new Float64Array(4), squares = new Int32Array(count * 4);
  let i0 = Infinity, j0 = Infinity, i1 = -Infinity, j1 = -Infinity;
  for (let n = 0, s = 0; n < count; n++, s += 4) {
    if (n % STEP === STEP - 1) yield;
    at.fill(NaN);
    box(n, at);
    const a = Math.floor(at[0]! / cell), b = Math.floor(at[1]! / cell), c = Math.floor(at[2]! / cell), d = Math.floor(at[3]! / cell);
    if (!(a <= c && b <= d)) { squares[s] = 1; continue; } // (from 1 to 0: no square)
    squares[s] = a; squares[s + 1] = b; squares[s + 2] = c; squares[s + 3] = d;
    if (a < i0) i0 = a;
    if (b < j0) j0 = b;
    if (c > i1) i1 = c;
    if (d > j1) j1 = d;
  }
  if (i0 > i1) { i0 = j0 = 0; i1 = j1 = -1; }
  const ni = i1 - i0 + 1, nj = j1 - j0 + 1;
  // Counted two places on, then summed: starts[s + 1] is where square s begins, and while the numbers are written it moves on
  // to where it ends. One square more than there are, always empty, answers for every point outside.
  const starts = new Uint32Array(ni * nj + 2);
  yield;
  for (let s = 0; s < squares.length; s += 4)
    for (let i = squares[s]!; i <= squares[s + 2]!; i++) for (let j = squares[s + 1]!; j <= squares[s + 3]!; j++) starts[(i - i0) * nj + j - j0 + 2]!++;
  for (let s = 1; s < starts.length; s++) starts[s] = starts[s]! + starts[s - 1]!;
  const size = starts[starts.length - 1]!, items = count > 65536 ? new Uint32Array(size) : new Uint16Array(size);
  yield;
  for (let n = 0, s = 0; n < count; n++, s += 4)
    for (let i = squares[s]!; i <= squares[s + 2]!; i++) for (let j = squares[s + 1]!; j <= squares[s + 3]!; j++) items[starts[(i - i0) * nj + j - j0 + 1]!++] = n;
  return { cell, i0, j0, ni, nj, size, starts, items };
}

/** The number of square (i, j), counted from the origin of the ground; the empty one when nothing stands there or beyond. */
export function squareOf(grid: NumberGrid, i: number, j: number): number {
  const a = i - grid.i0, b = j - grid.j0;
  return a >= 0 && b >= 0 && a < grid.ni && b < grid.nj ? a * grid.nj + b : grid.ni * grid.nj;
}

/** The number of the square that holds a point. */
export function squareAt(grid: NumberGrid, x: number, z: number): number {
  return squareOf(grid, Math.floor(x / grid.cell), Math.floor(z / grid.cell));
}
