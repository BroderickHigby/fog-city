// The building index of a world (World.cells and World.cellBoxes): which buildings stand in which
// 50 m cell. A world of plain tiles has it for every cell from the start (world.ts). A world whose
// houses are still packed (pack.ts openColliderPack) makes it for a square of 500 m when somebody
// first asks for one of the square's cells: the city has 38,700 cells with 310,000 entries, and a
// drive asks for those of a few squares.

import { housesReach } from "./pack.ts";
import type { BuildingCollider, TileCollider } from "./world.ts";

/** Side of a cell, metres. */
export const CELL = 50;
/** Cells along one side of a square: a square is one tile's ground. */
const SIDE = 10;

/** Integer cell coordinates (|c| < 2^20) packed into one number, for allocation-free Map keys. */
export function cellKey(cx: number, cz: number): number {
  return (cx + 1048576) * 2097152 + (cz + 1048576);
}

/** Add one tile's buildings to the 50 m cells they overlap, from cell (x0, z0) to cell (x1, z1). */
export function indexBuildings(t: TileCollider, cells: Map<number, BuildingCollider[]>, boxLists: Map<number, number[]>, x0 = -Infinity, z0 = -Infinity, x1 = Infinity, z1 = Infinity): void {
  for (const b of t.buildings) {
    let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
    for (const [x, z] of b.footprint) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
    }
    const cx1 = Math.min(x1, Math.floor(maxX / CELL));
    const cz1 = Math.min(z1, Math.floor(maxZ / CELL));
    for (let cx = Math.max(x0, Math.floor(minX / CELL)); cx <= cx1; cx++) {
      for (let cz = Math.max(z0, Math.floor(minZ / CELL)); cz <= cz1; cz++) {
        const key = cellKey(cx, cz);
        let list = cells.get(key);
        let boxes = boxLists.get(key);
        if (!list || !boxes) {
          cells.set(key, (list = []));
          boxLists.set(key, (boxes = []));
        }
        list.push(b);
        boxes.push(minX, minZ, maxX, maxZ);
      }
    }
  }
}

/** The cells of one square by (cx - x0) * SIDE + (cz - z0); undefined where no building stands. */
interface Square {
  readonly lists: Array<BuildingCollider[] | undefined>;
  readonly boxes: Array<Float64Array | undefined>;
}

/** Makes the squares of one set of tiles, each of them once. */
class Squares {
  private readonly tiles: readonly TileCollider[];
  /** Four numbers a tile: the cells that its houses reach, x0, z0, x1, z1. */
  private readonly reach: Float64Array;
  private readonly made = new Map<number, Square | null>();

  constructor(tiles: readonly TileCollider[]) {
    this.tiles = [...tiles]; // (the world's own list gets other tiles when the whole city follows a start area)
    this.reach = new Float64Array(tiles.length * 4);
    tiles.forEach((tile, i) => this.reach.set(housesReach(tile)?.map((v) => Math.floor(v / CELL)) ?? [1, 1, 0, 0], i * 4));
  }

  /** The square (sx, sz), null when no building reaches it. */
  at(sx: number, sz: number): Square | null {
    const key = cellKey(sx, sz);
    let square = this.made.get(key);
    if (square === undefined) this.made.set(key, (square = this.make(sx * SIDE, sz * SIDE)));
    return square;
  }

  private make(x0: number, z0: number): Square | null {
    const { tiles, reach } = this;
    const x1 = x0 + SIDE - 1;
    const z1 = z0 + SIDE - 1;
    const cells = new Map<number, BuildingCollider[]>();
    const boxLists = new Map<number, number[]>();
    for (let i = 0, r = 0; i < tiles.length; i++, r += 4) {
      if (reach[r]! <= x1 && reach[r + 1]! <= z1 && reach[r + 2]! >= x0 && reach[r + 3]! >= z0) indexBuildings(tiles[i]!, cells, boxLists, x0, z0, x1, z1);
    }
    if (!cells.size) return null;
    const square: Square = { lists: [], boxes: [] };
    for (let cx = x0; cx <= x1; cx++) {
      for (let cz = z0; cz <= z1; cz++) {
        const key = cellKey(cx, cz);
        const boxes = boxLists.get(key);
        square.lists.push(cells.get(key));
        square.boxes.push(boxes && new Float64Array(boxes));
      }
    }
    return square;
  }

  /** The keys of every cell with a building, in the order of the tiles and their buildings. */
  keys(): Set<number> {
    const cells = new Map<number, BuildingCollider[]>();
    const boxLists = new Map<number, number[]>();
    for (const tile of this.tiles) indexBuildings(tile, cells, boxLists);
    return new Set(cells.keys());
  }
}

/**
 * The Map that World.cells and World.cellBoxes promise, over cells that are made when they are asked for. `get` and
 * `has` make one square at most. Whoever goes through the whole map (size, keys, values, entries, forEach) gets
 * every cell, in the order of a world of plain tiles, and waits until all houses of the city are made.
 */
export class HouseCells<T> extends Map<number, T> {
  private squares: Squares | null;
  private readonly pick: (square: Square) => Array<T | undefined>;
  // (a cell that was set here stands in the Map itself; `gone`: the cells of the squares that were deleted)
  private readonly gone = new Set<number>();
  private lastX = NaN;
  private lastZ = NaN;
  private last: Array<T | undefined> | null = null;

  constructor(squares: Squares | null, pick: (square: Square) => Array<T | undefined>) {
    super();
    this.squares = squares;
    this.pick = pick;
  }

  override get(key: number): T | undefined {
    const own = super.get(key);
    if (own !== undefined || !this.squares || (this.gone.size && this.gone.has(key))) return own;
    const row = Math.floor(key / 2097152);
    const cx = row - 1048576;
    const cz = key - row * 2097152 - 1048576;
    const sx = Math.floor(cx / SIDE);
    const sz = Math.floor(cz / SIDE);
    if (sx !== this.lastX || sz !== this.lastZ) {
      const square = this.squares.at(sx, sz);
      this.last = square && this.pick(square);
      this.lastX = sx;
      this.lastZ = sz;
    }
    return this.last ? this.last[(cx - sx * SIDE) * SIDE + (cz - sz * SIDE)] : undefined;
  }

  override has(key: number): boolean {
    return this.get(key) !== undefined;
  }

  override delete(key: number): boolean {
    const had = this.has(key);
    super.delete(key);
    if (this.squares) this.gone.add(key);
    return had;
  }

  override clear(): void {
    super.clear();
    this.gone.clear();
    this.squares = this.last = null;
    this.lastX = this.lastZ = NaN;
  }

  /** The same cells in a map of its own. The city's cells are not copied, only those that were set. */
  copy(): HouseCells<T> {
    return new HouseCells<T>(null, this.pick).become(this);
  }

  /** Turn into `other`, at once: modules that hold this map see the other one's cells from now on. */
  become(other: HouseCells<T>): this {
    this.clear();
    this.squares = other.squares;
    for (const key of other.gone) this.gone.add(key);
    super.forEach.call(other, (value: T, key: number) => super.set(key, value));
    return this;
  }

  /** Every cell in a plain Map. */
  private all(): Map<number, T> {
    const out = new Map<number, T>();
    for (const key of this.squares?.keys() ?? []) if (!this.gone.has(key)) out.set(key, this.get(key)!);
    super.forEach((value, key) => out.set(key, value));
    return out;
  }

  override get size(): number {
    return this.all().size;
  }

  override keys(): MapIterator<number> {
    return this.all().keys();
  }

  override values(): MapIterator<T> {
    return this.all().values();
  }

  override entries(): MapIterator<[number, T]> {
    return this.all().entries();
  }

  override [Symbol.iterator](): MapIterator<[number, T]> {
    return this.all().entries();
  }

  override forEach(call: (value: T, key: number, map: Map<number, T>) => void, self?: unknown): void {
    this.all().forEach((value, key) => call.call(self, value, key, this));
  }
}

/** The index of a world with packed houses. */
export function houseCells(tiles: readonly TileCollider[]): { cells: HouseCells<BuildingCollider[]>; cellBoxes: HouseCells<Float64Array> } {
  const squares = new Squares(tiles);
  return { cells: new HouseCells(squares, (square) => square.lists), cellBoxes: new HouseCells(squares, (square) => square.boxes) };
}

/** A copy of a cell map. */
export const copyCells = <T>(cells: Map<number, T>): Map<number, T> => (cells instanceof HouseCells ? cells.copy() : new Map(cells));
