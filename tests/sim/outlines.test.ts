// The packed outlines (src/sim/outlines.ts): a building from the city pack looks and acts like one
// with a plain list, and the loops over the packed ring give the answers of the loops over the list.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { decodeWorldColliders } from "../../pipeline/lib/world-colliders.ts";
import {
  buildWorld,
  circleBlocked,
  circleBlockedBand,
  circleTouchesPolygon,
  decodeColliderPack,
  pointInPolygon,
  resolveCircle,
  segmentBlocked,
  surfaceHeight,
  type BuildingCollider,
} from "../../src/sim/index.ts";
import { anySideOfRing, circleTouchesRing, isPacked, outlineOf, packedBuilding, pointInRing, ringBox, type Rings } from "../../src/sim/outlines.ts";
import { ROOT, worldExists } from "../helpers.ts";
import { SF_RUN_MS } from "./fixtures.ts";

/** An L, a sliver that crosses zero, and a triangle, in whole centimetres. */
const SHAPES = [
  [[0, 0], [1200, 0], [1200, 433], [517, 433], [517, 981], [0, 981]],
  [[-13, -7], [29, -7], [29, 11], [-13, 11]],
  [[-32768, 5], [71234, 9], [3, 65535]],
];
const rings: Rings = {
  corners: Int32Array.from(SHAPES.flat(2)),
  starts: Uint32Array.from([0, 6, 10, 13]),
};
const listOf = (ring: number): Array<[number, number]> => SHAPES[ring]!.map(([x, z]) => [x! / 100, z! / 100]);
const packed = (ring = 0): BuildingCollider => packedBuilding(rings, ring, `b${ring}`, 1.25, 9.5);
const plain = (ring = 0): BuildingCollider => ({ id: `b${ring}`, footprint: listOf(ring), baseY: 1.25, topY: 9.5 });

/** The same numbers in every run. */
function dice(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe("a packed building acts like a plain one", () => {
  it("has the same keys, JSON, copies and comparisons", () => {
    expect(Object.keys(packed())).toEqual(["id", "footprint", "baseY", "topY"]);
    expect(JSON.stringify(packed(1))).toBe(JSON.stringify(plain(1)));
    expect({ ...packed(2) }).toStrictEqual(plain(2));
    expect(structuredClone(packed(2))).toStrictEqual(plain(2));
    expect(packed(2)).toStrictEqual(plain(2));
    expect(Object.getPrototypeOf(packed())).toBe(Object.prototype);
  });

  it("makes its list at the first read and keeps it, with every change to it", () => {
    const b = packed();
    expect(isPacked(b)).toBe(true);
    const list = b.footprint;
    expect(list).toEqual(listOf(0));
    expect(isPacked(b)).toBe(false);
    expect(b.footprint).toBe(list);
    expect(b.footprint[2]).toBe(list[2]);
    list[1] = [99, 98];
    expect(b.footprint[1]).toEqual([99, 98]);
    expect(outlineOf(b)).toBe(list);
    expect(packed().footprint[1]).toEqual([12, 0]); // (the pack's corners are not touched)
  });

  it("takes another list", () => {
    const b = packed(), other: Array<[number, number]> = [[1, 1], [2, 1], [2, 2]];
    b.footprint = other;
    expect(b.footprint).toBe(other);
    expect(isPacked(b)).toBe(false);
    expect(outlineOf(b)).toBe(other);
  });

  it("gives a copy a list of its own rights: the copy never reads the pack again", () => {
    const b = packed(), copy = { ...b, topY: 3 };
    expect(isPacked(copy)).toBe(false);
    copy.footprint = [[5, 5], [6, 5], [6, 6]];
    expect(b.footprint).toEqual(listOf(0));
  });

  it("hands its outline to a building of another pack, property by property", () => {
    const other: Rings = { corners: Int32Array.from([700, 700, 900, 700, 900, 900]), starts: Uint32Array.from([0, 3]) };
    for (const read of [false, true]) {
      const target = packedBuilding(other, 0, "start", 0, 1), source = packed(1);
      if (read) expect(target.footprint).toHaveLength(3);
      for (const key of Reflect.ownKeys(source)) Object.defineProperty(target, key, Object.getOwnPropertyDescriptor(source, key)!);
      expect(isPacked(target)).toBe(true);
      expect(outlineOf(target)).toEqual(listOf(1));
      expect(target).toStrictEqual(plain(1));
      expect(isPacked(source)).toBe(true);
    }
  });

  it("can be read when frozen, and then does not keep the list", () => {
    const b = Object.freeze(packed(1));
    expect(b.footprint).toEqual(listOf(1));
    expect(b.footprint).toEqual(listOf(1));
    expect(isPacked(b)).toBe(true);
    expect(() => { (b as BuildingCollider).footprint = []; }).toThrow(TypeError);
  });

  it("outlineOf leaves the building packed", () => {
    const b = packed(2);
    expect(outlineOf(b)).toEqual(listOf(2));
    expect(isPacked(b)).toBe(true);
    const p = plain(2);
    expect(outlineOf(p)).toBe(p.footprint);
    expect(isPacked(p)).toBe(false);
  });
});

describe("the loops over a packed ring", () => {
  it("answer like the loops over the list, on corners, on sides and anywhere else", () => {
    const next = dice(20261224);
    for (let ring = 0; ring < SHAPES.length; ring++) {
      const b = packed(ring), list = listOf(ring);
      if (!isPacked(b)) throw new Error("not packed");
      const box: [number, number, number, number] = [0, 0, 0, 0];
      ringBox(b, box);
      expect(box).toEqual([Math.min(...list.map((p) => p[0])), Math.min(...list.map((p) => p[1])), Math.max(...list.map((p) => p[0])), Math.max(...list.map((p) => p[1]))]);
      const w = box[2] - box[0], d = box[3] - box[1];
      for (let k = 0; k < 4000; k++) {
        let x = box[0] - w * 0.2 + next() * w * 1.4, z = box[1] - d * 0.2 + next() * d * 1.4;
        if (k % 5 === 0) [x, z] = list[k % list.length]!;
        if (k % 5 === 1) z = list[k % list.length]![1];
        const r2 = (next() * 3) ** 2;
        expect(pointInRing(x, z, b)).toBe(pointInPolygon(x, z, list));
        expect(circleTouchesRing(x, z, r2, b)).toBe(circleTouchesPolygon(x, z, r2, list));
      }
      const sides: number[][] = [];
      anySideOfRing(b, (ax, az, bx, bz, cx, cz, dx, dz) => (sides.push([ax, az, bx, bz, cx, cz, dx, dz]), false), 1, 2, 3, 4);
      expect(sides).toEqual(list.map((q, i) => [1, 2, 3, 4, ...list[(i + list.length - 1) % list.length]!, ...q]));
      expect(anySideOfRing(b, () => true, 0, 0, 0, 0)).toBe(true);
      expect(isPacked(b)).toBe(true);
    }
  });
});

describe.runIf(worldExists("sf"))("the real city", () => {
  it("a world from the packed buildings answers like one from plain lists, and leaves them packed", { timeout: SF_RUN_MS }, () => {
    const bytes = new Uint8Array(readFileSync(join(ROOT, "public/tiles/sf/world.colliders.bin")));
    const near = (t: { ix: number; iz: number }): boolean => Math.abs(t.ix + 3) <= 2 && Math.abs(t.iz + 2) <= 2;
    const compact = buildWorld(decodeColliderPack(bytes).tiles.filter(near));
    const lists = buildWorld(decodeWorldColliders(bytes).tiles.filter(near));
    expect(compact.cellBoxes).toEqual(lists.cellBoxes);
    const next = dice(7);
    let blocked = 0;
    for (let k = 0; k < 20_000; k++) {
      const x = -2400 + next() * 2300, z = -1900 + next() * 2300, r = 0.2 + next() * 4, y = next() * 60;
      const hit = circleBlocked(lists, x, z, r);
      if (hit) blocked++;
      expect(circleBlocked(compact, x, z, r)).toBe(hit);
      expect(circleBlockedBand(compact, x, z, r, y, y + 1.8)).toBe(circleBlockedBand(lists, x, z, r, y, y + 1.8));
      expect(surfaceHeight(compact, x, z, y)).toBe(surfaceHeight(lists, x, z, y));
      const bx = x + (next() - 0.5) * 120, bz = z + (next() - 0.5) * 120;
      expect(segmentBlocked(compact, x, z, bx, bz)).toBe(segmentBlocked(lists, x, z, bx, bz));
    }
    expect(blocked).toBeGreaterThan(1000);
    const all = compact.tiles.flatMap((t) => t.buildings);
    expect(all.length).toBeGreaterThan(1000);
    expect(all.every(isPacked)).toBe(true);
    // Pushing a body out reads the list of the building it touches, and only that.
    const [x, z] = outlineOf(all[0]!)[0]!;
    expect(resolveCircle(compact, x + 0.1, z + 0.1, -100, 0.4)).toEqual(resolveCircle(lists, x + 0.1, z + 0.1, -100, 0.4));
    expect(all.filter((b) => !isPacked(b)).length).toBeLessThan(20);
  });
});
