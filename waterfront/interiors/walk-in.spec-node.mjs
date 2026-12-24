import test from 'node:test';
import { loadRaceCity } from '../race/field-table.mjs';
import { walkingWorld } from '../walking-world.mjs';
import { HOUSES } from './houses.mjs';
import { walkInEvals } from './walk-in.evals.mjs';

const { world: cars, roads } = await loadRaceCity();
const feet = walkingWorld(cars, HOUSES.map((house) => house.footWorld));
for (const house of HOUSES) walkInEvals(test, house, { cars, feet, roads });
