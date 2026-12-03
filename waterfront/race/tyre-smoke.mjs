// Race Dax: tyre smoke and wet spray as real drifting cars make them (drive notes 2026-11-29, third
// pass: "too heavy ... too many puffs, circular puffs ... you should still be able to see the car").
// Pure: no three.js, no DOM, no clock; render time only, nothing here feeds the sim.
//
// What real tyre smoke does (photographs and stills of cars drifting, behind and side, day, dusk, wet):
//  - it starts as two thin, dense white streams at the rear tyres' contact patches, just behind them;
//  - it stays low and attached to the road at first, and stays where it was made: the car drives away
//    from it, so it trails back along the path the car came from, never round the car; the tyre throws
//    it back along the car's own axis, which in a drift points to the outside of the turn;
//  - it swells fast in its first half second, then slowly, and thins as it widens (the same smoke over
//    more air); it lasts 1.5 to 3 s; it drifts a little with the wind and rises a little;
//  - it is white to light grey, lit by the sun on one side and by the sky on the other;
//  - the fronts smoke only at full lock in a hard slide;
//  - on a wet road it is mostly spray: thrown back and up off the tyres, lower, thinner and short.
// Density follows the slip angle and the wheel speed.
//
// A particle: { kind, owner, x, z, floor (road height), y (its base above the floor), vx, vz, vy, age,
// life, s0, s1, tau, a0, shape, flip, aspect, dirx, dirz (the trail's way, along the path) }. Its look at
// an age (look()): size (m), alpha, the height of its middle above the floor, its width.

export const TYRE_SMOKE = Object.freeze({
  smoke: Object.freeze({
    rate: 54, // particles a second per rear tyre at full density
    front: .3, // the fronts' share of that, in a hard slide only
    hardSlip: .55, // rad: a hard slide, the fronts smoke too
    behind: .4, // m behind a tyre's contact patch where its stream starts
    life: Object.freeze([1.5, 3]), // s
    s0: Object.freeze([.3, .46]), s1: Object.freeze([3.6, 5.6]), tau: Object.freeze([.35, .6]), // m, m, s: fast early swell
    a0: 1, thin: .25, // alpha at birth; it falls as (s0 / size) ^ thin
    fadeIn: .06, fadeOut: .45, // s; the share of the life over which it fades out
    back: Object.freeze([1.2, 3]), // m/s thrown back off the tyre, along the car's own axis (in a drift: to the outside of the turn)
    carry: .1, // share of the car's own velocity it keeps
    spread: .85, // m/s sideways
    drag: 2.3, rise: .6, riseMost: 1, // 1/s; m/s^2 and m/s up
    wind: Object.freeze([.3, .12]), // m/s, world x and z
    aspect: Object.freeze([1.15, 1.6]), // width over height: smoke low on the road spreads wide
    // (the wheels spin far faster than the road in a drift: from 14 m/s up a held slide smokes in full)
    slip: Object.freeze([.07, .42]), speed: Object.freeze([5, 14]), // the density's two ramps (rad, m/s)
    wetCut: .8, // on a wet road the smoke keeps 1 - wetCut * wet of its density: spray takes over
  }),
  spray: Object.freeze({
    rate: 26, wet: .25, speed: 11, // per tyre at full; the road's water film from which it starts; m/s
    life: Object.freeze([.5, 1.05]), s0: Object.freeze([.28, .4]), s1: Object.freeze([1.3, 2.1]), tau: Object.freeze([.18, .3]),
    a0: .3, thin: .5, fadeIn: .04, fadeOut: .55,
    throwBack: .2, up: Object.freeze([1, 2]), out: Object.freeze([.4, 1.2]), outDrift: Object.freeze([1.8, 3.2]), gravity: 5.5, drag: 1.7,
    aspect: Object.freeze([1.6, 2.3]),
  }),
  /** At most this many particles alive: the player's, Dax's, each of the others. */
  caps: Object.freeze({ player: 300, dax: 220, other: 40 }),
  shapes: 4,
});

// (the wheels, metres from the car's centre: rear and front axle, half track)
export const WHEELS = Object.freeze({ rear: 1.33, front: 1.3, track: .78 });

const ramp = (a, b, x) => Math.min(1, Math.max(0, (x - a) / (b - a)));
const smooth = (a, b, x) => { const t = ramp(a, b, x); return t * t * (3 - 2 * t); };
const between = ([a, b], r) => a + (b - a) * r;

export function createSmoke(seed = 11) {
  return { list: [], rng: seed >>> 0 || 11, debt: new Map(), last: new Map() };
}
const rand = (sim) => { sim.rng = (Math.imul(sim.rng, 1664525) + 1013904223) >>> 0; return sim.rng / 4294967296; };

/** How dense a car's tyre smoke is (0..1): its slip angle and its wheel speed. */
export function smokeDensity(car, { loose = false } = {}) {
  const S = TYRE_SMOKE.smoke, v = Math.hypot(car.speed ?? 0, car.lateral ?? 0);
  const slip = Math.atan2(Math.abs(car.lateral ?? 0), Math.max(1, Math.abs(car.speed ?? 0)));
  // (a spin smokes at any slip; a drift by its angle)
  return (loose ? Math.max(.6, ramp(S.slip[0], S.slip[1], slip)) : ramp(S.slip[0], S.slip[1], slip)) * ramp(S.speed[0], S.speed[1], v);
}

function count(sim, key, rate, dt) {
  const d = (sim.debt.get(key) ?? 0) + rate * dt, n = Math.floor(d);
  sim.debt.set(key, d - n);
  return n;
}
function alive(sim, owner) { let n = 0; for (const p of sim.list) if (p.owner === owner) n++; return n; }
function capOf(owner) { const C = TYRE_SMOKE.caps; return owner === 'player' ? C.player : owner === 'dax' ? C.dax : C.other; }
function push(sim, p) {
  // (over its cap a car's oldest particle goes first)
  if (alive(sim, p.owner) >= capOf(p.owner)) { const i = sim.list.findIndex((q) => q.owner === p.owner); if (i >= 0) sim.list.splice(i, 1); }
  sim.list.push(p);
}

/**
 * One drawn frame of a car's tyres: smoke while it drifts or spins (`smoking`), spray on a wet road.
 * car: { x, y, z, heading, speed, lateral }; opts: { smoking, loose, wet (0..1), ground(x, z), dt }.
 * New particles are laid along the way each tyre came since the last frame, so a stream has no gaps.
 */
export function emitTyres(sim, key, car, { smoking = false, loose = false, wet = 0, ground = null, puddleAt = null, dt = 1 / 60 } = {}) {
  if (car.grounded === false) { stopTyres(sim, key); return; }
  const S = TYRE_SMOKE.smoke, W = TYRE_SMOKE.spray;
  const fx = Math.sin(car.heading), fz = -Math.cos(car.heading), rx = -fz, rz = fx;
  const vx = fx * (car.speed ?? 0) + rx * (car.lateral ?? 0), vz = fz * (car.speed ?? 0) + rz * (car.lateral ?? 0), v = Math.hypot(vx, vz);
  // (the trail's way: back along the path the car came by)
  const dirx = v > .5 ? -vx / v : -fx, dirz = v > .5 ? -vz / v : -fz;
  const dens = smoking ? smokeDensity(car, { loose }) * (1 - S.wetCut * Math.min(1, wet)) : 0;
  const slip = Math.atan2(Math.abs(car.lateral ?? 0), Math.max(1, Math.abs(car.speed ?? 0)));
  const tyres = [[-WHEELS.rear, -WHEELS.track, 1], [-WHEELS.rear, WHEELS.track, 1]];
  if (smoking && slip > S.hardSlip) tyres.push([WHEELS.front, -WHEELS.track, S.front], [WHEELS.front, WHEELS.track, S.front]);
  const last = sim.last.get(key);
  sim.last.set(key, { x: car.x, z: car.z });
  const floorAt = (x, z) => (ground ? ground(x, z) : car.y ?? 0);
  tyres.forEach(([along, side, share], k) => {
    const cx = car.x + fx * along - fz * side, cz = car.z + fz * along + fx * side;
    // the smoke: a stream from just behind the tyre
    const n = dens > 0 ? count(sim, key + ':s' + k, S.rate * share * dens, dt) : 0;
    for (let i = 0; i < n; i++) {
      // (spread along the way the car came this frame)
      const back = last ? (i + rand(sim)) / Math.max(1, n) : 0;
      const ox = last ? (last.x - car.x) * back : 0, oz = last ? (last.z - car.z) * back : 0;
      const x = cx + ox + dirx * S.behind + (rand(sim) - .5) * .15, z = cz + oz + dirz * S.behind + (rand(sim) - .5) * .15;
      const throwBack = between(S.back, rand(sim)) * (.5 + .5 * dens), sideways = (rand(sim) - .5) * 2 * S.spread;
      push(sim, { kind: 'smoke', owner: key, x, z, floor: floorAt(x, z), y: 0,
        vx: vx * S.carry - fx * throwBack + rx * sideways, vz: vz * S.carry - fz * throwBack + rz * sideways, vy: 0,
        age: back * dt, life: between(S.life, rand(sim)) * (.75 + .25 * dens), s0: between(S.s0, rand(sim)), s1: between(S.s1, rand(sim)) * (.7 + .3 * Math.sqrt(dens)),
        tau: between(S.tau, rand(sim)), a0: S.a0 * Math.pow(dens, .4), shape: Math.floor(rand(sim) * TYRE_SMOKE.shapes), flip: rand(sim) < .5,
        aspect: between(S.aspect, rand(sim)), dirx, dirz });
    }
    // the spray: off every tyre at speed on a wet road, wider off the rears in a drift
    if (wet < W.wet || v < W.speed || share < 1 && !smoking) return;
    const pool = puddleAt ? puddleAt(cx, cz, car.y) : 1;
    if (pool <= 0) return;
    const m = count(sim, key + ':w' + k, W.rate * pool * Math.min(1.4, (v - W.speed) / 14 + .35) * Math.min(1, wet / .6) * (smoking ? 1.6 : 1) * share, dt);
    for (let i = 0; i < m; i++) {
      const back = last ? (i + rand(sim)) / Math.max(1, m) : 0;
      const x = cx + (last ? (last.x - car.x) * back : 0) + dirx * .25, z = cz + (last ? (last.z - car.z) * back : 0) + dirz * .25;
      const out = between(smoking ? W.outDrift : W.out, rand(sim)) * Math.sign(side);
      push(sim, { kind: 'spray', owner: key, x, z, floor: floorAt(x, z), y: .05,
        vx: vx * W.throwBack + rx * out, vz: vz * W.throwBack + rz * out, vy: between(W.up, rand(sim)),
        age: back * dt, life: between(W.life, rand(sim)), s0: between(W.s0, rand(sim)), s1: between(W.s1, rand(sim)), tau: between(W.tau, rand(sim)),
        a0: W.a0 * Math.min(1, wet / .6), shape: Math.floor(rand(sim) * TYRE_SMOKE.shapes), flip: rand(sim) < .5, aspect: between(W.aspect, rand(sim)), dirx, dirz });
    }
  });
}

/** A car that stops smoking: its streams start afresh next time (no particles laid across the gap). */
export function stopTyres(sim, key) { sim.last.delete(key); }

/** Age and move every particle by dt; the dead go. */
export function stepSmoke(sim, dt) {
  const S = TYRE_SMOKE.smoke, W = TYRE_SMOKE.spray;
  for (let i = sim.list.length - 1; i >= 0; i--) {
    const p = sim.list[i];
    p.age += dt;
    if (p.age >= p.life) { sim.list.splice(i, 1); continue; }
    const spray = p.kind === 'spray', drag = Math.exp(-(spray ? W.drag : S.drag) * dt);
    p.vx = p.vx * drag + (spray ? 0 : S.wind[0] * (1 - drag)); p.vz = p.vz * drag + (spray ? 0 : S.wind[1] * (1 - drag));
    p.x += p.vx * dt; p.z += p.vz * dt;
    if (spray) { p.vy -= W.gravity * dt; p.y = Math.max(0, p.y + p.vy * dt); }
    else { p.vy = Math.min(S.riseMost, p.vy + S.rise * dt * smooth(.3, 1, p.age)); p.y += p.vy * dt; }
  }
}

/**
 * A particle's look now: size (m, its height on screen), width (m), alpha (0..1) and mid (the height of
 * its middle above the road: low and on the road while young).
 */
export function look(p) {
  const K = p.kind === 'spray' ? TYRE_SMOKE.spray : TYRE_SMOKE.smoke;
  const size = p.s0 + (p.s1 - p.s0) * (1 - Math.exp(-p.age / p.tau));
  const k = p.age / p.life;
  const fade = smooth(0, K.fadeIn, p.age) * (1 - smooth(1 - K.fadeOut, 1, k));
  const alpha = p.a0 * Math.pow(p.s0 / size, K.thin) * fade;
  // (its foot on the road: the middle of a young stream sits a third of its height up)
  return { size, width: size * p.aspect, alpha, mid: p.y + size * .36 };
}
