// Writes shops.json: the storefronts (public/tiles/sf/storefronts.json) on the fronts this module dresses, with their
// mapped names (storefront-names.json). The game reads this small file instead of the city's two big ones.
//   node waterfront/chinatown-street/make-shops.mjs
import fs from 'node:fs';
import { dressedFronts } from './sites.mjs';

const tiles = new URL('../../public/tiles/sf/', import.meta.url);
const read = (name) => JSON.parse(fs.readFileSync(new URL(name, tiles)));
const buildings = [];
for (const tx of [-3, -2]) for (const tz of [-1, 0, 1]) {
  const file = new URL(`t${tx}_${tz}.collider.json`, tiles);
  if (fs.existsSync(file)) buildings.push(...JSON.parse(fs.readFileSync(file)).buildings);
}
export function chinatownShops() {
  const fronts = dressedFronts(buildings, read('roads.json').edges, read('storefronts.json').storefronts, read('storefront-names.json').names);
  const seen = new Set(), out = [];
  for (const f of fronts) for (const s of f.shops) {
    if (seen.has(s.id)) continue;
    seen.add(s.id);
    out.push({ id: s.id, x: s.x, z: s.z, heading: s.heading, category: s.category, buildingId: s.buildingId, name: s.name });
  }
  return out.sort((a, b) => a.id.localeCompare(b.id));
}
if (import.meta.url === `file://${process.argv[1]}`) {
  const shops = chinatownShops();
  fs.writeFileSync(new URL('./shops.json', import.meta.url), JSON.stringify({ source: 'public/tiles/sf/storefronts.json and storefront-names.json (make-shops.mjs)', shops }, null, 0).replace(/\},\{/g, '},\n{') + '\n');
  console.log(shops.length, 'shops,', shops.filter((s) => s.name).length, 'named');
}
