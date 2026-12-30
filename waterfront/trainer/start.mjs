// The smart trainer on the start screen (no DOM made here; tested by start.spec-node.mjs).

/** Watts that count as pedalling on the start screen: an easy spin in a light gear, not a hard push. */
export const START_WATTS = 30;
/** Seconds of pedalling that start the drive. */
export const START_SECONDS = 1.5;

/** How long the legs have been going, after `dt` more seconds. Below START_WATTS, or with no fresh reading, it is 0. */
export const legsGoing = (held, watts, dt) => (watts >= START_WATTS ? held + dt : 0);

/** The watts behind a connected trainer, once there are any: the rider sees that the pedalling arrives. */
export const startHint = (watts) => (watts > 0 ? `${Math.round(watts)} W` : '');

/**
 * What takes the focus once a trainer is connected (`next`), or null to leave it. The controller's A presses the button
 * that has the focus (menu-clean): left on the connect button, A asked for a trainer again and never started a drive.
 * A player who moved on to another control while Chrome's list was open keeps it.
 */
export function focusAfterConnect({ active, button, body, next }) {
  if (!next || next === button || next.disabled || !next.getClientRects().length) return null;
  return !active || active === body || active === button ? next : null;
}
