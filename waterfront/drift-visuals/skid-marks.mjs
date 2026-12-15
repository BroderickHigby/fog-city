// Drift visuals (trailer pass, 2026-11-30): the rubber a drifting car leaves on the road. Pure: no
// three.js, no DOM, no clock (the caller hands `now`). Render time only: nothing here feeds the sim.
//
// What real drift marks look like (photographs of drift events and street corners): two dark bands from
// the rear tyres, wider than a rolling tyre's because the tyre slides across its own width, fine lines
// along them from the tread; darker where the slide was harder; the fronts leave only a faint pair at full
// lock; they lie on the asphalt and follow its slope; none on grass, sand or water (the tyre tears the turf
// instead, and that is not drawn); on a wet road they are faint. They stay a long time in the real street;
// in the game each one fades out over a minute so the street does not fill up.
//
// A mark: { x, y, z (its middle), ax, ay, az (unit vector along it), len, width, strength (0..1), born }.

export const SKID = Object.freeze({
  /** The ring of marks in the street at once (one instanced draw); the oldest goes first. */
  count: 6144,
  /** s: a mark keeps its full strength for `hold`, then fades out by `life` (smoothstep). */
  hold: 6, life: 60,
  /** m: a mark is laid when its wheel has come at least `min` (at most `max`: a jump or a reset breaks the line).
   * Each mark runs `overlap` m longer than its step (half at each end) and its ends fade over that length
   * (skid-marks-view.js), so where two marks meet the two fades add up to the mark's own darkness: no darker
   * band and no gap at every joint (vehicle-effects, 2026-12-15: 0.03 m of plain overlap drew a dark seam
   * across the line every 0.6 to 2.4 m), and a line starts and ends soft. */
  min: .6, max: 2.4, overlap: .16,
  /** m: a fresh line darkens over its first `onset` m (from `onsetFrom` of its strength), as the rubber
   * builds up while a slide begins. */
  onset: 1.5, onsetFrom: .35,
  /** m over ground(x, z): the drawn asphalt stands about 0.15 m over it and junctions about 0.22 (src/render/tile-geometry.ts
   * ROAD_LIFT); the view also pulls each mark `pull` m toward the camera, so it wins over junctions and paint. */
  lift: .18, pull: .3,
  /** m: a band's width by the slip angle (a rolling tyre, then wider as it slides across its own width). */
  width: Object.freeze([.22, .34]),
  strength: Object.freeze({
    least: .38, // the lightest rear mark of a held drift
    slip: Object.freeze([.18, .62]), // rad: from the lightest to the darkest
    speed: Object.freeze([6, 18]), // m/s: a slow slide marks less
    level: .06, // added per drift level (0..3): the long slides are the dark ones
    front: .38, // the fronts' share, and only past frontSlip
    frontSlip: .42,
    wet: .6, // the share a fully wet road takes off
  }),
  /** Surfaces that take a mark (driving-surface.mjs kinds). */
  surfaces: Object.freeze(['pavement']),
});

// (the wheels, metres from the car's centre: as tyre-smoke.mjs and fx.js)
const REAR = 1.33, FRONT = 1.3, TRACK = .78;
const ramp = (a, b, x) => Math.min(1, Math.max(0, (x - a) / (b - a)));
const smooth = (a, b, x) => { const t = ramp(a, b, x); return t * t * (3 - 2 * t); };

/** The slip angle (rad) of a car pose { speed, lateral }. */
export const slipOf = (car) => Math.atan2(Math.abs(car.lateral ?? 0), Math.max(1, Math.abs(car.speed ?? 0)));

/** A mark's opacity share at `age` s (the same curve the shader draws): full, then gone by SKID.life. */
export function markAlpha(age, strength = 1) {
  if (!(age >= 0)) return 0;
  return strength * (1 - smooth(SKID.hold, SKID.life, age));
}

/** How dark a wheel's mark is (0..1): slip, speed, drift level, front or rear, the road's water film. */
export function markStrength({ slip = 0, speed = 0, level = 0, front = false, wet = 0 } = {}) {
  const K = SKID.strength;
  if (front && slip < K.frontSlip) return 0;
  const s = (K.least + (1 - K.least) * smooth(K.slip[0], K.slip[1], slip)) * (.45 + .55 * ramp(K.speed[0], K.speed[1], speed));
  const v = Math.min(1, s + K.level * Math.max(0, Math.min(3, level))) * (front ? K.front : 1) * (1 - K.wet * Math.min(1, Math.max(0, wet)));
  return Math.max(0, Math.min(1, v));
}

/** A band's width (m) at a slip angle. */
export function markWidth(slip) { return SKID.width[0] + (SKID.width[1] - SKID.width[0]) * smooth(.05, .6, slip); }

/** A fixed pseudo-random 0..1 for the n-th mark (no Math.random: the same drive lays the same marks). */
const jitter = (n) => { const v = Math.sin(n * 12.9898 + 78.233) * 43758.5453; return v - Math.floor(v); };

export function createSkids() { return { last: new Map(), laid: 0, refused: 0 }; }

/** A car stops marking: its lines start afresh next time (no mark across the gap). */
export function liftSkids(sk, key) { for (const id of [...sk.last.keys()]) if (id.startsWith(key + ':')) sk.last.delete(id); }

/**
 * One drawn frame of a car's wheels. car: { x, y, z, heading, speed, lateral }; opts: { drifting, level, wet,
 * now (s), ground(x, z) (road height), surface(x, z) (a driving-surface kind, or null: everything is road) }.
 * Returns the new marks (0 to 4).
 */
export function layMarks(sk, key, car, { drifting = false, level = 0, wet = 0, now = 0, ground = null, surface = null } = {}) {
  if (!drifting) { liftSkids(sk, key); return []; }
  const out = [], slip = slipOf(car), speed = Math.hypot(car.speed ?? 0, car.lateral ?? 0);
  const fx = Math.sin(car.heading), fz = -Math.cos(car.heading);
  const wheels = [[-REAR, -TRACK, false], [-REAR, TRACK, false], [FRONT, -TRACK, true], [FRONT, TRACK, true]];
  for (let k = 0; k < 4; k++) {
    const [along, side, front] = wheels[k], id = key + ':' + k;
    const strength = markStrength({ slip, speed, level, front, wet });
    const x = car.x + fx * along - fz * side, z = car.z + fz * along + fx * side;
    const onRoad = !surface || SKID.surfaces.includes(surface(x, z) ?? 'pavement');
    if (strength <= 0 || !onRoad) { if (!onRoad) sk.refused++; sk.last.delete(id); continue; }
    const y = (ground ? ground(x, z) : car.y ?? 0) + SKID.lift;
    const last = sk.last.get(id);
    if (!last) { sk.last.set(id, { x, y, z, strength, run: 0 }); continue; }
    const dx = x - last.x, dy = y - last.y, dz = z - last.z, flat = Math.hypot(dx, dz);
    if (flat < SKID.min) continue;
    let run = 0;
    if (flat <= SKID.max) {
      const len = Math.hypot(dx, dy, dz);
      run = (last.run ?? 0) + len;
      const onset = SKID.onsetFrom + (1 - SKID.onsetFrom) * smooth(0, SKID.onset, (last.run ?? 0) + len / 2);
      out.push({ x: (x + last.x) / 2, y: (y + last.y) / 2, z: (z + last.z) / 2, ax: dx / len, ay: dy / len, az: dz / len,
        // (a little patchiness from mark to mark, as rubber goes down unevenly: +-12 %)
        len: len + SKID.overlap, width: markWidth(slip), strength: Math.min(1, (strength + last.strength) / 2 * onset * (.88 + .24 * jitter(sk.laid))), born: now });
      sk.laid++;
    }
    sk.last.set(id, { x, y, z, strength, run });
  }
  return out;
}

/**
 * The review hook (?perf&skidDemo=x,y,z,heading[,gx,gz]): the marks of a drift laid at once for a still
 * camera (skid-marks-view.js), or []. A car at 17 m/s held at 0.5 rad of slip round a 15 m bend to the left,
 * from (x, z) on the road at height y (rising gx and gz m a metre east and south), travelling along
 * `heading` at first.
 */
export function demoDrift(search) {
  if (typeof search !== 'string' || !search) return [];
  const q = new URLSearchParams(search);
  if (!q.has('perf') || !q.has('skidDemo')) return [];
  const v = q.get('skidDemo').split(',').map(Number);
  if (v.length < 4 || !v.every(Number.isFinite)) return [];
  const [x0, y, z0, h0, gx = 0, gz = 0] = v, sk = createSkids(), out = [], speed = 17, slip = .5, radius = 15, dt = 1 / 60;
  const ground = (px, pz) => y + gx * (px - x0) + gz * (pz - z0);
  let x = x0, z = z0, way = h0;
  for (let t = 0; t < 1.3; t += dt) {
    // (the nose points into the bend by the slip angle; the car moves along its path)
    out.push(...layMarks(sk, 'demo', { x, z, heading: way - slip, speed: speed * Math.cos(slip), lateral: speed * Math.sin(slip) }, { drifting: true, level: 2, now: 0, ground }));
    x += Math.sin(way) * speed * dt; z -= Math.cos(way) * speed * dt;
    way -= speed * dt / radius;
  }
  return out;
}
