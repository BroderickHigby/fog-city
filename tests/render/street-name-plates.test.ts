import { expect, test } from "vitest";
import { namedCorner, type CornerRecord } from "../../src/render/street-signs.ts";
import signs from "../../public/tiles/sf/street-signs.json";

const corners = signs.corners as unknown as CornerRecord[];
const plates = (c: CornerRecord | null) => c?.blades.map((b) => b.name) ?? [];

test("no street sign shows the road file's stand-in for a missing name", () => {
  expect(corners.flatMap(plates).some((n) => n.startsWith("UNNAMED"))).toBe(true);
  expect(corners.map(namedCorner).flatMap(plates).filter((n) => /unnamed/i.test(n))).toEqual([]);
});

test("a corner keeps its named plates, and one without any gets no post", () => {
  const mixed = corners.find((c) => plates(c).some((n) => n.startsWith("UNNAMED")) && plates(c).some((n) => !n.startsWith("UNNAMED")))!;
  expect(plates(namedCorner(mixed))).toEqual(plates(mixed).filter((n) => !n.startsWith("UNNAMED")));
  expect(namedCorner({ ...mixed, blades: mixed.blades.filter((b) => b.name.startsWith("UNNAMED")) })).toBeNull();
  const plain = corners.find((c) => plates(c).every((n) => !n.startsWith("UNNAMED")))!;
  expect(namedCorner(plain)).toBe(plain);
});
