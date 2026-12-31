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

/**
 * Conzelman Road's bike lane, up on the rider's right from the first road point after the bridge to the McCullough Road
 * junction (OpenStreetMap ways 1302287450 and 1486414622-26: one way down for cars, cycleway:right=lane up). In from the
 * road's right edge: the edge line, then the lane, then the lane's line (m).
 */
export const BIKE_LANE = Object.freeze({ edge: 0.35, width: 1.8, line: 0.15, to: [-8861.0, -4203.1] });
/** The lane's middle, in from the road's right edge (m). */
export const LANE_MIDDLE = BIKE_LANE.edge + BIKE_LANE.width / 2;
/** The route's points [from, to) that have the bike lane: from the first road point after the last sidewalk point to the junction. */
export function laneSpan(P) {
  let lastWalk = 0;
  P.forEach((p, i) => { if (p[4] === KIND.sidewalk) lastWalk = i; });
  const from = P.findIndex((p, i) => i > lastWalk && p[4] === KIND.road);
  let to = from, best = Infinity;
  for (let i = Math.max(from, 0); i < P.length; i++) { const d = Math.hypot(P[i][0] - BIKE_LANE.to[0], P[i][1] - BIKE_LANE.to[1]); if (d < best) { best = d; to = i; } }
  return [from, to];
}
