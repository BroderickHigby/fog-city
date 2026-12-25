// The café tables in front of real shops, planned ahead: patio-plan.json is part of the game's code, patio-plan-town.json (the
// shopping streets away from the start) a file of its own that comes after it. The plan reads every shop
// and every transit stop of the city (0.4 MB on the line) for some 40 places. When the shops, the stops, the roads, the
// kit or the rules of the plan change: node waterfront/patio-plan.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { terraceTables, hillstoneShop } from './businesses/hillstone/site.mjs';
import { junctionsOf, planPatios, planTownPatios } from './patio-placements.mjs';
import { correctRoads } from './world.mjs';

export const PATIO_PLAN = new URL('./patio-plan.json', import.meta.url), TOWN_PLAN = new URL('./patio-plan-town.json', import.meta.url);
const read = (file) => JSON.parse(readFileSync(new URL('../public/' + file, import.meta.url), 'utf8'));

function city() {
  const roads = correctRoads(read('tiles/sf/roads.json'));
  return {
    storefronts: read('tiles/sf/storefronts.json').storefronts.filter((shop) => shop.id !== hillstoneShop),
    roads, kit: read('models/patio/patio.json'), stops: read('tiles/sf/muni.json').stops, junctions: junctionsOf(roads),
  };
}
/** To a tenth of a millimeter. */
const rounded = (plan) => JSON.parse(JSON.stringify(plan, (_, value) => (typeof value === 'number' ? Number(value.toFixed(4)) : value)));

/** The places near the start as patio-layer.js draws them. */
export const patioPlan = () => rounded(planPatios(city()).concat(terraceTables));

/** The places on the other shopping streets, with the fields that patio-layer.js reads. */
export function townPlan() {
  const all = city();
  const drawn = ({ shop, category, street, or, ...place }) => ({ ...place, ...(or && { or: drawn(or) }) });
  return rounded(planTownPatios({ ...all, before: planPatios(all) }).map(drawn));
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  writeFileSync(PATIO_PLAN, JSON.stringify(patioPlan()) + '\n');
  writeFileSync(TOWN_PLAN, JSON.stringify(townPlan()) + '\n');
}
