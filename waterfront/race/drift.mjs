// Race Dax, milestone M3: hold to drift, release for the kick (race plan 2.4, targets 14 to 17 and 19).
// The state machine of the drift button. Pure: no three.js, no DOM, no clock. One step per sim tick.
// It hands the sim (src/sim/race-driving.ts stepRaceDrift) the drift to hold this tick: the side,
// the slip angle and the path's share of the lateral limit. The sim holds the slip and the path.
//
// Start: the drift button held, steer over 0.5 and speed over 14 m/s, on the first tick all three
//   are true (a press before the steer still works).
// Hold: slip 28 degrees; steer in gives up to 40 and a path at 1.3 x the lateral limit; steer out
//   down to 18 and 0.7 x; steer centred holds 28 and 1.0 x (so the keys work).
// End with a kick: the button released. Level 1, 2, 3 after 0.6, 1.1, 1.7 s of drift: +1.5, +3.0,
//   +4.5 m/s, paid out at 9 m/s^2, and power x1.25 for 0.4, 0.8, 1.2 s.
// End with no kick: the brake held 0.3 s, speed under 10 m/s, or a wall hit over 20 degrees.
// Exit: the slip goes back under 5 degrees (the sim decays it); then grip takes over.
// Linked: a drift that starts within 0.6 s of a kick goes on counting the time of the one before
//   (a linked pair of corners reaches level 3); its kick pays only what the first did not.

const DEG = Math.PI / 180;
export const DRIFT = Object.freeze({
  minSpeed: 14, minSteer: .5, endSpeed: 10,
  slip: 28 * DEG, slipIn: 40 * DEG, slipOut: 18 * DEG,
  lineIn: 1.3, lineOut: .7,
  brakeEnd: .3, // s of brake held
  brakeOn: .5,
  wallSin: Math.sin(20 * DEG),
  exitSlip: 5 * DEG, exitMost: .45, // s: a safety stop if the slip has not come back
  linkWindow: .6, // s after a kick
  levels: Object.freeze([
    Object.freeze({ at: .6, kick: 1.5, power: .4, colour: '#62b8ff' }),
    Object.freeze({ at: 1.1, kick: 3.0, power: .8, colour: '#ff9a3c' }),
    Object.freeze({ at: 1.7, kick: 4.5, power: 1.2, colour: '#ff5fb4' }),
  ]),
  powerScale: 1.25,
  kickRate: 9, // m/s^2
  meterPerS: 10, // boost units per second of drift
});

export function createDrift() {
  return { phase: 'off', side: 0, age: 0, time: 0, level: 0, brake: 0, exitAge: 0, kickLeft: 0, powerLeft: 0, paid: 0, sinceKick: Infinity, total: 0, best: 0, count: 0 };
}

/** The level reached after `seconds` of drift (0 to 3). */
export function driftLevel(seconds) {
  let n = 0;
  for (const l of DRIFT.levels) if (seconds >= l.at - 1e-9) n++;
  return n;
}

/** The current slip angle of a car toward `side` (rad, positive: the nose inside the turn). */
export function slipOf(car, side) {
  return Math.atan2(-(side || 1) * (car.lateral ?? 0), Math.max(1e-6, car.speed));
}

/** Slip target and path share for a steer value, seen from the drift's side (+1 in, -1 out). */
export function driftHold(steerIn) {
  const k = Math.max(-1, Math.min(1, steerIn));
  const slip = k >= 0 ? DRIFT.slip + (DRIFT.slipIn - DRIFT.slip) * k : DRIFT.slip + (DRIFT.slip - DRIFT.slipOut) * k;
  const line = k >= 0 ? 1 + (DRIFT.lineIn - 1) * k : 1 + (1 - DRIFT.lineOut) * k;
  return { slip, line };
}

/**
 * One tick. `c`: { held (the drift button), steer (-1..1), throttle, brake, speed (forward m/s),
 * car (for the slip), wallSin (sine of this tick's hardest wall hit, or 0) }.
 * Returns { drift, cmd (the RaceDrift for the sim, or null), kick (m/s^2 this tick),
 * powerScale, gain (boost units this tick), events }.
 */
export function stepDrift(d, c, dt) {
  const events = [];
  let s = { ...d, sinceKick: d.sinceKick + dt };
  const held = Boolean(c.held), speed = c.speed ?? 0, steer = c.steer ?? 0;
  const brakeHeld = (c.brake ?? 0) > DRIFT.brakeOn;
  const startable = held && Math.abs(steer) > DRIFT.minSteer && speed > DRIFT.minSpeed;
  if ((s.phase === 'off' || s.phase === 'exit') && startable) {
    const linked = s.sinceKick <= DRIFT.linkWindow;
    s = { ...s, phase: 'drift', side: Math.sign(steer), age: 0, brake: 0, exitAge: 0,
      time: linked ? s.time : 0, level: linked ? s.level : 0, paid: linked ? s.paid : 0, count: s.count + 1 };
    events.push({ type: 'start', side: s.side, linked });
  }
  let cmd = null, gain = 0;
  if (s.phase === 'drift') {
    s.brake = brakeHeld ? s.brake + dt : 0;
    const wall = (c.wallSin ?? 0) > DRIFT.wallSin;
    const end = !held ? 'release' : s.brake >= DRIFT.brakeEnd - 1e-9 ? 'brake' : speed < DRIFT.endSpeed ? 'slow' : wall ? 'wall' : null;
    if (end) {
      const kicked = end === 'release' && s.level > 0;
      if (kicked) {
        const lv = DRIFT.levels[s.level - 1];
        s.kickLeft += Math.max(0, lv.kick - s.paid);
        s.powerLeft = Math.max(s.powerLeft, lv.power);
        s.paid = lv.kick;
        s.sinceKick = 0;
        events.push({ type: 'kick', level: s.level, kick: lv.kick, seconds: s.time });
      } else {
        s.sinceKick = Infinity;
        events.push({ type: 'cancel', reason: end, level: s.level, seconds: s.time });
      }
      s.best = Math.max(s.best, s.level);
      s = { ...s, phase: 'exit', exitAge: 0 };
    } else {
      s.age += dt; s.time += dt; s.total += dt;
      gain = DRIFT.meterPerS * dt;
      const level = driftLevel(s.time);
      if (level > s.level) { s.level = level; events.push({ type: 'level', level }); }
      const { slip, line } = driftHold(steer * s.side);
      cmd = { side: s.side, slip, line, age: s.age - dt, exit: false };
    }
  }
  if (s.phase === 'exit') {
    const slip = Math.abs(slipOf(c.car ?? { speed: 1, lateral: 0 }, s.side));
    if ((s.exitAge > 0 && slip < DRIFT.exitSlip) || s.exitAge >= DRIFT.exitMost || speed < 2) {
      s = { ...s, phase: 'off', side: 0, age: 0 };
      if (!(s.sinceKick <= DRIFT.linkWindow)) s = { ...s, time: 0, level: 0, paid: 0 };
    } else {
      cmd = { side: s.side, slip: 0, line: 1, age: s.age, exit: true };
      s.exitAge += dt;
    }
  }
  if (s.phase === 'off' && s.sinceKick > DRIFT.linkWindow && s.level) s = { ...s, time: 0, level: 0, paid: 0 };
  // The kick pays out at 9 m/s^2; the power bonus runs from the kick.
  let kick = 0;
  if (s.kickLeft > 1e-9) { kick = Math.min(DRIFT.kickRate, s.kickLeft / dt); s.kickLeft = Math.max(0, s.kickLeft - kick * dt); }
  let powerScale = 1;
  if (s.powerLeft > 1e-9) { powerScale = DRIFT.powerScale; s.powerLeft = Math.max(0, s.powerLeft - dt); }
  return { drift: s, cmd, kick, powerScale, gain, events };
}
