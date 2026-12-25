// The city with every house in it, for the tests of one house (walk-in-<id>.spec-node.mjs: a file a house, so that they run
// beside each other).
import test from 'node:test';
import { loadRaceCity } from '../race/field-table.mjs';
import { sutroExterior, sutroWorld } from '../sutro-baths/site.mjs';
import { walkingWorld } from '../walking-world.mjs';
import { HOUSES } from './houses.mjs';
import { walkInEvals } from './walk-in.evals.mjs';

export async function holdHouse(id) {
  const { world, roads } = await loadRaceCity(), cars = sutroExterior(world); // (the hotel of 1896 is not in the survey)
  walkInEvals(test, HOUSES.find((house) => house.id === id), { cars, feet: walkingWorld(cars, [sutroWorld, ...HOUSES.map((house) => house.footWorld)]), roads });
}
