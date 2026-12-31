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
 * True when a marker may offer its challenge: at the wheel of the cab, no menu, no race that owns the car, and no
 * fare under way. (Playthrough 2026-12-14: a paid fare left in `fare` hid every offer for the rest of the
 * session.)
 */
export function cardAllowed({ car = null, menuOpen = false, mode, raceBusy = false, fare = null }) {
  if (!car || menuOpen || mode !== 'driver' || raceBusy) return false;
  return !fareUnderWay(fare);
}

/** A challenge's offer stands at its marker this long after the car went past it: to this distance [m]; and the car stands on the
 *  marker below this speed [m/s]. */
export const OFFER = Object.freeze({ goneM: 22, standMps: 2 });
/**
 * Does the marker offer its challenge now? One line at the edge (issue 489), gone when the car drives past. `d`: the player's distance
 * from it [m]; `speed` [m/s]; `up`: it stands there already; `mine`: the player's own point on the map brought them here; `rest`: the
 * quiet minute after a game (issue 491), when only what the player came for shows: their own point, or a marker they stop at.
 */
export function offersAt({ d, speed, up = false, mine = false, rest = false }, { markerReach, markerSpeed }) {
  if (d > (up ? OFFER.goneM : markerReach) || (!up && speed > markerSpeed)) return false;
  return !rest || mine || up || speed <= OFFER.standMps;
}

/**
 * The marker that offers nothing for now: the one whose offer or game the player has put away, or the one beside the place where a drive
 * begins or a jump lands. The player did not come for that one: at two starts of the menu its line stood there from the first moment, and
 * the controller's X, which calls a rider, was its own (issue 904). It offers itself again once the player has been `rearm` metres away
 * from it, and at once when they pick it on the map. `list`: the challenges, each with its `start` { x, z } in local metres.
 */
export function createPutAway(list, rearm) {
  let one = null, fresh = true;
  const away = (c, at) => Math.hypot(c.start.x - at.x, c.start.z - at.z);
  /** The nearest challenge whose marker a player at `at` has not left, or null. */
  const beside = (at) => { let best = null, bd = rearm; for (const c of list) { const d = away(c, at); if (d < bd) { bd = d; best = c; } } return best; };
  return {
    id: () => one?.id ?? null,
    /** The player has put this one away (`id`, or null: none). */
    put(id) { one = list.find((c) => c.id === id) ?? null; },
    /** A jump has landed at `at`. */
    landed(at) { one = beside(at); },
    /** The player has picked this one. */
    picked(id) { if (one?.id === id) one = null; },
    /** Once a frame: where the player is ({ x, z }, or null). `menu`: the start menu is up, and what comes after it is a new drive. */
    frame(at, menu = false) {
      if (menu) fresh = true;
      else if (at && fresh) { fresh = false; one = beside(at); }
      else if (at && one && away(one, at) > rearm) one = null;
    },
  };
}

/** Driving away ends a run, with no card and no word (issue 491): the player is this much farther from the next place of the run
 *  than they have been [m]. */
export const GONE_M = 400;
/** A target that moves by more than this from one frame to the next is another place [m]. */
const OTHER_M = 30;
/**
 * Has the player driven away from the run? Call it once a frame with their place and the run's target ({ x, z }, or null while there is
 * nothing to go to). It starts again with each new place to go to.
 */
export function createGone(slack = GONE_M) {
  let x = null, z = 0, least = Infinity;
  return (me, target) => {
    if (!me || !target) { x = null; return false; }
    if (x === null || Math.hypot(target.x - x, target.z - z) > OTHER_M) least = Infinity;
    x = target.x; z = target.z;
    const d = Math.hypot(me.x - x, me.z - z);
    least = Math.min(least, d);
    return d > least + slack;
  };
}

/** The point the car should be put near: an activity's own start line, or the waypoint on its street. */
export function jumpTarget(waypoint, challenge) {
  if (challenge?.start) return { x: challenge.start.x, z: challenge.start.z, heading: challenge.start.heading };
  return { x: waypoint.x, z: waypoint.z };
}
