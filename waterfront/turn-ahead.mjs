// The turns a driver has to be told about (owner, 2026-12-24, on Marina Boulevard: "you're showing a right arrow ...
// when you come to an intersection. You don't really need to show that"). The city's street lines jog 30 to 60 degrees
// where a median begins or a lane is added, and a street can change its name and go straight on. Neither is a turn.
// Pure: no three.js, no DOM.
import { courseCorners } from './race/waypoints.mjs';

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
export const TURN = Object.freeze({
  into: 50 * Math.PI / 180, // onto another street
  along: 75 * Math.PI / 180, // a corner of the same street
  reach: 25, // m to each side: the street before and the street after
});
const known = new WeakMap();
const streetNear = (route, s) => route.street(Math.min(route.length, Math.max(0, s))).name;

/** Is this corner ({ s, angle }, waypoints.mjs courseCorners) a turn, not a bend or a jog of the same street? */
export function isRealTurn(route, { s, angle }) {
  const same = streetNear(route, s - TURN.reach) === streetNear(route, s + TURN.reach);
  return Math.abs(angle) >= (same ? TURN.along : TURN.into);
}

/** The real turns of a route: [{ s, angle (rad, + right), side (+1 right, -1 left), name (the street after it) }]. */
export function realTurns(route) {
  let turns = known.get(route);
  if (turns) return turns;
  turns = courseCorners(route, 0, route.length).filter((c) => isRealTurn(route, c))
    .map(({ s, angle }) => ({ s, angle, side: angle > 0 ? 1 : -1, name: streetNear(route, s + TURN.reach) }));
  known.set(route, turns);
  return turns;
}

/** The arrow on the map card for a car on its route: a turn within `within` m, a U-turn when it faces back, else ahead. */
export function cardArrow({ turn = null, metres = Infinity, within = 175, facing = 0 } = {}) {
  if (Math.abs(wrap(facing)) > 2.35) return '↶';
  return turn && metres < within ? (turn.side > 0 ? '↱' : '↰') : '↑';
}
