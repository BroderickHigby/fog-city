// What a run down the hill pays. Three things score, and each is seen at once: air, near misses, speed. Pure.

export const MPH = 2.23694;
export const SCORE = Object.freeze({
  /** Points a second in the air (from this long a flight on, s), for a close pass of a parked car, of one that moves,
   *  and for a jump over a car. */
  air: 200, airFrom: 0.35, near: 50, moving: 200, over: 400,
  /** Points a second for each mph over this speed. */
  fastFrom: 25, fast: 4,
  /** A fall takes this, and a run without one ends with this. */
  fall: 150, clean: 500,
  /** The score of one, two and three stars. */
  stars: Object.freeze([600, 2000, 3500]),
});

export const makeScore = () => ({ points: 0, air: 0, longest: 0, near: 0, over: 0, falls: 0, top: 0, clean: 0 });

/** Count one event of the ride (ride.mjs). Returns { points, text } to show, or null. Mutates `score`. */
export function scoreEvent(score, e) {
  if (e.type === 'land' && e.air >= SCORE.airFrom) {
    const points = Math.round((e.air * SCORE.air) / 10) * 10;
    score.points += points; score.air += e.air; score.longest = Math.max(score.longest, e.air);
    return { points, text: 'Air' };
  }
  if (e.type === 'near') {
    const points = e.over ? SCORE.over : e.moving ? SCORE.moving : SCORE.near;
    score.points += points; if (e.over) score.over++; else score.near++;
    return { points, text: e.over ? 'Over it!' : 'Close!' };
  }
  if (e.type === 'bail') {
    const points = Math.min(SCORE.fall, Math.round(score.points));
    score.points -= points; score.falls++;
    return { points: 0 - points, text: 'Ouch!' };
  }
  return null;
}
/** A second's part of the ride at `speed` (m/s). */
export function scoreSpeed(score, speed, dt) {
  const mph = speed * MPH;
  score.top = Math.max(score.top, mph);
  if (mph > SCORE.fastFrom) score.points += (mph - SCORE.fastFrom) * SCORE.fast * dt;
}
export function finishScore(score) {
  if (!score.falls && !score.clean) { score.clean = SCORE.clean; score.points += SCORE.clean; }
  score.points = Math.round(score.points / 10) * 10;
  return score;
}
export const starsOf = (points) => SCORE.stars.filter((s) => points >= s).length;
/** What it pays (dollars). */
export const cashOf = (points) => 20 + Math.round(Math.min(6000, Math.max(0, points)) / 200) * 5;
