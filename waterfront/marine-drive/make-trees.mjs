// Bakes trees.json: the trees on the bluff above Marine Drive and along Long Ave, as street-tree
// records ([id, x, z, class, height], classes as street-trees.json: 0 broadleaf, 1 conifer).
//
//   node waterfront/marine-drive/make-trees.mjs <hillside-trees.json>
//
// Input: crowns picked where San Francisco Planning's urban tree canopy survey (DataSF
// ni2e-vpbg, ODC PDDL 1.0, 2010 NAIP + LiDAR) has canopy AND the 2022 USDA NAIP orthophoto
// (USGS ImageServer, public domain) shows live vegetation (NDVI), at least 7 m apart; a few in
// the clear west part from NAIP alone. Class from crown colour (dark: Monterey cypress or pine;
// grey-green: blue gum eucalyptus), so it is a plausible mix, not a per-tree identification.
// The pick, its requests and SHA-256s are in the QA notes (README.md, Sources).
//
// Here: crowns on the graded road bench or toe are dropped (Marine Dr within 9 m of the line on
// the bluff side, anything on the bay side, Long Ave within 8.5 m, kept footprints within 2 m),
// and the height follows the crown the survey measured: the game's tree models are scaled
// uniformly (src/render/street-trees.ts), so a tree is as tall as its prototype at that crown
// radius, within the class's real range.
import { readFileSync, writeFileSync } from 'node:fs';
import { MARINE_LINE, LONG_LINE, arcLengths, project } from './corridor.mjs';
import { KEPT_FOOTPRINTS, polygonDistance } from './field.mjs';

/** src/render/foliage.ts prototypes: height and crown radius (broadleaf, conifer). */
const PROTO = Object.freeze({ broadleaf: { h: 6.6, r: 2.35, min: 8, max: 16 }, conifer: { h: 10.5, r: 2.1, min: 9, max: 18 } });
const FIRST_ID = 810000000;

export function bakeTrees(crowns) {
  const mc = arcLengths(MARINE_LINE), lc = arcLengths(LONG_LINE), rings = Object.values(KEPT_FOOTPRINTS);
  const kept = [], dropped = { bench: 0, long: 0, footprint: 0 };
  for (const t of crowns) {
    const m = project(MARINE_LINE, mc, t.x, t.z), l = project(LONG_LINE, lc, t.x, t.z);
    if ((m.beyond === 0 && m.d < 9)) { dropped.bench++; continue; }
    if (l.beyond === 0 && Math.abs(l.d) < 8.5) { dropped.long++; continue; }
    if (rings.some((r) => polygonDistance(r, t.x, t.z) < 2)) { dropped.footprint++; continue; }
    const p = PROTO[t.class];
    const height = Math.round(Math.min(p.max, Math.max(p.min, (p.h * t.crownRadius) / p.r)) * 10) / 10;
    kept.push({ ...t, height });
  }
  kept.sort((a, b) => a.x - b.x || a.z - b.z);
  return { records: kept.map((t, i) => [FIRST_ID + i, Math.round(t.x * 10) / 10, Math.round(t.z * 10) / 10, t.class === 'conifer' ? 1 : 0, t.height]), dropped };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const crowns = JSON.parse(readFileSync(process.argv[2], 'utf8'));
  const { records, dropped } = bakeTrees(crowns);
  const out = {
    description: 'Trees on the bluff above Marine Dr and along Long Ave: [treeid, x, z, class, height m], class indexes street-trees.json classes (0 broadleaf, 1 conifer). Baked by make-trees.mjs.',
    attribution: 'San Francisco Planning urban tree canopy survey (DataSF ni2e-vpbg), ODC PDDL 1.0; USDA NAIP 2022 orthophoto via the USGS National Map, public domain.',
    trees: records,
  };
  writeFileSync(new URL('trees.json', import.meta.url), JSON.stringify(out).replace(/\],\[/g, '],\n[') + '\n');
  const conifer = records.filter((r) => r[3] === 1).length;
  console.log(`wrote trees.json: ${records.length} trees (${conifer} conifer, ${records.length - conifer} broadleaf); dropped ${JSON.stringify(dropped)}`);
}
