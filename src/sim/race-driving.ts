// Race Dax handling (race plan 2.4, milestone M2): the race tune for a car in a race state.
// It runs only when the caller passes `contact.race` (src/sim/car.ts stepCar); without it the
// handling is reference-driving.ts, bit for bit. Pure and deterministic (dmath, no clock).
//
// What it changes against the arcade cab (reference-driving.ts, arcadeCab):
//  - A friction ellipse with separate limits: the brake and drive limit `brake` (m/s^2) and the
//    lateral limit `lateral` (m/s^2 at 24 m/s and above, shaped below it like today's corner
//    gain). Today one 9.5 m/s^2 circle scales both, so the cab barely turns on the brake.
//  - Trail-brake assist: while the steer is over 0.3 the car keeps at least `trail` of its
//    lateral limit on the brake (the brake gives up what the ellipse then leaves it).
//  - The brake pedal stops at the brake limit; ABS shares it out by wheel load (tyre capacity),
//    so no wheel locks and a straight stop stays straight.
//  - Steering and yaw response multipliers (`steer`, `yaw`) and a yaw acceleration cap
//    (`yawAccel`), so turn-in is crisp and the yaw does not overshoot.
//  - The path never turns harder than 1.06 x `lateral` (<= 22 m/s^2 for every tune) or faster than
//    `maxYaw` (1.2 rad/s): the people-dodge bound (race plan 2.4, "People safety").
//  - A hard speed clamp `maxSpeed` per tune. No kickdown: power is `power`.
//  - The handbrake (Space) slides the tail as today when no race drift is passed (M2 callers).
//  - M3: boost thrust and the drift exit kick (along the car), a power and lateral scale per tick,
//    and the held drift (stepRaceDrift): the slip angle and the path are held, the player steers
//    in or out; the path stays inside the same 22 m/s^2 and 1.2 rad/s caps.
//  - The physics pass (2026-11-30): a drive limit apart from the brake limit (`drive`: only the
//    rear wheels drive, so the brakes can match the grip while drive and boost stay as they were),
//    and a side grip that rises with speed above AERO_FROM (`aero`), never past the 22 m/s^2 cap.
//    A tune without these fields drives exactly as before.
import { DT, type CarState, type SimInput } from "./contract.ts";
import { clamp, dcos, dsin, dtan, datan, datan2, wrapAngle } from "./dmath.ts";
import { REFERENCE_DRIVE, rearPivot, type ReferenceDrivingResult, type TireContact } from "./reference-driving.ts";

/** One race tune (waterfront/race/tune.mjs holds the values per car). */
export interface RaceTune {
  /** Forward power multiple of REFERENCE_DRIVE.acceleration (today's arcade cab: 1.52). */
  power: number;
  /** Brake limit, m/s^2 of the whole car on dry pavement at full load (and the drive limit without `drive`). */
  brake: number;
  /** What a full brake pedal gives, m/s^2, when it is more than `brake` (which stays the measure of the friction ellipse); absent: `brake`. */
  stop?: number;
  /** The brake turns the car in: the share of side grip and lock that a full brake adds at full lock. Absent: braking takes side grip away. */
  brakeTurn?: number;
  /** Drive limit (drive plus boost thrust), m/s^2; absent: `brake`. */
  drive?: number;
  /** Share of the brake limit's ellipse that drive spends (0.4: full gas leaves most of the side grip); absent: 1. */
  driveUse?: number;
  /** Share of the pull that full lock takes away, so a quick car does not run wide on the gas; absent: 0. */
  steerCut?: number;
  /** Where drive meets drag, m/s: the pull fades over the last 8 m/s under it, and boost goes on from there; absent: no fade. */
  top?: number;
  /** Side grip rise per m/s over AERO_FROM (0.006: +6% at 35 m/s); absent: none. */
  aero?: number;
  /** Lateral limit at 24 m/s and above, m/s^2. */
  lateral: number;
  /** Steering wheel response multiple (today's arcade cab: 1.85). */
  steer: number;
  /** Yaw response multiple (today's arcade cab: 2.05). */
  yaw: number;
  /** Most yaw acceleration, rad/s^2. */
  yawAccel: number;
  /** Tyre slip correction multiple (today's arcade cab: 3.2). */
  tire: number;
  /** Share of the lateral limit kept on the brake while steering over 0.3. */
  trail: number;
  /** Full-lock kinematic demand over the lateral limit (over 1: full lock reaches the limit). */
  overdrive: number;
  /** Highest path yaw rate, rad/s. */
  maxYaw: number;
  /** How much quicker a drift's tail steps out and comes back (1 when left out). */
  driftIn?: number;
  /** A drift turns the car about its front axle, this far ahead of its middle, m: the tail steps out and the nose keeps to the path. Absent: about its middle.
   * With it the rear wheels also follow the front ones in a turn at town speeds (rearPivot). */
  driftPivot?: number;
  /** The hardest the path may turn, m/s^2, when it is not RACE_TURN_CAP. */
  turnCap?: number;
  /** Hard speed clamp, m/s. */
  maxSpeed: number;
  // Milestone M3 (race plan 2.4, boost and drift). Optional and per tick: waterfront/race fills them
  // from its boost meter and drift state; absent, the race tune drives as in M2.
  /** Boost ceiling, m/s: boost thrust fades over the last 2 m/s under it and stops at it. */
  boostCeiling?: number;
  /** Boost thrust this tick, m/s^2 along the car (drive plus thrust stay inside the drive limit). */
  thrust?: number;
  /** Drift exit kick this tick, m/s^2 along the car (paid out at 9 m/s^2 at most). */
  kick?: number;
  /** Power multiple this tick (1.25 after a drift exit, 0.5 in a launch wheelspin). */
  powerScale?: number;
  /** Lateral limit multiple this tick (0.92 during a boost burst). */
  lateralScale?: number;
  /** The drift this tick (waterfront/race/drift.mjs), or null for grip. */
  drift?: RaceDrift | null;
}

/** A held drift (race plan 2.4): the game holds the slip angle and the path; the player steers in or out. */
export interface RaceDrift {
  /** +1: the drift turns right (clockwise from above), -1: left. */
  side: number;
  /** The slip angle to hold, rad (the nose inside the path). */
  slip: number;
  /** The path's lateral acceleration over the car's lateral limit (1 centred, 1.3 steer in, 0.7 steer out). */
  line: number;
  /** Seconds since the drift started (the entry kick ramps in over the first 0.1 s). */
  age: number;
  /** True while the drift lets go: the slip goes back to zero (under 5 degrees in 0.35 s). */
  exit: boolean;
}

/** The drift model's constants (race plan 2.4, targets 14 to 17). */
export const RACE_DRIFT = {
  /** Highest slip rate at the entry kick, rad/s, reached over `kickRamp` s. */
  entryRate: 1.45,
  kickRamp: .1,
  /** Slip rate gain while the drift holds (per s) and the highest slip rate there, rad/s. */
  holdGain: 7,
  holdRate: 1.1,
  /** Slip decay while the drift exits (per s) and its highest rate, rad/s: under 5 degrees from 40 in 0.35 s, no counter-swing. */
  exitGain: 9.5,
  exitRate: 2.6,
  /** Along the path: m/s^2 on full throttle (holds the entry speed within 0.5 m/s per s) and off it. */
  holdAccel: -.25,
  coastAccel: -1.5,
  /** Share of the brake limit a brake press takes during the 0.3 s before it ends the drift. */
  brakeShare: .6,
  /** The centred slip angle, rad (28 degrees), and the speed a deeper slip scrubs: m/s^2 per rad over it
   * (at 40 degrees, steering fully in, about 7.3 m/s^2): a tighter line is a slower one. Without it a
   * late-braking 1.3 x steer-in drift takes a 90 degree corner 0.9 s faster than grip; with it 0.45 s
   * (a perfect line), and the centred drift line 0.13 to 0.18 s (race plan target 19: 0.05 to 0.20). */
  centred: .4886921905584123,
  deepScrub: 35,
  /** Steering lock share the wheels counter-steer by, toward the path. */
  counter: .8,
  /** The drift runs from this forward speed up (waterfront/race/drift.mjs ends it under 10 m/s). */
  minSpeed: 10,
} as const;
/** The most a drift exit kick pays out, m/s^2 (race plan 2.4: each kick pays out at 9 m/s^2). */
export const RACE_KICK_MAX = 9;

/** The hardest the race tune lets a path turn: lateral force over the yaw limit (stability margin). */
export const RACE_LATERAL_MARGIN = 1.06;
/** The path's hardest turn, m/s^2 (race plan 2.4), for a tune that sets no `turnCap` of its own. */
export const RACE_TURN_CAP = 22;
/** The side grip rises from this speed up, m/s (the tune's `aero`), and never past the cap over the margin. */
export const AERO_FROM = 25;
/** The lateral limit at speed `v` (m/s^2, full load): the arcade cab's corner gain, the speed rise, the caps. */
export function raceLateral(race: Readonly<RaceTune>, v: number): number {
  const roadSpeed = Math.min(1, Math.abs(v) / 24);
  return race.lateral * (1 + .9 * roadSpeed) / 1.9 * aeroGain(race, v);
}
/** The side grip's speed rise at `v` (1 below AERO_FROM or without `aero`), held so the limit stays under the cap. */
export function aeroGain(race: Readonly<RaceTune>, v: number): number {
  if (!race.aero || Math.abs(v) <= AERO_FROM) return 1;
  const base = race.lateral * (1 + .9 * Math.min(1, Math.abs(v) / 24)) / 1.9;
  return Math.min(Math.max(1, (race.turnCap ?? RACE_TURN_CAP) / RACE_LATERAL_MARGIN / base), 1 + race.aero * (Math.abs(v) - AERO_FROM));
}

const H = DT / 2;
// 1-exp(-rate/120), recorded constants (reference-driving.ts): no host-dependent transcendental.
const STEER_RESPONSE = .07995558537067671;
const YAW_RESPONSE = .040810542890861834;
const TIRE_RESPONSE = .0327838995179941;
const HANDBRAKE_KICK = REFERENCE_DRIVE.handbrakeKick;
const QUICK_REVERSE_POWER = 2.24;
const QUICK_REVERSE_SPEED = REFERENCE_DRIVE.reverseSpeed * 1.44;
/** An axle at this share of its static capacity (or more) steers and holds with all of it. */
const AXLE_FULL = .6;
/** The brake share the ellipse leaves while `trail` of the lateral limit stays: sqrt(1 - trail^2). */
const TRAIL_MOST = (trail: number): number => Math.sqrt(Math.max(0, 1 - trail * trail));

/**
 * One fixed tick of race handling: the same inputs, outputs and half-tick integration as
 * stepReferenceDriving, with `contact.race` in charge of the limits.
 */
export function stepRaceDriving(c: Readonly<CarState>, input: Readonly<SimInput>, traction: number, gravityX: number, gravityZ: number, contact: Readonly<TireContact>, race: Readonly<RaceTune>): ReferenceDrivingResult {
  // (a drift holds from its end speed up, 10 m/s: below it grip takes over)
  if (race.drift && c.speed >= RACE_DRIFT.minSpeed) return stepRaceDrift(c, input, traction, gravityX, gravityZ, contact, race, race.drift);
  let heading = c.heading, speed = c.speed, lateral = c.lateral, yawRate = c.yawRate, steer = c.steer, grip = c.grip, dx = 0, dz = 0;
  const mu = clamp(traction, 0, 1);
  const cap = contact.capacity;
  const front = cap[0] + cap[1], rear = cap[2] + cap[3], total = front + rear;
  const staticAxle = REFERENCE_DRIVE.grip / 2;
  // Load (and surface: tireContactLimits folds the material and the wet film into capacity).
  const load = Math.min(mu, total / REFERENCE_DRIVE.grip);
  const frontShare = Math.min(1, front / (AXLE_FULL * staticAxle));
  const rearShare = Math.min(1, rear / (AXLE_FULL * staticAxle));
  const brakeLimit = race.brake * load;
  const driveLimit = (race.drive ?? race.brake) * load;
  const steering = Math.abs(input.steer);
  for (let i = 0; i < 2; i++) {
    const fx = dsin(heading), fz = -dcos(heading), rx = -fz, rz = fx;
    // (a crawl against the throttle is a standstill: the throttle drives off, it does not brake)
    const forward = speed * input.throttle < 0 && Math.abs(speed) < .05 ? 0 : speed;
    const sideways = lateral, magnitude = Math.abs(forward);
    const handbrake = !contact.serviceBrake && input.brake > .5 && steering > .3 && magnitude > 12;
    const kick = i === 0 && handbrake && c.grip >= 1;
    grip = handbrake ? Math.max(0, grip - REFERENCE_DRIVE.handbrakeDrop * H) : Math.min(1, grip + 3.2 * H);
    // Longitudinal: the pedal (or throttle against travel) brakes; otherwise drive or coast.
    const opposing = forward * input.throttle < 0;
    const pedal = Math.max(input.brake, opposing ? Math.abs(input.throttle) : 0);
    const sign = forward < 0 ? -1 : forward > 0 ? 1 : 0;
    let spent: number | null = null; // what the friction ellipse counts of it, when that is less
    let tire = 0; // tyre force along the car, m/s^2 (drag is aero, not tyre)
    let next: number;
    if (pedal > 0) {
      // ABS shares the brake out by wheel load, so no wheel locks and a straight stop stays straight.
      let rate = handbrake ? input.brake * REFERENCE_DRIVE.handbrakeDecel * load : pedal * brakeLimit;
      // Trail-brake assist: while steering, the brake leaves `trail` of the lateral limit.
      if (!handbrake && steering > .3 && !race.brakeTurn) rate = Math.min(rate, TRAIL_MOST(race.trail) * brakeLimit);
      if (!handbrake && race.stop) rate = pedal * race.stop * load * (race.brakeTurn ? 1 - .4 * steering : 1);
      next = sign * Math.max(0, magnitude - (REFERENCE_DRIVE.rolling + rate) * H);
      tire = rate;
    } else if (!input.throttle) {
      next = sign * Math.max(0, magnitude - (REFERENCE_DRIVE.rolling + REFERENCE_DRIVE.coast) * H);
    } else {
      const reverse = input.throttle < 0;
      const power = reverse ? QUICK_REVERSE_POWER : race.power * (race.powerScale ?? 1);
      let pull = Math.min(driveLimit, power * REFERENCE_DRIVE.acceleration * REFERENCE_DRIVE.powerSpeed / Math.max(REFERENCE_DRIVE.powerSpeed, magnitude)) * Math.abs(input.throttle);
      const rolled = Math.max(0, magnitude - REFERENCE_DRIVE.rolling * H);
      const ceiling = reverse ? QUICK_REVERSE_SPEED : race.maxSpeed;
      if (!reverse && race.steerCut) pull *= 1 - race.steerCut * steering;
      if (!reverse && race.top !== undefined) {
        // (a drift's push goes on past it, so the longer drift still pays more)
        const top = race.top + 2.5 * Math.max(0, race.kick ?? 0);
        const fade = clamp((top - magnitude) / 8, 0, 1), under = Math.min(magnitude, top), hold = REFERENCE_DRIVE.rolling + REFERENCE_DRIVE.drag * under * under;
        pull = pull * fade + Math.min(pull, hold * Math.abs(input.throttle)) * (1 - fade);
      }
      next = (reverse ? -1 : 1) * Math.min(Math.max(ceiling, rolled), rolled + pull * H);
      tire = pull;
      if (!reverse) spent = pull * (race.driveUse ?? 1);
    }
    // M3: boost thrust and the drift exit kick push along the car (forward, never on the brake).
    if (pedal <= 0 && next >= 0) next = pushed(next, tire, driveLimit, race);
    next = next / (1 + REFERENCE_DRIVE.drag * Math.abs(next) * H);
    // The friction ellipse: what the brake or drive takes leaves the lateral limit the rest.
    const roadSpeed = Math.min(1, Math.abs(next) / 24);
    // (the arcade brake turn: with `brakeTurn`, brake and steer together turn the car in harder than steering alone)
    const turnsIn = race.brakeTurn && pedal > 0 && next > 0 && !handbrake ? Math.min(1, pedal) * steering : 0;
    const latLimit = raceLateral(race, next) * load * (race.lateralScale ?? 1) * (1 + (race.brakeTurn ?? 0) * turnsIn);
    const use = brakeLimit > 1e-9 ? Math.min(1, (spent ?? tire) / brakeLimit) : 1;
    const available = latLimit * Math.max(turnsIn, Math.sqrt(Math.max(0, 1 - use * use)));
    // Steering: the speed-based lock and corner gain of the arcade cab, scaled to the tune's limit.
    const reverseTurn = next < 0 ? Math.min(1, -next / 4) : 0;
    const cornerGain = 1 + .9 * roadSpeed + .72 * reverseTurn;
    // (the speed rise widens the lock with the grip it gives)
    const cornering = race.lateral * race.overdrive / 1.9 * aeroGain(race, next) * (1 + (race.brakeTurn ?? 0) * turnsIn);
    const turn = REFERENCE_DRIVE.wheelbase * cornering * cornerGain;
    const lock = datan(turn / Math.max(next * next, turn / dtan(REFERENCE_DRIVE.steerLock)));
    steer += (input.steer * (lock + .13 * reverseTurn) - steer) * STEER_RESPONSE * race.steer;
    const yawLimit = Math.min(race.maxYaw, available * frontShare / Math.max(2, Math.abs(next)));
    const targetYaw = clamp(next * dtan(steer) / REFERENCE_DRIVE.wheelbase, -yawLimit, yawLimit);
    if (kick) {
      const side = (input.steer < 0 ? -1 : 1) * (next < 0 ? -1 : 1), gap = side * yawLimit - yawRate;
      if (gap * side > 0) yawRate += side * Math.min(gap * side, HANDBRAKE_KICK);
    }
    const yawStep = race.yawAccel * frontShare * H;
    yawRate += clamp((targetYaw - yawRate) * YAW_RESPONSE * race.yaw, -yawStep, yawStep);
    if (!handbrake) yawRate = clamp(yawRate, -race.maxYaw, race.maxYaw);
    heading = wrapAngle(heading + yawRate * H);
    const nfx = dsin(heading), nfz = -dcos(heading), nrx = -nfz, nrz = nfx;
    const worldX = fx * next + rx * sideways, worldZ = fz * next + rz * sideways;
    speed = worldX * nfx + worldZ * nfz;
    const slip = worldX * nrx + worldZ * nrz;
    // The rear holds the slide: a little more than the front can turn the car (no slide at the
    // limit), less with the handbrake's grip drop. The path's turn stays inside the margin.
    // (sliding sideways on the brake, the locked tyres scrub the slide off as well: before, a full brake left the slide
    // no grip at all and the car went on sideways without slowing)
    // (a brake turn takes the weight off the rear wheels: there the front ones carry the path round, or the nose turns and the car goes on straight)
    const tail = rearShare + Math.max(0, frontShare - rearShare) * turnsIn;
    const scrub = pedal > 0 && !handbrake ? latLimit * .6 * Math.min(1, Math.abs(slip) / Math.max(1, magnitude)) * Math.min(1, pedal) : 0;
    const hold = Math.max(available, scrub) * RACE_LATERAL_MARGIN * (.55 + .45 * grip) * tail;
    // (and the path turns no faster than maxYaw; at a crawl a slide still settles)
    const pathCap = Math.min(hold, Math.max(2.4, Math.sqrt(speed * speed + slip * slip) * race.maxYaw));
    const correction = clamp(-slip * TIRE_RESPONSE * race.tire * (1 + 1.5 * turnsIn), -pathCap * H, pathCap * H);
    lateral = slip + correction;
    // (people safety, physics pass: a hard brake in a slide pulls the path round too, since the brake acts
    // along the car; the path never turns faster than maxYaw above 2 m/s, whatever the brake limit)
    const v0x = fx * forward + rx * sideways, v0z = fz * forward + rz * sideways;
    const v1x = nfx * speed + nrx * lateral, v1z = nfz * speed + nrz * lateral;
    // (the path's turn counted against the speed it had: a turn while braking hard is a turn of the old speed)
    const w0 = v0x * v0x + v0z * v0z, w1 = v1x * v1x + v1z * v1z;
    const turned = datan2(v0x * v1z - v0z * v1x, v0x * v1x + v0z * v1z), most = .99 * race.maxYaw * H * Math.min(1, Math.sqrt(w1 / Math.max(w0, 1e-9)));
    if (Math.abs(turned) > most && w1 > 4 && w0 > 4) {
      const back = (turned > 0 ? most : -most) - turned, c = dcos(back), sn = dsin(back);
      const wx = v1x * c - v1z * sn, wz = v1x * sn + v1z * c;
      speed = wx * nfx + wz * nfz; lateral = wx * nrx + wz * nrz;
    }
    const vx = nfx * speed + nrx * lateral + gravityX * H, vz = nfz * speed + nrz * lateral + gravityZ * H;
    speed = vx * nfx + vz * nfz; lateral = vx * nrx + vz * nrz;
    const planar = Math.sqrt(speed * speed + lateral * lateral);
    if (planar > race.maxSpeed) { const k = race.maxSpeed / planar; speed *= k; lateral *= k; }
    if (Math.abs(input.throttle) < .05 && Math.abs(speed) < .3 && Math.abs(lateral) < .3) { speed = 0; lateral = 0; yawRate = 0; }
    dx += (nfx * speed + nrx * lateral) * H; dz += (nfz * speed + nrz * lateral) * H;
    if (race.driftPivot && !handbrake) { const back = rearPivot(speed); dx += back * (nfx - fx); dz += back * (nfz - fz); }
  }
  return { heading, speed: speed + 0, lateral: lateral + 0, yawRate: yawRate + 0, steer: steer + 0, grip, dx, dz };
}

/** Boost thrust (faded over the last 2 m/s under the ceiling, inside the drive limit) and the exit kick, over half a tick. */
function pushed(v: number, tire: number, driveLimit: number, race: Readonly<RaceTune>): number {
  const boost = race.thrust ?? 0, kick = race.kick ?? 0;
  if (boost <= 0 && kick <= 0) return v;
  const ceiling = Math.min(race.maxSpeed, race.boostCeiling ?? race.maxSpeed);
  if (v >= ceiling) return v;
  const fade = Math.max(.25, Math.min(1, (ceiling - v) / 2));
  const push = Math.min(Math.max(0, driveLimit - tire), Math.max(0, boost) * fade) + Math.min(RACE_KICK_MAX, Math.max(0, kick));
  return Math.min(ceiling, v + push * H);
}

/**
 * One fixed tick of a held drift (race plan 2.4): the game countersteers for the player. The slip
 * angle (nose inside the path) moves toward `drift.slip` (or back to zero on the exit); the path
 * turns at `drift.line` times the car's lateral limit, inside the 22 m/s^2 and 1.2 rad/s caps; on
 * full throttle the speed holds, off it the car slows 1.5 m/s per s. Boost and the exit kick push
 * along the path. Same outputs and half-tick integration as stepRaceDriving.
 */
export function stepRaceDrift(c: Readonly<CarState>, input: Readonly<SimInput>, traction: number, gravityX: number, gravityZ: number, contact: Readonly<TireContact>, race: Readonly<RaceTune>, drift: Readonly<RaceDrift>): ReferenceDrivingResult {
  let heading = c.heading, speed = c.speed, lateral = c.lateral, yawRate = c.yawRate, steer = c.steer, grip = c.grip, dx = 0, dz = 0;
  const mu = clamp(traction, 0, 1);
  const cap = contact.capacity;
  // (the drift holds its line through the body's roll: full grip while the wheels carry 60% of the
  // static load and traction or more, less only as the car goes light over a crest or leaves the road)
  const load = Math.min(1, mu / AXLE_FULL, (cap[0] + cap[1] + cap[2] + cap[3]) / (AXLE_FULL * REFERENCE_DRIVE.grip));
  const brakeLimit = race.brake * load;
  const driveLimit = (race.drive ?? race.brake) * load;
  const side = drift.side < 0 ? -1 : 1;
  const throttle = clamp(input.throttle, 0, 1);
  // (in the air the tyres hold nothing: no slip change, no path turn)
  const bite = Math.min(1, load / .5);
  for (let i = 0; i < 2; i++) {
    const v0 = Math.sqrt(speed * speed + lateral * lateral);
    const beta = datan2(-side * lateral, speed);
    const chi = heading - side * beta;
    const cx = dsin(chi), cz = -dcos(chi);
    const age = drift.age + (i + 1) * H;
    // Along the path: the throttle holds the speed, off it the car slows; the brake slows it more.
    let along = throttle * RACE_DRIFT.holdAccel + (1 - throttle) * RACE_DRIFT.coastAccel;
    // (a slip deeper than the centred 28 degrees, steering in, scrubs speed: a tighter line costs speed)
    if (!drift.exit) along -= RACE_DRIFT.deepScrub * Math.max(0, beta - RACE_DRIFT.centred);
    if (input.brake > 0) along -= clamp(input.brake, 0, 1) * brakeLimit * RACE_DRIFT.brakeShare;
    along += gravityX * cx + gravityZ * cz;
    let v = Math.max(0, v0 + along * H);
    // As on the grip line, braking overrides both NOS and the drift kick.
    if (input.brake <= 0 && input.throttle >= 0) v = pushed(v, 0, driveLimit, race);
    v = Math.min(race.maxSpeed, v);
    // The path: the drift's share of the lateral limit, inside the caps (and the slope's pull).
    const latLimit = raceLateral(race, v) * load * (race.lateralScale ?? 1);
    // (2% inside both caps: the half-tick steps and the speed the scrub takes off stay under them)
    const aLat = Math.min((race.turnCap ?? RACE_TURN_CAP) * .98, latLimit * clamp(drift.line, 0, 1.5), Math.max(2, v) * race.maxYaw * .98);
    const sideways = gravityX * -cz + gravityZ * cx;
    const chiRate = (side * aLat + sideways) / Math.max(2, v);
    // The slip: a quick kick in at the start, held after, decayed on the exit.
    const target = drift.exit ? 0 : drift.slip;
    const most = drift.exit ? RACE_DRIFT.exitRate : age < .6 ? RACE_DRIFT.entryRate * Math.min(1, age / RACE_DRIFT.kickRamp) : RACE_DRIFT.holdRate;
    const swing = race.driftIn ?? 1;
    const rate = clamp((target - beta) * (drift.exit ? RACE_DRIFT.exitGain : RACE_DRIFT.holdGain) * swing, -most * swing, most * swing) * bite;
    const betaNext = beta + rate * H;
    const chiNext = wrapAngle(chi + chiRate * H);
    heading = wrapAngle(chiNext + side * betaNext);
    yawRate = chiRate + side * rate;
    speed = v * dcos(betaNext);
    lateral = -side * v * dsin(betaNext);
    dx += dsin(chiNext) * v * H; dz += -dcos(chiNext) * v * H;
    if (race.driftPivot) {
      const was = chiNext + side * beta;
      dx += race.driftPivot * (dsin(was) - dsin(heading)); dz -= race.driftPivot * (dcos(was) - dcos(heading));
    }
    // The front wheels point along the path (the counter-steer), a touch toward the player's steer.
    const lock = REFERENCE_DRIVE.steerLock;
    const want = clamp(-side * betaNext * RACE_DRIFT.counter + input.steer * .1, -lock, lock);
    steer += (want - steer) * STEER_RESPONSE * race.steer;
    grip = Math.min(1, grip + 3.2 * H);
  }
  return { heading, speed: speed + 0, lateral: lateral + 0, yawRate: yawRate + 0, steer: steer + 0, grip, dx, dz };
}
