// The relics' rules: who is near, which ones are drawn, when one is found and what it pays.
// Pure: no DOM, no three.js, no clock. index.js feeds it the game; view.js and radar.js show the result.
import { FOOT, distanceText } from '../units.mjs';

/** The beam of an unfound relic shows from this near (m). */
export const BEAM_M = 300;
/** The radar wakes this near (m): the light in the street comes first, the line on the HUD only for a player who is close
 *  (owner, 2026-12-24: less on the screen; a drive through the city passes the edge of a beam every few minutes). */
export const RADAR_M = 170;
/** Found: the car comes this near (m). */
export const CAR_REACH_M = 5;
/** Found: on foot, this near (m). */
export const FOOT_REACH_M = 3;
/** Relics drawn at once (view.js keeps this many meshes). */
export const LIVE_MAX = 4;
/** A relic takes a place in the pool inside this distance (m): a little more than the beam's reach. */
export const LIVE_M = 360;
/**
 * The relics' own light: the beam in the world, the band on the base and the radar's bars. A warm white,
 * because every coloured column is taken (fares green and gold, the Playground's kinds in their colours, the
 * waypoint purple) and a shaft of light in the fog reads as "something is there" without a legend.
 */
export const RELIC_LIGHT = '#fff0c9';
/** Cents: one relic, a finished set of ten, all fifty. */
export const PAY = Object.freeze({ relic: 5000, set: 25000, all: 100000 });

/** The radar's words, by band: 0 is out of range, 5 is on top of it. No arrow and no metres: the beam does the pointing. */
export const BAND_WORDS = Object.freeze(['', 'Faint', 'Warm', 'Warmer', 'Hot', 'Right here']);
// A band begins inside this distance (m). Band 1 begins at RADAR_M.
const BAND_START = Object.freeze([Infinity, RADAR_M, 120, 75, 40, 14]);
/** Leaving a band for a colder one takes this much more distance, so the word does not flicker at an edge. */
const SLACK = 1.08;

/**
 * How warm a distance is: 0 (out of range) to 5 (right here). `was` is the band shown now: a colder band is
 * only taken once the distance is clearly past the edge.
 */
export function band(d, was = 0) {
  if (!(d <= RADAR_M * (was >= 1 ? SLACK : 1))) return 0;
  let b = 1;
  while (b < 5 && d <= BAND_START[b + 1]) b++;
  if (b < was && d <= BAND_START[was] * SLACK) return was;
  return b;
}

/**
 * Where the player is, for the relics: writes { x, z, reach, onFoot } into `out` and returns it, or returns
 * null when the player is neither at a wheel nor on foot (the start screen, a tram ride, free flight).
 * `g` is ctx.get(), `state` the loops' state of this frame.
 */
export function playerSpot(g, state, out) {
  if (!g || state?.intro) return null;
  const walker = g.walking;
  if (walker && Number.isFinite(walker.x) && Number.isFinite(walker.z)) {
    out.x = walker.x; out.z = walker.z; out.reach = FOOT_REACH_M; out.onFoot = true;
    return out;
  }
  const car = g.car;
  if (state?.driving && car && Number.isFinite(car.x) && Number.isFinite(car.z)) {
    out.x = car.x; out.z = car.z; out.reach = CAR_REACH_M; out.onFoot = false;
    return out;
  }
  return null;
}

/** A relic may be picked up now: not in a race, not in a Playground run, not under a menu. */
export const mayFind = (state) => Boolean(state) && !state.racing && !state.run && !state.menu && !state.intro;

/**
 * True when a move from (ax, az) to (bx, bz) passes within `r` of (cx, cz). A fast car at a low frame rate
 * covers more than the reach in one frame, so the whole step counts, not only its end. A step longer than
 * `maxStep` is not driving (the car was placed somewhere else): then only its end counts.
 */
export function passesWithin(ax, az, bx, bz, cx, cz, r, maxStep = 25) {
  const dx = bx - ax, dz = bz - az, len2 = dx * dx + dz * dz;
  let px = bx, pz = bz;
  if (len2 > 0 && len2 <= maxStep * maxStep) {
    const t = Math.max(0, Math.min(1, ((cx - ax) * dx + (cz - az) * dz) / len2));
    px = ax + dx * t; pz = az + dz * t;
  }
  const ex = px - cx, ez = pz - cz;
  return ex * ex + ez * ez <= r * r;
}

/**
 * The nearest unfound relics around a point, without making garbage: scan(x, z, found, reach) fills
 * `live` (relic indices, nearest first, -1 for an empty place) and `liveD` (their distances) with the
 * unfound relics inside `reach`, and sets `nearest` and `distance` to the nearest unfound relic at any
 * distance (-1 and Infinity when all are found). `found` is a Uint8Array by relic index.
 */
export function createScanner(relics) {
  const n = relics.length;
  const xs = new Float64Array(n), zs = new Float64Array(n);
  for (let i = 0; i < n; i++) { xs[i] = relics[i].x; zs[i] = relics[i].z; }
  const s = { live: new Int16Array(LIVE_MAX).fill(-1), liveD: new Float64Array(LIVE_MAX).fill(Infinity), nearest: -1, distance: Infinity, scan };
  function scan(x, z, found, reach = LIVE_M) {
    const { live, liveD } = s;
    live.fill(-1); liveD.fill(Infinity);
    let best = -1, bestD2 = Infinity;
    const reach2 = reach * reach;
    for (let i = 0; i < n; i++) {
      if (found[i]) continue;
      const dx = xs[i] - x, dz = zs[i] - z, d2 = dx * dx + dz * dz;
      if (d2 < bestD2) { bestD2 = d2; best = i; }
      if (d2 > reach2) continue;
      // (insert into the short sorted list)
      let k = LIVE_MAX - 1;
      if (d2 >= liveD[k]) continue;
      while (k > 0 && liveD[k - 1] > d2) { liveD[k] = liveD[k - 1]; live[k] = live[k - 1]; k--; }
      liveD[k] = d2; live[k] = i;
    }
    for (let k = 0; k < LIVE_MAX; k++) if (live[k] >= 0) liveD[k] = Math.sqrt(liveD[k]);
    s.nearest = best; s.distance = best < 0 ? Infinity : Math.sqrt(bestD2);
    return s;
  }
  return s;
}

const WINDS = Object.freeze(['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west']);
/** The compass word from one point to another (+x east, +z south): 'north', 'south-west', ... */
export function compass(fx, fz, tx, tz) {
  const deg = (Math.atan2(tx - fx, fz - tz) * 180) / Math.PI;
  return WINDS[Math.round(((deg % 360) + 360) % 360 / 45) % 8];
}
/** A distance for a sentence, as the game writes them (450 ft, 1.2 mi), rounded so it does not pretend to aim. */
export const rough = (m) => (Number.isFinite(m) ? distanceText(Math.max(50 * FOOT, m)) : '');

/** Wallet ids: one payment each, for ever (the meter pays an id once). */
export const walletId = Object.freeze({
  relic: (id) => 'relic:' + id,
  set: (setId) => 'relic:set:' + setId,
  all: () => 'relic:all',
});

/**
 * What finding `relic` pays, given the ids found so far (the new one included) as `has(id)` and the bonuses
 * already paid as `paid(key)` (a set id, or 'all'):
 * [{ kind: 'relic' | 'set' | 'all', key, wallet, cents }] in the order to pay them.
 */
export function rewardsFor(relic, relics, has, paid = () => false) {
  const out = [{ kind: 'relic', key: relic.id, wallet: walletId.relic(relic.id), cents: PAY.relic }];
  let setDone = true, allDone = true;
  for (const r of relics) {
    if (has(r.id)) continue;
    allDone = false;
    if (r.set === relic.set) setDone = false;
  }
  if (setDone && !paid(relic.set)) out.push({ kind: 'set', key: relic.set, wallet: walletId.set(relic.set), cents: PAY.set });
  if (allDone && !paid('all')) out.push({ kind: 'all', key: 'all', wallet: walletId.all(), cents: PAY.all });
  return out;
}

/** The count, for the page and the Career rows: { found, total, sets: [{ id, name, years, tone, found, total, done }], setsDone }. */
export function progress(relics, sets, has) {
  const rows = sets.map((s) => ({ id: s.id, name: s.name, years: s.years, tone: s.tone, found: 0, total: 0, done: false }));
  const byId = new Map(rows.map((r) => [r.id, r]));
  let found = 0;
  for (const r of relics) {
    const row = byId.get(r.set);
    if (!row) continue;
    row.total++;
    if (has(r.id)) { row.found++; found++; }
  }
  for (const row of rows) row.done = row.total > 0 && row.found === row.total;
  return { found, total: relics.length, sets: rows, setsDone: rows.filter((r) => r.done).length };
}
