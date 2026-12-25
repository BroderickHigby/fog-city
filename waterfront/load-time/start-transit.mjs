// What the start draws of the city's transit data: the N Judah's track along the Embarcadero (metro/route.mjs) and the
// F line's two terminals (streetcar/alignment.mjs). start-transit.json holds those records and is part of the game's code.
// Nothing in the game reads the whole file (tiles/sf/muni.json, 0.13 MB on the line): the café tables near the stops are
// planned ahead too (patio-plan.mjs). When muni.json, the line or a stop changes: node waterfront/load-time/start-transit.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { METRO_RECORDS } from '../metro/route.mjs';
import { LAYOUT } from '../streetcar/layout.mjs';

export const MUNI = new URL('../../public/tiles/sf/muni.json', import.meta.url);
export const START_TRANSIT = new URL('./start-transit.json', import.meta.url);

/** The records of muni.json that the start reads, as they stand there. */
export function startTransit(muni) {
  const { south, north } = LAYOUT.terminals, stops = new Set([...METRO_RECORDS.stops, ...south.stops, ...north.stops]);
  return {
    routes: muni.routes.filter(route => METRO_RECORDS.routes.includes(route.id)),
    stops: muni.stops.filter(stop => stops.has(stop.id)),
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href)
  writeFileSync(START_TRANSIT, JSON.stringify(startTransit(JSON.parse(readFileSync(MUNI, 'utf8')))) + '\n');
