// The props of a whole city are packed (src/sim/props.ts): columns of numbers in the order of the ids, an object only for what
// somebody asks. They must answer like the list of objects that they replace.
import { describe, expect, it } from "vitest";
import { packedPropsSteps, propIndex, propIndexSteps, propsFromStreetDetail, propsNear, PropIndex, type Prop, type PropRows, type StreetDetailFiles } from "../../src/sim/props.ts";
import type { World } from "../../src/sim/world.ts";

const dice = (seed: number) => () => (seed = (seed * 48271) % 2147483647) / 2147483647;

/** A made-up city of trees, signals and signs, some of them on the edges of the squares. */
function files(count: number, seed = 5): StreetDetailFiles {
  const next = dice(seed), place = (n: number) => (n % 9 === 0 ? [Math.round(next() * 40) * 40 - 800, Math.round(next() * 30) * 40 - 500] : [next() * 1600 - 800, next() * 1200 - 500]) as [number, number];
  const some = (name: string, share: number) => Array.from({ length: Math.round(count * share) }, (_, n) => { const [x, z] = place(n); return { id: name + n, x, z }; });
  return {
    trees: { classes: ["broadleaf"], trees: Array.from({ length: count }, (_, n) => { const [x, z] = place(n); return [Math.floor(next() * 1e6) * 2 + n % 2, x, z, 0, Math.round(20 + next() * 180) / 10] as const; }) },
    furniture: { signals: some("sig:n", 0.1), stopSigns: some("stop:n", 0.2) },
    signs: { corners: some("corner:n", 0.2), curb: some("curb:", 0.7) },
  };
}
function packed(of: StreetDetailFiles): { rows: PropRows; pauses: number } {
  const steps = packedPropsSteps(of);
  for (let pauses = 0; ; pauses++) { const step = steps.next(); if (step.done) return { rows: step.value, pauses }; }
}
const worldOf = (props: unknown, more: object = {}) => ({ props, ...more }) as unknown as World;

describe("the packed props of a city", () => {
  const of = files(3000), world = worldOf(packed(of).rows), all = propIndex(worldOf(propsFromStreetDetail(of))).list;

  it("are the props of the same placements, in the order of their ids", () => {
    expect(propIndex(world).list).toEqual(all);
    expect(JSON.stringify(propIndex(world).list)).toBe(JSON.stringify(all)); // (the order of the fields too)
    expect(all).toHaveLength(6600);
    expect(all.map((p) => p.id)).toEqual(all.map((p) => p.id).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)));
  });

  it("are near a place exactly when a walk over all of them says so", () => {
    const next = dice(11), first = new Set<string>(), counted = all.filter((p) => !first.has(p.id) && first.add(p.id));
    let found = 0;
    for (let n = 0; n < 1500; n++) {
      const x = n % 5 ? next() * 1700 - 850 : Math.round(next() * 40) * 40 - 800, z = next() * 1300 - 550, r = [0.001, 1, 9, 40, 75][n % 5]!;
      const want = counted.filter((p) => (p.x - x) * (p.x - x) + (p.z - z) * (p.z - z) <= r * r);
      expect(propsNear(world, x, z, r)).toEqual(want);
      found += want.length;
    }
    expect(found).toBeGreaterThan(5000);
  });

  it("are found by their ids, and no other id finds one", () => {
    const { byId } = propIndex(world), first = new Map<string, Prop>();
    for (const p of all) if (!first.has(p.id)) first.set(p.id, p);
    for (const [id, p] of first) expect(byId.get(id)).toEqual(p);
    for (const id of ["", "tree:", "tree:x", "tree:-1", "curb:700000", "zzz"]) { expect(byId.get(id)).toBeUndefined(); expect(byId.has(id)).toBe(false); }
  });

  it("with one id the first one counts, as before", () => {
    const two = { trees: { classes: ["broadleaf"], trees: [[7, 1, 1, 0, 5], [7, 100, 1, 0, 12]] as Array<[number, number, number, number, number]> } };
    for (const w of [worldOf(packed(two).rows), worldOf(propsFromStreetDetail(two))]) {
      expect(propIndex(w).byId.get("tree:7")).toMatchObject({ x: 1, height: 5 });
      expect(propsNear(w, 1, 1, 2)).toHaveLength(1);
      expect(propsNear(w, 100, 1, 2)).toHaveLength(0);
      expect(propIndex(w).list).toHaveLength(2);
    }
  });

  it("join the lamps, trees and hydrants of a world that has streets of its own", () => {
    const roads = { nodes: [{ id: "a" }, { id: "b" }], edges: [{ id: "e", a: 0, b: 1, kind: "residential", lanes: 2, widthM: 9, center: { xs: [0, 300], zs: [0, 0] } }] };
    const gameplay = { refills: [{ id: "h1", kind: "hydrant", x: 5, z: 5 }, { id: "w", kind: "wharf", x: 9, z: 9 }] };
    const few = files(40), some = propIndex(worldOf(propsFromStreetDetail(few), { roads, gameplay })).list;
    expect(propIndex(worldOf(packed(few).rows, { roads, gameplay })).list).toEqual(some);
    expect(new Set(some.map((p) => p.kind))).toEqual(new Set(["tree", "lamp", "hydrant", "sign", "signal"]));
    expect(propIndex(worldOf([], { roads, gameplay })).list.some((p) => p.size && p.id.startsWith("tree:e:"))).toBe(true); // (no real trees: those of the streets)
  });

  it("everybody gets the same object for a while, and an index can take over another one", () => {
    const small = files(50, 9), held = propIndex(worldOf(packed(small).rows)), p = held.list[3]!;
    expect(held.near(p.x, p.z, 0.01)[0]).toBe(held.byId.get(p.id));
    held.become(propIndex(world));
    expect(held.list).toEqual(all);
    const q = all[1000]!;
    expect(held.byId.get(q.id)).toEqual(q);
    expect(held).toBeInstanceOf(PropIndex);
  });

  it("are packed and indexed in steps", () => {
    const many = files(20000), { rows, pauses } = packed(many);
    expect(pauses).toBeGreaterThan(8);
    const steps = propIndexSteps(worldOf(rows));
    expect(steps.next().done).toBe(false);
    expect(rows.names).toHaveLength(44000);
    expect(rows.sorts.length).toBeLessThan(200);
  });
});
