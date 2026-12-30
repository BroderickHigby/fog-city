import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { lawnList, Lawns } from "../../src/render/lawns.ts";
import { pointInPolygon } from "../../src/sim/world.ts";

const square = (x: number, z: number, side: number): number[] => [x, z, x + side, z, x + side, z + side, x, z + side];
const row = (id: string, ...rings: number[][]) => ({ id, kind: "lawn", rings });
const table = (...grass: unknown[]) => ({ grass });

describe("the lawns of the street table as numbers", () => {
  it("gives each lawn back as the lists that the table wrote, without the closing corner", () => {
    const lawns = lawnList(table(row("a", square(10, 20, 30), square(15, 25, 5)), row("b", [...square(-5.25, 3.1, 7), -5.25, 3.1])));
    expect(lawns.count).toBe(2);
    expect(lawns.lawn(0)).toEqual({ id: "a", bbox: [10, 20, 40, 50], rings: [[[10, 20], [40, 20], [40, 50], [10, 50]], [[15, 25], [20, 25], [20, 30], [15, 30]]] });
    expect(lawns.lawn(1).rings).toEqual([[[-5.25, 3.1], [1.75, 3.1], [1.75, 10.1], [-5.25, 10.1]]]);
    expect([lawns.id(1), lawns.box(1)]).toEqual(["b", [-5.25, 3.1, 1.75, 10.1]]);
    expect(lawns.lawn(0)).not.toBe(lawns.lawn(0));
  });
  it("leaves a broken row out, and what it wrote does not reach its neighbors", () => {
    const good = [row("one", square(0, 0, 20)), row("two", square(50, 0, 20), square(55, 5, 5))];
    const bad = [null, 7, { id: 3, kind: "lawn", rings: [square(0, 0, 9)] }, { id: "k", kind: "meadow", rings: [square(0, 0, 9)] }, row("none"),
      row("short", [0, 0, 1, 1]), row("odd", [0, 0, 1, 0, 1, 1, 0]), row("nan", [0, 0, 5, 0, NaN, 5]), row("text", [0, 0, 5, 0, "5", 5] as number[]), row("far", [0, 0, 100000, 0, 5, 5]),
      row("flat", [0, 0, 5, 0, 10, 0]), row("huge", square(0, 0, 201)), row("bad hole", square(0, 0, 90), [1, 1, 2, 2])];
    const alone = lawnList(table(...good)), mixed = lawnList(table(bad[8], good[0], ...bad, good[1], bad[12]));
    expect(mixed.count).toBe(2);
    for (const n of [0, 1]) expect(mixed.lawn(n)).toEqual(alone.lawn(n));
    expect(mixed).toEqual(alone);
    for (const doc of [null, undefined, {}, { grass: 4 }, table(...bad)]) expect(lawnList(doc).count).toBe(0);
  });
  it("reads a table once for all its readers, and again when its rows are other ones", () => {
    const doc = table(row("a", square(0, 0, 10)), row("b", square(20, 0, 10))), first = lawnList(doc);
    expect(first).toBeInstanceOf(Lawns);
    expect(lawnList(doc)).toBe(first);
    expect(lawnList({ ...doc })).toBe(first);
    // (the start area's table becomes the whole city's in place)
    doc.grass.push(row("c", square(40, 0, 10)));
    const more = lawnList(doc);
    expect([more.count, first.count]).toEqual([3, 2]);
    doc.grass[1] = row("d", square(60, 0, 10));
    expect(lawnList(doc).id(1)).toBe("d");
    expect(more.id(1)).toBe("b");
  });
  it("knows what is on a lawn: inside its ring, in no hole, the same as the polygon test of the sim", () => {
    const doc = JSON.parse(readFileSync(new URL("../../public/tiles/sf/street-grass.json", import.meta.url), "utf8")), lawns = lawnList(doc);
    expect(lawns.count).toBe(doc.grass.length);
    let seed = 5, inside = 0, holes = 0;
    const next = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    for (let n = 0; n < lawns.count; n++) {
      const { rings, bbox } = lawns.lawn(n);
      if (rings.length === 1 && n % 9) continue;
      for (let i = 0; i < 40; i++) {
        const x = bbox[0] - 2 + next() * (bbox[2] - bbox[0] + 4), z = bbox[1] - 2 + next() * (bbox[3] - bbox[1] + 4);
        const outer = pointInPolygon(x, z, rings[0]!), hole = rings.some((r, k) => k > 0 && pointInPolygon(x, z, r));
        const box = x >= bbox[0] && x <= bbox[2] && z >= bbox[1] && z <= bbox[3];
        if (lawns.holds(n, x, z) !== (box && outer && !hole)) throw new Error(`lawn ${n} at ${x}, ${z}`);
        inside += Number(outer); holes += Number(outer && hole);
        if (lawns.distance(n, x, z) === 0 !== box) throw new Error(`box ${n}`);
      }
    }
    expect(inside).toBeGreaterThan(3000);
    expect(holes).toBeGreaterThan(20);
  });
});
