// Race Dax feel harness (race plan section 4, milestones M1b and M2). No browser: it steps the
// game's own per-car pipeline (car-step.mjs: tyre limits from the suspension, src/sim/car.ts,
// soft-ground drag, the suspension, the collision jolt) at 60 Hz in sim time, so machine load
// never changes a number. Flat rows run on a flat world; walls, contacts and props on a small
// built world; the corner pair and the Bay St crest on the real city (prepareWorld).
//   node waterfront/race/feel.mjs [today|race|hot ...] [--city]   prints JSON metrics
import fs from 'node:fs';
import { makeCar, CAR, CAR_MAX_DV_PER_S, CAR_MAX_TURN_ACCEL } from '../../src/sim/car.ts';
import { DT } from '../../src/sim/contract.ts';
import { buildWorld } from '../../src/sim/world.ts';
import { vehicleOfCar, zoneDistance } from '../../src/sim/dodge.ts';
import { RACE_TURN_CAP, raceLateral, aeroGain } from '../../src/sim/race-driving.ts';
import { REFERENCE_DRIVE } from '../../src/sim/reference-driving.ts';
import { restingSuspension, wheelSupports } from '../suspension.mjs';
import { collisionJolt } from '../contact-effects/jolt.mjs';
import { keyboardSteering } from '../keyboard-steering.mjs';
import { carLimits, stepCarBody } from './car-step.mjs';
import { RACE_TUNES, HOT_TUNE, CURRENT_TUNES } from './tune.mjs';
import { crashReset } from './crash-view.js';
import { raceKeys, createRaceKeysState } from './input.mjs';
import { respawnPose, respawnSpeed, RESPAWN, createProgress } from './course.mjs';
import { createRaceCar, stepRaceCar } from './race-car.mjs';
import { BOOST, gainBoost } from './boost.mjs';

const HZ = 60;
const ROAD = Object.freeze({ grip: 1, drag: 0, dragRight: 0, dragRear: 0, soft: 0, wheels: ['pavement', 'pavement', 'pavement', 'pavement'] });
const flatWorld = buildWorld([{ tileId: 'flat', buildings: [], ground: null }]);
/** The tunes the harness compares: today's arcade cab (no race field), the race tune before the physics pass (current) and the two race tunes, on the taxi. */
export const TUNES = Object.freeze({ today: null, current: CURRENT_TUNES.taxi, race: RACE_TUNES.taxi, hot: HOT_TUNE });
const powerOf = (tune) => (tune ? tune.power : 1.52);

// ------------------------------------------------------------------ the rig

// The road film every rig drives on (main.js wetness: 0 dry, 1 for "Wet dusk"): wetRows sets it.
let roadFilm = 0;
/** One car on a world, stepped exactly as main.js steps the player's taxi in driver mode. */
export function createRig({ tune = null, world = flatWorld, tireHeight = () => 0, car = makeCar(0, 0, 0), wetness = roadFilm } = {}) {
  let c = car;
  let suspension = restingSuspension(wheelSupports(c, tireHeight));
  const stats = { maxDv: 0, maxTurn: 0, maxPathYaw: 0, maxSpeed: 0, ticks: 0 };
  return {
    get car() { return c; },
    set car(next) { c = next; },
    get suspension() { return suspension; },
    stats,
    /** One tick. `input`: { throttle, steer, brake, kickdown?, handbrake?, tune? (this tick's composed race tune) }. */
    step(input, { obstacles = [], contacts = [] } = {}) {
      const before = c;
      const limits = carLimits(c, suspension, ROAD.wheels, wetness, { manual: true, handbrake: Boolean(input.handbrake), kickdown: Boolean(input.kickdown), tune: input.tune ?? tune });
      const sim = { throttle: input.throttle ?? 0, steer: input.steer ?? 0, brake: input.brake ?? 0, actions: 0 };
      const next = stepCarBody({ world, car: c, input: sim, obstacles, contacts, suspension, limits, roadFeel: ROAD, tireHeight, dt: DT });
      suspension = collisionJolt(next.suspension, before, next.advanced, contacts, DT);
      c = next.car;
      // People-safety bookkeeping (race plan test 28): velocity change per tick and path turn.
      const v0x = Math.sin(before.heading) * before.speed + Math.cos(before.heading) * before.lateral;
      const v0z = -Math.cos(before.heading) * before.speed + Math.sin(before.heading) * before.lateral;
      const v1x = Math.sin(c.heading) * c.speed + Math.cos(c.heading) * c.lateral;
      const v1z = -Math.cos(c.heading) * c.speed + Math.sin(c.heading) * c.lateral;
      const dvx = (v1x - v0x) / DT, dvz = (v1z - v0z) / DT, v = Math.hypot(v1x, v1z);
      if (!contacts.length && c.sinceContact > 0) {
        stats.maxDv = Math.max(stats.maxDv, Math.hypot(dvx, dvz));
        if (v > 3) {
          const turn = Math.abs(v1x * dvz - v1z * dvx) / v; // acceleration across the path
          stats.maxTurn = Math.max(stats.maxTurn, turn);
          // (the path's turn rate above 8 m/s; below it a hand-brake spin can swing a crawl round)
          if (v > 8) stats.maxPathYaw = Math.max(stats.maxPathYaw, turn / v);
          else stats.maxPathYawCrawl = Math.max(stats.maxPathYawCrawl ?? 0, turn / v);
        }
      }
      stats.maxSpeed = Math.max(stats.maxSpeed, v);
      stats.ticks++;
      return c;
    },
  };
}
const startAt = (speed, extra = {}) => ({ ...makeCar(0, 0, 0), speed, ...extra });

/** Today's keyboard map (main.js manualInput): W/Up/Shift/Down gas, S brake then reverse, Space hand brake, Shift and Down kickdown. */
function todayKeysState() { return { steer: 0, pedal: 0 }; }
function todayKeys(state, held, speed, dt) {
  const turn = Number(Boolean(held.right)) - Number(Boolean(held.left));
  const steer = keyboardSteering(state.steer, turn, speed, dt);
  const target = held.brake ? -1 : Number(Boolean(held.gas || held.boost));
  let pedal = state.pedal;
  if (pedal * target < 0 || target === 0) pedal = 0;
  pedal += Math.sign(target - pedal) * Math.min(Math.abs(target - pedal), dt * 5.5);
  const eased = steer * (.62 + .38 * Math.abs(steer));
  return { input: { kickdown: Boolean(held.boost), throttle: target ? pedal : 0, steer: eased, brake: held.handbrake ? 1 : 0, handbrake: Boolean(held.handbrake) }, state: { steer, pedal } };
}
/** The key map that goes with a tune: today's, or the race key map (input.mjs). */
function keyMap(tune) {
  let state = tune ? createRaceKeysState() : todayKeysState();
  return (held, speed) => {
    const r = tune ? raceKeys(state, { ...held, gas: held.gas || held.boost }, null, speed, DT) : todayKeys(state, held, speed, DT);
    state = r.state;
    return r.input;
  };
}
/** Throttle that holds `v0` (feed-forward on drag and rolling, plus a stiff proportional term). */
function cruise(tune, v0, v) {
  const ff = (.18 + .0012 * v * v) / (powerOf(tune) * 4.5 * 14.5 / Math.max(14.5, v));
  return Math.max(0, Math.min(1, ff + 4 * (v0 - v)));
}
const yawOf = (c) => c.yawRate;
const mean = (a) => a.reduce((s, x) => s + x, 0) / Math.max(1, a.length);
function firstCross(series, level) {
  for (let i = 1; i < series.length; i++) if (series[i] >= level) {
    const a = series[i - 1], b = series[i];
    return (i - 1 + (b > a ? (level - a) / (b - a) : 0)) / HZ;
  }
  return null;
}
const round = (x, n = 3) => (x === null || x === undefined || !Number.isFinite(x) ? x ?? null : Math.round(x * 10 ** n) / 10 ** n);

// ------------------------------------------------------------------ flat rows

/** Hold a steer at speed v0 for `seconds` with cruise; returns the yaw series and the rig. */
function holdSteer(tune, v0, steer, seconds, pre = 0) {
  const rig = createRig({ tune, car: startAt(v0) });
  for (let i = 0; i < pre * HZ; i++) rig.step({ throttle: cruise(tune, v0, rig.car.speed), steer: 0 });
  const yaw = [], speed = [];
  for (let i = 0; i < seconds * HZ; i++) {
    rig.step({ throttle: cruise(tune, v0, rig.car.speed), steer });
    yaw.push(yawOf(rig.car)); speed.push(rig.car.speed);
  }
  return { yaw, speed, rig };
}
/** Test 4: steady yaw at full lock (mean of the last 0.5 s of 3 s), and the peak yaw. */
function fullLock(tune, v0) {
  const { yaw, speed, rig } = holdSteer(tune, v0, 1, 3);
  const steady = mean(yaw.slice(-HZ / 2));
  return { steady, peak: Math.max(...yaw), lateral: steady * mean(speed.slice(-HZ / 2)), stats: rig.stats };
}
/** Test 1 and 3: a step to the steer that gives 50% of the full-lock yaw; 63% time, overshoot, settle. */
function stickStep(tune, v0) {
  const full = fullLock(tune, v0).steady;
  let lo = 0, hi = 1, s = .5;
  for (let k = 0; k < 14; k++) {
    s = (lo + hi) / 2;
    const y = mean(holdSteer(tune, v0, s, 1.6).yaw.slice(-HZ / 3));
    if (y < .5 * full) lo = s; else hi = s;
  }
  const { yaw } = holdSteer(tune, v0, s, 2.0, .25);
  const steady = mean(yaw.slice(-HZ / 2));
  const t63 = firstCross(yaw, .632 * steady);
  const peak = Math.max(...yaw);
  let settle = 0;
  for (let i = 0; i < yaw.length; i++) if (Math.abs(yaw[i] - steady) > .05 * Math.abs(steady)) settle = (i + 1) / HZ;
  return { steer: s, steady, t63, overshoot: peak / steady - 1, settle };
}
/**
 * The owner's weather (drive notes 2026-11-29, item 4): turn-in, grip and braking on a wet road
 * ("Wet dusk", road film 1) against the dry road. Stick and key response at 20, 30 and 40 m/s,
 * full-lock lateral at 30 m/s, the three stops; each also with the time the keys take to wind the
 * wheel to full lock, and the brake key to full pedal.
 */
export function wetRows(tune) {
  const rows = {};
  for (const [name, film] of [['dry', 0], ['wet', 1]]) {
    roadFilm = film;
    try {
      rows[name] = {
        stick30: stickStep(tune, 30).t63,
        keys: Object.fromEntries([20, 30, 40].map((v) => [v, keyStep(tune, v)])),
        lateral30: fullLock(tune, 30).lateral,
        stops: { 16.7: stop(tune, 16.7).metres, 27.8: stop(tune, 27.8).metres, 38.9: stop(tune, 38.9).metres },
      };
    } finally { roadFilm = 0; }
  }
  return rows;
}
/** Test 2: key down at 30 m/s to 63% of the steady yaw, through the key map that goes with the tune. */
function keyStep(tune, v0 = 30) {
  const rig = createRig({ tune, car: startAt(v0) });
  const keys = keyMap(tune);
  const yaw = [];
  for (let i = 0; i < 2.5 * HZ; i++) {
    const k = keys({ right: true }, rig.car.speed);
    rig.step({ ...k, throttle: cruise(tune, v0, rig.car.speed) });
    yaw.push(yawOf(rig.car));
  }
  const steady = mean(yaw.slice(-HZ / 2));
  // (and how long the keys take to wind the wheel to full lock at this speed)
  const wind = keyMap(tune);
  let full = null;
  for (let i = 1; i <= HZ && full === null; i++) if (Math.abs(wind({ right: true }, v0).steer) >= 1 - 1e-9) full = i / HZ;
  return { t63: firstCross(yaw, .632 * steady), steady, full };
}
/**
 * The lateral driver of the lane change and the slalom (the same for every tune): it steers the
 * course angle (the velocity's direction) toward a target with a lead on the yaw rate, inside
 * 85% of the car's full-lock yaw. Lane change: a braking-curve approach to the offset. Path:
 * the reference's slope and curvature, plus a correction on the error.
 */
function lateralDriver(tune, v0, { kp = 5, leadPerMps = .01 } = {}) {
  const full = Math.max(.05, fullLock(tune, v0).steady);
  const linear = Math.max(.05, mean(holdSteer(tune, v0, .3, 1.2).yaw.slice(-HZ / 3)) / .3);
  const lead = leadPerMps * v0;
  return (rig, { offset = null, ref = null } = {}) => {
    const c = rig.car;
    const vx = Math.sin(c.heading) * c.speed + Math.cos(c.heading) * c.lateral, vz = -Math.cos(c.heading) * c.speed + Math.sin(c.heading) * c.lateral;
    const chi = Math.atan2(vx, -vz), v = Math.max(5, Math.hypot(vx, vz));
    let want, feed = 0;
    if (offset !== null) {
      const e = offset - (c.x + vx * lead);
      const vdes = Math.sign(e) * Math.sqrt(2 * .5 * .85 * full * v0 * Math.abs(e));
      want = Math.asin(Math.max(-.5, Math.min(.5, vdes / v)));
    } else {
      const d = -c.z + v * lead, e = ref.x(d) - (c.x + vx * lead);
      want = Math.atan(ref.slope(d)) + Math.asin(Math.max(-.3, Math.min(.3, 1.5 * e / v)));
      feed = ref.curve(d) * v;
    }
    const w = Math.max(-.85 * full, Math.min(.85 * full, kp * (want - chi - c.yawRate * lead) + feed));
    return Math.max(-1, Math.min(1, w / linear));
  };
}
/**
 * Test 6: a 3.5 m lane change at v0; time until settled (|err| < 0.15 m, sideways < 0.3 m/s), then
 * the slide 0.3 s later. The driver's gain and lead are the best of a small grid for each tune (a
 * player adapts to the car), with less than 0.25 m overshoot.
 */
function laneChange(tune, v0) {
  let best = null;
  for (const kp of [4, 6, 8, 10, 12, 14]) for (const leadPerMps of [.002, .004, .006, .008, .01]) {
    const r = laneChangeWith(tune, v0, lateralDriver(tune, v0, { kp, leadPerMps }));
    if (r.seconds !== null && r.overshoot < .25 && (!best || r.seconds < best.seconds)) best = { ...r, kp, leadPerMps };
  }
  return best ?? { seconds: null, slide: null, overshoot: null };
}
function laneChangeWith(tune, v0, drive) {
  const rig = createRig({ tune, car: startAt(v0) });
  let done = null, slide = null, over = 0;
  for (let i = 0; i < 4 * HZ; i++) {
    const steer = drive(rig, { offset: 3.5 });
    rig.step({ throttle: cruise(tune, v0, rig.car.speed), steer });
    const c = rig.car, vx = Math.sin(c.heading) * c.speed + Math.cos(c.heading) * c.lateral;
    over = Math.max(over, c.x - 3.5);
    if (done === null && Math.abs(c.x - 3.5) < .15 && Math.abs(vx) < .3) done = (i + 1) / HZ;
    if (done !== null && slide === null && (i + 1) / HZ >= done + .3) slide = Math.abs(c.lateral);
  }
  return { seconds: done, slide, overshoot: over };
}
/** Test 7: slalom, 5 gates 30 m apart at 25 m/s (offsets +-1.5 m); worst gate error and the steer-to-yaw lag. */
function slalom(tune, v0 = 25) {
  const drive = lateralDriver(tune, v0);
  const rig = createRig({ tune, car: startAt(v0) });
  const A = 1.5, k = Math.PI / 30, on = (d) => d > 15 && d < 195;
  const ref = {
    x: (d) => (on(d) ? -A * Math.cos(k * (d - 15)) + (d < 30 ? A * (1 - (d - 15) / 15) * 0 : 0) : 0),
    slope: (d) => (on(d) ? A * k * Math.sin(k * (d - 15)) : 0),
    curve: (d) => (on(d) ? A * k * k * Math.cos(k * (d - 15)) : 0),
  };
  const steerSeries = [], yawSeries = [], gates = [];
  for (let i = 0; i < 10 * HZ && -rig.car.z < 220; i++) {
    const d = -rig.car.z;
    const steer = drive(rig, { ref });
    rig.step({ throttle: cruise(tune, v0, rig.car.speed), steer });
    const nd = -rig.car.z;
    for (let g = 1; g <= 5; g++) { const at = 15 + 30 * g; if (d < at && nd >= at) gates.push(Math.abs(rig.car.x - ref.x(at))); }
    if (nd > 45 && nd < 180) { steerSeries.push(steer); yawSeries.push(rig.car.yawRate); }
  }
  let best = -Infinity, lag = 0;
  for (let L = 0; L <= 30; L++) {
    let sum = 0;
    for (let i = 0; i + L < yawSeries.length; i++) sum += steerSeries[i] * yawSeries[i + L];
    if (sum > best) { best = sum; lag = L / HZ; }
  }
  return { worstGate: Math.max(...gates), gates: gates.length, lag };
}
/** Tests 8 to 12: a stop with the brake key held from v0; distance to 0.3 m/s, heading change and side shift. */
function stop(tune, v0) {
  const rig = createRig({ tune, car: startAt(v0) });
  const keys = keyMap(tune);
  let t = 0;
  while (rig.car.speed > .3 && t < 20 * HZ) { rig.step(keys({ brake: true }, rig.car.speed)); t++; }
  const c = rig.car;
  return { metres: -c.z, seconds: t / HZ, heading: Math.abs(c.heading) * 180 / Math.PI, side: Math.abs(c.x) };
}
/** Test 11: brake key down to full pedal (the key map's ramp). */
function pedalRamp(tune) {
  const keys = keyMap(tune);
  for (let i = 1; i < HZ; i++) {
    const k = keys({ brake: true }, 20);
    if ((tune ? k.brake : -k.throttle) >= 1 - 1e-9) return i / HZ;
  }
  return null;
}
/** Test 13: yaw at steer 0.5 with full brake over yaw without brake (100 km/h); lateral kept at full lock. */
function brakeInTurn(tune, v0 = 27.8) {
  const run = (steer, brake) => {
    const rig = createRig({ tune, car: startAt(v0) });
    const keys = keyMap(tune);
    for (let i = 0; i < 1.5 * HZ; i++) rig.step({ throttle: cruise(tune, v0, rig.car.speed), steer });
    let lat = 0, yaw = 0;
    for (let i = 0; i < .3 * HZ; i++) {
      const k = brake ? keys({ brake: true }, rig.car.speed) : { throttle: cruise(tune, v0, rig.car.speed) };
      rig.step({ ...k, steer });
    }
    const c = rig.car;
    yaw = c.yawRate; lat = c.yawRate * Math.hypot(c.speed, c.lateral);
    return { yaw, lat };
  };
  const half = run(.5, false), halfBrake = run(.5, true), lock = run(1, false), lockBrake = run(1, true);
  return { yawRatio: halfBrake.yaw / half.yaw, lateralKept: lockBrake.lat / lock.lat };
}
/** Tests 14 to 17 today: Space (the hand brake) and full steer at 20 m/s. There is no drift state yet. */
function handbrakeSlide(tune, v0 = 20) {
  const rig = createRig({ tune, car: startAt(v0) });
  const keys = keyMap(tune);
  const slipDeg = (c) => Math.atan2(Math.abs(c.lateral), Math.abs(c.speed)) * 180 / Math.PI;
  let to15 = null, peak = 0;
  for (let i = 0; i < 2 * HZ; i++) {
    const k = keys({ right: true, handbrake: true }, rig.car.speed);
    rig.step({ ...k, steer: 1 });
    peak = Math.max(peak, slipDeg(rig.car));
    if (to15 === null && slipDeg(rig.car) >= 15) to15 = (i + 1) / HZ;
  }
  const held = slipDeg(rig.car), speed = rig.car.speed;
  let ends = null;
  for (let i = 0; i < 2 * HZ; i++) { rig.step({ throttle: 0, steer: 0 }); if (ends === null && slipDeg(rig.car) < 5) ends = (i + 1) / HZ; }
  return { to15, peakSlip: peak, slipAfter2s: held, speedAfter2s: speed, slipUnder5After: ends };
}
// ------------------------------------------------------------------ M3: drift and boost

/** One race car on a rig: race-car.mjs composes each tick's tune from the drift and the boost meter. */
export function raceRig(tune, car, units = 0, world = flatWorld, strip = false) {
  const rig = createRig({ tune, world, car });
  let rc = createRaceCar(units);
  const events = [];
  return {
    rig, events,
    get car() { return rig.car; },
    get rc() { return rc; },
    gain(units, source) { rc = { ...rc, boost: gainBoost(rc.boost, units, source) }; },
    /** input: { throttle, steer, brake, drift, boost } */
    step(input) {
      const r = stepRaceCar(rc, tune, input, rig.car, DT);
      rc = r.raceCar;
      for (const e of r.events) events.push({ ...e, tick: rig.stats.ticks });
      // (strip: the same drift with its reward taken out, to measure what the reward is worth)
      return rig.step({ ...input, tune: strip ? { ...r.tune, kick: 0, powerScale: 1 } : r.tune });
    },
  };
}
const slipDegOf = (c, side = 1) => Math.atan2(-side * c.lateral, Math.max(1e-6, c.speed)) * 180 / Math.PI;
const courseOf = (c) => Math.atan2(Math.sin(c.heading) * c.speed + Math.cos(c.heading) * c.lateral, -(-Math.cos(c.heading) * c.speed + Math.sin(c.heading) * c.lateral));
const latLimitAt = (tune, v) => tune.lateral * (1 + .9 * Math.min(1, v / 24)) / 1.9;
const wrapA = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/** Test 14: the drift start at 20 m/s: from the later of the button and the steer to 15 degrees of slip (stick, keys, button 150 ms early). */
function driftStart(tune, v0 = 20) {
  if (!tune) return null;
  const stick = (early = 0) => {
    const r = raceRig(tune, startAt(v0));
    let t = null;
    for (let i = 0; i < 2 * HZ; i++) {
      const steer = i >= early * HZ ? 1 : 0;
      r.step({ throttle: cruise(tune, v0, r.car.speed), steer, brake: 0, drift: true });
      if (t === null && slipDegOf(r.car) >= 15) t = (i + 1) / HZ - early;
    }
    return t;
  };
  const keys = () => {
    const r = raceRig(tune, startAt(v0));
    const k = keyMap(tune);
    let t = null;
    for (let i = 0; i < 2 * HZ; i++) {
      const input = k({ right: true, handbrake: true }, r.car.speed);
      r.step({ ...input, throttle: cruise(tune, v0, r.car.speed) });
      if (t === null && slipDegOf(r.car) >= 15) t = (i + 1) / HZ;
    }
    return t;
  };
  return { stick: stick(), keys: keys(), early150: stick(.15) };
}
/** Test 15: the drift held 2.0 s at 22 m/s on full gas, steer centred after the start: slip, speed change, path radius. */
function driftHold(tune, v0 = 22) {
  if (!tune) return null;
  const r = raceRig(tune, startAt(v0));
  const k = keyMap(tune);
  const slip = [], speed = [], chi = [];
  for (let i = 0; i < 2 * HZ; i++) {
    const input = k({ right: i < 6, handbrake: true }, r.car.speed);
    r.step({ ...input, throttle: 1 });
    slip.push(slipDegOf(r.car)); speed.push(Math.hypot(r.car.speed, r.car.lateral)); chi.push(courseOf(r.car));
  }
  const last = 2 * HZ - 1, half = HZ / 2;
  const v = mean(speed.slice(-HZ));
  const turnRate = wrapA(chi[last] - chi[last - HZ]); // rad over the last second
  const radius = v / Math.abs(turnRate);
  return {
    slip: mean(slip.slice(-half)), speedRate: (speed[last] - speed[half]) / 1.5, speedRateAll: (speed[last] - v0) / 2,
    radius, idealRadius: v * v / latLimitAt(tune, v), phase: r.rc.drift.phase, level: r.rc.drift.level,
  };
}
/** Test 16: with the keys during a hold: 0.6 s steering in, 0.6 s centred, 0.6 s out. Path lateral over the lateral limit. */
function driftRange(tune, v0 = 22) {
  if (!tune) return null;
  const r = raceRig(tune, startAt(v0));
  const k = keyMap(tune);
  const phases = { in: [], centre: [], out: [] }, slips = { in: [], centre: [], out: [] };
  let still = true;
  for (let i = 0; i < 2.1 * HZ; i++) {
    const t = i / HZ;
    const part = t < .3 ? null : t < .9 ? 'in' : t < 1.5 ? 'centre' : 'out';
    const held = { handbrake: true, right: t < .3 || part === 'in', left: part === 'out' };
    const before = r.car;
    const input = k(held, r.car.speed);
    r.step({ ...input, throttle: 1 });
    const c = r.car, v = Math.hypot(c.speed, c.lateral);
    const lat = Math.abs(wrapA(courseOf(c) - courseOf(before))) * HZ * v;
    const tt = t - (part === 'in' ? .3 : part === 'centre' ? .9 : 1.5);
    if (part && tt >= .35) { phases[part].push(lat / latLimitAt(tune, v)); slips[part].push(slipDegOf(c)); }
    if (part && r.rc.drift.phase !== 'drift') still = false;
  }
  return { in: mean(phases.in), centre: mean(phases.centre), out: mean(phases.out), slipIn: mean(slips.in), slipCentre: mean(slips.centre), slipOut: mean(slips.out), held: still };
}
/** Test 17: the button let go after 1.5 s (centred, and steering in): time to under 5 degrees of slip; the counter-swing. */
function driftExit(tune, v0 = 22) {
  if (!tune) return null;
  const once = (steerIn) => {
    const r = raceRig(tune, startAt(v0));
    let release = null, under = null, swing = 0, kick = null;
    for (let i = 0; i < 3.5 * HZ; i++) {
      const t = i / HZ, held = t < 1.5;
      const steer = t < .1 ? 1 : held ? steerIn : 0;
      r.step({ throttle: 1, steer, brake: 0, drift: held });
      const slip = slipDegOf(r.car);
      if (!held && release === null) release = i;
      if (release !== null) {
        if (under === null && slip < 5) under = (i - release + 1) / HZ;
        if (under !== null) swing = Math.max(swing, -slip);
      }
    }
    for (const e of r.events) if (e.type === 'kick') kick = e.level;
    return { seconds: under, swing, kick };
  };
  return { centred: once(0), steerIn: once(1) };
}
/**
 * The drift reward (physics pass): a drift of `seconds` at 22 m/s on full gas, let go; the speed it
 * gains over the same drift with its reward taken out, at its most within 4 s, and the time it lasts
 * (the gain over 1 m/s).
 */
function driftReward(tune, seconds, v0 = 22) {
  if (!tune) return null;
  const run = (strip) => {
    const r = raceRig(tune, startAt(v0), 0, flatWorld, strip);
    const v = [];
    for (let i = 0; i < (seconds + 4) * HZ; i++) {
      const t = i / HZ, held = t < seconds;
      r.step({ throttle: 1, steer: t < .1 ? 1 : 0, brake: 0, drift: held });
      if (!held) v.push(Math.hypot(r.car.speed, r.car.lateral));
    }
    return v;
  };
  const a = run(false), b = run(true), gain = a.map((x, i) => x - b[i]);
  const most = Math.max(...gain);
  return { gain: most, lasts: gain.filter((g) => g > 1).length / HZ, at: gain.indexOf(most) / HZ };
}

/** The crash rows (physics pass): into a 2 m wall at a speed and angle (90: a broadside slide). Tumble, how far it rolled, where it rests, the reset. */
function crashRows(tune) {
  const out = {};
  for (const [v, deg] of [[20, 10], [20, 60], [30, 30], [25, 90], [35, 60], [40, 90]]) {
    const h = deg * Math.PI / 180;
    const car = deg === 90 ? { ...makeCar(-4, 0, 0), lateral: v } : { ...makeCar(-7, 0, h), speed: v };
    const rig = createRig({ tune, world: wallWorld, car });
    let start = null, most = 0, rest = null, reset = null, wheels = null, impact = 0;
    for (let i = 0; i < 9 * HZ; i++) {
      rig.step({ throttle: 0, steer: 0, brake: 0 });
      const s = rig.suspension, t = (i + 1) / HZ;
      impact = Math.max(impact, rig.car.impactSpeed ?? 0);
      if (s.tumble) {
        if (start === null) start = t;
        most = Math.max(most, Math.abs(s.tumble.angle));
        if (rest === null && s.tumble.settled) rest = t;
        if (crashReset(s)) { reset = t; break; }
      } else if (start !== null) { wheels = t; break; }
    }
    out[`${v}@${deg}`] = { closing: impact, tumble: start !== null, rolledDeg: most * 180 / Math.PI, start, rest, reset, wheels };
  }
  return out;
}

/**
 * Roll drag (reference, brief A9): each crash row that tumbles, as one mean deceleration from the tick
 * the tumble starts to rest. `v`: the planar speed after that tick (m/s); `metres`: the path slid until
 * the planar speed falls under 0.6 m/s, the wheels come down, or the reset is due (sum of v x dt);
 * `g`: v^2 / (2 g metres), the measure the staged rollover papers give; `quarterTurns`: the largest body
 * turn over 90 degrees. The car slides along the 2 m wall it hit, so a wall rub is in the number.
 */
export function rollDrag(tune) {
  const out = {};
  for (const [v, deg] of [[25, 90], [35, 60], [40, 90]]) {
    const h = deg * Math.PI / 180;
    const car = deg === 90 ? { ...makeCar(-4, 0, 0), lateral: v } : { ...makeCar(-7, 0, h), speed: v };
    const rig = createRig({ tune, world: wallWorld, car });
    let v0 = null, metres = 0, most = 0, time = 0, sliding = true;
    for (let i = 0; i < 9 * HZ; i++) {
      rig.step({ throttle: 0, steer: 0, brake: 0 });
      const s = rig.suspension, planar = Math.hypot(rig.car.speed, rig.car.lateral);
      if (v0 === null) { if (s.tumble) v0 = planar; else continue; }
      if (!s.tumble || crashReset(s)) break;
      most = Math.max(most, Math.abs(s.tumble.angle)); // the body may turn on after the slide stops
      if (planar < .6) sliding = false;
      if (sliding) { metres += planar * DT; time += DT; }
    }
    out[`${v}@${deg}`] = v0 === null ? null : { v: v0, metres, seconds: time, g: v0 * v0 / (2 * 9.81 * Math.max(metres, 1e-6)), quarterTurns: most / (Math.PI / 2) };
  }
  return out;
}

/** Test 24 (race tune): the boost punch: speed gained in 1.0 s at 30 m/s over the gas alone; from steady top speed, 1.0 s and the time to the boost ceiling with every pip. */
function boostRace(tune) {
  if (!tune) return null;
  const ceiling = tune.boostCeiling ?? 48;
  const run = (v0, seconds, press) => {
    const r = raceRig(tune, startAt(v0), 100);
    let to = null;
    for (let i = 0; i < seconds * HZ; i++) {
      r.step({ throttle: 1, steer: 0, brake: 0, boost: press(i) });
      if (to === null && Math.hypot(r.car.speed, r.car.lateral) >= ceiling - .05) to = (i + 1) / HZ;
    }
    return { v: Math.hypot(r.car.speed, r.car.lateral), to, max: r.rig.stats.maxSpeed, bursts: r.rc.boost.bursts, units: r.rc.boost.units };
  };
  const one = (i) => i === 0;
  const every = (i) => i % 20 === 0; // a fresh press each 1/3 s: the next burst always queued
  const at30 = run(30, 1, one).v - run(30, 1, () => false).v;
  const top = launch(tune).after20;
  const fromTop = run(top, 1, one).v - top;
  const chain = run(top, 6, every);
  const fromRest = raceRig(tune, startAt(0), 100);
  const k = keyMap(tune);
  let t100 = null;
  for (let i = 0; i < 12 * HZ; i++) {
    const held = { gas: true, boost: i % 20 < 10 };
    fromRest.step(k(held, fromRest.car.speed));
    if (t100 === null && fromRest.car.speed >= 27.78) t100 = (i + 1) / HZ;
  }
  return { at30, top, fromTop1s: fromTop, toCeiling: chain.to, ceiling, chainMax: chain.max, bursts: chain.bursts, t100Bursts: t100, maxEver: Math.max(chain.max, fromRest.rig.stats.maxSpeed) };
}

/** Tests 22 and 23: 0 to 100 km/h, and the speed after 20 s, with the gas key (and Shift for today's kickdown). */
function launch(tune, boost = false) {
  const rig = createRig({ tune });
  const keys = keyMap(tune);
  let t100 = null;
  for (let i = 0; i < 20 * HZ; i++) {
    rig.step(keys(boost ? { boost: true } : { gas: true }, rig.car.speed));
    if (t100 === null && rig.car.speed >= 27.78) t100 = (i + 1) / HZ;
  }
  return { t100, after20: rig.car.speed, max: rig.stats.maxSpeed };
}
/** Test 23 (descent): a 6% downhill with full gas (and Shift) for 20 s; the speed never passes 54 m/s? */
function descent(tune, boost) {
  const nz = 461, cell = 5, z0 = -2200;
  const heights = [];
  for (let iz = 0; iz < nz; iz++) for (let ix = 0; ix < 9; ix++) heights.push(.06 * (z0 + iz * cell));
  const world = buildWorld([{ tileId: 'slope', buildings: [], ground: { x0: -20, z0, cellSizeM: cell, nx: 9, nz, heights } }]);
  const ground = (x, z) => .06 * z;
  const rig = createRig({ tune, world, car: { ...startAt(20), y: ground(0, 0) } });
  const keys = keyMap(tune);
  for (let i = 0; i < 20 * HZ && rig.car.z > -2100; i++) rig.step(keys(boost ? { boost: true } : { gas: true }, rig.car.speed));
  return { after: rig.car.speed, max: rig.stats.maxSpeed };
}
/** Test 24 (today only: Shift is kickdown): speed gained in 1.0 s at 30 m/s over the gas alone; from steady top speed. */
function boostPunch(tune) {
  if (tune) return null;
  const gain = (boost, v0, seconds) => {
    const rig = createRig({ tune, car: startAt(v0) });
    for (let i = 0; i < seconds * HZ; i++) rig.step({ throttle: 1, steer: 0, kickdown: boost });
    return rig.car.speed - v0;
  };
  const top = launch(tune).after20;
  const rig = createRig({ tune, car: startAt(top) });
  let to48 = null;
  for (let i = 0; i < 10 * HZ; i++) { rig.step({ throttle: 1, steer: 0, kickdown: true }); if (to48 === null && rig.car.speed >= 48) to48 = (i + 1) / HZ; }
  return { at30: gain(true, 30, 1) - gain(false, 30, 1), fromTop1s: gain(true, top, 1), top, to48 };
}
/** Test 25: the same inputs twice give the same state, bit for bit. */
function sameEachRun(tune) {
  const go = () => {
    const rig = createRig({ tune });
    for (let i = 0; i < 1200; i++) rig.step({ throttle: i < 900 ? 1 : 0, brake: i >= 900 ? 1 : 0, steer: Math.sin(i / 37) * .7 });
    return JSON.stringify(rig.car);
  };
  return go() === go();
}
/** Test 29: 50 m/s (or the top speed) with 0.05 stick noise for 5 s: yaw-rate RMS. */
function stability(tune) {
  let seed = 12345;
  const noise = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return (seed / 2147483648) * 2 - 1; };
  const rig = createRig({ tune, car: startAt(50) });
  const yaw = [];
  for (let i = 0; i < 5 * HZ; i++) { rig.step({ throttle: 1, kickdown: !tune, steer: .05 * noise() }); yaw.push(rig.car.yawRate); }
  return { rms: Math.sqrt(mean(yaw.map((y) => y * y))), speed: rig.car.speed };
}
/** M3 commands on the people-reach grid: a drift held in, centred and out, on its exit, a boost punch and a kick. */
const M3_REACH = Object.freeze([
  (st) => ({ drift: { side: Math.sign(st) || 1, slip: .7, line: 1.3, age: .05, exit: false } }),
  (st) => ({ drift: { side: Math.sign(st) || 1, slip: .49, line: 1, age: 1, exit: false }, thrust: BOOST.punch, drive: BOOST.punch }),
  (st) => ({ drift: { side: Math.sign(st) || 1, slip: .31, line: .7, age: 1, exit: false } }),
  (st) => ({ drift: { side: Math.sign(st) || 1, slip: 0, line: 1, age: 1, exit: true }, kick: 9 }),
  () => ({ thrust: BOOST.punch, drive: BOOST.punch, kick: 9, lateralScale: BOOST.lateralScale }),
]);
/** Test 28: the one-tick escape reach of dodge.ts holds the car's body (the grid of tests/sim/brake-drift.test.ts:151). */
function peopleReach(tune) {
  let checked = 0, outside = 0, worst = -Infinity;
  for (const speed of [-10, 0, 5, 9.5, 25, 45, 54, CAR.speedCap]) for (const lateral of [-4, 4]) for (const yawRate of [-2, 0, 2]) for (const grip of [1, .5])
    for (const steer of [-1, 1]) for (const throttle of [-1, 0, 1]) for (const brake of [0, .45, 1]) for (const handbrake of [false, true]) {
      for (const extra of tune ? [null, ...M3_REACH] : [null]) {
      const c = { ...makeCar(0, 0, 0), speed, lateral, yawRate, grip };
      const rig = createRig({ tune, car: c });
      // (M3: also each drift, boost and kick command of the race tune, on the same grid)
      const next = rig.step({ steer, throttle, brake, handbrake, tune: extra && { ...tune, ...extra(steer) } });
      const reach = vehicleOfCar('p', c, null, flatWorld);
      const fx = Math.sin(next.heading), fz = -Math.cos(next.heading), rx = -fz, rz = fx;
      for (const fore of [-CAR.halfLength, CAR.halfLength]) for (const side of [-CAR.halfWidth, CAR.halfWidth]) {
        const d = zoneDistance(reach, next.x + fore * fx + side * rx, next.z + fore * fz + side * rz);
        checked++; worst = Math.max(worst, d); if (d > 1e-8) outside++;
      }
      }
    }
  return { checked, outside, worstMetres: worst };
}

// ------------------------------------------------------------------ built worlds: walls, cars, props

/** A long wall along x = 0 (a 2 m thick building from z -900 to 300); the car comes in from x < 0 at `deg`. */
const wallWorld = buildWorld([{ tileId: 'wall', buildings: [{ id: 'wall', footprint: [[0, -900], [2, -900], [2, 300], [0, 300]], baseY: 0, topY: 8 }], ground: null }]);
/** Tests 20 and 21: a wall touch at `deg` and 30 m/s, steering held straight with cruise. */
function wallTouch(tune, deg, v0 = 30) {
  const a = deg * Math.PI / 180;
  // Start 3 m before the touch point; heading east of north by `deg` (toward the wall at x = 0).
  const half = CAR.halfLength * Math.sin(a) + CAR.halfWidth * Math.cos(a);
  const x0 = -half - 3 * Math.sin(a), z0 = 0;
  const rig = createRig({ tune, world: wallWorld, car: { ...startAt(v0), x: x0, z: z0, heading: a } });
  let touched = null, minSpeed = Infinity, minGrip = 1, bounce = 0, along = null;
  for (let i = 0; i < 8 * HZ; i++) {
    const c = rig.step({ throttle: cruise(tune, v0, rig.car.speed), steer: 0 });
    const vx = Math.sin(c.heading) * c.speed + Math.cos(c.heading) * c.lateral;
    const planar = Math.hypot(c.speed, c.lateral);
    if (touched === null && c.sinceContact === 0) touched = { i, z: c.z };
    if (touched !== null) {
      if (i - touched.i < HZ) { minSpeed = Math.min(minSpeed, planar); minGrip = Math.min(minGrip, c.grip); bounce = Math.min(bounce, vx); }
      if (along === null && touched.z - c.z >= 100) { along = (i - touched.i) / HZ; break; }
    }
  }
  return { speedLost: 1 - minSpeed / v0, timeLost: along === null ? null : along - 100 / v0, bounce: -bounce, minGrip, touched: touched !== null };
}
/** Test 30: car contact. Side-swipe at 30 m/s on a car at 24 m/s; rear-end at 10 m/s closing; T-bone at 20 m/s. */
function carContact(tune) {
  // The other car: a 1,500 kg box that keeps its own velocity and takes the opposite impulse.
  const other = (x, z, heading, speed) => ({ x, z, heading, vx: Math.sin(heading) * speed, vz: -Math.cos(heading) * speed, mass: 1500, hl: 2.3, hw: .95 });
  const bodyCircles = (o) => {
    const s = Math.sin(o.heading), c = Math.cos(o.heading);
    const body = { key: 'other', mass: o.mass, x: o.x, z: o.z, vx: o.vx, vz: o.vz, box: { heading: o.heading, hl: o.hl, hw: o.hw } };
    return [-1.35, 0, 1.35].map((a) => ({ x: o.x + a * s, z: o.z - a * c, r: o.hw, person: false, body }));
  };
  function run(car, o, { seconds = 1.5, gas = true } = {}) {
    const rig = createRig({ tune, car });
    const v0 = Math.hypot(car.speed, car.lateral);
    const s0 = [o.vx, o.vz];
    let minSpeed = Infinity, peakYaw = 0, otherGain = null, met = false, metAt = 0;
    for (let i = 0; i < seconds * HZ; i++) {
      const contacts = [];
      const c = rig.step({ throttle: gas ? cruise(tune, v0, rig.car.speed) : 0, steer: 0 }, { obstacles: bodyCircles(o), contacts });
      for (const k of contacts) {
        if (!met) metAt = i;
        met = true;
        o.vx += (-k.j * k.nx - k.jt * k.tx) / o.mass;
        o.vz += (-k.j * k.nz - k.jt * k.tz) / o.mass;
      }
      o.x += o.vx * DT; o.z += o.vz * DT;
      if (met && i - metAt < HZ / 2) { minSpeed = Math.min(minSpeed, Math.hypot(c.speed, c.lateral)); peakYaw = Math.max(peakYaw, Math.abs(c.yawRate)); }
      if (met && otherGain === null) otherGain = Math.hypot(o.vx - s0[0], o.vz - s0[1]);
    }
    return { met, speedLost: met ? 1 - minSpeed / v0 : null, peakYaw, otherGain };
  }
  // Side-swipe: both north, the other alongside to the right, the player angled 6 degrees into it.
  const swipe = run({ ...startAt(30), heading: 6 * Math.PI / 180 }, other(2.45, -2, 0, 24));
  // Rear-end: 20 m/s into a car at 10 m/s, 1.5 m ahead (gas off at the touch, as a driver lifts).
  const rear = run(startAt(20), other(0, -6, 0, 10), { gas: false });
  // T-bone: 20 m/s into the side of a stopped car across the road, 1.2 m right of its centre.
  const tbone = run(startAt(20), other(1.2, -5, Math.PI / 2, 0), { seconds: 1, gas: false });
  return { swipe, rear: { ...rear, passed: rear.otherGain / 10 }, tbone };
}
/** Test 31: a lamp post (180 kg, breaks at 6 m/s) at 30 m/s, hit 0.5 m right of the centre line. */
function propHit(tune) {
  const rig = createRig({ tune, car: startAt(30) });
  let broke = false, minSpeed = Infinity, peakYaw = 0;
  for (let i = 0; i < 1.2 * HZ; i++) {
    const contacts = [];
    const prop = { x: .5, z: -12, r: .16, person: false };
    const obstacles = broke ? [] : [Math.hypot(rig.car.speed, rig.car.lateral) >= 6 ? { ...prop, body: { key: 'lamp', x: prop.x, z: prop.z, vx: 0, vz: 0, mass: 180, breakSpeed: 6 } } : prop];
    const c = rig.step({ throttle: cruise(tune, 30, rig.car.speed), steer: 0 }, { obstacles, contacts });
    if (contacts.some((k) => k.key === 'lamp' && k.speed >= 6)) broke = true;
    if (broke) { minSpeed = Math.min(minSpeed, Math.hypot(c.speed, c.lateral)); peakYaw = Math.max(peakYaw, Math.abs(c.yawRate)); }
  }
  return { broke, speedLost: broke ? 1 - minSpeed / 30 : null, peakYaw };
}
/** Test 33: the race R key at 30 m/s (course.mjs respawnPose and, from M3, the rolling respawnSpeed and the contact grace). */
function respawn(tune) {
  const fake = { lane: () => 1.75, at: (s, d) => ({ x: d, z: -s, heading: 0 }) };
  const p = respawnPose(fake, { ...createProgress(), best: 1000 });
  // (today's handling has no race respawn speed: main.js recoverCab places the car at rest)
  return { behind: 1000 - -p.z, speed: tune ? respawnSpeed(30) : 0, contactFree: tune ? RESPAWN.graceTicks / HZ : 0 };
}

// ------------------------------------------------------------------ the city: corner pair and crest

let city = null;
function loadCity() {
  if (city) return city;
  const load = (f) => fs.readFileSync(new URL('../../public/tiles/sf/' + f, import.meta.url));
  return import('../world.mjs').then(({ prepareWorld }) => {
    city = prepareWorld(load('world.colliders.bin'), JSON.parse(load('roads.json')), JSON.parse(load('boundary.json')));
    return city;
  });
}
/** The polyline corner nearest route metre `s`: its vertex, headings in and out, and the turn. */
function cornerAt(route, s) {
  let best = null;
  for (let t = s - 60; t <= s + 60; t += .5) {
    const a = route.at(t - 3).heading, b = route.at(t + 3).heading;
    const turn = Math.atan2(Math.sin(b - a), Math.cos(b - a));
    if (!best || Math.abs(turn) > Math.abs(best.turn)) best = { s: t, turn };
  }
  return { ...best, at: route.at(best.s), hin: route.at(best.s - 20).heading, hout: route.at(best.s + 20).heading, width: Math.min(route.street(best.s - 20).width, route.street(best.s + 20).width) };
}
/**
 * The grip racing line through a 90 degree corner: an arc tangent to the outer edges of both
 * streets that clips the inner corner, with 1.25 m kept from each edge for the body.
 * Radius = w' / (1 - cos 45 degrees) for a usable width w'.
 */
function cornerLine(corner) {
  const usable = corner.width - 2 * 1.25;
  const half = Math.abs(corner.turn) / 2;
  const radius = usable / (1 - Math.cos(half));
  return { usable, radius };
}
/** A path for pure pursuit: entry on the outside, the arc, exit on the outside. Points every 0.5 m. */
function cornerPath(corner, line, exitLength = 80) {
  const side = Math.sign(corner.turn); // +1 right turn, -1 left turn
  const P = corner.at, h1 = corner.hin, h2 = corner.hout;
  const f1 = [Math.sin(h1), -Math.cos(h1)], f2 = [Math.sin(h2), -Math.cos(h2)];
  const n1 = [side * Math.cos(h1), side * Math.sin(h1)], n2 = [side * Math.cos(h2), side * Math.sin(h2)]; // inside normals
  const edge = corner.width / 2 - 1.25;
  // The apex: the inner corner with the body margin kept from both inner edges.
  const apex = [P.x + (n1[0] + n2[0]) * edge, P.z + (n1[1] + n2[1]) * edge];
  const bl = Math.hypot(n1[0] + n2[0], n1[1] + n2[1]);
  const R = line.radius, centre = [apex[0] + (n1[0] + n2[0]) / bl * R, apex[1] + (n1[1] + n2[1]) / bl * R];
  // Tangent points on the outer lines of both streets.
  const t1 = [centre[0] - n1[0] * R, centre[1] - n1[1] * R], t2 = [centre[0] - n2[0] * R, centre[1] - n2[1] * R];
  const pts = [];
  for (let d = 140; d > 0; d -= .5) pts.push([t1[0] - f1[0] * d, t1[1] - f1[1] * d]);
  const a1 = Math.atan2(t1[1] - centre[1], t1[0] - centre[0]), a2 = Math.atan2(t2[1] - centre[1], t2[0] - centre[0]);
  const da = Math.atan2(Math.sin(a2 - a1), Math.cos(a2 - a1));
  const n = Math.ceil(Math.abs(da) * R / .5);
  for (let i = 0; i <= n; i++) { const a = a1 + da * i / n; pts.push([centre[0] + R * Math.cos(a), centre[1] + R * Math.sin(a)]); }
  for (let d = .5; d < exitLength; d += .5) pts.push([t2[0] + f2[0] * d, t2[1] + f2[1] * d]);
  // (the index of the arc's start and end, and of the apex: the arc point nearest it)
  const arcFrom = Math.round(140 / .5) - 1, arcTo = arcFrom + n;
  let apexAt = arcFrom;
  for (let i = arcFrom; i <= arcTo; i++) if (Math.hypot(pts[i][0] - apex[0], pts[i][1] - apex[1]) < Math.hypot(pts[apexAt][0] - apex[0], pts[apexAt][1] - apex[1])) apexAt = i;
  return { pts, start: pts[0], heading: h1, apex, arcFrom, arcTo, apexAt, hout: h2, side };
}
/** Pure pursuit on a point path: steer command for the rig at lookahead clamp(6 + 0.45 v, 6, 30). */
function pursuit(path, fullYawAt) {
  let k = 0;
  return (c) => {
    while (k < path.length - 2 && Math.hypot(path[k + 1][0] - c.x, path[k + 1][1] - c.z) < Math.hypot(path[k][0] - c.x, path[k][1] - c.z)) k++;
    const L = Math.max(6, Math.min(30, 6 + .45 * Math.abs(c.speed)));
    let j = k;
    while (j < path.length - 1 && Math.hypot(path[j][0] - c.x, path[j][1] - c.z) < L) j++;
    const dx = path[j][0] - c.x, dz = path[j][1] - c.z;
    const fx = Math.sin(c.heading), fz = -Math.cos(c.heading);
    const ahead = dx * fx + dz * fz, right = dx * -fz + dz * fx;
    const curvature = 2 * right / Math.max(1, ahead * ahead + right * right);
    const yaw = curvature * c.speed;
    const offLine = Math.hypot(path[k][0] - c.x, path[k][1] - c.z);
    return { steer: Math.max(-1, Math.min(1, yaw / fullYawAt(Math.abs(c.speed)))), offLine, done: k >= path.length - 40 };
  };
}
/** Test 18: the highest steady speed that holds the grip line through the corner (no wall, within 1.0 m of the line). */
async function cornerSpeed(tune, s) {
  const { route, world } = await loadCity();
  const corner = cornerAt(route, s);
  const line = cornerLine(corner);
  const { pts, start, heading } = cornerPath(corner, line);
  const lockTable = [8, 12, 16, 20, 24, 28, 34].map((v) => [v, fullLock(tune, v).steady]);
  const fullYawAt = (v) => {
    if (v <= lockTable[0][0]) return lockTable[0][1];
    for (let i = 1; i < lockTable.length; i++) if (v <= lockTable[i][0]) {
      const [a, ya] = lockTable[i - 1], [b, yb] = lockTable[i];
      return ya + (yb - ya) * (v - a) / (b - a);
    }
    return lockTable.at(-1)[1];
  };
  const tryAt = (v) => {
    const y = meshY(world, start[0], start[1]);
    const rig = createRig({ tune, world, tireHeight: () => 0, car: { ...makeCar(start[0], start[1], heading, y), speed: v } });
    const steerFor = pursuit(pts, fullYawAt);
    let worst = 0, hits = 0;
    for (let i = 0; i < (300 / v) * HZ; i++) {
      const { steer, offLine, done } = steerFor(rig.car);
      if (done) break;
      const c = rig.step({ throttle: cruise(tune, v, rig.car.speed), steer });
      if (i > 20) worst = Math.max(worst, offLine);
      hits = c.hits;
    }
    return worst <= 1.0 && hits === 0;
  };
  let lo = 8, hi = 34;
  if (!tryAt(lo)) return { corner: round(corner.s, 1), radius: line.radius, width: corner.width, speed: null };
  for (let k = 0; k < 12; k++) { const m = (lo + hi) / 2; if (tryAt(m)) lo = m; else hi = m; }
  return { corner: round(corner.s, 1), turnDeg: round(corner.turn * 180 / Math.PI, 1), width: corner.width, radius: round(line.radius, 1), speed: lo };
}
/**
 * Test 19: the 90 degree corner (Beach St to Mason St), drift line against grip line. Both cars start
 * 140 m before the arc at 27 m/s on the outside line; each brakes at 8 m/s^2 to its own entry speed,
 * takes the arc (grip: holding that speed; drift: the drift button held from the turn-in, released
 * 14 degrees before the exit heading, the kick, full gas) and drives out on full gas. Each line's
 * entry speed is the best of a 0.25 m/s grid that holds the line within 1.0 m with no wall hit.
 * The time runs from 40 m before the apex to 150 m after it, along the line.
 */
async function cornerDuel(tune, s) {
  if (!tune) return null;
  const { route, world } = await loadCity();
  const corner = cornerAt(route, s);
  const line = cornerLine(corner);
  const path = cornerPath(corner, line, 220);
  const { pts } = path;
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const apexS = cum[path.apexAt], arcS = cum[path.arcFrom];
  const DEG = Math.PI / 180;
  const wrapA = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  // (the grip line steers as test 18 does: pure pursuit on the nose with the full-lock yaw table)
  const lockTable = [8, 12, 16, 20, 24, 28, 34].map((v) => [v, fullLock(tune, v).steady]);
  const fullYawAt = (v) => {
    if (v <= lockTable[0][0]) return lockTable[0][1];
    for (let i = 1; i < lockTable.length; i++) if (v <= lockTable[i][0]) { const [a, ya] = lockTable[i - 1], [b, yb] = lockTable[i]; return ya + (yb - ya) * (v - a) / (b - a); }
    return lockTable.at(-1)[1];
  };
  function run(mode, vc, trail = 0) {
    const gripSteer = pursuit(pts, fullYawAt);
    const [x0, z0] = path.start;
    const rig = createRig({ tune, world, car: { ...makeCar(x0, z0, path.heading, meshY(world, x0, z0)), speed: 27 } });
    let rc = createRaceCar(0), k = 0, tIn = null, tOut = null, worst = 0, hits = 0, pressed = false, released = false, kick = 0, minV = Infinity, exitV = null;
    for (let i = 0; i < 30 * HZ; i++) {
      const c = rig.car;
      const d2 = (j) => (pts[j][0] - c.x) ** 2 + (pts[j][1] - c.z) ** 2;
      while (k < pts.length - 2 && d2(k + 1) < d2(k)) k++;
      const along = cum[k], offLine = Math.sqrt(d2(k));
      if (tIn === null && along >= apexS - 40) tIn = i;
      if (along >= apexS + 150 || k >= pts.length - 3) { tOut = along >= apexS + 150 ? i : null; break; }
      const fx = Math.sin(c.heading), fz = -Math.cos(c.heading);
      const vx = fx * c.speed - fz * c.lateral, vz = fz * c.speed + fx * c.lateral;
      const v = Math.hypot(vx, vz), chi = Math.atan2(vx, -vz);
      const remaining = Math.abs(wrapA(path.hout - chi));
      const toArc = arcS - along;
      const lead = mode === 'drift' ? .06 * v : 0;
      // (grip: `trail` m/s^2 of braking carried into the arc down to vc at the apex, the trail-brake line)
      const atArc = trail > 0 ? Math.sqrt(vc * vc + 2 * trail * Math.max(0, apexS - arcS)) : vc;
      const inArc = trail > 0 && along < apexS ? Math.sqrt(vc * vc + 2 * trail * Math.max(0, apexS - along)) : vc;
      let want = toArc > lead ? Math.sqrt(atArc * atArc + 2 * 8 * Math.max(0, toArc - lead)) : remaining < (mode === 'drift' ? 14 : 25) * DEG || along > cum[path.arcTo] ? 99 : inArc;
      let throttle = Math.max(0, Math.min(1, (want - v) * 1.2)), brake = Math.max(0, Math.min(1, (v - want) * .5));
      const L = Math.max(5, Math.min(18, 5 + .35 * v));
      let j = k;
      while (j < pts.length - 1 && d2(j) < L * L) j++;
      const error = wrapA(Math.atan2(pts[j][0] - c.x, -(pts[j][1] - c.z)) - chi);
      const inDrift = mode === 'drift' && rc.drift.phase === 'drift';
      // (the drift steers the path in or out: the bearing error and the offset to the right of the line)
      const tx = pts[k + 1][0] - pts[k][0], tz = pts[k + 1][1] - pts[k][1], tl = Math.hypot(tx, tz) || 1;
      const right = ((c.x - pts[k][0]) * -tz + (c.z - pts[k][1]) * tx) / tl;
      let steer = mode === 'grip' ? gripSteer(c).steer : Math.max(-1, Math.min(1, error * (1.6 + .08 * v) - c.yawRate * .2));
      if (inDrift) {
        // In the drift the driver sets the path's share of the lateral limit (0.7 out to 1.3 in): the
        // line's own curvature, plus corrections for the course error and the offset.
        const ka = Math.max(0, k - 4), kb = Math.min(pts.length - 2, k + 4);
        const ha = Math.atan2(pts[ka + 1][0] - pts[ka][0], -(pts[ka + 1][1] - pts[ka][1])), hb = Math.atan2(pts[kb + 1][0] - pts[kb][0], -(pts[kb + 1][1] - pts[kb][1]));
        const curve = wrapA(hb - ha) / Math.max(.5, cum[kb] - cum[ka]);
        const headingErr = wrapA(Math.atan2(tx, -tz) - chi);
        const want = v * v * curve + 3 * v * headingErr - 2 * right;
        const share = want * path.side / latLimitAt(tune, v);
        steer = path.side * Math.max(-1, Math.min(1, (share - 1) / .3));
      }
      let drift = false;
      if (mode === 'drift') {
        if (!pressed && toArc <= lead) pressed = true;
        // (a level 2 line: released 14 degrees before the exit heading, or before the drift reaches level 3)
        if (pressed && !released && rc.drift.phase === 'drift' && (remaining < 14 * DEG || rc.drift.time >= 1.6)) released = true;
        drift = pressed && !released;
        if (drift && rc.drift.phase !== 'drift') steer = path.side * Math.max(.7, Math.abs(steer));
        if (drift) brake = Math.min(brake, .45);
      }
      const r = stepRaceCar(rc, tune, { drift, boost: false, steer, throttle, brake }, c, DT);
      for (const e of r.events) if (e.type === 'kick') { kick = e.level; exitV = v; }
      rc = r.raceCar;
      const next = rig.step({ throttle, steer, brake, tune: r.tune });
      if (along > arcS - 5 && along < cum[path.arcTo] + 40) { worst = Math.max(worst, offLine); minV = Math.min(minV, v); }
      hits = next.hits;
    }
    const ok = tIn !== null && tOut !== null && hits === 0 && worst <= 1.0 && (mode === 'grip' || kick > 0);
    return { ok, seconds: ok ? (tOut - tIn) / HZ : null, entry: vc, worst, minSpeed: minV, level: kick, exitSpeed: exitV };
  }
  const best = (mode) => {
    let top = null;
    for (const trail of mode === 'grip' ? [0, 1.5, 3, 4.5, 6] : [0]) for (let vc = 12; vc <= 30.001; vc += .25) {
      const r = run(mode, vc, trail);
      if (r.ok && (!top || r.seconds < top.seconds)) top = { ...r, trail };
    }
    return top;
  };
  // The drift line: the drift held centred on the line, so its entry speed is the one whose centred
  // drift radius is the line's (v^2 / R = the lateral limit at v), within 0.5 m/s.
  let vLine = 20;
  for (let n = 0; n < 30; n++) vLine = Math.sqrt(line.radius * tune.lateral * (1 + .9 * Math.min(1, vLine / 24)) / 1.9);
  const lineRun = (() => {
    let top = null;
    for (const dv of [-.5, -.25, 0, .25, .5]) { const r = run('drift', vLine + dv); if (r.ok && (!top || r.seconds < top.seconds)) top = r; }
    return top;
  })();
  const grip = best('grip'), drift = lineRun, any = best('drift');
  return { corner: round(corner.s, 1), radius: round(line.radius, 1), vLine, grip, drift, gain: grip && drift ? grip.seconds - drift.seconds : null,
    best: any, bestGain: grip && any ? grip.seconds - any.seconds : null };
}
/**
 * A full leg 1 on the real city (route metre 24 to the Marina Green finish), the race autopilot
 * (autopilot.mjs) driving the race tune through race-car.mjs, with the pickups of the course
 * (pickups.mjs, the city's crosswalks and colliders), and Dax's rail with his scripted bursts and
 * his cells, run alone (no band, base pace 1). `use`: { drift, boost } for the autopilot.
 */
async function lap(tune, use = { drift: true, boost: true }) {
  if (!tune) return null;
  const { route, world } = await loadCity();
  const { finishMetre, COURSE: course, createProgress: cp, advanceProgress, crossed } = await import('./course.mjs');
  const { layoutPickups, crosswalksNear, createPickups, stepPickups } = await import('./pickups.mjs');
  const { raceAutopilot } = await import('./autopilot.mjs');
  // (the driver plans its braking at this tune's brake limit, so the lap shows the tune's brakes)
  const brakePlan = tune.brake;
  const { buildProfile, createRail, stepRail, createDaxBoost, stepDaxBoost } = await import('./rival-rail.mjs');
  const { pipsReady, firing, gainBoost } = await import('./boost.mjs');
  const { circleBlocked } = await import('../../src/sim/world.ts');
  const markings = JSON.parse(fs.readFileSync(new URL('../../public/tiles/sf/street-markings.json', import.meta.url)));
  const finish = finishMetre(route);
  const cells = layoutPickups(route, crosswalksNear(route, markings.junctions, course.start, finish), { blocked: (x, z) => circleBlocked(world, x, z, 1.2) });
  // The player.
  const p0 = route.at(course.start, route.lane(course.start) + course.slot);
  const r = raceRig(tune, { ...makeCar(p0.x, p0.z, p0.heading, meshY(world, p0.x, p0.z)), speed: 0 }, 0, world);
  let pk = createPickups(cells), prog = cp(), ticks = 0, wallHits = 0, maxSpeed = 0, worstOff = 0;
  const limit = 6 * 60 * HZ;
  for (; ticks < limit; ticks++) {
    const c = r.car, near = route.nearest(c.x, c.z);
    prog = advanceProgress(prog, near);
    if (crossed(prog, finish)) break;
    worstOff = Math.max(worstOff, near.dist);
    const input = raceAutopilot(route, c, near, { lateral: tune.lateral, brakePlan, drift: use.drift, boost: use.boost, pips: pipsReady(r.rc.boost), firing: firing(r.rc.boost), drifting: r.rc.drift.phase === 'drift' });
    const t = stepPickups(pk, [{ who: 'player', x: c.x, z: c.z }], ticks);
    pk = t.pickups;
    for (const got of t.taken) r.gain(got.units, got.type);
    const hitsBefore = c.hits;
    const next = r.step(input);
    if (next.hits > hitsBefore) wallHits++;
    maxSpeed = Math.max(maxSpeed, Math.hypot(next.speed, next.lateral));
  }
  // Dax alone on his rail.
  const profile = buildProfile(route, course.start, finish + 120);
  const targetOffset = (s) => route.lane(s) - (route.street(s).oneway ? course.slot : 2.4);
  let rail = createRail(course.start, targetOffset(course.start)), dax = createDaxBoost(), dpk = createPickups(cells), dt = 0;
  for (; dt < limit && rail.s < finish; dt++) {
    const q = route.at(rail.s, rail.offset);
    const t = stepPickups(dpk, [{ who: 'dax', x: q.x, z: q.z }], dt);
    dpk = t.pickups;
    for (const got of t.taken) dax = { ...dax, boost: gainBoost(dax.boost, got.units, got.type) };
    const b = stepDaxBoost(dax, rail.s, DT);
    dax = b.dax;
    rail = stepRail(rail, { profile, dt: DT, pace: 1, targetOffset, player: null, thrust: b.thrust });
  }
  const ev = r.events;
  return {
    seconds: ticks < limit ? ticks / HZ : null, wallHits, maxSpeed, worstOff,
    cells: pk.taken.player ?? 0, gold: pk.gold.player ?? 0, cellCount: cells.length,
    bursts: r.rc.boost.bursts, kicks: ev.filter((e) => e.type === 'kick').length, levels: ev.filter((e) => e.type === 'kick').map((e) => e.level),
    drifts: ev.filter((e) => e.type === 'start').length, cancels: ev.filter((e) => e.type === 'cancel').map((e) => e.reason + '@' + Math.round(e.seconds * 10) / 10),
    driftSeconds: r.rc.drift.total, gained: r.rc.boost.gained,
    dax: { seconds: dt < limit ? dt / HZ : null, bursts: dax.bursts, cells: dpk.taken.dax ?? 0 },
  };
}
let meshYFn = null;
function meshY(world, x, z) { return meshYFn ? meshYFn(world, x, z) : 0; }
/** Test 32: air time and landing speed loss over the Bay St crest (route metre 3,458) at v. */
async function crest(tune, v) {
  const { route, world } = await loadCity();
  const s0 = 3277, lane = route.lane(s0), p = route.at(s0, lane);
  const rig = createRig({ tune, world, car: { ...makeCar(p.x, p.z, p.heading, meshY(world, p.x, p.z)), speed: v } });
  const pts = [];
  for (let s = s0; s < 3777; s += 1) { const q = route.at(s, route.lane(s)); pts.push([q.x, q.z]); }
  const lockTable = (sp) => fullLockCache(tune, sp);
  const steerFor = pursuit(pts, lockTable);
  let air = 0, maxAir = 0, landing = 0, lostOnLanding = 0, beforeLand = v;
  for (let i = 0; i < (480 / v) * HZ; i++) {
    const { steer } = steerFor(rig.car);
    const prev = rig.car;
    // (towed at v up the climb, so the car meets the crest at v; free from metre 3,440)
    if (route.nearest(prev.x, prev.z).s < 3417) { const k = v / Math.max(1, Math.hypot(prev.speed, prev.lateral)); rig.car = { ...prev, speed: prev.speed * k, lateral: prev.lateral * k }; }
    const c = rig.step({ throttle: 1, kickdown: !tune, steer });
    if (!c.grounded) { air++; maxAir = Math.max(maxAir, air); beforeLand = Math.hypot(c.speed, c.lateral); }
    else if (air > 0) { landing = Math.max(landing, c.landingSpeed); lostOnLanding = Math.max(lostOnLanding, 1 - Math.hypot(c.speed, c.lateral) / beforeLand); air = 0; }
  }
  return { airSeconds: maxAir / HZ, landingSpeed: landing, lostOnLanding };
}
const lockCache = new Map();
function fullLockCache(tune, v) {
  const key = (tune ? JSON.stringify(tune) : 'today') + Math.round(v);
  if (!lockCache.has(key)) lockCache.set(key, fullLock(tune, Math.max(6, Math.round(v))).steady);
  return lockCache.get(key);
}

// ------------------------------------------------------------------ the reference rows (race-reference-2a)
// Like-for-like measures for the outside reference table (work/race-reference-2a/REFERENCE.md):
// the g-g envelope, the tyre's side limit against the turn limit, the brake rise, the 63% and 90%
// yaw response, stops on a 17% grade, the input lag of a 30 and a 120 fps frame. Times here count
// from the tick the input first acts (t = 0), so the first sample is at 1/60 s. (The older `t63`
// fields above count from the end of that first tick: one tick, 16.7 ms, less.)

/** Every race tune the reference compares: before the physics pass (current), the race tunes, the hot tune (one for every car). */
export const REFERENCE_TUNES = Object.freeze({
  'current taxi': CURRENT_TUNES.taxi, 'current longshore': CURRENT_TUNES.longshore, 'current riptide': CURRENT_TUNES.riptide,
  'race taxi': RACE_TUNES.taxi, 'race longshore': RACE_TUNES.longshore, 'race riptide': RACE_TUNES.riptide,
  hot: HOT_TUNE,
});
/** The velocity of a car state on the ground plane, [x, z]. */
const velocityOf = (c) => [Math.sin(c.heading) * c.speed + Math.cos(c.heading) * c.lateral, -Math.cos(c.heading) * c.speed + Math.sin(c.heading) * c.lateral];
/** One tick's acceleration in the path frame, m/s^2: `along` the velocity (+ faster) and `across` it (size). */
function pathAccel(before, after) {
  const [x0, z0] = velocityOf(before), [x1, z1] = velocityOf(after);
  const ax = (x1 - x0) / DT, az = (z1 - z0) / DT;
  const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2, m = Math.hypot(mx, mz) || 1;
  return { along: (ax * mx + az * mz) / m, across: Math.abs(ax * -mz + az * mx) / m };
}
/** Moving mean over `n` samples (trailing), so one tick's step does not read as a peak. */
const smooth = (a, n = 5) => a.map((_, i) => mean(a.slice(Math.max(0, i - n + 1), i + 1)));
/** First time (s) a series sampled at t = 0, 1/HZ, ... reaches `level`, linear between samples. */
const crossFrom0 = (series, level) => firstCross(series, level);

/**
 * The g-g envelope at v0 (brief A1): full brake with a steer from 0 to full lock, two ways: both at
 * once from a straight cruise ("at once"), and the steer held 1.5 s first, then the brake ("trail").
 * Per tick, the path-frame accelerations (5-tick mean) for 0.6 s or down to half of v0. Returns the
 * largest total, the axes it is judged on (the straight full-brake peak and the steady full-lock
 * lateral at v0) and the trace points (every third tick) for the plot.
 */
export function ggEnvelope(tune, v0) {
  const steers = [0, .1, .2, .3, .4, .5, .6, .7, .8, .9, 1];
  const runs = [];
  for (const mode of ['at once', 'trail']) for (const steer of steers) {
    const rig = createRig({ tune, car: startAt(v0) });
    for (let i = 0; i < .5 * HZ; i++) rig.step({ throttle: cruise(tune, v0, rig.car.speed), steer: 0 });
    if (mode === 'trail') for (let i = 0; i < 1.5 * HZ; i++) rig.step({ throttle: cruise(tune, v0, rig.car.speed), steer });
    const along = [], across = [];
    for (let i = 0; i < .6 * HZ && Math.hypot(rig.car.speed, rig.car.lateral) > v0 / 2; i++) {
      const before = rig.car;
      rig.step({ throttle: 0, brake: 1, steer });
      const a = pathAccel(before, rig.car);
      along.push(a.along); across.push(a.across);
    }
    const lo = smooth(along), la = smooth(across);
    let peak = { total: 0, along: 0, across: 0 };
    for (let i = 0; i < lo.length; i++) { const total = Math.hypot(lo[i], la[i]); if (total > peak.total) peak = { total, along: lo[i], across: la[i] }; }
    runs.push({ mode, steer, peak, maxDecel: Math.max(...lo.map((x) => -x)), maxAcross: Math.max(...la), trace: lo.map((x, i) => [round(-x, 2), round(la[i], 2)]).filter((_, i) => i % 3 === 2) });
  }
  const brakeAxis = runs.find((r) => r.mode === 'at once' && r.steer === 0).maxDecel;
  const lateralAxis = fullLock(tune, v0).lateral;
  const top = runs.reduce((a, r) => (r.peak.total > a.peak.total ? r : a));
  const larger = Math.max(brakeAxis, lateralAxis);
  return { v0, brakeAxis, lateralAxis, total: top.peak.total, at: { mode: top.mode, steer: top.steer, decel: -top.peak.along, lateral: top.peak.across }, overLarger: top.peak.total / larger, circleBreak: top.peak.total > 1.15 * larger, runs };
}

/**
 * The tyre's side limit against the turn limit at v (brief A2), m/s^2 on flat dry road at the static
 * wheel load. `tyre`: what race-driving.ts lets the tyres hold (raceLateral: the lateral value with
 * the arcade corner gain below 24 m/s and the speed rise above 25 m/s); `lock`: what full lock asks
 * for (the steering geometry); `yawCap`: maxYaw x v; `measured`: the steady full-lock lateral of
 * the harness. The turn at full lock is the least of the three: `limit` names which one holds it.
 */
export function sideLimits(tune, v) {
  const tyre = raceLateral(tune, v);
  const cornering = tune.lateral * tune.overdrive / 1.9 * aeroGain(tune, v) * (1 + .9 * Math.min(1, v / 24));
  const turn = REFERENCE_DRIVE.wheelbase * cornering;
  const lockAngle = Math.atan(turn / Math.max(v * v, turn / Math.tan(REFERENCE_DRIVE.steerLock)));
  const lock = v * v * Math.tan(lockAngle) / REFERENCE_DRIVE.wheelbase;
  const yawCap = tune.maxYaw * v;
  const measured = fullLock(tune, v).lateral;
  const least = Math.min(tyre, lock, yawCap);
  return { v, tyre, lock, yawCap, measured, limit: least === tyre ? 'tyre' : least === yawCap ? 'yaw cap' : 'lock' };
}

/** Brake rise (brief A5): from the brake input to 90% of the stop's peak deceleration, by the brake key (race key map) and by a full pedal step. */
export function brakeRise(tune, v0 = 27.78) {
  const run = (useKey) => {
    const rig = createRig({ tune, car: startAt(v0) });
    const keys = keyMap(tune);
    const decel = [0];
    for (let i = 0; i < 1.2 * HZ; i++) {
      const before = rig.car;
      rig.step(useKey ? keys({ brake: true }, rig.car.speed) : { throttle: 0, brake: 1, steer: 0 });
      decel.push(-pathAccel(before, rig.car).along);
    }
    const peak = Math.max(...decel);
    return { peak, t90: crossFrom0(decel, .9 * peak), t50: crossFrom0(decel, .5 * peak) };
  };
  return { key: run(true), pedal: run(false) };
}

/**
 * Steering response like for like (brief A6), properly timed from t = 0: a stick step to half the
 * full-lock yaw (stickStep's steer), and the right key held (the key map's wind). Time to 63% and
 * to 90% of the steady yaw (ISO 7401's response time is the 90% one), and the yaw overshoot. `ramp`:
 * the time the input takes to reach its final value (stick: one tick; keys: to full lock).
 */
export function steerResponse(tune, v0 = 30) {
  const stick = stickStep(tune, v0);
  const s = holdSteer(tune, v0, stick.steer, 2.0, .25).yaw;
  const yawS = [0, ...s], steadyS = mean(s.slice(-HZ / 2));
  const rig = createRig({ tune, car: startAt(v0) });
  const keys = keyMap(tune);
  const yawK = [0];
  for (let i = 0; i < 2.5 * HZ; i++) {
    rig.step({ ...keys({ right: true }, rig.car.speed), throttle: cruise(tune, v0, rig.car.speed) });
    yawK.push(yawOf(rig.car));
  }
  const steadyK = mean(yawK.slice(-HZ / 2));
  return {
    v0,
    stick: { t63: crossFrom0(yawS, .632 * steadyS), t90: crossFrom0(yawS, .9 * steadyS), overshoot: Math.max(...yawS) / steadyS - 1, ramp: 1 / HZ },
    keys: { t63: crossFrom0(yawK, .632 * steadyK), t90: crossFrom0(yawK, .9 * steadyK), overshoot: Math.max(...yawK) / steadyK - 1, ramp: keyStep(tune, v0).full },
  };
}

/** A plane at `grade` (rise over run; + falls toward the north, the way a car at heading 0 drives). */
function gradeWorld(grade) {
  const nz = 81, cell = 5, z0 = -340;
  const heights = [];
  for (let iz = 0; iz < nz; iz++) for (let ix = 0; ix < 9; ix++) heights.push(grade * (z0 + iz * cell));
  return buildWorld([{ tileId: 'grade', buildings: [], ground: { x0: -20, z0, cellSizeM: cell, nx: 9, nz, heights } }]);
}
/**
 * A stop with the brake key from v0 (brief A3), after `settle` s of cruise at v0 so the car follows the
 * slope (a car set down at speed on a down grade flies before it lands); `steer(car)` keeps it on its
 * line. Distance along the path from the brake key; mean deceleration v0'^2 / 2d with v0' the speed
 * at the key. `air`: ticks off the ground during the stop.
 */
function settledStop(tune, world, car, { v0 = 27.78, settle = 1.5, steer = () => 0 } = {}) {
  const rig = createRig({ tune, world, car });
  for (let i = 0; i < settle * HZ; i++) rig.step({ throttle: cruise(tune, v0, rig.car.speed), steer: steer(rig.car) });
  const keys = keyMap(tune);
  const vKey = Math.hypot(rig.car.speed, rig.car.lateral);
  let t = 0, metres = 0, air = 0;
  while (rig.car.speed > .3 && t < 20 * HZ) {
    const { x, z } = rig.car;
    rig.step({ ...keys({ brake: true }, rig.car.speed), steer: steer(rig.car) });
    metres += Math.hypot(rig.car.x - x, rig.car.z - z);
    if (rig.car.grounded === false) air++;
    t++;
  }
  return { vKey, metres, seconds: t / HZ, decel: vKey * vKey / (2 * metres), air, hits: rig.car.hits };
}
/** The stop on a straight 17% plane: + down the slope, - up it. */
function gradeStop(tune, grade, v0 = 27.78) {
  return { grade, ...settledStop(tune, gradeWorld(grade), { ...startAt(v0), y: 0 }, { v0 }) };
}
/** The steepest 40 m of the north course (route metre, rise over run along the course) and a stop each way across it. */
async function courseGradeStops(tune, v0 = 27.78) {
  const { route, world } = await loadCity();
  const { COURSE } = await import('./course.mjs');
  const yAt = (s) => { const p = route.at(s, route.lane(s)); return meshY(world, p.x, p.z); };
  let best = { s: 0, grade: 0 };
  for (let s = COURSE.start + 40; s < COURSE.finish - 40; s += 5) {
    const g = (yAt(s + 20) - yAt(s - 20)) / 40;
    if (Math.abs(g) > Math.abs(best.grade)) best = { s, grade: g };
  }
  const run = (dir) => {
    // (dir +1 drives the course's way, -1 against it: cruise in on the lane line 1.5 s, the brake key
    // 15 m before the steep stretch's middle; pure pursuit keeps the lane)
    const sKey = best.s - dir * 15, s0 = sKey - dir * v0 * 1.5;
    const pts = [];
    for (let s = s0 - dir * 20; dir > 0 ? s < sKey + 120 : s > sKey - 120; s += dir) { const q = route.at(s, route.lane(s)); pts.push([q.x, q.z]); }
    const p = route.at(s0, route.lane(s0));
    const heading = dir > 0 ? p.heading : p.heading + Math.PI;
    const steerFor = pursuit(pts, (sp) => fullLockCache(tune, sp));
    const r = settledStop(tune, world, { ...makeCar(p.x, p.z, heading, meshY(world, p.x, p.z)), speed: v0 }, { v0, steer: (c) => steerFor(c).steer });
    return { down: dir * best.grade < 0, ...r };
  };
  return { metre: best.s, grade: best.grade, ways: [run(1), run(-1)] };
}
/**
 * Frame rate (brief A7). main.js steps the sim at a fixed 1/60 s (an accumulator, frames up to 0.16 s),
 * so a 30 or 120 fps display never changes the step: the stop and the side grip are the same ticks.
 * This plays the 100 km/h stop through that frame loop (main.js frame(): accumulator += dt, a tick
 * per 1/60 s), and gives the display lag a frame adds: from a key press to the first frame that shows
 * its effect, at most one frame at 30 fps and one tick at 60 or 120 fps (at 120 fps every second
 * frame runs no tick). `lagMetres`: that lag at 100 km/h.
 */
export function frameRate(tune, fps) {
  const frame = 1 / fps;
  const rig = createRig({ tune, car: startAt(27.78) });
  const keys = keyMap(tune);
  let acc = 0, ticks = 0;
  for (let f = 0; f < 20 * fps && rig.car.speed > .3; f++) {
    acc += frame;
    while (acc >= DT - 1e-12 && rig.car.speed > .3) { acc -= DT; rig.step(keys({ brake: true }, rig.car.speed)); ticks++; }
  }
  const worstLag = Math.max(frame, DT);
  return { fps, stopMetres: -rig.car.z, ticks, lateral30: fullLock(tune, 30).lateral, worstLag, lagMetres: 27.78 * worstLag };
}

/** Every reference row for one race tune; `withCity`: also the steepest 40 m of the north course. */
export async function referenceRows(tune, { withCity = false } = {}) {
  const sim = await import('../../src/sim/world.ts');
  meshYFn = sim.meshGroundHeight;
  const flat = stop(tune, 27.78);
  return {
    gg: Object.fromEntries([20, 30, 40].map((v) => [v, ggEnvelope(tune, v)])),
    side: [8, 10, 15, 20, 30, 45].map((v) => sideLimits(tune, v)),
    brakeRise: brakeRise(tune),
    steer: steerResponse(tune, 30),
    grade: { flat: { metres: flat.metres, decel: 27.78 * 27.78 / (2 * flat.metres) }, down17: gradeStop(tune, .17), up17: gradeStop(tune, -.17) },
    course: withCity ? await courseGradeStops(tune) : null,
    frames: [30, 60, 120].map((fps) => frameRate(tune, fps)),
    wetBlind: (() => { const d = createRig({ tune, wetness: 0 }), w = createRig({ tune, wetness: 1 }); return JSON.stringify(carLimits(d.car, d.suspension, ROAD.wheels, 0, { tune })) === JSON.stringify(carLimits(w.car, w.suspension, ROAD.wheels, 1, { tune })); })(),
    top: { plain: launch(tune).after20, boosted: boostRace(tune).maxEver },
    rollDrag: rollDrag(tune),
    stop100: flat.metres,
  };
}

// ------------------------------------------------------------------ all rows

/** Every row the harness can measure for one tune. `withCity`: also the corner pair and the crest. */
export async function measure(name, { withCity = true, tune: override = undefined, only = null } = {}) {
  const tune = override === undefined ? TUNES[name] : override;
  const sim = await import('../../src/sim/world.ts');
  meshYFn = sim.meshGroundHeight;
  const out = { tune: name };
  out.stick = Object.fromEntries([15, 30, 45].map((v) => [v, stickStep(tune, v)]));
  out.key30 = keyStep(tune, 30);
  if (tune) out.weather = wetRows(tune);
  out.fullLock = Object.fromEntries([15, 30, 45].map((v) => [v, fullLock(tune, v)]));
  out.lateral30 = out.fullLock[30].lateral;
  out.laneChange = { 30: laneChange(tune, 30), 45: laneChange(tune, 45) };
  out.slalom = slalom(tune, 25);
  out.stops = { 16.7: stop(tune, 16.7), 27.8: stop(tune, 27.8), 38.9: stop(tune, 38.9) };
  out.ramp = pedalRamp(tune);
  out.brakeTurn = brakeInTurn(tune);
  out.handbrake = handbrakeSlide(tune);
  out.driftStart = driftStart(tune);
  out.driftHold = driftHold(tune);
  out.driftRange = driftRange(tune);
  out.driftExit = driftExit(tune);
  out.boostRace = boostRace(tune);
  out.launch = launch(tune);
  out.launchBoost = launch(tune, true);
  out.descent = descent(tune, !tune);
  out.boost = boostPunch(tune);
  out.same = sameEachRun(tune);
  out.stability = stability(tune);
  out.reach = peopleReach(tune);
  out.wall10 = wallTouch(tune, 10);
  out.wall30 = wallTouch(tune, 30);
  out.contact = carContact(tune);
  out.prop = propHit(tune);
  out.respawn = respawn(tune);
  out.driftReward = { 1.2: driftReward(tune, 1.2), 2.0: driftReward(tune, 2.0) };
  out.crash = crashRows(tune);
  out.lateral45 = out.fullLock[45].lateral;
  // People safety over every trace above: the hardest path turn and velocity change seen.
  const traceRigs = [];
  for (const v of [8, 15, 20, 30, 45]) for (const steer of [1, -1, .5]) {
    const { rig } = holdSteer(tune, v, steer, 2);
    traceRigs.push(rig.stats);
    const r2 = createRig({ tune, car: startAt(v) });
    const keys = keyMap(tune);
    for (let i = 0; i < 2 * HZ; i++) r2.step({ ...keys({ brake: true, right: steer > 0, left: steer < 0 }, r2.car.speed) });
    traceRigs.push(r2.stats);
    const r3 = createRig({ tune, car: startAt(v) });
    for (let i = 0; i < 2 * HZ; i++) r3.step({ ...keys({ handbrake: true, right: steer > 0, left: steer < 0 }, r3.car.speed), steer });
    traceRigs.push(r3.stats);
  }
  if (tune) for (const v of [16, 22, 30, 40]) for (const side of [1, -1]) for (const held of [{}, { right: true }, { left: true }]) {
    // (M3: a drift held 2 s with the keys, in, centred or out, on full gas and a boost; then let go)
    const r = raceRig(tune, startAt(v), 100);
    const k = keyMap(tune);
    for (let i = 0; i < 3 * HZ; i++) {
      const start = i < 6 ? (side > 0 ? { right: true } : { left: true }) : held;
      const input = k({ ...start, handbrake: i < 2 * HZ, gas: true, boost: i === 30 }, r.car.speed);
      r.step(input);
    }
    traceRigs.push(r.rig.stats);
  }
  out.safety = {
    maxPathTurn: Math.max(...traceRigs.map((s) => s.maxTurn)),
    maxPathYaw: Math.max(...traceRigs.map((s) => s.maxPathYaw)),
    maxPathYawCrawl: Math.max(...traceRigs.map((s) => s.maxPathYawCrawl ?? 0)),
    maxDv: Math.max(...traceRigs.map((s) => s.maxDv)),
    dodgeTurnBound: CAR_MAX_TURN_ACCEL, dodgeDvBound: CAR_MAX_DV_PER_S, raceCap: RACE_TURN_CAP,
  };
  if (withCity) {
    out.corner1 = await cornerSpeed(tune, 2637);
    out.corner2 = await cornerSpeed(tune, 2847);
    out.crest46 = await crest(tune, 46);
    out.crest52 = await crest(tune, 52);
    out.duel = await cornerDuel(tune, 2637);
    out.duel2 = await cornerDuel(tune, 2847);
    out.lap = await lap(tune);
    out.lapPlain = await lap(tune, { drift: false, boost: false });
  }
  return out;
}

export { cornerDuel, lap };
if (import.meta.url === `file://${process.argv[1]}`) {
  const names = process.argv.slice(2).filter((a) => !a.startsWith('--'));
  const withCity = process.argv.includes('--city');
  const result = {};
  // (--reference: the reference rows of every race tune, or of the named ones: "race taxi", "hot", ...)
  if (process.argv.includes('--reference')) for (const name of names.length ? names : Object.keys(REFERENCE_TUNES)) result[name] = await referenceRows(REFERENCE_TUNES[name], { withCity });
  else for (const name of names.length ? names : ['today']) result[name] = await measure(name, { withCity });
  console.log(JSON.stringify(result, (k, v) => (typeof v === 'number' ? round(v, 4) : v), 1));
}
