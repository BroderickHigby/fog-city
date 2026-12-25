// What somebody on a hill looks at (issue 492): a second place of full tiles, beside the one round the player.
//
// From Twin Peaks the city below is the view. The streets round the player load first, and a jump there waits only for
// them; then come the tiles that lie ahead (stream-lead.js hillLead), so that the houses down there are houses and not
// the far layer's plain boxes. The place follows the view only when the view stands still: a quick look round or a turn
// of the car fetches nothing. A phone or a tablet has no memory for a second place: there the one round the player
// moves a little ahead (onePlace).

/** Metres and seconds. The view counts from `leastM` ahead; it has moved when it is `stepM` away and has stood still
 *  (within `stillM`) for `steadyS`; a player who is `jumpM` away in one frame was put there. */
export const HILL_VIEW = Object.freeze({ radiusM: 700, leastM: 100, stepM: 200, stillM: 100, steadyS: 0.8, jumpM: 300, phoneM: 250 });

export function createHillView({ radiusM, leastM, stepM, stillM, steadyS, jumpM } = HILL_VIEW) {
  const was = { x: NaN, z: NaN }, next = { far: false, x: 0, z: 0 };
  let place = null, still = 0;
  const apart = (a, x, z) => Math.hypot(a.x - x, a.z - z);
  return {
    /**
     * Once per frame: the player's position, the lead { x, z } of their view and the frame's seconds. `now`: a picture
     * covers the game, so what is seen from there is wanted at once. Returns { x, z, radius } for TileStreamer.look, or null.
     */
    update(at, lead, dt, now = false) {
      if (apart(was, at.x, at.z) > jumpM) { place = null; still = 0; }
      was.x = at.x; was.z = at.z;
      const far = Math.hypot(lead.x, lead.z) >= leastM, x = at.x + lead.x, z = at.z + lead.z;
      if (place ? far && apart(place, x, z) <= stepM : !far) { still = 0; return place; }
      if (still > 0 && (far !== next.far || apart(next, x, z) > stillM)) still = 0;
      if (still === 0) { next.far = far; next.x = x; next.z = z; }
      still += dt;
      if (now || still >= steadyS) { place = far ? { x, z, radius: radiusM } : null; still = 0; }
      return place;
    },
  };
}

/** The lead of the one place that a phone has: at most phoneM, so that the streets round the player stay in it. */
export function onePlace(lead, most = HILL_VIEW.phoneM) {
  const k = Math.min(1, most / Math.max(Math.hypot(lead.x, lead.z), 1e-9));
  return { x: lead.x * k, z: lead.z * k };
}
