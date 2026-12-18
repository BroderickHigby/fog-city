// Jumping, standing on cars and holding on to them, for the walker (waterfront/on-foot.js).
// Pure and deterministic: no three.js, no DOM, no clock. Every function takes plain data and
// returns plain data; the walker itself stays the sim's FootState (src/sim/foot.ts).
//
//  - A jump is a crouch (the knees load), a take-off whose upward speed gives a real jump
//    height (about 0.5 m standing, about 0.9 m at a full run), flight under real gravity with
//    the forward speed kept, and a landing whose knee bend and recovery grow with the impact.
//  - Every vehicle has a top: a height profile along its length (bonnet, windscreen, roof,
//    rear window, boot, pickup bed, a streetcar's end step) that a walker stands and walks on.
//    A part of a vehicle blocks the walker only while its top is above what the walker can
//    step onto (grounded) or tuck its feet onto (in the air).
//  - Every vehicle has grip edges (roof edges, boot lip, tailgate, bonnet edge, a streetcar's
//    grab bar). The hands take the nearest one in reach; a hold rides with the vehicle and
//    breaks above a speed or a hard swerve.
//  - Jump on (drive notes 2026-11-29, item 9): beside any car or streetcar, Space vaults onto its
//    top in one move (a crouch, the hands on the edge, the knees up, a landing on the top): the
//    nearest flat part (bonnet, roof or boot) from any side. A vehicle moving faster than
//    VAULT.moving is taken by its nearest edge instead (a hold rides with it); there is no grab
//    key in the prompt any more.

export const G = 9.81;

export const JUMP = Object.freeze({
  /** Jump height from a standstill and at a full run (feet rise), metres. */
  standHeight: 0.5,
  runHeight: 0.9,
  /** Horizontal speed that gives the full running height, m/s. */
  runSpeed: 6,
  /** The crouch before take-off: longer and deeper from a standstill, seconds and metres. */
  crouchStand: 0.17,
  crouchRun: 0.08,
  crouchDepthStand: 0.2,
  crouchDepthRun: 0.1,
  /** How far the feet tuck up under the body in the air: the walker lands on a top this far above its straight-leg feet. */
  tuck: 0.32,
  /** Landing knee bend per m/s of downward speed, and its most, metres. */
  landDepthPerMps: 0.055,
  landDepthMax: 0.34,
  /** Recovery after a landing: base seconds plus seconds per m/s of downward speed. */
  landBase: 0.16,
  landPerMps: 0.04,
  /** Share of the stick a walker has while recovering from a landing. */
  landControl: 0.35,
});

export const RIDE = Object.freeze({
  /** Above this speed a walker standing on a vehicle loses its footing, m/s. */
  slideSpeed: 6.5,
  /** Sideways (turning) and lengthwise acceleration that throw a standing walker off, m/s^2. */
  slideTurn: 3.2,
  slideAccel: 3.4,
});

export const HOLD = Object.freeze({
  /** Hands reach this far beyond the body's radius, metres (plan distance from the body circle). */
  reach: 0.55,
  /** A grip is taken between these heights above the feet, metres (hips to a jump's reach). */
  low: 0.55,
  high: 2.3,
  /** The hands hang this far below a grip with straight arms (shoulder to feet plus the arms), metres. */
  hang: 2.05,
  /** A hold breaks above these: with the feet on a step or bumper, and hanging free, m/s. */
  breakSpeedFeet: 9,
  breakSpeedHang: 5,
  /** A hold breaks under this turning or braking acceleration, m/s^2. */
  breakTurn: 5,
  breakAccel: 5.5,
  /** Pulling up onto the top over the edge, seconds. */
  climb: 0.75,
  /** The body moves into its hanging place over this time after the hands take hold, seconds. */
  settle: 0.22,
});

/** Jumping on (vault): how near the vehicle, how high, how long, and its parts that are tops. */
export const VAULT = Object.freeze({
  /** The walker's body this near the vehicle's side, metres (plan, from the body circle). */
  reach: 0.9,
  /** A top from this high above the feet (a lower one is a step up) to this high (a streetcar roof), metres. */
  low: 0.4, high: 3.7,
  /** The landing stays this far inside the top's edges, metres; a top this flat over ±0.25 m is one to stand on. */
  inset: 0.38, flat: 0.1,
  /** Seconds: a base and per metre of height. */
  base: 0.36, perM: 0.13,
  /** Share of the move: the crouch, the end of the rise, and how high the hips clear the edge (m). */
  crouch: 0.16, rise: 0.78, clear: 0.28,
  /** A vehicle moving faster than this (m/s) is taken by its nearest edge instead (a hold). */
  moving: 3,
});

export const TUMBLE = Object.freeze({
  /** Sliding to a stop after a thrown landing, m/s^2, and the time on the ground before getting up, s. */
  friction: 7,
  roll: 0.55,
  getUp: 0.6,
});

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = (u) => { const t = clamp(u, 0, 1); return t * t * (3 - 2 * t); };

/** How far along the run a jump is: 0 standing, 1 at a full run. */
export function runShare(speed) { return clamp(Math.abs(speed) / JUMP.runSpeed, 0, 1); }
/** Jump height for a horizontal speed, metres. */
export function jumpHeight(speed) { return JUMP.standHeight + (JUMP.runHeight - JUMP.standHeight) * runShare(speed); }
/** Upward take-off speed for that height under real gravity, m/s. */
export function takeoffSpeed(speed) { return Math.sqrt(2 * G * jumpHeight(speed)); }
export function crouchTime(speed) { return JUMP.crouchStand + (JUMP.crouchRun - JUMP.crouchStand) * runShare(speed); }
export function crouchDepth(speed) { return JUMP.crouchDepthStand + (JUMP.crouchDepthRun - JUMP.crouchDepthStand) * runShare(speed); }
/** Time in the air of a jump that lands at its take-off height, s. */
export function airTime(speed) { return 2 * takeoffSpeed(speed) / G; }

/** The landing after a fall with downward speed `vy` (negative): knee bend depth and recovery time. */
export function landing(vy) {
  const down = Math.max(0, -vy);
  return { depth: Math.min(JUMP.landDepthMax, 0.04 + down * JUMP.landDepthPerMps), dur: JUMP.landBase + down * JUMP.landPerMps };
}

/** A move: what the walker's body is doing beyond walking. */
export function idleMove() { return { phase: 'ground', t: 0 }; }

/** Start a jump from the ground (a crouch first); any other move ignores it. */
export function startJump(move, speed) {
  if (move.phase !== 'ground' && !(move.phase === 'land' && move.t > move.dur * 0.6)) return move;
  return { phase: 'crouch', t: 0, dur: crouchTime(speed), depth: crouchDepth(speed), vy: 0 };
}

/**
 * The drawn pose for a move: `drop` lowers the hips with the feet kept on the ground (knee bend),
 * `tuck` lifts the feet under the body in the air (0..1), `arms` is 'side' | 'back' | 'up' | 'grip'
 * | 'push', `lean` pitches the body forward (radians), `roll` turns it over in a tumble (radians),
 * `freeze` holds the gait still (in the air and while holding on).
 */
export function poseFor(move, foot) {
  switch (move.phase) {
    case 'crouch': {
      const u = smooth(move.t / move.dur);
      return { drop: move.depth * u, tuck: 0, arms: 'back', armsAmount: u, lean: 0.18 * u, roll: 0, freeze: false };
    }
    case 'air': {
      // Legs push long off the ground, tuck at the top of the arc, and reach down to land.
      const up = foot.vy > 0 ? clamp(foot.vy / 4, 0, 1) : 0;
      const down = foot.vy < 0 ? clamp(-foot.vy / 4, 0, 1) : 0;
      const tuck = clamp(1 - up * 0.8 - down * 0.7, 0, 1) * (move.air ?? 1);
      return { drop: 0, tuck, arms: 'up', armsAmount: clamp(0.4 + up * 0.6 - down * 0.4, 0, 1), lean: 0.06, roll: 0, freeze: true };
    }
    case 'land': {
      const u = move.t / move.dur;
      // Down fast (the first fifth), then stand up slowly.
      const bend = u < 0.2 ? smooth(u / 0.2) : 1 - smooth((u - 0.2) / 0.8);
      return { drop: move.depth * bend, tuck: 0, arms: 'side', armsAmount: bend, lean: 0.25 * bend, roll: 0, freeze: false };
    }
    case 'hold':
      return { drop: 0, tuck: move.feet ? 0.15 : 0.35, arms: 'grip', armsAmount: 1, lean: -0.08, roll: 0, freeze: true, grip: move.gripWorld ?? null };
    case 'vault': {
      // A crouch, the hands planted on the edge (push), the knees tucked over it, a landing.
      const u = move.t / move.dur;
      if (u < VAULT.crouch) { const c = smooth(u / VAULT.crouch); return { drop: 0.26 * c, tuck: 0, arms: 'back', armsAmount: c, lean: 0.22 * c, roll: 0, freeze: false }; }
      const w = (u - VAULT.crouch) / (1 - VAULT.crouch);
      return { drop: 0.18 * Math.max(0, 1 - w * 3) + 0.2 * Math.max(0, (w - .82) / .18), tuck: Math.sin(Math.PI * Math.min(1, w * 1.15)) * .85, arms: w < .6 ? 'push' : 'side',
        armsAmount: 1, lean: 0.35 * Math.sin(Math.PI * w), roll: 0, freeze: true, grip: move.gripWorld ?? null };
    }
    case 'climb': {
      const u = move.t / move.dur;
      return { drop: 0.3 * Math.sin(Math.PI * u), tuck: 0.7 * Math.sin(Math.PI * Math.min(1, u * 1.3)), arms: u < 0.55 ? 'grip' : 'push', armsAmount: 1, lean: 0.35 * Math.sin(Math.PI * u), roll: 0, freeze: true, grip: move.gripWorld ?? null };
    }
    case 'tumble': {
      if (move.stage === 'fly') return { drop: 0, tuck: 0.8, arms: 'up', armsAmount: 0.6, lean: 0.3, roll: 0, freeze: true };
      if (move.stage === 'roll') {
        const u = clamp(move.t / TUMBLE.roll, 0, 1);
        return { drop: 0.55 * Math.sin(Math.PI * u), tuck: 1, arms: 'side', armsAmount: 1, lean: 0, roll: 2 * Math.PI * smooth(u), freeze: true };
      }
      const u = clamp(move.t / TUMBLE.getUp, 0, 1);
      return { drop: 0.45 * (1 - smooth(u)), tuck: 0, arms: 'side', armsAmount: 1 - u, lean: 0.4 * (1 - smooth(u)), roll: 0, freeze: false };
    }
    default:
      return null;
  }
}

// ---------------------------------------------------------------------------------------------
// Vehicle tops and grips.

/**
 * Height profiles, measured from the front bumper backwards as fractions of the length, with
 * heights in metres above the vehicle's base (its tyres' contact). Two knots at one place make a
 * vertical face. `steps`: a bumper or step a hanging walker's feet rest on ([from, to] from the
 * front, height). `grips`: [name, from, to (fractions of length from the front), height, sides]
 * where sides lists 'left' 'right' (along the length) or 'rear' 'front' (across the width).
 */
const SHAPES = {
  sedan: {
    profile: [[0, 0.62], [0.02, 0.78], [0.27, 0.86], [0.45, null], [0.71, null], [0.84, 1.0], [0.99, 0.98], [1, 0.8]],
    roof: [0.47, 0.70],
    grips: [['roof edge', 0.47, 0.7, null, ['left', 'right']], ['boot lip', 0.85, 1, 0.98, ['rear']], ['bonnet edge', 0, 0.27, 0.84, ['left', 'right', 'front']]],
    steps: [],
  },
  'compact-hatch': {
    profile: [[0, 0.6], [0.03, 0.78], [0.22, 0.84], [0.42, null], [0.9, null], [0.99, 1.02], [1, 0.8]],
    roof: [0.44, 0.88],
    grips: [['roof edge', 0.44, 0.88, null, ['left', 'right', 'rear']], ['bonnet edge', 0, 0.22, 0.82, ['left', 'right', 'front']]],
    steps: [],
  },
  'utility-suv': {
    profile: [[0, 0.75], [0.03, 0.98], [0.24, 1.05], [0.4, null], [0.97, null], [1, 0.95]],
    roof: [0.42, 0.95],
    grips: [['roof rail', 0.42, 0.95, null, ['left', 'right', 'rear']], ['bonnet edge', 0, 0.24, 1.03, ['left', 'right', 'front']]],
    steps: [[0.97, 1, 0.5]],
  },
  'short-pickup': {
    profile: [[0, 0.78], [0.03, 1.0], [0.25, 1.08], [0.38, null], [0.57, null], [0.58, 1.12], [0.6, 0.9], [0.98, 0.9], [0.985, 1.1], [1, 1.1]],
    roof: [0.4, 0.56],
    grips: [['tailgate', 0.97, 1, 1.1, ['rear']], ['bed rail', 0.6, 0.98, 1.12, ['left', 'right']], ['roof edge', 0.4, 0.56, null, ['left', 'right']]],
    steps: [[0.98, 1, 0.55]],
  },
  'cargo-van': {
    profile: [[0, 0.75], [0.02, 1.0], [0.15, 1.08], [0.29, null], [1, null]],
    roof: [0.3, 1],
    grips: [['roof edge', 0.3, 1, null, ['left', 'right', 'rear', 'front']], ['bonnet edge', 0, 0.15, 1.05, ['left', 'right', 'front']]],
    steps: [[0.97, 1, 0.48]],
  },
  // The open-top taxi: bonnet, the windscreen frame, the door tops round the open cabin, the boot.
  taxi: {
    profile: [[0, 0.62], [0.03, 0.8], [0.3, 0.86], [0.34, 1.12], [0.37, 1.02], [0.74, 1.02], [0.78, 0.96], [0.99, 0.94], [1, 0.8]],
    roof: null,
    grips: [['door top', 0.37, 0.74, 1.02, ['left', 'right']], ['boot lip', 0.78, 1, 0.94, ['rear']], ['bonnet edge', 0, 0.3, 0.84, ['left', 'right', 'front']]],
    steps: [],
  },
  sports: {
    profile: [[0, 0.5], [0.03, 0.68], [0.33, 0.78], [0.5, null], [0.68, null], [0.8, 0.86], [0.99, 0.86], [1, 0.7]],
    roof: [0.5, 0.67],
    grips: [['boot lip', 0.8, 1, 0.86, ['rear']], ['bonnet edge', 0, 0.33, 0.76, ['left', 'right', 'front']]],
    steps: [],
  },
  // A PCC streetcar, double ended: an anticlimber step at each end, the roof out of reach, a
  // grab bar beside each end door. (Fractions of 15.37 m.)
  streetcar: {
    profile: [[0, 0.45], [0.022, 0.45], [0.023, null], [0.977, null], [0.978, 0.45], [1, 0.45]],
    roof: null,
    grips: [['grab bar', 0.985, 1, 1.55, ['rear']], ['grab bar', 0, 0.015, 1.55, ['front']]],
    steps: [[0.978, 1, 0.45], [0, 0.022, 0.45]],
  },
};
const BASES = { 'surf-wagon': 'utility-suv', 'service-van': 'cargo-van' };

/** The shape name for a vehicle kind (a model id, 'taxi', 'streetcar') and its height. */
export function shapeName(kind, height = 1.5) {
  const k = BASES[kind] ?? kind;
  if (SHAPES[k]) return k;
  if (height < 1.3) return 'sports';
  if (height < 1.6) return 'sedan';
  if (height < 1.9) return 'utility-suv';
  return 'cargo-van';
}

/**
 * A vehicle's top: { hl, hw, height, knots: [[a metres from the front, h metres]], roof, grips,
 * steps } for a vehicle of half length hl, half width hw and height H ('null' knots are the roof).
 */
export function vehicleTop(kind, hl, hw, height) {
  const name = shapeName(kind, height);
  const s = SHAPES[name];
  const L = 2 * hl;
  const knots = s.profile.map(([f, h]) => [f * L, h === null ? height : Math.min(h, height)]);
  const grips = s.grips.map(([label, f0, f1, h, sides]) => ({ label, a0: f0 * L, a1: f1 * L, h: h === null ? height : h, sides }));
  const steps = s.steps.map(([f0, f1, h]) => ({ a0: f0 * L, a1: f1 * L, h }));
  return { name, hl, hw, height, L, knots, roof: s.roof && [s.roof[0] * L, s.roof[1] * L], grips, steps };
}

/** Profile height at `a` metres from the front (linear between knots; at a vertical face, the higher side). */
export function profileAt(top, a) {
  const k = top.knots;
  if (a <= k[0][0]) return k[0][1];
  for (let i = 1; i < k.length; i++) {
    const [a1, h1] = k[i];
    const [a0, h0] = k[i - 1];
    if (a <= a1) return a1 - a0 < 1e-6 ? Math.max(h0, h1) : h0 + (h1 - h0) * (a - a0) / (a1 - a0);
  }
  return k[k.length - 1][1];
}

/** The highest profile height over [a0, a1]. */
export function profileMax(top, a0, a1) {
  let m = Math.max(profileAt(top, a0), profileAt(top, a1));
  for (const [a, h] of top.knots) if (a > a0 && a < a1 && h > m) m = h;
  return m;
}

/** A vehicle pose: { x, y, z, heading } (compass heading, front along (sin h, -cos h)). Local frame of a world point. */
export function toLocal(pose, x, z) {
  const fx = Math.sin(pose.heading), fz = -Math.cos(pose.heading);
  const ox = x - pose.x, oz = z - pose.z;
  // along: + toward the front; across: + to the vehicle's right.
  return { along: ox * fx + oz * fz, across: ox * -fz + oz * fx };
}
export function toWorld(pose, along, across) {
  const fx = Math.sin(pose.heading), fz = -Math.cos(pose.heading);
  return { x: pose.x + fx * along - fz * across, z: pose.z + fz * along + fx * across };
}

/** The top's world height under (x, z), or null off its footprint. `inset` keeps the edge off (metres). */
export function topHeightAt(top, pose, x, z, inset = 0.04) {
  const { along, across } = toLocal(pose, x, z);
  if (Math.abs(across) > top.hw - inset || Math.abs(along) > top.hl - inset) return null;
  return pose.y + profileAt(top, top.hl - along);
}

/**
 * The parts of a vehicle that block a walker whose feet are at `feet` and who can rise
 * `allowance` onto a top: boxes (x, z, heading, hl, hw) along the length, merged where they meet.
 * A vehicle the walker is beside on the ground gives back its whole body box.
 */
export function blockingBoxes(top, pose, feet, allowance, bin = 0.2) {
  const out = [];
  const n = Math.max(1, Math.ceil(top.L / bin));
  const step = top.L / n;
  let start = -1;
  const flush = (end) => {
    const a0 = start * step, a1 = end * step;
    const mid = top.hl - (a0 + a1) / 2;
    const c = toWorld(pose, mid, 0);
    out.push({ x: c.x, z: c.z, heading: pose.heading, hl: (a1 - a0) / 2, hw: top.hw });
    start = -1;
  };
  for (let i = 0; i < n; i++) {
    const blocks = pose.y + profileMax(top, i * step, (i + 1) * step) > feet + allowance;
    if (blocks && start < 0) start = i;
    else if (!blocks && start >= 0) flush(i);
  }
  if (start >= 0) flush(n);
  return out;
}

/**
 * The nearest grip a walker can take: within HOLD.reach of the body circle (radius r) in plan,
 * and between HOLD.low and HOLD.high above its feet. `vehicles`: [{ key, top, pose, speed }].
 * Returns { key, label, along, across, h (above the vehicle base), side, d } or null.
 */
export function findGrip(vehicles, x, z, feet, r = 0.35) {
  let best = null;
  for (const v of vehicles) {
    const { top, pose } = v;
    const { along, across } = toLocal(pose, x, z);
    for (const g of top.grips) {
      const rise = pose.y + g.h - feet;
      if (rise < HOLD.low || rise > HOLD.high) continue;
      for (const side of g.sides) {
        // The edge as a segment in the local frame.
        let ga, gc;
        if (side === 'left' || side === 'right') {
          gc = side === 'left' ? -top.hw : top.hw;
          ga = clamp(along, top.hl - g.a1, top.hl - g.a0);
          if ((side === 'left' ? across > gc : across < gc)) continue; // (the walker is on the other side)
        } else {
          ga = side === 'rear' ? -top.hl : top.hl;
          gc = clamp(across, -top.hw + 0.2, top.hw - 0.2);
          if (side === 'rear' ? along > ga : along < ga) continue;
        }
        const d = Math.hypot(along - ga, across - gc) - r;
        if (d > HOLD.reach || (best && d >= best.d)) continue;
        best = { key: v.key, label: g.label, along: ga, across: gc, h: g.h, side, d, climb: Boolean(climbTarget(top, ga, gc, side, g.h)), feet: footRest(top, side, ga) };
      }
    }
  }
  return best;
}

/** Outward unit direction of a side in the local frame (along, across). */
export function sideNormal(side) {
  return side === 'left' ? [0, -1] : side === 'right' ? [0, 1] : side === 'rear' ? [-1, 0] : [1, 0];
}

/** Where a pull-up over a grip ends, in the local frame and above the base, or null (no top there). */
export function climbTarget(top, along, across, side, gripH) {
  const [na, nc] = sideNormal(side);
  const a = along - na * 0.5, c = across - nc * 0.5;
  if (Math.abs(a) > top.hl - 0.3 || Math.abs(c) > top.hw - 0.3) return null;
  const h = profileAt(top, top.hl - a);
  // Only onto a top level with or just under the grip (a roof, a boot, a bed), never up a face.
  if (h < 0.4 || h > gripH + 0.3 || Math.abs(profileAt(top, top.hl - (a - na * 0.3)) - h) > 0.35) return null;
  return { along: a, across: c, h };
}

/** A bumper or step under a grip at the rear or front, its height above the base, or null. */
export function footRest(top, side, along) {
  if (side !== 'rear' && side !== 'front') return null;
  for (const s of top.steps) {
    const a = top.hl - along;
    if (a >= s.a0 - 0.05 && a <= s.a1 + 0.05) return s.h;
  }
  return null;
}

/**
 * Where a holding walker is: a world feet point and heading facing the vehicle, plus the world grip
 * point for the hands. `hold`: findGrip() result; `pose`: the vehicle's pose now; `ground`: the
 * ground height under the walker (feet never go below it).
 */
export function holdPlace(hold, pose, ground = -Infinity) {
  const [na, nc] = sideNormal(hold.side);
  const out = hold.feet !== null ? 0.28 : 0.32;
  const p = toWorld(pose, hold.along + na * out, hold.across + nc * out);
  const g = toWorld(pose, hold.along + na * 0.05, hold.across + nc * 0.05);
  const feetY = hold.feet !== null ? pose.y + hold.feet : Math.max(ground, pose.y + hold.h - HOLD.hang);
  // Facing the vehicle: the outward normal reversed.
  const wn = toWorld({ x: 0, z: 0, heading: pose.heading }, -na, -nc);
  return { x: p.x, z: p.z, y: feetY, heading: Math.atan2(wn.x, -wn.z), grip: { x: g.x, y: pose.y + hold.h, z: g.z } };
}

/**
 * The motion of a vehicle between two poses dt apart: speed (m/s), turning acceleration
 * (speed * yaw rate) and lengthwise acceleration need the previous motion too.
 */
export function vehicleMotion(prev, pose, dt, prevMotion = null) {
  if (!prev || !(dt > 0)) return { vx: 0, vz: 0, speed: 0, yawRate: 0, turn: 0, accel: 0 };
  const vx = (pose.x - prev.x) / dt, vz = (pose.z - prev.z) / dt;
  let dh = pose.heading - prev.heading;
  while (dh > Math.PI) dh -= 2 * Math.PI;
  while (dh < -Math.PI) dh += 2 * Math.PI;
  const speed = Math.hypot(vx, vz), yawRate = dh / dt;
  const accel = prevMotion ? (speed - prevMotion.speed) / dt : 0;
  return { vx, vz, speed, yawRate, turn: Math.abs(speed * yawRate), accel };
}

/** Carry a point riding on a vehicle from its previous pose to its current one (rotation about the centre). */
export function carry(prev, pose, x, z, heading) {
  const l = toLocal(prev, x, z);
  const p = toWorld(pose, l.along, l.across);
  return { x: p.x, z: p.z, heading: heading + (pose.heading - prev.heading), dy: pose.y - prev.y };
}

/** Does a walker standing on a vehicle with this motion lose its footing? */
export function losesFooting(m) {
  return m.speed > RIDE.slideSpeed || m.turn > RIDE.slideTurn || Math.abs(m.accel) > RIDE.slideAccel;
}

/** Does a hold break? `feet`: the feet rest on a step. Returns null or the reason. */
export function holdBreaks(m, feet) {
  if (m.speed > (feet ? HOLD.breakSpeedFeet : HOLD.breakSpeedHang)) return 'speed';
  if (m.turn > HOLD.breakTurn) return 'swerve';
  if (Math.abs(m.accel) > HOLD.breakAccel) return 'jolt';
  return null;
}

/**
 * What Space does now, for the prompt: { jump, grab } labels (empty when nothing). There is no
 * grab key in the prompt (drive notes 2026-11-29, item 9): beside a vehicle Space jumps on; a hold
 * is taken by itself (a jump at a moving vehicle), and Space climbs up from it or lets go.
 */
export function movePrompt({ phase, onTop = false, canClimb = false, vault = null }) {
  if (phase === 'hold') return { jump: canClimb ? 'Space · Climb up' : 'Space · Let go', grab: '' };
  if (phase === 'climb' || phase === 'tumble' || phase === 'vault') return { jump: '', grab: '' };
  if (onTop) return { jump: 'Space · Jump down', grab: '' };
  if (vault) return { jump: 'Space · Jump on', grab: '' };
  return { jump: '', grab: '' };
}

/** The flat parts of a top a walker lands on: [{ a0, a1, h, part }] (metres from the front, height above the base). */
export function topSpots(top) {
  // (an open car's cabin and a streetcar's open ends are not tops: the open taxi and the Spider
  // offer their bonnet and boot; a closed car its roof too)
  const open = top.name === 'taxi' || top.name === 'sports';
  const out = [];
  let start = null;
  const step = 0.1, n = Math.floor(top.L / step);
  const flatAt = (a) => {
    const h = profileAt(top, a);
    return h >= VAULT.low && Math.abs(profileAt(top, a - .25) - h) < VAULT.flat && Math.abs(profileAt(top, a + .25) - h) < VAULT.flat;
  };
  for (let i = 0; i <= n; i++) {
    const a = i * step, ok = a > VAULT.inset && a < top.L - VAULT.inset && flatAt(a);
    if (ok && start === null) start = a;
    if ((!ok || i === n) && start !== null) {
      const a1 = ok ? a : a - step;
      if (a1 - start >= 0.2) out.push({ a0: start, a1, h: profileAt(top, (start + a1) / 2) });
      start = null;
    }
  }
  const roof = top.roof;
  // (a roof: inside the shape's roof span, or at the vehicle's full height, as a streetcar's)
  return out.map((z) => ({ ...z, part: (roof && z.a0 >= roof[0] - .2 && z.a1 <= roof[1] + .2) || z.h >= top.height - .02 ? 'roof' : z.a1 < top.L / 2 ? 'bonnet' : 'boot' }))
    .filter((z) => !(open && z.part === 'roof'));
}

/**
 * Where a walker beside a vehicle jumps on: the nearest flat part of the nearest top in reach.
 * `vehicles`: [{ key, top, pose, speed }]. Returns { key, along, across, h (above the base), part, d,
 * moving } in the vehicle's frame, or null.
 */
export function vaultTarget(vehicles, x, z, feet, r = 0.35) {
  let best = null;
  for (const v of vehicles) {
    const { top, pose } = v;
    const { along, across } = toLocal(pose, x, z);
    const ca = clamp(along, -top.hl, top.hl), cc = clamp(across, -top.hw, top.hw);
    const d = Math.hypot(along - ca, across - cc) - r;
    if (d > VAULT.reach || (best && d >= best.d)) continue;
    // (the spot nearest the walker along the top, inside its edges)
    let spot = null;
    for (const zone of topSpots(top)) {
      const a = clamp(top.hl - along, zone.a0, zone.a1), dist = Math.abs(a - (top.hl - along));
      const rise = pose.y + zone.h - feet;
      if (rise < VAULT.low || rise > VAULT.high) continue;
      if (!spot || dist < spot.dist) spot = { a, dist, zone };
    }
    if (!spot) continue;
    const inset = Math.min(VAULT.inset, top.hw * .5);
    best = { key: v.key, along: top.hl - spot.a, across: clamp(across, -top.hw + inset, top.hw - inset), h: profileAt(top, spot.a), part: spot.zone.part, d,
      moving: (v.speed ?? 0) > VAULT.moving };
  }
  return best;
}

/** How long a vault onto a top `rise` metres above the feet takes, seconds. */
export const vaultTime = (rise) => VAULT.base + VAULT.perM * Math.max(0, rise);

/**
 * The walker during a vault at share u of it: { along, across } in the vehicle's frame and the
 * feet height above the vehicle's base. `from`: the start in the frame ({ along, across, y } with y
 * above the base), `to`: vaultTarget's spot.
 */
export function vaultAt(from, to, u) {
  const k = clamp(u, 0, 1);
  const go = smooth((k - VAULT.crouch) / (VAULT.rise - VAULT.crouch * .5));
  const up = smooth((k - VAULT.crouch) / (VAULT.rise - VAULT.crouch));
  const top = Math.max(from.y, to.h) + VAULT.clear;
  // (up to the edge and over it: the feet rise to clear the top, then settle onto it)
  const y = k < VAULT.crouch ? from.y : k < VAULT.rise ? from.y + (top - from.y) * Math.sin(up * Math.PI / 2) : top + (to.h - top) * smooth((k - VAULT.rise) / (1 - VAULT.rise));
  return { along: from.along + (to.along - from.along) * go, across: from.across + (to.across - from.across) * go, y };
}
