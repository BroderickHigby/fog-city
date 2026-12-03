// A realistic one-car wreck for the trailer (owner's review, 2026-12-01: "it just goes from like left side
// to right side ... it's supposed to look like a real wreck"). Pure: no three.js, no DOM, no clock.
//
// The wreck is one deterministic simulation (a fixed seed and a fixed step), so every take is the same:
//  1. cruise: the car holds its lane at speed;
//  2. clip: it drifts left, its left front catches the kerb (sparks) and throws the car back off it, the nose
//     kicks right, then the rear steps out: the car yaws hard left and slides sideways down the road;
//  3. trip: sideways at speed, the leading wheel rims dig into the road and the car trips;
//  4. roll: a rigid box (the car's body, its real width and height about its centre of mass) under
//     gravity, with impulse contacts on its four edges (restitution, Coulomb friction): it leaves the
//     ground, lands on its side and roof, bounces, sheds energy at each hit and slides on its body;
//  5. rest: it settles on a face (its roof or a side) and stays: the car is out of the race.
//
// Frame: `a` metres along the road (the race route's s), `c` metres right of the route line, `h` the centre of
// mass over the road. Yaw `psi` is the body's heading relative to the road (+ clockwise, as compass headings);
// roll `theta` is about the body's long axis (+ the right side up, as suspension.mjs roll).
// Events: { t, kind: 'clip' | 'trip' | 'hit' | 'rest', a, c, h, face, speed } for sparks, debris and the sound.

const G = 9.81;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const TAU = Math.PI * 2;

/** A small seeded generator (mulberry32): the same numbers for the same seed. */
export function seeded(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// The body box about its centre of mass (as suspension.mjs TUMBLE: half width, below to the tyre contact,
// above to the roof) and its roll inertia per unit mass.
export const BODY = Object.freeze({ halfWidth: .92, below: .55, above: .95, halfLength: 2.25, k2: .5, pivot: .205 });

// (chosen by a search over speed, bounce, trip yaw, dig and lift: 2.5 rolls, onto its roof, at rest 4.9 s after
// the clip, across the left and middle lanes)
export const WRECK = Object.freeze({
  seed: 2812,
  speed: 31, // m/s at the clip (70 mph)
  lane: -3.6, // m: his lane (left lane of the carriageway)
  kerb: -7.3, // m: the left kerb's face
  cruise: 2.0, // s of cruise before the clip (the 2 s handle)
  edge: .9, // s over which he drifts left onto the kerb
  tuck: .2, // s the nose tucks toward the kerb after the clip
  tuckRate: .9, // rad/s: the kerb kicks the nose right first
  snapRate: -3.4, // rad/s: then the rear steps out: the nose swings left, the car goes sideways
  tripYaw: -1.35, // rad: he trips once the body is this far round (77 degrees)
  scrub: .55, // g: the tyres scrubbing sideways before the trip
  dig: .45, // share of the leading edge's sideways speed the rims kill at the trip
  lift: .4, // m/s up from the kerb and the dig
  restitution: .22,
  bodyMu: .5, // body on asphalt
  digMu: 1.2, digFrom: 5, // the edges dig in (rims, pillars, door sills) while it still slides faster than digFrom m/s
  bounce: 3.5, // m/s across: the kerb throws the car back off it
  yawAfter: .12, // rad/s of yaw left at the trip (the spin goes on while it rolls)
  yawDamp: .9, // 1/s on the ground
  step: 1 / 1200, // s
  most: 9, // s of wreck after the clip simulated at most
  // (the stunt layer, trailer only, &stunt=1: trailer notes v3 item A, "the car turns as one rigid block at a constant rate".
  // hitKeep: [lo, hi] share of the roll rate a hard hit leaves (seeded each hit; never more than it had): the roll slows hit by
  // hit; null: as before)
  hitKeep: null,
});

/** The stunt layer's wreck (trailer only): the same clip and trip, a lower first flight, the roll rate cut at each hit. */
export const STUNT_WRECK = Object.freeze({ hitKeep: Object.freeze([0.62, 0.8]) });

/** The body's four edges in the roll plane, about the centre of mass: [u (right), y (up)]. */
const EDGES = [[BODY.halfWidth, -BODY.below], [-BODY.halfWidth, -BODY.below], [BODY.halfWidth, BODY.above], [-BODY.halfWidth, BODY.above]];

/** The face the body lies on for roll angle theta: 'wheels', 'right' (right side down), 'roof', 'left'. */
export function faceOf(theta) {
  const k = ((Math.round(theta / (Math.PI / 2)) % 4) + 4) % 4;
  return ['wheels', 'left', 'roof', 'right'][k];
}

/**
 * Simulate the wreck. opts: { ...WRECK overrides, a0 (route metre at the start of the cruise) }.
 * Returns { frames: [{ t, a, c, h, psi, theta, pitch, v, contact, scrape }], events, clipAt, tripAt, restAt,
 *   turns (full rolls), face (the rest face), rest: { a, c, psi } } with frames every 1/240 s.
 */
export function simulateWreck(opts = {}) {
  const P = { ...WRECK, ...opts };
  const rand = seeded(P.seed);
  const dt = P.step, out = [], events = [];
  const every = Math.round(1 / 240 / dt);
  const restH = BODY.below; // the centre of mass over the road, upright on its tyres (springs at rest)
  // state: a, c along / across the road; va, vc; h, vy; psi, r (yaw rate); theta, w (roll rate); pitch
  let a = P.a0 ?? 0, c = P.lane, va = P.speed, vc = 0, h = restH, vy = 0, psi = 0, r = 0, theta = 0, w = 0, pitch = 0;
  let phase = 'cruise', t = 0, clipAt = P.cruise, tripAt = null, restAt = null, still = 0, lastHit = -1;
  const edgeFrom = clipAt - P.edge, edgeTo = P.kerb + BODY.halfWidth + .05;
  const wobble = (rand() - .5) * .3; // the spin's own twist after the trip (seeded)
  let scrape = 0, contact = false;
  const total = P.cruise + P.most;
  for (let i = 0; t < total; i++) {
    t = i * dt;
    scrape = 0; contact = false;
    if (phase === 'cruise') {
      // He holds his lane, then eases left toward the kerb over the last `edge` s.
      const k = clamp((t - edgeFrom) / P.edge, 0, 1), s = k * k * (3 - 2 * k);
      const cNext = P.lane + (edgeTo - P.lane) * s;
      vc = (cNext - c) / dt; c = cNext; a += va * dt;
      psi = Math.atan2(vc, va) * .8;
      if (t >= clipAt) { phase = 'tuck'; r = P.tuckRate; vc = P.bounce; events.push({ t, kind: 'clip', a, c: P.kerb, h: .2, face: 'wheels', speed: va }); }
    } else if (phase === 'tuck' || phase === 'snap') {
      // The kerb kicks the nose right, then the rear steps out and the nose swings left. The tyres
      // still steer the velocity a little (it bends with the yaw) and scrub speed off as the car goes sideways.
      if (phase === 'tuck' && t >= clipAt + P.tuck) phase = 'snap';
      const want = phase === 'tuck' ? P.tuckRate : P.snapRate;
      r += clamp(want - r, -14 * dt, 14 * dt);
      psi += r * dt;
      const v = Math.hypot(va, vc), dir = Math.atan2(vc, va);
      const slip = psi - dir;
      const bend = phase === 'tuck' ? -.2 : .12; // rad/s the velocity follows the nose
      const nd = dir + bend * Math.sign(r) * Math.min(1, Math.abs(Math.sin(slip)) * 3) * dt;
      const nv = Math.max(0, v - P.scrub * G * Math.abs(Math.sin(slip)) * dt);
      va = nv * Math.cos(nd); vc = nv * Math.sin(nd);
      // (the kerb holds the car off it: no further left than its face)
      a += va * dt; c = Math.max(c + vc * dt, P.kerb + BODY.halfWidth * Math.abs(Math.cos(psi)) + BODY.halfLength * Math.abs(Math.sin(psi)) * .2);
      if (Math.abs(Math.sin(slip)) > .25) scrape = .15; // (tyre smoke, a little)
      if (phase === 'snap' && psi <= P.tripYaw) {
        phase = 'roll'; tripAt = t;
        // The trip: the body-frame sideways speed; the leading lower edge digs in and kills `dig` of its speed.
        const vu = va * Math.cos(psi) * 0 + (-va * Math.sin(psi) + vc * Math.cos(psi)); // velocity along the body's right
        const lead = vu < 0 ? 1 : 0; // sliding left: the left lower edge leads
        const [eu, ey] = rot(EDGES[lead], theta);
        const vpu = vu - w * ey;
        const jt = -P.dig * vpu / (1 + ey * ey / BODY.k2);
        w += (-ey * jt) / BODY.k2;
        vy += P.lift;
        const vu2 = vu + jt, vw = va * Math.cos(psi) + vc * Math.sin(psi);
        // back to road axes: body right = (-sin psi along, cos psi across) in (a, c); body forward = (cos psi, sin psi)
        va = vw * Math.cos(psi) - vu2 * Math.sin(psi); vc = vw * Math.sin(psi) + vu2 * Math.cos(psi);
        r = Math.sign(r) * P.yawAfter + wobble;
        events.push({ t, kind: 'trip', a, c, h, face: 'wheels', speed: Math.hypot(va, vc) });
      }
    } else if (phase === 'roll' || phase === 'rest') {
      // The rigid box in the roll plane (u: the body's right, y: up); the body's forward speed rides along.
      let vu = -va * Math.sin(psi) + vc * Math.cos(psi), vw = va * Math.cos(psi) + vc * Math.sin(psi);
      vy -= G * dt;
      h += vy * dt; theta += w * dt; psi += r * dt;
      // contacts: every edge under the road
      let lowest = 0, jnSum = 0, hitNow = false;
      const w0 = w;
      for (let pass = 0; pass < 2; pass++) for (const e of EDGES) {
        const [ru, ry] = rot(e, theta);
        const depth = h + ry;
        if (depth > 0) continue;
        contact = true;
        lowest = Math.min(lowest, depth);
        const vpu = vu - w * ry, vpy = vy + w * ru;
        if (vpy >= 0) continue;
        const ePart = -vpy > 1.2 ? P.restitution : 0;
        const jn = -(1 + ePart) * vpy / (1 + ru * ru / BODY.k2);
        let jt = -vpu / (1 + ry * ry / BODY.k2);
        const mu = Math.abs(vpu) > P.digFrom ? P.digMu : P.bodyMu;
        jt = clamp(jt, -mu * jn, mu * jn);
        vu += jt; vy += jn; w += (ru * jn - ry * jt) / BODY.k2;
        jnSum += jn;
        if (-vpy > 2.2 && t - lastHit > .08) {
          lastHit = t;
          events.push({ t, kind: 'hit', a, c, h, face: faceOf(theta), speed: -vpy, slide: Math.abs(vpu), w: w0 });
          hitNow = true;
        }
      }
      if (lowest < 0) h -= lowest;
      // (stunt layer: the hit takes roll out of it: never more after a hit than before, and a seeded share less)
      if (hitNow && P.hitKeep) {
        const keep = P.hitKeep[0] + (P.hitKeep[1] - P.hitKeep[0]) * rand();
        w = Math.sign(w || w0) * Math.min(Math.abs(w), Math.abs(w0)) * keep;
        events[events.length - 1].wAfter = w;
      }
      // the body's forward speed and the yaw: friction from the same normal impulses
      if (jnSum > 0) {
        const dv = Math.min(Math.abs(vw), P.bodyMu * jnSum);
        vw -= Math.sign(vw) * dv;
        r *= Math.exp(-P.yawDamp * dt * 4);
        const slideV = Math.hypot(vu, vw);
        if (faceOf(theta) !== 'wheels' && slideV > 2.5) scrape = clamp(slideV / 14, 0, 1);
      }
      va = vw * Math.cos(psi) - vu * Math.sin(psi); vc = vw * Math.sin(psi) + vu * Math.cos(psi);
      a += va * dt; c += vc * dt;
      // the small pitch of a real roll: the body twists a little as it goes over (seeded, eases off at rest)
      pitch = Math.sin(theta * .5 + wobble * 3) * .12 * clamp(Math.abs(w) / 6, 0, 1);
      const v = Math.hypot(va, vc);
      if (phase === 'roll' && contact && v < .35 && Math.abs(w) < .6 && Math.abs(vy) < .5) {
        // it lies on a face: settle it there
        still += dt;
        if (still > .25) { phase = 'rest'; restAt = t; events.push({ t, kind: 'rest', a, c, h, face: faceOf(theta), speed: v }); }
      } else if (phase === 'roll') still = 0;
      if (phase === 'rest') {
        // (the last of it: onto the face, flat, no slide)
        const face = Math.round(theta / (Math.PI / 2)) * (Math.PI / 2);
        theta += (face - theta) * Math.min(1, 6 * dt); w *= Math.exp(-10 * dt); va *= Math.exp(-8 * dt); vc *= Math.exp(-8 * dt); r *= Math.exp(-8 * dt);
        pitch *= Math.exp(-6 * dt);
      }
    }
    if (i % every === 0) out.push({ t: +t.toFixed(5), a, c, h, psi, theta, pitch, v: Math.hypot(va, vc), contact, scrape, phase });
  }
  const last = out[out.length - 1];
  return { frames: out, events, clipAt, tripAt, restAt, turns: Math.abs(last.theta) / TAU, face: faceOf(last.theta),
    rest: { a: last.a, c: last.c, psi: last.psi, theta: last.theta }, params: P };
}

/** An edge [u, y] turned by theta about the centre of mass. */
function rot([u, y], theta) {
  const cs = Math.cos(theta), sn = Math.sin(theta);
  return [u * cs - y * sn, u * sn + y * cs];
}

/** The wreck's state at time t (s from the start of the cruise), linear between the stored frames. */
export function wreckAt(sim, t) {
  const f = sim.frames, dt = f.length > 1 ? f[1].t - f[0].t : 1;
  const x = clamp(t / dt, 0, f.length - 1), i = Math.min(f.length - 2, Math.floor(x)), u = x - i;
  const p = f[i], q = f[i + 1] ?? p;
  const mix = (k) => p[k] + (q[k] - p[k]) * u;
  return { t, a: mix('a'), c: mix('c'), h: mix('h'), psi: mix('psi'), theta: mix('theta'), pitch: mix('pitch'), v: mix('v'),
    scrape: Math.max(p.scrape, q.scrape), contact: p.contact || q.contact, phase: q.phase };
}

/**
 * The drawn pose of the car for vehicle.js update(c, susp): the chassis at (x, y, z) with only its heading,
 * the body turned by roll and pitch about its pivot, placed so the centre of mass is where the wreck has it.
 * road: { x, z, heading } (the route's pose at `a`, `c`), ground: the road height there.
 * Returns { car: { x, y, z, heading, pitch: 0, roll: 0, steer: 0, speed, lateral, grounded }, roll, pitch, offset }.
 */
export function drawnPose(w, road, ground) {
  const heading = road.heading + w.psi;
  // The body is turned about its origin (chassis y + pivot): roll about z (the long axis), pitch about x.
  // Centre of mass in the body's own frame: (0, below - pivot, 0) over the origin.
  const k = BODY.below - BODY.pivot;
  const cr = Math.cos(w.theta), sr = Math.sin(w.theta), cp = Math.cos(w.pitch), sp = Math.sin(w.pitch);
  // three.js Euler XYZ on the body (pitch about x, then roll about z): R = Rx(pitch) Rz(roll); R (0, k, 0):
  const lx = -k * sr, ly = k * cr * cp, lz = k * cr * sp;
  // the chassis turns only by the heading: local x is the right (cos h, sin h), local z the back (-sin h, cos h)
  const rx = Math.cos(heading), rz = Math.sin(heading), bx = -Math.sin(heading), bz = Math.cos(heading);
  const cx = road.x - (rx * lx + bx * lz), cz = road.z - (rz * lx + bz * lz);
  const cy = ground + w.h - ly - BODY.pivot; // vehicle.js: chassis y = c.y + pivot
  const grounded = w.phase === 'rest' || (w.contact && Math.cos(w.theta) > .7);
  return { car: { x: cx, y: cy, z: cz, heading, pitch: 0, roll: 0, steer: 0, speed: w.v, lateral: 0, yawRate: 0, grounded }, roll: w.theta, pitch: w.pitch, offset: 0 };
}

/** The car's footprint at rest (for the taxi's line): the across-road span [cMin, cMax] of the body. */
export function restSpan(sim) {
  const { c, psi, theta } = sim.rest;
  const along = BODY.halfLength, across = Math.abs(Math.cos(theta)) > .7 ? BODY.halfWidth : (BODY.below + BODY.above) / 2;
  const half = Math.abs(Math.sin(psi)) * along + Math.abs(Math.cos(psi)) * across;
  return [c - half, c + half];
}
