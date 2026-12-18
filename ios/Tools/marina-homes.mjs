// Extract the shipping frontage builder's vertices. The Blender converter works from this scratch file.
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import {
  LANDMASSES,
  buildLandGeometry,
} from "../../waterfront/art/landforms.js";
import { LOTS } from "../../waterfront/marina-houses/lots.mjs";
import { planHouse } from "../../waterfront/marina-houses/plan.mjs";
import { splitMarinaPair } from "../../waterfront/marina-houses/parcels.mjs";
import { buildHouse } from "../../waterfront/marina-houses/model.js";
import { residentialKit } from "../../waterfront/marina-houses/window-light.js";
import { SURFACES } from "../../waterfront/marina-houses/surfaces.js";

const tileDir = fileURLToPath(
  new URL("../../public/tiles/sf/", import.meta.url),
);
const buildings = [];
for (const x of [-10, -9, -8])
  for (const z of [-3, -2]) {
    buildings.push(
      ...JSON.parse(
        fs.readFileSync(tileDir + "t" + x + "_" + z + ".collider.json"),
      ).buildings,
    );
  }
const records = new Map(buildings.map((b) => [b.id, b]));
if (records.has("201006.0035372"))
  for (const b of splitMarinaPair(records.get("201006.0035372")))
    records.set(b.id, b);
const materials = Object.fromEntries(
  ["matte", "metal", "glass", ...Object.keys(SURFACES)].map((k) => [k, true]),
);
const kit = residentialKit(materials),
  lots = [];
for (const [id, no, angle, style] of LOTS) {
  const b = records.get(id);
  if (!b) continue;
  const p = planHouse(b, angle, no, style);
  if (
    !Number.isFinite(p.width) ||
    p.width < 1.9 ||
    p.height < 3.7 ||
    p.x < -4760 ||
    p.x > -3900
  )
    continue;
  buildHouse(
    kit,
    kit,
    p,
    buildings.filter(
      (n) =>
        Math.abs(n.footprint[0][0] - p.x) < 70 &&
        Math.abs(n.footprint[0][1] - p.z) < 70,
    ),
  );
  lots.push(id);
}
const groups = Object.entries(kit.b)
  .filter(([, g]) => g.p.length)
  .map(([material, g]) => ({
    material,
    positions: g.p.map((x) => +x.toFixed(3)),
    colors: g.c.map((x) => +x.toFixed(4)),
  }));
const marin = LANDMASSES.find((mass) => mass.id === "marin");
const geometry = buildLandGeometry([{ ...marin, res: 175 }]);
const headlands = {
  positions: Array.from(geometry.attributes.position.array, (value) =>
    Math.round(value),
  ),
  indices: Array.from(geometry.index.array),
};
fs.writeFileSync(process.argv[2], JSON.stringify({ lots, groups, headlands }));
console.log(
  lots.length +
    " Marina Boulevard homes, " +
    groups.reduce((n, g) => n + g.positions.length / 9, 0) +
    " triangles",
);
