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
    front: .15, // the fronts' share of that, in a hard slide only (.3 drew two more ropes from above: smoke-2)
    hardSlip: .55, // rad: a hard slide, the fronts smoke too
    behind: .4, // m behind a tyre's contact patch where its stream starts
    life: Object.freeze([3, 5]), // s (trailer smoke pass, 2026-12-01: it hangs 3 to 5 s after the car)
    // (smoke-2, trailer verdict 1: from above the first 0.5 s were four thin ropes with beads: a puff is born bigger and swells
    // faster, so the two rear streams join in about 0.3 s; s0 .3..5 -> .55..8, tau .45..8 -> .22..45)
    s0: Object.freeze([.55, .8]), s1: Object.freeze([2.6, 4]), tau: Object.freeze([.22, .45]), // m, m, s: fast early swell
    // (thick near the tyre for the first half second, then thin with holes: a white wall hid the colonnade with thin .3)
    // (a puff spreads its smoke over more air: by its size it keeps (max(s0, dense) / size) ^ thin of its birth alpha. Spawned
    // by distance, 20 to 40 puffs lie over each other along a trail seen from the side: thin 2 keeps that a veil, not a wall)
    a0: .66, thin: 2, dense: 1.4, // alpha at birth; whole until it is `dense` m wide
    // (holes: each puff keeps `holes` of that alpha after its first half second, by a slow noise along the tyre's path (one
    // value each `holeEvery` m, so neighbours share it: real gaps) and its own share `holeOwn`)
    holes: Object.freeze([.2, 1]), holeEvery: 3.5, holeOwn: Object.freeze([.7, 1]),
    fadeIn: .04, fadeOut: .6, // s (2 to 3 frames); the share of the life over which it fades out (a long fade, no pop)
    // (drift-takes-1, trailer verdict 2 note 1: the newest puffs at a rear tyre stacked into a solid white dome under the car,
    // low camera. A puff is born at `youngFrom` of its alpha and comes to all of it over its first `young` s; after that the
    // smoke is the smoke test 2 smoke, unchanged)
    youngFrom: .45, young: .2,
    // (spawned by distance: one puff each `spacing` m a sliding tyre travels, so a fast car leaves no row of balls)
    spacing: .3, up: Object.freeze([.6, 1.3]), // m; m/s thrown up off the contact patch (lost in about half a second)
    curl: Object.freeze([.25, .6]), // rad/s each puff turns, either way, slowing as it hangs
    back: Object.freeze([1.2, 3]), // m/s thrown back off the tyre, along the car's own axis (in a drift: to the outside of the turn)
    carry: .1, // share of the car's own velocity it keeps
    spread: .9, // m/s sideways (.6: the two streams stayed apart from above)
    drag: 2.3, rise: .5, riseMost: .6, // 1/s; m/s^2 and m/s up (it rises 0.3 to 0.8 m/s once it hangs)
    // (smoke-2, trailer verdict 1: "a slab about 2 m high with a flat top and a flat bottom": every puff rose alike. Now each
    // puff has its own rise: `risers` of them climb at `riserUp` m/s and grow `riserGrow` times larger (3 to 4 m up), the
    // rest hang low at `lowUp`; each lifts off the road after its own `lift` s; and each wanders in its own slow
    // turbulence, `wander` m/s at `wanderHz` (up and sideways), so the top is ragged and the base lifts unevenly)
    risers: .3, riserUp: Object.freeze([.42, .7]), riserGrow: 1.12, lowUp: Object.freeze([.06, .35]),
    lift: Object.freeze([.35, 1.4]), wander: .3, wanderHz: Object.freeze([.35, .9]),
    wind: Object.freeze([.3, .12]), // m/s, world x and z
    aspect: Object.freeze([.75, 1.25]), // width over height (1.05 to 1.4 drew a flat band side on: billows now, smoke pass 2026-12-01)
    // (the wheels spin far faster than the road in a drift: from 14 m/s up a held slide smokes in full)
    slip: Object.freeze([.07, .42]), speed: Object.freeze([5, 14]), // the density's two ramps (rad, m/s)
    wetCut: .8, // on a wet road the smoke keeps 1 - wetCut * wet of its density: spray takes over
    // (drift visuals, 2026-11-30: the billows are narrower (s1 3.6..5.6 -> 2.7..4.3 m, aspect 1.15..1.6 -> 1.05..1.4,
    // spread .85 -> .6 m/s), so a corner drift leaves two streams and not a sheet across the street (share film: 26 % -> band);
    // the wind comes in slow gusts that swing a little (windAt), and a hard slide,
    // past `hard.slip[0]` up to slip angle `hard.slip[1]`, or a long one (the drift level), smokes more and wider)
    gust: Object.freeze({ amount: .55, turn: .4, periods: Object.freeze([6.7, 10.3]), scale: 70 }),
    hard: Object.freeze({ slip: Object.freeze([.45, .7]), rate: .15, size: .06, level: .05 }),
  }),
  spray: Object.freeze({
    rate: 26, wet: .25, speed: 11, // per tyre at full; the road's water film from which it starts; m/s
    life: Object.freeze([.5, 1.05]), s0: Object.freeze([.28, .4]), s1: Object.freeze([1.3, 2.1]), tau: Object.freeze([.18, .3]),
    a0: .3, thin: .5, fadeIn: .04, fadeOut: .55,
    throwBack: .2, up: Object.freeze([1, 2]), out: Object.freeze([.4, 1.2]), outDrift: Object.freeze([1.8, 3.2]), gravity: 5.5, drag: 1.7,
    aspect: Object.freeze([1.6, 2.3]),
  }),
  /** At most this many particles alive: the player's, Dax's, each of the others. */
  caps: Object.freeze({ player: 760, dax: 300, other: 40 }),
  shapes: 4,
});

// (the wheels, metres from the car's centre: rear and front axle, half track)
export const WHEELS = Object.freeze({ rear: 1.33, front: 1.3, track: .78 });

const ramp = (a, b, x) => Math.min(1, Math.max(0, (x - a) / (b - a)));
const smooth = (a, b, x) => { const t = ramp(a, b, x); return t * t * (3 - 2 * t); };
const between = ([a, b], r) => a + (b - a) * r;

export function createSmoke(seed = 11) {
  return { list: [], rng: seed >>> 0 || 11, debt: new Map(), last: new Map(), t: 0 };
}
const rand = (sim) => { sim.rng = (Math.imul(sim.rng, 1664525) + 1013904223) >>> 0; return sim.rng / 4294967296; };

/**
 * The wind on the smoke at time t (s) and (x, z): the mean wind (TYRE_SMOKE.smoke.wind, from the west) in slow
 * gusts, its strength swinging by +-gust.amount and its way by +-gust.turn rad, differing from street to street.
 */
export function windAt(t, x = 0, z = 0) {
  const S = TYRE_SMOKE.smoke, G = S.gust, [P1, P2] = G.periods;
  const ph = x / G.scale + z / (G.scale * 1.3);
  const gust = 1 + G.amount * Math.sin(2 * Math.PI * t / P1 + ph) * (.6 + .4 * Math.sin(2 * Math.PI * t / P2 + 1.3 + ph * .7));
  const turn = G.turn * Math.sin(2 * Math.PI * t / (P1 * 1.9) + 2.1 + ph * .5);
  const c = Math.cos(turn), s = Math.sin(turn);
  return [(S.wind[0] * c - S.wind[1] * s) * gust, (S.wind[0] * s + S.wind[1] * c) * gust];
}

/** How hard a slide is (0..1) for the smoke: its slip angle past a held drift's, and the drift level (0..3). */
export function smokeHardness(car, level = 0) {
  const H = TYRE_SMOKE.smoke.hard;
  const slip = Math.atan2(Math.abs(car.lateral ?? 0), Math.max(1, Math.abs(car.speed ?? 0)));
  return Math.min(1, ramp(H.slip[0], H.slip[1], slip) + H.level * Math.max(0, Math.min(3, level)));
}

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
/** Put a particle in the sim (its owner's cap holds). Also for the dust off soft ground: car-finish/dust.mjs. */
export function push(sim, p) {
  // (over its cap a car's oldest particle goes first)
  if (alive(sim, p.owner) >= capOf(p.owner)) { const i = sim.list.findIndex((q) => q.owner === p.owner); if (i >= 0) sim.list.splice(i, 1); }
  sim.list.push(p);
}

/**
 * One drawn frame of a car's tyres: smoke while it drifts or spins (`smoking`), spray on a wet road.
 * car: { x, y, z, heading, speed, lateral }; opts: { smoking, loose, wet (0..1), ground(x, z), puddleAt(x, z, y), dt, level, burn }.
 * New particles are laid along the way each tyre came since the last frame, so a stream has no gaps.
 */
export function emitTyres(sim, key, car, { smoking = false, loose = false, wet = 0, ground = null, puddleAt = null, dt = 1 / 60, level = 0, burn = 0 } = {}) {
  if (car.grounded === false) { stopTyres(sim, key); return; }
  const S = TYRE_SMOKE.smoke, W = TYRE_SMOKE.spray;
  const fx = Math.sin(car.heading), fz = -Math.cos(car.heading), rx = -fz, rz = fx;
  const vx = fx * (car.speed ?? 0) + rx * (car.lateral ?? 0), vz = fz * (car.speed ?? 0) + rz * (car.lateral ?? 0), v = Math.hypot(vx, vz);
  // (the trail's way: back along the path the car came by)
  const dirx = v > .5 ? -vx / v : -fx, dirz = v > .5 ? -vz / v : -fz;
  // (burn: a launch burn-out, launchBurnAt: the rear tyres spin at a standstill, so the density does not wait for the speed)
  const dens = smoking ? Math.max(smokeDensity(car, { loose }), Math.min(1, burn)) * (1 - S.wetCut * Math.min(1, wet)) : 0;
  const slip = Math.atan2(Math.abs(car.lateral ?? 0), Math.max(1, Math.abs(car.speed ?? 0)));
  const hard = smoking ? smokeHardness(car, level) : 0, H = S.hard;
  const tyres = [[-WHEELS.rear, -WHEELS.track, 1], [-WHEELS.rear, WHEELS.track, 1]];
  if (smoking && slip > S.hardSlip) tyres.push([WHEELS.front, -WHEELS.track, S.front], [WHEELS.front, WHEELS.track, S.front]);
  const last = sim.last.get(key);
  sim.last.set(key, { x: car.x, z: car.z });
  const floorAt = (x, z) => (ground ? ground(x, z) : car.y ?? 0);
  tyres.forEach(([along, side, share], k) => {
    const cx = car.x + fx * along - fz * side, cz = car.z + fz * along + fx * side;
    // the smoke: a stream from just behind the tyre
    // (by distance: one puff each S.spacing m the tyre travels, thinned by the density; the old time rate is the floor)
    // (on a wet road the old rate: it is mostly spray there)
    const perSecond = (wet > .2 ? S.rate : Math.max(S.rate, v / S.spacing)) * dens;
    const n = dens > 0 ? count(sim, key + ':s' + k, perSecond * share * (1 + H.rate * hard), dt) : 0;
    for (let i = 0; i < n; i++) {
      // (spread along the way the car came this frame)
      const back = last ? (i + rand(sim)) / Math.max(1, n) : 0;
      const ox = last ? (last.x - car.x) * back : 0, oz = last ? (last.z - car.z) * back : 0;
      const x = cx + ox + dirx * S.behind + (rand(sim) - .5) * .15, z = cz + oz + dirz * S.behind + (rand(sim) - .5) * .15;
      const throwBack = between(S.back, rand(sim)) * (.5 + .5 * dens), sideways = (rand(sim) - .5) * 2 * S.spread;
      push(sim, { kind: 'smoke', owner: key, x, z, floor: floorAt(x, z), y: 0,
        vx: vx * S.carry - fx * throwBack + rx * sideways, vz: vz * S.carry - fz * throwBack + rz * sideways, vy: between(S.up, rand(sim)) * (.5 + .5 * dens),
        rot: rand(sim) * Math.PI * 2, spin: between(S.curl, rand(sim)) * (rand(sim) < .5 ? -1 : 1),
        ...puffMotion(sim, S),
        age: back * dt, life: between(S.life, rand(sim)) * (.75 + .25 * dens), s0: between(S.s0, rand(sim)), s1: between(S.s1, rand(sim)) * (.7 + .3 * Math.sqrt(dens)) * (1 + H.size * hard),
        tau: between(S.tau, rand(sim)), a0: S.a0 * Math.pow(dens, .4), hole: holeAt(sim, key + ':' + k, travelled(sim, key + ':' + k, cx, cz)) * between(S.holeOwn, rand(sim)), shape: Math.floor(rand(sim) * TYRE_SMOKE.shapes), flip: rand(sim) < .5,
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

/** The metres a tyre has travelled while smoking (for the holes' noise). */
function travelled(sim, key, x, z) {
  sim.path ??= new Map();
  const q = sim.path.get(key);
  const d = q ? q.d + Math.min(2, Math.hypot(x - q.x, z - q.z)) : 0;
  sim.path.set(key, { x, z, d });
  return d;
}
/** The holes' slow noise along a tyre's path (0..1 mapped onto TYRE_SMOKE.smoke.holes), seeded by the sim and the tyre. */
function holeAt(sim, key, d) {
  const S = TYRE_SMOKE.smoke, u = d / S.holeEvery, i = Math.floor(u), f = u - i;
  let h0 = sim.holeSeed ?? (sim.holeSeed = sim.rng);
  for (let c = 0; c < key.length; c++) h0 = Math.imul(h0 ^ key.charCodeAt(c), 2654435761) >>> 0;
  const v = (n) => { let h = Math.imul((h0 ^ Math.imul(n, 374761393)) >>> 0, 668265263) >>> 0; h = (h ^ (h >>> 13)) >>> 0; return (Math.imul(h, 1274126177) >>> 0) / 4294967296; };
  const t = f * f * (3 - 2 * f);
  return between(S.holes, v(i) * (1 - t) + v(i + 1) * t);
}

/** A smoke puff's own rise and turbulence (smoke-2): a riser or a low puff, its lift-off time and its wander. */
function puffMotion(sim, S) {
  const riser = rand(sim) < S.risers;
  return { riser, up: between(riser ? S.riserUp : S.lowUp, rand(sim)), lift: between(S.lift, rand(sim)),
    grow: riser ? S.riserGrow : 1, wf: between(S.wanderHz, rand(sim)) * 2 * Math.PI, wp: rand(sim) * 2 * Math.PI, wq: rand(sim) * 2 * Math.PI };
}

/**
 * The launch burn-out of a trailer race start (drift-takes-2, S02b "they launch with wheel spin and smoke"): the smoke
 * density of a car's rear tyres `t` s after Go: full for the first 55 % of `seconds`, then down to none. Trailer only
 * (race test launchBurn); the game's own start never smokes.
 */
export function launchBurnAt(t, { seconds = 1.6, peak = 1 } = {}) {
  if (!(t >= 0) || t >= seconds) return 0;
  const hold = seconds * .55;
  if (t <= hold) return peak;
  const k = (t - hold) / (seconds - hold);
  return peak * (1 - k * k * (3 - 2 * k));
}

/** A car that stops smoking: its streams start afresh next time (no particles laid across the gap). */
export function stopTyres(sim, key) { sim.last.delete(key); }

/** Age and move every particle by dt; the dead go. */
export function stepSmoke(sim, dt) {
  const S = TYRE_SMOKE.smoke, W = TYRE_SMOKE.spray;
  sim.t = (sim.t ?? 0) + dt;
  for (let i = sim.list.length - 1; i >= 0; i--) {
    const p = sim.list[i];
    p.age += dt;
    if (p.age >= p.life) { sim.list.splice(i, 1); continue; }
    const spray = p.kind === 'spray', drag = Math.exp(-(spray ? W.drag : S.drag) * dt);
    if (spray) { p.vx *= drag; p.vz *= drag; } else { const [wx, wz] = windAt(sim.t, p.x, p.z); p.vx = p.vx * drag + wx * (1 - drag); p.vz = p.vz * drag + wz * (1 - drag); }
    p.x += p.vx * dt; p.z += p.vz * dt;
    if (spray) { p.vy -= W.gravity * dt; p.y = Math.max(0, p.y + p.vy * dt); }
    else {
      // (thrown up off the tyre, it loses that in about half a second; then it rises slowly and curls)
      // (each puff by its own rise and lift-off (smoke-2); a puff made before smoke-2 by the old one)
      const most = p.up ?? S.riseMost, from = p.lift ?? .3;
      p.vy = p.vy > most ? most + (p.vy - most) * drag : Math.min(most, p.vy + S.rise * dt * smooth(from, from + .7, p.age));
      p.y += p.vy * dt;
      if (p.wf) {
        // (slow turbulence: it wanders up, down and sideways, more as it grows; never below the road)
        const w = S.wander * smooth(.2, 1.2, p.age);
        p.x += w * Math.cos(p.wf * p.age + p.wp) * dt; p.z += w * Math.sin(p.wf * .8 * p.age + p.wq) * dt;
        p.y = Math.max(0, p.y + .8 * w * Math.sin(p.wf * 1.3 * p.age + p.wq + p.wp) * dt);
      }
      if (p.spin) { p.rot = (p.rot ?? 0) + p.spin * dt; p.spin *= Math.exp(-.25 * dt); }
    }
  }
}

/**
 * A particle's look now: size (m, its height on screen), width (m), alpha (0..1) and mid (the height of
 * its middle above the road: low and on the road while young).
 */
export function look(p) {
  const K = p.kind === 'spray' ? TYRE_SMOKE.spray : TYRE_SMOKE.smoke;
  const s1 = p.s1 * (p.grow ?? 1);
  const size = p.s0 + (s1 - p.s0) * (1 - Math.exp(-p.age / p.tau));
  const k = p.age / p.life;
  const fade = smooth(0, K.fadeIn, p.age) * (1 - smooth(1 - K.fadeOut, 1, k));
  const young = K.young ? K.youngFrom + (1 - K.youngFrom) * smooth(0, K.young, p.age) : 1;
  // (smoke-2: whole while it is young and small, then thinner as it spreads, each puff by its own `hole` share)
  const ref = K.dense ? Math.max(p.s0, Math.min(K.dense, size)) : p.s0;
  const alpha = p.a0 * Math.pow(ref / size, K.thin) * (p.hole === undefined ? 1 : 1 - (1 - p.hole) * smooth(.3, .8, p.age)) * fade * young;
  // (its foot on the road: the middle of a young stream sits a third of its height up)
  return { size, width: size * p.aspect, alpha, mid: p.y + size * .36 };
}
