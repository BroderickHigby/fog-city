import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { JunctionRow, eachLegStreet, packJunctions, packJunctionsSteps, ringOf } from "../../src/render/junction-rows.ts";
import { decodeJunction, isJunction, type RawJunction } from "../../src/render/street-markings.ts";

const read = (name: string) => JSON.parse(readFileSync(new URL(`../../public/tiles/sf/${name}`, import.meta.url), "utf8"));
const table = (read("street-markings.json") as { junctions: RawJunction[] }).junctions;
const edges = (read("roads.json") as { edges: { id: string }[] }).edges;
const small = (): Record<string, unknown> => ({ id: "n1", x: 10.5, z: -20.25, k: "arterial", ring: [1.25, -2, 3, 4.01, -5, 6], legs: [["c1", 0.6, -0.8, 0, 0.12, 5, 4.2, "c", 4.6, 7.6, 8.8, -5, -0.15]] });

describe("the street corners as packed rows", () => {
  it("gives back every number of every corner of the city, and makes the same corner of it", () => {
    const rows = packJunctions(table, edges);
    expect(rows).toHaveLength(table.length);
    expect(table.length).toBeGreaterThan(7000);
    rows.forEach((row, i) => {
      const plain = table[i]!, packed = row as JunctionRow;
      if (!(packed instanceof JunctionRow)) throw new Error(`${plain.id} is not packed`);
      if (JSON.stringify(packed) !== JSON.stringify({ id: plain.id, x: plain.x, z: plain.z, k: plain.k, ring: plain.ring, legs: plain.legs })) throw new Error(plain.id);
      if (!isJunction(packed) || JSON.stringify(decodeJunction(packed)) !== JSON.stringify(decodeJunction(plain))) throw new Error(`decoded ${plain.id}`);
    });
  });

  it("works through the city's corners some at a time, with the same rows at the end", () => {
    let asked = 0, most = 0;
    const counted = table.map((row) => ({ ...row, legs: (row.legs as unknown[][]).map((leg) => {
      const ux = leg[1];
      return Object.defineProperty([...leg], 1, { enumerable: true, get: () => { asked++; return ux; } });
    }) }));
    const steps = packJunctionsSteps(counted, edges);
    let step = steps.next(), all = 0;
    const count = (): void => { most = Math.max(most, asked); all += asked; asked = 0; };
    for (; !step.done; step = steps.next()) count();
    count();
    expect(all).toBeGreaterThan(50000);
    expect(most, "legs in one step").toBeLessThan(6000);
    expect(JSON.stringify(step.value)).toBe(JSON.stringify(packJunctions(table, edges)));
  });

  it("lets a reader look at the outline and the streets without lists of its own", () => {
    const rows = packJunctions(table.slice(0, 200)) as JunctionRow[], scratch: number[] = [];
    rows.forEach((row, i) => {
      expect(ringOf(row, scratch)).toBe(scratch);
      expect(scratch).toEqual(table[i]!.ring);
      expect(ringOf(table[i]!, [])).toBe(table[i]!.ring);
      const packed: string[] = [], plain: string[] = [];
      eachLegStreet(row, (id) => packed.push(id));
      eachLegStreet(table[i]!, (id) => plain.push(id));
      expect(packed).toEqual(plain);
      expect(packed).toEqual(row.legs.map(([id]) => id));
    });
  });

  it("leaves a corner alone that says more than small whole numbers can hold", () => {
    const odd: Record<string, (r: Record<string, unknown>) => void> = {
      "a finer place of the outline": (r) => { (r.ring as number[])[1] = -2.0005; },
      "a finer direction": (r) => { (r.legs as unknown[][])[0]![1] = 0.60001; },
      "a leg with its own stripes": (r) => { (r.legs as unknown[][])[0]!.push([1, 2]); },
      "a short leg": (r) => { (r.legs as unknown[][])[0]!.length = 10; },
      "its own height": (r) => { r.surfaceLifts = { asphalt: 0.2, paint: 0.3 }; },
      "a far outline": (r) => { (r.ring as number[])[0] = 400; },
      "minus nothing": (r) => { (r.ring as number[])[0] = -0; },
      "another crossing": (r) => { (r.legs as unknown[][])[0]![7] = "x"; },
      "no outline": (r) => { delete r.ring; },
      "a place that is no number": (r) => { r.x = NaN; },
    };
    for (const [why, change] of Object.entries(odd)) {
      const before = small(), row = small(), after = small();
      change(row);
      const out = packJunctions([before, row, after]);
      expect(out[1], why).toBe(row);
      expect(JSON.stringify([out[0], out[2]]), why).toBe(JSON.stringify([before, after]));
      expect(out[0]).toBeInstanceOf(JunctionRow);
    }
    expect(packJunctions([null, 3, "x"])).toEqual([null, 3, "x"]);
    expect(packJunctions([])).toEqual([]);
  });

  it("packs the corners that the game has corrected to the millimetre, beside the others", () => {
    const fine = { ...small(), id: "n2", ring: [0.187, -0.003, -0.283, 0.135, 0.095, -0.133], legs: [] }, rows = packJunctions([small(), fine, small()]) as JunctionRow[];
    expect(rows.every((r) => r instanceof JunctionRow)).toBe(true);
    expect(JSON.stringify(rows)).toBe(JSON.stringify([small(), fine, small()]));
    expect(rows[0]!.table).toBe(rows[2]!.table);
    expect(rows[1]!.table.unit).toBe(1000);
  });

  it("leaves packed rows as they are, and makes new lists at each question", () => {
    const [row] = packJunctions([small()]) as JunctionRow[], again = packJunctions([row]);
    expect(again[0]).toBe(row);
    row!.ring[0] = 99;
    row!.legs[0]![1] = 99;
    expect(JSON.stringify(row)).toBe(JSON.stringify(small()));
  });
});
