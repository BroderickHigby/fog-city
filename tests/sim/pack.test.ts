// The sim's reader for the citywide collider pack (src/sim/pack.ts): it decodes to exactly what
// the pipeline's reference reader (pipeline/lib/world-colliders.ts) and the per-tile JSON give,
// round-trips everything the format can hold, refuses a broken file, and a world built from it
// is the world built from the JSON. Also the tile index the ground lookup uses.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import { decodeWorldColliders, encodeWorldColliders, type WorldColliders } from "../../pipeline/lib/world-colliders.ts";
import { ORIGIN, TILE_SIZE_M } from "../../src/geo/project.ts";
import {
  buildWorld,
  cellKey,
  circleBlocked,
  decodeColliderPack,
  groundHeight,
  eachHouseIn,
  heightOnField,
  houseAt,
  housesBoxes,
  housesCount,
  housesIn,
  housesMade,
  housePlans,
  housesPacked,
  housesReach,
  openColliderPack,
  restGrounds,
  setHeight,
  tileAgain,
  tileWith,
  tileWithMore,
  type Heightfield,
  type TileCollider,
  type World,
} from "../../src/sim/index.ts";
import { ROOT, readJson, worldExists } from "../helpers.ts";
import { SF_RUN_MS } from "./fixtures.ts";

const SF = "public/tiles/sf";
const sfPresent = worldExists("sf");
const made = (tiles: readonly TileCollider[]): number => tiles.reduce((n, t) => n + housesMade(t), 0);
/** A ground whose water mask is a list again: an opened pack holds it as bytes. */
const listed = <G extends { water: ArrayLike<number> }>(ground: G) => ({ ...ground, water: Array.from(ground.water) });

/** The pre-index lookup: the first tile in id order whose heightfield covers the point (bilinear), else 0. */
const sortedTiles = new WeakMap<readonly TileCollider[], TileCollider[]>();

function scanGround(tiles: readonly TileCollider[], x: number, z: number): number {
  let sorted = sortedTiles.get(tiles);
  if (!sorted) sortedTiles.set(tiles, (sorted = [...tiles].sort((a, b) => (a.tileId < b.tileId ? -1 : a.tileId > b.tileId ? 1 : 0))));
  for (const t of sorted) {
    const g = t.ground;
    if (!g) continue;
    const fx = (x - g.x0) / g.cellSizeM;
    const fz = (z - g.z0) / g.cellSizeM;
    if (fx < 0 || fz < 0 || fx > g.nx - 1 || fz > g.nz - 1) continue;
    const ix = Math.min(Math.floor(fx), g.nx - 2);
    const iz = Math.min(Math.floor(fz), g.nz - 2);
    const tx = fx - ix;
    const tz = fz - iz;
    const h = (i: number, k: number): number => g.heights[k * g.nx + i] ?? 0;
    return (h(ix, iz) * (1 - tx) + h(ix + 1, iz) * tx) * (1 - tz) + (h(ix, iz + 1) * (1 - tx) + h(ix + 1, iz + 1) * tx) * tz;
  }
  return 0;
}

describe("collider pack reader: synthetic packs", () => {
  const S = 51;
  const field = (ix: number, iz: number, f: (i: number, k: number) => number): WorldColliders["tiles"][number]["ground"] => {
    const heights: number[] = [];
    const water: number[] = [];
    for (let k = 0; k < S; k++) {
      for (let i = 0; i < S; i++) {
        heights.push(f(ix * 50 + i, iz * 50 + k));
        water.push((i + k) % 7 === 0 ? 1 : 0);
      }
    }
    return { x0: ix * 500, z0: iz * 500, cellSizeM: 10, nx: S, nz: S, heights, water };
  };
  // Heights on the global lattice, so neighbours repeat their shared border exactly (as the pipeline's do).
  const lattice = (gi: number, gk: number): number => Math.round((Math.sin(gi * 0.37) * 40 + Math.cos(gk * 0.21) * 25 + 60) * 100) / 100;
  const sample: WorldColliders = {
    origin: { lat: ORIGIN.lat, lon: ORIGIN.lon },
    tileSizeM: 500,
    tiles: [
      {
        tileId: "t-1_-1",
        ix: -1,
        iz: -1,
        ground: field(-1, -1, lattice),
        buildings: [
          { id: "201006.0000001", footprint: [[-400, -400], [-0.01, -400], [-0.01, -390.5], [-400, -390.5]], baseY: 3.21, topY: 9.99 },
          { id: "201006.0000001-2", footprint: [[-10, -10], [-9, -10], [-9, -9]], baseY: -2.5, topY: 0 },
        ],
      },
      { tileId: "t0_-1", ix: 0, iz: -1, ground: field(0, -1, lattice), buildings: [] },
      {
        tileId: "t-1_0",
        ix: -1,
        iz: 0,
        ground: field(-1, 0, lattice),
        buildings: [{ id: "201006.9999999-3-tower", footprint: [[-327.68, 0], [327.67, 0], [0, 327.68]], baseY: 280.5, topY: 600.12 }],
      },
      { tileId: "t0_0", ix: 0, iz: 0, ground: field(0, 0, lattice), buildings: [{ id: "201006.0123456", footprint: [[1, 1], [2, 1], [2, 2], [1, 2]], baseY: 0.03, topY: 4 }] },
    ],
  };
  const bytes = encodeWorldColliders(sample);

  it("round-trips through the pipeline's encoder: ids, parts, towers, long edges, negative coordinates, water bits", () => {
    const pack = decodeColliderPack(bytes);
    expect(pack.origin).toEqual(sample.origin);
    expect(pack.tileSizeM).toBe(500);
    expect(pack.tiles).toEqual(sample.tiles);
  });

  it("decodes to exactly the pipeline's reference reader", () => {
    expect(decodeColliderPack(bytes)).toEqual(decodeWorldColliders(bytes));
  });

  it("decodes plain data: arrays and numbers only, JSON round-trips unchanged", () => {
    const pack = decodeColliderPack(bytes);
    expect(JSON.parse(JSON.stringify(pack))).toEqual(pack);
    expect(Array.isArray(pack.tiles[0]!.ground.heights)).toBe(true);
  });

  it("reads from a view into a larger buffer (a slice of a pack file)", () => {
    const big = new Uint8Array(bytes.byteLength + 13);
    big.set(bytes, 7);
    expect(decodeColliderPack(big.subarray(7, 7 + bytes.byteLength))).toEqual(decodeColliderPack(bytes));
  });

  it("refuses a foreign, newer, truncated or inconsistent file", () => {
    const bad = bytes.slice();
    bad[0] = 0x58;
    expect(() => decodeColliderPack(bad)).toThrow(/magic/);
    const newer = bytes.slice();
    new DataView(newer.buffer).setUint16(4, 2, true);
    expect(() => decodeColliderPack(newer)).toThrow(/version 2/);
    expect(() => decodeColliderPack(bytes.slice(0, 40))).toThrow(/truncated/);
    expect(() => decodeColliderPack(bytes.slice(0, bytes.byteLength - 8))).toThrow(/truncated|vertex/);
    const lying = bytes.slice();
    new DataView(lying.buffer).setUint32(64 + 8, 99, true); // tile 0 claims 99 buildings
    expect(() => decodeColliderPack(lying)).toThrow();
  });

  it("opens to the same tiles as it decodes to, each house made when somebody asks for it, and only once", () => {
    const { tiles } = openColliderPack(bytes);
    const plain = decodeColliderPack(bytes).tiles;
    expect(tiles.every(housesPacked)).toBe(true);
    expect(plain.some(housesPacked)).toBe(false);
    expect(tiles.map(housesCount)).toEqual([2, 0, 1, 1]);
    expect(tiles.map(housesReach)).toEqual(plain.map(housesReach));
    expect(tiles.map(housesReach)).toEqual([[-400, -400, -0.01, -9], null, [-327.68, 0, 327.67, 327.68], [1, 1, 2, 2]]);
    expect(tiles.map(housesBoxes)).toEqual(plain.map(housesBoxes));
    expect(made(tiles)).toBe(0);
    const second = houseAt(tiles[0]!, 1);
    expect(second).toEqual(plain[0]!.buildings[1]);
    expect(tiles.map(housesMade)).toEqual([1, 0, 0, 0]);
    expect(tiles[0]!.buildings[1]).toBe(second);
    expect(tiles[0]!.buildings).toBe(tiles[0]!.buildings);
    expect(tiles.map(housesMade)).toEqual([2, 0, 0, 0]);
    expect(JSON.parse(JSON.stringify(tiles.map((t) => t.buildings)))).toEqual(plain.map((t) => t.buildings));
    expect(tiles.map((t) => ({ ...t, ground: listed(t.ground) }))).toEqual(plain);
    expect(made(tiles)).toBe(4);
  });

  it("opens with the water mask as bytes: the same answers, an eighth of the memory", () => {
    const { tiles } = openColliderPack(bytes);
    const plain = decodeColliderPack(bytes).tiles;
    expect(tiles.map((t) => t.ground.water instanceof Uint8Array)).toEqual([true, true, true, true]);
    expect(tiles.map((t) => [...t.ground.water])).toEqual(plain.map((t) => t.ground.water));
    expect(plain.some((t) => (t.ground.water as number[]).includes(1))).toBe(true);
  });

  it("opens with the heights packed: the same numbers whenever somebody asks, and no list while nobody does", () => {
    const { tiles } = openColliderPack(bytes);
    const plain = decodeColliderPack(bytes).tiles;
    const [a, b, c] = tiles.map((t) => t.ground);
    restGrounds(); // (twice: the lists of the packs that other tests opened)
    restGrounds();
    const first = a!.heights;
    expect(Array.isArray(first)).toBe(true);
    expect(a!.heights).toBe(first);
    expect(tiles.map((t) => t.ground.heights)).toEqual(plain.map((t) => t.ground.heights));
    // Every list was asked for since the last call: all stay. Then only the one that is still in use.
    expect(restGrounds()).toBe(0);
    expect(a!.heights).toBe(first);
    expect(restGrounds()).toBe(3);
    expect(a!.heights).toBe(first);
    expect(b!.heights).toEqual(plain[1]!.ground.heights);
    // `most`: a few lists a call.
    expect(tiles.map((t) => t.ground.heights)).toEqual(plain.map((t) => t.ground.heights));
    restGrounds();
    expect([restGrounds(1), restGrounds(1), restGrounds(2), restGrounds()]).toEqual([1, 1, 2, 0]);
    // A list that a grade wrote into stays, and a copy of a ground has its numbers.
    const graded = c!.heights;
    setHeight(c!, 7, 12.345678);
    restGrounds();
    restGrounds();
    expect(c!.heights).toBe(graded);
    expect(c!.heights[7]).toBe(12.345678);
    expect({ ...tiles[3]!.ground }.heights).toEqual(plain[3]!.ground.heights);
    // Heights that somebody puts in the place of a list stay too, also when the list was written into before.
    const other = b!.heights.map((h) => h + 1);
    setHeight(b!, 7, 12.345678);
    b!.heights = other;
    restGrounds();
    restGrounds();
    expect(b!.heights).toBe(other);
    b!.heights = [...plain[1]!.ground.heights];
    expect(Object.keys(a!).sort()).toEqual(Object.keys(plain[0]!.ground).sort());
    expect(heightOnField(b!, 123.4, -77.7)).toBe(heightOnField(plain[1]!.ground, 123.4, -77.7));
  });

  it("finds houses by id and leaves the others packed", () => {
    const { tiles } = openColliderPack(bytes);
    const plain = decodeColliderPack(bytes).tiles;
    const ids = new Set(["201006.0000001-2", "201006.0123456", "201006.9999999", "201006.9999999-3-tower", "201006.0000002", "not-an-id", "201006.x"]);
    for (const [i, t] of tiles.entries()) expect(housesIn(t, ids)).toEqual(housesIn(plain[i]!, ids));
    expect(tiles.map((t) => housesIn(t, ids).map((b) => b.id))).toEqual([["201006.0000001-2"], [], ["201006.9999999-3-tower"], ["201006.0123456"]]);
    expect(tiles.map(housesMade)).toEqual([1, 0, 1, 1]);
    expect(housesIn(tiles[0], new Set(["201006.0000001-2", "201006.0000001"]))).toEqual(tiles[0]!.buildings); // (the tile's order)
    expect(housesIn(tiles[0], ids)[0]).toBe(tiles[0]!.buildings[1]);
    const places = (all: typeof tiles) => all.map((t) => { const at: number[] = []; eachHouseIn(t, ids, (b, i) => at.push(t.buildings[i] === b ? i : -1)); return at; });
    expect([places(tiles), places(plain)]).toEqual([[[1], [], [0], [0]], [[1], [], [0], [0]]]);
    expect([housesIn(undefined, ids), housesIn(null, ids)]).toEqual([[], []]);
  });

  it("tells a map the outline and the height of a house without making it", () => {
    const plain = decodeColliderPack(bytes).tiles, tiles = openColliderPack(bytes).tiles;
    let seen = 0;
    tiles.forEach((tile, t) => {
      const plans = housePlans(tile)!, houses = plain[t]!.buildings;
      expect(plans.count).toBe(houses.length);
      houses.forEach((house, i) => {
        const xs = house.footprint.map((p) => p[0]), zs = house.footprint.map((p) => p[1]);
        expect(plans.outline(i)).toEqual(house.footprint);
        expect([plans.corners(i), plans.height(i), plans.known(i)]).toEqual([house.footprint.length, house.topY - house.baseY, undefined]);
        expect([...plans.boxes.subarray(i * 4, i * 4 + 4)].map((v) => v / 100)).toEqual([Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)]);
        seen++;
      });
      expect(housesMade(tile)).toBe(0);
      if (houses.length) {
        const real = houseAt(tile, 0);
        expect(plans.known(0)).toBe(real);
        expect(plans.outline(0)).toBe(real.footprint);
      }
    });
    expect(seen).toBeGreaterThan(2);
    expect(plain.map(housePlans).every((plans) => plans === null)).toBe(true);
  });

  it("gives a tile another ground without asking for its houses, which both tiles share", () => {
    const [tile] = openColliderPack(bytes).tiles;
    const plain = decodeColliderPack(bytes).tiles[0]!;
    const ground = { ...tile!.ground, heights: tile!.ground.heights.map((h) => h + 1) };
    const higher = tileWith(tile!, { ground });
    expect([housesMade(tile!), housesMade(higher), housesPacked(higher), housesCount(higher)]).toEqual([0, 0, true, 2]);
    expect(higher.ground).toBe(ground);
    expect(listed(tile!.ground)).toEqual(plain.ground);
    expect(higher.buildings).toBe(tile!.buildings);
    expect({ ...higher }).toEqual({ ...plain, ground });
    expect(tileWith(plain, { ground })).toEqual({ ...plain, ground });
    // A copy with houses of its own is a plain tile.
    const other = { ...tile!, buildings: [] };
    expect([housesPacked(other), housesCount(other), housesReach(other)]).toEqual([false, 0, null]);
  });

  it("gives a tile a second time from the same bytes, for somebody who changes it in another way", () => {
    const plain = decodeColliderPack(bytes).tiles;
    const asked: string[] = [];
    const { tiles } = openColliderPack(bytes, (record, id) => { asked.push(`${record} ${id}`); return { use: `use ${record}` }; });
    const first = houseAt(tiles[0]!, 0);
    setHeight(tiles[0]!.ground, 7, 99.5);
    // The same houses and heights as the pack has them, in objects of their own.
    const again = tiles.map((tile) => tileAgain(tile)!);
    expect([made(again), again.every(housesPacked), again.map(housesReach)]).toEqual([0, true, plain.map(housesReach)]);
    expect(again.map((t) => ({ ...t, ground: listed(t.ground) }))).toEqual(plain);
    expect(again[0]!.buildings[0]).not.toBe(first);
    expect([made(tiles), tiles[0]!.ground.heights[7]]).toEqual([1, 99.5]);
    setHeight(again[1]!.ground, 3, -5);
    expect(tiles[1]!.ground.heights[3]).toBe(plain[1]!.ground.heights[3]);
    // `told`: with what the survey says of each house. It is asked for when the house is made, and no other tile shows it.
    expect(asked).toEqual([]);
    const told = tiles.map((tile) => tileAgain(tile, true)!);
    expect(houseAt(told[2]!, 0)).toEqual({ ...plain[2]!.buildings[0], meta: { use: "use 2" } });
    expect(asked).toEqual(["2 201006.9999999-3-tower"]);
    let record = 0;
    expect(told.map((t) => t.buildings)).toEqual(plain.map((t) => t.buildings.map((house) => ({ ...house, meta: { use: `use ${record++}` } }))));
    expect(tiles.map((t) => t.buildings)).toEqual(plain.map((t) => t.buildings));
    // A tile that stands on another one's ground gets that ground again.
    const mixed = tileAgain(tileWith(tiles[3]!, { ground: tiles[0]!.ground }))!;
    expect([mixed.buildings, listed(mixed.ground)]).toEqual([plain[3]!.buildings, plain[0]!.ground]);
    // A pack that was opened without them has no facts to tell, and a decoded tile has no pack behind it.
    expect(tileAgain(openColliderPack(bytes).tiles[0]!, true)).toBeNull();
    expect(() => tileAgain(plain[0]!)).toThrow(/t-1_-1 is no tile of an opened pack/);
  });

  it("gives a tile more houses without asking for its own: the same answers as a plain tile with them", () => {
    const [tile] = openColliderPack(bytes).tiles;
    const plain = decodeColliderPack(bytes).tiles[0]!;
    // (corners finer than a centimetre, one of them outside of the tile's own houses)
    const more = [
      { id: "new-1", footprint: [[900.123, 3.337], [910.5, 3.337], [910.5, 12.0004]] as [number, number][], baseY: 3, topY: 41.1 },
      { id: "new-2", footprint: [[1, 1], [2, 1], [2, 2.5]] as [number, number][], baseY: 2.5, topY: 9 },
    ];
    const packed = tileWithMore(tile!, more);
    const listedAll = tileWithMore(plain, more);
    expect(listedAll).toEqual({ ...plain, buildings: [...plain.buildings, ...more] });
    expect([housesPacked(packed), housesCount(packed), housesMade(packed), housesMade(tile!)]).toEqual([true, 4, 2, 0]);
    expect([...housesBoxes(packed)]).toEqual([...housesBoxes(listedAll)]);
    expect(housesReach(packed)).toEqual(housesReach(listedAll));
    const ids = new Set(["new-2", "201006.0000001-2"]);
    expect(housesIn(packed, ids)).toEqual(housesIn(listedAll, ids));
    expect(housesIn(packed, ids).map((b) => b.id)).toEqual(["201006.0000001-2", "new-2"]);
    expect([housesMade(packed), housesMade(tile!)]).toEqual([3, 1]);
    expect([houseAt(packed, 3), houseAt(packed, 1)]).toEqual([more[1], plain.buildings[1]]);
    // Another ground, and houses once more: the first ones are still the same objects.
    const ground = { ...tile!.ground };
    const again = tileWithMore(tileWith(packed, { ground }), [{ ...more[0]!, id: "new-3" }]);
    expect([again.ground === ground, housesPacked(again), housesCount(again), housesMade(again)]).toEqual([true, true, 5, 4]);
    expect(again.buildings.map((b) => b.id)).toEqual([...listedAll.buildings.map((b) => b.id), "new-3"]);
    expect(again.buildings[1]).toBe(tile!.buildings[1]);
    expect(packed.buildings).toBe(packed.buildings);
    expect({ ...packed, ground: plain.ground }).toEqual(listedAll); // (an opened tile keeps its water mask as bytes)
  });

  it("refuses the same broken files when it opens them, not when somebody asks for a house", () => {
    for (const [at, value] of [[0, 0x58], [4, 2]] as const) {
      const bad = bytes.slice();
      bad[at] = value;
      expect(() => openColliderPack(bad)).toThrow();
    }
    expect(() => openColliderPack(bytes.slice(0, 40))).toThrow(/truncated/);
    expect(() => openColliderPack(bytes.slice(0, bytes.byteLength - 8))).toThrow(/truncated|vertex/);
    const lying = bytes.slice();
    new DataView(lying.buffer).setUint32(64 + 8, 99, true);
    expect(() => openColliderPack(lying)).toThrow();
  });

  it("keeps its own copy of the houses: the caller may use the buffer again", () => {
    const buffer = bytes.slice();
    const { tiles } = openColliderPack(buffer);
    buffer.fill(0);
    expect(tiles.map((t) => t.buildings)).toEqual(sample.tiles.map((t) => t.buildings));
  });

  it("lets go of the pack: only the houses' part stays in memory", async () => {
    setFlagsFromString("--expose-gc");
    const gc = runInNewContext("gc") as () => void;
    const open = () => {
      const own = bytes.slice();
      return { tiles: openColliderPack(own).tiles, pack: new WeakRef(own.buffer) };
    };
    const { tiles, pack } = open();
    for (let i = 0; i < 20 && pack.deref(); i++) {
      await new Promise((resolve) => setTimeout(resolve, 5));
      gc();
    }
    expect(pack.deref()).toBeUndefined();
    expect(tiles.map((t) => t.buildings)).toEqual(sample.tiles.map((t) => t.buildings));
  });

  it("indexes ground by floor(x / 500), floor(z / 500): the same heights as scanning every tile, borders and corners included", () => {
    const tiles = decodeColliderPack(bytes).tiles;
    const world = buildWorld(tiles);
    expect(world.tileGround).not.toBeNull();
    expect(world.tileGround!.size).toBe(4);
    expect(world.tileGround!.get(cellKey(-1, 0))).toBe(tiles[2]!.ground);
    let n = 0;
    for (let x = -520; x <= 520; x += 2.5) {
      for (let z = -520; z <= 520; z += 2.5) {
        expect(groundHeight(world, x, z), `${x},${z}`).toBe(scanGround(tiles, x, z));
        n++;
      }
    }
    // Every border and corner of the 2 x 2 block, and the far borders where no tile follows.
    for (const x of [-500, -250, 0, 250, 500]) for (const z of [-500, -250, 0, 250, 500]) expect(groundHeight(world, x, z)).toBe(scanGround(tiles, x, z));
    expect(groundHeight(world, 500, 500)).toBe(lattice(50, 50));
    expect(groundHeight(world, 600, 0)).toBe(0);
    expect(n).toBeGreaterThan(170_000);
  });

  it("keeps the first-in-id-order scan for hand-made worlds whose heightfields are not tile-aligned", () => {
    const g: Heightfield = { x0: -30, z0: -30, cellSizeM: 10, nx: 7, nz: 7, heights: Array.from({ length: 49 }, (_, i) => i / 10) };
    const tiles: TileCollider[] = [{ tileId: "hill", buildings: [], ground: g }];
    const world = buildWorld(tiles);
    expect(world.tileGround).toBeNull();
    for (let x = -40; x <= 40; x += 1.5) for (let z = -40; z <= 40; z += 1.5) expect(groundHeight(world, x, z)).toBe(scanGround(tiles, x, z));
  });
});

describe.skipIf(!sfPresent)("collider pack reader: the committed sf pack", () => {
  const manifest = sfPresent ? readJson<{ worldColliders: string; tiles: Array<{ id: string; collider: string }> }>(`${SF}/manifest.json`) : null;
  const bytes = sfPresent ? new Uint8Array(readFileSync(join(ROOT, SF, manifest!.worldColliders))) : new Uint8Array();

  it(
    "decodes the whole city exactly as the pipeline's reader does, in manifest order",
    () => {
      const ours = decodeColliderPack(bytes);
      const ref = decodeWorldColliders(bytes);
      expect(ours.tiles.map((t) => t.tileId)).toEqual(manifest!.tiles.map((t) => t.id));
      expect(ours.tiles.length).toBe(ref.tiles.length);
      ours.tiles.forEach((t, i) => expect(t, t.tileId).toEqual(ref.tiles[i]));
      expect(ours.tiles.reduce((s, t) => s + t.buildings.length, 0)).toBeGreaterThan(170_000);
    },
    SF_RUN_MS,
  );

  it(
    "opens the whole city to the same houses as it decodes to",
    () => {
      const { tiles } = openColliderPack(bytes);
      const plain = decodeColliderPack(bytes).tiles;
      expect(made(tiles)).toBe(0);
      // Every 50th house alone and by its id, from all over the city.
      const ids = new Set(plain.flatMap((t) => t.buildings.filter((_, i) => i % 50 === 0).map((b) => b.id)));
      let n = 0;
      plain.forEach((t, i) => {
        const some = t.buildings.filter((b) => ids.has(b.id));
        expect(housesIn(tiles[i], ids), t.tileId).toEqual(some);
        expect(housesMade(tiles[i]!)).toBe(some.length);
        n += some.length;
      });
      expect(n).toBeGreaterThan(3_500);
      plain.forEach((t, i) => {
        expect([housesCount(tiles[i]!), housesReach(tiles[i]!)], t.tileId).toEqual([housesCount(t), housesReach(t)]);
        expect(housesBoxes(tiles[i]!), t.tileId).toEqual(housesBoxes(t));
        expect(tiles[i]!.buildings, t.tileId).toEqual(t.buildings);
      });
    },
    SF_RUN_MS,
  );

  it(
    "matches the per-tile JSON colliders (minus meta) on a spread of tiles, and builds the same world",
    () => {
      const pack = decodeColliderPack(bytes);
      const picks = manifest!.tiles.map((_, i) => i).filter((i) => i % 37 === 0);
      const json: TileCollider[] = [];
      for (const i of picks) {
        const c = readJson<TileCollider & { buildings: Array<TileCollider["buildings"][number] & { meta?: unknown }> }>(`${SF}/${manifest!.tiles[i]!.collider}`);
        const t = pack.tiles[i]!;
        expect(t.tileId).toBe(c.tileId);
        expect(t.ground).toEqual(c.ground);
        expect(t.buildings).toEqual(c.buildings.map((b) => ({ id: b.id, footprint: b.footprint, baseY: b.baseY, topY: b.topY })));
        json.push(c);
      }
      const fromPack: World = buildWorld(picks.map((i) => pack.tiles[i]!));
      const fromJson: World = buildWorld(json);
      for (const t of json) {
        const g = t.ground!;
        for (let k = 0; k <= 20; k++) {
          const x = g.x0 + k * 25 + 0.37;
          const z = g.z0 + ((k * 7) % 21) * 25 + 0.11;
          expect(groundHeight(fromPack, x, z)).toBe(groundHeight(fromJson, x, z));
          expect(circleBlocked(fromPack, x, z, 1.2)).toBe(circleBlocked(fromJson, x, z, 1.2));
        }
      }
    },
    SF_RUN_MS,
  );

  it(
    "gives the city a tile-indexed ground: every pack tile is aligned to its 500 m tile",
    () => {
      const pack = decodeColliderPack(bytes);
      const world = buildWorld(pack.tiles);
      expect(world.tileGround).not.toBeNull();
      expect(world.tileGround!.size).toBe(pack.tiles.length);
      for (const t of pack.tiles) expect(world.tileGround!.get(cellKey(t.ix, t.iz))).toBe(t.ground);
      // A point in a tile reads that tile's lattice; outside every tile the ground is sea level.
      const t = pack.tiles[100]!;
      expect(groundHeight(world, t.ix * TILE_SIZE_M + 10, t.iz * TILE_SIZE_M + 20)).toBe(t.ground.heights[2 * 51 + 1]);
      expect(groundHeight(world, 50_000, 50_000)).toBe(0);
      // 20,000 seeded points over the whole city, half of them snapped to tile borders and
      // corners: the index answers exactly what scanning every tile answers.
      let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
      for (const p of pack.tiles) {
        minX = Math.min(minX, p.ix * TILE_SIZE_M);
        maxX = Math.max(maxX, (p.ix + 1) * TILE_SIZE_M);
        minZ = Math.min(minZ, p.iz * TILE_SIZE_M);
        maxZ = Math.max(maxZ, (p.iz + 1) * TILE_SIZE_M);
      }
      let seed = 2026;
      const rnd = (): number => (seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296;
      for (let i = 0; i < 20_000; i++) {
        let x = minX - 50 + rnd() * (maxX - minX + 100);
        let z = minZ - 50 + rnd() * (maxZ - minZ + 100);
        if (i % 2 === 1) x = Math.round(x / TILE_SIZE_M) * TILE_SIZE_M;
        if (i % 4 >= 2) z = Math.round(z / TILE_SIZE_M) * TILE_SIZE_M;
        expect(groundHeight(world, x, z), `${x},${z}`).toBe(scanGround(pack.tiles, x, z));
      }
    },
    SF_RUN_MS,
  );
});
