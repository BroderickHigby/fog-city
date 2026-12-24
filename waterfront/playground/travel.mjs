// Jump there (idea from earthonline's "Teleport from the map", Dec 2026): from the L map, put the cab on the
// street at the waypoint at once instead of driving the whole way. Free roam only: a race, a challenge run or
// a paid fare would be won by jumping, so each says why it is refused. Pure: no DOM, no three.js.

/**
 * Why the jump is refused now, or null when it may go.
 * @param {{ mode?: string, walking?: unknown, riding?: 'tram' | 'car' | null, raceBusy?: boolean, runLive?: boolean, fare?: { phase?: string } | null, waypoint?: unknown }} s
 */
export function jumpRefusal({ mode, walking = null, riding = null, raceBusy = false, runLive = false, fare = null, waypoint = null }) {
  if (!waypoint) return 'Set a waypoint first';
  if (raceBusy) return 'Not during a race';
  if (runLive) return 'Not during a challenge run';
  if (fareUnderWay(fare)) return 'Finish the fare first';
  if (mode !== 'driver') return 'Take the wheel first';
  if (walking) return 'Get back in the cab first';
  // (on a streetcar or cable car, or at the wheel of another car: the jump moves only the cab, so it waits)
  if (riding === 'tram') return 'Get off the tram first';
  if (riding) return 'Get back in the cab first';
  return null;
}

/**
 * Why the map's "Start now" is refused now, or null when the run may start: the reasons of "Jump there"
 * (a start puts the cab on the challenge's line), with no waypoint needed. (Playthrough 2026-12-13: on the
 * start menu, L and "Start now" moved the cab and ended the run over the menu.)
 */
export const startRefusal = (s) => jumpRefusal({ ...s, waypoint: true });

/**
 * A fare under way: a rider to pick up or on board. A paid or expired fare stays in main.js's `fare` until
 * the next one, and blocks nothing.
 */
export const fareUnderWay = (fare) => fare?.phase === 'pickup' || fare?.phase === 'drop';

/**
 * True when a marker may show its card: at the wheel of the cab, no menu, no race that owns the car, and no
 * fare under way. (Playthrough 2026-12-14: a paid fare left in `fare` hid every card for the rest of the
 * session.)
 */
export function cardAllowed({ car = null, menuOpen = false, mode, raceBusy = false, fare = null }) {
  if (!car || menuOpen || mode !== 'driver' || raceBusy) return false;
  return !fareUnderWay(fare);
}

/** The point the cab should be put near: an activity's own start line, or the waypoint on its street. */
export function jumpTarget(waypoint, challenge) {
  if (challenge?.start) return { x: challenge.start.x, z: challenge.start.z, heading: challenge.start.heading };
  return { x: waypoint.x, z: waypoint.z };
}

