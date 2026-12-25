import { describe, expect, it } from "vitest";
import { DetailRings } from "../../src/render/tree-fade.ts";

describe("tree-fade", () => {
  it("one of the two levels is whole at every distance, so no sky shows through a tree that changes", () => {
    const rings = new DetailRings();
    rings.pictures = true; rings.hero.value = 40; rings.near.value = 110;
    const levels = [rings.inner, rings.middle, rings.outer];
    for (let d = 0; d < 200; d += 0.25) {
      const shares = levels.map(l => l.share(d));
      expect(shares.some(([from, to]) => from === 0 && to === 1), `at ${d} m`).toBe(true);
      expect(shares.filter(([from, to]) => to > from).length).toBeLessThan(3);
    }
    // Near the eye only the full model, far away only the picture.
    expect(levels.map(l => { const [from, to] = l.share(5); return to > from; })).toEqual([true, false, false]);
    expect(levels.map(l => { const [from, to] = l.share(150); return to > from; })).toEqual([false, false, true]);
  });
});
