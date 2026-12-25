// What the cab struck this tick, from the physics, for the impact sound.
// Pure and deterministic: no Web Audio, three.js or clock.
//
// Sources, in order of precision:
//   - the impulse solver's contact list (car.ts CarContact): the impulse, the
//     closing speed, the contact point and the body key. The reduced mass
//     j / ((1 + e) v) gives the other body's mass, so a 3.6 kg cone, a parked
//     sedan and a 20 t streetcar sound different without a lookup table;
//   - the car state for walls, buildings and fixed posts: hits, impactSpeed and
//     sinceContact, with the contact normal taken from the velocity change that
//     the tyres cannot make in one tick;
//   - the sprung chassis for the tyres: each hub's vertical velocity change at
//     a curb face, and the touchdown speed after a jump.
// A person bump never makes an impact sound: people are pushed, never struck.
import { CAR } from '../../src/sim/car.ts';
import { DT } from '../../src/sim/contract.ts';
import { REFERENCE_DRIVE } from '../../src/sim/reference-driving.ts';
import { wheelOffsets } from '../suspension.mjs';
import { TOUCHDOWN } from '../touchdown.mjs';

export const IMPACT_KINDS = ['wall', 'post', 'vehicle', 'streetcar', 'cone', 'curb', 'landing'];
// The most the tyres, the soft-ground drag and a slope change the velocity in one tick.
export const TIRE_DV = (REFERENCE_DRIVE.grip * 1.2 + 2.5) * DT;
const M = CAR.mass;
// Hits closer together than this on the same key are one contact, s.
const HOLD = { wall: 0.35, post: 0.35, vehicle: 0.25, streetcar: 0.3, cone: 0.3, curb: 0.1, landing: 0.4 };
// The same key struck again within this window plays quieter each time.
const REPEAT_S = { curb: 0.25 },
  REPEAT_DEFAULT = 0.6,
  REPEAT_GAIN = 0.62;
// At most this many impact sounds of a class start in any BURST_S: body hits
// (walls, posts, vehicles, cones, landings), and tyre strikes (four wheels).
const BURST = { body: 5, tyre: 8 },
  BURST_S = 0.4;
// Quieter than this is not worth a voice.
const AUDIBLE = 0.03;
// A hub velocity change bigger than this per tick is part of a tyre strike, m/s.
const STRIKE_STEP = 0.25,
  STRIKE_MIN = 0.6;
// Touches closer together than this are one scrape: the solver lets a car that
// slides along a wall touch it again every few ticks, s.
const EPISODE_S = 0.35;
// A scrape sounds this long after its last touch while the cab still slides, s.
const SCRAPE_HOLD_S = 0.22;
// Inside a scrape, a touch must close at least this fast to sound as a new hit, m/s.
const REHIT = 2.5;
const clamp01 = (v) => Math.max(0, Math.min(1, v));

const worldVelocity = (c) => {
  const s = Math.sin(c.heading),
    k = Math.cos(c.heading);
  return [s * c.speed + k * c.lateral, -k * c.speed + s * c.lateral];
};

/** The mass of the other body (kg) from a contact's impulse; Infinity for a fixed one. */
export function contactMass(contact, restitution = CAR.bodyRestitution) {
  if (!(contact.speed > 0.02) || !(contact.j > 0)) return NaN;
  const reduced = contact.j / ((1 + restitution) * contact.speed);
  return reduced >= M * 0.985 ? Infinity : 1 / (1 / reduced - 1 / M);
}

export function bodyKind(mass, key = '') {
  if (/^cone/.test(key) || mass < 60) return 'cone';
  if (mass >= 6000) return 'streetcar';
  return 'vehicle';
}

/**
 * Loudness 0..1 of a hit from the energy it dissipates (J), for its kind.
 * Light bodies have their own scale: a cone never sounds like a car.
 */
export function impactLevel(kind, energy, speed) {
  if (kind === 'cone') return clamp01(0.2 + Math.log10(Math.max(1, energy) / 4) / 2.6);
  if (kind === 'curb') return clamp01(speed / 3.2);
  if (kind === 'landing') return clamp01(0.15 + speed / 8);
  return clamp01(0.1 + (0.9 * Math.log10(Math.max(1, energy) / 500)) / 2.4);
}

/**
 * Where a world point sits for the listener: pan -1 (left) .. 1 (right),
 * whether it is behind, and its distance. The listener is the camera
 * ({ x, z, fx, fz }), or the cab's cabin when `inCar` or no camera is known.
 */
export function placeSound(x, z, car, viewer, inCar) {
  let lx, lz, fx, fz;
  if (!inCar && viewer && Number.isFinite(viewer.x)) {
    lx = viewer.x;
    lz = viewer.z;
    const f = Math.hypot(viewer.fx, viewer.fz) || 1;
    fx = viewer.fx / f;
    fz = viewer.fz / f;
  } else {
    lx = car.x;
    lz = car.z;
    fx = Math.sin(car.heading);
    fz = -Math.cos(car.heading);
  }
  const dx = x - lx,
    dz = z - lz,
    distance = Math.hypot(dx, dz);
  // Right of the facing direction is (-fz, fx). Near sources pan less.
  const reach = Math.max(distance, 1.1);
  const pan = Math.max(-1, Math.min(1, ((dx * -fz + dz * fx) / reach) * 0.95));
  const ahead = (dx * fx + dz * fz) / reach;
  return { pan, front: ahead, behind: ahead < -0.3, distance };
}

/** The closest point of the cab's body box to (x, z), and the distance to it. */
export function closestOnBody(car, x, z) {
  const fx = Math.sin(car.heading),
    fz = -Math.cos(car.heading);
  const dx = x - car.x,
    dz = z - car.z;
  const along = Math.max(-CAR.halfLength, Math.min(CAR.halfLength, dx * fx + dz * fz));
  const across = Math.max(-CAR.halfWidth, Math.min(CAR.halfWidth, dx * -fz + dz * fx));
  const px = car.x + fx * along - fz * across,
    pz = car.z + fz * along + fx * across;
  return { x: px, z: pz, distance: Math.hypot(x - px, z - pz) };
}

/** Gain for distance from the listener: a chase camera sits about 6 m back. */
export const distanceGain = (d) => 1 / (1 + Math.max(0, d - 3) / 10);

export function createImpactTracker() {
  const keys = new Map();
  const started = [];
  const recent = [];
  const counts = Object.fromEntries(IMPACT_KINDS.map((k) => [k, 0]));
  const touching = new Map();
  const strikes = Array.from({ length: 4 }, () => ({ rise: 0, climb: 0, load: 0 }));
  let suppressed = 0,
    time = 0;

  function admit(event) {
    const prior = keys.get(event.key);
    let level = event.level;
    if (prior && time - prior.time < HOLD[event.kind]) {
      // One contact that keeps closing is not a new hit, unless it gets much harder.
      if (event.speed < 1.6 * prior.speed + 0.5) {
        prior.time = time;
        suppressed++;
        return null;
      }
      level *= 0.7;
    }
    keys.set(event.key, { time, speed: event.speed });
    const group = event.kind === 'curb' ? 'tyre' : 'body';
    while (started.length && time - started[0].time > Math.max(REPEAT_DEFAULT, BURST_S)) started.shift();
    const burst = started.filter((s) => s.group === group && time - s.time <= BURST_S).length;
    // The same key again soon (a bounce, a wheel on a kerb run) plays quieter.
    const window = REPEAT_S[event.kind] ?? REPEAT_DEFAULT;
    const again = started.filter((s) => s.key === event.key && time - s.time <= window).length;
    level *= REPEAT_GAIN ** again;
    if ((burst >= BURST[group] && level < 0.85) || level < AUDIBLE) {
      suppressed++;
      return null;
    }
    started.push({ time, key: event.key, group });
    const out = { ...event, level, repeat: again, time };
    counts[event.kind]++;
    recent.push(out);
    if (recent.length > 16) recent.shift();
    return out;
  }

  /**
   * One fixed tick. `before`/`car`: the cab at the start and end of the tick.
   * `prevSusp`/`susp`: the chassis. `contacts`: advanceCab's contact list (or
   * null). `obstacles`: the circles given to advanceCab (optional, for exact
   * masses and fixed posts). `viewer`: the camera; `inCar`: bonnet view.
   * Returns { events, scrape }.
   */
  function update({ before, car, prevSusp, susp, contacts = null, obstacles = null, viewer = null, inCar = false, dt = DT }) {
    time += dt;
    const events = [];
    const push = (e) => {
      const placed = placeSound(e.x, e.z, car, viewer, inCar);
      const admitted = admit({ ...e, ...placed });
      if (admitted) {
        admitted.gain = admitted.level * distanceGain(placed.distance);
        events.push(admitted);
      }
    };
    let scrape = null;
    const offer = (s) => {
      if (!scrape || s.speed * s.pressure > scrape.speed * scrape.pressure) scrape = s;
    };
    const bodyKeys = new Set();
    const bodies = new Map();
    if (obstacles) for (const o of obstacles) if (o.body) bodies.set(o.body.key, o.body);
    const [vx, vz] = worldVelocity(car);
    const fx = Math.sin(car.heading),
      fz = -Math.cos(car.heading);
    const local = (x, z) => [(x - car.x) * fx + (z - car.z) * fz, (x - car.x) * -fz + (z - car.z) * fx];
    // Bodies the solver exchanged momentum with.
    for (const c of contacts ?? []) {
      bodyKeys.add(c.key);
      const known = bodies.get(c.key);
      const mass =
        known?.breakSpeed !== undefined && c.speed < known.breakSpeed ? Infinity : (known?.mass ?? contactMass(c));
      const kind = bodyKind(mass, c.key);
      const reduced = Number.isFinite(mass) ? (M * mass) / (M + mass) : M;
      const e = CAR.bodyRestitution;
      const energy = 0.5 * reduced * c.speed * c.speed * (1 - e * e);
      const was = touching.get(c.key);
      const fresh = !was || time - was.time > EPISODE_S;
      const sliding = Math.abs((vx - (known?.vx ?? 0)) * c.tx + (vz - (known?.vz ?? 0)) * c.tz);
      const into = Math.abs(c.j) / M;
      touching.set(c.key, {
        time,
        kind,
        material: kind === 'streetcar' ? 'steel' : kind === 'cone' ? null : 'panel',
        local: local(c.x, c.z),
        n: [c.nx, c.nz],
        body: known ?? null,
        pressure: fresh ? clamp01(into / dt / 6) : was.pressure,
        pulse: fresh ? 0 : into,
        touch: was ? was.touch + 1 : 1,
      });
      if (c.speed < (kind === 'cone' ? 0.6 : 0.45)) continue;
      if (!fresh && (c.speed < REHIT || sliding > 2 * c.speed)) continue;
      push({ kind, key: c.key, speed: c.speed, energy, mass, level: impactLevel(kind, energy, c.speed), x: c.x, z: c.z, nx: c.nx, nz: c.nz, sliding });
    }
    // Walls, buildings and fixed posts.
    const touched = car.sinceContact === 0;
    const person = car.personBumps > before.personBumps && car.hits === before.hits;
    if (touched && !bodyKeys.size && !person) {
      const [ax, az] = worldVelocity(before);
      const dvx = vx - ax,
        dvz = vz - az,
        dv = Math.hypot(dvx, dvz);
      const collision = Math.max(0, dv - TIRE_DV);
      const was = touching.get('fixed');
      const fresh = !was || time - was.time > EPISODE_S;
      const counted = car.hits > before.hits;
      // A fixed circle (a pole, a bollard, a hydrant) the box now rests against.
      let post = null;
      for (const o of obstacles ?? []) {
        if (o.body || o.person) continue;
        const near = closestOnBody(car, o.x, o.z);
        const gap = near.distance - o.r;
        if (gap < 0.12 && (!post || gap < post.gap))
          post = { x: near.x, z: near.z, gap, nx: (near.x - o.x) / (near.distance || 1), nz: (near.z - o.z) / (near.distance || 1) };
      }
      // A light body barely changes the cab's velocity: a counted hit on one
      // came from the way the cab was going.
      const going = Math.hypot(ax, az);
      const n = post
        ? [post.nx, post.nz]
        : collision > 0.15
          ? [dvx / dv, dvz / dv]
          : (was?.n ?? (counted && going > 0.5 ? [-ax / going, -az / going] : null));
      if (n) {
        const [nx, nz] = n;
        let px, pz;
        if (post) {
          px = post.x;
          pz = post.z;
        } else {
          // The point of the body's box furthest into the surface.
          const reach = CAR.halfLength * Math.abs(nx * fx + nz * fz) + CAR.halfWidth * Math.abs(-nx * fz + nz * fx);
          px = car.x - nx * reach;
          pz = car.z - nz * reach;
        }
        let kind = post ? 'post' : 'wall';
        // Without the contact list, the velocity change against the closing
        // speed still tells the struck mass: a wall takes all of it (1 + e), a
        // cone almost none. m / (M + m) = dv / ((1 + e) v).
        // A wall gives 0.8 to 0.88, a 1.5 t car 0.52, a 2.5 t van 0.64.
        if (contacts === null && counted && car.impactSpeed > 0) {
          const share = dv / ((1 + CAR.bodyRestitution) * car.impactSpeed);
          if (share < 0.66) kind = bodyKind((M * share) / (1 - share));
        }
        const into = Math.max(0, dvx * nx + dvz * nz);
        const normalSpeed = vx * nx + vz * nz;
        const sliding = Math.hypot(vx - normalSpeed * nx, vz - normalSpeed * nz);
        const speed = counted ? car.impactSpeed : collision;
        touching.set('fixed', {
          time,
          kind,
          material: kind === 'post' ? 'post' : kind === 'wall' ? 'concrete' : kind === 'cone' ? null : 'panel',
          local: local(px, pz),
          n,
          body: null,
          pressure: fresh ? clamp01(into / dt / 6) : was.pressure,
          pulse: fresh ? 0 : into,
          touch: was && !fresh ? was.touch + 1 : 1,
        });
        const onset = before.sinceContact > 0;
        if ((counted || (onset && collision > 0.6)) && (fresh || speed >= REHIT)) {
          const fixed = kind === 'wall' || kind === 'post';
          const share = fixed ? 1 : Math.min(0.95, dv / ((1 + CAR.bodyRestitution) * speed));
          const mass = fixed ? Infinity : (M * share) / (1 - share);
          const e = fixed ? (speed > CAR.restitutionMin ? CAR.restitution : 0) : CAR.bodyRestitution;
          const energy = 0.5 * (fixed ? M : M * share) * speed * speed * (1 - e * e);
          push({ kind, key: 'fixed', speed, energy, mass, level: impactLevel(kind, energy, speed), x: px, z: pz, nx, nz, sliding });
        }
      }
    }
    // The strongest sliding contact sounds as one scrape. Between touches it
    // follows the cab, at the same place on the body, while the cab still slides.
    for (const [key, t] of touching) {
      const age = time - t.time;
      if (age > EPISODE_S) {
        touching.delete(key);
        continue;
      }
      if (!t.material || age > SCRAPE_HOLD_S) continue;
      const [nx, nz] = t.n;
      const rvx = vx - (t.body?.vx ?? 0),
        rvz = vz - (t.body?.vz ?? 0);
      const across = rvx * nx + rvz * nz;
      const sliding = Math.hypot(rvx - across * nx, rvz - across * nz);
      if (sliding < 0.6) continue;
      // The mean force into the surface over the episode, as a share of 6 m/s².
      t.pressure += (clamp01(t.pulse / dt / 6) - t.pressure) * (1 - Math.exp(-dt / 0.12));
      const x = car.x + fx * t.local[0] - fz * t.local[1],
        z = car.z + fz * t.local[0] + fx * t.local[1];
      offer({ material: t.material, key, speed: sliding, pressure: Math.max(0.25, t.pressure), pulse: t.pulse, x, z });
      t.pulse = 0;
    }
    // The floor or a bumper sliding on a kerb or step (kerb-physics.mjs): a scrape on stone.
    const floor = susp.kerb?.floor ?? 0;
    if (floor > 0 && (susp.kerb.slide ?? 0) >= 0.6)
      offer({ material: 'concrete', key: 'floor', speed: susp.kerb.slide, pressure: Math.max(0.25, clamp01(floor / (M * 9.81))), pulse: 0, x: car.x, z: car.z });
    // Tyres at curb faces: the hub's vertical velocity change, summed over the
    // ticks of one strike, gives its speed. It sounds when the strike ends.
    const sin = Math.sin(car.heading),
      cos = Math.cos(car.heading);
    for (let i = 0; i < 4; i++) {
      const jump = susp.wheelVelocity[i] - prevSusp.wheelVelocity[i];
      const strike = strikes[i];
      if (jump > STRIKE_STEP) {
        strike.rise += jump;
        strike.climb += susp.supports[i] - prevSusp.supports[i];
        strike.load = Math.max(strike.load, susp.normalLoad[i]);
        continue;
      }
      if (strike.rise >= STRIKE_MIN && strike.load > 1.25) {
        const [right, rear] = wheelOffsets[i];
        push({
          kind: 'curb',
          key: 'wheel-' + i,
          wheel: i,
          sub: strike.climb > 0.03 ? 'climb' : 'drop',
          speed: strike.rise,
          energy: 0.5 * 38 * strike.rise * strike.rise,
          mass: 38,
          level: impactLevel('curb', 0, strike.rise),
          x: car.x + cos * right - sin * rear,
          z: car.z + sin * right + cos * rear,
        });
      }
      strike.rise = strike.climb = strike.load = 0;
    }
    if (car.grounded && !before.grounded && car.landingSpeed > 1.2)
      push({
        kind: 'landing',
        key: 'landing',
        speed: car.landingSpeed,
        energy: 0.5 * M * car.landingSpeed ** 2,
        mass: M,
        level: impactLevel('landing', 0, car.landingSpeed),
        jump: (before.airTicks ?? 0) * DT >= TOUCHDOWN.air,
        x: car.x,
        z: car.z,
      });
    if (scrape) {
      const placed = placeSound(scrape.x, scrape.z, car, viewer, inCar);
      scrape = { ...scrape, ...placed, gain: distanceGain(placed.distance) };
    }
    return { events, scrape };
  }
  function reset() {
    keys.clear();
    touching.clear();
    started.length = recent.length = 0;
    for (const s of strikes) s.rise = s.climb = s.load = 0;
  }
  return {
    update,
    reset,
    info: () => ({ counts: { ...counts }, suppressed, recent: recent.map((e) => ({ ...e })) }),
  };
}
