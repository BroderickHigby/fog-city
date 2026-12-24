// Playground scores and medals. Pure: no DOM, no clock. Every score is points, higher is better, so one
// personal-best rule fits every kind. A trial also keeps its time for the card.
import { RULES } from './challenges.mjs';

export const MEDALS = Object.freeze(['bronze', 'silver', 'gold']);
export const MPH = 2.23694;

/** The landing of a jump from the car at touchdown: { landingSpeed (m/s down), roll, pitch, yawOff (rad between heading and travel) }. */
export function landing({ landingSpeed = 0, roll = 0, pitch = 0, yawOff = 0 } = {}) {
  const tilt = Math.max(Math.abs(roll), Math.abs(pitch));
  if (tilt > 0.9) return { factor: 0.3, label: 'Rolled it' };
  if (landingSpeed < 3.2 && tilt < 0.35 && Math.abs(yawOff) < 0.3) return { factor: 1, label: 'Clean landing' };
  if (landingSpeed < 6.5 && tilt < 0.6) return { factor: 0.75, label: 'Hard landing' };
  return { factor: 0.5, label: 'Rough landing' };
}

/** Jump points: 10 a metre of distance plus 40 a second of air, times the landing. */
export const jumpPoints = (dist, air, factor = 1) => Math.round((Math.max(0, dist) * 10 + Math.max(0, air) * 40) * factor);

const JUMP_REACH = 1.35;
export function jumpScore({ dist, air, land }, par) {
  const l = landing(land);
  const score = jumpPoints(dist, air, l.factor);
  // (the medals: par is the test distance from the marker's run-up; its air is about dist / 20 m/s)
  // (JUMP_REACH: the quick car of 2026-12-24 takes the same run-up about a sixth faster, so it flies a third further)
  const ref = jumpPoints(par * JUMP_REACH, par * JUMP_REACH / 23);
  return { score, medal: medalFor(score, [ref * 0.4, ref * 0.7, ref * 0.95]), detail: `${dist.toFixed(1)} m, ${air.toFixed(2)} s air · ${l.label}` };
}

/** Trial points from the time: 1,000 at par, more when faster. Par = the route length at RULES.trial.cruise. */
export const trialPar = (length) => Math.round(length / RULES.trial.cruise);
export function trialScore(seconds, par) {
  const score = Math.round(1000 * par / Math.max(1, seconds));
  return { score, medal: medalFor(seconds, [par * 1.35, par * 1.15, par], true), detail: clock(seconds) + ' · par ' + clock(par) };
}

/** Drift points for one sample: slip over the threshold, times the speed, inside the zone only. */
export function driftRate(slipDeg, speed, minSlip = RULES.drift.minSlipDeg, minSpeed = RULES.drift.minSpeed) {
  if (speed < minSpeed || slipDeg < minSlip) return 0;
  return Math.min(1.5, (slipDeg - minSlip) / 20) * Math.min(speed, 25) * 10;
}
export function driftScore(points) {
  const score = Math.round(points);
  return { score, medal: medalFor(score, [400, 900, 1500]), detail: score + ' drift points' };
}

export function trapScore(speed) {
  const mph = speed * MPH, score = Math.round(mph * 10);
  return { score, medal: medalFor(mph, [70, 92, 110]), detail: Math.round(mph) + ' mph through the gate' };
}

export function photoScore(found, total, secondsLeft) {
  const score = found * 300 + (found === total ? Math.round(Math.max(0, secondsLeft) * 5) : 0);
  return { score, medal: medalFor(score, [300, 900, 1250]), detail: `${found} of ${total} sights` };
}

export function deliveryScore(drops, total, secondsLeft, clean) {
  const score = drops * 200 + (drops === total ? Math.round(Math.max(0, secondsLeft) * 5) + (clean ? 100 : 0) : 0);
  return { score, medal: medalFor(score, [600, 1000, 1250]), detail: `${drops} of ${total} drops${clean && drops === total ? ' · no scrapes' : ''}` };
}

/** The medal a value earns: thresholds [bronze, silver, gold]; `lower`: a smaller value is better (time). */
export function medalFor(value, [b, s, g], lower = false) {
  const ok = (t) => (lower ? value <= t : value >= t);
  return ok(g) ? 'gold' : ok(s) ? 'silver' : ok(b) ? 'bronze' : null;
}

export function clock(seconds) {
  const s = Math.max(0, seconds), m = Math.floor(s / 60);
  return `${m}:${(s - m * 60).toFixed(1).padStart(4, '0')}`;
}
