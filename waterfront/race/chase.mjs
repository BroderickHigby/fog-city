import { distanceText } from '../units.mjs';
// Race Dax M6, the Presidio chase (race plan 1, leg 2; owner's spec: "Ferry Building to Marina race,
// Presidio chase"). After the line at Marina Green the loser of the stake runs into the Presidio and
// the winner hunts him to Fort Point:
//  - the player won: Dax runs with the player's $1,000 bonus chance ("Two hundred says you can't
//    catch me"); a catch pays $200 more, an escape pays nothing more;
//  - Dax won: the player runs from the debt; Dax hunts him. An escape cancels the $1,000 loss, a
//    catch keeps it.
// The catch rule: the hunter within `catchM` m fills the catch meter in `fillS` s (it empties in
// `emptyS` s outside); a pass by `passM` m fills it at once; contact adds nothing, so ramming is not
// the best tactic. The runner escapes at the Fort Point gate, when the time limit runs out, or with a
// gap of `escapeM` m held `escapeHoldS` s. The way out: "Let him go" (or "Pull over" when running)
// ends the chase at once as the other side's result.
// Pure: plain data in and out, sim ticks never wall time, no Math.random, no DOM.

export const CHASE = Object.freeze({
  /** The runner starts this far ahead (m), rolling at this speed (m/s); the hunter stands. */
  startGap: 80, startSpeed: 12,
  /** The staged start: Dax honks once; the hunter's brakes release when it ends (s). */
  stagedS: 1.6,
  /** The catch meter. */
  catchM: 10, fillS: 1.5, emptyS: 3, passM: 3, passSide: 6,
  /** The runner's ways out. */
  limitS: 105, escapeM: 320, escapeHoldS: 3,
  /** The money (cents): the catch bonus when the player hunts; the loss cancelled when the player escapes. */
  bonusCents: 20000, refundCents: 100000,
  /** The result shows this long (s) before the chase hands back to the race's result card. */
  doneS: 4,
});
export const CHASE_HZ = 60;

/**
 * A chase after the race. `won`: the player won the race (so the player hunts, Dax runs).
 * `startS`, `endS`: route metres of the staged start (the runner's place) and the Fort Point gate.
 */
export function createChase({ won, startS, endS, raceId = 0 }) {
  return {
    phase: 'staged', t: 0, raceId,
    role: won ? 'hunt' : 'run', // the player's role
    hunter: won ? 'player' : 'dax', runner: won ? 'dax' : 'player',
    startS, endS, meter: 0, gapM: CHASE.startGap, wide: 0, closest: Infinity,
    outcome: null, how: null, cents: 0, seconds: 0, halfway: false, closeFor: 0,
  };
}

/** The money for an outcome (cents, to the player). */
export function chaseCents(role, outcome) {
  if (role === 'hunt') return outcome === 'caught' ? CHASE.bonusCents : 0;
  return outcome === 'escaped' ? CHASE.refundCents : 0;
}

/**
 * One tick. `input`: { hunterS, runnerS (counted route metres), hunterD, runnerD (metres right of the
 * route), dist (m between the cars), letGo (the way-out button this tick), dt }.
 * Returns { chase, events }: 'go', 'close', 'pass', 'halfway', 'gap', 'caught', 'escaped', 'over'.
 */
export function stepChase(chase, input = {}) {
  const dt = input.dt ?? 1 / CHASE_HZ;
  const events = [];
  let c = { ...chase, t: chase.t + dt };
  if (c.phase === 'staged') {
    if (c.t >= CHASE.stagedS) { c = { ...c, phase: 'on', t: 0 }; events.push({ type: 'go' }); }
    return { chase: c, events };
  }
  if (c.phase === 'done') {
    if (c.t >= CHASE.doneS) { c = { ...c, phase: 'over' }; events.push({ type: 'over' }); }
    return { chase: c, events };
  }
  if (c.phase !== 'on') return { chase: c, events };
  const { hunterS = 0, runnerS = 0, hunterD = 0, runnerD = 0, dist = Infinity, letGo = false } = input;
  c.seconds = c.t;
  c.gapM = runnerS - hunterS;
  c.closest = Math.min(c.closest, dist);
  const end = (outcome, how) => {
    c = { ...c, phase: 'done', t: 0, outcome, how, cents: chaseCents(c.role, outcome) };
    events.push({ type: outcome, how, cents: c.cents, role: c.role });
  };
  if (letGo) { end(c.role === 'hunt' ? 'escaped' : 'caught', 'let-go'); return { chase: c, events }; }
  // The catch meter.
  const passed = hunterS > runnerS + CHASE.passM && Math.abs(hunterD - runnerD) < CHASE.passSide;
  const wasClose = c.closeFor > 0;
  if (passed) { c.meter = 1; events.push({ type: 'pass' }); }
  else if (dist < CHASE.catchM) { c.meter = Math.min(1, c.meter + dt / CHASE.fillS); c.closeFor += dt; }
  else { c.meter = Math.max(0, c.meter - dt / CHASE.emptyS); c.closeFor = 0; }
  if (!wasClose && c.closeFor > 0) events.push({ type: 'close' });
  if (c.meter >= 1) { end('caught', passed ? 'pass' : 'meter'); return { chase: c, events }; }
  // The runner's ways out: the gate, the clock, a long gap.
  if (runnerS >= c.endS) { end('escaped', 'gate'); return { chase: c, events }; }
  if (c.t >= CHASE.limitS) { end('escaped', 'time'); return { chase: c, events }; }
  c.wide = c.gapM > CHASE.escapeM ? c.wide + dt : 0;
  if (c.wide >= CHASE.escapeHoldS) { end('escaped', 'gap'); return { chase: c, events }; }
  if (!c.halfway && runnerS >= (c.startS + c.endS) / 2) { c.halfway = true; events.push({ type: 'halfway' }); }
  if (c.gapM > 120 && (c.gapPrev ?? 0) <= 120) events.push({ type: 'gap' });
  c.gapPrev = c.gapM;
  return { chase: c, events };
}

/**
 * Dax's pace when he runs (race plan 2.3: 0.90 to 1.02, a band that keeps it close): he eases toward a
 * gap of `want` m, so a hunter who drives well closes on him; never over `most`.
 */
export const CHASE_PACE = Object.freeze({ want: 4, base: .96, slope: .008, least: .9, most: 1, hunt: Object.freeze({ base: .88, slope: .003, at: 30, least: .83, most: .92 }) });
export function chasePace(chase, gapM, base = CHASE_PACE.base) {
  const P = CHASE_PACE;
  return Math.min(P.most, Math.max(P.least, base - P.slope * (gapM - P.want)));
}

/** Dax's pace when he hunts the player: he closes on a slow run, but a clean fast run gets away. */
export function hunterPace(gapM, base = CHASE_PACE.hunt.base) {
  const H = CHASE_PACE.hunt;
  return Math.min(H.most, Math.max(H.least, base + H.slope * (gapM - H.at)));
}

/** A short line for the HUD: who hunts whom, the gap, the time left. */
export function chaseText(c) {
  const left = Math.max(0, CHASE.limitS - (c.phase === 'on' ? c.t : 0));
  const clock = Math.floor(left / 60) + ':' + String(Math.floor(left % 60)).padStart(2, '0');
  const gap = distanceText(c.gapM);
  return c.role === 'hunt' ? 'Catch Dax · ' + gap + ' ahead · ' + clock : 'Lose Dax · ' + gap + ' back · ' + clock;
}
