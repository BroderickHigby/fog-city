// A person the player's car meets never stops it (issue 684). Slower than HOP_BELOW m/s they hop
// aside out of its path; faster, they are thrown up off the hood, turn one somersault about the
// car's side axis and land on their feet beside its path. Then they stand a moment looking after
// the car, annoyed, and walk back to their own line. Slapstick: nobody is hurt, nobody lies down.
//
// Plain data stepped at the game's DT. No three.js, DOM, clock or Math.random. The renderer
// (promenade/view.js) draws the same body moved and turned by rollDraw; the walker's own state is
// never touched, so the stunt ends exactly where the walker is.

/** Below this impact speed (m/s) a person hops aside; from it they go over the hood. */
export const HOP_BELOW = 3;
/** Hip height a somersault turns about, metres. */
export const HIP_M = 0.95;
/** Clearance from the car's side a person lands at, metres. */
export const LAND_CLEAR_M = 0.75;
/** What the car keeps of its speed: a hop barely touches it; the hood takes a little. */
export const KEEP_SPEED = { hop: 0.97, hood: 0.9 };
const STAND_S = 1.4, RETURN_S = 1.1, LAND_S = 0.35;

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const ease = (u) => (u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u));

/**
 * Is circle (x, z, r) inside the car's body? `car`: x, z, heading; `hl`, `hw`: half length and width.
 * Returns the person's place in the car's frame ({ ahead, side }) when it is, else null.
 */
export function inCarBody(car, x, z, r, hl, hw) {
  const fx = Math.sin(car.heading), fz = -Math.cos(car.heading);
  const dx = x - car.x, dz = z - car.z;
  const ahead = dx * fx + dz * fz, side = dx * -fz + dz * fx; // (side: + toward the car's right)
  return Math.abs(ahead) <= hl + r && Math.abs(side) <= hw + r ? { ahead, side } : null;
}

/**
 * The stunt for a person at (x, z) met by `car` (x, z, heading, speed) with half width `hw`.
 * `id` breaks the tie for a person dead ahead (which side they go).
 */
export function startRoll(car, x, z, hw, id = 0, dive = false) {
  const v = Math.abs(car.speed);
  const h = car.heading, fx = Math.sin(h), fz = -Math.cos(h), rx = -fz, rz = fx;
  const dir = car.speed < 0 ? -1 : 1;
  const sideNow = (x - car.x) * rx + (z - car.z) * rz;
  const sign = Math.abs(sideNow) > 0.05 ? Math.sign(sideNow) : ((id | 0) & 1 ? 1 : -1);
  const out = Math.max(0, hw + LAND_CLEAR_M - Math.abs(sideNow)); // (sideways to clear the car's side)
  const hood = !dive && v >= HOP_BELOW;
  const air = hood ? clamp(0.55 + 0.045 * v, 0.75, 1.5) : dive ? 0.7 : 0.55;
  const peak = hood ? clamp(1.1 + 0.09 * v, 1.9, 3.2) : dive ? 0.3 : 0.45;
  const carry = hood ? Math.min(0.3 * v * air, 6) : dive ? 0 : 0.4;
  return {
    kind: hood ? 'hood' : dive ? 'dive' : 'hop', t: 0, air, peak, v,
    ax: x, az: z,
    // (where they land, from where they were met: thrown on along the car's travel and out to its side)
    lx: dir * fx * carry + sign * rx * (out + (hood ? 0.5 : dive ? 0.45 : 0.15)),
    lz: dir * fz * carry + sign * rz * (out + (hood ? 0.5 : dive ? 0.45 : 0.15)),
    kx: dir * rx, kz: dir * rz, // (the turn's axis: the car's right, so the feet go on with the car)
    spin: hood && v > 10 ? Math.PI * sign : 0, // (fast: a half twist as well)
    look: Math.atan2(dir * fx, -dir * fz), // (they stand looking after the car)
    total: air + LAND_S + STAND_S + RETURN_S,
  };
}

/** Has the stunt reached the walk back to the walker's own line? */
export const returning = (roll) => roll.t >= roll.total - RETURN_S;

/** One tick. False once the stunt is over (drop it). `hold`: wait before the walk back (the car still stands on their line). */
export function stepRoll(roll, dt, hold = false) {
  if (hold && roll.t + dt >= roll.total - RETURN_S) { roll.t = Math.max(roll.t, roll.total - RETURN_S - 1e-6); return true; }
  roll.t += dt;
  return roll.t < roll.total;
}

/**
 * Where to draw the person this frame. `w`: the walker's own place now (x, z, heading).
 * Fills and returns `out`: x, z, lift (metres above their ground), heading, the somersault
 * (axis kx, kz and angle), the extra twist, how fast they are drawn moving, and `tumbling` while
 * they are in the air or landing (the renderer plays the stumble).
 */
export function rollDraw(roll, w, out = {}) {
  const { t, air } = roll;
  let px = roll.ax + roll.lx, pz = roll.az + roll.lz, lift = 0, angle = 0, twist = 0, heading = roll.look, speed = 0;
  const dive = roll.kind === 'dive';
  out.tumbling = t < air + LAND_S && !(dive && t < air * 0.6);
  if (t < air) {
    const u = t / air;
    const along = dive ? ease(u) : 1 - (1 - u) * (1 - u); // (thrown fast, slowing; or a dash aside)
    px = roll.ax + roll.lx * along;
    pz = roll.az + roll.lz * along;
    lift = dive ? (u > 0.6 ? 4 * roll.peak * ((u - 0.6) / 0.4) * (1 - (u - 0.6) / 0.4) : 0) : 4 * roll.peak * u * (1 - u);
    if (dive) speed = Math.hypot(roll.lx, roll.lz) / air * 1.5;
    if (roll.kind === 'hood') { angle = 2 * Math.PI * ease(u); twist = roll.spin * ease(u); }
    heading = dive ? Math.atan2(roll.lx, -roll.lz) : roll.look; // (a dash faces where it goes)
  } else if (t < air + LAND_S) {
    lift = -0.1 * Math.sin(Math.PI * (t - air) / LAND_S); // (a squash on landing)
  } else if (t >= roll.total - RETURN_S) {
    const k = ease((t - (roll.total - RETURN_S)) / RETURN_S);
    px += (w.x - px) * k;
    pz += (w.z - pz) * k;
    const turn = Math.atan2(Math.sin(w.heading - roll.look), Math.cos(w.heading - roll.look));
    heading = roll.look + turn * k;
    speed = 1.2 * Math.sin(Math.PI * k);
  }
  // A somersault turns about the hips, not the feet: keep the hips where the arc puts them.
  const s = Math.sin(angle), c = Math.cos(angle);
  out.x = px + HIP_M * roll.kz * s;
  out.z = pz - HIP_M * roll.kx * s;
  out.lift = lift + HIP_M * (1 - c);
  out.kx = roll.kx; out.kz = roll.kz; out.angle = angle;
  out.twist = twist; out.heading = heading; out.speed = speed;
  return out;
}
