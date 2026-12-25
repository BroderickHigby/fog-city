// Every building the player can walk into through this folder. Add a house here and the game, its walker and the tests have it.
import { cityHallHouse } from '../city-hall-inside/house.mjs';
import { cliffHouse } from '../cliff-inside/house.mjs';
import { conservatory } from '../conservatory/house.mjs';
import { academyHouse } from '../academy-inside/house.mjs';
import { graceHouse } from '../grace-inside/house.mjs';
import { palaceHall } from '../palace-inside/house.mjs';
import { deYoung } from '../de-young/house.mjs';

export const HOUSES = [conservatory, deYoung, cliffHouse, cityHallHouse, academyHouse, graceHouse, palaceHall];

/** Businesses the city lists at these addresses (the shop inside a museum, for one): no shop sign hangs on the outside walls. */
export const INDOOR_SHOPS = ['sf-fc1036f01c59', 'sf-40a61ffb1d9c'];
