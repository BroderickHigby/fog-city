// The ride itself, from the pedals: how fast a road bike goes for the watts the trainer reads (on the grade
// under the wheels), what that is in the car, and what has been ridden. Pure: the game calls `step` each tick.

export const RIDER = Object.freeze({
  massKg: 75,          // rider (Menu → Trainer sets it)
  bikeKg: 7.6,         // an aero race bike with deep wheels
  cda: 0.30,           // on the hoods, m²
  crr: 0.0040,         // good tyres on smooth asphalt
  rho: 1.204,          // air at 20 °C, sea level, kg/m³
  drivetrain: 0.975,   // chain and bearings
  maxForceN: 420,      // what a hard standing start pushes, so speed grows from rest
});
const G = 9.81;

/** Grades the trainer is asked for and the ride is reckoned on: San Francisco has 30 % streets; trainers top out near 20 %. */
export const GRADE = Object.freeze({ min: -0.12, max: 0.2 });
/** How much of the street's grade is felt (0..1), as Zwift's "trainer difficulty". */
export const DEFAULT_HILLS = 0.5;

/**
 * How fast the game goes for the bike (Menu → Trainer → Game speed). `effort` (the default): by how hard the rider pushes
 * for them (effortSpeed below). The others: the bike's own speed on the street's grade times the number.
 */
export const CAR_GEARS = Object.freeze({ effort: 0, real: 1, quick: 2, rocket: 3 });
export const DEFAULT_GEAR = 'effort';

/**
 * Game speed by effort (owner, 2026-12-29, riding: "if I'm pushing like 200 watts ... I should be going like 150. If I'm
 * going like 400 watts, I should be going like 150", read as 100 mph at 200 W and 150 mph at 400 W; and Natalie, "at 150
 * watts going 40 miles an hour ... she should be going like 100"). The speed goes with the watts over the rider's own
 * "hard" watts (`ref`: 80 % of the FTP once it is set, else `defaultRef`) to the power `power`: 100 mph at the hard
 * watts, 150 mph at twice them, 63 mph at half. The real bike's speed and miles (the ride card, the ride log) stay the bike's own.
 */
export const EFFORT = Object.freeze({
  atRef: 44.7,     // m/s at the hard watts on the flat (100 mph)
  power: 0.585,    // over the hard watts: twice the watts is 1.5 × the speed (100 to 150 mph)
  lowPower: 1.1,   // under them, steeper, so easy pedalling is slow (owner, 2026-12-30: 25 W gave about 60 mph, "way too fast
                   // ... it should be a little bit more exponential"): at 175 W hard, 25 W ≈ 12 mph, 100 W ≈ 54, 150 W ≈ 84
  most: 89,        // m/s (200 mph): the ceiling the curve bends toward and never reaches (owner, 2026-12-29: "a nice log or
                   // exponential ... when they're going 600, 700 watts, they're going like 150 or 180 or 200")
  knee: 55,        // m/s (123 mph): below it speed follows the power law; above it, it bends toward `most`
  defaultRef: 175, // W: the hard watts before the rider sets an FTP (200 W is 108 mph, 150 W 91 mph)
  ftpShare: 0.8,   // the hard watts as a share of the FTP
  smooth: 1.5,     // s: the watts are smoothed over about this (a pedal stroke's wobble must not shake the car)
  coast: 2.5,      // m/s²: with the legs stopped, the speed asked for falls this fast (the car coasts down, not brakes)
  stop: 13,        // m/s²: stopped pedalling, the speed asked for falls this fast, with no gas: a firm, smooth brake (after the
                   // 0.6 s wait: 60 mph to a stop in about 2.7 s, 100 mph in about 4 s, 150 mph in about 5.8 s; owner 2026-12-30:
                   // "when I stop pedaling, it should brake ... pretty quickly"; at 7 the MacBook test took 6.6 s from 63 mph)
  hill: Object.freeze({ min: -0.04, max: 0.06, power: 0.3 }), // the grade the game's speed feels (of what the hills setting passes on)
});
/** The hard watts the game's speed is reckoned against, for an FTP the rider set (or none). */
export const refWatts = (ftp) => (ftp > 0 ? Math.round(ftp * EFFORT.ftpShare) : EFFORT.defaultRef);
/**
 * The hill in the game's speed: a root (EFFORT.hill.power) of what that grade does to a bike's steady speed at `watts`, on a grade
 * kept to EFFORT.hill. So a climb is slower and a descent quicker, but never a crawl nor a runaway (130 W showed 90 mph
 * down a steep block on 2026-12-28: a bike's own descent times the 2× gear).
 */
export function hillShare(grade, watts = 250, rider = RIDER) {
  const g = Math.max(EFFORT.hill.min, Math.min(EFFORT.hill.max, grade || 0));
  if (Math.abs(g) < 1e-4) return 1;
  const w = Math.max(60, watts), flat = steadySpeed(w, 0, rider);
  return (steadySpeed(w, g, rider) / flat) ** EFFORT.hill.power;
}
/** The game's speed (m/s) for steady `watts` against the rider's hard watts `ref` on `grade` (fraction, after the hills setting). */
export function effortSpeed(watts, ref = EFFORT.defaultRef, grade = 0, rider = RIDER) {
  if (!(watts > 0)) return 0;
  const share = watts / Math.max(50, ref);
  const v = EFFORT.atRef * share ** (share < 1 ? EFFORT.lowPower : EFFORT.power) * hillShare(grade, watts, rider);
  if (v <= EFFORT.knee) return v;
  // (past the knee each extra watt buys a little less: 400 W ≈ 153 mph, 600 W ≈ 174, 700 W ≈ 179, 1000 W ≈ 189, at 175 W hard watts)
  const span = EFFORT.most - EFFORT.knee;
  return EFFORT.knee + span * (1 - Math.exp(-(v - EFFORT.knee) / span));
}
/** One tick of the speed asked for: up at once, down no faster than a coast. */
// (an easing rider's old speed fades at the coast, but never above the car's own speed: the car coasts down to the new
//  watts and is never pulled up toward a speed from before. MacBook test 2026-12-30: down to 120 W from a harder effort the
//  car went on from 70 to 95 mph, chasing a target still at 114 mph and fading at 2.5 m/s^2; owner: "I'm going way too fast")
export const effortTarget = (prev, want, dt, carSpeed = Infinity) => Math.max(want, Math.min(prev - EFFORT.coast * dt, carSpeed), 0);

/** The steady speed (m/s) a power holds on a grade: the cubic of the cycling power equation, solved by bisection. */
export function steadySpeed(watts, grade = 0, rider = RIDER) {
  const m = rider.massKg + rider.bikeKg, p = Math.max(0, watts) * rider.drivetrain;
  const resist = (v) => 0.5 * rider.rho * rider.cda * v * v * v + (rider.crr * Math.cos(Math.atan(grade)) + Math.sin(Math.atan(grade))) * m * G * v;
  if (p <= 0 && grade >= 0) return 0;
  let lo = 0, hi = 40;
  for (let k = 0; k < 60; k++) { const mid = (lo + hi) / 2; if (resist(mid) < p) lo = mid; else hi = mid; }
  return lo;
}

/** One tick of the bike: speed (m/s) after `dt` s at `watts` on `grade` (fraction, + uphill). */
export function stepSpeed(v, watts, grade, dt, rider = RIDER) {
  const m = rider.massKg + rider.bikeKg, mEff = m + 1.2; // (+ the wheels' spin)
  const theta = Math.atan(Math.max(GRADE.min, Math.min(GRADE.max, grade)));
  const push = watts > 0 ? Math.min(rider.maxForceN, (watts * rider.drivetrain) / Math.max(v, 0.4)) : 0;
  const drag = 0.5 * rider.rho * rider.cda * v * Math.abs(v);
  const roll = v > 0.05 ? rider.crr * m * G * Math.cos(theta) : 0;
  const climb = m * G * Math.sin(theta);
  let next = v + ((push - drag - roll - climb) / mEff) * dt;
  if (next < 0) next = watts > 0 || theta < 0 ? Math.max(next, 0) : 0; // a bike on a trainer does not roll backwards
  return Math.min(next, 30);
}

/**
 * The bike's speed after the car it drives has had its say: a car held back (braking, a wall, the kerb) holds the
 * bike back too. `blocked` is the seconds the car has stood still while the legs asked it to go (pass back the
 * returned one each tick); a standing start gets a second before that counts, since the car only begins to roll once
 * the chase has asked it to. Blocked, the legs still ask the car for a creep (so steering or backing away frees it
 * at once), but `ridden`, the speed shown and logged, is the car's: a rider pinned against a wall rides no miles.
 */
export const BLOCKED_CREEP = 1.2; // m/s of car speed asked for while blocked
export function holdBack(bikeSpeed, carSpeed, { gear = 1, braking = false, dt, blocked = 0 }) {
  carSpeed = Math.max(0, carSpeed);
  if (!(gear > 0)) gear = 1; // (the effort setting's gear is 0: never a distance divided by it, "NaN MILES")
  if (braking) { const v = Math.min(bikeSpeed, carSpeed / gear); return { bikeSpeed: v, ridden: v, blocked: 0 }; }
  const nextBlocked = carSpeed < 0.5 && (bikeSpeed * gear > 1.5 || blocked > 1) ? blocked + dt : 0;
  if (nextBlocked > 1) return { bikeSpeed: Math.min(bikeSpeed, BLOCKED_CREEP / gear), ridden: carSpeed / gear, blocked: nextBlocked };
  if (carSpeed < bikeSpeed * gear - 4) bikeSpeed += (carSpeed / gear - bikeSpeed) * Math.min(1, dt * 0.8);
  return { bikeSpeed, ridden: bikeSpeed, blocked: nextBlocked };
}

/**
 * Throttle and brake that bring the car to `target` m/s from `speed` m/s. A gentle chase, so the car speeds up as the
 * legs do and eases off (coasting first, then braking) when they stop.
 */
export function chase(speed, target, dt, held = 0) {
  const gap = target - speed;
  if (target < 0.3 && speed < 0.6) return { throttle: 0, brake: 0.6, held: 0 };
  // (a little integral, so the car holds the speed against its own drag and hills)
  const nextHeld = Math.max(0, Math.min(0.6, held + gap * dt * 0.08));
  if (gap >= 0) return { throttle: Math.max(0, Math.min(1, gap * 0.22 + nextHeld)), brake: 0, held: nextHeld };
  const over = -gap;
  return { throttle: Math.max(0, nextHeld - over * 0.1), brake: over > 1.5 ? Math.min(0.55, (over - 1.5) * 0.07) : 0, held: nextHeld * (1 - Math.min(1, dt * 0.6)) };
}

/**
 * The car's gas and brake from the legs: `chase` while they push, and no gas at all once they stop (owner, 2026-12-30:
 * "I'm at 0 watts, then the car should just like not have any gas at all", "when I stop pedaling, it should brake ...
 * pretty quickly"). Then the brake holds the car to the falling speed asked for (EFFORT.stop), and a standing car stays put.
 */
export function legsDrive(speed, target, watts, dt, held = 0) {
  if (watts > 0) return chase(speed, target, dt, held);
  if (speed < 0.6) return { throttle: 0, brake: 0.6, held: 0 };
  const over = speed - target;
  // (a firm base and a strong pull: the MacBook test saw the old soft brake, 0.25 + 0.12 per m/s, trail the falling speed
  //  asked for at high speed, 6.8 s from 104 mph and 7 s from 150)
  return { throttle: 0, brake: over > 0.3 ? Math.min(1, 0.45 + over * 0.2) : 0, held: 0 };
}
/**
 * The legs' stop brake, eased off while the car already slows harder than EFFORT.stop asks (a climb, a kerb, the race's own
 * drag): no brake on top then, so a stop on a hill is as smooth as on the flat (MacBook test, 2026-12-30: 57 -> 0 mph in
 * 1 s uphill at 0 W). `slowing`: the car's smoothed deceleration, m/s². A standing car keeps its hold.
 */
export const easedStopBrake = (brake, slowing, carSpeed) => (carSpeed > 1 && slowing > EFFORT.stop * 1.25 ? 0 : brake);
/** At 0 W: the speed asked for, falling from what the car has by EFFORT.stop (never above the car's own speed). */
export const stopTarget = (prev, carSpeed, dt) => Math.max(0, Math.min(prev, carSpeed) - EFFORT.stop * dt);
/**
 * The car's throttle from the legs' chase (`c`: { throttle, brake }). The legs may ease the car back to their speed, but
 * never brake it in a race or while the drift button is held: a drift's push, its exit kick, a boost or a descent there
 * is the player's own speed to keep (owner, 2026-12-30: "when I drift in a race, I should just be able to drift and go";
 * a legs' brake ate the push and could end the drift). The controller's gas still adds to the legs.
 */
export function legsThrottle(c, { carSpeed = 0, race = false, drifting = false, gas = 0 } = {}) {
  if (c.brake > 0 && carSpeed > 1 && !race && !drifting) return -c.brake;
  return Math.max(c.throttle, Math.max(0, gas));
}
/**
 * A trainer rider's steering while the drift button is held at drift speed in a race (owner, 2026-12-30: "When I drift in
 * a race, I should just be able to drift and go"). `side` is the drift's side, 0 before it starts; returns the steer to pass
 * on and the side. A small push (DRIFT_STEER.start of the stick) starts the drift: it reads as just past drift.mjs's 0.5
 * (the MacBook test's 0.55 stick started none). Once it runs, steering in asks for at most `steerIn` (full lock holds about
 * 31 degrees of slip, not 40: the deep-slip scrub took a held drift 72 -> 24 mph), and steering out widens the line as before.
 */
// (start 0.035: after the race's stick curve, race/input.mjs raceStick, a fifth of the stick reads 0.040 and 0.3 reads 0.11;
//  the MacBook test's 0.2 and 0.3 sticks started no drift at 0.15)
export const DRIFT_STEER = Object.freeze({ start: 0.035, kick: 0.51, steerIn: 0.3 });
export function driftSteer(steer, side = 0) {
  const s = Math.max(-1, Math.min(1, steer)), m = Math.abs(s);
  if (!side) return m >= DRIFT_STEER.start ? { steer: Math.sign(s) * DRIFT_STEER.kick, side: Math.sign(s) } : { steer: s, side: 0 };
  const k = s * side; // (into the drift: positive)
  return { steer: side * (k >= 0 ? k * DRIFT_STEER.steerIn : k), side };
}

/**
 * The legs' gentle brake when the car runs well over the watts' speed (an easing rider, a descent ending): the car comes down
 * at about 5 to 7 m/s^2 instead of coasting at under 2 (MacBook test 2026-12-30: 146 -> 84 mph in 8 s after 400 -> 120 W).
 * Never in a held drift or while a burst's speed still fades: those keep their push.
 */
export const easeBrake = (over) => (over > 2 ? Math.min(0.5, 0.15 + (over - 2) * 0.03) : 0);

/** How far a NOS burst may carry a trainer rider past the watts' speed, m/s (about 50 mph): a burst is felt at any watts
 *  but never outruns a hard effort by far (MacBook test 2026-12-30: 84 -> 164 mph at 150 W, the race's boost ceiling). */
export const NOS_OVER = 22;
/** The rider is braking: the stick's reverse (throttle under 0) or a brake of its own (the race's LT, S or B). */
export const riderBrakes = (manual) => (manual?.throttle ?? 0) < -0.05 || (manual?.brake ?? 0) > 0.05;

/** Riding totals. `log` is plain data (it goes to local storage between visits). */
export const emptyLog = () => ({ seconds: 0, movingSeconds: 0, meters: 0, kj: 0, maxWatts: 0, climbM: 0, best: { s5: 0, s60: 0, s300: 0 }, window: [] });
const MI = 1609.344;
export const miles = (m) => m / MI;

/** Adds one second-or-less of riding to the log. */
export function logRide(log, { watts = 0, speed = 0, grade = 0, dt }) {
  const meters = speed * dt;
  // (frames at the same watts are pooled into steps of up to a second: a trainer reports a few times a second, so five
  //  minutes is a thousand-odd entries, not 18,000. Different watts stay apart, so partial windows stay exact.)
  const window = log.window.slice();
  const last = window.at(-1);
  if (last && last.watts === watts && last.dt + dt <= 1 + 1e-9) window[window.length - 1] = { dt: last.dt + dt, watts };
  else window.push({ dt, watts });
  let span = window.reduce((s, w) => s + w.dt, 0);
  // (five minutes is the longest best kept: drop the oldest step only while the rest still covers it)
  while (window.length > 1 && span - window[0].dt >= 300 - 1e-6) span -= window.shift().dt;
  const best = { ...log.best };
  for (const [key, seconds] of [['s5', 5], ['s60', 60], ['s300', 300]]) {
    if (span + 1e-6 < seconds) continue;
    let sum = 0, t = 0;
    for (let i = window.length - 1; i >= 0 && t < seconds; i--) { const take = Math.min(window[i].dt, seconds - t); sum += window[i].watts * take; t += take; }
    best[key] = Math.max(best[key], sum / seconds);
  }
  return {
    seconds: log.seconds + dt,
    movingSeconds: log.movingSeconds + (speed > 0.5 ? dt : 0),
    meters: log.meters + meters,
    kj: log.kj + (Math.max(0, watts) * dt) / 1000,
    maxWatts: Math.max(log.maxWatts, watts),
    climbM: log.climbM + Math.max(0, meters * Math.sin(Math.atan(grade))),
    best,
    window,
  };
}
/** Food energy burned: the body is about a quarter efficient, so kJ of work ≈ kcal eaten. */
export const kcal = (log) => log.kj / (4.184 * 0.24);
export const averageWatts = (log) => (log.seconds ? (log.kj * 1000) / log.seconds : 0);

/** Power zones of an FTP (Coggan): 1 recovery … 7 neuromuscular. */
export function zone(watts, ftp) {
  const r = watts / Math.max(1, ftp);
  return r < 0.55 ? 1 : r < 0.75 ? 2 : r < 0.9 ? 3 : r < 1.05 ? 4 : r < 1.2 ? 5 : r < 1.5 ? 6 : 7;
}
export const ZONE_COLORS = ['#9aa3a8', '#3d8fd6', '#36b37e', '#f2c230', '#f28c28', '#e5484d', '#b44fd6'];
