// The building index (World.cells and World.cellBoxes: which buildings stand in which 50 m cell)
// of a world whose houses are still packed (pack.ts openColliderPack). The city has 38,700 cells
// with 310,000 entries, and a drive asks for those of a few streets. So what stands in the cells
// of a 500 m square is worked out from the boxes of the houses when somebody first asks for one
// of its cells, and the houses of a cell are made when that cell is asked for.
// A world of plain tiles has plain Maps with every cell from the start (world.ts).

import { houseAt, housesBoxes, housesReach } from "./pack.ts";
import type { BuildingCollider, TileCollider } from "./world.ts";

/** Side of a cell, metres. */
export const CELL = 50;
/** Cells along one side of a square: a square is one tile's ground. */
const SIDE = 10;

/** Integer cell coordinates (|c| < 2^20) packed into one number, for allocation-free Map keys. */
export function cellKey(cx: number, cz: number): number {
  return (cx + 1048576) * 2097152 + (cz + 1048576);
}

/** What stands in the cells of one square. Cell c is (cx - x0) * SIDE + (cz - z0); its entries go from start[c] to start[c + 1]. */
interface Square {
  readonly start: Uint32Array;
  /** Two numbers an entry: the tile, and the place of the house in it. */
  readonly refs: Uint32Array;
  /** Four numbers an entry: the box of the house. */
  readonly boxes: Float64Array;
  /** The cells that somebody asked for. */
  readonly lists: Array<BuildingCollider[] | undefined>;
  readonly boxLists: Array<Float64Array | undefined>;
}

/** The squares of one set of tiles, each of them worked out once. */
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
    // The square with a metre round it.
    const minX = x0 * CELL - 1, minZ = z0 * CELL - 1, maxX = (x1 + 1) * CELL + 1, maxZ = (z1 + 1) * CELL + 1;
    // Three numbers an entry: cell, tile, house. In the order of the tiles and their houses.
    const found: number[] = [];
    const from: Float64Array[] = [];
    for (let i = 0, r = 0; i < tiles.length; i++, r += 4) {
      if (reach[r]! > x1 || reach[r + 1]! > z1 || reach[r + 2]! < x0 || reach[r + 3]! < z0) continue;
      const boxes = (from[i] = housesBoxes(tiles[i]!));
      for (let k = 0; k < boxes.length; k += 4) {
        // (most houses of the tiles beside it are far from the square)
        if (boxes[k]! > maxX || boxes[k + 1]! > maxZ || boxes[k + 2]! < minX || boxes[k + 3]! < minZ) continue;
        const cx1 = Math.min(x1, Math.floor(boxes[k + 2]! / CELL));
        const cz1 = Math.min(z1, Math.floor(boxes[k + 3]! / CELL));
        for (let cx = Math.max(x0, Math.floor(boxes[k]! / CELL)); cx <= cx1; cx++) {
          for (let cz = Math.max(z0, Math.floor(boxes[k + 1]! / CELL)); cz <= cz1; cz++) found.push((cx - x0) * SIDE + (cz - z0), i, k / 4);
        }
      }
    }
    if (!found.length) return null;
    const count = found.length / 3;
    const square: Square = { start: new Uint32Array(SIDE * SIDE + 1), refs: new Uint32Array(count * 2), boxes: new Float64Array(count * 4), lists: [], boxLists: [] };
    const { start, refs } = square;
    for (let f = 0; f < found.length; f += 3) start[found[f]! + 1]!++;
    for (let c = 0; c < SIDE * SIDE; c++) {
      start[c + 1]! += start[c]!;
      square.lists.push(undefined);
      square.boxLists.push(undefined);
    }
    const next = start.slice();
    for (let f = 0; f < found.length; f += 3) {
      const e = next[found[f]!]!++;
      const boxes = from[(refs[e * 2] = found[f + 1]!)]!;
      const k = (refs[e * 2 + 1] = found[f + 2]!) * 4;
      for (let j = 0; j < 4; j++) square.boxes[e * 4 + j] = boxes[k + j]!;
    }
    return square;
  }

  /** The buildings of cell `c`, which has some. */
  list(square: Square, c: number): BuildingCollider[] {
    let list = square.lists[c];
    if (!list) {
      list = square.lists[c] = [];
      for (let e = square.start[c]!; e < square.start[c + 1]!; e++) list.push(houseAt(this.tiles[square.refs[e * 2]!]!, square.refs[e * 2 + 1]!));
    }
    return list;
  }

  boxList(square: Square, c: number): Float64Array {
    return (square.boxLists[c] ??= square.boxes.subarray(square.start[c]! * 4, square.start[c + 1]! * 4));
  }

  /** The keys of every cell with a building, in the order of the tiles and their buildings. */
  keys(): Set<number> {
    const keys = new Set<number>();
    for (const tile of this.tiles) {
      const boxes = housesBoxes(tile);
      for (let k = 0; k < boxes.length; k += 4) {
        const cx1 = Math.floor(boxes[k + 2]! / CELL);
        const cz1 = Math.floor(boxes[k + 3]! / CELL);
        for (let cx = Math.floor(boxes[k]! / CELL); cx <= cx1; cx++) for (let cz = Math.floor(boxes[k + 1]! / CELL); cz <= cz1; cz++) keys.add(cellKey(cx, cz));
      }
    }
    return keys;
  }
}

/** What a HouseCells gives for a cell with buildings: Squares.list or Squares.boxList. */
type Kind = "list" | "boxList";
type Cell = BuildingCollider[] | Float64Array;

/**
 * The Map that World.cells and World.cellBoxes promise, over cells that are made when they are asked for. Whoever goes
 * through the whole map (keys, values, entries, forEach) gets the cells in the order of a world of plain tiles, and
 * with values, entries and forEach of `cells` all houses of the city are made. (A structuredClone of it is an empty
 * Map: copy it with copyCells.)
 */
export class HouseCells<T extends Cell> extends Map<number, T> {
  private readonly kind: Kind;
  private squares: Squares | null;
  // (a cell that was set or asked for stands in the Map itself: the next question for it costs no more than one of a
  // plain Map. `gone`: the cells of the squares that were deleted)
  private readonly gone = new Set<number>();
  private lastX = NaN;
  private lastZ = NaN;
  private last: Square | null = null;

  constructor(squares: Squares | null, kind: Kind) {
    super();
    this.squares = squares;
    this.kind = kind;
  }

  /** The place of a cell in its square, which `last` holds then; -1 where no building stands. */
  private find(key: number): number {
    if (!this.squares || (this.gone.size && this.gone.has(key))) return -1;
    const row = Math.floor(key / 2097152);
    const cx = row - 1048576;
    const cz = key - row * 2097152 - 1048576;
    const sx = Math.floor(cx / SIDE);
    const sz = Math.floor(cz / SIDE);
    if (sx !== this.lastX || sz !== this.lastZ) {
      this.last = this.squares.at(sx, sz);
      this.lastX = sx;
      this.lastZ = sz;
    }
    if (!this.last) return -1;
    const c = (cx - sx * SIDE) * SIDE + (cz - sz * SIDE);
    return this.last.start[c + 1]! > this.last.start[c]! ? c : -1;
  }

  override get(key: number): T | undefined {
    const own = super.get(key);
    if (own !== undefined) return own;
    const c = this.find(key);
    if (c < 0) return undefined;
    const cell = (this.kind === "list" ? this.squares!.list(this.last!, c) : this.squares!.boxList(this.last!, c)) as T;
    super.set(key, cell);
    return cell;
  }

  override has(key: number): boolean {
    return super.has(key) || this.find(key) >= 0;
  }

  /** How many buildings stand in a cell. They stay packed. */
  count(key: number): number {
    const own = super.get(key);
    if (own !== undefined) return this.kind === "list" ? own.length : own.length / 4;
    const c = this.find(key);
    return c < 0 ? 0 : this.last!.start[c + 1]! - this.last!.start[c]!;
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
    return new HouseCells<T>(null, this.kind).become(this);
  }

  /** Turn into `other`, at once: modules that hold this map see the other one's cells from now on. */
  become(other: HouseCells<T>): this {
    this.clear();
    this.squares = other.squares;
    for (const key of other.gone) this.gone.add(key);
    super.forEach.call(other, (value: T, key: number) => super.set(key, value));
    return this;
  }

  private order(): Set<number> {
    const keys = this.squares?.keys() ?? new Set<number>();
    for (const key of this.gone) keys.delete(key);
    super.forEach((_, key) => keys.add(key));
    return keys;
  }

  override get size(): number {
    return this.order().size;
  }

  override keys(): MapIterator<number> {
    return this.order().values();
  }

  override *values(): MapIterator<T> {
    for (const key of this.order()) yield this.get(key)!;
  }

  override *entries(): MapIterator<[number, T]> {
    for (const key of this.order()) yield [key, this.get(key)!];
  }

  override [Symbol.iterator](): MapIterator<[number, T]> {
    return this.entries();
  }

  override forEach(call: (value: T, key: number, map: Map<number, T>) => void, self?: unknown): void {
    for (const key of this.order()) call.call(self, this.get(key)!, key, this);
  }
}

/** The index of a world with packed houses. */
export function houseCells(tiles: readonly TileCollider[]): { cells: HouseCells<BuildingCollider[]>; cellBoxes: HouseCells<Float64Array> } {
  const squares = new Squares(tiles);
  return { cells: new HouseCells(squares, "list"), cellBoxes: new HouseCells(squares, "boxList") };
}

/** A copy of a cell map. */
export const copyCells = <T extends Cell>(cells: Map<number, T>): Map<number, T> => (cells instanceof HouseCells ? cells.copy() : new Map(cells));

/** How many buildings stand in a cell. Houses that are packed stay so. */
export const housesInCell = (cells: Map<number, BuildingCollider[]>, key: number): number => (cells instanceof HouseCells ? cells.count(key) : cells.get(key)?.length ?? 0);
