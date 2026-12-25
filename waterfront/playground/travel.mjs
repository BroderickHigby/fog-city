// What the map's buttons and the markers in the street ask of the game's state. Pure: no DOM, no three.js.
//
// "Jump there" began as earthonline's teleport and was refused in a race, a run and a fare. From 2026-12-24 the buttons of
// the city map are never refused (owner: "if I press jump there, it should just allow me to jump to that place", "I
// shouldn't be stuck having to do this other mission"): what holds the player ends first (../main.js letGo).

/**
 * A fare under way: a rider to pick up or on board. A paid or expired fare stays in main.js's `fare` until
 * the next one, and blocks nothing.
 */
export const fareUnderWay = (fare) => fare?.phase === 'pickup' || fare?.phase === 'drop';

/**
 * The fare leads the player, not the point they set on the map: the newest choice wins. `over`: the trip that was under way
 * when the point was set (its rider stays on board, and the point leads all the same).
 */
export const fareLeads = (fare, over = null) => fareUnderWay(fare) && (fare.tripId ?? null) !== over;

/**
 * True when a marker may show its card: at the wheel of the cab, no menu, no race that owns the car, and no
 * fare under way. (Playthrough 2026-12-14: a paid fare left in `fare` hid every card for the rest of the
 * session.)
 */
export function cardAllowed({ car = null, menuOpen = false, mode, raceBusy = false, fare = null }) {
  if (!car || menuOpen || mode !== 'driver' || raceBusy) return false;
  return !fareUnderWay(fare);
}

/** The point the car should be put near: an activity's own start line, or the waypoint on its street. */
export function jumpTarget(waypoint, challenge) {
  if (challenge?.start) return { x: challenge.start.x, z: challenge.start.z, heading: challenge.start.heading };
  return { x: waypoint.x, z: waypoint.z };
}
