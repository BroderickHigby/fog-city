// Soil that the cab's tyres throw from soft ground. Pure and deterministic:
// no three.js, DOM or clock, so node tests run the same particles the view draws.
//
// Each tyre patch (tire-feedback.mjs) carries its measured surface, normal load,
// friction work and tread slip. Three kinds of debris come from it:
//   - clippings: short loose bits that a rolling tread picks up and flicks off
//     at the rear of the tyre (turf only);
//   - blades: whole grass blades that a tyre tears when it works the turf
//     (cornering, driving, braking) or rolls fast;
//   - earth: clods of soil (or sand, or marsh mud) when the tyre shears the
//     ground: wheelspin, a sideways slide, a locked wheel, or hard work.
// A wheel with no load (airborne, or lifted off) and a wheel that does not roll
// throw nothing.

export const SOIL_KINDS = ['clippings', 'blades', 'earth'];
const GRAVITY = 9.81;
// Quadratic air drag per metre of travel for each kind: a blade flutters, a clod flies.
const DRAG = { clippings: 2.6, blades: 3.6, earth: 0.35 };
const REST_S = { clippings: 7, blades: 6, earth: 9 };
const FADE_S = 1.6;
// The lowest patch speed that throws debris, m/s.
export const MIN_ROLLING = 0.4;
export const MIN_LOAD = 0.05;

const clamp01 = (v) => Math.max(0, Math.min(1, v));
const smooth = (a, b, v) => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/**
 * Debris rates (per second) that one tyre patch throws, from its measured state.
 * Turf gives clippings, blades and earth; sand and marsh give only earth.
 */
export function soilEmission(p) {
  const none = { clippings: 0, blades: 0, earth: 0, rolling: 0 };
  if (!p || p.surface === 'pavement' || !p.surface) return none;
  const rolling = Math.hypot(p.vx, p.vz);
  const load = p.load ?? p.compression ?? 0;
  if (rolling < MIN_ROLLING || load < MIN_LOAD) return none;
  const work = p.work ?? 0,
    slip = p.slip ?? 0;
  const roll = smooth(MIN_ROLLING, 7, rolling);
  // Shear on the soil: tread sliding over it, or the tyre's force near its limit.
  const shear = Math.max(smooth(0.35, 3.5, slip), smooth(0.45, 1, work));
  const turf = p.surface === 'meadow';
  return {
    clippings: turf ? load * (16 * roll + 20 * shear) : 0,
    blades: turf ? load * (12 * smooth(2, 12, rolling) + 34 * shear) : 0,
    earth: load * (p.surface === 'meadow' ? 34 : 46) * shear * (0.35 + 0.65 * roll),
    rolling,
  };
}

/**
 * The particle pool. `ground(x, z)` gives the height that the debris rests on.
 * Returns { tick(patches, dt), reset(), particles, info() }.
 */
export function createSoil(ground, { capacity = 720, seed = 977 } = {}) {
  const particles = [];
  const owed = new Float64Array(4 * SOIL_KINDS.length);
  let next = 0,
    state = seed >>> 0,
    emitted = 0,
    time = 0;
  const rand = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
  const counts = { clippings: 0, blades: 0, earth: 0 };
  function spawn(kind, p, wheel) {
    const rolling = Math.hypot(p.vx, p.vz) || 1;
    const fx = p.vx / rolling,
      fz = p.vz / rolling;
    // The tread leaves the ground at the rear of the patch, across its 21 cm width.
    const across = (rand() - 0.5) * 0.2,
      behind = 0.16 + rand() * 0.14;
    const x = p.x - fx * behind - fz * across,
      z = p.z - fz * behind + fx * across;
    const y = ground(x, z);
    const slip = p.slip ?? 0;
    let vx, vy, vz;
    if (kind === 'earth' && p.plough) {
      // A sliding or locked tread ploughs the turf: soil heaps ahead of it and
      // spills out to both sides, slowly, never flung far.
      const spill = 0.5 + 0.2 * Math.min(slip, 10);
      const side = rand() < 0.5 ? -1 : 1;
      const px = p.pushX || fx,
        pz = p.pushZ || fz;
      vx = px * spill * (0.3 + rand() * 0.4) - pz * side * spill * (0.5 + rand() * 0.6);
      vz = pz * spill * (0.3 + rand() * 0.4) + px * side * spill * (0.5 + rand() * 0.6);
      vy = 0.6 + rand() * 1.1;
    } else if (kind === 'earth') {
      // Thrown along the push on the soil, faster with more tread slip.
      const throwSpeed = 0.8 + 0.55 * Math.min(slip, 9) + 0.12 * rolling;
      const jitter = 0.35;
      vx = (p.pushX || -fx) * throwSpeed * (0.7 + rand() * 0.5) + (rand() - 0.5) * jitter * throwSpeed;
      vz = (p.pushZ || -fz) * throwSpeed * (0.7 + rand() * 0.5) + (rand() - 0.5) * jitter * throwSpeed;
      vy = throwSpeed * (0.45 + rand() * 0.55);
      // A rolling tyre carries soil off its tread at the rear, with the travel.
      vx += p.vx * 0.25;
      vz += p.vz * 0.25;
    } else {
      // Loose grass leaves the top rear of the tread: with the travel, and up.
      const lift = 0.25 + rand() * 0.45 + 0.3 * Math.min(slip, 4);
      vx = p.vx * (0.15 + rand() * 0.35) + (p.pushX ?? 0) * slip * 0.3 + (rand() - 0.5) * 0.9;
      vz = p.vz * (0.15 + rand() * 0.35) + (p.pushZ ?? 0) * slip * 0.3 + (rand() - 0.5) * 0.9;
      vy = Math.min(5.5, rolling * lift * 0.45 + 0.5 + rand() * 0.6);
    }
    const old = particles[next];
    if (old) counts[old.kind]--;
    particles[next] = {
      kind,
      wheel,
      surface: p.surface,
      x,
      y: y + 0.03,
      z,
      vx,
      vy,
      vz,
      // Orientation: an axis and an angle, tumbling until it lands.
      ax: rand() - 0.5,
      ay: rand() - 0.5,
      az: rand() - 0.5,
      angle: rand() * Math.PI * 2,
      spin: (kind === 'earth' ? 6 : 14) * (0.4 + rand()),
      size: kind === 'earth' ? 0.55 + rand() * 1.1 : 0.7 + rand() * 0.6,
      tone: rand(),
      resting: false,
      age: 0,
      restAt: 0,
    };
    counts[kind]++;
    next = (next + 1) % capacity;
    emitted++;
  }
  function tick(patches, dt) {
    time += dt;
    for (let i = 0; i < patches.length; i++) {
      const rate = soilEmission(patches[i]);
      for (let k = 0; k < SOIL_KINDS.length; k++) {
        const kind = SOIL_KINDS[k],
          slot = i * SOIL_KINDS.length + k;
        if (!rate[kind]) {
          owed[slot] = 0;
          continue;
        }
        owed[slot] += rate[kind] * dt;
        while (owed[slot] >= 1) {
          owed[slot] -= 1;
          spawn(kind, patches[i], i);
        }
      }
    }
    for (let i = 0; i < particles.length; i++) {
      const q = particles[i];
      if (!q) continue;
      q.age += dt;
      if (q.resting) {
        if (q.age - q.restAt > REST_S[q.kind] + FADE_S) {
          counts[q.kind]--;
          particles[i] = null;
        }
        continue;
      }
      const speed = Math.hypot(q.vx, q.vy, q.vz);
      const keep = 1 / (1 + DRAG[q.kind] * speed * dt);
      q.vx *= keep;
      q.vz *= keep;
      q.vy = q.vy * keep - GRAVITY * dt;
      q.x += q.vx * dt;
      q.y += q.vy * dt;
      q.z += q.vz * dt;
      q.angle += q.spin * dt;
      const floor = ground(q.x, q.z) + (q.kind === 'earth' ? 0.012 * q.size : 0.004);
      if (q.y <= floor && q.vy < 0) {
        q.y = floor;
        if (q.kind === 'earth' && q.vy < -1.6) {
          // A clod bounces once off turf and loses most of its speed.
          q.vy *= -0.22;
          q.vx *= 0.45;
          q.vz *= 0.45;
          q.spin *= 0.5;
        } else {
          q.resting = true;
          q.restAt = q.age;
          q.vx = q.vy = q.vz = 0;
        }
      }
      if (q.age > 6) {
        q.resting = true;
        q.restAt = q.age;
      }
    }
  }
  function reset() {
    particles.length = 0;
    owed.fill(0);
    next = emitted = 0;
    state = seed >>> 0;
    for (const kind of SOIL_KINDS) counts[kind] = 0;
  }
  /** 1 while a particle is fresh, falling to 0 as a resting one fades. */
  function opacity(q) {
    return q.resting ? clamp01(1 - (q.age - q.restAt - REST_S[q.kind]) / FADE_S) : 1;
  }
  function info() {
    let airborne = 0;
    for (const q of particles) if (q && !q.resting) airborne++;
    return { ...counts, airborne, emitted };
  }
  return { tick, reset, particles, opacity, info, capacity };
}
