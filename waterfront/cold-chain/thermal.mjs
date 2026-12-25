// The cargo's temperature (waterfront/cold-chain): a sourdough starter that wants to stay warm, a pallet of AI chips
// that runs hot. Pure: no DOM, no three.js, no clock, no storage. Every step is a number of sim ticks (60 a second), so
// a paused game stands still and a test can step a whole run at once.
//
// One model for both, Newton's cooling with a heat input: the cargo moves toward the air with a conductance that grows
// with the airflow over it (the cab's speed plus the bay breeze), and heat comes in from the sun and, for the chips,
// from their own load:
//     dT/dt = k (T_air - T) + q,   k = k0 + kv * (speed + wind),   q = sun * qSun + qSelf
// so the cargo settles at T_air + q / k: high when the cab stands still (k is small), low at speed in a cool breeze.
// The heat is mostly the cargo's own (the starter's warm box, the chips' load), so the throttle answers in every weather
// and the gauge moves within seconds: that is the game.
// Stepped exactly (an exponential), so one step of a minute is the same as 3,600 steps of a tick.
// The chips also take a knock: a hard stop, a hard landing and a crash each add heat at once. (Speeding up does not:
// on a keyboard the throttle is all or nothing.)
//
//   dough    a starter "older than the bridge": in its band (74 to 81 °F) it is happy; under it, it falls asleep; over
//            it, it goes sour. Ruined under 15 °C (59 °F: dormant) or over 35 °C (95 °F). Its warm box and the sun
//            warm it, airflow cools it toward the air: about 35 mph holds it in the middle of the city, a sprint cools
//            it, a red light warms it.
//   bricks   compute bricks, invented AI chips running a burn-in on the way: they throttle over 90 °C and shut down over
//            105 °C. Airflow cools them; the sun, a stop and hard driving heat them. Keep moving, keep it smooth, take
//            the breeze.

import { DEFAULT_WEATHER, climate } from './climate.mjs';

/** Sim ticks in a second. */
export const TICK_S = 1 / 60;

/** °C of a °F: the starter is told in °F, the chips in °C. */
const F = (f) => ((f - 32) * 5) / 9;

export const CARGO = Object.freeze({
  dough: Object.freeze({
    id: 'dough',
    /** The bakery hands it over in the middle of its band. */
    start: F(77.5),
    /** Happy between these (°C): 74 to 81 °F. */
    band: Object.freeze([F(74), F(81)]),
    /** Ruined under or over these (°C). */
    ruin: Object.freeze([15, 35]),
    /** Asleep under this, very sour over this (°C): the card's second step on each side. */
    deep: Object.freeze([F(68), F(87)]),
    /** Conductance standing still (1/s) and per m/s of airflow (half a minute to settle at 45 mph). */
    k0: 0.0012, kv: 0.00115,
    /** Heat from the full sun and from its warm box (°C/s): standing still it gains about 0.2 °F a second. */
    qSun: 0.04, qSelf: 0.085,
    knock: null,
  }),
  bricks: Object.freeze({
    id: 'bricks',
    /** Hot from the burn-in on the pier: 15 °C short of the throttle. */
    start: 75,
    /** Throttles over this (°C) ... */
    limit: 90,
    /** ... shuts down over this. */
    ruin: 105,
    /** Running hot under this (the card's first warning). */
    warm: 80,
    /** Conductance standing still and per m/s of airflow (heat sinks: slow when still, quick at speed). */
    k0: 0.0012, kv: 0.00045,
    /** Heat from the full sun and from the chips' own load (°C/s): standing still they gain about 0.2 °C a second (and
     * a benchmark every half minute on top: runs.mjs EVENTS). */
    qSun: 0.08, qSelf: 0.21,
    /** Hard driving: braking harder than `brake` m/s² adds `perBrake` °C for each m/s of speed it takes off (the cab's
     * full brake, the S key, is about 16 m/s² in the game, its full throttle about 12; so a full stop from 35 mph costs
     * a good 1 °C, and letting it roll to a stop, or half a trigger, costs nothing); a landing over `landing` m/s adds
     * `perLanding` °C per extra m/s; a crash adds `hit` °C. */
    knock: Object.freeze({ brake: 10, perBrake: 0.08, landing: 3, perLanding: 1.5, hit: 2.5 }),
  }),
});

/** A cargo's state: its temperature (°C), its trend (°C a minute, smoothed), the heat the knocks added (°C) and the
 * last knock's kind ('stop', 'landing', 'crash' or null). Plain JSON. */
export function startCargo(id, at = null) {
  const c = CARGO[id];
  if (!c) return null;
  return { id, t: Number.isFinite(at) ? at : c.start, rate: 0, knocks: 0, kick: null };
}

/** The conductance of cargo `c` at `airflow` m/s. */
export const conductance = (c, airflow) => c.k0 + c.kv * Math.max(0, airflow);
/** The temperature the cargo settles at in `env` ({ air, sun, wind, speed, lift }): the map's tint and the tests. */
export function settlesAt(id, env) {
  const c = CARGO[id];
  const k = conductance(c, Math.abs(env.speed ?? 0) + Math.max(0, env.wind ?? 0));
  return (env.air ?? 0) + Math.max(0, env.lift ?? 0) + (c.qSun * clamp01(env.sun ?? 0) + c.qSelf) / k;
}

/**
 * The weather's balance: a cool, grey day would leave the starter asleep the whole way and the chips cool on any road,
 * so the run brings warmth of its own: the bakery packs the jar in its warm box, the CEO runs a heavier benchmark.
 * It lifts the air the cargo feels (°C), belt by belt, just enough that in each belt's reference district (the Inner
 * Sunset, the Financial District, South of Market), at 31 mph and off the breeze, the cargo settles where it would on a
 * clear afternoon. So the weather never makes a run easy or hopeless: the districts and the breeze keep their whole
 * say, and with less sun a stop costs less. 0 on a clear day.
 */
export const BALANCE_AT = Object.freeze({
  speed: 14, west: 'inner-sunset', middle: 'financial-district-south-beach', east: 'south-of-market',
});
const balance = new Map();
export function weatherLift(id, weather, belt = 'middle') {
  const c = CARGO[id];
  const district = BALANCE_AT[belt];
  if (!c || typeof district !== 'string') return 0;
  const key = id + '|' + weather + '|' + belt;
  if (balance.has(key)) return balance.get(key);
  const at = (w) => settlesAt(id, { ...climate(district, false, w), speed: BALANCE_AT.speed });
  const gap = at(DEFAULT_WEATHER) - at(weather);
  const lift = gap > 0 ? Math.round(gap * 10) / 10 : 0;
  balance.set(key, lift);
  return lift;
}

const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
/** The trend's smoothing (s): long enough that a gust does not flip the arrow, short enough to answer a stop. */
const TREND_S = 4;

/**
 * Step the cargo `s` by `ticks` sim ticks in `env`: { air (°C), sun (0 to 1), wind (m/s), speed (m/s), lift (°C, the
 * weather's balance: weatherLift), accel (m/s², the cab's change of speed over this step: under 0 when it slows down),
 * landing (m/s, a landing's impact this step, else 0), hits (crashes this step) }. Returns `s` (its t and rate changed).
 */
export function stepCargo(s, env, ticks) {
  const c = CARGO[s?.id];
  if (!c || !(ticks > 0)) return s;
  const dt = ticks * TICK_S;
  const before = s.t;
  const k = conductance(c, Math.abs(env.speed ?? 0) + Math.max(0, env.wind ?? 0));
  const eq = (env.air ?? 0) + Math.max(0, env.lift ?? 0) + (c.qSun * clamp01(env.sun ?? 0) + c.qSelf) / k;
  s.t = eq + (s.t - eq) * Math.exp(-k * dt);
  const knock = c.knock;
  if (knock) {
    let add = 0;
    // (a hard stop: the speed it takes off, so the knock does not depend on how the step is cut)
    const brake = -(env.accel ?? 0);
    if (brake > knock.brake) add += knock.perBrake * brake * dt;
    const land = env.landing ?? 0;
    if (land > knock.landing) add += knock.perLanding * (land - knock.landing);
    const hits = env.hits ?? 0;
    if (hits > 0) add += knock.hit * hits;
    if (add > 0) { s.t += add; s.knocks += add; s.kick = hits > 0 ? 'crash' : land > knock.landing ? 'landing' : 'stop'; }
  }
  // (the trend: °C a minute, smoothed over TREND_S)
  const now = ((s.t - before) / dt) * 60;
  const w = 1 - Math.exp(-dt / TREND_S);
  s.rate += (now - s.rate) * w;
  return s;
}

/**
 * Where the cargo is now, for the card and the judge: 'cold' | 'asleep' | 'good' | 'warm' | 'sour' | 'ruined' (dough),
 * 'cool' | 'warm' | 'throttle' | 'ruined' (bricks).
 */
export function zoneOf(id, t) {
  const c = CARGO[id];
  if (!c || !Number.isFinite(t)) return null;
  if (id === 'dough') {
    if (t < c.ruin[0] || t > c.ruin[1]) return 'ruined';
    if (t < c.deep[0]) return 'asleep';
    if (t < c.band[0]) return 'cold';
    if (t > c.deep[1]) return 'sour';
    if (t > c.band[1]) return 'warm';
    return 'good';
  }
  if (t > c.ruin) return 'ruined';
  if (t > c.limit) return 'throttle';
  if (t > c.warm) return 'warm';
  return 'cool';
}

/** Is the cargo where it should be (the dough in its band, the chips under their limit)? */
export function isGood(id, t) {
  const z = zoneOf(id, t);
  return id === 'dough' ? z === 'good' : z === 'cool' || z === 'warm';
}

/** The chips' utilization (%) at `t` °C: 100 under the limit, 4 points less for each degree over it, 40 at least. */
export function utilization(t) {
  const over = t - CARGO.bricks.limit;
  return over <= 0 ? 100 : Math.max(40, Math.round(100 - 4 * over));
}

/** The trend as an arrow: '▲▲' rising fast, '▲', '▶' steady, '▼', '▼▼' falling fast. `rate` in °C a minute. */
export function trendArrow(rate) {
  if (!Number.isFinite(rate)) return '\u25b6';
  if (rate > 5) return '\u25b2\u25b2';
  if (rate > 1) return '\u25b2';
  if (rate < -5) return '\u25bc\u25bc';
  if (rate < -1) return '\u25bc';
  return '\u25b6';
}
