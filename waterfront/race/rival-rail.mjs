// The M1 rival: Dax follows the race route on a rail at race pace. There is no fast driving AI
// yet (race plan 2.3), so his speed comes from a profile built once from the route's own bends:
// a corner speed from its radius, a braking pass backwards and an acceleration pass forwards.
// Pure: the route object (waterfront/route.mjs) is the only input.
import { BOOST, createBoost, stepBoost, gainBoost, firing, pipsReady } from './boost.mjs';

// "Stock" tier. M1 set it for today's handling (owner decision 2026-11-28: a beatable pace for a
// taxi, not the best line the route allows): top 38, lateral 8, accel 3.4, a 3:51 leg. M3 raises it
// for the race tune the player now drives, so the race stays close: alone with his scripted bursts
// he runs leg 1 in about 3:08; the feel harness's test driver on the race taxi takes about 3:11
// with no boost or drift and 3:01 with both (feel.md). The rubber band closes the rest.
export const DAX_TUNE = Object.freeze({
  top: 43, // m/s on a straight (about 96 mph)
  lateral: 16, // m/s² in a corner
  accel: 4.6, // m/s² from rest, less near the top speed
  brake: 6, // m/s² into a corner
  step: 5, // m between profile samples
  laneShift: 1.5, // m/s at most sideways
});

const angle = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/** Speeds every `tune.step` metres from `from` to `to` (m/s). */
export function buildProfile(route, from, to, tune = DAX_TUNE) {
  const n = Math.max(2, Math.ceil((to - from) / tune.step) + 1);
  const v = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const s = from + i * tune.step;
    // The heading change over 20 m around the sample gives the bend's radius.
    const turn = Math.abs(angle(route.at(s + 10).heading - route.at(s - 10).heading));
    const radius = turn > 1e-4 ? 20 / turn : Infinity;
    v[i] = Math.min(tune.top, Math.sqrt(tune.lateral * radius));
  }
  v[n - 1] = Math.min(v[n - 1], tune.top);
  for (let i = n - 2; i >= 0; i--) v[i] = Math.min(v[i], Math.sqrt(v[i + 1] ** 2 + 2 * tune.brake * tune.step));
  v[0] = 0;
  for (let i = 1; i < n; i++) {
    const a = tune.accel * (1 - 0.55 * v[i - 1] / tune.top);
    v[i] = Math.min(v[i], Math.sqrt(v[i - 1] ** 2 + 2 * a * tune.step));
  }
  return { from, to, step: tune.step, v };
}
export function profileSpeed(profile, s) {
  const x = (s - profile.from) / profile.step;
  if (x <= 0) return profile.v[1];
  const i = Math.min(profile.v.length - 2, Math.floor(x)), f = Math.min(1, x - i);
  return profile.v[i] * (1 - f) + profile.v[i + 1] * f;
}

/** Dax's pace multiplier from his lead in seconds: a light rubber band, off near the finish. */
export function bandPace(base, leadS, remainingM) {
  if (remainingM < 500) return base;
  return base * Math.min(1.05, Math.max(0.88, 1 - 0.03 * (leadS - 1)));
}

export function createRail(s, offset) {
  return { s, v: 0, offset, blocked: 0, pass: 0, extra: 0 };
}

/**
 * Milestone M3: Dax's scripted boost bursts (race plan 2.3 and the script: "Dax boosts at the top"
 * of Bay St, and on the long straights). He fires one burst at each of these route metres when his
 * own meter holds a pip; he fills it as the player does (cells he drives through, and +10 per s
 * through the corners where M4 has him drift). The rubber band never gives him boost.
 */
export const DAX_BOOST = Object.freeze({
  // (on the straights where his profile runs at his top speed: the Embarcadero, Beach St, Bay St)
  at: Object.freeze([450, 700, 1250, 2460, 3150, 3460, 3720, 3980, 4220, 5380, 5820]),
  driftCorners: Object.freeze([950, 1594, 2638, 2848, 4460, 4678, 4830]),
  driftZone: 22, // m each side of a corner
  ceiling: 52, // m/s (his Riptide Spider's boost ceiling)
  decay: .8, // m/s per s: the extra speed after a burst
});

/**
 * One tick. ctx: { profile, dt, pace, targetOffset(s), player: { s, d, speed } | null, tune }.
 * Dax never drives through the player: with the player ahead in his line he follows at the
 * player's speed, and after half a second he moves over to pass.
 */
/** Dax's meter and his burst schedule. */
export function createDaxBoost() {
  return { boost: createBoost(0), next: 0, press: false, bursts: 0 };
}
/**
 * One tick of Dax's scripted bursts at route metre s: a press at each burst metre if a pip is
 * ready, +10 per s through the drift corners. Cells he drives through are added with gainBoost
 * by the caller. Returns { dax, thrust, fired }.
 */
export function stepDaxBoost(d, s, dt) {
  let press = false, next = d.next, boost = d.boost;
  while (next < DAX_BOOST.at.length && s >= DAX_BOOST.at[next]) {
    if (pipsReady(boost) >= 1 && !firing(boost)) press = true;
    next++;
  }
  if (DAX_BOOST.driftCorners.some((c) => Math.abs(s - c) < DAX_BOOST.driftZone)) boost = gainBoost(boost, BOOST.gains.driftPerS * dt, 'drift');
  // (a press is a rising edge: the button is let go on the tick after)
  const b = stepBoost(boost, press && !d.press, dt, { seconds: BOOST.rivalSeconds });
  const fired = b.events.some((e) => e.type === 'fire');
  return { dax: { boost: b.boost, next, press, bursts: d.bursts + (fired ? 1 : 0) }, thrust: b.thrust, fired };
}

export function stepRail(rail, ctx) {
  const { profile, dt, pace = 1, targetOffset, player = null, tune = DAX_TUNE, thrust = 0, aim = null } = ctx;
  const base = profileSpeed(profile, rail.s + 3) * pace;
  // A burst raises his speed above the profile on a straight; it fades as the profile drops for a
  // corner (he then brakes to the profile) and bleeds off after the burst.
  let extra = rail.extra ?? 0;
  extra = thrust > 0 ? extra + thrust * dt : Math.max(0, extra - DAX_BOOST.decay * dt);
  extra = Math.min(extra, Math.max(0, DAX_BOOST.ceiling - base));
  const straight = Math.max(0, Math.min(1, (base - .75 * tune.top * pace) / (.25 * tune.top * pace)));
  let want = base + extra * straight;
  let { blocked, pass } = rail;
  // (`aim`: a cell row ahead he steers for, an offset, or null)
  const target = (aim ?? targetOffset(rail.s)) + (pass > 0 ? 3 : 0);
  if (player) {
    const ahead = player.s - rail.s, side = Math.abs(player.d - rail.offset);
    if (ahead > 0 && ahead < 8 && side < 2.3) {
      want = Math.min(want, Math.max(0, player.speed - 0.4));
      blocked += dt;
    } else blocked = Math.max(0, blocked - dt);
    if (blocked > 0.5 && pass <= 0) { pass = 4; blocked = 0; }
  }
  pass = Math.max(0, pass - dt);
  const a = rail.v < want ? Math.min(Math.max(tune.accel * pace, thrust), (want - rail.v) / dt) : -Math.min(tune.brake * 1.5, (rail.v - want) / dt);
  const v = Math.max(0, rail.v + a * dt);
  const shift = Math.max(-tune.laneShift * dt, Math.min(tune.laneShift * dt, target - rail.offset));
  return { s: rail.s + v * dt, v, offset: rail.offset + shift, blocked, pass, extra };
}

/** The leg's time on the profile at pace 1, in seconds (for tests and the HUD's estimate). */
export function profileTime(profile) {
  let t = 0;
  for (let i = 1; i < profile.v.length; i++) t += profile.step / Math.max(0.5, (profile.v[i - 1] + profile.v[i]) / 2);
  return t;
}
