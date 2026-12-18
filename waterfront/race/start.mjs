// Race Dax: the "Start race" button (owner, 2026-11-29, item 11: "you should just be able to press
// ... start race at the top right ... and the guy pulls up to the left side of you"). Pure: no
// three.js, no DOM. One press starts the race (no offer card, no second honk); on or near the course
// it starts where the player is, else at the Ferry Building. Dax drives in from behind and pulls up
// level on the player's left (the nearest free side when the left is blocked); then the countdown.
import { COURSE } from './course.mjs';

export const START = Object.freeze({
  /** On the course: this near the route (m), from the start metre to this far short of the finish (m),
   * the nose within this of the course's way (rad, 100 degrees). */
  near: 25, minLeft: 400, heading: 1.75,
  /** Dax's arrival: this far beside the player, centre to centre (m); from this far behind (m), over these seconds. */
  slot: 2.6, back: 20, seconds: 2.5,
  /** The key on the button (H is the horn: a honk at a person must not start a race; R is the crash
   * reset, so it stays the reset). On a gamepad: button 8 (View / Back / Select), free in every mode. */
  key: 'T',
  padButton: 8,
  padName: 'View',
  stake: '$1,000',
});

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/**
 * Where a race started now starts: { where: 'here' | 'ferry', s } (route metre). `car` is the
 * player's car; `finish` the finish metre.
 */
export function startWhere(route, car, finish) {
  const near = route.nearest(car.x, car.z);
  const along = Math.abs(wrap(route.at(near.s).heading - car.heading));
  const ok = near.dist <= START.near && near.s >= COURSE.start && near.s <= finish - START.minLeft && along < START.heading;
  return ok ? { where: 'here', s: near.s } : { where: 'ferry', s: COURSE.start };
}

/** The key named on the button for the device in use ('keys' | 'touch' | 'pad'); none on a touch screen. */
export function startKeyName(device = 'keys') {
  return device === 'touch' ? '' : device === 'pad' ? START.padName : START.key;
}

/**
 * The button: { shown, enabled, label, where, reason }. ctx: { inCar (the player sits in a car, not
 * a streetcar), driving (mode 'driver'), phase (the race reducer's), blocked (raceBlocked(): 'fare',
 * 'foot', 'mode', 'busy' or null), where (startWhere()), device ('keys' | 'touch' | 'pad') }.
 */
export function startButton({ inCar = false, driving = false, phase = 'idle', blocked = null, where = 'here', device = 'keys' } = {}) {
  const shown = inCar && driving && (phase === 'idle' || phase === 'offered');
  if (!shown) return { shown: false, enabled: false, label: '', where, reason: null };
  const key = startKeyName(device), k = key ? ' · ' + key : '';
  if (blocked === 'fare') return { shown: true, enabled: false, label: 'Start race · finish your fare first', where, reason: 'fare' };
  if (blocked) return { shown: true, enabled: false, label: 'Start race' + k, where, reason: blocked };
  const label = where === 'here' ? `Start race${k} · ${START.stake}` : `Start race at the Ferry Building${k}`;
  return { shown: true, enabled: true, label, where, reason: null };
}

/** A car's three contact circles (the sim's car box) at a pose. */
export function carCirclesAt(p, hl = 2.2, hw = 0.95) {
  const fx = Math.sin(p.heading), fz = -Math.cos(p.heading), o = hl - hw;
  return [-o, 0, o].map((a) => ({ x: p.x + fx * a, z: p.z + fz * a, r: hw }));
}

/**
 * Dax's arrival beside the player's car `player` ({ x, z, heading }): the pose level with it on its
 * left, facing the same way, and the straight way in from START.back metres behind. `clear(x, z, r)`:
 * true where a circle of radius r is free of walls, buildings, cars and people (the player's own car
 * is tested here). The left first; if the left or the way in is blocked, the right; then behind in
 * the lane. Returns { side ('left' | 'right' | 'behind'), target, from, seconds } or null.
 */
export function arrivalPlan(player, clear, { slot = START.slot, back = START.back, seconds = START.seconds } = {}) {
  const fx = Math.sin(player.heading), fz = -Math.cos(player.heading), rx = -fz, rz = fx;
  const mine = carCirclesAt(player);
  const free = (p) => carCirclesAt(p).every((c) => clear(c.x, c.z, c.r) && mine.every((m) => Math.hypot(m.x - c.x, m.z - c.z) >= m.r + c.r + 0.25));
  const candidates = [['left', -slot, 0], ['right', slot, 0], ['behind', 0, -(2 * 2.2 + 1.6)]];
  for (const [side, across, along] of candidates) {
    const target = { x: player.x + rx * across + fx * along, z: player.z + rz * across + fz * along, heading: player.heading };
    // (the way in: straight along the player's heading, from `back` metres behind the target)
    const path = [];
    for (let d = back; d >= 0; d -= 1) path.push({ x: target.x - fx * d, z: target.z - fz * d, heading: player.heading });
    if (free(target) && path.every(free)) return { side, target, from: path[0], seconds, back };
  }
  return null;
}

/** Dax's pose `t` seconds into the arrival: eased in (fast, slowing to a stop beside the player). */
export function arrivalAt(plan, t) {
  const u = clamp(t / plan.seconds, 0, 1), e = 1 - (1 - u) * (1 - u);
  const x = plan.from.x + (plan.target.x - plan.from.x) * e, z = plan.from.z + (plan.target.z - plan.from.z) * e;
  const dist = Math.hypot(plan.target.x - plan.from.x, plan.target.z - plan.from.z);
  return { x, z, heading: plan.target.heading, speed: (2 * dist / plan.seconds) * (1 - u), done: u >= 1 };
}
