// What the harbor's planner (plan.mjs) and the drawn harbor both use: heights, colours and a rectangle.
// The game draws the harbor from the ready-made plan (placed.mjs), so the planner stays out of its code.

/** Floating deck top above the water, metres (concrete marina floats ride about 0.4 m high). */
export const DECK_TOP = 0.42;
/** Arms (fingers) sit a little lower than the walkways they hang from. */
export const FINGER_TOP = 0.38;
/** A deck must float at least this far above the drawn ground under it. */
export const DECK_CLEARANCE = 0.14;
/** Hull clearance to drawn land, metres. */
export const HULL_MARGIN = 0.6;
/** Hull clearance to a street's edge, metres. */
export const STREET_MARGIN = 6;
/** Guide piles stand this high above the water. */
export const PILE_TOP = 3.4;
// Hull colours (paint) and canvas (sail covers, dodgers, bimini tops): plain marine colours, no marks.
export const HULL_COLORS = [0xf2f1ec, 0xf4f3ef, 0xeeede6, 0xf0efe9, 0xe9e6db, 0x1d2b45, 0x22392f, 0x7a1f22, 0xd8cfb4, 0x2b2d31, 0x3b5b7a];
export const CANVAS_COLORS = [0x1e3554, 0x24496b, 0x2d3b4c, 0x6b5a3e, 0x6b2a2e, 0x2c4a3a, 0x8a8f94, 0x14202e];

/** Corners [[x, z] x4] of a rectangle centred at (x, z), long axis along `heading`. */
export function rectCorners(x, z, heading, length, width) {
  const fx = Math.sin(heading), fz = -Math.cos(heading), rx = -fz, rz = fx;
  const l = length / 2, w = width / 2;
  return [
    [x + fx * l + rx * w, z + fz * l + rz * w],
    [x + fx * l - rx * w, z + fz * l - rz * w],
    [x - fx * l - rx * w, z - fz * l - rz * w],
    [x - fx * l + rx * w, z - fz * l + rz * w],
  ];
}
