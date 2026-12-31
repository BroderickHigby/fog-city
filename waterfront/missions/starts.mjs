// When a mission starts by itself and when one is called out. Pure: where the player is, how fast, whether they are free.
//
//   The ring: slow (under 20 mph) or on foot in a glowing ring, and its mission starts. One that has just ended there does not start
//   again before the player has left the ring, and neither does one that the player was put down in (a jump on the city map, a reset):
//   they come to a ring, it does not come to them. At Robot night the rings start nothing (`night`): who fights on foot comes back to
//   the car, and that stands in the ring of the mission before. Only the one that the player goes to (`goal`) is open then. Whoever drives through one too fast, or stops just past it, gets it as an offer.
//   The call: a player who drives about freely hears of one nearby: the first after 20 seconds, then one now and then. It stands on the
//   screen as an offer for a few seconds and goes by itself. Whoever drives on has missed nothing. An offer that cannot be taken now
//   (a passenger has got in, the city map is open) is not on the screen.
//   The quiet minute after a game (issue 491, loops/quiet.mjs createRest): no call and no offer comes by itself. What the player goes
//   to is there (`goal`: the ring that their own point on the map stands at), and so is the one offer that the game before it asked
//   for: after a race it comes at once, soon().
export const STARTS = Object.freeze({
  /** In the ring: so near its middle (m), in a car and on foot, no faster than this (m/s: 20 mph), for so long (s). */
  carM: 5.2, footM: 4, slow: 8.94, holdS: 0.15,
  /** A car that comes this near its middle (m) and does not start it gets it as an offer, once each time it comes by. */
  passM: 9,
  /** A ring that was used is open again once the player is this far from it (m). Its file is fetched from this far. */
  rearmM: 22, nearM: 160,
  /** Nobody drives this far in one step (m): the player was put there. */
  leapM: 12,
  /** A booked rider so near the car (m) has it: it is on its way to them, or they get in. (A press for a rider finds one up to 56 m ahead.) */
  riderM: 60,
  /** The calls: the first after so long free (s), the next so long after the last one or after a mission; no mission further away (m). */
  firstS: 20, nextS: 120, afterS: 75, callM: 2400,
  /** An offer stands so long (s). */
  offerS: 14,
  /** One that is called out can have been read after so long (s): nobody expects it, and a press before that is not meant for it. (The
   *  controller's X also calls a rider: pressed in the moment of a call it began a mission at the other end of the city, issue 810.) */
  ripeS: 0.7,
});

/**
 * step(p) once a frame. p: { dt (s of the game), free (nothing else is on), rest (the quiet minute), night (robots are about), seen (false: the offer is behind
 * something), foot, x, z, speed, spots: [{ id, spot, x, z }] (all that are open), goal (the one of them that the player's own point
 * stands at, or null), pick() (the mission to call out now: { id, spot, x, z, meters } or null) }.
 * Returns { near: the spot whose file to fetch, or null; start: the spot whose mission starts now, or null; call: the one to call out
 * now, or null; offer: the one that is on offer and can be taken now, or null }: one object, filled again.
 */
export function createStarts({ rules = {}, called = 0 } = {}) {
  const S = { ...STARTS, ...rules };
  let shut = null, passed = null, inside = 0, wait = called ? S.nextS : S.firstS, offer = null, left = 0, calls = 0, lx = Infinity, lz = Infinity;
  let ended = false; // (used(): a game has just ended here, or begins from afar)
  let asked = false, wanted = false; // (soon(): the next call may come in the quiet minute; the offer that is up is one that may stay in it)
  let told = false, age = 0, before = null; // (the offer that is up was called out; so long the player has seen it, s; the offer of the frame before)
  const out = { near: null, start: null, call: null, offer: null };
  const same = (a, b) => Boolean(a && b) && a.id === b.id && a.spot === b.spot;
  return {
    step(p) {
      out.near = out.start = out.call = null;
      let best = null, least = Infinity;
      for (const s of p.spots) { const d = Math.hypot(s.x - p.x, s.z - p.z); if (d < least) { least = d; best = s; } }
      if (best && least < S.nearM) out.near = best;
      // (put down near one, or beside one when a game ends, or at night when they do not go to it: it is used. One some car lengths ahead is not)
      if (best && (!(Math.hypot(p.x - lx, p.z - lz) <= S.leapM) ? least <= S.rearmM : least <= S.passM && (ended || (p.night && !same(best, p.goal))))) shut = best;
      lx = p.x; lz = p.z; ended = false;
      if (shut && (!p.spots.some((s) => same(s, shut)) || Math.hypot(shut.x - p.x, shut.z - p.z) > S.rearmM)) shut = null;
      if (passed && Math.hypot(passed.x - p.x, passed.z - p.z) > S.rearmM) passed = null;
      const there = p.free && best && least <= (p.foot ? S.footM : S.carM) && (p.foot || Math.abs(p.speed) <= S.slow) && !same(best, shut);
      inside = there ? inside + p.dt : 0;
      if (there && inside >= S.holdS) { out.start = best; inside = 0; offer = null; }
      else if (p.free && !p.foot && best && least <= S.passM && !same(best, shut) && !same(best, passed) && (!p.rest || same(best, p.goal))) { passed = offer = best; told = false; wanted = same(best, p.goal); left = S.offerS; wait = Math.max(wait, S.afterS); }
      // (its seconds run only while the player sees it, and at half the pace while something else is on)
      if (offer && ((p.rest && !wanted) || (left -= !p.free ? p.dt * 0.5 : p.seen === false ? 0 : p.dt) <= 0)) offer = null;
      if (p.free && !offer && !out.start && !p.foot && (wait -= p.dt) <= 0 && (!p.rest || asked)) {
        const it = p.pick?.() ?? null;
        wait = it ? S.nextS : 5;
        if (it && it.meters <= S.callM) { offer = it; told = true; wanted = asked; left = S.offerS; calls++; out.call = it; }
        asked = false;
      }
      age = same(offer, before) ? age + (p.free && p.seen !== false ? p.dt : 0) : 0;
      before = offer;
      out.offer = p.free ? offer : null;
      return out;
    },
    /** A mission has begun at `spot`, or is over (null): the ring there is shut until the player has left it, and the calls wait. So is the
     *  ring that the player stands in now, whichever it is: Robot night begins from afar, on the card of a mission that was lost in its own
     *  ring, and that ring began it again at once, and so ended the night before a robot came (issue 573). One that they have not left yet
     *  stays shut. */
    used(spot) { if (spot && Math.hypot(spot.x - lx, spot.z - lz) <= S.rearmM) shut = spot; ended = true; offer = passed = null; asked = false; inside = 0; wait = Math.max(wait, S.afterS); },
    /** What held the player has ended where they are now (a race, the last card of the story): the ring beside them is shut until they have
     *  left it. The last race comes back to its own ring, and began there again by itself. The calls stay as they are. */
    stands() { ended = true; inside = 0; },
    /** Something has just ended well (a race): the next call comes in `seconds`, not after minutes, and not after the quiet one either. */
    soon(seconds = 0) { if (offer) { wanted = true; left = S.offerS; } else { asked = true; wait = Math.min(wait, seconds); } },
    /** The player waved the offer off, or took it. */
    away() { offer = null; asked = false; wait = S.nextS; },
    /** Is the offer one that the player knows of: they drove by its ring, or it was called out and has stood long enough to be read? A
     *  button that means something else without it (the controller's X: a rider) takes it only then. */
    ripe: () => offer !== null && (!told || age >= S.ripeS),
    /** Has its line just come, so that nobody can have read it yet? That button still means what it meant a moment ago (issue 904). */
    unread: () => offer !== null && told && age < S.ripeS,
    info: () => ({ offer, left: +left.toFixed(1), wait: +wait.toFixed(1), asked, shut, calls }),
  };
}
