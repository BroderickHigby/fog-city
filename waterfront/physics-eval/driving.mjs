// Driving measurements: speed, brakes, grip, hills, jumps, curbs, the body on its springs, drift, frame rate.
import { startTumble, restingSuspension } from '../suspension.mjs';
import { CAR, DT, FT, G, HZ, MPH, createRig, flatWorld, hold, mph, profileWorld, speedOf, startAt, velocity } from './rig.mjs';

/** Full gas from rest: seconds to 60 mph, the top speed (mph); with kickdown (Shift) if asked. */
export function launch(setup, { kickdown = false, seconds = 45 } = {}) {
  const rig = createRig({ setup });
  let to60 = null;
  for (let i = 0; i < seconds * HZ; i++) {
    rig.step({ throttle: 1, kickdown });
    if (to60 === null && rig.car.speed >= mph(60)) to60 = (i + 1) / HZ;
  }
  return { to60, topMph: rig.car.speed * MPH };
}

/** Full brake from `from` mph: feet to rest, and the mean deceleration in g. */
export function stopping(setup, from = 60, wetness = 0) {
  const rig = createRig({ setup, car: startAt(mph(from)), wetness });
  let i = 0;
  for (; i < 20 * HZ && rig.car.speed > .05; i++) rig.step({ brake: 1 });
  const metres = -rig.car.z;
  return { feet: metres * FT, g: mph(from) ** 2 / (2 * G * metres) };
}

/** The hardest steady turn at `at` mph over all steering inputs: g, radius (ft). */
export function cornering(setup, at = 40, wetness = 0) {
  let best = { g: 0 };
  for (let k = 1; k <= 10; k++) {
    const rig = createRig({ setup, car: startAt(mph(at)), wetness });
    let lat = 0, n = 0, v = 0;
    for (let i = 0; i < 4 * HZ; i++) {
      const a = velocity(rig.car);
      rig.step({ steer: k / 10, ...hold(mph(at), speedOf(rig.car)) });
      const b = velocity(rig.car), s = Math.hypot(b.x, b.z);
      if (i >= 3 * HZ) { lat += Math.abs(a.x * b.z - a.z * b.x) / Math.max(1, s) / DT; v += s; n++; }
    }
    const g = lat / n / G;
    if (g > best.g) best = { g, steer: k / 10, radiusFt: (v / n) ** 2 / (lat / n) * FT, mph: v / n * MPH };
  }
  return best;
}

/** Full brake and steering together at 60 mph: the most g of the whole velocity change, tire circle test. */
export function combinedGrip(setup) {
  let most = 0;
  for (const steer of [.3, .6, 1]) for (const brake of [.5, 1]) {
    const rig = createRig({ setup, car: startAt(mph(60)) });
    for (let i = 0; i < .8 * HZ; i++) {
      const a = velocity(rig.car);
      rig.step({ steer, brake });
      const b = velocity(rig.car);
      if (i > 6) most = Math.max(most, Math.hypot(b.x - a.x, b.z - a.z) / DT / G);
    }
  }
  return { g: most };
}

/** Tightest U-turn at walking speed: curb-to-curb diameter of the outer front wheel (ft). */
export function turningCircle(setup) {
  const rig = createRig({ setup, car: startAt(3) });
  let x0 = Infinity, x1 = -Infinity;
  for (let i = 0; i < 25 * HZ; i++) {
    const c = rig.step({ steer: 1, ...hold(3, rig.car.speed) });
    if (i < 3 * HZ) continue;
    const wx = c.x + Math.sin(c.heading) * CAR.axle - Math.cos(c.heading) * CAR.track;
    x0 = Math.min(x0, wx); x1 = Math.max(x1, wx);
  }
  return { feet: (x1 - x0) * FT };
}

/** Gas off on a straight hill of `grade`: the pull of the hill against g sin(angle) (1 = exact). */
export function hillPull(setup, grade = .2) {
  const run = (g) => {
    const rig = createRig({ setup, world: g ? profileWorld((z) => g * z) : flatWorld, car: { ...startAt(15), vy: -g * 15 } });
    const v0 = rig.car.speed;
    for (let i = 0; i < HZ; i++) rig.step({});
    return rig.car.speed - v0;
  };
  // (the hill falls to the north, the way the car drives)
  return { ratio: (run(grade) - run(0)) / (G * grade / Math.hypot(1, grade)) };
}
/** Brakes on, stopped on Filbert's 31.5% block: feet rolled in 5 s. */
export function hillHold(setup, grade = .315) {
  const rig = createRig({ setup, world: profileWorld((z) => grade * z), car: startAt(0) });
  for (let i = 0; i < 5 * HZ; i++) rig.step({ brake: 1 });
  return { feet: Math.abs(rig.car.z) * FT };
}

/**
 * A jump: a `grade` ramp up to a lip, then a drop. The flight against the plain ballistic arc from the
 * speeds at the lip: time and distance ratios (1 = exact), the measured gravity (g), and the speed kept.
 */
export function jump(setup, { speed = 25, grade = .15 } = {}) {
  const lip = -60, height = 6;
  const world = profileWorld((z) => (z > -20 ? height - grade * 40 : z > lip ? height - grade * 40 + grade * (-20 - z) : 0), { cell: .5, from: -260 });
  const rig = createRig({ setup, world, car: { ...startAt(speed), y: 0 } });
  let up = null, down = null, prev = rig.car, falls = [], landKept = null, rebound = 0, bodyRate0 = null, bodyRate1 = null;
  for (let i = 0; i < 9 * HZ; i++) {
    const c = rig.step({});
    if (up === null && c.grounded === false && c.z < lip + 2) { up = { t: i, vy: prev.vy, y: c.y, z: c.z, vy1: c.vy, v: speedOf(c) }; bodyRate0 = Math.abs(rig.suspension.pitchRate) + Math.abs(rig.suspension.pitch); }
    else if (up && !down && c.grounded === false) { falls.push((prev.vy - c.vy) / DT); if (i - up.t === 18) bodyRate1 = Math.abs(rig.suspension.pitchRate) + Math.abs(rig.suspension.pitch); }
    if (up && !down && c.grounded !== false) { down = { t: i, z: c.z, landing: c.landingSpeed }; landKept = speedOf(c) / speedOf(prev); }
    if (down && i > down.t) rebound = Math.max(rebound, c.y);
    prev = c;
  }
  if (!down) return { failed: true };
  const real = (up.vy1 + Math.sqrt(up.vy1 ** 2 + 2 * G * up.y)) / G, seconds = (down.t - up.t) / HZ;
  return { seconds, ballistic: real, timeRatio: seconds / real, distanceFt: (up.z - down.z) * FT, distanceRatio: (up.z - down.z) / (up.v * real),
    gravity: falls.reduce((a, b) => a + b, 0) / falls.length / G, launchVy: up.vy1, landingMps: down.landing, speedKept: landKept, reboundM: rebound };
}

/** Straight over a curb of `height` m onto a raised sidewalk: speed lost, the body's bounce (in), a car at `at` mph. */
export function curb(setup, { at = 25, height = .15 } = {}) {
  const run = (h) => {
    const rig = createRig({ setup, car: startAt(mph(at)), tireHeight: (x, z) => (z < -10 ? h : 0) });
    let top = 0, pitch = 0, vy = 0;
    for (let i = 0; i < 3 * HZ; i++) { rig.step({}); top = Math.max(top, rig.suspension.offset); pitch = Math.max(pitch, Math.abs(rig.suspension.pitch)); vy = Math.max(vy, rig.suspension.velocity); if (i === HZ * 1.5) rig.at = speedOf(rig.car); }
    return { v: rig.at, top, pitch, vy, over: rig.car.z < -13 };
  };
  const a = run(height), b = run(0);
  return { over: a.over, lostMph: (b.v - a.v) * MPH, bounceIn: (a.top - height) * 39.37, pitchDeg: a.pitch * 180 / Math.PI };
}

/** The body on its springs: roll and pitch in degrees per g, and the bounce frequency and damping after a push down. */
export function body(setup = 'street') {
  const turn = createRig({ setup, car: startAt(mph(40)) });
  let roll = 0, g = 0, n = 0;
  for (let i = 0; i < 4 * HZ; i++) {
    const a = velocity(turn.car); turn.step({ steer: .3, ...hold(mph(40), turn.car.speed) });
    const b = velocity(turn.car);
    if (i > 3 * HZ) { roll += Math.abs(turn.suspension.roll); g += Math.hypot(b.x - a.x, b.z - a.z) / DT / G; n++; }
  }
  const stop = createRig({ setup, car: startAt(mph(60)) });
  let pitch = 0, bg = 0, m = 0;
  for (let i = 0; i < 1.2 * HZ; i++) { const v = stop.car.speed; stop.step({ brake: .5 }); if (i > .8 * HZ) { pitch += Math.abs(stop.suspension.pitch); bg += (v - stop.car.speed) / DT / G; m++; } }
  const drop = createRig({ setup });
  const rest = drop.suspension.offset;
  drop.suspension = { ...drop.suspension, atRest: false, offset: rest - .05, spring: [rest - .05, drop.suspension.spring?.[1] ?? 0, drop.suspension.spring?.[2] ?? 0] };
  const y = [];
  for (let i = 0; i < 3 * HZ; i++) { drop.step({}); y.push(drop.suspension.offset - rest); }
  const zero = []; for (let i = 1; i < y.length; i++) if (y[i - 1] * y[i] < 0) zero.push(i - 1 + y[i - 1] / (y[i - 1] - y[i]));
  const over = Math.max(...y) / .05, damping = over > 0 ? 1 / Math.hypot(1, Math.PI / Math.log(1 / over)) : 1;
  return { rollDegPerG: roll / g * 180 / Math.PI, pitchDegPerG: pitch / bg * 180 / Math.PI, bounceHz: zero.length > 1 ? HZ / (2 * (zero[1] - zero[0])) : null, overshoot: over, damping };
}

/** Hand brake and full steer at 45 mph for 1.5 s: the slip angle reached and the mean deceleration (g) while over 30 degrees. */
export function slide(setup = 'street') {
  const rig = createRig({ setup, car: startAt(20) });
  let slip = 0, lost = 0, n = 0;
  for (let i = 0; i < 1.5 * HZ; i++) {
    const v = speedOf(rig.car); rig.step({ steer: 1, brake: 1, handbrake: true });
    const s = Math.abs(Math.atan2(rig.car.lateral, rig.car.speed));
    slip = Math.max(slip, s); if (s > Math.PI / 6) { lost += (v - speedOf(rig.car)) / DT / G; n++; }
  }
  return { slipDeg: slip * 180 / Math.PI, g: n ? lost / n : null };
}
/** A car thrown fully sideways at `v` m/s, no controls: the deceleration of the skid in g. */
export function skid(setup = 'street', v = 12) {
  const rig = createRig({ setup, car: { ...startAt(0), lateral: v } });
  let i = 0, path = 0;
  for (; i < 8 * HZ && speedOf(rig.car) > 1; i++) { rig.step({ brake: 1 }); path += speedOf(rig.car) * DT; }
  return { g: (v * v - speedOf(rig.car) ** 2) / (2 * G * path), feet: path * FT };
}

/** Moving at `at` mph, turned `deg` off the way the car goes, brake held, wheel straight: seconds to rest (null: still moving after 6 s). */
export function brakedSlide(setup, { at = 34, deg = 60 } = {}) {
  const a = deg * Math.PI / 180, v = mph(at), rig = createRig({ setup, car: { ...startAt(v * Math.cos(a)), lateral: v * Math.sin(a) } });
  for (let i = 0; i < 6 * HZ; i++) { rig.step({ brake: 1 }); if (speedOf(rig.car) < .5) return { seconds: (i + 1) / HZ, endMph: 0 }; }
  return { seconds: null, endMph: speedOf(rig.car) * MPH };
}

/** A rollover at 45 mph: the slide's deceleration in g, the time until the body lies still, how far it turns. */
export function rollover(setup, { lateral = 20, rate = 5 } = {}) {
  const rig = createRig({ setup, car: { ...startAt(0), lateral } });
  rig.suspension = startTumble(rig.suspension, { axis: 'roll', angle: -.1, rate: -rate });
  let path = 0, still = null, most = 0, fallAt = null;
  for (let i = 0; i < 8 * HZ; i++) {
    rig.step({}); const t = rig.suspension.tumble;
    if (!t) break;
    most = Math.max(most, Math.abs(t.angle));
    if (fallAt === null && Math.abs(t.angle) >= Math.PI / 2) fallAt = (i + 1) / HZ;
    if (still === null) path += speedOf(rig.car) * DT;
    if (speedOf(rig.car) < .6) { still ??= (i + 1) / HZ; }
    if (t.righting) break;
  }
  return { g: lateral ** 2 / (2 * G * path), feet: path * FT, quarterTurns: most / (Math.PI / 2), seconds: still };
}
/** A car tipped past its balance point on its side (60 degrees) falls onto its side: seconds, against a rigid box under gravity. */
export function tipOver(setup) {
  const run = (own) => {
    const rig = createRig({ setup });
    const s = startTumble(restingSuspension(rig.suspension.supports), { axis: 'roll', angle: Math.PI / 3 + .1, rate: .01 });
    rig.suspension = own ? s : { ...s, tumble: { ...s.tumble, putBack: true } };
    for (let i = 0; i < 6 * HZ; i++) { rig.step({}); if (!rig.suspension.tumble || Math.abs(rig.suspension.tumble.angle) >= Math.PI / 2 - .01) return (i + 1) / HZ; }
    return null;
  };
  return { seconds: run(true), rigid: run(false) };
}

/**
 * The same 12 s drive drawn at different frame rates, through the game's own clock (main.js: a frame adds
 * its time to an accumulator that is spent in fixed 1/60 s steps): how far apart (ft) the cars end.
 */
export function frameRates(rates = [30, 60, 120, 144]) {
  const ends = rates.map((fps) => {
    const rig = createRig({ setup: 'street' });
    let accumulator = 0, tick = 0;
    for (let f = 0; tick < 12 * HZ; f++) {
      accumulator += 1 / fps;
      while (accumulator >= DT - 1e-9 && tick < 12 * HZ) { const t = tick / HZ; rig.step({ throttle: t < 9 ? 1 : 0, brake: t >= 9 ? 1 : 0, steer: t > 3 ? Math.sin(t) * .4 : 0 }); accumulator -= DT; tick++; }
    }
    return rig.car;
  });
  return { rates, apartFt: Math.max(...ends.map((c) => Math.hypot(c.x - ends[0].x, c.z - ends[0].z))) * FT };
}
