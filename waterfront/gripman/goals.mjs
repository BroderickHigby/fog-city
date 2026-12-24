// What a run at the grip asks, along one leg of the Powell-Hyde line (pure: no DOM, no three.js).
//
// A leg runs from one turntable to the other: outbound from Powell & Market to Hyde & Beach (s 0 to route.outbound),
// inbound back (s route.outbound to route.length). Its goals come from the built line (cable-car/route.mjs
// buildCableRoute): s is the distance along the line.
//   stop    the named stops where riders wait this run: stop within a few metres, wait while they get on and off, go
//   bell    every street corner the car crosses (not the alleys): ring within 40 m before it
//   let-go  where the real car must drop the cable: grip off as the car passes the mark, grip again after it
// Which named stops have riders is chosen once a run, from its serial: the same run always asks the same.
//
// The let-go points (checked 2026-12-23):
//   Powell & California, both ways: the Powell cable runs under the California cable, so a Powell car drops the rope
//     at the "Let-Go" plate and coasts across (cablecarmuseum.org "The Anatomy of How Cable Cars Operate";
//     streetcar.org "How cable cars work"; cable-car-guy.com "How Do Cable Cars Work?"). A wharf-bound car then
//     freewheels downhill to Jackson St; one bound for Market takes the rope again right after the crossing.
//   Jackson & Mason, outbound: at the end of the block of Jackson the two Powell lines share, "Hyde cars drop the rope
//     again to cross the track that returns the Mason line" (streetcar.org "Ride the Cable Car Lines"; the museum
//     names Powell & California and Mason & Jackson as the crossings).
//   Washington & Mason, inbound: the Hyde cable comes back down Hyde and along Washington into the powerhouse at Mason;
//     the Powell cable leaves the powerhouse there, down Washington to Powell (cable-car-guy.com): the car lets go of
//     one cable and takes the other.
// The game's cable car has no gravity (cable-car/service.mjs: with the grip off it slows at 1.6 m/s²), so a car that
// lets go too early stops short of the mark; it grips again and lets go nearer.

/** The cable's speed (m/s), as cable-car/route.mjs CABLE_SPEED: the leg's clock is set from it. */
export const CABLE = 4.25;
/** Slow-down with the grip off (m/s²): cable-car/service.mjs, 1.6 × SERVICE.brake. Used for the "let go now" cue. */
export const COAST = 1.6;
/** Take-up with the grip on (m/s²): cable-car/service.mjs SERVICE.accel. */
export const GRIP = 0.55;
/** Ring within this many metres before a corner. */
export const BELL_BEFORE = 40;
/** A ring counts this far past the corner too (the front of the car is over it). */
export const BELL_AFTER = 3;
/** The let-go mark stands this far before the crossing street's centre line (the near rail of its track). */
export const LETGO_BEFORE = 2;
/** A stop is served when the car stands still from this far before its mark to this far after it (m). */
export const STOP_BEFORE = 6;
export const STOP_AFTER = 4;
/** Riders per car, as the real Powell cars (Wikipedia "San Francisco cable car system": 60, 29 seated). */
export const CAPACITY = 60;

export const LEGS = Object.freeze({
  outbound: Object.freeze({ id: 'outbound', from: 'powell', to: 'hyde', title: 'To Hyde & Beach', start: 'Powell & Market', end: 'Hyde & Beach' }),
  inbound: Object.freeze({ id: 'inbound', from: 'hyde', to: 'powell', title: 'To Powell & Market', start: 'Hyde & Beach', end: 'Powell & Market' }),
});

export const LET_GO_POINTS = Object.freeze([
  Object.freeze({ id: 'california-out', leg: 'outbound', street: 'Powell St', cross: 'California St', why: 'The Powell cable runs under the California cable' }),
  Object.freeze({ id: 'mason-out', leg: 'outbound', street: 'Jackson St', cross: 'Mason St', why: 'The Hyde car crosses the Mason line' }),
  Object.freeze({ id: 'mason-in', leg: 'inbound', street: 'Washington St', cross: 'Mason St', why: 'The car changes cables at the powerhouse' }),
  Object.freeze({ id: 'california-in', leg: 'inbound', street: 'Powell St', cross: 'California St', why: 'The Powell cable runs under the California cable' }),
]);

/** Named stops more riders use: Union Square, the California crossing, the crooked block of Lombard, the Wharf end. */
export const BUSY_STOPS = Object.freeze(['Geary St', 'Post St', 'California St', 'Lombard St', 'Union St', 'North Point St']);
/** Called stops in a full leg: at least, at most. */
export const CALLED = Object.freeze({ least: 3, most: 8 });

/** A street's name for the player ("Ofarrell St" in the road graph is O'Farrell St). */
export function streetName(name) {
  if (name === 'Ofarrell St') return 'O\'Farrell St';
  return String(name ?? '');
}

/** Street corners, not alleys: the same test the line uses for its corner stops (cable-car/route.mjs). */
export const isCorner = (cross) => /( St| Ave|Broadway)$/.test(cross ?? '');

/** 'Powell St' to 'Powell', 'Pacific Ave' to 'Pacific' (for a corner's name: 'Powell & California'). */
const shortName = (name) => streetName(name).replace(/ (St|Ave)$/, '');

/**
 * The corner nearest cycle distance s (a car at a corner stop stands 11.5 m before the crossing), as
 * 'Powell & California', or null when no street corner is within 60 m.
 */
export function cornerName(route, s) {
  let best = null;
  for (const c of route.crossings ?? []) {
    if (!isCorner(c.cross)) continue;
    const d = Math.abs(c.s - s);
    if (d <= 60 && (!best || d < best.d)) best = { d, c };
  }
  return best ? shortName(best.c.street) + ' & ' + shortName(best.c.cross) : null;
}

/** The leg a car is on at cycle distance s, or that a car on a table starts next: 'outbound' or 'inbound'. */
export function legAt(route, s, mode = 'run', table = null) {
  if (mode === 'table') return table?.id === 'hyde' ? 'inbound' : 'outbound';
  return s < route.outbound ? 'outbound' : 'inbound';
}

/** The leg's span along the line: { from, to, length }. */
export function legSpan(route, leg) {
  return leg === 'outbound' ? { from: 0, to: route.outbound, length: route.outbound } : { from: route.outbound, to: route.length, length: route.length - route.outbound };
}

/**
 * Every goal a leg can ask, from the built line: { leg, span, stops, bells, letgos }, each sorted by s.
 *   stops:  [{ s, stop (index in route.stops), name, busy }]          the named stops
 *   bells:  [{ s, name }]                                              the corners (s: the crossing's centre)
 *   letgos: [{ s, cross (the crossing's s), id, name, why }]          s: the mark
 */
export function legGoals(route, leg) {
  const span = legSpan(route, leg);
  const inLeg = (s) => s > span.from + 1 && s < span.to - 1;
  const stops = [];
  route.stops.forEach((st, i) => { if (st.named && inLeg(st.s)) stops.push({ s: st.s, stop: i, name: streetName(st.cross), busy: BUSY_STOPS.includes(st.cross) }); });
  const bells = [];
  for (const c of route.crossings) if (inLeg(c.s) && isCorner(c.cross) && !bells.some((b) => Math.abs(b.s - c.s) < 6)) bells.push({ s: c.s, name: streetName(c.cross) });
  const letgos = [];
  for (const p of LET_GO_POINTS) {
    if (p.leg !== leg) continue;
    const c = route.crossings.find((k) => k.street === p.street && k.cross === p.cross && inLeg(k.s));
    if (c) letgos.push({ s: c.s - LETGO_BEFORE, cross: c.s, id: p.id, name: streetName(p.cross), why: p.why });
  }
  const byS = (a, b) => a.s - b.s;
  return { leg, span, stops: stops.sort(byS), bells: bells.sort(byS), letgos: letgos.sort(byS) };
}

// ---------------------------------------------------------------------------------------------- riders
/** A small seeded random generator (mulberry32): the same seed gives the same numbers. */
export function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** A number from a text (FNV-1a), for seeds. */
export function hashText(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}

/** Seconds a stop takes for `moves` riders getting on and off. */
export const dwellSeconds = (moves) => Math.max(3, 1.5 + 0.9 * moves);

/**
 * Which named stops have riders this run, and how many get on and off: [{ s, name, on, off }] (only the called ones),
 * plus `aboard`, the riders on the car as it leaves the turntable. Seeded by the run's serial and the leg.
 */
export function chooseRiders(goals, serial) {
  const rnd = seeded(hashText('grip:' + serial + ':' + goals.leg));
  const draws = goals.stops.map((st) => ({ st, d: rnd(), p: st.busy ? 0.65 : 0.3 }));
  const called = new Set(draws.filter((x) => x.d < x.p).map((x) => x.st));
  // (at least a few, never a stop every block: the busy stops come first when some must be added, the quiet last when some go)
  const rank = [...draws].sort((a, b) => (b.st.busy - a.st.busy) || (a.d - b.d));
  for (const x of rank) { if (called.size >= Math.min(CALLED.least, draws.length)) break; called.add(x.st); }
  for (const x of [...rank].reverse()) { if (called.size <= CALLED.most) break; called.delete(x.st); }
  const start = 8 + Math.floor(rnd() * 9);
  let aboard = start;
  const out = [];
  for (const { st } of draws) {
    if (!called.has(st)) continue;
    let off = Math.min(aboard, Math.floor(rnd() * 4));
    let on = Math.min(CAPACITY - aboard + off, Math.floor(rnd() * 5));
    if (on + off === 0) { if (aboard > 0) off = 1; else on = 1; }
    aboard += on - off;
    out.push({ s: st.s, name: st.name, on, off });
  }
  return { stops: out, aboard: start };
}
