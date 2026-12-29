// The basic controls, shown at the bottom of the screen at the moment they are needed (owner, 2026-12-28, on his trainer:
// "you should put the basic controls at the bottom. When they're necessary, like drifting, for example, should be shown when
// I'm going too fast into a curve. It should show like right bumper drift"; and, stuck on a car the same night: "Left
// trigger to go back"). One hint at a time, named for what the player holds: a controller, the keys, or a touch screen.
// Pure: plain data in and out, no DOM, no clock. One step per sim tick.
//
//  - drift:   the car comes too fast into a curve and the drift button is not down. Two ways to know it:
//             ahead:   the route's next real corner (turn-ahead.mjs, waypoints.mjs courseCorners) is HINTS.ahead s away or
//                      nearer, the car is on that route and faster than the corner takes (cornerSpeed);
//             pushing: the player holds the steering at its end (HINTS.steer or more) for HINTS.drift.pushFor s at
//                      HINTS.drift.speed or faster, and the car corners at HINTS.pushG or more: the tyres are at their limit
//                      and the player still wants it to turn tighter. (Measured in the release build, 2026-12-29: at full
//                      lock the car corners at 2 to 2.7 g from 25 to 80 mph, so a full lock held there means the turn is
//                      too tight for that speed. The wheels' own angle tells nothing: the game takes lock away with speed.)
//             It goes once the drift button is down, or HINTS.linger s after the reason is gone.
//  - reverse: the gas is held, the car does not get anywhere (under HINTS.reverse.progress m in HINTS.reverse.after s) and it
//             stands against something (a contact within HINTS.reverse.touched ticks), as a car does nose to a wall or a car.
//             It goes once the player brakes or backs up, the car is HINTS.reverse.away m from where it stood, or the gas is let
//             go for HINTS.linger s.
//  - drift-how: in a drift zone (Playground, owner 2026-12-28: "it should be very clear, like how to drift ... North Beach
//             drift"): "Hold RB and steer to drift" from the start of the run, gone while the car drifts, back after
//             HINTS.teachIdle s without a drift. The other drift hint does not show there.
// A hint is never shown while the player does not drive by hand (on foot, a menu, a tram, the race's auto steering, a
// tumble, the car in the air for HINTS.air s). Each kind waits HINTS.again s before it shows again, HINTS.afterUse s after the player did
// what it said (they know it now; it still comes back when it is needed again).
import { row } from '../controls/bindings.mjs';

export const HINTS = Object.freeze({
  steer: .9, // share of full lock that counts as the steering at its end
  ahead: 2.2, // s to the corner, at the car's speed
  pushG: 1.4, // g the car corners at, at the least, while the steering is at its end (under it, it is not turning: a wall)
  cornerG: 20, // m/s^2 a car takes round a street corner without a drift (about 2 g: it reaches 2 to 2.7 at full lock)
  onRoute: 4.5, // m from the route's lane, and HINTS.onHeading rad off its way, for the corner ahead to count
  onHeading: .45,
  drift: Object.freeze({ speed: 15, show: .15, pushFor: .4 }), // m/s (34 mph); s the reason holds before it shows
  reverse: Object.freeze({ gas: .3, slow: 1, after: .8, progress: .6, touched: 30, away: 2.5 }),
  linger: 1.2, // s a hint stays after its reason is gone
  least: 1.5, // s a hint stays up at the least
  again: 6, afterUse: 20, // s before the same kind shows again
  air: .5, // s in the air before a hint goes
  teachIdle: 2.5, // s without a drift in a drift zone before its hint comes back
});

/** What the hint says on each device: the button, and the words after it. `pad` names an Xbox controller's buttons. The buttons come
 *  from the game's one list of buttons (controls/bindings.mjs: each row's `hint`, issue 760). */
const DRIFT = row('drift').hint, BRAKE = row('brake').hint;
export const HINT_TEXT = Object.freeze({
  drift: Object.freeze({ ...DRIFT, touch: 'Drift', words: 'to drift' }),
  reverse: Object.freeze({ ...BRAKE, touch: 'Brake', words: 'to back up' }),
  'drift-how': Object.freeze({ ...DRIFT, touch: 'Drift', words: 'and steer to drift' }),
});

/** The hint as it reads: { verb, key, words }, "Hold RB to drift". On a touch screen the key is the name of the button there. */
export function hintText(kind, device = 'keys') {
  const t = HINT_TEXT[kind];
  if (!t) return null;
  const key = t[device] ?? t.keys;
  return { verb: device === 'touch' && kind === 'reverse' ? 'Pull down to' : 'Hold', key: device === 'touch' && kind === 'reverse' ? null : key, words: device === 'touch' && kind === 'reverse' ? 'back up' : t.words };
}

/** The fastest a car takes a corner of `angle` rad (+ right) without a drift, m/s. A square street corner turns on about 11 m,
 *  a gentle bend of 50 degrees on about 24 m. */
export function cornerSpeed(angle, G = HINTS.cornerG) {
  const share = Math.min(1, Math.abs(angle) / (Math.PI / 2));
  return Math.sqrt(G * (11 + 22 * (1 - share)));
}

export function createHints() {
  return { show: null, up: 0, gone: 0, driftFor: 0, pushFor: 0, wait: { drift: 0, reverse: 0 }, teachIdle: Infinity,
    stuckFor: 0, stuckAt: null, gasOff: 0, stoodAt: null };
}

/** How hard the car corners, g (its speed by how fast it turns). */
export const cornerG = (car) => Math.abs((car.speed ?? 0) * (car.yawRate ?? 0)) / 9.81;

/**
 * One tick. `h`: the state; `s`: {
 *   driving (the player drives the car by hand now), car ({ x, z, speed, yawRate, grounded, sinceContact }),
 *   steer (the player's steering, -1 to 1), throttle (-1 to 1), brake (0 to 1), drifting (the drift button is down),
 *   corner ({ metres, angle } of the route's next real corner, or null), onRoute (the car is on that route),
 *   teach ('drift' in a drift zone, or null), dt }.
 * Returns { h, show: 'drift' | 'drift-how' | 'reverse' | null, used: the kind the player just did what it said, or null }.
 */
export function stepHints(h, s) {
  const dt = s.dt ?? 1 / 60, car = s.car ?? {}, speed = Math.abs(car.speed ?? 0);
  const next = { ...h, wait: { drift: Math.max(0, h.wait.drift - dt), reverse: Math.max(0, h.wait.reverse - dt) } };
  let used = null;
  // (a player who drifts knows the button: no drift hint for a while after any drift, shown or not, on the ground or in the air)
  if (s.drifting && s.teach !== 'drift') next.wait.drift = Math.max(next.wait.drift, HINTS.afterUse);
  // (a wheel off the ground over a kerb or a bump is no reason to put a hint away: only a flight of HINTS.air s is)
  next.airFor = car.grounded === false ? (h.airFor ?? 0) + dt : 0;
  if (s.driving && car.grounded === false && next.airFor < HINTS.air) {
    // (a drift pressed in the air still counts: the hint goes and waits as on the ground)
    if (s.drifting && (h.show === 'drift' || h.show === 'drift-how')) {
      next.wait.drift = HINTS.afterUse;
      Object.assign(next, { show: null, up: 0, gone: 0, driftFor: 0, pushFor: 0 });
      return { h: next, show: null, used: 'drift' };
    }
    if (h.show) next.up = h.up + dt;
    return { h: next, show: next.show, used };
  }
  if (!s.driving || car.grounded === false) {
    Object.assign(next, { show: null, up: 0, gone: 0, driftFor: 0, pushFor: 0, stuckFor: 0, stuckAt: null, gasOff: 0, stoodAt: null });
    return { h: next, show: null, used };
  }
  // drift-how: in a drift zone, until the car drifts, and again after a while without one
  next.teachIdle = s.teach !== 'drift' ? Infinity : s.drifting ? 0 : h.teachIdle + dt;
  const teaching = s.teach === 'drift' && !s.drifting && next.teachIdle >= HINTS.teachIdle;
  if (h.show === 'drift-how' && !teaching) {
    Object.assign(next, { show: null, up: 0, gone: 0 });
    if (s.drifting) used = 'drift';
  }

  // drift: too fast into a curve, the drift button not down
  const R = HINTS.drift;
  const ahead = s.corner && s.onRoute && speed >= R.speed && s.corner.metres > 0 && s.corner.metres <= speed * HINTS.ahead && speed > cornerSpeed(s.corner.angle);
  const pushing = speed >= R.speed && Math.abs(s.steer ?? 0) >= HINTS.steer && cornerG(car) >= HINTS.pushG;
  next.driftFor = !s.drifting && ahead ? h.driftFor + dt : 0;
  next.pushFor = !s.drifting && pushing ? h.pushFor + dt : 0;
  const driftWanted = s.teach !== 'drift' && (next.driftFor >= R.show || next.pushFor >= R.pushFor);

  // reverse: gas on, nowhere to go, against something
  const V = HINTS.reverse;
  const gas = (s.throttle ?? 0) > V.gas && (s.brake ?? 0) < .05;
  const touching = (car.sinceContact ?? Infinity) <= V.touched;
  // (a car at rest against a wall stops reporting contacts: once a stand began with a touch, it lasts while the car stays put)
  if (gas && speed < V.slow && (touching || h.stuckAt)) {
    if (!h.stuckAt) { next.stuckAt = { x: car.x, z: car.z }; next.stuckFor = 0; }
    else if (Math.hypot(car.x - h.stuckAt.x, car.z - h.stuckAt.z) > V.progress) { next.stuckAt = { x: car.x, z: car.z }; next.stuckFor = 0; }
    else next.stuckFor = h.stuckFor + dt;
  } else if (!gas || speed >= V.slow) { next.stuckAt = null; next.stuckFor = 0; }
  const reverseWanted = next.stuckFor >= V.after;

  if (next.show === 'drift-how') {
    next.up = h.up + dt;
    if (reverseWanted && !next.wait.reverse) Object.assign(next, { show: 'reverse', up: 0, gone: 0, gasOff: 0, stoodAt: { x: car.x, z: car.z } });
    return { h: next, show: next.show, used };
  }
  if (h.show && next.show) {
    next.up = h.up + dt;
    let done = false;
    if (h.show === 'drift') {
      if (s.drifting) { done = true; used = 'drift'; }
      next.gone = driftWanted || ahead || pushing ? 0 : h.gone + dt;
    } else {
      const backing = (s.brake ?? 0) > .2 || (s.throttle ?? 0) < -.2;
      next.gasOff = gas ? 0 : h.gasOff + dt;
      if (backing && (car.speed ?? 0) < -.3) { done = true; used = 'reverse'; }
      else if (h.stoodAt && Math.hypot(car.x - h.stoodAt.x, car.z - h.stoodAt.z) > V.away) done = true;
      else if (!backing && next.gasOff >= HINTS.linger) done = true;
      next.gone = backing ? 0 : next.gasOff;
    }
    if (h.show === 'drift' && s.teach === 'drift' && !s.drifting) done = true; // (a drift zone began: its own hint takes over)
    if (!done && h.show === 'drift' && next.gone >= HINTS.linger && next.up >= HINTS.least) done = true;
    if (done) {
      next.wait[h.show] = used ? HINTS.afterUse : HINTS.again;
      Object.assign(next, { show: null, up: 0, gone: 0, gasOff: 0, stoodAt: null });
      if (used === 'drift') next.driftFor = next.pushFor = 0;
      if (h.show === 'reverse') { next.stuckFor = 0; next.stuckAt = null; }
    }
    if (next.show) return { h: next, show: next.show, used };
  }
  // (the reverse hint first: a car that cannot move needs it more than one that can)
  const kind = reverseWanted && !next.wait.reverse ? 'reverse' : teaching ? 'drift-how' : driftWanted && !next.wait.drift ? 'drift' : null;
  if (kind && !used) Object.assign(next, { show: kind, up: 0, gone: 0, gasOff: 0, stoodAt: kind === 'reverse' ? { x: car.x, z: car.z } : null });
  return { h: next, show: next.show, used };
}

/** The next of `turns` ({ s, angle }, turn-ahead.mjs realTurns: sorted by s) past `s` on the route: { metres, angle }, or null. */
export function nextCorner(turns, s) {
  if (!turns?.length) return null;
  let lo = 0, hi = turns.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (turns[mid].s <= s) lo = mid + 1; else hi = mid; }
  const t = turns[lo];
  return t ? { metres: t.s - s, angle: t.angle } : null;
}

/** Is the car on the route at `pos` ({ s, d }): within HINTS.onRoute m of its lane and pointing its way? */
export function onRouteAt(route, pos, heading) {
  if (!route || !pos) return false;
  const at = route.at(pos.s), lane = route.lane?.(pos.s) ?? 0;
  const off = Math.atan2(Math.sin(heading - at.heading), Math.cos(heading - at.heading));
  return Math.abs((pos.d ?? 0) - lane) <= HINTS.onRoute && Math.abs(off) <= HINTS.onHeading;
}
