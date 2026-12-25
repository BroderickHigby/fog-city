// Every building the player can walk into through this folder. Add a house here and the game, its walker and the tests have it.
import { cityHallHouse } from '../city-hall-inside/house.mjs';
import { cliffHouse } from '../cliff-inside/house.mjs';
import { conservatory } from '../conservatory/house.mjs';
import { academyHouse } from '../academy-inside/house.mjs';
import { deYoung } from '../de-young/house.mjs';

export const HOUSES = [conservatory, deYoung, cliffHouse, cityHallHouse, academyHouse];
