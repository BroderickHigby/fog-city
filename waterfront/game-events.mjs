// The game's own event bus: one place where a finished fare, a race result, a medal, a postcard and
// the loops' own events are told to whoever listens. Facts only. Who listens decides what a fact is
// worth: waterfront/career gives XP for it, waterfront/gigs counts it toward a goal. Nothing here
// leaves the page (analytics.mjs is separate, and stays the only door to the network).
// Pure: no DOM, no three.js, no storage. A listener that throws never breaks the game or another listener.
//
// Events (type: detail). Every listener call gets { type, at (epoch ms), ...detail }.
//   fare        { cents, metres, mode: 'drive' | 'ride_along', tripId }            main.js, when a fare is paid
//   race        { course, position, field, won, how, seconds, rematch }           race/index.js, at the finish
//   challenge   { id, kind, district, score, medal, previousMedal, isNew }        Playground result (loops/index.js bridge)
//   postcard    { id, page, pageDone }                                            album, a new postcard
//   daily       { day, total, streak }                                            daily shift finished
//   flow        { points, cents, moves, chain, top, counts }                      flow/, a banked free-roam chain
//   street      { id, name, district, metres, newName }                           streets-driven/, a street driven for the first time
//   district    { district, percent }                                             streets-driven/, a district milestone (25, 50, 75, 100)
//   relic       { id, name, found, total }                                        relics/, a relic picked up
//   gig         { id, title, size, cents }                                        gigs/, a gig completed
//   rank        { rank, title, xp }                                               career/, a new rank
//   request     { id, tripId, title, met, cents }                                 fare-requests/, a rider's request at the drop-off
//   happening   { id, kind, title, cents, xp }                                    happenings/, a happening done in time
//   feat        { id, title, xp }                                                 feats/, a feat done (once each)
//   regular     { id, step, title, choice, cents, xp, ending }                    regulars/, a regular's ride, at the drop-off
//               (ending: 'a' or 'b' on a story's last ride, else null)
//   lost        { id, item, title, returned, cents, xp }                          lost-found/, a lost item given back (returned) or kept
//   grip        { id, title, stops, score, cents, xp }                            gripman/, a cable car run at the grip, at its end
//               (also leg 'outbound' | 'inbound', medal 'gold' | 'silver' | 'bronze' | null, full, letgos, letgoCount,
//               bells, bellCount, hard)
//   viewer      { id, place, title, flagged, missed, cents, xp }                  viewers/, a look through a coin viewer, at its end
//               (also score, named, falseFlags, first: the first paid look at that viewer)
//   angel       { id, deal, kind: 'stake' | 'exit' | 'fold', title, cents, xp }   angel/, a stake bought, an exit paid, a startup folded
//               (also price, the stake's cost in cents; open, the stakes open after a stake; mult, the exit's multiple)
//   coldchain   { id, run: 'dough' | 'bricks', title, delivered, grade, cents, xp }  cold-chain/, a temperature-kept delivery, at its end
//               (also points, inBand (0 to 1), seconds, late, temp, repeat, share, why, day (the city's calendar day),
//               price (dough: $ a slice) or utilization (bricks: %, the run's mean))
//   mixer       { id, title, escaped, cornered, seconds, cents, xp }              mixer/, a slip out of the foggy mixer, at its end
//               (also spotted, unseen, clean, how 'escaped' | 'caught' | 'late' | 'left', clock, weather, first)
//   mission     { id, name, won, stars (0 to 3), cents, seconds, first, xp }      missions/, a mission at its end, won or lost
// A module may add a type of its own; add it to this list so the next reader finds it.

/** The event types the game emits today (documentation and a guard for tests). */
export const GAME_EVENTS = Object.freeze(['fare', 'race', 'challenge', 'postcard', 'daily', 'flow', 'street', 'district', 'relic', 'gig', 'rank', 'request', 'happening', 'feat',
  'regular', 'lost', 'grip', 'viewer', 'angel', 'coldchain', 'mixer', 'mission']);

const KEEP = 60;

/** A bus of its own (tests); the game uses the shared one below. `now` gives the event's time. */
export function createGameEvents(now = () => Date.now()) {
  const listeners = new Set();
  const recent = [];
  function emit(type, detail = {}) {
    if (typeof type !== 'string' || !type) return null;
    const event = Object.freeze({ ...detail, type, at: now() });
    recent.push(event);
    if (recent.length > KEEP) recent.shift();
    for (const fn of [...listeners]) {
      try { fn(event); } catch (error) { console.warn('[game-events] listener', type, error); }
    }
    return event;
  }
  /** Listen to every event (or only `types`). Returns the function that stops it. */
  function on(fn, types = null) {
    if (typeof fn !== 'function') return () => {};
    const wanted = types ? new Set([].concat(types)) : null;
    const wrapped = wanted ? (e) => { if (wanted.has(e.type)) fn(e); } : fn;
    listeners.add(wrapped);
    return () => listeners.delete(wrapped);
  }
  return { emit, on, recent: (n = KEEP) => recent.slice(-n), count: () => listeners.size };
}

const shared = createGameEvents();
/** Tell the game something happened. Cheap; safe to call from the frame loop's event paths. */
export const emitGameEvent = shared.emit;
/** Listen: `onGameEvent(fn)` for every event, `onGameEvent(fn, 'fare')` or `onGameEvent(fn, ['fare', 'race'])` for some. */
export const onGameEvent = shared.on;
/** The last events, oldest first (tests and pictures). */
export const recentGameEvents = shared.recent;
