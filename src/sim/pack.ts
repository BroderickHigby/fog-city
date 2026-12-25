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
// openColliderPack gives the same tiles with their houses still packed: a tile's `buildings` are
// made when somebody first asks for them. As objects the city's houses take some 125 MB in
// Safari's engine, packed 10 MB, and a drive asks for those of a few tiles. Some functions read
// such a tile without asking for its houses: housesIn (by id), housesCount, housesReach (how far
// they stand) and tileWith (a copy of the tile with another ground). They take plain tiles too.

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
  ground: Heightfield & { water: number[] };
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

  /** `count` houses from record `first` on. Their vertices begin at `at`, which moves on behind them. */
  read(first: number, count: number): BuildingCollider[] {
    const { bytes, dv, end } = this;
    const buildings: BuildingCollider[] = [];
    let vOff = this.at;
    for (let bi = first; bi < first + count; bi++) {
      const br = this.records + bi * BUILDING_RECORD_BYTES;
      const n = dv.getUint16(br + 6, true);
      const base = dv.getInt16(br + 8, true);
      const height = dv.getUint16(br + 10, true);
      let x = dv.getInt32(br + 12, true);
      let z = dv.getInt32(br + 16, true);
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
      buildings.push({ id: idOf(dv.getUint32(br, true), bytes[br + 4]!, bytes[br + 5]!), footprint, baseY: base / 100, topY: (base + height) / 100 });
    }
    this.at = vOff;
    return buildings;
  }

  /** Go past the same houses without making them. Gives the box round them, null for none. */
  pass(first: number, count: number): HousesReach | null {
    const { dv, end } = this;
    let vOff = this.at;
    let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
    for (let bi = first; bi < first + count; bi++) {
      const br = this.records + bi * BUILDING_RECORD_BYTES;
      const n = dv.getUint16(br + 6, true);
      let x = dv.getInt32(br + 12, true);
      let z = dv.getInt32(br + 16, true);
      for (let i = 1; ; i++) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (z < minZ) minZ = z;
        if (z > maxZ) maxZ = z;
        if (i >= n) break;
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
      }
    }
    this.at = vOff;
    return count ? [minX / 100, minZ / 100, maxX / 100, maxZ / 100] : null;
  }

  /** Is record `num` with this id one of the `count` records from `first` on? (The records of a tile stand in the order of their numbers.) */
  holds(first: number, count: number, num: number, id: string): boolean {
    let lo = first;
    let hi = first + count;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.dv.getUint32(this.records + mid * BUILDING_RECORD_BYTES, true) < num) lo = mid + 1;
      else hi = mid;
    }
    for (; lo < first + count; lo++) {
      const br = this.records + lo * BUILDING_RECORD_BYTES;
      if (this.dv.getUint32(br, true) !== num) break;
      if (idOf(num, this.bytes[br + 4]!, this.bytes[br + 5]!) === id) return true;
    }
    return false;
  }

  /** Do the numbers of these records never fall? `holds` needs it. */
  inOrder(first: number, count: number): boolean {
    for (let bi = first + 1; bi < first + count; bi++) {
      if (this.dv.getUint32(this.records + bi * BUILDING_RECORD_BYTES, true) < this.dv.getUint32(this.records + (bi - 1) * BUILDING_RECORD_BYTES, true)) return false;
    }
    return true;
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

/** The houses of one tile of an opened pack. */
class PackedHouses {
  readonly reach: HousesReach | null;
  private readonly reader: HouseReader;
  readonly count: number;
  private readonly first: number;
  private readonly at: number;
  private readonly inOrder: boolean;
  private made: BuildingCollider[] | null = null;

  /** Takes the next houses of the reader, which goes past them. */
  constructor(reader: HouseReader, first: number, count: number) {
    this.reader = reader;
    this.first = first;
    this.count = count;
    this.at = reader.at;
    this.reach = reader.pass(first, count);
    this.inOrder = reader.inOrder(first, count);
  }

  get asked(): boolean { return this.made !== null; }

  /** The same list for everybody who asks. */
  list(): BuildingCollider[] {
    if (this.made) return this.made;
    this.reader.at = this.at;
    return (this.made = this.reader.read(this.first, this.count));
  }

  holdsAny(ids: ReadonlySet<string>): boolean {
    if (!this.inOrder) return true;
    for (const [num, id] of numbersOf(ids)) if (this.reader.holds(this.first, this.count, num, id)) return true;
    return false;
  }
}

const packedTiles = new WeakMap<TileCollider, PackedHouses>();

/** Is this a tile whose houses nobody has asked for yet? */
export function housesPacked(tile: TileCollider): boolean {
  const houses = packedTiles.get(tile);
  return houses !== undefined && !houses.asked;
}

/**
 * The houses of a tile that have one of these ids, in the tile's order. A packed tile without any of them stays packed.
 * `ids` is a constant: a set that gets other ids later is not read again.
 */
export function housesIn(tile: TileCollider | null | undefined, ids: ReadonlySet<string>): BuildingCollider[] {
  const houses = tile && packedTiles.get(tile);
  if (houses && !houses.asked && !houses.holdsAny(ids)) return [];
  return tile?.buildings?.filter((b) => ids.has(b.id)) ?? [];
}

/** How many houses a tile has. A packed tile stays packed. */
export function housesCount(tile: TileCollider): number {
  return packedTiles.get(tile)?.count ?? tile.buildings.length;
}

/** The box round the houses of a tile, null when it has none. A packed tile stays packed. */
export function housesReach(tile: TileCollider): HousesReach | null {
  const houses = packedTiles.get(tile);
  if (houses && !houses.asked) return houses.reach;
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (const b of tile.buildings) {
    for (const [x, z] of b.footprint) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
    }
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

function whole<T>(steps: Generator<void, T, void>): T {
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
  }
}

/** Decode a pack. Throws on a wrong magic or version, or a truncated or inconsistent buffer. */
export const decodeColliderPack = (bytes: Uint8Array): ColliderPack => whole(decodeColliderPackSteps(bytes));

/** The same tiles, the same checks, and the houses of a tile made when somebody first asks for `buildings`. Keeps the houses' part of the pack, not `bytes`. */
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
    const water = new Array<number>(samples);
    const hBase = heightsOff + ti * samples * 2;
    const wBase = waterOff + ti * waterBytes;
    for (let i = 0; i < samples; i++) {
      heights[i] = dv.getInt16(hBase + i * 2, true) / 100;
      water[i] = (bytes[wBase + (i >> 3)]! >> (i & 7)) & 1;
    }
    const tileId = `t${ix}_${iz}`;
    const ground = { x0: ix * tileSizeM, z0: iz * tileSizeM, cellSizeM, nx: s, nz: s, heights, water };
    if (!packed) return { tileId, ix, iz, buildings: reader.read(first, count), ground };
    const houses = new PackedHouses(reader, first, count);
    const tile: PackedTile = { tileId, ix, iz, get buildings() { return houses.list(); }, ground };
    packedTiles.set(tile, houses);
    return tile;
  };
  const tiles: PackedTile[] = [];
  for (let ti = 0; ti < tileCount; ti++) {
    tiles.push(decodeTile(ti));
    if ((ti + 1) % STEP_TILES === 0) yield;
  }
  if (reader.at !== reader.end) throw new Error("FCWC: vertex stream does not match the building records");
  return { origin, tileSizeM, tiles };
}
