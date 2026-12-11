// The run of a figure on foot (the driver pulled out of a car, Race Dax among them): how fast its
// legs play and how its feet meet the ground. Pure: no three.js. index.js draws with it.
//  - Leg speed: a clip plays at the figure's ground speed over the clip's own (no skating).
//  - Height: the body root follows the ground under the figure. A step up (a curb face) is
//    climbed over a short moment, never a pop; a step down is a short fall. The shoes are kept on
//    the pavement after that by the drawn shoe vertices (src/render/human-feet.ts), so the body
//    root is never pushed down to put a lifted foot on the ground.

export const GAIT = Object.freeze({
  /** The clip's playback rate stays in this range (a standing start, a full run). */
  minRate: 0.55, maxRate: 1.8,
  /** Ground speed (m/s) of a clip with no measure: the Rocketbox run (the crowd's run clip). */
  runMps: 2.8,
  /** A step up is climbed at least this fast (m/s), or this share of the gap per 1/60 s. */
  climbMps: 1.6, climbRate: 22,
  /** A step down falls with gravity (m/s2); a fall this short or less lands at once. */
  gravity: 9.81, snapDown: 0.012,
  /** Ground under the figure that is more than this far above its feet is a wall, not a step. */
  maxStep: 0.45,
});

/** The playback rate of a clip whose ground speed is `clipMps` for a figure moving at `speed` (m/s). */
export function gaitRate(speed, clipMps = GAIT.runMps) {
  const v = clipMps > 0.2 ? clipMps : GAIT.runMps;
  return Math.min(GAIT.maxRate, Math.max(GAIT.minRate, Math.abs(speed) / v));
}

/**
 * The ground speed of a looping gait clip from its planted toe: `toes` is one sample per frame
 * over a whole cycle, [[leftY, leftZ], [rightY, rightZ]] in the body's own frame (it faces -Z).
 * The planted toe is the lower one; its backward travel per second is the ground speed.
 */
export function clipGroundSpeed(toes, duration) {
  if (!(duration > 0) || toes.length < 4) return GAIT.runMps;
  const dt = duration / (toes.length - 1), speeds = [];
  for (let i = 1; i < toes.length; i++) {
    const a = toes[i - 1], b = toes[i];
    const s = b[0][0] <= b[1][0] ? 0 : 1;
    // (only frames where the same toe stays the lower one: no swap between the two feet)
    if ((a[0][0] <= a[1][0] ? 0 : 1) !== s) continue;
    speeds.push((b[s][1] - a[s][1]) / dt);
  }
  if (!speeds.length) return GAIT.runMps;
  speeds.sort((x, y) => x - y);
  const v = speeds[speeds.length >> 1];
  return v > 0.2 ? v : GAIT.runMps;
}

/**
 * One frame of the body root's height `y` (and fall speed `vy`, m/s, down negative) over ground
 * `g`. Returns { y, vy }.
 */
export function followGround(y, vy, g, dt) {
  if (!Number.isFinite(g)) return { y, vy: 0 };
  if (!Number.isFinite(y) || g - y > GAIT.maxStep) return { y: g, vy: 0 };
  if (g >= y) {
    const gap = g - y, k = 1 - Math.exp(-GAIT.climbRate * dt);
    return { y: Math.min(g, y + Math.max(GAIT.climbMps * dt, gap * k)), vy: 0 };
  }
  if (y - g <= GAIT.snapDown) return { y: g, vy: 0 };
  const v = (vy < 0 ? vy : 0) - GAIT.gravity * dt, next = y + v * dt;
  return next <= g ? { y: g, vy: 0 } : { y: next, vy: v };
}
