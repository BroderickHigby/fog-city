// The game's bump meter of a taxi ride (waterfront/bumps, issue 585): with a passenger aboard, how many
// cars the player's cab has bumped into, how the passenger takes it and what is left of the tip. Most
// passengers take $2 off a $10 tip for each bump; the two moods that love a wild ride add $2 for each,
// up to $20. The taxi's own loop (sticky/index.js fareFrame, core/fare-run.mjs) asks for the trip's
// count and tip as it settles the fare, and fare-run.mjs payFor pays the tip as the meter shows it.
//
// Every rule is the game's own (bumps/rules.mjs: isCar, countBumps, tipOf, changeOf, faceOf, dealText;
// bumps/lines.mjs: what the passenger shouts; bumps/sounds.mjs: the short answer that stands for the
// words, which are not recorded yet). What is written here is the glue bumps/index.js keeps round them
// (attachBumps: its step, its tip, tipped and count, and what its box shows), less its page: the app
// draws the box from info() and plays the answer named in each 'bump' event. Each piece names the
// lines it mirrors; visionos/tests/drift-guard.spec-node.mjs fails when they change.
//
// Pure: no DOM, no clock (the game's tick count is handed in), no Math.random.
import { moodFor } from '../../waterfront/sticky/fare-run.mjs';
import { riderOf } from '../../waterfront/voices/riders.mjs';
import { BUMPS, changeOf, countBumps, createCount, dealText, dollars, faceOf, isCar, isWild, signed, tipOf } from '../../waterfront/bumps/rules.mjs';
import { shoutFor } from '../../waterfront/bumps/lines.mjs';
import { answerFor } from '../../waterfront/bumps/sounds.mjs';
import { BUMP_SVG, FACE_COLORS, FACES, faceSvg } from '../../waterfront/bumps/faces.mjs';

/** bumps/index.js METER: s the deal stands, the answer's wait and level, s the box stays after the ride, ticks to wait for the mood. */
export const BUMP_METER = Object.freeze({ deal: 3.5, after: 0.22, gain: 0.85, stay: 1.6, ask: 30, hz: 60 });
export { BUMPS, FACE_COLORS };
/** The box's drawings as the game writes them (bumps/faces.mjs): each face's SVG text, 24 by 24, in `currentColor`, and the bump's sign. */
export const BUMP_DRAWINGS = Object.freeze({ faces: Object.freeze(Object.fromEntries(FACES.map((f) => [f, faceSvg(f)]))), colours: FACE_COLORS, sign: BUMP_SVG });

/**
 * `get()`: main.js's look as attachBumps is handed it, { mode, fare, walking }; `mood(trip)`: the
 * passenger's mood by the taxi's own loop, or null while it does not say (bumps/index.js `who`:
 * globalThis.__sticky's shift.current).
 */
export function createBumpMeter({ get, mood = () => null }) {
  let ride = null; // { trip, wild (null: not known yet), count, at: the tick the passenger was aboard first }
  let last = null; // (the ride before: the taxi's loop may ask for it once the passenger is out)
  let gone = 0, hidden = true, events = [];
  // (bumps/index.js `const wildOf = (r) => r.wild ?? isWild(moodFor(r.trip).id);`)
  const wildOf = (r) => r.wild ?? isWild(moodFor(r.trip).id);
  const isDeal = (tick) => ride.count.n === 0 && tick - ride.at < BUMP_METER.deal * BUMP_METER.hz;
  let shown = null;
  /** (bumps/index.js paint: the face, the count, the tip, the deal while the passenger gets settled) */
  function paint(tick) {
    const { wild, count } = ride, cents = tipOf(wild, count.n), deal = isDeal(tick);
    shown = {
      trip: ride.trip, wild, deal, face: faceOf(wild, count.n), colour: FACE_COLORS[faceOf(wild, count.n)], bumps: count.n, many: count.n > 9,
      tip: dollars(cents), cents, what: signed(wild ? BUMPS.step : -BUMPS.step),
      label: deal ? dealText(wild) : count.n + (count.n === 1 ? ' bump, tip ' : ' bumps, tip ') + dollars(cents),
    };
    hidden = false;
  }
  /** (bumps/index.js answer: the number that flies up, and the passenger's words or their short sound) */
  function answer({ trip, wild, count }) {
    const change = changeOf(wild, count.n);
    const score = answerFor(wild, tipOf(wild, count.n), change);
    const rider = riderOf(trip);
    events.push({ type: 'bump', trip, bumps: count.n, wild, change, fly: change ? signed(change) : null, up: change > 0,
      face: faceOf(wild, count.n), tip: tipOf(wild, count.n), rider, shout: shoutFor(rider, wild, count.n), score: score?.id ?? null, after: BUMP_METER.after, gain: BUMP_METER.gain });
  }
  const api = {
    /** The tip of this trip, in cents: null when the player did not drive this passenger. */
    tip: (trip) => { const r = [ride, last].find((x) => x?.trip === trip); return r ? tipOf(wildOf(r), r.count.n) : null; },
    /** Does the tip answer for what the player's car touched in this tick? Then the fare stays (taximeter.mjs scoreRide). */
    tipped: (contacts) => Boolean(ride) && contacts.some((k) => isCar(k.key)),
    /** The bumps of this trip, or null. */
    count: (trip) => [ride, last].find((x) => x?.trip === trip)?.count.n ?? null,
    /** What the box shows now (null: hidden), as bumps/index.js writes it. */
    info: () => (hidden || !shown ? null : { ...shown }),
    /** bumps/index.js info(). */
    state: () => ({ on: Boolean(ride), trip: ride?.trip ?? null, wild: ride?.wild ?? null, bumps: ride?.count.n ?? null, tip: ride ? tipOf(wildOf(ride), ride.count.n) : null, face: shown?.face ?? null, shown: !hidden }),
    takeEvents() { const out = events; events = []; return out; },
  };
  /** One tick: what the player's car touched, the car before the tick, the game's count of ticks (bumps/index.js step). */
  api.step = (contacts, car, tick) => {
    const g = get(), trip = g.fare?.phase === 'drop' ? g.fare.tripId ?? null : null;
    if (trip === null || g.mode !== 'driver' || g.walking) {
      // (nothing is paid when they leave early or the fare has run out: then the box goes at once)
      if (ride && trip !== ride.trip) { const paid = g.fare?.phase === 'complete' && !g.fare.depleted; last = ride; ride = null; gone = paid ? tick : -Infinity; }
      if (!ride ? tick - gone > BUMP_METER.stay * BUMP_METER.hz : true) hidden = true;
      return;
    }
    if (ride?.trip !== trip) {
      if (ride) last = ride;
      ride = { trip, wild: null, count: createCount(), at: tick };
    }
    const fresh = countBumps(ride.count, contacts, car, tick);
    if (ride.wild === null) {
      const m = mood(trip);
      if (!m && tick - ride.at < BUMP_METER.ask) return;
      ride.wild = m ? isWild(m) : wildOf(ride);
    }
    // (a bump, a new passenger, the end of the first seconds: else nothing is touched)
    if (fresh || hidden || shown?.trip !== trip || shown.deal !== isDeal(tick)) paint(tick);
    if (fresh) answer(ride);
  };
  return api;
}
