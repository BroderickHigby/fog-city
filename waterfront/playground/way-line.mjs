// The way to the player's own goal, as a line that the guides can ask the questions they ask of a fare's street route:
// where is metre s, which metre is nearest, where is the next corner (../fare-arrows.mjs draws the arrows over the
// street from it, the card under the small map says the turn). Pure: no DOM, no three.js.
import { progressOn } from './waypoint.mjs';

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
/** A bend this sharp [rad] is a corner. */
const CORNER = 0.6;

/** `route`: { points, cum, length } from waypoint.mjs; `from()`: the metre the player has reached, so a way that crosses itself stays on its stretch. */
export function wayLine(route, from = () => 0) {
  const { points, cum, length } = route;
  /** Metre `s`, `d` metres to the right of the line. */
  function at(s, d = 0) {
    const m = Math.max(0, Math.min(length, s));
    let i = 1, last = points.length - 1;
    while (i < last) { const mid = (i + last) >> 1; if (cum[mid] < m) i = mid + 1; else last = mid; }
    const [ax, az] = points[i - 1], [bx, bz] = points[i], l = cum[i] - cum[i - 1] || 1, tx = (bx - ax) / l, tz = (bz - az) / l, t = m - cum[i - 1];
    return { x: ax + tx * t - tz * d, z: az + tz * t + tx * d, heading: Math.atan2(tx, -tz) };
  }
  return {
    length, at,
    nearest(x, z) { const p = progressOn(route, x, z, from(), 260); return { s: p.s, dist: p.d }; },
    // (the line runs along the middle of the streets, and so do the arrows over it)
    lane: () => 0,
    street: () => ({ width: 14 }),
  };
}

/** The next corner past metre `s`, no farther than `reach`: { metres, side: 1 to the right, -1 to the left }, or null. */
export function nextTurn(line, s, reach = 175) {
  for (let d = 10; d <= reach && s + d < line.length - 4; d += 5) {
    const bend = wrap(line.at(s + d + 10).heading - line.at(s + d - 10).heading);
    if (Math.abs(bend) > CORNER) return { metres: d, side: Math.sign(bend) };
  }
  return null;
}
