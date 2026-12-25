// The skateboard on a hill: one rider, one board, no brakes. Pure: plain data in, plain data out, no three.js, no DOM,
// no clock. Metres, seconds, compass headings (0 is north, -z), 60 steps a second.
//
// The hill does the work: gravity along the slope against rolling and air drag. Where the street falls away faster than
// the board can (the edge of every cross street on a steep block, a kicker ramp) the board flies, and lands where its own
// arc meets the street. A rider steers, tucks and jumps; there is nothing to stop with. What ends a ride is contact:
// a car, a wall, a post or a curb taken head on (BAIL). Then ragdoll.mjs has the body.
//
// env (skateboard/index.js, or a test):
//   height(x, z, y)   the height of what the board rolls on near height y (street, sidewalk, kicker ramp)
//   along(x, z)       the course here: { s, d, heading, half } (metres down it, metres right of its middle, its bearing,
//                     half its roadway's width)
//   wall(x, z, y)     true where a building or a wall stands
//   things            what stands and moves near the rider: [{ key, x, z, y, top, vx, vz, r } or with box { heading, hl, hw }
//                     instead of r; person: true for somebody on foot; quiet: true for a post: no near miss]

export const G = 9.81;
export const RIDE = Object.freeze({
  /** Rolling drag (m/s^2) and air drag (1/m) standing up and tucked: about 38 and 48 mph on a 20 % street. */
  roll: 0.14, airStand: 0.0062, airTuck: 0.0038,
  top: 27,
  /** Sideways grip (m/s^2), the quickest turn (rad/s) and what a hard carve takes off the speed (m/s^2). */
  grip: 7.5, turn: 1.9, scrub: 1.5,
  /** The most the board points away from down the street (rad), and how fast it comes back by itself (1/s). */
  away: 1.05, back: 1.1,
  /** Under this speed the rider pushes with a foot (m/s), and a push's gain (m/s^2). */
  pushUnder: 6.5, push: 2.8,
  /** The jump (m/s up: about 0.62 m high), and how long after leaving the ground it still counts (s). */
  hop: 3.5, late: 0.12,
  /** The rider's half width (m), and the board's length between the wheels (m). */
  body: 0.32, base: 0.5,
  /** A step up this high stops the wheels (m). */
  curb: 0.09,
  /** Contact at up to this speed into the thing is a bump, not a fall (m/s). */
  bump: 3,
  /** A pass this close (m, side to side) at this speed (m/s) is a near miss. */
  near: 1.25, nearSpeed: 8,
});

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
export const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

export function makeRide(x, y, z, heading, speed = 0, slope = 0) {
  return { x, y, z, heading, speed, vy: 0, slope, grounded: true, off: 0, air: 0, high: 0, lean: 0, tuck: 0, pushing: 0, hopped: false, passing: {} };
}

/** How far a point is from a thing's side in plan (m, negative inside). */
export function gapTo(thing, x, z) {
  const dx = x - thing.x, dz = z - thing.z;
  if (!thing.box) return Math.hypot(dx, dz) - thing.r;
  const s = Math.sin(thing.box.heading), c = -Math.cos(thing.box.heading);
  const a = Math.abs(dx * s + dz * c) - thing.box.hl, b = Math.abs(-dx * c + dz * s) - thing.box.hw;
  return a > 0 && b > 0 ? Math.hypot(a, b) : Math.max(a, b);
}

/** The way out of a thing at a point (unit, plan). */
function outOf(thing, x, z) {
  const e = 0.05, gx = gapTo(thing, x + e, z) - gapTo(thing, x - e, z), gz = gapTo(thing, x, z + e) - gapTo(thing, x, z - e), n = Math.hypot(gx, gz);
  return n > 1e-6 ? { x: gx / n, z: gz / n } : { x: 0, z: 1 };
}

/**
 * One step. input: { steer -1..1, tuck 0..1, jump (true in the step it is pressed) }.
 * Returns { ride, events }: { type: 'hop' } { type: 'air' } { type: 'land', air, high, impact } { type: 'near', key, gap, moving, over }
 * { type: 'scrape' } { type: 'bump', key } { type: 'bail', why, vx, vy, vz, nx, nz, key, low }.
 */
export function stepRide(was, input, env, dt) {
  const r = { ...was, passing: { ...was.passing } }, events = [];
  const course = env.along(r.x, r.z);
  const steer = clamp(input.steer || 0, -1, 1);
  r.tuck += (clamp(input.tuck || 0, 0, 1) - r.tuck) * Math.min(1, dt * 6);

  // Steering. Let go, and the board comes back to the way the street goes; it never points back up the hill.
  const off = wrap(r.heading - course.heading);
  const fast = Math.max(r.speed, 2.5);
  let rate = steer * Math.min(RIDE.turn, RIDE.grip / fast) * (r.grounded ? 1 : 0.3);
  if (steer * off > 0) rate *= clamp((RIDE.away - Math.abs(off)) / 0.4, 0, 1);
  if (r.grounded && Math.abs(steer) < 0.08) rate = clamp(-off * RIDE.back * 1.6, -RIDE.grip / fast, RIDE.grip / fast) * (Math.abs(off) < 1.6 ? 1 : 1.5);
  r.heading = wrap(r.heading + rate * dt);
  const wanted = clamp(rate * r.speed / G, -0.6, 0.6);
  r.lean += (wanted - r.lean) * Math.min(1, dt * 8);

  // Along the street.
  if (r.grounded) {
    const drag = RIDE.airStand + (RIDE.airTuck - RIDE.airStand) * r.tuck;
    let a = -G * Math.sin(Math.atan(r.slope)) - RIDE.roll - drag * r.speed * r.speed - RIDE.scrub * Math.abs(steer) ** 3 * Math.min(1, r.speed / 9);
    if (r.speed < RIDE.pushUnder) { a += RIDE.push; r.pushing += dt; } else r.pushing = 0;
    r.speed = clamp(r.speed + a * dt, 0, RIDE.top);
    r.off = 0;
  } else { r.speed = Math.max(0, r.speed - 0.0016 * r.speed * r.speed * dt); r.off += dt; r.pushing = 0; }

  if (input.jump && !r.hopped && (r.grounded || r.off < RIDE.late)) {
    r.vy = (r.grounded ? r.slope * r.speed : r.vy) + RIDE.hop;
    r.grounded = false; r.hopped = true; r.off = RIDE.late; r.air = 0; r.high = 0;
    events.push({ type: 'hop' });
  }

  const sx = Math.sin(r.heading), sz = -Math.cos(r.heading);
  const nx = r.x + sx * r.speed * dt, nz = r.z + sz * r.speed * dt;
  const velocity = () => ({ vx: sx * r.speed, vy: r.vy, vz: sz * r.speed });
  const bail = (why, n, thing = null) => { events.push({ type: 'bail', why, key: thing?.key ?? null, low: Boolean(thing?.box && thing.top - r.y < 1.9), nx: n.x, nz: n.z, ...velocity() }); return { ride: r, events }; };

  // The ground: the mean of the two axles, so one kink of the street's mesh is not a jump.
  const under = (x, z) => (env.height(x + sx * RIDE.base / 2, z + sz * RIDE.base / 2, r.y) + env.height(x - sx * RIDE.base / 2, z - sz * RIDE.base / 2, r.y)) / 2;
  if (r.grounded) {
    // A curb: the step up right ahead of the front wheels, over what the slope explains.
    const reach = RIDE.base / 2 + 0.12, step = env.height(r.x + sx * (reach + r.speed * dt), r.z + sz * (reach + r.speed * dt), r.y) - r.y - Math.max(0, r.slope) * reach;
    // (no curb stands in the roadway: a small step there is one paving mesh over the next)
    if (step > RIDE.curb && step < 0.6 && Math.abs(course.d) > course.half - 1.2) {
      const into = Math.abs(Math.sin(off)) * r.speed;
      if (into > RIDE.bump) return bail('curb', { x: -sx, z: -sz });
      if (r.speed > 2) {
        // Along it: the wheels rub the stone and the board turns back into the street.
        const side = Math.sign(course.d) || 1, cx = Math.cos(course.heading), cz = Math.sin(course.heading);
        r.heading = wrap(course.heading - side * 0.07);
        r.speed *= 1 - 0.9 * dt;
        r.x += Math.sin(r.heading) * r.speed * dt - cx * side * 0.04; r.z += -Math.cos(r.heading) * r.speed * dt - cz * side * 0.04;
        r.y = env.height(r.x, r.z, r.y);
        events.push({ type: 'scrape' });
        return { ride: r, events };
      }
    }
    const h = under(nx, nz), fall = r.y + r.slope * r.speed * dt - (G * dt * dt) / 2;
    if (h < fall - 0.012 && r.speed > 3) {
      r.grounded = false; r.vy = r.slope * r.speed - G * dt; r.y = r.y + r.vy * dt; r.air = 0; r.high = 0; r.off = dt;
      events.push({ type: 'air' });
    } else {
      // (the slope of the last stretch, not of this one step: the edge of a paving mesh is not a ramp)
      const back = Math.min(0.9, Math.max(0.3, r.speed * 0.06)), now = (h - under(nx - sx * back, nz - sz * back)) / back;
      r.slope += (clamp(now, -0.7, 0.7) - r.slope) * Math.min(1, dt * 22);
      r.y = h; r.vy = r.slope * r.speed;
    }
  } else {
    r.vy -= G * dt; r.y += r.vy * dt; r.air += dt;
    const h = under(nx, nz);
    r.high = Math.max(r.high, r.y - h);
    if (r.y <= h) {
      if (h - r.y > 0.3) return bail('ledge', { x: -sx, z: -sz });
      const ahead = under(nx + sx * 0.6, nz + sz * 0.6), slope = clamp((ahead - h) / 0.6, -0.7, 0.7), impact = r.vy - slope * r.speed;
      r.y = h; r.grounded = true; r.slope = slope; r.hopped = false; r.vy = slope * r.speed;
      events.push({ type: 'land', air: r.air, high: r.high, impact: -impact });
    }
  }
  r.x = nx; r.z = nz;

  if (env.wall(nx, nz, r.y)) return bail('wall', { x: -sx, z: -sz });

  // Cars, posts and people.
  for (const t of env.things) {
    const dx = t.x - nx, dz = t.z - nz, size = t.box ? t.box.hl + 1 : t.r + 1;
    if (Math.abs(dx) > size + 3 || Math.abs(dz) > size + 3) { if (r.passing[t.key]) delete r.passing[t.key]; continue; }
    if (t.y !== undefined && r.y + 1.6 < t.y) continue; // (a deck above)
    const gap = gapTo(t, nx, nz), over = r.y > (t.top ?? 1.5) - 0.05;
    // (nobody on foot is ever touched: the rider throws themselves off the board short of them)
    if (gap < (t.person ? RIDE.body + 0.55 : RIDE.body) && !over) {
      const n = outOf(t, nx, nz), into = -((sx * r.speed - (t.vx || 0)) * n.x + (sz * r.speed - (t.vz || 0)) * n.z);
      if (into > RIDE.bump) return bail(t.person ? 'person' : 'thing', n, t);
      const push = (t.person ? RIDE.body + 0.55 : RIDE.body) - gap;
      r.x += n.x * push; r.z += n.z * push;
      r.speed = Math.max(0, r.speed - Math.max(0, into) * 0.6);
      r.heading = wrap(r.heading + clamp(wrap(Math.atan2(n.x, -n.z) - r.heading), -1, 1) * 0.1);
      events.push({ type: 'bump', key: t.key });
      r.passing[t.key] = { gap: -1, done: true };
      continue;
    }
    if (t.person || t.quiet) continue; // (a close pass of somebody on foot, or of a post, is nothing to cheer)
    const seen = r.passing[t.key];
    if (seen?.done) continue;
    const least = { gap: Math.min(seen?.gap ?? Infinity, gap), over: Boolean(seen?.over || (over && gap < 0.1)), done: false };
    // (it counts once the closest point is behind)
    if (r.speed > RIDE.nearSpeed && (least.over || least.gap < RIDE.near + RIDE.body) && gap > least.gap + 0.25) {
      least.done = true;
      events.push({ type: 'near', key: t.key, gap: Math.max(0, least.gap - RIDE.body), over: least.over, moving: Math.hypot(t.vx || 0, t.vz || 0) > 2 });
    }
    r.passing[t.key] = least;
  }
  return { ride: r, events };
}
