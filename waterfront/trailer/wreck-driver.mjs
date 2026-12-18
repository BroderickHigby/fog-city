// Dax in the wreck (trailer review of assembly v3, 2026-12-01: "the driver stays upright on the underside of the
// upside-down car"). Pure timeline: no three.js, no DOM, no clock.
//
// Through the roll he stays in his seat, belted: his body is a child of the car's sprung body, so it turns with
// the car (wreck-driver.js puts the seated figure there). After the car has come to rest on its roof he hangs a
// beat, unbuckles, drops onto the roof lining, crawls out of his window on his belly, comes up onto hands and
// knees, stands, turns to where the taxi went and shakes his fist at it. Unhurt and angry; nobody is hurt.
//
// Frame (the exit frame): `u` metres out from the car's centre line on the side of his window, `w` metres along
// the car's long axis (+ to its front), `y` the hips' height over the road. Angles as driver-takeover/script.mjs:
// `tilt` leans the spine from upright toward the facing (PI/2 flat, face down); `seat` 1 the seated bones, 0 the
// standing ones; `upper` the same for the arms and back; `turn` 0 faces out of the window, 1 faces `look`.

import { BODY } from './wreck.mjs';

const clamp01 = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x);
const lerp = (a, b, k) => a + (b - a) * k;
const smooth = (x) => { const k = clamp01(x); return k * k * (3 - 2 * k); };

/** Seconds and metres of the climb out. */
export const CLIMB = Object.freeze({
  hang: 0.8, // s on his roof, still belted, after the car comes to rest
  drop: 0.35, // unbuckled: down onto the roof lining
  crawl: 1.75, // out of the window: on his belly, then on hands and knees
  rise: 0.7, // up onto his feet, turning to where the taxi went
  angry: 1.6, // the fist at the taxi, shaken three times, then down
  toW: null, // m along the car (exit frame w) where he ends up: null, beside his window; the stunt take: by the nose, clear of the car
  hands: 0, // s at the start of `angry` with both hands thrown up (the stunt take: stunt/wreck-dress.mjs STUNT_CLIMB)
  out: 1.0, // m: the hips this far outside the body's side at the end of the crawl
  belly: 0.24, // m: the hips' height on his belly (under the window's top: the car lies on its roof)
  knees: 0.42, // m: on hands and knees
  stand: 0.95, // m: standing
});

/** The climb's times (s of wreck time, from the roll) for a wreck simulation (wreck.mjs simulateWreck). */
export function climbPlan(sim, opts = {}) {
  const c = { ...CLIMB, ...opts };
  const t0 = sim.restAt + c.hang;
  const tCrawl = t0 + c.drop, tRise = tCrawl + c.crawl, tStand = tRise + c.rise, tCalm = tStand + c.angry;
  return Object.freeze({ restAt: sim.restAt, t0, tCrawl, tRise, tStand, tCalm, end: tCalm, out: BODY.halfWidth + c.out, c });
}

/**
 * The driver at wreck time t: { phase, parented, hips: { u, w, y }, tilt, seat, upper, turn, crawl, fist, shake }.
 * `seatAt`: his seated hips in the exit frame at the moment he unbuckles ({ u, w, y }; the render side measures it).
 * Phases: 'belted' (in his seat, a child of the car's body), 'drop', 'crawl', 'rise', 'angry', 'stand'.
 * `crawl` is the hand-over-hand cycle (radians), `fist` the weight of the raised fist, `shake` its shake (-1..1).
 */
export function climbAt(plan, t, seatAt = { u: .4, w: -.2, y: .9 }) {
  const { c } = plan;
  const base = { tilt: 0, seat: 1, upper: 1, turn: 0, crawl: 0, fist: 0, shake: 0, hands: 0 };
  if (t < plan.t0) return { ...base, phase: 'belted', parented: true, hips: { ...seatAt } };
  if (t < plan.tCrawl) {
    // the belt lets go: he drops onto the roof lining, turning face down toward his window
    const k = smooth((t - plan.t0) / c.drop);
    return { ...base, phase: 'drop', parented: false, hips: { u: seatAt.u, w: seatAt.w, y: lerp(seatAt.y, c.belly, k) }, tilt: lerp(Math.PI / 2, 1.5, k), seat: lerp(1, .75, k), upper: lerp(1, .85, k) };
  }
  if (t < plan.tRise) {
    // out of the window: the first 55 % on his belly (pulling with his arms), then up onto hands and knees
    const s = (t - plan.tCrawl) / c.crawl, k = smooth(s), up = smooth((s - .55) / .45);
    const wTo = c.toW === null ? seatAt.w : lerp(seatAt.w, c.toW, .55);
    return { ...base, phase: 'crawl', parented: false, hips: { u: lerp(seatAt.u, plan.out, k), w: lerp(seatAt.w, wTo, k), y: lerp(c.belly, c.knees, up) },
      tilt: lerp(1.5, 1.32, up), seat: lerp(.75, .95, up), upper: lerp(.85, .95, up), crawl: s * Math.PI * 5 };
  }
  if (t < plan.tStand) {
    // up from hands and knees (as driver-takeover/script.mjs 'rise'): the arms and back first, then the legs; he turns
    const s = (t - plan.tRise) / c.rise, k = smooth(s);
    const w0 = c.toW === null ? seatAt.w : lerp(seatAt.w, c.toW, .55), w1 = c.toW ?? seatAt.w;
    return { ...base, phase: 'rise', parented: false, hips: { u: plan.out + .12 * k, w: lerp(w0, w1, k), y: lerp(c.knees, c.stand, k) },
      tilt: lerp(1.32, 0, smooth(s / .75)), seat: lerp(.95, 0, smooth((s - .1) / .9)), upper: lerp(.95, 0, smooth(s / .35)), turn: smooth((s - .2) / .8) };
  }
  const hips = { u: plan.out + .12, w: c.toW ?? seatAt.w, y: c.stand };
  if (t < plan.tCalm) {
    // (the stunt take: both hands thrown up first, then the fist)
    const up = c.hands > 0 ? t - plan.tStand : Infinity;
    if (up < c.hands) {
      const k = up / c.hands;
      return { ...base, phase: 'angry', parented: false, hips, seat: 0, upper: 0, turn: 1, hands: smooth(k / .25) * (1 - smooth((k - .8) / .2)), shake: Math.sin(k * Math.PI * 2) };
    }
    // the fist at the taxi, shaken three times, then down
    const span = c.angry - (c.hands > 0 ? c.hands : 0), s = (t - plan.tStand - (c.hands > 0 ? c.hands : 0)) / span;
    return { ...base, phase: 'angry', parented: false, hips, seat: 0, upper: 0, turn: 1, fist: smooth(s / .18) * (1 - smooth((s - .82) / .18)), shake: Math.sin(s * Math.PI * 6) };
  }
  return { ...base, phase: 'stand', parented: false, hips, seat: 0, upper: 0, turn: 1 };
}

/**
 * The side of his window: +1 when his seated hips lie on the car's right (compass heading h: right (cos h, sin h)),
 * else -1. On its roof the driver's (left) side of the car is on the right of its heading.
 */
export function exitSide(car, hip) {
  const dx = hip.x - car.x, dz = hip.z - car.z;
  return dx * Math.cos(car.heading) + dz * Math.sin(car.heading) >= 0 ? 1 : -1;
}

/** World point of exit-frame (u, w) for the car at rest ({ x, z, heading }) and side sx. */
export function exitPoint(car, sx, u, w) {
  const rx = Math.cos(car.heading) * sx, rz = Math.sin(car.heading) * sx, fx = Math.sin(car.heading), fz = -Math.cos(car.heading);
  return { x: car.x + rx * u + fx * w, z: car.z + rz * u + fz * w };
}

/** Exit-frame (u, w) of a world point. */
export function toExit(car, sx, x, z) {
  const dx = x - car.x, dz = z - car.z;
  return { u: (dx * Math.cos(car.heading) + dz * Math.sin(car.heading)) * sx, w: dx * Math.sin(car.heading) - dz * Math.cos(car.heading) };
}
