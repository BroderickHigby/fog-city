// What the Hawk Hill ride's baked files share with the game. Pure.

/** The Headlands' ground grid (public/hawk-hill/ground.bin): from (x0, z0) east and south every `step` metres. */
export const GRID = Object.freeze({ x0: -13200, z0: -5148, step: 4, nx: 1538, nz: 813 });
/** The bridge's west sidewalk: its middle, metres from the deck's middle (west is negative; gg-air/deck.js draws the
 *  sidewalks from 9.9 to 12.6 m out). */
export const SIDEWALK_C = -11.25;
/** The deck's drawn top over the height the wheels are given (heist/deck.mjs). */
export const DRAWN = 0.14;
/** A point's kind in route.json. */
export const KIND = Object.freeze({ road: 0, path: 1, sidewalk: 2 });
/** No ground here (the sea). */
export const WATER = -32768;
