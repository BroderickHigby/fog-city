// A giant light ball in the street: it flies, bounces and rolls on the real ground, a car punts it, the curbs keep it on the road,
// it jumps over the traffic like over hurdles, and it stops a step short of people. The loose unicorn (kinds/unicorn.mjs) and the
// beach balls (kinds/hillballs.mjs) go by these rules. Pure: numbers in, numbers out; no three.js, no clock, no Math.random.
//
// The numbers come from some 600 simulated drives on real streets, neat and clumsy players, 30 to 75 mph (2026-12-24): a ball that
// is only physics is hit once and is gone; one that lets itself be caught is hit 11 to 29 times a minute, uphill and downhill.
//
//   const b = makeBall({ x, y, z, r });             its middle; b.vx, b.vy, b.vz (m/s); b.q its turn [x, y, z, w]
//   const on = follow(route);  on.look(x, z)        where a thing is on a road: on.s (m along), on.u (m to the right), on.fx, on.fz
//   moveBall(b, dt, ground)                         one tick of flight, bounce, roll
//   rails(b, on, half)                              the curbs, `half` m from the middle of the road
//   punt(b, car, t)                                 the player's car hits it: how fast (m/s), or 0
//   leap(b, x, y, z, seconds, high)                 off to a place, in a high bow
//   downBy(b, seconds, high)                        it is about to be met: it falls faster, so that the car does not pass under it
//   hurdle(b, vehicles)                             a car of the traffic is in its way: up it goes (true)
//   keepOff(b, people)                              nobody is ever touched
//   turnBall(b, dt), face(b, heading, k)            it tumbles as it rolls; it rights itself and looks that way
//   boing(n)                                        the sound of the n-th hit, a note higher each time
import { CAR } from '../../src/sim/car.ts';
import { cue, noteAt } from './sounds.mjs';

export const BALL = Object.freeze({
  r: 1.5, kg: 40, gravity: 9.81,
  bounce: 0.62, rollsUnder: 1.2, upMost: 9, // share of the speed a bounce keeps; slower than this (m/s) it rolls; never thrown up faster
  wall: 0.7, curb: 0.5, // shares a wall and a curb give back
  drag: 0.012, roll: 0.02, most: 56, // 1/m (slows as v2); share of g; m/s (a car at 90 mph must not leave it standing)
  step: 0.9, lookS: 0.14, // it keeps so far from a person (m), and that much more for its speed (s)
  jump: 6.6, jumpS: 0.32, // over a car of the traffic: up so fast (m/s), so long before they would touch (s)
});
export const PUNT = Object.freeze({
  share: 1.1, plus: 7, most: 54, // it leaves at share x the car's speed + plus (m/s)
  up: 4.2, upShare: 0.09, // and goes up at up + upShare x the car's speed
  aim: 0.6, // turned up to so much (rad, 34 degrees) by where on the bumper it was met
  hood: 0.95, // the height of the hood where they meet (m)
  least: 3, again: 0.25, // a car slower than this only holds it off (m/s); one blow, one boing (s)
});
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export function makeBall({ x, y, z, r = BALL.r, ...more }) {
  return { x, y, z, r, vx: 0, vy: 0, vz: 0, wx: 0, wy: 0, wz: 0, q: [0, 0, 0, 1], floor: y - r, air: false, g: BALL.gravity, spring: 0, landed: 0, free: 0, hits: 0, hitAt: -9, ...more };
}

/** Where things are on a route, found from where they were a moment ago (no search, no garbage). */
export function follow(route) {
  const { xs, zs, cum } = route.path, last = xs.length - 2;
  let i = -1;
  const on = { route, s: 0, u: 0, off: 0, fx: 0, fz: -1,
    look(x, z) {
      let best = Infinity, from = i < 0 ? 0 : Math.max(0, i - 3), to = i < 0 ? last : Math.min(last, i + 3);
      for (;;) {
        for (let k = from; k <= to; k++) {
          const ex = xs[k + 1] - xs[k], ez = zs[k + 1] - zs[k], l = Math.hypot(ex, ez) || 1e-6, fx = ex / l, fz = ez / l;
          const a = clamp((x - xs[k]) * fx + (z - zs[k]) * fz, 0, l), dx = x - xs[k] - fx * a, dz = z - zs[k] - fz * a, d = dx * dx + dz * dz;
          if (d < best) { best = d; i = k; on.s = cum[k] + a; on.fx = fx; on.fz = fz; on.u = dz * fx - dx * fz; }
        }
        if (best < 900 || (from === 0 && to === last)) break; // (30 m off: it was put elsewhere)
        from = 0; to = last;
      }
      on.off = Math.sqrt(best);
      return on;
    } };
  return on;
}

/**
 * One tick. In a leap (b.free > 0, seconds left of it) nothing slows it. `spring`: a ball that never comes to rest, it goes up at
 * least so fast each time it lands. b.landed: how hard it landed in this tick (m/s), else 0.
 */
export function moveBall(b, dt, ground, P = BALL) {
  const n = Math.hypot(b.vx, b.vy, b.vz) * dt > b.r * 0.35 ? 2 : 1, h = dt / n, e = 0.8;
  b.landed = 0;
  for (let k = 0; k < n; k++) {
    const y0 = ground(b.x, b.z);
    b.floor = y0;
    b.vy -= b.g * h;
    if (b.y - y0 - b.r < 0.6) { // (near the ground: its slope counts)
      const gx = (ground(b.x + e, b.z) - y0) / e, gz = (ground(b.x, b.z + e) - y0) / e, ny = 1 / Math.hypot(gx, 1, gz), nx = -gx * ny, nz = -gz * ny, gap = (b.y - y0) * ny - b.r;
      if (gap <= 0.02) {
        const vn = b.vx * nx + b.vy * ny + b.vz * nz;
        if (vn < 0) {
          const back = vn < -P.rollsUnder ? 1 + P.bounce : 1;
          b.vx -= back * vn * nx; b.vy -= back * vn * ny; b.vz -= back * vn * nz;
          if (back > 1) { b.landed = Math.max(b.landed, -vn); if (b.vy > P.upMost) b.vy = P.upMost; }
          if (b.spring && b.vy < b.spring) { b.vy = b.spring; b.landed = Math.max(b.landed, b.spring * 0.8); }
          // (a rolling ball keeps 5/7 of the pull of the slope)
          const pull = b.g * ny * h * 2 / 7;
          b.vx -= pull * nx; b.vz -= pull * nz;
          const v = Math.hypot(b.vx, b.vz);
          if (v > 0.01) { const s = Math.min(v, P.roll * b.g * h) / v; b.vx -= b.vx * s; b.vz -= b.vz * s; }
        }
        if (gap < 0) { b.x -= gap * nx; b.y -= gap * ny; b.z -= gap * nz; }
        b.air = false;
      } else b.air = gap > 0.3;
    } else b.air = true;
    if (b.free > 0) { b.free -= h; if (b.free <= 0) { b.free = 0; b.g = P.gravity; } } else {
      const v = Math.hypot(b.vx, b.vy, b.vz);
      if (v > 0.01) { const s = 1 - Math.min(1, P.drag * v * h); b.vx *= s; b.vy *= s; b.vz *= s; }
      if (v > P.most) { const s = P.most / v; b.vx *= s; b.vy *= s; b.vz *= s; }
    }
    b.x += b.vx * h; b.y += b.vy * h; b.z += b.vz * h;
  }
}
/** The curbs are rails: a ball that goes out over one comes back with half of it. `on`: where it is on the road (follow). */
export function rails(b, on, half, P = BALL) {
  const vu = b.vz * on.fx - b.vx * on.fz, out = half - b.r * 0.6;
  if (Math.abs(on.u) <= out || vu * on.u <= 0) return false;
  const k = (1 + P.curb) * vu;
  b.vx += on.fz * k; b.vz -= on.fx * k;
  return true;
}
/** A wall: back it goes, where it came from (`blocked(x, z, r)`; `on`: the road it belongs to). */
export function walls(b, on, blocked, P = BALL) {
  if (!blocked(b.x, b.z, b.r * 0.7)) return false;
  // (toward the middle of the road, with what the wall gives back)
  const side = Math.sign(on.u) || 1, vu = b.vz * on.fx - b.vx * on.fz, to = -side * Math.max(1.5, Math.abs(vu) * P.wall) - vu;
  b.vx -= on.fz * to; b.vz += on.fx * to;
  b.x += on.fz * side * 0.1; b.z -= on.fx * side * 0.1;
  return true;
}

/** The player's car meets it: ahead and up it goes, always. Returns how fast the car was (m/s), 0 when it was not struck. */
export function punt(b, car, t, P = PUNT) {
  const fx = Math.sin(car.heading), fz = -Math.cos(car.heading), rx = -fz, rz = fx;
  const dx = b.x - car.x, dz = b.z - car.z, along = dx * fx + dz * fz, across = dx * rx + dz * rz;
  if (Math.abs(along) > CAR.halfLength + b.r || Math.abs(across) > CAR.halfWidth + b.r) return 0;
  const up = b.y - car.y, na = along - clamp(along, -CAR.halfLength, CAR.halfLength), nc = across - clamp(across, -CAR.halfWidth, CAR.halfWidth), nu = up - clamp(up, 0.2, P.hood), d = Math.hypot(na, nc, nu);
  if (d >= b.r) return 0;
  const k = b.r - d + 0.02;
  if (d > 1e-6) { b.x += (fx * na + rx * nc) / d * k; b.z += (fz * na + rz * nc) / d * k; b.y += nu / d * k; } else b.y += k;
  const v = car.speed;
  if (v < P.least || t - b.hitAt < P.again) return 0;
  const side = clamp(across / (CAR.halfWidth + b.r * 0.5), -1, 1) * P.aim, s = Math.sin(side), c = Math.cos(side), out = Math.min(P.most, v * P.share + P.plus);
  b.vx = (fx * c + rx * s) * out; b.vz = (fz * c + rz * s) * out; b.vy = P.up + P.upShare * v;
  b.free = 0; b.g = BALL.gravity; b.air = true;
  b.hits++; b.hitAt = t;
  return v;
}
/** Off to (x, y, z) in `seconds`; `high`: so far over the straight line in the middle of it (m; none: as high as things fall). */
export function leap(b, x, y, z, seconds, high = 0) {
  b.g = high ? 8 * high / seconds ** 2 : BALL.gravity;
  b.vx = (x - b.x) / seconds; b.vz = (z - b.z) / seconds; b.vy = (y - b.y + 0.5 * b.g * seconds * seconds) / seconds;
  b.free = seconds; b.air = true;
}
/** The car will be there in `seconds`: a ball that would still be higher than `high` (m over the road) then falls faster. */
export function downBy(b, seconds, high = 0.5, P = BALL) {
  if (b.free > 0) return;
  const h = b.y - b.r - b.floor;
  b.g = seconds > 0.04 && seconds < 1.4 && h > 0.05 ? clamp(2 * (h + b.vy * seconds - high) / (seconds * seconds), P.gravity, 60) : P.gravity;
}
/** Seen from the ball: is a car of the traffic about to touch it, or just under it? Then it jumps, off the road or off its roof. */
export function hurdle(b, vehicles, P = BALL) {
  if (b.vy > 2.5 || b.free > 0) return false;
  for (let i = 0; i < vehicles.length; i++) {
    const v = vehicles[i], c = v.state, dx = c.x - b.x, dz = c.z - b.z;
    if (dx > 16 || dx < -16 || dz > 16 || dz < -16 || v.taken || v.gone) continue;
    const top = c.y + (v.model?.heightM ?? 1.6);
    if (b.y - b.r > top + 0.25) continue;
    const fx = Math.sin(c.heading), fz = -Math.cos(c.heading), px = dx + (fx * c.speed - b.vx) * P.jumpS, pz = dz + (fz * c.speed - b.vz) * P.jumpS;
    const hl = (v.model?.lengthM ?? 4.6) / 2 + b.r * 0.8, hw = (v.model?.bodyWidthM ?? 1.9) / 2 + b.r * 0.8, meets = (x, z) => Math.abs(x * fx + z * fz) < hl && Math.abs(z * fx - x * fz) < hw;
    if (!meets(px, pz) && !meets(dx, dz)) continue;
    b.vy = P.jump + Math.max(0, top - c.y - 1.6) * 1.5; b.air = true;
    return true;
  }
  return false;
}
/** It stops a step short of anyone, wherever it is going: what of its way leads toward them is taken out. */
export function keepOff(b, people, P = BALL) {
  let near = false;
  for (let i = 0; i < people.length; i++) {
    const p = people[i], dx = p.x - b.x, dz = p.z - b.z, d = Math.hypot(dx, dz) || 1e-6, nx = dx / d, nz = dz / d, room = d - (p.r ?? 0.35) - b.r - P.step, toward = b.vx * nx + b.vz * nz;
    if (toward > 0 && room < toward * P.lookS) { b.vx -= toward * nx; b.vz -= toward * nz; near = true; }
    if (room < 0) { b.x += nx * room; b.z += nz * room; near = true; }
  }
  return near;
}

/** It turns as it goes: on the road as a ball rolls, in the air as it was thrown. */
export function turnBall(b, dt) {
  if (!b.air) { const k = Math.min(1, dt * 9), r = b.r; b.wx += (b.vz / r - b.wx) * k; b.wz += (-b.vx / r - b.wz) * k; b.wy -= b.wy * k; }
  const q = b.q, h = dt / 2, [x, y, z, w] = q, { wx, wy, wz } = b;
  q[0] = x + h * (wx * w + wy * z - wz * y); q[1] = y + h * (wy * w + wz * x - wx * z); q[2] = z + h * (wz * w + wx * y - wy * x); q[3] = w - h * (wx * x + wy * y + wz * z);
  unit(q);
}
/** Upright, and looking to `heading`: `k` (0 to 1) of the way there in this tick. */
export function face(b, heading, k) {
  const q = b.q, y = Math.sin(-heading / 2), w = Math.cos(heading / 2), s = q[1] * y + q[3] * w < 0 ? -1 : 1;
  q[0] -= q[0] * k; q[1] += (y * s - q[1]) * k; q[2] -= q[2] * k; q[3] += (w * s - q[3]) * k;
  b.wx = b.wy = b.wz = 0;
  unit(q);
}
function unit(q) { const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1; q[0] /= l; q[1] /= l; q[2] /= l; q[3] /= l; }

const boings = new Map();
/** The n-th boing of a run: the skin gives, snaps back, and trembles; each a step of the scale higher, then round and round the top. */
export function boing(n) {
  const k = n < 9 ? n : 6 + (n % 3);
  if (!boings.has(k)) {
    const f = noteAt(k) / 4;
    boings.set(k, cue('boing' + k, 0.3, [
      { wave: 'sine', hz: f * 0.6, glide: [f * 1.6, 0.1], attack: 0.003, hold: 0.06, release: 0.12 },
      { wave: 'triangle', hz: f * 2.4, glide: [f * 1.5, 0.09], gain: 0.5, at: 0.09, hold: 0.03, release: 0.1 },
      { wave: 'triangle', hz: f * 1.6, glide: [f * 2.2, 0.08], gain: 0.4, at: 0.19, hold: 0.02, release: 0.1 },
      { wave: 'triangle', hz: f * 2.1, glide: [f * 1.7, 0.08], gain: 0.25, at: 0.28, hold: 0.02, release: 0.16 },
      { wave: 'noise', hz: 1400, gain: 0.5, attack: 0.001, release: 0.05, filter: { type: 'bandpass', hz: 1400, q: 0.8 } },
    ]));
  }
  return boings.get(k);
}
/** A soft one, for a ball that only bounces along. */
export const THUD = cue('thud', 0.12, [{ wave: 'sine', hz: 150, glide: [240, 0.07], attack: 0.003, hold: 0.02, release: 0.1 }]);
/** The skin bursts: a bang with a bit of air after it. */
export const POP = cue('pop', 0.3, [
  { wave: 'noise', hz: 2600, attack: 0.001, release: 0.09, filter: { type: 'lowpass', hz: 5200, to: 900 } },
  { wave: 'sine', hz: 300, glide: [70, 0.1], gain: 0.8, attack: 0.001, release: 0.14 },
  { wave: 'noise', hz: 3200, gain: 0.25, at: 0.05, release: 0.3, filter: { type: 'highpass', hz: 3000 } },
]);
