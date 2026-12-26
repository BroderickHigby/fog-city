// One arrow points straight at the place to go, all the time, on the road and off it (owner, 2026-12-25: "it should just have a
// constant arrow to the marina. And I'll figure out how to get there. Not showing me the actual exact road to get there").
// The drop-off of a fare and the place chosen on the map share it; there is no turn by turn and nothing on the road.
// goalDirection() and mapArrow() are pure.
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/** From `me` { x, z } to `goal` { x, z }, in a straight line: { bearing (rad, + right of `facing`), metres }. */
export function goalDirection(goal, me, facing = me.heading ?? 0) {
  return { bearing: wrap(Math.atan2(goal.x - me.x, me.z - goal.z) - facing), metres: Math.hypot(goal.x - me.x, goal.z - me.z) };
}

const EIGHT = ['↑', '↗', '→', '↘', '↓', '↙', '←', '↖'];
/** The sign of the map card for the same direction. */
export const mapArrow = (bearing) => EIGHT[((Math.round(bearing / (Math.PI / 4)) % 8) + 8) % 8];

/** The compass bearing a camera looks along, from its world matrix's elements. */
export const viewHeading = (e) => Math.atan2(-e[8], e[10]);

/** The arrow lies in the air like a road sign seen from the car: tipped back, with a dark edge below it. */
export const GOAL_ARROW_SVG = '<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M32 3 L57 34 H42 V60 H22 V34 H7 Z" stroke-width="3" stroke-linejoin="round"/></svg>';
export const turnArrow = (svg, bearing) => { svg.style.transform = 'perspective(150px) rotateX(42deg) rotate(' + (bearing * 180 / Math.PI).toFixed(1) + 'deg)'; };
