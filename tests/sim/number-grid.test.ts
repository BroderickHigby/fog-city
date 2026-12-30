import { describe, expect, it } from "vitest";
import { numberGrid, squareAt, squareOf } from "../../src/sim/number-grid.ts";

/** The same squares as they were kept before: a Map from the name of a square to the things in it. */
function asMap(boxes: ReadonlyArray<readonly number[]>, cell: number): Map<string, number[]> {
  const map = new Map<string, number[]>();
  boxes.forEach(([x0, z0, x1, z1], n) => {
    for (let i = Math.floor(x0! / cell); i <= Math.floor(x1! / cell); i++) for (let j = Math.floor(z0! / cell); j <= Math.floor(z1! / cell); j++) {
      const key = i + "," + j, list = map.get(key);
      if (list) list.push(n); else map.set(key, [n]);
    }
  });
  return map;
}
const gridOf = (boxes: ReadonlyArray<readonly number[]>, cell: number) => numberGrid(boxes.length, cell, (n, out) => out.set(boxes[n]!));
const inSquare = (grid: ReturnType<typeof numberGrid>, s: number) => Array.from(grid.items.subarray(grid.starts[s], grid.starts[s + 1]));
/** Numbers that look random and are the same in every run. */
const dice = (seed: number) => () => (seed = (seed * 48271) % 2147483647) / 2147483647;

describe("things by squares of the ground, as numbers", () => {
  it("holds in each square the same things in the same order as a Map of arrays", () => {
    const next = dice(7);
    for (const cell of [7, 40, 60.5]) {
      const boxes = Array.from({ length: 700 }, () => { const x = next() * 900 - 500, z = next() * 700 - 300; return [x, z, x + next() * 90, z + next() ** 4 * 300]; });
      const map = asMap(boxes, cell), grid = gridOf(boxes, cell);
      let seen = 0;
      for (let i = -110; i < 110; i++) for (let j = -110; j < 110; j++) {
        const list = inSquare(grid, squareOf(grid, i, j));
        expect(list).toEqual(map.get(i + "," + j) ?? []);
        seen += list.length;
      }
      expect(seen).toBe(grid.size);
      expect(seen).toBe([...map.values()].reduce((sum, list) => sum + list.length, 0));
    }
  });

  it("finds the square of a point, on its edge and left of the origin too", () => {
    const grid = gridOf([[-81, -41, -79, -39], [0, 0, 40, 0], [39.999, 1, 39.9999, 2]], 40);
    expect(inSquare(grid, squareAt(grid, -80.5, -40.5))).toEqual([0]);
    expect(inSquare(grid, squareAt(grid, -80, -40))).toEqual([0]);
    expect(inSquare(grid, squareAt(grid, 0, 0))).toEqual([1, 2]);
    expect(inSquare(grid, squareAt(grid, 40, 0))).toEqual([1]);
    expect(inSquare(grid, squareAt(grid, -0.001, 0))).toEqual([]);
  });

  it("answers with an empty square for a point outside, however far, and for no point at all", () => {
    const grid = gridOf([[10, 10, 90, 90]], 40);
    for (const [x, z] of [[-1, 50], [50, -1], [120, 50], [50, 120], [1e9, 1e9], [-1e9, 3], [NaN, 5], [5, NaN]] as const) expect(inSquare(grid, squareAt(grid, x, z))).toEqual([]);
    expect(inSquare(grid, squareAt(grid, 50, 50))).toEqual([0]);
  });

  it("leaves out a thing that has no box", () => {
    const boxes = [[0, 0, 10, 10], [NaN, 0, 10, 10], [0, 0, NaN, 10], [90, 0, 10, 10], [5, 5, 6, 6]];
    expect(inSquare(gridOf(boxes, 40), 0)).toEqual([0, 4]);
    const grid = numberGrid(3, 40, (n, out) => { if (n === 1) out.set([0, 0, 1, 1]); });
    expect([...grid.items]).toEqual([1]);
  });

  it("can be empty", () => {
    for (const grid of [numberGrid(0, 40, () => {}), numberGrid(3, 40, () => {})]) {
      expect(grid.size).toBe(0);
      expect(inSquare(grid, squareAt(grid, 0, 0))).toEqual([]);
    }
  });

  it("numbers more than 65,536 things rightly, and takes two bytes a number below that", () => {
    const point = (n: number, out: Float64Array) => { out[0] = out[2] = n % 300; out[1] = out[3] = Math.floor(n / 300); };
    const many = numberGrid(65537, 40, point), few = numberGrid(65536, 40, point);
    expect(many.items.BYTES_PER_ELEMENT).toBe(4);
    expect(few.items.BYTES_PER_ELEMENT).toBe(2);
    expect(inSquare(many, squareAt(many, 65536 % 300, Math.floor(65536 / 300)))).toContain(65536);
    expect(inSquare(few, squareAt(few, 65535 % 300, Math.floor(65535 / 300)))).toContain(65535);
  });
});
