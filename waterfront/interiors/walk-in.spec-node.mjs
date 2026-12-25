import test from 'node:test';
import { loadRaceCity } from '../race/field-table.mjs';
import { sutroExterior, sutroWorld } from '../sutro-baths/site.mjs';
import { walkingWorld } from '../walking-world.mjs';
import { HOUSES } from './houses.mjs';
import { walkInEvals } from './walk-in.evals.mjs';

const { world, roads } = await loadRaceCity(), cars = sutroExterior(world); // (the hotel of 1896 is not in the survey)
const feet = walkingWorld(cars, [sutroWorld, ...HOUSES.map((house) => house.footWorld)]);
for (const house of HOUSES) walkInEvals(test, house, { cars, feet, roads });
