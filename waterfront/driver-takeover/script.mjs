// Taking an occupied parked sports car: the pure timeline. Which cars have a driver in them, how
// long the player's own get-in waits while the driver is pulled out, the driver's path from the
// seat over the sill to the pavement (a ballistic arc and a short slide), and the run away.
// The simulation step (main.js) and the renderer (index.js) read the same numbers.
// No three.js, DOM, clock, network or Math.random.
//
// Frames: the door's side frame of waterfront/driver-door/script.mjs. `u` is the distance outward
// from the car's centre line on the door's side, `z` is the car's (+ to the rear), `y` is metres
// above the ground under the door. Angles: `yaw` turns the body from the car's front toward the
// door's side (PI/2 faces straight out), `tilt` leans the spine from upright toward the facing
// (PI/2 is flat, face down), `roll` turns the body about its spine (onto one side).
import { TIMING, smooth } from '../driver-door/script.mjs';

/** Seconds from the start of the door sequence, at normal speed. */
export const TAKE = Object.freeze({
  /** The player's own get-in waits at this time of the enter motion (behind the open door's sweep)... */
  hold: 0.64,
  /** ...for this long, while the driver comes out. */
  holdFor: 0.7,
  /** During the wait the door's own time runs on to here: it settles on its stop. */
  doorCap: 1.15,
  /** The player's car-side hand starts toward the driver. */
  reach: 0.42,
  /** The hand has the driver's arm; the driver starts to lean to the door. The door is on its stop. */
  grab: 0.78,
  /** The hips leave the seat. */
  haul: 0.96,
  /** The driver's weight is off the seat (the springs' kick). */
  weightOff: 1.06,
  /** The hips are over the sill: the hand lets go and the body flies. */
  crest: 1.26,
  /** The hand is back on the player's own motion by here. */
  letGo: 1.34,
  /** On the pavement for this long before getting up. */
  down: 1.5,
  rise: 0.62,
  gesture: 0.95,
  /**
   * The takeover is a snatch: to the crest (and the player's own get-in after the wait) the
   * sequence plays at this rate. From the crest the driver's clock is real time: the arc is a true fall.
   */
  rate: 1.5,
  /** Playback rate while a move key is held (the driver-door's). */
  fastRate: TIMING.fastRate,
});

/** The body's path, metres. */
export const PATH = Object.freeze({
  /** The hips cross the sill this far above its top. */
  sillClear: 0.32,
  /** The hips at the crest are this far outside the body's side. */
  crestOut: 0.14,
  /** The arc rises this far above the crest. */
  apex: 0.07,
  /** The hips land this far outside the body's side, at this height... */
  landOut: 1.24,
  landY: 0.4,
  /** ...and slide this much further in this time, ending this high (on one side). */
  slide: 0.26,
  slideFor: 0.34,
  restY: 0.22,
  /** The landing stays this far behind the open door's rear edge (the body's half width and a margin). */
  doorClear: 0.46,
  /** The figure is removed this far from the car, or after this long (s). */
  far: 45,
  maxS: 16,
  runSpeed: 4.3,
  /** The run beside the parked row is this far outside the body's side. */
  runOut: 0.75,
});
export const GRAVITY = 9.81;

const clamp01 = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x);
const lerp = (a, b, k) => a + (b - a) * k;

// ---------------------------------------------------------------- which cars have a driver
/**
 * About one parked sports car in three has its driver in it (bits apart from the model pick's).
 * On the present map that is 6 of the 18 sports cars that are not show cars.
 */
export function seededOccupied(seed) {
  return ((seed >>> 13) % 3) === 0;
}
/**
 * Mark the sports cars that have a driver seated in them: `v.occupied`. A show car keeps what
 * placeShowCars() gave it (the nearer one of each pair is empty); any other parked sports car is
 * chosen by its seed, so the pick is the same on every visit.
 */
export function markOccupied(cars) {
  const out = [];
  for (const v of cars) {
    if (!v.model?.sports) continue;
    if (v.show) v.occupied = Boolean(v.occupied);
    else v.occupied = seededOccupied(v.seed >>> 0);
    if (v.occupied) out.push(v);
  }
  return out;
}

// ---------------------------------------------------------------- the player's wait
/** True while the player's own enter motion waits (sequence time T). */
export const holding = (T) => T >= TAKE.hold && T < TAKE.hold + TAKE.holdFor;
/** The enter motion's own time at sequence time T. */
export function enterTime(T) {
  return T < TAKE.hold ? Math.max(0, T) : T < TAKE.hold + TAKE.holdFor ? TAKE.hold : T - TAKE.holdFor;
}
/** The player has control this long after the door sequence starts (s, normal speed). */
export const controlAt = (fast = false) => {
  const r = fast ? TAKE.fastRate : TAKE.rate;
  return TAKE.crest / r + (TAKE.hold + TAKE.holdFor - TAKE.crest) + (TIMING.enter - TAKE.hold) / r;
};
/** The playback rate of the player's own motion in a takeover. */
export const takeRate = (fast = false) => (fast ? TAKE.fastRate : TAKE.rate);
/** The driver's sequence time after `dt` real seconds: quick to the crest, real time from there. */
export function advance(T, dt, fast = false) {
  return T + dt * (T < TAKE.crest ? takeRate(fast) : 1);
}
/** The weight of the player's reaching hand at sequence time T (0 to 1). */
export function reachWeight(T) {
  return smooth((T - TAKE.reach) / (TAKE.grab - TAKE.reach)) * (1 - smooth((T - TAKE.crest) / (TAKE.letGo - TAKE.crest)));
}

// ---------------------------------------------------------------- the driver's path
/**
 * The pulled driver's path for one door.
 *   lay: a driver-door layout (uBody, zh, zr, length, angle, swing, sillY) for the driver's own door;
 *   seat: the seated hips {u, y, z} (y above the ground under the door);
 *   clear(u, z, r): is a circle at a side-frame point free (the game's walking test)? Optional.
 * Returns {seat, lean, crest, land, rest, v: launch velocity, flight: s, tLand, tRest, tRise,
 * tStand, tRun} or null when no landing is clear.
 */
export function pullPath(lay, seat, clear = () => true) {
  const a = lay.angle * (lay.swing ?? 1);
  const tipU = lay.uBody + lay.length * Math.sin(a), tipZ = lay.zh + lay.length * Math.cos(a);
  const sill = lay.sillY ?? 0.33;
  const crestY = Math.max(sill + PATH.sillClear, seat.y + 0.1);
  for (const [out, back] of [[PATH.landOut, 0], [PATH.landOut - 0.12, 0.14], [PATH.landOut + 0.2, 0.1], [PATH.landOut - 0.25, 0.28]]) {
    // behind the open door's rear edge, in front of the player waiting at the rear of the opening
    const z = Math.min(lay.zr - 0.05, Math.max(tipZ + PATH.doorClear, seat.z - 0.05)) + back;
    const land = { u: lay.uBody + out, y: PATH.landY, z };
    const rest = { u: land.u + PATH.slide, y: PATH.restY, z: z + 0.04 };
    if (land.u - 0.35 < tipU && z - tipZ < PATH.doorClear - 1e-9) continue;
    if (!clear(land.u, land.z, 0.4) || !clear(rest.u + 0.45, rest.z, 0.34) || !clear((lay.uBody + land.u) / 2, z, 0.3)) continue;
    const crest = { u: lay.uBody + PATH.crestOut, y: crestY, z: lerp(seat.z, z, 0.45) };
    const vy = Math.sqrt(2 * GRAVITY * PATH.apex);
    const flight = (vy + Math.sqrt(vy * vy + 2 * GRAVITY * Math.max(0, crest.y - land.y))) / GRAVITY;
    const v = { u: (land.u - crest.u) / flight, y: vy, z: (land.z - crest.z) / flight };
    const lean = { u: seat.u + 0.1, y: seat.y + 0.03, z: seat.z };
    const tLand = TAKE.crest + flight, tRest = tLand + PATH.slideFor, tRise = tLand + TAKE.down;
    return { seat, lean, crest, land, rest, v, flight, sill, tip: { u: tipU, z: tipZ },
      tLand, tRest, tRise, tStand: tRise + TAKE.rise, tRun: tRise + TAKE.rise + TAKE.gesture };
  }
  return null;
}

/** A cubic from p0 (at rest) to p1 arriving with velocity v1 (per unit s), s in 0..1. */
function arrive(p0, p1, v1, s) {
  const s2 = s * s, s3 = s2 * s;
  return (2 * s3 - 3 * s2 + 1) * p0 + (-2 * s3 + 3 * s2) * p1 + (s3 - s2) * v1;
}

/**
 * The driver's body at sequence time T on `path`: {phase, hips: {u, y, z}, yaw, tilt, roll,
 * seat (1 the seated bones, 0 the standing ones), arm (the door-side arm held out to the
 * player's hand, 0 to 1), ground (true: the body rests on the ground, its lowest point is put on
 * it), air (true: in flight)}.
 * Phases: 'seated', 'grabbed', 'hauled', 'thrown', 'slide', 'down', 'rise', 'angry', 'run'.
 */
export function bodyAt(path, T) {
  const { seat, lean, crest, land, rest, v } = path;
  if (T < TAKE.grab) return { phase: 'seated', hips: { ...seat }, yaw: 0, tilt: 0, roll: 0, seat: 1, arm: smooth((T - TAKE.reach - 0.14) / 0.2), ground: false, air: false };
  if (T < TAKE.haul) {
    const k = smooth((T - TAKE.grab) / (TAKE.haul - TAKE.grab));
    // (the lean is toward the door, not a turn: a turn here would swing the shoes through the body side)
    return { phase: 'grabbed', hips: { u: lerp(seat.u, lean.u, k), y: lerp(seat.y, lean.y, k), z: seat.z }, yaw: 0.12 * k, tilt: 0, lean: 0.3 * k, roll: 0, seat: 1, trail: k, arm: 1, ground: false, air: false };
  }
  if (T < TAKE.crest) {
    const d = TAKE.crest - TAKE.haul, s = (T - TAKE.haul) / d, k = smooth(s);
    // the hips rise first (over the sill), then go out: they arrive at the crest at the launch velocity
    const up = smooth(s / 0.62);
    return { phase: 'hauled',
      hips: { u: arrive(lean.u, crest.u, v.u * d, s), y: lerp(lean.y, crest.y, up) + Math.max(0, arrive(0, 0, v.y * d, s)), z: arrive(lean.z, crest.z, v.z * d, s) },
      yaw: lerp(0.12, 1.45, k), tilt: lerp(0, 1.12, k), lean: 0.3 * (1 - k), roll: 0, seat: lerp(1, 0.6, k), trail: 1, arm: 1, ground: false, air: false };
  }
  if (T < path.tLand) {
    const t = T - TAKE.crest, k = t / path.flight;
    return { phase: 'thrown', hips: { u: crest.u + v.u * t, y: crest.y + v.y * t - 0.5 * GRAVITY * t * t, z: crest.z + v.z * t },
      yaw: lerp(1.45, 1.55, k), tilt: lerp(1.12, 1.46, smooth(k / 0.6)), roll: 0.2 * k, seat: lerp(0.6, 0.78, k), trail: 1 - smooth((k - 0.72) / 0.28), arm: 1 - smooth(t / 0.16), ground: false, air: true };
  }
  if (T < path.tRest) {
    const s = (T - path.tLand) / PATH.slideFor, k = 1 - (1 - s) * (1 - s);
    return { phase: 'slide', hips: { u: lerp(land.u, rest.u, k), y: lerp(land.y, rest.y, smooth(s)), z: lerp(land.z, rest.z, k) },
      yaw: 1.55, tilt: lerp(1.46, 1.5, k), roll: lerp(0.2, 1.0, smooth(s)), seat: lerp(0.78, 0.72, k), arm: 0, ground: true, air: false };
  }
  if (T < path.tRise) {
    // on one side; near the end the driver pushes up onto hands and knees
    const k = smooth((T - (path.tRise - 0.45)) / 0.45);
    return { phase: 'down', hips: { u: rest.u, y: lerp(rest.y, 0.42, k), z: rest.z }, yaw: 1.55, tilt: lerp(1.5, 1.32, k), roll: lerp(1.0, 0.1, k), seat: lerp(0.72, 0.95, k), arm: 0, ground: true, air: false };
  }
  if (T < path.tStand) {
    const s = (T - path.tRise) / TAKE.rise, k = smooth(s);
    // up from hands and knees; `stand` turns the body to face the car
    // (`upper`: the arms and back take the standing pose first, so the figure comes up from a crouch with its arms down, not held out as on the wheel)
    return { phase: 'rise', hips: { u: rest.u - 0.12 * k, y: lerp(0.42, 0.95, k), z: rest.z }, yaw: 1.55, tilt: lerp(1.32, 0, smooth(s / 0.75)), roll: 0.1 * (1 - k), seat: lerp(0.95, 0, smooth((s - 0.1) / 0.9)), upper: lerp(0.95, 0, smooth(s / 0.35)),
      stand: smooth((s - 0.2) / 0.8), arm: 0, ground: true, air: false };
  }
  const hips = { u: rest.u - 0.12, y: 0.95, z: rest.z };
  if (T < path.tRun) {
    const s = (T - path.tStand) / TAKE.gesture;
    // one arm up at the car, shaken twice, then down
    return { phase: 'angry', hips, yaw: 1.55, tilt: 0, roll: 0, seat: 0, stand: 1, arm: 0, ground: true, air: false,
      fist: smooth(s / 0.22) * (1 - smooth((s - 0.8) / 0.2)), shake: Math.sin(s * Math.PI * 4.5) };
  }
  return { phase: 'run', hips, yaw: 1.55, tilt: 0, roll: 0, seat: 0, stand: 1, arm: 0, ground: true, air: false, fist: 0, shake: 0 };
}

/** The lowest height (m above the ground) the hips may have while they are over the sill line. */
export function overSill(path, lay, hips) {
  return Math.abs(hips.u - lay.uBody) < 0.12 ? hips.y - path.sill : Infinity;
}

// ---------------------------------------------------------------- the run away
/**
 * Way points (side frame {u, z}) for the run. `dir` is +1 toward the car's rear or -1 toward its
 * front; the caller picks the one that is clear. Without `cross` the run stays beside the parked
 * row on the door's side. `cross` = {z, u}: the sidewalk is on the car's other side, so the run
 * goes round the end of the car at `z` to the lateral `u` (negative: the far side) and on along it.
 */
export function runPath(path, lay, dir = 1, { length = 70, cross = null } = {}) {
  const u = lay.uBody + PATH.runOut, z0 = path.rest.z;
  if (!cross) return [{ u, z: z0 + dir * 1.6 }, { u, z: z0 + dir * length }];
  return [{ u, z: cross.z - dir * 0.5 }, { u: 0, z: cross.z + dir * 0.35 }, { u: cross.u, z: cross.z + dir * 1.6 }, { u: cross.u, z: cross.z + dir * length }];
}

/**
 * One step of the run: turn toward the way point and speed up. `free(heading)` (optional): is the
 * point a stride ahead along `heading` clear? When it is not, the run turns to the nearest heading
 * that is. Returns the new {x, z, heading, speed, at}.
 */
export function runStep(state, points, dt, free = null) {
  let at = state.at;
  while (at < points.length - 1 && Math.hypot(points[at].x - state.x, points[at].z - state.z) < 0.9) at++;
  const p = points[at];
  let want = Math.atan2(p.x - state.x, -(p.z - state.z));
  if (free && !free(want)) for (const off of [0.5, -0.5, 1, -1, 1.5, -1.5]) if (free(want + off)) { want += off; break; }
  const err = Math.atan2(Math.sin(want - state.heading), Math.cos(want - state.heading));
  const heading = state.heading + Math.max(-7 * dt, Math.min(7 * dt, err));
  // (a sharp turn slows the run to under half: the speed eases down to it and back, never a jump)
  const want2 = PATH.runSpeed * (Math.abs(err) > 1.2 ? 0.45 : 1);
  const speed = state.speed < want2 ? Math.min(want2, state.speed + 7 * dt) : Math.max(want2, state.speed - 14 * dt);
  return { x: state.x + Math.sin(heading) * speed * dt, z: state.z - Math.cos(heading) * speed * dt, heading, speed, at };
}

/** smooth() of a value clamped to 0..1. */
export const smooth01 = (x) => smooth(clamp01(x));
export { clamp01, lerp };
