// Test players for the specs: two thumbs on the glass that see late, shake, press too early or too late and forget a corner. They
// steer and press the pedals of pedals.mjs as a person does, so what they need for a race says how hard it is. Nothing of the game uses this.
//
//   const it = createPhoneRace(data, { seed }), thumb = createThumb('average', it, seed);  it.start();  while (…) thumb.step();
import { DT } from './race.mjs';
import { brakeNow, cornerAt } from './help.mjs';
import { createPedals, stepPedals } from './pedals.mjs';
import { seeded } from '../race/rival-driver.mjs';

/**
 * `sees`: ticks until the hands do what the eyes have seen; `shakes`: of the wheel, share of its way; `brake`: seconds from the light on
 * the brake button to the finger on it, least and most; `wheel`: metres before the middle of a corner at which the wheel is turned, first
 * and last; `forgets`: the share of the corners that it comes to on full gas; `boosts`: seconds that a full boost waits for the finger
 * (null: it never boosts); `rocket`: seconds from the moment the rocket is there to the finger on it, least and most (without it: it
 * never fires); `lateral`: how tight it dares to steer.
 */
export const THUMBS = Object.freeze({
  new: Object.freeze({ sees: 15, shakes: .28, brake: [.15, .75], wheel: [-30, -4], forgets: .3, boosts: null, rocket: [.6, 4], lateral: 12 }),
  average: Object.freeze({ sees: 10, shakes: .15, brake: [.1, .5], wheel: [-24, -8], forgets: .08, boosts: 3, rocket: [.4, 2.5], lateral: 13 }),
  good: Object.freeze({ sees: 7, shakes: .08, brake: [.1, .3], wheel: [-20, -10], forgets: 0, boosts: 1, rocket: [.3, 1.2], lateral: 14 }),
  best: Object.freeze({ sees: 4, shakes: .03, brake: [.12, .2], wheel: [-18, -12], forgets: 0, boosts: .3, rocket: [.2, .5], lateral: 15 }),
});

export function createThumb(kind, it, seed = 1, { rockets = true } = {}) {
  const K = typeof kind === 'string' ? THUMBS[kind] : kind, random = seeded((seed * 7919 + 13) >>> 0), between = ([a, b]) => a + random() * (b - a);
  let pedals = createPedals(), t = 0, lane = 0, seen = [], corner = null, ready = 0, red = null, taps = 0; // (red: seconds until the finger is on the rocket's button)
  /** Where it wants to drive: past the cars ahead, and not far from the middle. */
  function choose(near, v) {
    const { route } = it.course, half = route.street(near.s).width / 2 - 1.5;
    const others = it.rivals.map((r) => { const q = route.nearest(r.d.car.x, r.d.car.z, r.d.progress.s); return { ds: q.s - near.s, d: q.d, v: r.d.car.speed }; }).filter((r) => r.ds > -3 && r.ds < 45);
    let best = null;
    for (let d = -half; d <= half; d += .8) { const cost = Math.abs(d - lane) * .5 + Math.abs(d) * .15 + others.reduce((sum, r) => sum + (Math.abs(d - r.d) < 2.4 && (r.v < v + 2 || r.ds < 6) ? (48 - r.ds) / 6 : 0), 0); if (!best || cost < best.cost) best = { d, cost }; }
    lane = best.d;
  }
  /** One tick of the race with these thumbs. Returns the controls that the race got. */
  function step() {
    const { route } = it.course, { car, progress: { s } } = it, near = route.nearest(car.x, car.z, s), v = Math.hypot(car.speed, car.lateral ?? 0);
    if (t++ % 6 === 0) choose(near, v);
    seen.push(it.autopilot({ boost: false, lateral: K.lateral, cruise: 90, lane }).steer); if (seen.length > K.sees + 1) seen.shift();
    const shake = K.shakes * (Math.sin(t / 29 + seed * 2) + .6 * Math.sin(t / 11 + seed)); let wheel = Math.max(-1, Math.min(1, seen[0] + shake)), held = 'gas';
    // A corner: the button lights up, the finger comes, then the wheel, and when the car looks down the next street it goes back to Gas.
    if (!corner && brakeNow(route, s, v)) { const { at, angle } = cornerAt(route, s, car); if (angle) corner = { middle: s + at, side: Math.sign(angle), press: random() < K.forgets ? Infinity : between(K.brake), wheel: between(K.wheel), off: 0, t: 0 }; }
    if (corner) {
      corner.t += DT; const d = s - corner.middle, slid = pedals.mode === 'out';
      if (corner.t >= corner.press) { held = 'brake'; if (d > corner.wheel) wheel = corner.side; }
      if (slid || d > 12) corner.off += DT;
      if (corner.off > K.sees * DT * 1.5 || d > 45) corner = null;
    }
    const straight = !corner && Math.abs(seen[0]) < .25 && v > 20; ready = K.boosts !== null && straight && it.boost.pips > 0 ? ready + DT : 0;
    if (ready > K.boosts) { held = 'shift'; if (it.boost.firing) ready = 0; }
    // A rocket: the button is red while somebody is ahead. (No thumb looks for it before a corner; it is a short tap, and the gas stays on.)
    if (!it.rocket?.loaded || !K.rocket || !rockets) red = null; else if (straight && it.rocket.aim) { red = (red ?? between(K.rocket)) - DT; if (red <= 0) { red = null; taps = 7; } }
    if (taps > 0) { taps--; if (held === 'gas') held = 'rocket'; }
    const got = stepPedals(pedals, wheel, new Set([held]), car.speed, DT, { corner: (top) => cornerAt(route, s, car, top) }); pedals = got.state;
    it.step(got.input); return got.input;
  }
  return { step };
}
