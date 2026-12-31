// Live multiplayer: getting two drivers onto the same street. The city is kilometres wide, so a friend who
// opens an invite link would start far from the person who sent it. They are put beside them instead,
// and "Go to" in the panel does the same for any driver in the room. Pure: no DOM, no three.js.

export const MEET = Object.freeze({
  /** The car is put on the street nearest a point this far behind the other car (m). */
  behind: 16,
  /** Closer than this the two have met (m). */
  near: 60,
  /** An arrival waits this long for a free moment (a fare to end, a car to get into), then says how to do it by hand (ms). */
  waitMs: 90_000,
});

/** The point behind a car ({ x, z, heading }: compass radians, north is -z) to look for a street from. */
export const meetPoint = (pose) => ({ x: pose.x - Math.sin(pose.heading) * MEET.behind, z: pose.z + Math.cos(pose.heading) * MEET.behind });
/** May the room take the player somewhere by itself? stuck: why no race can start, or null; tag: in a game of tag; engaged: in a mission, a challenge, Robot night or today's shift. */
export const mayTake = ({ stuck = null, tag = false, engaged = false }) => !stuck && !tag && !engaged;
export const metres = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

/**
 * An arrival by invite: begin() when the player follows a link or types a code, welcome(others) with how
 * many were in the room, then step() until it is over. The first into a room stays where they are, so two
 * people opening one link at once do not swap places.
 * step({ now, targets, blocked }): targets [{ slot, name, metres }], the drivers whose place is known.
 * Returns null, { go: slot } (ask again until gone() or the time is up) or { late: name }.
 */
export function createArrival() {
  let state = null; // null | { until: null (not welcomed yet) | ms }
  return {
    begin() { state = { until: null }; },
    welcome(others, now) { if (state) state = others ? { until: now + MEET.waitMs } : null; },
    /** They are there, or the player went elsewhere. */
    gone() { state = null; },
    get on() { return state !== null; },
    step({ now, targets, blocked }) {
      if (!state || state.until === null || !targets.length) return null;
      const target = targets.reduce((a, b) => (b.slot < a.slot ? b : a));
      if (target.metres <= MEET.near) { state = null; return null; }
      if (now >= state.until) { state = null; return { late: target.name }; }
      return blocked ? null : { go: target.slot };
    },
  };
}
