// The guns, as data, and what a shot meets. Pure: no three.js, no DOM.
// Only robots are ever a target: a shot has nothing to do with a person, an animal or a car.

/** The look of a shot of light (ray-effects.js draws it), all in one place (owner, 2026-12-25: tracer rounds, "it just can't be a continuous beam"):
 * light: its color where the gun gathers it; flight: s from the gun to the hit, whatever the way (under half of the time between two shots: there is clear air between them); size: 1 for a fast round. */
const BLUE = Object.freeze([.35, 1.15, 4]);
const LOOKS = Object.freeze({
  rapid: Object.freeze({ light: BLUE, flight: 1 / 12, size: 1 }),
  heavy: Object.freeze({ light: Object.freeze([.55, 1.3, 5]), flight: 1 / 10, size: 2.4 }),
  spread: Object.freeze({ light: BLUE, flight: 1 / 12, size: .55 }),
});
/** Limited ammo (owner, 2026-12-29: "I should have a limited amount of ammo as well", issue 821): every gun has a magazine (cell: shots in it)
 * and `cells` magazines in all, the one in the gun counted. Nothing charges by itself: the blue packs (packs.mjs) fill every gun. */
export const AMMO = Object.freeze({
  pistol: Object.freeze({ cell: 12, cells: 4 }),   // 12 / 36
  shotgun: Object.freeze({ cell: 6, cells: 4 }),   // 6 / 18
  ray: Object.freeze({ cell: 18, cells: 5 }),      // 18 / 72
});
/** The kinds of shot of the ray gun (Z or the mouse wheel, on a controller up on the cross). uses: what it takes out of the cell. charge: s the trigger is held before it goes. burn: how much of a robot it sets on fire (0..1). */
const RAY = { id: 'ray', name: 'Ray gun', key: 3, auto: true, ray: true, long: true, ...AMMO.ray, reload: 1.4, empty: .35 };
const RAY_SHOTS = Object.freeze([
  Object.freeze({ ...RAY, kind: 'rapid', every: 1 / 6, pellets: 1, spread: 0, damage: .8, range: 90, push: .92, kick: .55, climb: .004, uses: 1, burn: .5, look: LOOKS.rapid }),
  Object.freeze({ ...RAY, kind: 'heavy', charge: .6, every: .35, pellets: 1, spread: 0, damage: 6, range: 110, push: 9, kick: 1.5, climb: .035, uses: 6, burn: 1, look: LOOKS.heavy }),
  Object.freeze({ ...RAY, kind: 'spread', every: .45, pellets: 8, spread: .065, damage: .65, range: 32, push: 5, kick: .9, climb: .014, uses: 4, burn: .25, look: LOOKS.spread }),
]);
/** key: the number that takes it. every: seconds between shots. auto: fires while held. spread: rad. push: m/s given to the robot. climb: rad the sight goes up with a shot.
 * long: held at the shoulder. ray: drawn as a bolt of light. cell: shots in one magazine (the ray gun's energy cell); reload: seconds to change it; empty: s until he does it by himself once it is empty; cells: how many magazines in all (AMMO). The first one is in the hand on getting out of the car. */
export const GUNS = Object.freeze([
  Object.freeze({ ...RAY_SHOTS[0], shots: RAY_SHOTS }),
  Object.freeze({ id: 'shotgun', name: 'Shotgun', key: 2, every: .72, auto: true, pellets: 9, spread: .075, damage: .8, range: 30, push: 5.5, kick: 1, long: true, ...AMMO.shotgun, reload: 1.6, empty: .4 }),
  Object.freeze({ id: 'pistol', name: 'Pistol', key: 1, every: .17, auto: true, pellets: 1, spread: .004, damage: 1, range: 90, push: 1.6, kick: .35, ...AMMO.pistol, reload: 1.2, empty: .3 }),
]);

/** What a gun shoots now: kind `k` of its shots, or the gun itself. */
export const shotOf = (gun, k = 0) => gun.shots?.[k % gun.shots.length] ?? gun;

/** The ammo of a gun: a magazine of `cell` shots, and `cells` of them in all. spend() a shot; an empty magazine is changed by
 * itself from the spare (at: 0..1 through the change, or null). Nothing comes back by itself: fill() is a pack (or a new start). */
export function createCell(gun) {
  const all = gun.cell ? gun.cell * gun.cells : Infinity;
  let left = gun.cell ?? Infinity, store = all - left, t = null, out = 0, changes = 0;
  return {
    get left() { return left; }, get share() { return gun.cell ? left / gun.cell : 1; }, get at() { return t === null ? null : t / gun.reload; },
    /** Whole shots in the spare magazines. */
    get spare() { return gun.cell ? Math.floor(store) : Infinity; },
    /** All that is left, 0..1. */
    get charge() { return gun.cell ? Math.min(1, (left + store) / all) : 1; },
    /** Nothing in the magazine and nothing spare. */
    get dry() { return Boolean(gun.cell) && left < 1 && store < 1; },
    /** How many magazines went in, to the end. */
    get changes() { return changes; },
    ready: () => t === null && left >= 1,
    /** (a shot that takes more than is left takes that) */
    spend(n = 1) { if (gun.cell && (left = Math.max(0, left - n)) < 1) { store += left; left = 0; out = 0; } },
    change() { if (gun.cell && t === null && left < gun.cell && store >= 1) t = 0; },
    fill() { if (gun.cell) { left = gun.cell; store = all - left; t = null; } },
    step(dt) {
      if (!gun.cell) return;
      if (t === null) { if (left < 1 && (out += dt) >= gun.empty && store >= 1) t = 0; return; }
      if ((t += dt) >= gun.reload) { t = null; changes++; const n = Math.min(gun.cell - left, Math.floor(store)); left += n; store -= n; }
    },
  };
}

/** Watches the gun in his hand: look(gun, its cell) says 'starts' when a magazine goes in now and 'done' when it is in. Neither when he takes another gun in the
 * middle of it, or when a pack fills the gun. */
export function createDrumWatch() {
  let of = null, before = 0;
  return (gun, cell) => {
    if (of !== gun) of = null;
    if (!gun?.cell) return null;
    if (cell.at !== null) { if (of) return null; of = gun; before = cell.changes; return 'starts'; }
    if (!of) return null;
    of = null; return cell.changes > before ? 'done' : null;
  };
}

/** What the count beside the sight says for a gun's ammo: {big, small, look}. look: 'empty' (nothing at all), 'reload' (a magazine goes in),
 * 'low' (a quarter or less in it) or ''. */
export function ammoLine(gun, cell) {
  if (!gun?.cell) return null;
  if (cell.dry) return { big: 'EMPTY', small: 'find a blue pack', look: 'empty' };
  if (cell.at !== null) return { big: 'RELOAD', small: `${cell.spare}`, look: 'reload' };
  const left = Math.floor(cell.left);
  return { big: String(left), small: `/ ${cell.spare}`, look: left <= gun.cell / 4 ? 'low' : '' };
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
