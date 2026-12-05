// Jump there (idea from earthonline's "Teleport from the map", Dec 2026): from the L map, put the cab on the
// street at the waypoint at once instead of driving the whole way. Free roam only: a race, a challenge run or
// a paid fare would be won by jumping, so each says why it is refused. Pure: no DOM, no three.js.

/**
 * Why the jump is refused now, or null when it may go.
 * @param {{ mode?: string, raceBusy?: boolean, runLive?: boolean, fare?: unknown, waypoint?: unknown }} s
 */
export function jumpRefusal({ mode, raceBusy = false, runLive = false, fare = null, waypoint = null }) {
  if (!waypoint) return 'Set a waypoint first';
  if (raceBusy) return 'Not during a race';
  if (runLive) return 'Not during a challenge run';
  if (fare) return 'Finish the fare first';
  if (mode !== 'driver') return 'Take the wheel first';
  return null;
}

/** The point the cab should be put near: an activity's own start line, or the waypoint on its street. */
export function jumpTarget(waypoint, challenge) {
  if (challenge?.start) return { x: challenge.start.x, z: challenge.start.z, heading: challenge.start.heading };
  return { x: waypoint.x, z: waypoint.z };
}
