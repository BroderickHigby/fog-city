// The café tables in front of real shops, planned ahead: patio-plan.json is part of the game's code. The plan reads every shop
// and every transit stop of the city (0.4 MB on the line) for some 40 places. When the shops, the stops, the roads, the
// kit or the rules of the plan change: node waterfront/patio-plan.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { terraceTables, hillstoneShop } from './businesses/hillstone/site.mjs';
import { planPatios } from './patio-placements.mjs';
import { FITS_FILE, applyStreetFits } from './street-fixes/street-fits.mjs';
import { correctRoads } from './world.mjs';

export const PATIO_PLAN = new URL('./patio-plan.json', import.meta.url);
const read = (file) => JSON.parse(readFileSync(new URL('../public/' + file, import.meta.url), 'utf8'));

/** The places as patio-layer.js draws them, to a tenth of a millimeter. */
export function patioPlan() {
  const plan = planPatios({
    storefronts: read('tiles/sf/storefronts.json').storefronts.filter((shop) => shop.id !== hillstoneShop),
    roads: correctRoads(applyStreetFits('roads.json', read('tiles/sf/roads.json'), read('tiles/sf/' + FITS_FILE))), kit: read('models/patio/patio.json'), stops: read('tiles/sf/muni.json').stops,
  }).concat(terraceTables);
  return JSON.parse(JSON.stringify(plan, (_, value) => (typeof value === 'number' ? Number(value.toFixed(4)) : value)));
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) writeFileSync(PATIO_PLAN, JSON.stringify(patioPlan()) + '\n');
