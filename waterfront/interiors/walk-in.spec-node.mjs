import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { loadRaceCity } from '../race/field-table.mjs';
import { sutroExterior, sutroWorld } from '../sutro-baths/site.mjs';
import { walkingWorld } from '../walking-world.mjs';
import { HOUSES, INDOOR_SHOPS } from './houses.mjs';
import { walkInEvals } from './walk-in.evals.mjs';

const { world, roads } = await loadRaceCity(), cars = sutroExterior(world); // (the hotel of 1896 is not in the survey)
const feet = walkingWorld(cars, [sutroWorld, ...HOUSES.map((house) => house.footWorld)]);
for (const house of HOUSES) walkInEvals(test, house, { cars, feet, roads });

test('no shop sign of the city data hangs on a building one can walk into', () => {
  const { storefronts } = JSON.parse(readFileSync(new URL('../../public/tiles/sf/storefronts.json', import.meta.url), 'utf8')), records = new Set(HOUSES.flatMap((house) => house.records ?? []));
  assert.deepEqual(storefronts.filter((s) => records.has(s.buildingId) && !INDOOR_SHOPS.includes(s.id)).map((s) => s.id), []);
});
