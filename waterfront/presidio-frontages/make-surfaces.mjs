// node waterfront/presidio-frontages/make-surfaces.mjs
// Writes surfaces.json (the coastal surfaces format) from site.mjs on the corrected road graph,
// the same graph world.mjs prepareWorld serves. presidio-frontages.spec-node.mjs checks it.
import fs from 'node:fs';
import { correctPresidioRoads } from '../presidio/mason.mjs';
import { correctEmbarcaderoRoads } from '../embarcadero/junctions.mjs';
import { presidioSurfaces } from './site.mjs';

export function servedRoads() {
  const raw = JSON.parse(fs.readFileSync(new URL('../../public/tiles/sf/roads.json', import.meta.url)));
  return correctEmbarcaderoRoads(correctPresidioRoads(raw));
}
export const surfacesText = () => JSON.stringify(presidioSurfaces(servedRoads())) + '\n';
if (import.meta.url === `file://${process.argv[1]}`) {
  fs.writeFileSync(new URL('./surfaces.json', import.meta.url), surfacesText());
  console.log('wrote surfaces.json');
}
