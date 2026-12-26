// Dust the player's tires raise off soft ground: a light haze that hangs behind the car on sand, less off turf,
// none off marsh or a wet surface. Pure: no three.js, no DOM, no clock; render side only.
//
// It adds particles to the tire smoke's own sim and draw (race/tyre-smoke.mjs, tyre-smoke-view.js), so it costs no
// draw of its own, and it takes the same sun, shadow and street-lamp light as the smoke.
import { TYRE_SMOKE, push } from '../race/tyre-smoke.mjs';

export const DUST = Object.freeze({
  /** How dusty each ground is (0..1) and the dust's colour. Surfaces not named here raise none. */
  ground: Object.freeze({
    sand: Object.freeze({ much: 1, colour: '#c2aa82' }),
    meadow: Object.freeze({ much: .5, colour: '#b09a70' }),
  }),
  spacing: .75, // m each tire travels per puff at full strength
  speed: Object.freeze([5, 20]), roll: .55, // m/s: a rolling tire's share, none to `roll`
  slip: Object.freeze([.8, 5]), // m/s of slip: the rest
  a0: .5, life: Object.freeze([1.4, 2.8]), s0: Object.freeze([.45, .7]), s1: Object.freeze([1.8, 3.2]), tau: Object.freeze([.3, .6]),
  up: Object.freeze([.5, 1.4]), carry: .16, spread: .8, wetStop: .35,
});

const clamp01 = (x) => Math.min(1, Math.max(0, x));
const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const between = ([a, b], r) => a + (b - a) * r;

/** How much dust one tire patch (tire-feedback.mjs) raises, 0..1. */
export function dustOf(patch, wet = 0) {
  const g = patch && DUST.ground[patch.surface];
  if (!g || !(patch.load > .05)) return 0;
  const v = Math.hypot(patch.vx, patch.vz);
  const lift = DUST.roll * smooth(DUST.speed[0], DUST.speed[1], v) + (1 - DUST.roll) * smooth(DUST.slip[0], DUST.slip[1], patch.slip ?? 0);
  return g.much * lift * Math.min(1, patch.load) * clamp01(1 - wet / DUST.wetStop);
}

export function createDust(seed = 29) { return { rng: seed, debt: [0, 0, 0, 0] }; }

/** One drawn frame. tints: { surface: colour object } for the draw; ground(x, z): the height the dust lies on. */
export function emitDust(sim, state, patches, { wet = 0, tints = {}, ground = null, dt = 1 / 60 } = {}) {
  const rand = () => { state.rng = (Math.imul(state.rng, 1664525) + 1013904223) >>> 0; return state.rng / 4294967296; };
  let made = 0;
  patches.forEach((p, i) => {
    const much = dustOf(p, wet);
    if (much < .02) { state.debt[i] = 0; return; }
    const v = Math.hypot(p.vx, p.vz) || 1, dirx = -p.vx / v, dirz = -p.vz / v;
    state.debt[i] += Math.max(v, (p.slip ?? 0) * 1.5) / DUST.spacing * Math.sqrt(much) * dt;
    const n = Math.min(4, Math.floor(state.debt[i]));
    state.debt[i] -= Math.floor(state.debt[i]);
    for (let k = 0; k < n; k++) {
      const back = (k + rand()) / n * dt, side = (rand() - .5) * 2 * DUST.spread;
      const x = p.x - p.vx * back + dirx * .3, z = p.z - p.vz * back + dirz * .3;
      push(sim, { kind: 'smoke', owner: 'player', dust: true, tint: tints[p.surface], x, z, floor: ground ? ground(x, z) : p.y ?? 0, y: 0,
        vx: p.vx * DUST.carry - dirz * side, vz: p.vz * DUST.carry + dirx * side, vy: between(DUST.up, rand()) * (.5 + .5 * much),
        rot: rand() * Math.PI * 2, spin: (rand() - .5) * .8, up: between([.05, .35], rand()), lift: between([.3, 1], rand()),
        age: back, life: between(DUST.life, rand()) * (.7 + .3 * much), s0: between(DUST.s0, rand()), s1: between(DUST.s1, rand()) * (.6 + .4 * much), tau: between(DUST.tau, rand()),
        a0: DUST.a0 * Math.sqrt(much), hole: between([.55, 1], rand()), shape: Math.floor(rand() * TYRE_SMOKE.shapes), flip: rand() < .5, aspect: between([.9, 1.5], rand()), dirx, dirz });
      made++;
    }
  });
  return made;
}
