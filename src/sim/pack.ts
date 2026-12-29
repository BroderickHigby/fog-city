// The citywide collider pack (public/tiles/<world>/world.colliders.bin, format FCWC version 1,
// spec in schemas/world-colliders.md) decoded into plain sim data: the same TileCollider
// objects the per-tile JSON colliders give (minus the renderer's `meta`), value for value.
//
// Every length in the pack is a whole number of centimetres and is divided by 100 here, the
// same division JSON.parse performs on the per-tile files' decimal literals, so a world built
// from the pack is bit-identical to one built from the JSON (tests/sim/pack.test.ts checks it
// against the pipeline's reference reader, pipeline/lib/world-colliders.ts, and the JSON).
//
// Pure: a DataView over the caller's bytes, no I/O. Decoding the whole city (583 tiles,
// 177,921 buildings) takes about 0.2 s in Node.
//
// openColliderPack gives the same tiles with their houses still packed: each house is made when
// somebody first asks for it. As objects the city's houses take some 125 MB in Safari's engine,
// packed 13 MB, and a drive asks for those near the car. `tile.buildings` makes all of a tile.
// These functions make only what they give back, and take plain tiles too: houseAt, housesIn and
// eachHouseIn (by id), housesBoxes, housesCount, housesReach (how far the houses stand),
// tileWith (a copy of the tile with another ground) and tileWithMore (a copy with houses after
// its own). housesMade tells how many houses of a tile somebody asked for.

import type { BuildingCollider, Heightfield, TileCollider } from "./world.ts";

export const FCWC_MAGIC = "FCWC";
export const FCWC_VERSION = 1;
const TILE_RECORD_BYTES = 12;
const BUILDING_RECORD_BYTES = 20;
/** Every record's id begins so. */
const ID_HEAD = "201006.";
/** A vertex delta of this value is followed by an absolute (int32 x, int32 z) pair. */
const ESCAPE = -32768;

export interface ColliderPack {
  origin: { lat: number; lon: number };
  tileSizeM: number;
  /** Tiles in the pack's order (by iz, then ix, like the manifest). */
  tiles: PackedTile[];
}

/** A decoded tile: a TileCollider whose heightfield always exists and carries the water mask. */
export interface PackedTile extends TileCollider {
  ix: number;
  iz: number;
  ground: Heightfield & { water: number[] | Uint8Array };
}

const align4 = (n: number): number => (n + 3) & ~3;

function pad7(n: number): string {
  let s = String(n);
  while (s.length < 7) s = "0" + s;
  return s;
}

/** The box round some houses, metres: [minX, minZ, maxX, maxZ]. */
export type HousesReach = readonly [number, number, number, number];

/** Reads the building records of a pack and their vertices, in turn. */
class HouseReader {
  private readonly bytes: Uint8Array;
  private readonly dv: DataView;
  private readonly records: number;
  /** End of the vertex stream. */
  readonly end: number;
  /** Where the vertices of the next record begin. */
  at: number;

  /** `keep`: hold a copy of this part of the pack only, for houses that are made much later. */
  constructor(bytes: Uint8Array, records: number, vertices: number, end: number, keep: boolean) {
    if (keep) {
      const part = new Uint8Array(end - records);
      part.set(bytes.subarray(records, end));
      bytes = part;
      end -= records;
      vertices -= records;
      records = 0;
    }
    this.bytes = bytes;
    this.dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    this.records = records;
    this.at = vertices;
    this.end = end;
  }

  /** House `bi`. Its vertices begin at `at`, which moves on behind them. */
  house(bi: number): BuildingCollider {
    const { bytes, dv, end } = this;
    const br = this.records + bi * BUILDING_RECORD_BYTES;
    const n = dv.getUint16(br + 6, true);
    const base = dv.getInt16(br + 8, true);
    const height = dv.getUint16(br + 10, true);
    let x = dv.getInt32(br + 12, true);
    let z = dv.getInt32(br + 16, true);
    let vOff = this.at;
    const footprint: Array<[number, number]> = [[x / 100, z / 100]];
    for (let i = 1; i < n; i++) {
      if (vOff + 4 > end) throw new Error("FCWC: vertex stream ends early");
      const dx = dv.getInt16(vOff, true);
      if (dx === ESCAPE) {
        if (vOff + 12 > end) throw new Error("FCWC: vertex stream ends early");
        x = dv.getInt32(vOff + 4, true);
        z = dv.getInt32(vOff + 8, true);
        vOff += 12;
      } else {
        x += dx;
        z += dv.getInt16(vOff + 2, true);
        vOff += 4;
      }
      footprint.push([x / 100, z / 100]);
    }
    this.at = vOff;
    return { id: idOf(dv.getUint32(br, true), bytes[br + 4]!, bytes[br + 5]!), footprint, baseY: base / 100, topY: (base + height) / 100 };
  }

  /** Go past house `bi` without making it. The box round it, centimetres, goes to boxes[k] and the three behind it. */
  pass(bi: number, boxes: Int32Array, k: number): void {
    const { dv, end } = this;
    const br = this.records + bi * BUILDING_RECORD_BYTES;
    const n = dv.getUint16(br + 6, true);
    let x = dv.getInt32(br + 12, true);
    let z = dv.getInt32(br + 16, true);
    let vOff = this.at;
    let minX = x, minZ = z, maxX = x, maxZ = z;
    for (let i = 1; i < n; i++) {
      if (vOff + 4 > end) throw new Error("FCWC: vertex stream ends early");
      const dx = dv.getInt16(vOff, true);
      if (dx === ESCAPE) {
        if (vOff + 12 > end) throw new Error("FCWC: vertex stream ends early");
        x = dv.getInt32(vOff + 4, true);
        z = dv.getInt32(vOff + 8, true);
        vOff += 12;
      } else {
        x += dx;
        z += dv.getInt16(vOff + 2, true);
        vOff += 4;
      }
      if (x < minX) minX = x;
      else if (x > maxX) maxX = x;
      if (z < minZ) minZ = z;
      else if (z > maxZ) maxZ = z;
    }
    this.at = vOff;
    boxes[k] = minX;
    boxes[k + 1] = minZ;
    boxes[k + 2] = maxX;
    boxes[k + 3] = maxZ;
  }

  number(bi: number): number {
    return this.dv.getUint32(this.records + bi * BUILDING_RECORD_BYTES, true);
  }

  id(bi: number): string {
    const br = this.records + bi * BUILDING_RECORD_BYTES;
    return idOf(this.dv.getUint32(br, true), this.bytes[br + 4]!, this.bytes[br + 5]!);
  }
}

const idOf = (num: number, part: number, flags: number): string => `${ID_HEAD}${pad7(num)}${part ? `-${part}` : ""}${flags & 1 ? "-tower" : ""}`;

/** The ids of a set that a record can have, each behind its number. A set is read once: these sets are constants. */
const numbered = new WeakMap<ReadonlySet<string>, ReadonlyArray<readonly [number, string]>>();
function numbersOf(ids: ReadonlySet<string>): ReadonlyArray<readonly [number, string]> {
  let list = numbered.get(ids);
  if (!list) {
    const found: Array<readonly [number, string]> = [];
    for (const id of ids) {
      const digits = id.startsWith(ID_HEAD) ? id.slice(ID_HEAD.length).split("-", 1)[0]! : "";
      if (/^\d{7,}$/.test(digits)) found.push([Number(digits), id]);
    }
    numbered.set(ids, (list = found));
  }
  return list;
}

/** What the functions below ask of the houses of a tile that makes them later. */
interface Houses {
  readonly count: number;
  readonly made: number;
  readonly reach: HousesReach | null;
  /** The box round each house, four numbers a house, metres. */
  metres(): Float64Array;
  house(i: number): BuildingCollider;
  list(): BuildingCollider[];
  places(ids: ReadonlySet<string>): number[];
}

/** The houses of one tile of an opened pack. Each is made when somebody first asks for it, and it is the same object for everybody. */
class PackedHouses implements Houses {
  readonly count: number;
  readonly reach: HousesReach | null;
  /** Four numbers a house, centimetres: minX, minZ, maxX, maxZ. */
  readonly boxes: Int32Array;
  private readonly reader: HouseReader;
  private readonly first: number;
  /** Where the vertices of each house begin. */
  private readonly from: Uint32Array;
  /** Do the numbers of the records never fall? `places` is quick then. */
  private readonly inOrder: boolean;
  private houses: Array<BuildingCollider | undefined> | null = null;
  private all: BuildingCollider[] | null = null;

  /** Takes the next houses of the reader, which goes past them. */
  constructor(reader: HouseReader, first: number, count: number) {
    this.reader = reader;
    this.first = first;
    this.count = count;
    this.from = new Uint32Array(count);
    const boxes = (this.boxes = new Int32Array(count * 4));
    let inOrder = true;
    let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
    for (let i = 0, k = 0; i < count; i++, k += 4) {
      this.from[i] = reader.at;
      reader.pass(first + i, boxes, k);
      if (boxes[k]! < minX) minX = boxes[k]!;
      if (boxes[k + 1]! < minZ) minZ = boxes[k + 1]!;
      if (boxes[k + 2]! > maxX) maxX = boxes[k + 2]!;
      if (boxes[k + 3]! > maxZ) maxZ = boxes[k + 3]!;
      if (i && reader.number(first + i) < reader.number(first + i - 1)) inOrder = false;
    }
    this.inOrder = inOrder;
    this.reach = count ? [minX / 100, minZ / 100, maxX / 100, maxZ / 100] : null;
  }

  get made(): number {
    return this.houses?.reduce((n, house) => n + (house ? 1 : 0), 0) ?? 0;
  }

  metres(): Float64Array {
    const boxes = new Float64Array(this.boxes.length);
    for (let i = 0; i < boxes.length; i++) boxes[i] = this.boxes[i]! / 100;
    return boxes;
  }

  house(i: number): BuildingCollider {
    const houses = (this.houses ??= new Array<BuildingCollider | undefined>(this.count).fill(undefined));
    let house = houses[i];
    if (!house) {
      this.reader.at = this.from[i]!;
      houses[i] = house = this.reader.house(this.first + i);
    }
    return house;
  }

  /** The same list for everybody who asks. */
  list(): BuildingCollider[] {
    if (!this.all) {
      const all: BuildingCollider[] = [];
      for (let i = 0; i < this.count; i++) all.push(this.house(i));
      this.houses = this.all = all;
    }
    return this.all;
  }

  /** Where the houses with one of these ids stand, in the order of the records. Makes none. */
  places(ids: ReadonlySet<string>): number[] {
    const { reader, first, count } = this;
    const found: number[] = [];
    if (!this.inOrder) {
      for (let i = 0; i < count; i++) if (ids.has(reader.id(first + i))) found.push(i);
      return found;
    }
    for (const [num, id] of numbersOf(ids)) {
      let lo = 0;
      let hi = count;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (reader.number(first + mid) < num) lo = mid + 1;
        else hi = mid;
      }
      // (the parts of a house and its tower have the same number)
      for (; lo < count && reader.number(first + lo) === num; lo++) if (reader.id(first + lo) === id) found.push(lo);
    }
    return found.sort((a, b) => a - b);
  }
}

/** Packed houses, and plain ones after them (tileWithMore). */
class MoreHouses implements Houses {
  readonly count: number;
  readonly reach: HousesReach | null;
  private readonly own: Houses;
  private readonly more: readonly BuildingCollider[];
  private all: BuildingCollider[] | null = null;

  constructor(own: Houses, more: readonly BuildingCollider[]) {
    this.own = own;
    this.more = more;
    this.count = own.count + more.length;
    this.reach = reachOf(this.metres());
  }

  get made(): number {
    return this.own.made + this.more.length;
  }

  metres(): Float64Array {
    const own = this.own.metres();
    const more = boxesOf(this.more);
    const boxes = new Float64Array(own.length + more.length);
    boxes.set(own);
    boxes.set(more, own.length);
    return boxes;
  }

  house(i: number): BuildingCollider {
    return i < this.own.count ? this.own.house(i) : this.more[i - this.own.count]!;
  }

  /** The same list for everybody who asks. */
  list(): BuildingCollider[] {
    return (this.all ??= [...this.own.list(), ...this.more]);
  }

  places(ids: ReadonlySet<string>): number[] {
    const found = this.own.places(ids);
    this.more.forEach((b, i) => {
      if (ids.has(b.id)) found.push(this.own.count + i);
    });
    return found;
  }
}

const packedTiles = new WeakMap<TileCollider, Houses>();

/** A tile whose houses are made when somebody asks. (Its getter stands here because one that is written in packSteps holds the whole pack.) */
function packedTile(tileId: string, ix: number, iz: number, houses: PackedHouses, ground: PackedTile["ground"]): PackedTile {
  const tile: PackedTile = { tileId, ix, iz, get buildings() { return houses.list(); }, ground };
  packedTiles.set(tile, houses);
  return tile;
}

/** Is this a tile of an opened pack, whose houses are made when somebody asks for them? */
export function housesPacked(tile: TileCollider): boolean {
  return packedTiles.has(tile);
}

/**
 * Gives each house of a tile that has one of these ids, with its place in the tile, in the tile's order. The
 * others of a packed tile stay packed. `ids` is a constant: a set that gets other ids later is not read again.
 */
export function eachHouseIn(
  tile: TileCollider | null | undefined, ids: ReadonlySet<string>, take: (house: BuildingCollider, i: number) => void,
): void {
  const houses = tile && packedTiles.get(tile);
  if (houses) for (const i of houses.places(ids)) take(houses.house(i), i);
  else tile?.buildings?.forEach((b, i) => { if (ids.has(b.id)) take(b, i); });
}

/** The houses of a tile that have one of these ids, in the tile's order (eachHouseIn). */
export function housesIn(tile: TileCollider | null | undefined, ids: ReadonlySet<string>): BuildingCollider[] {
  const found: BuildingCollider[] = [];
  eachHouseIn(tile, ids, (house) => found.push(house));
  return found;
}

/** House `i` of a tile, the same object as `tile.buildings[i]`. The others of a packed tile stay packed. */
export function houseAt(tile: TileCollider, i: number): BuildingCollider {
  return packedTiles.get(tile)?.house(i) ?? tile.buildings[i]!;
}

/** The boxes round the houses of a tile, four numbers a house: minX, minZ, maxX, maxZ. A packed tile stays packed. */
export function housesBoxes(tile: TileCollider): Float64Array {
  return packedTiles.get(tile)?.metres() ?? boxesOf(tile.buildings);
}

function boxesOf(buildings: readonly BuildingCollider[]): Float64Array {
  const boxes = new Float64Array(buildings.length * 4);
  let k = 0;
  for (const b of buildings) {
    let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
    for (const [x, z] of b.footprint) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
    }
    boxes[k++] = minX;
    boxes[k++] = minZ;
    boxes[k++] = maxX;
    boxes[k++] = maxZ;
  }
  return boxes;
}

/** How many houses a tile has. A packed tile stays packed. */
export function housesCount(tile: TileCollider): number {
  return packedTiles.get(tile)?.count ?? tile.buildings.length;
}

/** How many of a tile's houses exist as objects: all of a plain tile, those that somebody asked for of a packed one. */
export function housesMade(tile: TileCollider): number {
  return packedTiles.get(tile)?.made ?? tile.buildings.length;
}

/** The box round the houses of a tile, null when it has none. A packed tile stays packed. */
export function housesReach(tile: TileCollider): HousesReach | null {
  const houses = packedTiles.get(tile);
  return houses ? houses.reach : reachOf(boxesOf(tile.buildings));
}

function reachOf(boxes: Float64Array): HousesReach | null {
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (let k = 0; k < boxes.length; k += 4) {
    minX = Math.min(minX, boxes[k]!);
    minZ = Math.min(minZ, boxes[k + 1]!);
    maxX = Math.max(maxX, boxes[k + 2]!);
    maxZ = Math.max(maxZ, boxes[k + 3]!);
  }
  return minX <= maxX ? [minX, minZ, maxX, maxZ] : null;
}

/** A copy of a tile with other fields, for a change that leaves the houses alone: `{ ...tile, ground }` would ask for them. */
export function tileWith<T extends TileCollider>(tile: T, change: Partial<Omit<T, "buildings" | "tileId">>): T {
  const houses = packedTiles.get(tile);
  if (!houses) return { ...tile, ...change };
  const copy = Object.assign(Object.defineProperties({}, Object.getOwnPropertyDescriptors(tile)), change) as T;
  packedTiles.set(copy, houses);
  return copy;
}

/** A copy of a tile with these houses after its own: `{ ...tile, buildings: [...tile.buildings, ...more] }` would ask for all of them. */
export function tileWithMore<T extends TileCollider>(tile: T, more: readonly BuildingCollider[]): T {
  const own = packedTiles.get(tile);
  if (!own) return { ...tile, buildings: [...tile.buildings, ...more] };
  const houses = new MoreHouses(own, more);
  const copy = Object.defineProperties({}, { ...Object.getOwnPropertyDescriptors(tile), buildings: listOf(houses) }) as T;
  packedTiles.set(copy, houses);
  return copy;
}

const listOf = (houses: Houses): PropertyDescriptor => ({ enumerable: true, configurable: true, get: () => houses.list() });

function whole<T>(steps: Generator<void, T, void>): T {
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
  }
}

/** Decode a pack. Throws on a wrong magic or version, or a truncated or inconsistent buffer. */
export const decodeColliderPack = (bytes: Uint8Array): ColliderPack => whole(decodeColliderPackSteps(bytes));

/** The same tiles, the same checks, and each house made when somebody first asks for it. Keeps the houses' part of the pack, not `bytes`. */
export const openColliderPack = (bytes: Uint8Array): ColliderPack => whole(openColliderPackSteps(bytes));

/** Tiles decoded between two pauses of decodeColliderPackSteps. */
const STEP_TILES = 12;

/** decodeColliderPack in steps, for a page that decodes the citywide pack while the game runs: the same tiles, with a pause every few. */
export const decodeColliderPackSteps = (bytes: Uint8Array): Generator<void, ColliderPack, void> => packSteps(bytes, false);
/** openColliderPack in the same steps. */
export const openColliderPackSteps = (bytes: Uint8Array): Generator<void, ColliderPack, void> => packSteps(bytes, true);

function* packSteps(bytes: Uint8Array, packed: boolean): Generator<void, ColliderPack, void> {
  if (bytes.byteLength < 64) throw new Error("FCWC: truncated header");
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const magic = String.fromCharCode(bytes[0]!, bytes[1]!, bytes[2]!, bytes[3]!);
  if (magic !== FCWC_MAGIC) throw new Error(`FCWC: bad magic "${magic}"`);
  const version = dv.getUint16(4, true);
  if (version !== FCWC_VERSION) throw new Error(`FCWC: unsupported version ${version}`);
  const headerBytes = dv.getUint16(6, true);
  const tileCount = dv.getUint32(8, true);
  const buildingCount = dv.getUint32(12, true);
  const vertexBytes = dv.getUint32(16, true);
  const s = dv.getUint16(20, true);
  const cellSizeM = dv.getUint16(22, true) / 100;
  const tileSizeM = dv.getUint32(24, true) / 100;
  const origin = { lat: dv.getFloat64(32, true), lon: dv.getFloat64(40, true) };
  const samples = s * s;
  const waterBytes = (samples + 7) >> 3;
  const tilesOff = headerBytes;
  const heightsOff = align4(tilesOff + tileCount * TILE_RECORD_BYTES);
  const waterOff = align4(heightsOff + tileCount * samples * 2);
  const buildingsOff = align4(waterOff + tileCount * waterBytes);
  const verticesOff = align4(buildingsOff + buildingCount * BUILDING_RECORD_BYTES);
  if (bytes.byteLength < verticesOff + vertexBytes) throw new Error("FCWC: truncated");

  const reader = new HouseReader(bytes, buildingsOff, verticesOff, verticesOff + vertexBytes, packed);
  /** One tile. (Every tile's vertices follow those of the tile before it.) */
  const decodeTile = (ti: number): PackedTile => {
    const tr = tilesOff + ti * TILE_RECORD_BYTES;
    const ix = dv.getInt16(tr, true);
    const iz = dv.getInt16(tr + 2, true);
    const first = dv.getUint32(tr + 4, true);
    const count = dv.getUint32(tr + 8, true);
    if (first + count > buildingCount) throw new Error(`FCWC: tile t${ix}_${iz} lists buildings past the end`);
    const heights = new Array<number>(samples);
    // (an opened pack keeps the mask of the whole city for good: bytes, an eighth of a list of numbers in Safari's engine)
    const water: number[] | Uint8Array = packed ? new Uint8Array(samples) : new Array<number>(samples);
    const hBase = heightsOff + ti * samples * 2;
    const wBase = waterOff + ti * waterBytes;
    for (let i = 0; i < samples; i++) {
      heights[i] = dv.getInt16(hBase + i * 2, true) / 100;
      water[i] = (bytes[wBase + (i >> 3)]! >> (i & 7)) & 1;
    }
    const tileId = `t${ix}_${iz}`;
    const ground = { x0: ix * tileSizeM, z0: iz * tileSizeM, cellSizeM, nx: s, nz: s, heights, water };
    if (!packed) {
      const buildings: BuildingCollider[] = [];
      for (let bi = first; bi < first + count; bi++) buildings.push(reader.house(bi));
      return { tileId, ix, iz, buildings, ground };
    }
    return packedTile(tileId, ix, iz, new PackedHouses(reader, first, count), ground);
  };
  const tiles: PackedTile[] = [];
  for (let ti = 0; ti < tileCount; ti++) {
    tiles.push(decodeTile(ti));
    if ((ti + 1) % STEP_TILES === 0) yield;
  }
  if (reader.at !== reader.end) throw new Error("FCWC: vertex stream does not match the building records");
  return { origin, tileSizeM, tiles };
}
