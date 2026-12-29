// Displacements are measured from the cab's static ride height on the local
// road plane. Axle coordinates are in body space, with +z toward the rear.
import { CAR, makeCar } from '../src/sim/car.ts';
import { ROOF_STEP_M } from '../src/sim/world.ts';
import { CURB_BASE_LIFT } from './curbs.mjs';
import { KERB, FLOOR, tyreSupport, edgeLoss, floorGround, floorForce, floorSlide } from './kerb-physics.mjs';
import { fly, FLIGHT } from './flight.mjs';
import { startRoll, stepRoll, shown, uprightness, inFrame, bearing } from './rollover.mjs';

export const wheelOffsets = [
  [-0.82, -1.33],
  [0.82, -1.33],
  [-0.82, 1.33],
  [0.82, 1.33],
];
const gravity = 9.81;
const hubMass = 38;
const sprungMass = CAR.mass - 4 * hubMass;
// (owner, 2026-12-24: "the cars are bouncing around too much", "the suspension is too light and loose". It was 29,500 and 2,350:
// a stop or a landing rocked the body five or six times. Now firm and heavy: one move, and it sits.)
const springRate = 48000,
  damperRate = 5500;
// A wheel that is knocked up faster than this (m/s) by a curb blows its damper open: the car stays firm on the road, and
// a curb at 11 mph does not throw it into the air.
const BLOW_OFF = 1.2;
const quickWheel = (v) => (v > BLOW_OFF ? BLOW_OFF + (v - BLOW_OFF) * .15 : v);
const tireRate = 188000,
  tireDamping = 900;
const staticSpring = (sprungMass * gravity) / 4;
const staticTire = (CAR.mass * gravity) / 4;
const rollInertia = 720,
  pitchInertia = 2240;
const roadTires = [0, 0, 0, 0];
// Effective distances from the sprung centre of mass to the roll and pitch axes.
const rollArm = 0.45,
  pitchArm = 0.5;
const limitAcceleration = (value) => Math.max(-1.6 * gravity, Math.min(1.6 * gravity, value));
const clamp = (value, limit) => Math.max(-limit, Math.min(limit, value));

// The cab's road plane (car.y, pitch and roll from src/sim/car.ts) follows the
// 10 m terrain lattice rigidly. Its vertical, pitch and roll rates change in
// one tick at every facet edge, which at 50 mph is a 4-30 Hz shake. The
// lattice cannot hold road shape shorter than about 20 m, so the body follows
// the plane through a type-2 low-pass filter, C/P = (3ws + w^3) / (s + w)^3.
// It follows a steady grade with no lag. Rates are right-side-up and nose-up,
// like the body. Rates beyond what rolling over the lattice gives (a
// placement or a roof step) stay rigid, as before.
const planeLimit = [4, 2, 2];
const follow = 2 * Math.PI * 3.5;
const settledTerrain = [0, 0, 0, 0, 0, 0, 0, 0, 0];
function planeRate(car, before, dt) {
  if (!before || !(dt > 0) || !car.grounded || !before.grounded) return null;
  // (a car just put down has no grade yet, and gets the street's in its first tick: that is no motion. It rocked every car
  // on a sloping start grid by an inch and a half.)
  if (!before.pitch && !before.roll && !before.speed && !before.lateral) return null;
  return [
    clamp((car.y - before.y) / dt, planeLimit[0]),
    clamp((car.pitch - before.pitch) / dt, planeLimit[1]),
    clamp((before.roll - car.roll) / dt, planeLimit[2]),
  ];
}
// The body's lag behind the plane for one axis, from its filter state [x, x', x''].
const terrainLag = (t, k) => -(t[3 * k + 1] + 3 * follow * t[3 * k]);
// A change of plane rate enters each axis of the filter as a step in x''. The
// body keeps its world velocity through it, then settles back onto the plane.
function followTerrain(previous, rate, dt) {
  const last = previous.planeRate ?? null,
    t = [...(previous.terrain ?? settledTerrain)];
  if (rate && last) for (let k = 0; k < 3; k++) t[3 * k + 2] += rate[k] - last[k];
  if (t.every((v) => Math.abs(v) < 1e-7)) return [...settledTerrain];
  const steps = Math.max(1, Math.ceil(dt * 240)),
    h = dt / steps;
  for (let sub = 0; sub < steps; sub++)
    for (let j = 0; j < 9; j += 3) {
      t[j + 2] -= (3 * follow * t[j + 2] + 3 * follow ** 2 * t[j + 1] + follow ** 3 * t[j]) * h;
      t[j + 1] += t[j + 2] * h;
      t[j] += t[j + 1] * h;
    }
  return t;
}

function wheelPosition(car, i, sin, cos) {
  const [right, rear] = wheelOffsets[i];
  return [car.x + cos * right - sin * rear, car.z + sin * right + cos * rear];
}

// No wheel stands more than SUPPORT_SPAN above the car's lowest wheel (drive notes 2026-11-29,
// item 1). A kerb (0.16 m), a deck edge or a beach step is well inside it; a surface higher than that
// beside the car (a seating row, a wall top) is something the wheel runs into, not onto: before,
// the Aquatic Park seating lifted one side 3 m and the springs rolled the car 96 degrees.
export const SUPPORT_SPAN = 0.6;
export function wheelSupports(car, contact) {
  const sin = Math.sin(car.heading),
    cos = Math.cos(car.heading);
  // (each tyre stands on the highest point under its disc along the way it rolls: kerb-physics.mjs)
  const raw = wheelOffsets.map((_, i) => tyreSupport(contact, ...wheelPosition(car, i, sin, cos), sin, -cos));
  const top = Math.min(...raw) + SUPPORT_SPAN;
  return raw.map((h) => Math.min(h, top));
}

// Only a shared, level deck can replace the terrain plane. For cars on
// springs use the same tyre-disc samples and support span as the driving step.
// Unsprung traffic needs only the four deck checks, not a terrain query.
export function deckSupports(car, top, deckAt, ground, apron) {
  const sin = Math.sin(car.heading), cos = Math.cos(car.heading);
  for (let i = 0; i < wheelOffsets.length; ++i) {
    const [x, z] = wheelPosition(car, i, sin, cos);
    if (deckAt(x, z) !== top || (ground && ground(x, z) > top)) return null;
  }
  if (!ground) return roadTires;
  return wheelSupports(car, (x, z) => {
    if (deckAt(x, z) !== top) return 0;
    const lift = top - ground(x, z) - CURB_BASE_LIFT;
    // The Ferry forecourt's signed taper carries some tyres below the road
    // plane at the shallow end of the basin. Preserve it in the static fit.
    return lift > 0 ? lift : Math.min(0, apron?.(x, z) ?? 0);
  });
}

// A parked car's sim y follows the terrain, even when the springs carry it on a
// raised pier. Use the wheel plane for boarding only on a shared, flat deck.
export function boardingPose(car, springs, ground, deckAt) {
  if (!car.grounded || springs.tumble) return car;
  const top = deckAt(car.x, car.z);
  if (top == null || top <= car.y + ROOF_STEP_M) return car;
  const heights = deckSupports(car, top, deckAt, ground);
  if (!heights || !heights.every((h, i) => Math.abs(springs.supports[i] - h) <= .03)) return car;
  return { ...car, y: top };
}

// A parked or abandoned ride loses its springs. Save their verified deck
// height first, otherwise keep the ordinary terrain spawn.
export function parkedCarState(car, springs, ground, deckAt) {
  const floor = boardingPose(car, springs, ground, deckAt);
  return makeCar(car.x, car.z, car.heading, floor === car ? ground(car.x, car.z) : floor.y);
}

// A small tip never leaves a car on its side or its roof: past RIGHTING.from (34 degrees) of roll or pitch
// the springs are set back to rest on the wheels' supports and the body's extra tilt (`tip`) dies away at
// RIGHTING.rate per second: from 90 degrees back under 34 in 0.25 s and upright within 1 s, with no
// swing the other way. The springs then carry on as usual. A tip with the speed and the turn to go over
// (TUMBLE) is a crash instead: the car rolls (tumble below).
export const RIGHTING = Object.freeze({ from: 0.6, rate: 4 });
function righted(s, dt, car) {
  let tip = s.tip ?? null;
  if (!tip && (Math.abs(s.roll) > RIGHTING.from || Math.abs(s.pitch) > RIGHTING.from)) {
    const tumble = car && tipTumble(s, car);
    if (tumble) return startTumble(s, tumble);
    const rest = restingSuspension(s.supports);
    tip = { roll: s.roll - rest.roll, pitch: s.pitch - rest.pitch };
    s = { ...s, offset: rest.offset, roll: rest.roll, pitch: rest.pitch, spring: [rest.offset, rest.pitch, rest.roll],
      wheels: rest.wheels, wheelVelocity: rest.wheelVelocity, velocity: 0, rollRate: 0, pitchRate: 0, terrain: rest.terrain, atRest: false };
  }
  if (!tip) return s;
  const k = Math.exp(-RIGHTING.rate * dt);
  tip = { roll: tip.roll * k, pitch: tip.pitch * k };
  if (Math.abs(tip.roll) + Math.abs(tip.pitch) < 0.004) return { ...s, tip: null };
  return { ...s, roll: s.roll + tip.roll, pitch: s.pitch + tip.pitch, tip };
}

// ---------------------------------------------------------------------------------------------
// The crash (owner, 2026-11-30: "If someone crashes, can we flip their car like we do in Grand Theft
// Auto? ... It was a small crash, not a big deal. But like if their car flips."). A small hit stays as
// it was (the springs and the collision jolt). A big hit (closing at TUMBLE.bigHit m/s or more, with
// the turn to tip the body past TUMBLE.least) or a tip with the turn to go over starts a tumble: the
// body is a rigid box that turns about its lowest edge under its own weight, slaps onto each face it
// reaches (TUMBLE.slap of the turn goes on), and settles on a face. A slide across the road trips it
// further, as a real car rolls. The car slides on its body (TUMBLE.bodyMu) until it stops; the tyres
// hold nothing and the controls do nothing. Nobody is hurt and the driver stays in: it is a car on its
// roof, not an injury. Back on its wheels (a full roll) the car drives on at once, still rolling.
// On its side or roof the car rights itself where it lies (owner, 2026-12-03: "if you hit a car you
// flip and dont recover as quickly"): once it has slowed under TUMBLE.rightSpeed for TUMBLE.rightAfter
// s, it rolls the short way back onto its wheels at TUMBLE.rightRate with a small hop (TUMBLE.rightHop)
// and drives on from there, as A6 in docs/research/arcade-handling-reference.md rights a car in place.
// Only if that has not happened in TUMBLE.most s does `tumble.reset` turn true, and the game puts the
// car back (main.js recover: upright on the nearest road). A race car (one driving a race tune, marked
// `putBack` by race/car-step.mjs) is put back on the course line rolling instead, as before: on its side
// or roof at rest TUMBLE.resetAfter s (race/index.js respawn, race/rival-driver.mjs).
export const TUMBLE = Object.freeze({
  bigHit: 16, // m/s closing into a surface or a car (a 30 degree wall touch at 30 m/s closes at 15: a small hit)
  rollGain: .32, pitchGain: .075, // rad/s of body turn per m/s of closing speed (across, along the car)
  least: 25 * Math.PI / 180, // a big hit must be able to lift the body this far, or it stays a small hit
  tipSpeed: 6, // m/s: a tip past RIGHTING.from at this speed or more, with the turn to go over, is a crash
  // The body box about its centre of mass (m): half width, half length, centre above the tyres' contact
  // and below the roof; the body's own pivot (vehicle.js: the chassis origin) is `pivot` over the road, at the foot of
  // the tires. (It was .205, the lift of the drawn road over the sim's: a car on its roof lay that deep in the asphalt twice over.)
  halfWidth: .92, halfLength: 2.25, below: .55, above: .95, pivot: 0,
  k2: Object.freeze({ roll: .5, pitch: 1.5 }), // m^2: radius of gyration squared about the centre
  slap: .5, // the share of the turn that goes on when a face hits the road
  // (owner, 2026-12-04: "make the car actually come down a little bit faster": a body near its balance point crept
  // over for a second or more and rocked on its roof before it lay still. Its weight now turns it `fall` times as
  // hard as a rigid box's would, and it lies flat from a wider rock.)
  // A race rival (`putBack`) keeps the rigid box's own fall and the narrow settle: the seeded races stay as they were.
  fall: 2.4, settleRateFast: .9, settleAngleFast: .12,
  settleRate: .45, settleAngle: .06, // rad/s and rad: under both near a face it lies flat
  tyreMu: .9, bodyMu: .55, rollMu: .85, // sliding friction: the tyres (wheels down), the body, a body still rolling
  trip: .5, tripFrom: 2, // share of the slide's trip that turns the body, and the slide (m/s) it starts at
  stillSpeed: .6, // m/s: at rest
  // Righting in place: under rightSpeed (m/s) for rightAfter s on its side or roof, the body turns back
  // onto its wheels at rightRate (rad/s), lifted up to rightHop (m) half way: a roof in 0.6 s, a side in 0.3 s.
  rightSpeed: 4, rightAfter: .2, rightRate: 6.5, rightHop: .3,
  resetAfter: 1, // (owner, 2026-12-03: a crash must not end the race; was 2) s at rest on its side or roof before a race car is put back on the course
  rocking: 4, // s: a race car that has stopped is put back after this long, even if its body still rocks on an edge (it rocked for four before the second at rest began)
  most: 8, // s: the put-back if the car has still not righted itself
});
const HALF_PI = Math.PI / 2;
const extent = (axis) => (axis === 'roll' ? TUMBLE.halfWidth : TUMBLE.halfLength);
const corners = (axis) => {
  const a = extent(axis);
  return [[a, -TUMBLE.below], [-a, -TUMBLE.below], [a, TUMBLE.above], [-a, TUMBLE.above]];
};
/** The lowest corner of the body box turned by `angle` about the axis: { i, h (centre height over the road), x, y }. */
function lowest(axis, angle) {
  const sin = Math.sin(angle), cos = Math.cos(angle);
  let best = null;
  corners(axis).forEach(([x, y], i) => {
    const h = -(x * sin + y * cos);
    if (!best || h > best.h + 1e-12) best = { i, h, x, y };
  });
  return best;
}
/** The body centre's height over the road at `angle` (m). */
export const tumbleHeight = (axis, angle) => lowest(axis, angle).h;
/** The highest the centre climbs between faces (the balance point), from `angle` on toward `dir`. */
function balance(axis, angle, dir) {
  // (the balance point lies between the angle and the next face: sample the corner's whole arc)
  let most = -Infinity;
  const end = (dir > 0 ? Math.floor(angle / HALF_PI + 1e-9) + 1 : Math.ceil(angle / HALF_PI - 1e-9) - 1) * HALF_PI;
  for (let k = 0; k <= 64; k++) most = Math.max(most, tumbleHeight(axis, angle + (end - angle) * k / 64));
  return most;
}
const inertia = (axis, c) => TUMBLE.k2[axis] + c.x * c.x + c.y * c.y;
/** How far a body at `angle` turning at `rate` can climb (m of the centre's height), from its energy. */
const climb = (axis, angle, rate) => rate * rate * inertia(axis, lowest(axis, angle)) / (2 * 9.81);

/** The tumble a tip past RIGHTING.from starts, or null: fast enough, and with the turn to pass the balance point. */
function tipTumble(s, car) {
  if (Math.hypot(car.speed ?? 0, car.lateral ?? 0) < TUMBLE.tipSpeed) return null;
  const axis = Math.abs(s.roll) >= Math.abs(s.pitch) ? 'roll' : 'pitch';
  const angle = axis === 'roll' ? s.roll : s.pitch, rate = axis === 'roll' ? s.rollRate : s.pitchRate;
  if (!(rate * angle > 0)) return null; // falling back already
  const h = tumbleHeight(axis, angle);
  if (h + climb(axis, angle, rate) < balance(axis, angle, Math.sign(rate))) return null;
  return { axis, angle, rate };
}

/**
 * The tumble a big hit starts, or null for a small hit. `closing`: the hit's closing speed (m/s);
 * `forward`, `right`: the car's velocity change from it, along and across the car (m/s).
 */
export function hitTumble(closing, forward, right) {
  const dv = Math.hypot(forward, right);
  if (!(closing >= TUMBLE.bigHit) || dv < .05) return null;
  // (the body turns the way the hit pushed it: a push to the right rolls the top right, the left side
  // up; a frontal stop pitches the nose down and lifts the tail)
  const roll = -Math.sign(right) * TUMBLE.rollGain * closing * Math.abs(right) / dv;
  const pitch = Math.sign(forward) * TUMBLE.pitchGain * closing * Math.abs(forward) / dv;
  const reach = (axis, rate) => climb(axis, 0, rate) / Math.max(1e-6, tumbleHeight(axis, Math.sign(rate) * TUMBLE.least) - tumbleHeight(axis, 0));
  const rollReach = reach('roll', roll), pitchReach = reach('pitch', pitch);
  if (Math.max(rollReach, pitchReach) < 1) return null;
  return rollReach >= pitchReach ? { axis: 'roll', angle: 0, rate: roll } : { axis: 'pitch', angle: 0, rate: pitch };
}

/** Start a tumble on suspension `s` ({ axis, angle, rate } from hitTumble or a tip). The springs wait at rest under it. */
export function startTumble(s, { axis, angle = 0, rate }) {
  if (s.tumble) return s;
  const rest = restingSuspension(s.supports);
  const tumble = { axis, angle, rate, t: 0, still: 0, settled: false, flipped: false, reset: false, corner: lowest(axis, angle).i };
  return posed({ ...rest, impact: Math.max(s.impact ?? 0, 1), tumble }, tumble);
}

/** The body pose of a tumble: the springs at rest, the box turned, lifted so its lowest edge is on the road. */
function posed(s, t) {
  const h = tumbleHeight(t.axis, t.angle);
  const offset = h - (TUMBLE.below - TUMBLE.pivot) * Math.cos(t.angle) - TUMBLE.pivot + (t.hop ?? 0);
  const base = restingSuspension(s.supports);
  const shown = Math.atan2(Math.sin(t.angle), Math.cos(t.angle)); // (-pi, pi]: driving-pose.mjs mixes it the short way round
  return { ...s, tumble: t, offset: base.offset + offset, roll: t.axis === 'roll' ? shown : base.roll, pitch: t.axis === 'pitch' ? shown : base.pitch,
    spring: [base.offset, base.pitch, base.roll], velocity: 0, rollRate: t.axis === 'roll' ? t.rate : 0, pitchRate: t.axis === 'pitch' ? t.rate : 0,
    normalLoad: [0, 0, 0, 0], groundedWheels: 0, traction: 0.012, atRest: false, tip: null, planeRate: null, terrain: [...settledTerrain] };
}

/** True when the tumble's face is the wheels (a whole number of turns). */
const onWheels = (angle) => Math.abs(angle - 2 * Math.PI * Math.round(angle / (2 * Math.PI))) < TUMBLE.settleAngle;

/**
 * One tick of the player's own rollover (rollover.mjs: the whole body, on the real ground). The tumble keeps the fields
 * the game reads (angle: how far it has turned; settled, flipped, righting, still, slow, reset); `turn` in the
 * suspension is the body for drawing.
 */
function stepPlayerRoll(car, previous, contact, dt, { ground, closed = false, wrecked = false }) {
  const t0 = previous.tumble;
  const height = (x, z) => ground(x, z) + Math.max(0, contact(x, z));
  const b0 = t0.body ?? startRoll({ ...car, pitch: t0.axis === 'pitch' ? 0 : car.pitch }, { [t0.axis]: t0.angle, offset: 0 }, { [t0.axis]: t0.rate });
  const sin = Math.sin(car.heading), cos = Math.cos(car.heading);
  const n = stepRoll(b0, { x: car.x, z: car.z, vx: sin * car.speed + cos * car.lateral, vz: -cos * car.speed + sin * car.lateral, ground: height, closed, stay: wrecked, dt });
  const body = n.body, up = uprightness(body.q);
  // (the heading follows the nose as it stands up; while it rolls it stays, and the camera with it)
  const heading = n.done ? bearing(body.q) : car.heading;
  let next = { ...car, ...inFrame(heading, n.vx, n.vz), yawRate: 0 };
  if (heading !== car.heading) next.heading = car.heading + Math.atan2(Math.sin(heading - car.heading), Math.cos(heading - car.heading));
  const supports = wheelSupports(next, contact);
  if (n.done) {
    // Its tires have it again: what sideways slide is left mostly goes, so it drives off and does not trip over them.
    next.lateral *= .35;
    const rest = restingSuspension(supports);
    return { car: next, suspension: { ...rest, atRest: false, velocity: -Math.min(FLIGHT.press, Math.max(.6, body.hit)), impact: Math.min(1, body.hit / 5) } };
  }
  const settled = body.lies > 0 || Boolean(body.swing), flipped = up < .5;
  const planar = Math.hypot(n.vx, n.vz);
  const tumble = { ...t0, t: t0.t + dt, body, angle: Math.sign(t0.rate || t0.angle || 1) * body.turned, settled, flipped,
    righting: body.swing ? { from: 0, to: 0 } : null, still: settled && planar < TUMBLE.stillSpeed ? t0.still + dt : 0, slow: body.lies, reset: t0.t >= TUMBLE.most };
  const turned = shown(body, car.y), base = restingSuspension(supports);
  return { car: next, suspension: { ...previous, supports, tumble, turn: turned, offset: Math.max(0, turned.high - .5), roll: 0, pitch: 0, spring: [base.offset, base.pitch, base.roll],
    velocity: 0, rollRate: 0, pitchRate: 0, normalLoad: [0, 0, 0, 0], groundedWheels: 0, traction: .012, atRest: false, tip: null, planeRate: null, terrain: [...settledTerrain],
    // (each slap on the road is a hit of its own for the sound, the shake and the pad)
    impact: Math.max(Math.min(1, body.hit / 6), previous.impact * Math.exp(-12 * dt)) } };
}

/** One tick of a tumble: the box turns and slaps, the car slides and slows. Returns { car, suspension }. */
function stepTumble(car, previous, contact, dt) {
  let t = { ...previous.tumble, t: previous.tumble.t + dt };
  let { angle, rate, corner } = t;
  const v = Math.hypot(car.speed, car.lateral);
  const wheelsDown = Math.cos(angle) > Math.SQRT1_2;
  const mu = wheelsDown ? TUMBLE.tyreMu : previous.tumble.settled ? TUMBLE.bodyMu : TUMBLE.rollMu;
  if (t.righting) {
    // Righting in place: the short way round to the nearest whole turn, with a hop that peaks half way.
    const left = t.righting.to - angle, step = TUMBLE.rightRate * dt;
    angle = Math.abs(left) <= step ? t.righting.to : angle + Math.sign(left) * step;
    rate = 0;
    t.hop = TUMBLE.rightHop * Math.sin(Math.PI * Math.min(1, Math.abs(angle - t.righting.from) / Math.max(1e-6, Math.abs(t.righting.to - t.righting.from))));
    if (angle === t.righting.to) t = { ...t, righting: null, hop: 0 };
  } else if (!t.settled) {
    const steps = 4, h = dt / steps, fall = t.putBack ? 1 : TUMBLE.fall;
    for (let i = 0; i < steps; i++) {
      const c = lowest(t.axis, angle);
      if (c.i !== corner) { rate *= TUMBLE.slap; corner = c.i; }
      // Its weight turns it about the lowest edge (none in the air) ...
      let accel = car.grounded === false ? 0 : fall * 9.81 * (c.x * Math.cos(angle) - c.y * Math.sin(angle)) / inertia(t.axis, c);
      // ... and a slide across the road trips it (the top goes the way of the slide).
      if (t.axis === 'roll' && car.grounded !== false && Math.abs(car.lateral) > TUMBLE.tripFrom)
        accel -= Math.sign(car.lateral) * TUMBLE.trip * mu * 9.81 * c.h / inertia(t.axis, c) * Math.min(1, (Math.abs(car.lateral) - TUMBLE.tripFrom) / 2);
      rate += accel * h;
      angle += rate * h;
    }
    const face = Math.round(angle / HALF_PI) * HALF_PI;
    if (Math.abs(rate) < (t.putBack ? TUMBLE.settleRate : TUMBLE.settleRateFast) && Math.abs(angle - face) < (t.putBack ? TUMBLE.settleAngle : TUMBLE.settleAngleFast) && (t.axis !== 'roll' || Math.abs(car.lateral) < TUMBLE.tripFrom)) {
      angle = face; rate = 0; t.settled = true;
    }
  }
  t = { ...t, angle, rate, corner, flipped: !onWheels(angle) };
  // The slide: friction on the body (or the skidding tyres) slows the car; the yaw dies away.
  const slow = v > 1e-9 ? Math.max(0, v - mu * 9.81 * dt) / v : 0;
  const next = { ...car, speed: car.speed * slow, lateral: car.lateral * slow, yawRate: (car.yawRate ?? 0) * Math.exp(-2.5 * dt) };
  const planar = Math.hypot(next.speed, next.lateral);
  t.still = t.settled && planar < TUMBLE.stillSpeed ? t.still + dt : 0;
  t.stopped = planar < TUMBLE.stillSpeed ? (t.stopped ?? 0) + dt : 0;
  // (`slow`: how long it has lain on its side or roof under TUMBLE.rightSpeed, before it rights itself)
  t.slow = t.settled && t.flipped && !t.righting && planar < TUMBLE.rightSpeed ? (t.slow ?? 0) + dt : 0;
  const supports = wheelSupports(next, contact);
  // On its wheels again (a full roll, or righted): the springs take it, rolling on at its speed.
  if (t.settled && !t.flipped && !t.righting && (!t.putBack || t.still > 0)) return { car: next, suspension: restingSuspension(supports) };
  if (t.putBack) {
    t.reset = (t.flipped && (t.still >= TUMBLE.resetAfter || t.stopped >= TUMBLE.rocking)) || t.t >= TUMBLE.most;
    return { car: next, suspension: posed({ ...previous, supports, impact: previous.impact * Math.exp(-12 * dt) }, t) };
  }
  if (t.slow >= TUMBLE.rightAfter) {
    const to = 2 * Math.PI * Math.round(angle / (2 * Math.PI));
    t = { ...t, righting: { from: angle, to }, slow: 0, hop: 0 };
  }
  t.reset = !t.righting && t.t >= TUMBLE.most;
  return { car: next, suspension: posed({ ...previous, supports, impact: previous.impact * Math.exp(-12 * dt) }, t) };
}

export function restingSuspension(heights = roadTires) {
  return {
    supports: [...heights],
    wheels: [...heights],
    wheelVelocity: [0, 0, 0, 0],
    offset: heights.reduce((a, b) => a + b, 0) / 4,
    velocity: 0,
    roll: (heights[1] + heights[3] - heights[0] - heights[2]) / 3.28,
    rollRate: 0,
    pitch: (heights[0] + heights[1] - heights[2] - heights[3]) / 5.32,
    pitchRate: 0,
    normalLoad: [1, 1, 1, 1],
    groundedWheels: 4,
    traction: 1,
    impact: 0,
    atRest: heights.every((h) => h === heights[0]),
    planeRate: null,
    terrain: [...settledTerrain],
  };
}

// The pose callers see is the spring travel plus the terrain lag. The springs,
// tire loads, traction and curb pushes step exactly as they do without it.
// `fly`: { ground(x, z), player, closed } from the game's step: the body turns to its landing in the air, and the player's
// car lands with its weight and goes over as a whole body. Without it (a parked car, a bare test) the springs alone.
export function stepCurb(car, previous, contact, dt, before, air = null) {
  if (previous.tumble) return air?.player && !previous.tumble.putBack ? stepPlayerRoll(car, previous, contact, dt, air) : stepTumble(car, previous, contact, dt);
  let flight = null;
  // (s since the player's car came down from a jump, for flight.mjs `stay`)
  const landed = previous.flight?.big && car.grounded !== false ? 0 : Math.min(99, (previous.landed ?? 99) + dt);
  if (air && car.grounded === false) ({ car, air: flight } = fly(car, before ?? car, previous.flight ?? null, air.ground, dt, air.player, previous.landed));
  else if (air?.player && previous.flight && car.grounded !== false) {
    // Touchdown: the springs take the fall.
    const fall = Math.min(FLIGHT.press, car.landingSpeed ?? 0);
    // (and the angle it came down at: one corner first, then the body swings level)
    const [offset, pitch, roll] = previous.spring ?? [previous.offset, previous.pitch, previous.roll];
    const short = (a) => Math.atan2(Math.sin(a), Math.cos(a));
    previous = { ...previous, velocity: -fall, atRest: false, spring: [offset, pitch + short((before ?? car).pitch - car.pitch), roll - short((before ?? car).roll - car.roll)] };
  }
  const [offset, pitch, roll] = previous.spring ?? [previous.offset, previous.pitch, previous.roll];
  const result = stepSprings(car, { ...previous, offset, pitch, roll }, contact, dt, before);
  if (flight?.deep > 0) {
    // (held up on the wheels that touch)
    const held = result.suspension;
    result.suspension = { ...held, offset: Math.max(held.offset, flight.deep), wheels: held.wheels.map((w) => Math.max(w, flight.deep)) };
  }
  const rate = planeRate(car, before, dt),
    terrain = followTerrain(previous, rate, dt),
    s = result.suspension;
  return {
    car: result.car,
    suspension: righted({
      ...s,
      spring: [s.offset, s.pitch, s.roll],
      offset: s.offset + terrainLag(terrain, 0),
      pitch: s.pitch + terrainLag(terrain, 1),
      roll: s.roll + terrainLag(terrain, 2),
      planeRate: rate,
      terrain,
      flight, landed,
    }, dt, result.car),
  };
}

function stepSprings(car, previous, contact, dt, before) {
  if (car.grounded === false) {
    // The car simulation already integrates the airborne chassis under gravity. Its hubs
    // unload toward full droop in that frame, independently of the pavement below them.
    const decay = Math.exp(-10 * dt);
    const offset = previous.offset * decay, pitch = previous.pitch * decay, roll = previous.roll * decay;
    const wheels = wheelOffsets.map(([right, rear], i) => {
      const stop = offset + right * roll - rear * pitch - 0.115;
      return stop + (previous.wheels[i] - stop) * decay;
    });
    return { car, suspension: { ...previous, offset, pitch, roll, wheels,
      velocity: -10 * offset, pitchRate: -10 * pitch, rollRate: -10 * roll,
      wheelVelocity: wheels.map((y, i) => dt > 0 ? (y - previous.wheels[i]) / dt : 0),
      groundedWheels: 0, normalLoad: [0, 0, 0, 0], traction: 0, atRest: false, kerb: null,
      impact: previous.impact * decay, supports: wheelSupports(car, contact) } };
  }
  // Project the previous world velocity into the new body frame. A heading
  // change at constant speed still produces lateral acceleration.
  let acceleration = 0,
    cornering = 0;
  if (before && car.grounded && dt > 0) {
    const change = car.heading - before.heading,
      sin = Math.sin(change),
      cos = Math.cos(change);
    acceleration = limitAcceleration(
      (car.speed - before.speed * cos - before.lateral * sin) / dt + gravity * Math.sin(car.pitch),
    );
    cornering = limitAcceleration(
      (car.lateral + before.speed * sin - before.lateral * cos) / dt - gravity * Math.sin(car.roll),
    );
  }
  const loaded = Math.abs(acceleration) + Math.abs(cornering) > 0.015;
  const supports = wheelSupports(car, contact);
  // The floor and bumpers over a raised surface (kerb-physics.mjs FLOOR): null over a plain road.
  const under = floorGround(car, contact);
  if (!loaded && !under && previous.atRest && supports.every((h, i) => h === previous.supports[i]))
    return { car, suspension: previous.kerb ? { ...previous, kerb: null } : previous };
  const s = {
    ...previous,
    atRest: false,
    supports,
    normalLoad: [0, 0, 0, 0],
    wheels: [...previous.wheels],
    wheelVelocity: [...previous.wheelVelocity],
  };
  const steps = Math.max(1, Math.ceil(dt * 240)),
    h = dt / steps;
  const normalImpulse = [0, 0, 0, 0];
  let peak = 0, floorImpulse = 0, floorLoad = 0;
  for (let sub = 1; sub <= steps; sub++) {
    let up = -sprungMass * gravity,
      totalTire = 0,
      grounded = 0;
    let rollMoment = sprungMass * cornering * rollArm;
    let pitchMoment = sprungMass * acceleration * pitchArm;
    for (let i = 0; i < 4; i++) {
      const [right, rear] = wheelOffsets[i];
      const armF = -rear;
      const bodyAtWheel = s.offset + right * s.roll + armF * s.pitch;
      const bodySpeed = s.velocity + right * s.rollRate + armF * s.pitchRate;
      const travel = s.wheels[i] - bodyAtWheel;
      // At full bump or droop the stops progressively carry the additional load.
      const stop = Math.max(0, travel - 0.115) * 135000 + Math.min(0, travel + 0.15) * 95000;
      const spring =
        staticSpring + springRate * travel + damperRate * (quickWheel(s.wheelVelocity[i]) - bodySpeed) + stop;
      const road = previous.supports[i] + ((supports[i] - previous.supports[i]) * sub) / steps;
      const compression = road - s.wheels[i] + staticTire / tireRate;
      const tire =
        compression > 0 ? Math.max(0, tireRate * compression - tireDamping * s.wheelVelocity[i]) : 0;
      // The spring pushes equally on hub and body. A road can push a tyre up
      // but cannot pull it back down after contact is lost.
      s.wheelVelocity[i] += ((tire - spring - hubMass * gravity) * h) / hubMass;
      s.wheels[i] += s.wheelVelocity[i] * h;
      up += spring;
      rollMoment += right * spring;
      pitchMoment += armF * spring;
      normalImpulse[i] += tire * h;
      totalTire += tire;
      s.normalLoad[i] = tire / staticTire;
      if (tire > 30) grounded++;
      peak = Math.max(peak, (tire / staticTire - 1) / 5);
    }
    // The body's floor on a kerb or step: it carries the body there and slides (floorSlide below).
    floorLoad = 0;
    if (under)
      for (let k = 0; k < FLOOR.length; k++) {
        if (under[k] === null) continue;
        const [right, rear, clear] = FLOOR[k];
        const f = floorForce(under[k], clear + s.offset + right * s.roll - rear * s.pitch, s.velocity + right * s.rollRate - rear * s.pitchRate);
        if (!f) continue;
        up += f;
        rollMoment += right * f;
        pitchMoment -= rear * f;
        floorLoad += f;
        peak = Math.max(peak, f / (CAR.mass * gravity) / 3);
      }
    floorImpulse += floorLoad * h;
    s.velocity += (up * h) / sprungMass;
    s.rollRate += (rollMoment * h) / rollInertia;
    s.pitchRate += (pitchMoment * h) / pitchInertia;
    s.offset += s.velocity * h;
    s.roll += s.rollRate * h;
    s.pitch += s.pitchRate * h;
    s.groundedWheels = grounded;
    s.traction = Math.max(0.012, Math.min(1, totalTire / (4 * staticTire), grounded / 4));
    // (high-centred, the tyres still drive: the car moves on)
    if (floorLoad > 0) s.traction = Math.max(s.traction, KERB.floorTraction);
  }
  s.impact = Math.min(1, Math.max(peak, previous.impact * Math.exp(-12 * dt)));

  const sin = Math.sin(car.heading),
    cos = Math.cos(car.heading);
  let vx = sin * car.speed + cos * car.lateral,
    vz = -cos * car.speed + sin * car.lateral,
    yaw = car.yawRate;
  // A tyre climbing a kerb or step takes speed along the face's normal (kerb-physics.mjs edgeLoss):
  // the energy to lift its corner and the strike of a steep edge.
  const strike = [0, 0, 0, 0];
  const travel = Math.hypot(vx, vz) * dt;
  for (let i = 0; i < 4; i++) {
    if (supports[i] <= previous.supports[i] || normalImpulse[i] === 0) continue;
    const [x, z] = wheelPosition(car, i, sin, cos);
    // The face's direction across the tyre's reach, halfway through its swept path.
    const mx = x - (vx * dt) / 2,
      mz = z - (vz * dt) / 2,
      r = KERB.wheelRadius + 0.02;
    const gx = (contact(mx + r, mz) - contact(mx - r, mz)) / (2 * r);
    const gz = (contact(mx, mz + r) - contact(mx, mz - r)) / (2 * r);
    const slope = Math.hypot(gx, gz);
    if (slope < 1e-5) continue;
    const nx = gx / slope,
      nz = gz / slope,
      into = vx * nx + vz * nz;
    if (into <= 0) continue;
    const dv = edgeLoss(into, supports[i] - previous.supports[i], travel, dt);
    if (!(dv > 0)) continue;
    strike[i] = dv;
    const dx = -dv * nx,
      dz = -dv * nz;
    vx += dx;
    vz += dz;
    yaw += (-(z - car.z) * dx + (x - car.x) * dz) / CAR.yawK2;
  }
  let resultCar =
    vx === sin * car.speed + cos * car.lateral && vz === -cos * car.speed + sin * car.lateral
      ? car
      : { ...car, speed: vx * sin - vz * cos, lateral: vx * cos + vz * sin, yawRate: yaw };
  // The floor slides on the stone with friction; the car keeps moving (sparks and the scrape sound read s.kerb).
  if (floorImpulse > 0) resultCar = floorSlide(resultCar, floorImpulse);
  const struck = strike.some((v) => v > 0);
  s.kerb = struck || floorImpulse > 0 ? { strike, floor: floorImpulse / dt, slide: Math.hypot(resultCar.speed, resultCar.lateral) } : null;
  if (
    !loaded &&
    supports.every((h) => h === supports[0]) &&
    s.wheels.every(
      (v, i) => Math.abs(v - supports[i]) < 0.00012 && Math.abs(s.wheelVelocity[i]) < 0.001,
    ) &&
    Math.abs(s.offset - supports[0]) < 0.00012 &&
    Math.abs(s.roll) + Math.abs(s.pitch) < 0.0002 &&
    Math.abs(s.velocity) + Math.abs(s.rollRate) + Math.abs(s.pitchRate) < 0.001 &&
    s.impact < 0.003 &&
    !s.kerb
  ) {
    return { car: resultCar, suspension: restingSuspension(supports) };
  }
  return { car: resultCar, suspension: s };
}
