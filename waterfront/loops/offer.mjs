// The card of something far away in the city (a happening, the owner of a lost item) makes an offer; it does not go along
// for all of its minutes (owner, 2026-12-24: "Way too much text and stuff going on on this screen. Remove whatever we don't
// need. Esp for a mobile game"). It shows for a few seconds and goes; the thing itself goes on, on the city map and on its
// Career page. The card comes back when the player takes the offer (the waypoint stands at the place: then it stays) and
// when they come near.
// Pure: no DOM, no clock (the caller counts sim ticks and says how far the player is).

/** An offer lasts this long (sim ticks, 12 s), counted only while its card is on the screen. */
export const OFFER_TICKS = 720;
/** Near (m): the card is back from NEAR_M on, and goes beyond FAR_M (two distances, so that it does not flicker). */
export const NEAR_M = 250, FAR_M = 300;
/** Out of an area again: this far (m) beyond its edge. */
export const EDGE_M = 50;
/** `follows()` is asked this often (sim ticks, four times a second). */
export const LOOK_TICKS = 15;

/** `follows()`: does the waypoint stand at the place now? */
export function createOffer(follows = () => false) {
  let left = 0, near = false, mine = false, taken = false, wait = 0;
  return {
    /** A new offer: a new thing, or its next step. */
    make() { left = OFFER_TICKS; near = mine = taken = false; wait = 0; },
    /** The waypoint was set: ask at once. */
    look() { wait = 0; },
    /**
     * Once a frame while the thing lasts: has its card something to say? `away`: metres to it (0: in it; null: not known).
     * `area`: it is a part of the city, not a spot (a rush of riders, the range of a photo): the offer is made again on
     * the way in, not all the way through. `ticks`: of this frame; `seen`: those its card was on the screen.
     */
    shows(away, area, ticks, seen) {
      if (left > 0) left -= seen;
      if ((wait -= ticks) <= 0) { wait = LOOK_TICKS; mine = Boolean(follows()); }
      const was = near;
      near = away !== null && away <= (area ? (was ? EDGE_M : 0) : was ? FAR_M : NEAR_M);
      if (area && near && !was) left = OFFER_TICKS;
      // (the waypoint goes when the player is there: the offer stays taken until they leave)
      taken = mine || (taken && near);
      return taken || left > 0 || (near && !area);
    },
    /** The waypoint stands at the place: its own line says the way and how far, so the card does not. */
    mine: () => mine,
    near: () => near,
    info: () => ({ left: Math.max(0, left), mine, near, taken }),
  };
}
