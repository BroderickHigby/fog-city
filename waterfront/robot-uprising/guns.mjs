// The guns, as data, and what a shot meets. Pure: no three.js, no DOM.
// Only robots are ever a target: a shot has nothing to do with a person, an animal or a car.

/** The look of a shot of light, all in one place (owner, 2026-12-25: tracer rounds, "it just can't be a continuous beam"):
 * light: its color (r g b, over 1 is brighter than white paper); long and wide: m (wide: half of it, the white part); speed: m/s. The time between two shots times the speed is the way from one to the next: keep it over twice `long`. */
const BLUE = Object.freeze([.35, 1.15, 4]);
const LOOKS = Object.freeze({
  rapid: Object.freeze({ light: BLUE, long: 1.6, wide: .026, speed: 95 }),
  heavy: Object.freeze({ light: Object.freeze([.55, 1.3, 5]), long: 3.2, wide: .075, speed: 120 }),
  spread: Object.freeze({ light: BLUE, long: .75, wide: .021, speed: 80 }),
});
/** The kinds of shot of the ray gun (Z or the mouse wheel, on a controller up on the cross). uses: what it takes out of the cell. charge: s the trigger is held before it goes. burn: how much of a robot it sets on fire (0..1). */
const RAY = { id: 'ray', name: 'Ray gun', key: 1, auto: true, ray: true, long: true, cell: 45, cells: 4, reload: 1.5, trickle: 2.4, burst: 12 };
const RAY_SHOTS = Object.freeze([
  Object.freeze({ ...RAY, kind: 'rapid', every: .09, pellets: 1, spread: .008, damage: .8, range: 90, push: 1.1, kick: .42, climb: .004, uses: 1, burn: .34, look: LOOKS.rapid }),
  Object.freeze({ ...RAY, kind: 'heavy', charge: .6, every: .35, pellets: 1, spread: 0, damage: 6, range: 110, push: 9, kick: 1.5, climb: .035, uses: 6, burn: 1, look: LOOKS.heavy }),
  Object.freeze({ ...RAY, kind: 'spread', every: .45, pellets: 8, spread: .065, damage: .65, range: 32, push: 5, kick: .9, climb: .014, uses: 4, burn: .25, look: LOOKS.spread }),
]);
/** key: the number that takes it. every: seconds between shots. auto: fires while held. spread: rad. push: m/s given to the robot. climb: rad the sight goes up with a shot.
 * long: held at the shoulder. ray: drawn as a bolt of light. cell: shots in one energy cell; reload: seconds to change it; cells: how many the battery holds; trickle: shots a second it charges by itself; burst: from so many on it shoots again. The first one is in the hand on getting out of the car. */
export const GUNS = Object.freeze([
  Object.freeze({ ...RAY_SHOTS[0], shots: RAY_SHOTS }),
  Object.freeze({ id: 'shotgun', name: 'Shotgun', key: 2, every: .72, auto: true, pellets: 9, spread: .075, damage: .8, range: 30, push: 5.5, kick: 1, long: true }),
  Object.freeze({ id: 'arc', name: 'Arc gun', key: 3, every: .3, auto: true, pellets: 1, spread: 0, damage: 1.3, range: 34, push: .6, kick: .2, chain: 4, leap: 6.5 }),
  Object.freeze({ id: 'pistol', name: 'Pistol', key: 4, every: .17, auto: true, pellets: 1, spread: .004, damage: 1, range: 90, push: 1.6, kick: .35 }),
]);

/** What a gun shoots now: kind `k` of its shots, or the gun itself. */
export const shotOf = (gun, k = 0) => gun.shots?.[k % gun.shots.length] ?? gun;

/** The charge of a gun that has a battery: a cell of so many shots, and `cells` of them in all. spend() a shot; an empty cell is changed by
 * itself (at: 0..1 through the change, or null). It charges by itself, slowly: with nothing left he shoots in short bursts. fill(): a battery pack. */
export function createCell(gun) {
  const all = gun.cell ? gun.cell * gun.cells : Infinity;
  let left = gun.cell ?? Infinity, store = all - left, t = null;
  if (!gun.cell) store = Infinity;
  return {
    get left() { return left; }, get share() { return gun.cell ? left / gun.cell : 1; }, get at() { return t === null ? null : t / gun.reload; },
    /** All that is left, 0..1. */
    get charge() { return gun.cell ? Math.min(1, (left + store) / all) : 1; },
    ready: () => t === null && left >= 1,
    /** (a shot that takes more than is left takes that) */
    spend(n = 1) { if (gun.cell && (left = Math.max(0, left - n)) < 1) { store += left; left = 0; t = store >= gun.burst ? 0 : null; } },
    change() { if (gun.cell && t === null && left < gun.cell && store >= 1) t = 0; },
    fill() { if (gun.cell) { left = gun.cell; store = all - left; t = null; } },
    step(dt) {
      if (!gun.cell) return;
      if (left + store < all) store = Math.min(all - left, store + gun.trickle * dt);
      if (t === null) { if (left < 1 && store >= gun.burst) t = 0; return; }
      if ((t += dt) >= gun.reload) { t = null; const n = Math.min(gun.cell - left, Math.floor(store)); left += n; store -= n; }
    },
  };
}

export const BODY = Object.freeze({ r: .3, low: .25, high: 1.62 });
const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
export function unit(v) { const l = Math.hypot(v.x, v.y, v.z) || 1; return { x: v.x / l, y: v.y / l, z: v.z / l }; }

/**
 * How a ray (o, unit d) passes a standing robot: along (m) and miss (m, from its middle line), at the ray's nearest
 * point to that line. A robot behind the ray gives null.
 */
export function pass(o, d, robot) {
  // The robot's middle line is vertical, so the nearest point is found on the ground plan and then held to its height.
  const flat = d.x * d.x + d.z * d.z, dx = robot.x - o.x, dz = robot.z - o.z;
  let along = flat > 1e-6 ? (dx * d.x + dz * d.z) / flat : 0;
  if (along <= 0) return null;
  const y = o.y + d.y * along, lo = robot.y + BODY.low, hi = robot.y + BODY.high - (robot.drop ?? 0), at = Math.min(hi, Math.max(lo, y));
  if (at !== y) along = Math.max(0, dot({ x: dx, y: at - o.y, z: dz }, d));
  const p = { x: o.x + d.x * along, y: o.y + d.y * along, z: o.z + d.z * along };
  return { along, miss: Math.hypot(p.x - robot.x, p.y - at, p.z - robot.z), at };
}

/** The robot a sight along (o, d) means: the nearest to its line within `cone` rad (its own width counts). */
export function pickTarget(robots, o, d, { range = 60, cone = .05, clear = () => true } = {}) {
  let best = null;
  for (const r of robots) {
    const p = pass(o, d, r);
    if (!p || p.along > range) continue;
    const off = Math.max(0, p.miss - BODY.r) / Math.max(1, p.along);
    if (off > cone) continue;
    const cost = off * 30 + p.along * .02;
    if (best && cost >= best.cost) continue;
    if (!clear(r)) continue;
    best = { robot: r, cost, ...p };
  }
  return best;
}

/**
 * The robot a driver means: by bearing alone (the camera looks down over the car, so heights say nothing). `yaw` is a
 * compass bearing; within `cone` rad, near ones first.
 */
export function pickBearing(robots, o, yaw, { range = 60, cone = .3, clear = () => true } = {}) {
  let best = null;
  for (const r of robots) {
    const dx = r.x - o.x, dz = r.z - o.z, d = Math.hypot(dx, dz);
    if (d > range || d < .1) continue;
    const turn = Math.atan2(dx, -dz) - yaw, off = Math.max(0, Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))) - Math.atan(BODY.r / d));
    if (off > cone) continue;
    const cost = off / cone * 14 + d;
    if ((best && cost >= best.cost) || !clear(r)) continue;
    best = { robot: r, cost, along: d };
  }
  return best;
}

/** The first robot a bullet from `o` along `d` hits, or null. */
export function firstHit(robots, o, d, range, clear = () => true) {
  let best = null;
  for (const r of robots) {
    const p = pass(o, d, r);
    if (p && p.along <= range && p.miss <= BODY.r && (!best || p.along < best.along) && clear(r)) best = { robot: r, ...p };
  }
  return best;
}

/** `d` turned a little: a = angle round it, k = 0..1 out to `spread` rad. */
export function spreadShot(d, spread, a, k) {
  if (!spread) return d;
  const side = unit(Math.abs(d.y) > .95 ? { x: 1, y: 0, z: 0 } : { x: -d.z, y: 0, z: d.x });
  const up = { x: side.y * d.z - side.z * d.y, y: side.z * d.x - side.x * d.z, z: side.x * d.y - side.y * d.x };
  const s = Math.tan(spread * Math.sqrt(k)), c = Math.cos(a) * s, e = Math.sin(a) * s;
  return unit({ x: d.x + side.x * c + up.x * e, y: d.y + side.y * c + up.y * e, z: d.z + side.z * c + up.z * e });
}

/** The arc gun's jumps (they shake those they reach; only the first is hurt): from the first robot to the nearest not yet struck, up to `count` in all. */
export function arcChain(robots, first, count, leap) {
  const out = [first];
  while (out.length < count) {
    const from = out[out.length - 1];
    let next = null, near = leap;
    for (const r of robots) {
      if (out.includes(r)) continue;
      const d = Math.hypot(r.x - from.x, r.z - from.z);
      if (d < near) { near = d; next = r; }
    }
    if (!next) break;
    out.push(next);
  }
  return out;
}
