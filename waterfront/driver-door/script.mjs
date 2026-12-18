// The driver getting out of and into a parked car: the pure timeline. Times, the door's swing, the
// stances beside the car, the choice of side when one is blocked, the springs' kick and the camera
// blend. The simulation step (main.js) and the renderer (index.js) read the same numbers.
// No three.js, DOM, clock, network or Math.random.
//
// Frames: the car frame of the cab GLBs (metres, +x right, +y up, +z rear, origin on the tyre
// plane under the centre). A door has its own side frame: `u` is the distance outward from the
// car's centre line (u = sx * x, sx = -1 for a left door, +1 for a right one) and z is the car's.
// Angles "out" are a turn toward that door's side: 0 faces the car's front, PI/2 faces outward.
// A compass heading relative to the car (0 forward, +PI/2 the car's right) is sx * out.

/** The id the walking body's pose handoff uses for the driver (waterfront/on-foot.js). */
export const DRIVER_ID = 'driver';

/** Seconds, at normal speed. `slide` is added when the driver uses the far door. */
export const TIMING = Object.freeze({
  exit: 2.4,
  enter: 2.3,
  slide: 0.45,
  /** Playback rate while a move key is held. */
  fastRate: 1.6,
  /** The player never waits longer than this for control (s). */
  maxLock: 3,
  /** The walk to the door gives up after this long (s); the player can cancel it sooner. */
  approachLimit: 4,
  /** The walk ends within this distance of the stance (m), outside the door's sweep, and within `facing` rad of its heading. */
  arrive: 0.28,
  facing: 0.9,
});

/** Event times (s from the start of the door's own part of the sequence). */
export const EXIT = Object.freeze({
  latch: 0.26, // the inside pull: the door unlatches
  open: 0.88, // the door is on its stop (after a small overshoot)
  weightOff: 1.2, // the driver's weight leaves the seat
  close: 1.42, // the hand starts to pull the door round
  shut: 2.12, // the door meets its seal
  settle: 2.26, // the seal's rebound is over
});
export const ENTER = Object.freeze({
  latch: 0.3,
  open: 0.95,
  weightOn: 1.3, // the driver's weight lands on the seat
  close: 1.2, // sitting down, the hand on the door's top brings it part way; the armrest pull finishes it
  shut: 2.06,
  settle: 2.2,
});

/** How far past its stop the door swings before it settles (share of the open angle). */
export const OVERSHOOT = 0.05;
/** The door swings this much less when space is short (shares of the open angle), widest first. */
export const SWINGS = Object.freeze([1, 0.8, 0.62, 0.5]);
/** The opening between the door's rear edge and the body must be at least this wide (m). */
export const MIN_GAP = 0.6;

const clamp01 = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x);
export const smooth = (x) => { const k = clamp01(x); return k * k * (3 - 2 * k); };
export const smoother = (x) => { const k = clamp01(x); return k * k * k * (k * (k * 6 - 15) + 10); };

/**
 * A door let go on its hinge: 0 to 1 over x = 0..1 as a damped spring (damping ratio 0.69). It
 * starts from rest, passes 1 by OVERSHOOT at x = 0.62 and settles on 1 exactly at x = 1.
 */
export function swingTo(x) {
  if (!(x > 0)) return 0;
  if (x >= 1) return 1;
  const zeta = 0.69, wd = Math.PI / 0.62, w = wd / Math.sqrt(1 - zeta * zeta);
  const f = 1 - Math.exp(-zeta * w * x) * (Math.cos(wd * x) + (zeta * w / wd) * Math.sin(wd * x));
  return f + (1 - f) * smooth((x - 0.85) / 0.15);
}
/** The seal's rebound after the door shuts: a 1.8 % bounce that dies in `x` = 0..1. */
function rebound(x) {
  return x > 0 && x < 1 ? 0.018 * Math.sin(Math.PI * x) * (1 - x) : 0;
}
/** A closing door led by the hand, then let go: a monotone curve through [t, fraction] points that meets 0 at speed. */
function closing(points, t) {
  if (t <= points[0][0]) return points[0][1];
  const last = points.length - 1;
  if (t >= points[last][0]) return 0;
  let i = 0;
  while (points[i + 1][0] < t) i++;
  const [t0, f0] = points[i], [t1, f1] = points[i + 1], h = t1 - t0, s = (t - t0) / h;
  const slope = (a, b) => (points[b][1] - points[a][1]) / (points[b][0] - points[a][0]);
  // Harmonic-mean tangents keep the curve falling (Fritsch-Carlson); the last tangent is steeper
  // than the last chord, so the door is still moving when it meets the seal.
  const tangent = (k) => {
    if (k <= 0) return 0;
    if (k >= last) return slope(last - 1, last) * 1.35;
    const d0 = slope(k - 1, k), d1 = slope(k, k + 1);
    return d0 * d1 <= 0 ? 0 : (2 * d0 * d1) / (d0 + d1);
  };
  const m0 = tangent(i), m1 = tangent(i + 1), s2 = s * s, s3 = s2 * s;
  const v = (2 * s3 - 3 * s2 + 1) * f0 + (s3 - 2 * s2 + s) * h * m0 + (-2 * s3 + 3 * s2) * f1 + (s3 - s2) * h * m1;
  return Math.max(0, Math.min(f0, v));
}

/**
 * The door fraction while the driver gets out (0 shut, 1 on the stop; times `swing` for the
 * angle). Exactly 0 before the latch and after the settle.
 */
export function exitDoor(t) {
  if (!(t > EXIT.latch)) return 0;
  if (t <= EXIT.close) return swingTo((t - EXIT.latch) / (EXIT.open - EXIT.latch));
  if (t < EXIT.shut) return closing([[EXIT.close, 1], [1.66, 0.78], [1.9, 0.44], [2.03, 0.17], [EXIT.shut, 0]], t);
  return rebound((t - EXIT.shut) / (EXIT.settle - EXIT.shut));
}
/** The door fraction while the driver gets in. */
export function enterDoor(t) {
  if (!(t > ENTER.latch)) return 0;
  if (t <= ENTER.close) return swingTo((t - ENTER.latch) / (ENTER.open - ENTER.latch));
  if (t < ENTER.shut) return closing([[ENTER.close, 1], [1.46, 0.72], [1.8, 0.66], [1.97, 0.26], [ENTER.shut, 0]], t);
  return rebound((t - ENTER.shut) / (ENTER.settle - ENTER.shut));
}
/** True when the time step (t0, t1] crosses `at`. */
export const crossed = (t0, t1, at) => t0 < at && t1 >= at;

// ---------------------------------------------------------------- the vehicle
/**
 * A vehicle's numbers for this module, from plain data (index.js readVehicle() fills it from the
 * GLB's door nodes and extras):
 *   doors: {L?: door, R?: door}; door = {hinge: [x, y, z], openAngle (rad, signed as the node's
 *     extras.openAngle: + swings a right door out), length (m, the hinge to the rear edge),
 *     beltY (the door's top), thickness (the outer skin to the card's inner face), sillY}
 *   driverSide: 'L' | 'R'; seat: [x, y, z] the seated driver's hip (the body's own, or the GLB's
 *     extras.seatPoint); farSeatX: the other front seat's centre (optional).
 */
export function doorSide(door) {
  return door.hinge[0] < 0 ? -1 : 1;
}

/**
 * The stances for one door, in its side frame (u outward, z):
 *   stand: where the driver stands up, between the open door and the body;
 *   end: where walking begins (and where the walk back to the car ends), behind the door's sweep;
 *   tip / mid: the door's rear edge and middle at full swing, for the space test.
 * `tight` puts `end` against the car's side, behind the door, for a narrow gap.
 */
export function layout(spec, side, { swing = 1, tight = false } = {}) {
  const door = spec.doors?.[side];
  if (!door || !(door.length > 0.4)) return null;
  const sx = doorSide(door), angle = Math.abs(door.openAngle), uBody = Math.abs(door.hinge[0]);
  const zh = door.hinge[2], zr = zh + door.length;
  const far = side !== spec.driverSide;
  // The seat this door serves: the driver's own, or the other front seat for the far door.
  const seatU = far ? Math.abs(spec.farSeatX ?? spec.seat[0]) : sx * spec.seat[0];
  const shift = far ? sx * ((spec.farSeatX ?? -spec.seat[0]) - spec.seat[0]) : 0;
  const zs = spec.seat[2];
  const a = angle * swing * (1 + OVERSHOOT);
  const at = (r, th) => ({ u: uBody + r * Math.sin(th), z: zh + r * Math.cos(th) });
  // (a door that opens less leaves less room in front of the driver: stand further back)
  const stand = { u: uBody + 0.28, z: Math.min(zr - 0.4, Math.max(zh + 0.5, zs - 0.2 + 0.26 * (1 - swing))) };
  const end = tight
    ? { u: uBody + 0.42, z: zr + 0.5, out: -0.2 }
    : { u: uBody + 0.6, z: zr + 0.24, out: -0.3 };
  const tip = at(door.length, a);
  return {
    side, sx, far, swing, tight, angle, hinge: door.hinge, length: door.length, uBody, zh, zr,
    beltY: door.beltY, sillY: door.sillY ?? door.hinge[1], thickness: door.thickness ?? 0.2,
    seatU, shift, zs, stand, end, tip, mid: at(door.length * 0.55, a),
    /** The opening left between the door's rear edge (at rest on its stop) and the body. */
    gap: Math.hypot(uBody + door.length * Math.sin(angle * swing) - uBody, zh + door.length * Math.cos(angle * swing) - zr),
    /** How far `end` is outside the door's sweep (m, the body's centre from the rear edge's arc). */
    endClear: Math.hypot(end.u - uBody, end.z - zh) - door.length,
  };
}

/** A side-frame point of `lay` as a car-frame [x, z]. */
export const carXZ = (lay, p) => [lay.sx * p.u, p.z];
/** A car-frame point as a world {x, z} for a car at (x, z, heading). */
export function worldXZ(car, lx, lz) {
  const s = Math.sin(car.heading), c = Math.cos(car.heading);
  return { x: car.x + c * lx - s * lz, z: car.z + s * lx + c * lz };
}
/** A world point in the car frame: [x right, z rear]. */
export function localXZ(car, x, z) {
  const s = Math.sin(car.heading), c = Math.cos(car.heading), dx = x - car.x, dz = z - car.z;
  return [dx * c + dz * s, -dx * s + dz * c];
}

/**
 * Choose the door, its swing and the end stance for a parked car.
 * `clear(x, z, r)`: true when a circle at car-frame (x, z) is free (the game's walking test,
 * without the car's own body); `stand(x, z)`: a walker's state there, or null (the same test with
 * the car's body, so walking can begin at once).
 * Order: the driver's own door, widest swing first, then the end stance against the car's side,
 * then the same for the far door. Returns {side, swing, tight, layout, end} or null.
 */
export function choosePlan(spec, { clear, stand, prefer = null }) {
  const sides = [spec.driverSide, spec.driverSide === 'L' ? 'R' : 'L'];
  if (prefer && prefer !== sides[0]) sides.reverse();
  for (const side of sides) {
    for (const tight of [false, true]) {
      for (const swing of SWINGS) {
        const lay = layout(spec, side, { swing, tight });
        if (!lay || lay.gap < MIN_GAP || lay.endClear < 0.3) continue;
        if (!clear(...carXZ(lay, lay.tip), 0.2) || !clear(...carXZ(lay, lay.mid), 0.2)) continue;
        if (!clear(...carXZ(lay, lay.stand), 0.3)) continue;
        const mid = { u: (lay.stand.u + lay.end.u) / 2, z: (lay.stand.z + lay.end.z) / 2 };
        if (!clear(...carXZ(lay, mid), 0.3)) continue;
        const end = stand(...carXZ(lay, lay.end));
        if (!end) continue;
        return { side, swing, tight, layout: lay, end };
      }
    }
  }
  return null;
}

/** The whole sequence's length (s at normal speed) for a plan and direction ('exit' | 'enter'). */
export function durationOf(kind, plan) {
  return TIMING[kind] + (plan?.layout?.far ? TIMING.slide : 0);
}
/** Seconds before the door's own part starts (the slide across comes first when leaving by the far door). */
export function leadOf(kind, plan) {
  return kind === 'exit' && plan?.layout?.far ? TIMING.slide : 0;
}
/** The door fraction (of the plan's swing) at sequence time t. */
export function doorAt(kind, plan, t) {
  const local = t - leadOf(kind, plan);
  return (plan?.swing ?? 1) * (kind === 'exit' ? exitDoor(local) : enterDoor(local));
}
/** The events crossed in the sequence step (t0, t1]: 'latch', 'shut', 'weight-off', 'weight-on'. */
export function eventsIn(kind, plan, t0, t1) {
  const lead = leadOf(kind, plan), a = t0 - lead, b = t1 - lead, E = kind === 'exit' ? EXIT : ENTER, out = [];
  if (crossed(a, b, E.latch)) out.push('latch');
  if (kind === 'exit' && crossed(a, b, E.weightOff)) out.push('weight-off');
  if (kind === 'enter' && crossed(a, b, E.weightOn)) out.push('weight-on');
  if (crossed(a, b, E.shut)) out.push('shut');
  return out;
}

// ---------------------------------------------------------------- the springs
/**
 * A person's weight leaving or landing on a seat, and a door meeting its seal, as a small kick
 * to the sprung body (waterfront/suspension.mjs state: velocity m/s up, rollRate rad/s with the
 * right side rising, pitchRate rad/s nose up). The springs and dampers of that model settle it.
 * `seatX`, `seatZ`: where the weight acts, car frame. Returns a new state.
 */
export const KICK = Object.freeze({ heave: 0.15, roll: 0.5, pitch: 0.035, doorRoll: 0.05 });
export function suspensionKick(suspension, event, seatX = -0.37, seatZ = 0) {
  const sign = event === 'weight-on' ? -1 : event === 'weight-off' ? 0.8 : 0;
  let velocity = 0, rollRate = 0, pitchRate = 0;
  if (sign) {
    velocity = sign * KICK.heave;
    // weight on the left sinks the left: the right side rises (positive roll)
    rollRate = sign * KICK.roll * seatX;
    // weight ahead of the centre dips the nose (negative pitch)
    pitchRate = sign * KICK.pitch * (seatZ < 0 ? 1 : -1) * Math.min(1, Math.abs(seatZ));
  } else if (event === 'shut') {
    // the door's own momentum into the body: a nudge toward the far side
    rollRate = KICK.doorRoll * Math.sign(seatX || -1);
  } else return suspension;
  return {
    ...suspension,
    atRest: false,
    velocity: (suspension.velocity ?? 0) + velocity,
    rollRate: (suspension.rollRate ?? 0) + rollRate,
    pitchRate: (suspension.pitchRate ?? 0) + pitchRate,
  };
}

// ---------------------------------------------------------------- the camera
/**
 * The chase camera's subject while the driver changes places: a pose between the car and the
 * walker's stance. `w` is 0 on the car and 1 on the walker. Leaving, it moves once the driver
 * starts to turn and is on the walker 22 % before the end, so the camera has settled before
 * control changes (no cut on either side). Entering, the same in reverse.
 */
export function cameraWeight(kind, t, duration) {
  const x = t / duration;
  return kind === 'exit' ? smoother((x - 0.14) / 0.64) : 1 - smoother((x - 0.08) / 0.7);
}
export function cameraSubject(car, carLift, foot, footLift, w) {
  const turn = foot.heading - car.heading;
  return {
    pose: {
      x: car.x + (foot.x - car.x) * w,
      y: car.y + (foot.y - car.y) * w,
      z: car.z + (foot.z - car.z) * w,
      heading: car.heading + Math.atan2(Math.sin(turn), Math.cos(turn)) * w,
      speed: 0,
      lateral: 0,
    },
    lift: carLift + (footLift - carLift) * w,
  };
}

// ---------------------------------------------------------------- the walk to the door
/**
 * Way points (car frame [x, z]) from a walker at (x, z) to the stance (ex, ez) beside the car,
 * round the nearer end when the body is in the way. `hw`, `hl`: the body's half width and length.
 */
export function approachPath(x, z, ex, ez, hw = 0.95, hl = 2.2, margin = 0.6) {
  const edge = hw + margin, end = hl + margin, side = Math.sign(ex) || 1;
  const inside = (ax, az, bx, bz) => {
    // does the segment cross the body's box (grown by half the margin)?
    let lo = 0, hi = 1;
    for (const [s, f, e] of [[ax, bx, hw + margin / 2], [az, bz, hl + margin / 2]]) {
      const d = f - s;
      if (Math.abs(d) < 1e-9) { if (Math.abs(s) >= e) return false; } else {
        const p = (-e - s) / d, q = (e - s) / d;
        lo = Math.max(lo, Math.min(p, q)); hi = Math.min(hi, Math.max(p, q));
      }
    }
    return lo < hi;
  };
  if (!inside(x, z, ex, ez)) return [[ex, ez]];
  // From the far side: round a corner on that side, across the end, to the door's side. From
  // behind or ahead of the body: the corner of that end on the door's side.
  const ends = Math.abs(x) < edge ? [Math.sign(z || 1) * end] : [-end, end];
  const routes = ends.map((cz) => (side * x <= -edge ? [[-side * edge, cz], [side * edge, cz]] : [[side * edge, cz]]));
  const len = (pts) => pts.concat([[ex, ez]]).reduce((sum, p, i, all) => sum + Math.hypot(p[0] - (i ? all[i - 1][0] : x), p[1] - (i ? all[i - 1][1] : z)), 0);
  return routes.sort((a, b) => len(a) - len(b))[0].concat([[ex, ez]]);
}

/**
 * The walking input that takes a walker (src/sim/foot.ts state) toward a world point: turn to it,
 * then walk at `pace` (a share of the jog), slowing into the last point so the walker stops on it.
 */
export function walkToward(foot, tx, tz, { last = false, dt = 1 / 60, turnRate = 3, pace = 0.65, reach = 0.14 } = {}) {
  const dx = tx - foot.x, dz = tz - foot.z, dist = Math.hypot(dx, dz);
  const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  const arrived = dist < (last ? reach : 0.3);
  let err = wrap(Math.atan2(dx, -dz) - foot.heading);
  // A point a short way behind: step back to it, as a person does, instead of turning round twice.
  const back = Math.abs(err) > 1.9 && dist < 2.4;
  if (back) err = wrap(err + Math.PI);
  const steer = arrived ? 0 : Math.max(-1, Math.min(1, err / (turnRate * dt)));
  let throttle = 0;
  if (!arrived && back) throttle = -Math.min(1, Math.max(0.3, dist / 0.5));
  else if (!arrived && Math.abs(err) <= 0.9) throttle = Math.min(pace, last ? Math.max(0.12, dist / 1.6) : pace);
  return { steer, throttle, dist, arrived, back };
}
/** The steer that turns a walker to `heading` in place. */
export function turnToward(foot, heading, dt = 1 / 60, turnRate = 3) {
  const err = Math.atan2(Math.sin(heading - foot.heading), Math.cos(heading - foot.heading));
  return { steer: Math.max(-1, Math.min(1, err / (turnRate * dt))), err };
}
