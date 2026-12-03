// Writes waterfront/pier39/beds.json: the Pier 39 West Park beds (grounds.json grass) trimmed to
// the drawn road ribbons and their raised sidewalks (beds.mjs clipBeds), and the island kerb runs.
// Rerun it when grounds.json, roads.json or a road correction near Pier 39 changes:
//   node waterfront/pier39/make-beds.mjs
// beds.spec-node.mjs fails while beds.json is out of step.
import { readFileSync, writeFileSync } from 'node:fs';
import { clipBeds, bedOverRibbon } from './beds.mjs';
import { correctEmbarcaderoRoads } from '../embarcadero/junctions.mjs';
import { correctPresidioRoads } from '../presidio/mason.mjs';
import { correctHillstoneKerb } from '../street-fixes/hillstone-kerb.mjs';

const at = (p) => new URL(p, import.meta.url);
const read = (p) => JSON.parse(readFileSync(at(p), 'utf8'));
// The road graph the game draws (world.mjs prepareWorld order).
const roads = correctHillstoneKerb(correctEmbarcaderoRoads(correctPresidioRoads(read('../../public/tiles/sf/roads.json'))));
const grounds = read('./grounds.json');
const { beds, kerbs } = clipBeds(grounds.grass, roads);
console.log('beds', beds.length, 'kerb runs', kerbs.length,
  'over ribbon + sidewalk before', bedOverRibbon(grounds.grass, roads).toFixed(2), 'after', bedOverRibbon(beds, roads).toFixed(2));
const source = 'clipBeds(grounds.json grass, roads.json + world.mjs corrections), waterfront/pier39/beds.mjs; written by make-beds.mjs';
writeFileSync(at('./beds.json'), '{"source":' + JSON.stringify(source) + ',\n"grass":[\n' + beds.map((r) => JSON.stringify(r)).join(',\n')
  + '\n],\n"kerbs":[\n' + kerbs.map((r) => JSON.stringify(r)).join(',\n') + '\n]}\n');
