// The building index of a world whose houses are packed (src/sim/house-cells.ts): it answers what
// the index of a world of plain tiles answers, cell for cell and in the same order, and makes
// only the houses of the cells that somebody asks for.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { encodeWorldColliders } from "../../pipeline/lib/world-colliders.ts";
import { ORIGIN } from "../../src/geo/project.ts";
import { copyCells, HouseCells, housesInCell } from "../../src/sim/house-cells.ts";
import {
  buildWorld,
  cellKey,
  circleBlocked,
  decodeColliderPack,
  groundHeight,
  housesMade,
  openColliderPack,
  segmentBlocked,
  type BuildingCollider,
  type TileCollider,
  type World,
} from "../../src/sim/index.ts";
import { ROOT, worldExists } from "../helpers.ts";
import { SF_RUN_MS } from "./fixtures.ts";

const made = (tiles: readonly TileCollider[]): number => tiles.reduce((n, t) => n + housesMade(t), 0);
const random = (seed: number) => (): number => (seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296;

/** 4 x 3 tiles round the origin with 60 houses each, some of them far over the edge of their tile. */
function town(): Uint8Array {
  const rnd = random(7);
  const tiles = [];
  for (let iz = -2; iz <= 0; iz++) {
    for (let ix = -2; ix <= 1; ix++) {
      const buildings: BuildingCollider[] = Array.from({ length: 60 }, (_, i) => {
        const x = Math.round((ix + rnd()) * 50_000), z = Math.round((iz + rnd()) * 50_000);
        const w = Math.round(rnd() * (i % 9 ? 3_000 : 14_000)), d = Math.round(rnd() * (i % 7 ? 3_000 : 14_000));
        return { id: `201006.${String(1000 + i).padStart(7, "0")}`, footprint: [[x / 100, z / 100], [(x + w) / 100, z / 100], [(x + w) / 100, (z + d) / 100], [x / 100, (z + d) / 100]], baseY: 0, topY: 5 + i };
      });
      const flat = Array.from({ length: 51 * 51 }, () => 0);
      tiles.push({ tileId: `t${ix}_${iz}`, ix, iz, buildings, ground: { x0: ix * 500, z0: iz * 500, cellSizeM: 10, nx: 51, nz: 51, heights: flat, water: flat } });
    }
  }
  return encodeWorldColliders({ origin: { lat: ORIGIN.lat, lon: ORIGIN.lon }, tileSizeM: 500, tiles });
}

/** Every cell of both worlds: the same houses, the same boxes, the same order. */
function sameIndex(packed: World, plain: World): void {
  expect([...packed.cells.keys()]).toEqual([...plain.cells.keys()]);
  expect([...packed.cellBoxes.keys()]).toEqual([...plain.cellBoxes.keys()]);
  expect([packed.cells.size, packed.cellBoxes.size]).toEqual([plain.cells.size, plain.cellBoxes.size]);
  for (const [key, list] of plain.cells) {
    const mine = packed.cells.get(key)!;
    if (mine.length !== list.length || mine.some((b, i) => b.id !== list[i]!.id)) expect(mine).toEqual(list);
    const boxes = plain.cellBoxes.get(key)!, own = packed.cellBoxes.get(key)!;
    if (own.length !== boxes.length || boxes.some((v, i) => v !== own[i])) expect(own).toEqual(boxes);
  }
}

describe("building index of packed houses", () => {
  const bytes = town();
  const worlds = () => ({ packed: buildWorld(openColliderPack(bytes).tiles), plain: buildWorld(decodeColliderPack(bytes).tiles) });

  it("holds the same houses and boxes as the index of plain tiles, in the same order", () => {
    const { packed, plain } = worlds();
    expect(packed.cells).toBeInstanceOf(HouseCells);
    expect(plain.cells).not.toBeInstanceOf(HouseCells);
    sameIndex(packed, plain);
    expect([...packed.cells.entries()]).toEqual([...plain.cells.entries()]);
    expect([...packed.cells]).toEqual([...plain.cells]);
    expect([...packed.cells.values()]).toEqual([...plain.cells.values()]);
    const seen: Array<[number, number]> = [];
    packed.cells.forEach((list, key, map) => { expect(map).toBe(packed.cells); seen.push([key, list.length]); });
    expect(seen).toEqual([...plain.cells].map(([key, list]) => [key, list.length]));
    for (const [cx, cz] of [[-21, 0], [20, 0], [0, 10], [1000, 1000], [-1000, 3]] as const) {
      expect([packed.cells.get(cellKey(cx, cz)), packed.cells.has(cellKey(cx, cz)), housesInCell(packed.cells, cellKey(cx, cz))])
        .toEqual([plain.cells.get(cellKey(cx, cz)), plain.cells.has(cellKey(cx, cz)), housesInCell(plain.cells, cellKey(cx, cz))]);
    }
  });

  it("makes the houses of the cells that are asked for, and no others", () => {
    const { packed, plain } = worlds();
    expect(made(packed.tiles)).toBe(0);
    // Counting, looking for a cell, its boxes and going through the keys make none.
    let n = 0;
    for (const [key, list] of plain.cells) {
      expect(housesInCell(packed.cells, key)).toBe(list.length);
      expect(packed.cells.has(key)).toBe(true);
      expect(packed.cellBoxes.get(key)!.length).toBe(list.length * 4);
      n = Math.max(n, list.length);
    }
    expect(packed.cells.size).toBe(plain.cells.size);
    expect(made(packed.tiles)).toBe(0);
    const [key, list] = [...plain.cells].find(([, l]) => l.length === n)!;
    const mine = packed.cells.get(key)!;
    expect(mine).toEqual(list);
    expect(made(packed.tiles)).toBe(n);
    // The same list and the same houses for everybody, also through the tiles.
    expect(packed.cells.get(key)).toBe(mine);
    const all = new Set(packed.tiles.flatMap((t) => t.buildings));
    expect(mine.every((b) => all.has(b))).toBe(true);
  });

  it("is a Map: cells are set, deleted and cleared, and a copy goes its own way", () => {
    const { packed, plain } = worlds();
    const { cells } = packed;
    const [a, b, c] = [...plain.cells.keys()];
    const house: BuildingCollider = { id: "new", footprint: [[0, 0], [1, 0], [1, 1]], baseY: 0, topY: 1 };
    const copy = copyCells(cells);
    copy.set(a!, [house]);
    copy.set(cellKey(900, 900), [house, house]);
    expect(copy.delete(b!)).toBe(true);
    expect(copy.delete(b!)).toBe(false);
    expect(copy.delete(cellKey(901, 901))).toBe(false);
    expect([copy.get(a!), copy.get(b!), copy.has(b!), housesInCell(copy, a!), housesInCell(copy, b!), housesInCell(copy, cellKey(900, 900))]).toEqual([[house], undefined, false, 1, 0, 2]);
    // As in a plain Map: a cell that is set again keeps its place, a new one stands at the end.
    const same = new Map(plain.cells);
    same.set(a!, [house]);
    same.set(cellKey(900, 900), [house, house]);
    same.delete(b!);
    expect([...copy]).toEqual([...same]);
    expect(copy.size).toBe(same.size);
    copy.set(b!, [house]);
    expect(copy.get(b!)).toEqual([house]);
    // The first map has not changed.
    expect([cells.get(a!), cells.get(b!), cells.get(cellKey(900, 900))]).toEqual([plain.cells.get(a!), plain.cells.get(b!), undefined]);
    // A copy of the copy keeps its changes.
    const again = copyCells(copy);
    expect([again.get(a!), again.get(b!), again.get(c!)]).toEqual([[house], [house], plain.cells.get(c!)]);
    copy.clear();
    expect([copy.size, copy.get(c!), [...copy]]).toEqual([0, undefined, []]);
    expect(again.get(c!)).toEqual(plain.cells.get(c!));
    copy.set(c!, [house]);
    expect([...copy]).toEqual([[c, [house]]]);
    // A plain map is copied as one.
    expect(copyCells(plain.cells)).toEqual(plain.cells);
    expect(copyCells(plain.cells)).not.toBeInstanceOf(HouseCells);
  });

  it("turns into another index at once: whoever holds the map sees the new cells", () => {
    const { packed, plain } = worlds();
    const start = buildWorld(openColliderPack(bytes).tiles.slice(0, 3));
    const held = start.cells as HouseCells<BuildingCollider[]>;
    const far = [...plain.cells.keys()].at(-1)!;
    expect(held.get(far)).toBeUndefined();
    held.become(packed.cells as HouseCells<BuildingCollider[]>);
    (start.cellBoxes as HouseCells<Float64Array>).become(packed.cellBoxes as HouseCells<Float64Array>);
    expect(held.get(far)).toEqual(plain.cells.get(far));
    sameIndex(start, plain);
  });

  it("answers the questions of the simulation as a world of plain tiles does", () => {
    const { packed, plain } = worlds();
    const rnd = random(3);
    let hits = 0;
    for (let i = 0; i < 4_000; i++) {
      const x = -1_100 + rnd() * 2_200, z = -1_100 + rnd() * 1_700;
      const blocked = circleBlocked(plain, x, z, 2);
      expect(circleBlocked(packed, x, z, 2), `${x},${z}`).toBe(blocked);
      expect(segmentBlocked(packed, x, z, x + 60, z - 40), `${x},${z}`).toBe(segmentBlocked(plain, x, z, x + 60, z - 40));
      if (blocked) hits++;
    }
    expect(hits).toBeGreaterThan(300);
  });
});

describe.skipIf(!worldExists("sf"))("building index of the committed sf pack", () => {
  it(
    "is the index of plain tiles for the whole city, and a mile of the Embarcadero makes one house in a hundred",
    () => {
      const bytes = new Uint8Array(readFileSync(join(ROOT, "public/tiles/sf/world.colliders.bin")));
      const packed = buildWorld(openColliderPack(bytes).tiles), plain = buildWorld(decodeColliderPack(bytes).tiles);
      for (let s = 0; s <= 1_600; s += 4) {
        const x = -s * 0.6, z = -s * 0.8;
        expect(circleBlocked(packed, x, z, 12)).toBe(circleBlocked(plain, x, z, 12));
        expect(groundHeight(packed, x, z)).toBe(groundHeight(plain, x, z));
      }
      expect(made(packed.tiles)).toBeGreaterThan(20);
      expect(made(packed.tiles)).toBeLessThan(1_800);
      sameIndex(packed, plain);
    },
    SF_RUN_MS,
  );
});
