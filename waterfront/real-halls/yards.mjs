// Paved open ground that the city's ground cover must not turn into lawn (city/ground-cover.js).
import { PLAZA_RING } from './peace-plaza.mjs';

/** The working yard of Pier 70 between its halls, from the slipways to 22nd Street. */
export const SHIPYARD_RING = Object.freeze([[604, 3712], [905, 3692], [985, 3860], [965, 4040], [880, 4040], [890, 4185], [640, 4160]]);
export const PAVED_YARDS = Object.freeze([PLAZA_RING, SHIPYARD_RING]);
