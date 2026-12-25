// Movable things of the hall in its local metres, shared with the collision world.
/** Palm pots: along the north glass, and in front of the gallery wall. [x, z, size] */
export const PALMS = [
  ...Array.from({ length: 10 }, (_, i) => [-33 + i * 6, -54.2, 1.35 + .18 * (i % 3)]),
  ...Array.from({ length: 10 }, (_, i) => [23.35, -45 + i * 10, 1 + .12 * (i % 2)]),
];
export const POT_RADIUS = .36;
/** Swinging rings on long ropes, two lines over the big western pool. */
export const RINGS = Array.from({ length: 30 }, (_, i) => [i < 15 ? -28 : -20, -44.6 + (i % 15) * 5.8]);
export const RING_Y = 2.35, ROPE_Y = 13.86;
/**
 * Diving tower in the north end of the big pool: its middle and the heights of its two platforms. From the middle:
 * the boards, whose tops are `top` above the platform, and the ladder up the back, at z `at(y)`.
 */
export const TOWER = {
  x: -30, z: -48.4, floors: [1.9, 4.3],
  board: { x: .6, from: 1.3, tip: 3.7, top: .05 },
  ladder: { x: -31.1, at: y => -49.72 + (y + .6) / 30 },
};
