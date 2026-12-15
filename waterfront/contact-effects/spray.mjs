// Water spray (vehicle-effects, 2026-12-15): the splash the cab throws when it goes into the Bay
// (water-crash-view.js) and the droplets its tyres throw off a wet road (tire-trails.js), as particles
// for spray-view.js. Pure: no three.js, no DOM, no clock; render time only, nothing here feeds the sim.
//
// What a car going into water throws (films of cars driven off quays and slipways, and of boats
// dropped from davits):
//  - a crown: a curtain of water thrown up and out round the body, higher and further in front of it
//    (the car pushes the water ahead), 3 to 5 m high after 0.6 to 0.8 s; it breaks into sheets and
//    drops as it climbs and falls back into the water by about 1.6 s;
//  - a plume of white water over the middle, a little later and slower, wider as it rises;
//  - fine mist that swells, drifts with the air and thins over a couple of seconds;
//  - single drops flung fast and far, drawn as short streaks;
//  - white foam on the water where the car went in, which opens into a ring, and a ring wave
//    running out from it.
// It is white: water broken into drops and bubbles scatters all the light it gets, like cloud. The view
// lights it with the scene's sun and sky (a grey-blue splash in shade, warm at dusk, a glow toward a low
// sun), never a colour of its own. Until this pass the splash was drawn as an orange and yellow fireball.
//
// A particle (the view's input): { x, y, z (its middle), size (m across), stretch (its length over its
// width, along ax, ay, az, a unit vector in the world), alpha (0..1, at its thickest), flat (0: a soft
// ball of spray that faces the camera, 1: foam lying on the water), hole (flat only: the inner radius of a
// ring, a share of the outer), seed (0..1, its own pattern), floor (the water or road height: it thins
// out where it meets it) }.

export const SPLASH = Object.freeze({
  /** s: the splash is drawn until `end` (water-crash.mjs: the burst, then three flashes); it fades out from `fadeFrom`. */
  end: 1.98, fadeFrom: 1.5,
  gravity: 9.81,
  /** The curtain round the body: `ring` m (half along the car, half across) where it leaves the water; speeds in m/s,
   * `front` added at the front of the car; `size` m as it leaves and once broken up; `stretch` likewise. */
  crown: Object.freeze({ count: 24, ring: Object.freeze([2.5, 1.35]), up: Object.freeze([5.6, 7.6]), out: Object.freeze([1.6, 3]),
    front: Object.freeze({ up: 2.2, out: 1.8 }), drag: .55, size: Object.freeze([.55, 1.75]), stretch: Object.freeze([2.4, 1.2]), alpha: .6 }),
  /** The plume over the middle: it starts `delay` s after the hit. */
  plume: Object.freeze({ count: 5, delay: Object.freeze([.06, .3]), up: Object.freeze([5, 7.5]), drag: 1.5,
    size: Object.freeze([1.1, 3.4]), stretch: Object.freeze([1.7, 1.05]), alpha: .5 }),
  /** Mist: large, faint, slow; it drifts downwind (`wind` m/s, world x and z). */
  mist: Object.freeze({ count: 9, delay: Object.freeze([.12, .45]), up: Object.freeze([1.2, 2.6]), out: Object.freeze([.8, 2]), drag: 1.3,
    size: Object.freeze([1.6, 5]), alpha: .2, wind: Object.freeze([.45, .2]) }),
  /** Drops flung from the crown: small, fast, drawn as streaks along their flight; gone when back in the water. */
  drops: Object.freeze({ count: 22, up: Object.freeze([4.5, 9.5]), out: Object.freeze([2.5, 6.5]), drag: .25,
    size: Object.freeze([.11, .24]), stretch: 4.2, alpha: .75 }),
  /** Foam on the water: the patch where the car went in (it opens into a ring) and the ring wave running out. */
  foam: Object.freeze({
    patch: Object.freeze({ size: Object.freeze([3.4, 8.5]), grow: .45, hole: Object.freeze([0, .5]), alpha: Object.freeze([.85, .35]) }),
    wave: Object.freeze({ size: Object.freeze([4.5, 17]), hole: .78, alpha: .5 }),
    lift: .04, // m over the water: no fight with its surface
  }),
});
/** Particles in one splash, at most. */
export const SPLASH_COUNT = SPLASH.crown.count + SPLASH.plume.count + SPLASH.mist.count + SPLASH.drops.count + 2;

/** The tyre droplets on a wet road (tire-trails.js): small streaks along their flight. */
export const DROPLET = Object.freeze({ size: Object.freeze([.1, .17]), alpha: .5, blur: 1 / 30, stretchMost: 3.2 }); // (blur: s of flight one streak shows)

const clamp01 = (v) => Math.min(1, Math.max(0, v));
const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;

/** A seeded 0..1 sequence (no Math.random: the same splash every time it is drawn). */
export function sequence(seed) {
  let s = seed >>> 0 || 1;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
}

/**
 * Where a thrown bit of water is after `t` s: launched with (vx, vy, vz) m/s under gravity, its speed
 * damped at `k` 1/s (linear drag, solved exactly: the same place at any frame rate). Returns the move
 * from its start and its velocity.
 */
export function flight(t, k, vx, vy, vz, g = SPLASH.gravity) {
  const e = Math.exp(-k * t), f = (1 - e) / k, fall = g / k;
  return { dx: vx * f, dy: (vy + fall) * f - fall * t, dz: vz * f, vx: vx * e, vy: (vy + fall) * e - fall, vz: vz * e };
}

/** A seed for a splash from where it hit (a different splash in each place, the same one each time there). */
export const splashSeed = (hit) => ((Math.round((hit?.x ?? 0) * 7.3) * 73856093) ^ (Math.round((hit?.z ?? 0) * 7.3) * 19349663)) >>> 0;

/**
 * The splash `age` s after the car met the water. hit: { x, y (the water's height), z, heading (the
 * car's, compass radians), direction (-1: it went in backward) } (water-crash.mjs waterEntry). Fills `out` with particles (see the header); returns it. Pure and stateless:
 * the same hit and age give the same particles.
 */
export function splashParticles(hit, age, out = []) {
  out.length = 0;
  if (!hit || !(age >= 0) || age >= SPLASH.end) return out;
  const S = SPLASH, rnd = sequence(splashSeed(hit) + 977), water = hit.y ?? 0;
  // (the way the car was going: water-crash.mjs gives direction -1 when it reversed in)
  const h = (hit.heading ?? 0) + (hit.direction === -1 ? Math.PI : 0), fx = Math.sin(h), fz = -Math.cos(h), rx = Math.cos(h), rz = Math.sin(h);
  const end = 1 - smooth(S.fadeFrom, S.end, age);
  // (a ball is gone once it falls back into the water)
  const wet = (y, size) => smooth(water - .25 * size, water + .35 * size, y);
  const push = (p) => { if (p.alpha > .003) out.push(p); };
  const ball = (x, y, z, size, stretch, v, alpha, seed) => {
    const n = Math.hypot(v.vx, v.vy, v.vz) || 1;
    push({ x, y, z, size, stretch, ax: v.vx / n, ay: v.vy / n, az: v.vz / n, alpha: alpha * end, flat: 0, hole: 0, seed, floor: water });
  };
  // The crown: round an ellipse the size of the car, a faster, higher curtain at its front.
  const C = S.crown;
  for (let i = 0; i < C.count; i++) {
    const a = 2 * Math.PI * (i + .2 + .6 * rnd()) / C.count, along = Math.cos(a), across = Math.sin(a);
    const front = Math.max(0, along) ** 2;
    // (out of the ellipse along its normal)
    let nx = along / C.ring[0], nz = across / C.ring[1];
    const nl = Math.hypot(nx, nz) || 1; nx /= nl; nz /= nl;
    const ox = fx * nx + rx * nz, oz = fz * nx + rz * nz;
    const up = lerp(C.up[0], C.up[1], rnd()) + C.front.up * front, outward = lerp(C.out[0], C.out[1], rnd()) + C.front.out * front;
    const x0 = hit.x + fx * along * C.ring[0] + rx * across * C.ring[1], z0 = hit.z + fz * along * C.ring[0] + rz * across * C.ring[1];
    const seed = rnd(), size0 = C.size[0] * (.8 + .4 * rnd());
    const f = flight(age, C.drag, ox * outward, up, oz * outward);
    const grown = smooth(0, 1.4, age), size = lerp(size0, C.size[1], grown);
    const y = water + f.dy + .25 * size;
    // (thinner as it breaks up and spreads: the same water over more air)
    const alpha = C.alpha * smooth(0, .05, age) * Math.pow(size0 / size, .55) * wet(y, size);
    ball(x0 + f.dx, y, z0 + f.dz, size, lerp(C.stretch[0], C.stretch[1], grown), f, alpha, seed);
  }
  // The plume over the middle, rising later and slower, wider as it climbs.
  const P = S.plume;
  for (let i = 0; i < P.count; i++) {
    const delay = lerp(P.delay[0], P.delay[1], rnd()), up = lerp(P.up[0], P.up[1], rnd()), seed = rnd();
    const ang = 2 * Math.PI * rnd(), off = .6 * rnd(), sway = .5 + .7 * rnd();
    const t = age - delay;
    if (t <= 0) continue;
    const f = flight(t, P.drag, (fx * .9 + Math.cos(ang) * sway), up, (fz * .9 + Math.sin(ang) * sway));
    const grown = smooth(0, 1.3, t), size = lerp(P.size[0], P.size[1], grown);
    const y = water + f.dy + .3 * size;
    const alpha = P.alpha * smooth(0, .08, t) * Math.pow(P.size[0] / size, .7) * wet(y, size);
    ball(hit.x + Math.cos(ang) * off + f.dx, y, hit.z + Math.sin(ang) * off + f.dz, size, lerp(P.stretch[0], P.stretch[1], grown), f, alpha, seed);
  }
  // Mist off the crown: swells, drifts downwind, thins.
  const M = S.mist;
  for (let i = 0; i < M.count; i++) {
    const delay = lerp(M.delay[0], M.delay[1], rnd()), a = 2 * Math.PI * (i + rnd()) / M.count, seed = rnd();
    const up = lerp(M.up[0], M.up[1], rnd()), outward = lerp(M.out[0], M.out[1], rnd());
    const t = age - delay;
    if (t <= 0) continue;
    const ox = Math.cos(a), oz = Math.sin(a);
    const x0 = hit.x + ox * 1.6 + fx * 1.2, z0 = hit.z + oz * 1.6 + fz * 1.2;
    // (it hangs: no gravity worth the name on fine mist, only the drag)
    const f = flight(t, M.drag, ox * outward, up, oz * outward, 1.2);
    const size = lerp(M.size[0], M.size[1], 1 - Math.exp(-t / .7));
    const alpha = M.alpha * smooth(0, .25, t) * Math.pow(M.size[0] / size, .5);
    ball(x0 + f.dx + M.wind[0] * t, water + .9 + f.dy + .3 * size, z0 + f.dz + M.wind[1] * t, size, 1, { vx: 0, vy: 1, vz: 0 }, alpha, seed);
  }
  // Drops: flung from the crown's edge, fast and far; streaks along their flight.
  const D = S.drops;
  for (let i = 0; i < D.count; i++) {
    const a = 2 * Math.PI * rnd(), along = Math.cos(a), front = Math.max(0, along);
    const ox = fx * along + rx * Math.sin(a), oz = fz * along + rz * Math.sin(a);
    const up = lerp(D.up[0], D.up[1], rnd()), outward = lerp(D.out[0], D.out[1], rnd()) * (1 + .6 * front), seed = rnd();
    const size = lerp(D.size[0], D.size[1], rnd());
    const x0 = hit.x + fx * along * C.ring[0] + rx * Math.sin(a) * C.ring[1], z0 = hit.z + fz * along * C.ring[0] + rz * Math.sin(a) * C.ring[1];
    const f = flight(age, D.drag, ox * outward, up, oz * outward);
    const y = water + .4 + f.dy;
    const alpha = D.alpha * smooth(0, .04, age) * (y > water ? smooth(water, water + .3, y) : 0);
    ball(x0 + f.dx, y, z0 + f.dz, size, D.stretch, f, alpha, seed);
  }
  // Foam: the patch (a little ahead of where the car went in, as the car carried on) and the ring wave.
  const F = S.foam, lift = water + F.lift;
  const patch = F.patch, open = 1 - Math.exp(-age / patch.grow);
  push({ x: hit.x + fx * 1.1, y: lift, z: hit.z + fz * 1.1, size: lerp(patch.size[0], patch.size[1], open), stretch: 1, ax: fx, ay: 0, az: fz,
    alpha: lerp(patch.alpha[0], patch.alpha[1], smooth(.2, 1.8, age)) * smooth(0, .08, age) * end, flat: 1,
    hole: lerp(patch.hole[0], patch.hole[1], smooth(.35, 1.4, age)), seed: rnd(), floor: water });
  const wave = F.wave, run = smooth(0, S.end, age);
  push({ x: hit.x, y: lift - .01, z: hit.z, size: lerp(wave.size[0], wave.size[1], Math.sqrt(run)), stretch: 1, ax: fx, ay: 0, az: fz,
    alpha: wave.alpha * smooth(.05, .25, age) * (1 - run) * end, flat: 1, hole: wave.hole, seed: rnd(), floor: water });
  return out;
}

/**
 * A tyre droplet as a spray particle (tire-trails.js): p: { x, y, z, vx, vy, vz, age, life, seed },
 * floor: the road's height under it; written into `out` (reused from frame to frame).
 */
export function dropletParticle(p, floor, out = {}) {
  const D = DROPLET, speed = Math.hypot(p.vx, p.vy, p.vz), n = speed || 1, k = clamp01(p.age / p.life), size = lerp(D.size[0], D.size[1], p.seed ?? .5);
  return Object.assign(out, { x: p.x, y: p.y, z: p.z, size, stretch: Math.min(D.stretchMost, 1 + speed * D.blur / size),
    ax: p.vx / n, ay: p.vy / n, az: p.vz / n, alpha: D.alpha * smooth(0, .04, p.age) * (1 - k * k), flat: 0, hole: 0, seed: p.seed ?? .5, floor });
}

/**
 * The review hook (?perf&splashDemo=x,y,z,heading,age): a still splash for a camera, or null. The
 * postcard capture holds the game clock, so the splash only shows on a page given this parameter.
 */
export function splashDemo(search) {
  if (typeof search !== 'string' || !search) return null;
  const q = new URLSearchParams(search);
  if (!q.has('perf') || !q.has('splashDemo')) return null;
  const v = q.get('splashDemo').split(',').map(Number);
  if (v.length < 5 || !v.every(Number.isFinite)) return null;
  return { hit: { x: v[0], y: v[1], z: v[2], heading: v[3] }, age: Math.min(SPLASH.end - .01, Math.max(0, v[4])) };
}
