// The player's car going over (owner, 2026-12-24: "The car when it rolls over isn't very realistic"). Before, a crash
// turned a box about one axis with its lowest edge pinned to the road; drawn, a car on its roof lay 40 cm in the
// asphalt. Here the body is one rigid body in all three axes: twelve points of a car's outline (tires, sills, belt,
// roof) meet the real ground with impulses and friction, so it leaves the road, lands on a corner, turns as it slides
// and comes down on whatever is under it. Fun before realism: it falls a little faster than a stone, and once the
// show is over it swings back onto its wheels while it still slides, so the player is driving again within about 2.5 s.
// Pure and deterministic: no three.js, no DOM, no clock. suspension.mjs starts it, steps it and takes over after it.
// Frame: body x right, y up, z rear, from the tires' contact height; q [x, y, z, w] body to world.
import { turn } from './knockables/body.mjs';

export const ROLL = Object.freeze({
  com: .5, // m: the center of mass over the tires' contact
  gravity: 9.81 * 1.35,
  k2: Object.freeze([1.75, 1.9, .42]), // m^2: turning inertia per kg about x (end over end), y (spin) and z (roll)
  tire: .75, body: .5, // friction of rubber going sideways, and of metal
  bounce: .28, bounceFrom: 1.2, // the share of a hard landing (m/s) that comes back
  spinMost: 9, riseMost: 5.5, // rad/s, m/s
  vault: .75, // the share of the turn's own lift a hit gives the car's middle
  spinDrag: .35, // share of the turn lost a second in the air and in bent metal
  // Back on its wheels: after `after` s when it is slower than `slow` m/s, after `most` s at any speed, and at once when
  // it lies still; the swing takes `swing` s and lifts it `hop` m.
  after: .9, slow: 13, most: 1.7, lies: .15, swing: .42, hop: .45,
  // It has landed on its wheels by itself when it stands this upright (cosine) and turns this slowly (rad/s).
  upright: .93, calm: 2.2,
});

/** The outline's points: [x, y, z, on rubber]. `top`: the roof's (an open car: the windshield frame's) height. */
const outline = (top) => {
  const p = [];
  for (const s of [-1, 1]) {
    p.push([s * .86, 0, -1.33, 1], [s * .86, 0, 1.33, 1]);
    p.push([s * .8, .32, -2.3, 0], [s * .8, .32, 2.05, 0]);
    p.push([s * 1, .7, -1.45, 0], [s * 1, .75, 1.55, 0]);
    p.push([s * .6, top, -.3, 0], [s * .6, Math.max(.95, top - .1), .75, 0]);
  }
  return p.map(Object.freeze);
};
const OPEN = Object.freeze(outline(1.25)), CLOSED = Object.freeze(outline(1.5));
export const outlineOf = (closed) => (closed ? CLOSED : OPEN);

const mul = ([a, b, c, d], [x, y, z, w]) => [d * x + a * w + b * z - c * y, d * y - a * z + b * w + c * x, d * z + a * y - b * x + c * w, d * w - a * x - b * y - c * z];
const unit = (q) => { const l = Math.hypot(...q); return q.map((v) => v / l); };
const about = (axis, a) => { const s = Math.sin(a / 2); return [axis[0] * s, axis[1] * s, axis[2] * s, Math.cos(a / 2)]; };
const back = (q) => [-q[0], -q[1], -q[2], q[3]];

/** The body's attitude from the car's: heading, the road's pitch and roll, and the springs' (as vehicle-ground.mjs draws them). */
export function attitude(heading, pitch, roll) {
  return mul(mul(about([0, 1, 0], -heading), about([1, 0, 0], pitch)), about([0, 0, 1], roll));
}
/** The compass bearing of the nose, on the level. */
export function bearing(q) { const [x, , z] = turn(q, 0, 0, -1); return Math.atan2(x, -z); }
const upOf = (q) => turn(q, 0, 1, 0);
/** Between two attitudes, the short way. */
export function between(a, b, t) {
  const d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3], s = d < 0 ? -1 : 1, dot = Math.min(1, Math.abs(d)), w = Math.acos(dot);
  if (w < 1e-4) return unit(a.map((v, i) => v + (s * b[i] - v) * t));
  const k = Math.sin(w), p = Math.sin((1 - t) * w) / k, r = Math.sin(t * w) / k;
  return unit(a.map((v, i) => v * p + s * b[i] * r));
}

/** Upright on the ground's own slope at (x, z), nose on `heading`. */
function standing(ground, x, z, heading) {
  const s = Math.sin(heading), c = Math.cos(heading), f = 1.33, r = .82;
  const pitch = Math.atan((ground(x + s * f, z - c * f) - ground(x - s * f, z + c * f)) / (2 * f));
  const roll = Math.atan((ground(x + c * r, z + s * r) - ground(x - c * r, z - s * r)) / (2 * r));
  return attitude(heading, pitch, roll);
}

/** The body as a tumble starts. `rates`: turn about the car's own axes, rad/s ({ pitch nose up, roll right side up }). */
export function startRoll(car, { pitch = 0, roll = 0, offset = 0 }, rates) {
  const q = attitude(car.heading, (car.pitch ?? 0) + pitch, roll - (car.roll ?? 0));
  const cap = (v) => Math.max(-ROLL.spinMost, Math.min(ROLL.spinMost, v));
  const w = turn(q, cap(rates.pitch ?? 0), 0, cap(rates.roll ?? 0));
  const yaw = turn(q, 0, -(car.yawRate ?? 0), 0);
  // (the hit turns the car over the tires of its low side, so its middle goes up with the turn: without this the low tires
  // only bounced it flat again)
  const vault = Math.max(Math.abs(cap(rates.roll ?? 0)) * .86, Math.abs(cap(rates.pitch ?? 0)) * 1.33) * ROLL.vault;
  const vy = car.grounded === false ? car.vy ?? 0 : Math.max(0, car.vy ?? 0) + vault;
  return { q, w: w.map((v, i) => v + yaw[i]), y: (car.y ?? 0) + offset + ROLL.com * upOf(q)[1], vy: Math.min(vy, Math.max(ROLL.riseMost, car.vy ?? 0)),
    t: 0, lies: 0, swing: null, turned: 0, hit: 0 };
}

/** I^-1 (per kg) times a world vector. */
const ease = (q, v) => { const l = turn(back(q), ...v); return turn(q, l[0] / ROLL.k2[0], l[1] / ROLL.k2[1], l[2] / ROLL.k2[2]); };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/**
 * One tick. `b`: the body (startRoll); (x, z) and v [vx, vz]: the car's place and speed over the ground after the
 * sim's own step (walls and other cars have already changed them). Returns { body, vx, vz, done } (`done`: on its
 * wheels: the springs take over). `stay`: a wreck (wrecks/back.mjs) rolls until it lies still and does not swing back.
 * body.at: the place on the body, [right, up, back], that met the ground hardest this tick, at body.hit m/s.
 */
export function stepRoll(b, { x, z, vx, vz, ground, closed = false, stay = false, dt }) {
  const n = 4, h = dt / n, points = outlineOf(closed), speed = Math.hypot(vx, vz);
  let { q, y } = b;
  const t = b.t + dt;
  if (b.swing) {
    // Swinging back onto its wheels: the shortest way round, over a small hop, still sliding along.
    const u = Math.min(1, b.swing.t / ROLL.swing + dt / ROLL.swing), e = u * u * (3 - 2 * u);
    q = between(b.swing.from, standing(ground, x, z, b.swing.heading), e);
    const rest = ground(x, z) + ROLL.com * upOf(q)[1];
    y = b.swing.high * (1 - e) + ground(x, z) + ROLL.com * e + ROLL.hop * 4 * u * (1 - u) * .8;
    y = Math.max(y, clear(q, x, z, ground, points));
    const keep = Math.max(0, 1 - 1.2 * dt);
    if (u >= 1) y = rest;
    return { body: { ...b, q, y, w: [0, 0, 0], vy: 0, t, swing: { ...b.swing, t: b.swing.t + dt }, hit: 0 }, vx: vx * keep, vz: vz * keep, done: u >= 1 };
  }
  let v = [vx, b.vy, vz], w = [...b.w], touched = false, hit = 0, at = null;
  // (the road under the car as a plane: its own normal)
  const e = 1, gx = (ground(x + e, z) - ground(x - e, z)) / (2 * e), gz = (ground(x, z + e) - ground(x, z - e)) / (2 * e), l = Math.hypot(gx, 1, gz);
  const steep = Math.hypot(gx, gz) > 1.2, N = steep ? [0, 1, 0] : [-gx / l, 1 / l, -gz / l];
  let px = x, pz = z;
  for (let k = 0; k < n; k++) {
    v[1] -= ROLL.gravity * h;
    const on = [];
    for (const [ax, ay, az, rubber] of points) {
      const r = turn(q, ax, ay - ROLL.com, az), deep = (ground(px + r[0], pz + r[2]) - (y + r[1])) * N[1];
      if (deep < 0) continue;
      const c = cross(r, N), vn = dot(v, N) + dot(cross(w, r), N);
      on.push({ r, mu: rubber ? ROLL.tire : ROLL.body, give: 1 + dot(c, ease(q, c)), sum: 0,
        aim: Math.max(vn < -ROLL.bounceFrom ? -vn * ROLL.bounce : 0, Math.min(1.5, deep * 9)) });
      if (-vn > hit) { hit = -vn; at = [ax, ay, az]; }
    }
    const push = (r, j) => { v = [v[0] + j[0], v[1] + j[1], v[2] + j[2]]; const a = ease(q, cross(r, j)); w = [w[0] + a[0], w[1] + a[1], w[2] + a[2]]; };
    for (let i = 0; i < 5; i++) for (const c of on) {
      let u = cross(w, c.r), vn = dot(v, N) + dot(u, N);
      const sum = Math.max(0, c.sum + (c.aim - vn) / c.give), jn = sum - c.sum;
      push(c.r, N.map((a) => a * jn)); c.sum = sum;
      if (!(jn > 0)) continue;
      u = cross(w, c.r); vn = dot(v, N) + dot(u, N);
      const s = [v[0] + u[0] - vn * N[0], v[1] + u[1] - vn * N[1], v[2] + u[2] - vn * N[2]], sl = Math.hypot(...s);
      if (sl < 1e-6) continue;
      const d = s.map((a) => a / sl), cd = cross(c.r, d), j = Math.min(c.mu * jn, sl / (1 + dot(cd, ease(q, cd))));
      push(c.r, d.map((a) => -a * j));
    }
    touched ||= on.length > 0;
    v[1] = Math.min(v[1], ROLL.riseMost + Math.max(0, gx * v[0] + gz * v[2]));
    const keep = Math.exp(-ROLL.spinDrag * h), m = Math.hypot(...w), cap = Math.min(keep, ROLL.spinMost / Math.max(1e-9, m));
    w = w.map((a) => a * cap);
    px += v[0] * h; pz += v[2] * h; y += v[1] * h;
    const a = Math.hypot(...w) * h;
    if (a > 1e-9) q = unit(mul(about(w.map((c) => c * h / a), a), q));
  }
  y = Math.max(y, clear(q, px, pz, ground, points) - .02);
  const spin = Math.hypot(...w), up = dot(upOf(q), N), planar = Math.hypot(v[0], v[2]);
  const lies = touched && planar < 1.5 && spin < .6 ? b.lies + dt : 0;
  const body = { ...b, q, y, w, vy: v[1], t, lies, hit, at, turned: b.turned + spin * dt };
  const landed = touched && up > ROLL.upright && spin < ROLL.calm && t > .25;
  if (!stay && !landed && up < .985 && touched && (lies >= ROLL.lies || t >= ROLL.most || (t >= ROLL.after && planar < ROLL.slow)))
    body.swing = { t: 0, from: q, high: y - ground(px, pz), heading: noseAfter(q, v, planar) };
  return { body, vx: v[0], vz: v[2], done: landed };
}

/** The height of the center of mass at which the outline just stands clear of the ground. */
function clear(q, x, z, ground, points) {
  let y = -Infinity;
  for (const [ax, ay, az] of points) { const r = turn(q, ax, ay - ROLL.com, az); y = Math.max(y, ground(x + r[0], z + r[2]) - r[1]); }
  return y;
}

/** Where its nose points once it stands: its own bearing, turned toward the way it slides when it is quick (it drives on at once). */
function noseAfter(q, v, planar) {
  const own = bearing(q);
  if (planar < 4) return own;
  const way = Math.atan2(v[0], -v[2]), d = Math.atan2(Math.sin(way - own), Math.cos(way - own));
  return own + d * Math.min(1, planar / 9);
}

/** The body for drawing: its attitude, and the center of mass's height over the car's own y. */
export const shown = (b, carY) => ({ q: b.q, high: b.y - carY });
/** How upright it stands, -1 (on its roof) to 1. */
export const uprightness = (q) => upOf(q)[1];
/** The car's level velocity in its own frame, from the world's. */
export const inFrame = (heading, vx, vz) => { const s = Math.sin(heading), c = Math.cos(heading); return { speed: vx * s - vz * c, lateral: vx * c + vz * s }; };
