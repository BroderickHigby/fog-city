// The stunt layer for trailer takes (owner's notes on assembly v3, item A: "the cars fall or crash in too much of a
// weird way and fake"). Trailer only: it is read by the trailer presets under &stunt=1 and by nothing in normal play.
// Pure: no three.js, no DOM, no clock.
//
// A jump, as real stunt cars do it (stunt-show and rally-crest footage, frame by frame):
//  - over the crest the front wheels leave first while the rear springs still push: the nose drops 6 to 10 degrees
//    in the air; the wheels hang at full droop the moment the load comes off them;
//  - the front wheels touch first; the front springs go to the bump stops and the body pitches nose down onto
//    them; the rear comes down; one or two bounces, each smaller; a hard landing scrapes the floor or the bumper
//    (sparks) and throws up dust;
//  - no two cars fly alike: each has its own speed, height, attitude and line.
// The body: a half car in heave, pitch and roll on four corner springs (droop and bump travel as suspension.mjs),
// with stiff bump stops, under real gravity. The way along the road comes from the scripted run (field.mjs); the
// layer works out the height, the attitude, the wheels and the events (touch, floor, dust) at 1/240 s.

const G = 9.81, DEG = Math.PI / 180;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const smooth = (x) => { const k = clamp(x, 0, 1); return k * k * (3 - 2 * k); };

/** The layer's numbers. Corners as suspension.mjs wheelOffsets: FL, FR, RL, RR ([right, back] m). */
export const STUNT_LAYER = Object.freeze({
  corners: Object.freeze([[-0.82, -1.33], [0.82, -1.33], [-0.82, 1.33], [0.82, 1.33]]),
  hz: 1.45, // the body's bounce on its springs (Hz): a road car, 1.2 to 1.6
  zeta: 0.3, // damping ratio of the springs (bump); rebound is `rebound` times that: one or two bounces after a hard landing
  rebound: 1.3,
  pitchR: 1.25, rollR: 0.62, // m: radii of gyration in pitch and in roll
  droop: 0.115, bump: 0.11, // m of wheel travel each way from the ride height (suspension.mjs, driving-pose.mjs wheelTravel)
  stop: 18, stopDamp: 1.4, stopBack: 0.5, // the bump stops: stiffness as a multiple of the spring's, damping ratio; the share of
  // their force they give back as they open (rubber: most of a landing's energy goes into it)
  floorBack: 0.5, // share of the closing speed the tyres give back when the floor and the stops are hit
  floor: 0.14, // m of compression past which the floor and the front bumper touch the road (the stops and the tyres give)
  touch: 0.6, // m/s down at a corner: a touch is an event (dust)
  spark: 2.2, // m/s down at the stop: sparks off the bumper and the floor
  step: 1 / 240,
});

/**
 * Each car's stunt, by its id (the field's cars, field.mjs FIELD). land: degrees nose down against the road where it
 * lands (the nose drops in the air from its pitch at take-off to that: about 9 to 12 degrees here; or `drop`: degrees); roll, yaw: degrees of roll and yaw the car picks up in the air (and corrects after it lands);
 * v, delay: the run (m/s; s after the taxi reaches the lip: gaps of 0.2 to 0.5 s); hard: the bumper strikes.
 */
export const STUNT_FIELD = Object.freeze([
  { id: 'dax', delay: 1.25, v: 33, land: 4, roll: 2.5, yaw: 2 },
  { id: 'priya', delay: 1.6, v: 30.5, land: 2.6, roll: -2, yaw: -1.5 },
  { id: 'juno', delay: 2.05, v: 29, land: 3.5, roll: 1.5, yaw: 0 },
  // (the heavy one: fast and steep, it hits the road with its floor and the bumper: sparks)
  { id: 'moss', delay: 2.4, v: 31, land: 6.5, roll: -1, yaw: 1, hard: true },
  { id: 'tobias', delay: 2.85, v: 28, land: 3, roll: 1, yaw: -1 },
  { id: 'lark', delay: 3.15, v: 28.5, land: 4, roll: -1.5, yaw: 0 },
  // (lands at an angle: one side down first, the nose off its line, and corrects)
  { id: 'wes', delay: 3.6, v: 30, land: 2.5, roll: 6.7, yaw: 9 },
].map((s) => Object.freeze(s)));

/** The field (field.mjs FIELD) with each car's stunt run: speed and delay from STUNT_FIELD, the rest as it was. */
export function stuntField(field, stunts = STUNT_FIELD) {
  return field.map((f) => { const s = stunts.find((q) => q.id === f.id); return Object.freeze(s ? { ...f, delay: s.delay, v: s.v, stunt: s } : f); });
}

/** The flight over the shot's crest: the first long one that ends after the car's lip time (a car may hop at a crossing before it). */
export const crestFlight = (flights, tLip = -Infinity) => flights.find((f) => f.t1 - f.t0 > 0.4 && f.t1 > tLip);
/**
 * The stunt over a scripted run. run: field.mjs fieldPlan()'s run ({ poses: [{ t, x, z, heading, slip, ... }] }, the way
 * along the road); ground(x, z); stunt: the car's STUNT_FIELD entry. Returns { frames: [{ t, y, pitch, roll, yaw,
 * wheels: [4] (travel, m: + up into the arch), air, floor }], events: [{ t, kind: 'off'|'touch'|'floor' (into the stops)|'scrape' (the floor on the road), corner,
 * x, y, z, speed }], flights: [{ t0, t1, drop (deg) }] }.
 */
export function simulateStunt(run, ground, stunt = {}, opts = {}) {
  const P = { ...STUNT_LAYER, ...opts };
  const poses = run.poses;
  if (!poses.length) return { frames: [], events: [], flights: [] };
  // pass 1: when it leaves and lands (without the layer's own pitch and roll in the air)
  const first = integrate(poses, ground, P, null);
  const fl = crestFlight(first.flights, run.tLip);
  if (!fl) return first;
  // pass 2: the attitude in the air: the nose drops by `drop` from its pitch at take-off; the roll and the yaw grow
  // (the nose drops so that it meets the road `land` degrees nose down: the front wheels touch first)
  const landRoad = first.frames.find((f) => f.t >= fl.t1)?.roadPitch ?? 0, off = first.frames.find((f) => f.t >= fl.t0)?.pitch ?? 0;
  const drop = stunt.land !== undefined ? off - (landRoad - stunt.land * DEG) : (stunt.drop ?? 7) * DEG;
  const air = { t0: fl.t0, t1: fl.t1, drop, roll: (stunt.roll ?? 0) * DEG, yaw: (stunt.yaw ?? 0) * DEG, hard: Boolean(stunt.hard) };
  let out = integrate(poses, ground, P, air);
  // (the springs still act in the first moments off the road: two corrections bring the landing to the wanted attitude)
  for (let k = 0; k < 2 && stunt.land !== undefined; k++) {
    const f = crestFlight(out.flights, run.tLip);
    if (!f) break;
    air.drop += (f.landPitch * DEG) - (landRoad - stunt.land * DEG);
    out = integrate(poses, ground, P, air);
  }
  out.landRoad = +(landRoad / DEG).toFixed(1);
  return out;
}

function integrate(poses, ground, P, air) {
  const w = 2 * Math.PI * P.hz;
  const k = (w * w) / 4, c = (2 * P.zeta * w) / 4; // per corner, per unit mass
  const d0 = G / (w * w); // the static deflection: at ride height each spring holds a quarter of the weight
  const ks = k * P.stop, cs = 2 * P.stopDamp * Math.sqrt(ks);
  const dt = P.step, frames = [], events = [], flights = [];
  const at = (t) => posAt(poses, t);
  const t0 = poses[0].t, t1 = poses[poses.length - 1].t;
  // the state: h (the body's ride plane over the car's centre, absolute y), vy; pitch (+ nose up), wp; roll (+ right up), wr
  let p = at(t0);
  const g0 = cornerGround(p, ground, P);
  let h = (g0[0] + g0[1] + g0[2] + g0[3]) / 4, vy = 0;
  let pitch = Math.atan2((g0[0] + g0[1] - g0[2] - g0[3]) / 2, 2.66), wp = 0;
  let roll = Math.atan2((g0[1] + g0[3] - g0[0] - g0[2]) / 2, 1.64), wr = 0;
  let yaw = 0, onGround = [true, true, true, true], inAir = false, flight = null, kicked = false, landed = null, lastFloor = -1;
  const prevC = [0, 0, 0, 0], prevG = [], scraping = [false, false, false, false];
  for (let i = 0; i < 4; i++) { const [cx, cz] = P.corners[i]; prevC[i] = g0[i] - (h - cz * Math.sin(pitch) + cx * Math.sin(roll)); prevG[i] = g0[i]; }
  let n = 0;
  for (let t = t0; t <= t1 + 1e-9; t = t0 + (++n) * dt) {
    p = at(t);
    const g = cornerGround(p, ground, P);
    // the attitude in the air (pass 2): at take-off the rates that carry the body to the wanted attitude at landing
    if (air && !kicked && t >= air.t0) {
      kicked = true;
      const T = Math.max(0.3, air.t1 - air.t0);
      wp = -air.drop / T; wr = air.roll / T;
    }
    // corners: the body's height at each, the compression from ride height (+ compressed)
    let fy = 0, mp = 0, mr = 0, grounded = 0, floor = false;
    const comp = [0, 0, 0, 0];
    for (let i = 0; i < 4; i++) {
      const [cx, cz] = P.corners[i];
      const yc = h - cz * Math.sin(pitch) + cx * Math.sin(roll);
      const cmp = g[i] - yc; // + compressed past ride height
      comp[i] = cmp;
      const rate = (cmp - prevC[i]) / dt; // + compressing
      prevC[i] = cmp;
      if (cmp <= -P.droop) { onGround[i] = false; continue; }
      if (!onGround[i]) {
        onGround[i] = true;
        if (rate > P.touch) events.push({ t, kind: 'touch', corner: i, ...cornerXYZ(p, P.corners[i], g[i]), speed: +rate.toFixed(2) });
      }
      grounded++;
      let f = k * (d0 + cmp) + c * rate * (rate < 0 ? P.rebound : 1);
      if (cmp > P.bump) {
        f += rate > 0 ? ks * (cmp - P.bump) + cs * rate : P.stopBack * ks * (cmp - P.bump);
        if (rate > P.spark && t - lastFloor > 0.05) { lastFloor = t; events.push({ t, kind: 'floor', corner: i, ...cornerXYZ(p, P.corners[i], g[i]), speed: +rate.toFixed(2) }); }
        // (past `floor` the floor and the bumper scrape the road: sparks; a hard car (low, heavy) hits with its floor as soon as it is on the stops)
        const floorAt = air?.hard ? P.bump : P.floor;
        if (cmp > floorAt) { floor = true; if (!scraping[i]) { scraping[i] = true; events.push({ t, kind: 'scrape', corner: i, ...cornerXYZ(p, P.corners[i], g[i]), speed: +rate.toFixed(2), hard: Boolean(air?.hard) }); } }
      } else scraping[i] = false;
      f = Math.max(0, f);
      fy += f; mp += -cz * f; mr += cx * f;
    }
    // (in the air the body flies free: the rates set at take-off carry it round)
    vy += (fy - G) * dt; h += vy * dt;
    wp += (mp / (P.pitchR * P.pitchR)) * dt * Math.cos(pitch); pitch += wp * dt;
    wr += (mr / (P.rollR * P.rollR)) * dt * Math.cos(roll); roll += wr * dt;
    // (past the stops the floor and the tyres are hit: a dead hit at that corner, no spring back)
    for (let i = 0; i < 4; i++) {
      const [cx, cz] = P.corners[i];
      const over = comp[i] - (P.floor + 0.04);
      if (over <= 0) continue;
      const vc = vy - cz * Math.cos(pitch) * wp + cx * Math.cos(roll) * wr; // the corner's own speed up
      const vg = (g[i] - (prevG[i] ?? g[i])) / dt; // the road's under it
      const close = vg - vc;
      if (close > 0) {
        const inv = 1 + (cz * cz) / (P.pitchR * P.pitchR) + (cx * cx) / (P.rollR * P.rollR), j = (close * (1 + P.floorBack)) / inv;
        vy += j; wp += (-cz * j) / (P.pitchR * P.pitchR); wr += (cx * j) / (P.rollR * P.rollR);
      }
      h += over * 0.5;
    }
    for (let i = 0; i < 4; i++) prevG[i] = g[i];
    // take-off and landing
    const flying = grounded === 0;
    if (flying && !inAir) { inAir = true; flight = { t0: t, pitch0: pitch }; events.push({ t, kind: 'off', ...cornerXYZ(p, [0, 0], (g[0] + g[3]) / 2), speed: 0 }); }
    if (!flying && inAir && grounded >= 1) {
      inAir = false;
      flights.push({ t0: flight.t0, t1: t, drop: +((flight.pitch0 - pitch) / DEG).toFixed(1), landPitch: +(pitch / DEG).toFixed(1), landRoll: +(roll / DEG).toFixed(1) });
      landed = t; flight = null;
      // (the tyres grip on landing: they take the pitch and roll rates the air gave, the springs do the rest)
      if (air) { wr *= 0.5; }
    }
    // yaw: picked up in the air, caught after the landing (the driver steers it back over about 0.6 s)
    if (air) {
      if (t >= air.t0 && t <= air.t1) yaw = air.yaw * smooth((t - air.t0) / Math.max(0.3, air.t1 - air.t0));
      else if (t > air.t1) yaw = air.yaw * (1 - smooth((t - air.t1) / 0.65)) + air.yaw * 0.18 * Math.sin(Math.min(1, (t - air.t1) / 0.65) * Math.PI) * -1;
    }
    if (n % 2 === 0) {
      const wheels = comp.map((cm, i) => (onGround[i] ? clamp(cm, -P.droop, P.bump) : -P.droop));
      frames.push({ t: +t.toFixed(5), y: h, vy, pitch, roll, yaw, wheels, air: flying, floor, ground: (g[0] + g[1] + g[2] + g[3]) / 4, roadPitch: Math.atan2((g[0] + g[1] - g[2] - g[3]) / 2, 2.66) });
    }
  }
  return { frames, events, flights };
}

function posAt(poses, t) {
  const dt = poses.length > 1 ? poses[1].t - poses[0].t : 1;
  const f = clamp((t - poses[0].t) / dt, 0, poses.length - 1.0001), i = Math.floor(f), q = f - i;
  const a = poses[i], b = poses[i + 1] ?? a;
  const dh = Math.atan2(Math.sin(b.heading - a.heading), Math.cos(b.heading - a.heading));
  return { x: a.x + (b.x - a.x) * q, z: a.z + (b.z - a.z) * q, heading: a.heading + dh * q };
}
function cornerXYZ(p, [cx, cz], y) {
  const rx = Math.cos(p.heading), rz = Math.sin(p.heading), bx = -Math.sin(p.heading), bz = Math.cos(p.heading);
  return { x: p.x + rx * cx + bx * cz, y, z: p.z + rz * cx + bz * cz };
}
/** The road under each corner (FL, FR, RL, RR) for a pose { x, z, heading }. */
export function cornerGround(p, ground, P = STUNT_LAYER) {
  return P.corners.map((cn) => { const q = cornerXYZ(p, cn, 0); return ground(q.x, q.z); });
}

/** The stunt's state at shot time t (linear between frames), or null outside it. */
export function stuntAt(sim, t) {
  const F = sim.frames;
  if (!F.length || t < F[0].t) return null;
  const dt = F.length > 1 ? F[1].t - F[0].t : 1;
  const f = Math.min(F.length - 1.0001, (t - F[0].t) / dt), i = Math.floor(f), q = f - i;
  const a = F[i], b = F[i + 1] ?? a;
  const mix = (k) => a[k] + (b[k] - a[k]) * q;
  return { t, y: mix('y'), pitch: mix('pitch'), roll: mix('roll'), yaw: mix('yaw'), wheels: a.wheels.map((v, j) => v + (b.wheels[j] - v) * q), air: a.air && b.air, floor: a.floor || b.floor, ground: mix('ground') };
}

/**
 * The drawn pose for a car view (vehicle.js update(c, susp) or field-game.js's tiered view): the chassis at the
 * body's ride plane with its pitch, the roll on the sprung body, each wheel's travel. base: the run's pose (field.mjs
 * fieldPose: x, z, heading with its slip, speed); st: stuntAt(). Returns { car, susp } (susp: restingSuspension's
 * fields the views read).
 */
export function stuntPose(base, st) {
  const car = { ...base, y: st.y, heading: base.heading + st.yaw, pitch: st.pitch, roll: 0, grounded: !st.air };
  const susp = { offset: 0, pitch: 0, roll: st.roll, wheels: st.wheels.slice(), supports: [0, 0, 0, 0], wheelVelocity: [0, 0, 0, 0], velocity: 0, rollRate: 0, pitchRate: 0,
    normalLoad: [1, 1, 1, 1], groundedWheels: st.air ? 0 : 4, traction: 1, impact: 0, atRest: false, planeRate: null, terrain: [0, 0, 0, 0] };
  return { car, susp };
}

/** A small camera shake after hard landings: { x, y } in degrees at shot time t. landings: [{ t, speed }]. */
export function cameraShake(landings, t, { gain = 0.22, most = 0.9, decay = 7, hz = 19 } = {}) {
  let x = 0, y = 0;
  for (const e of landings) {
    const u = t - e.t;
    if (u < 0 || u > 0.8) continue;
    const a = Math.min(most, gain * e.speed) * Math.exp(-decay * u);
    y += a * Math.sin(2 * Math.PI * hz * u);
    x += a * 0.6 * Math.sin(2 * Math.PI * hz * 0.73 * u + 1.1);
  }
  return { x, y };
}
