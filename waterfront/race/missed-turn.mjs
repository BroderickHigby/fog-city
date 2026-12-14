// Race Dax M4 (rest): a missed turn. A rival who runs straight on past a corner of the course (on
// along the street he came by) no longer waits for the watchdog to put him back on the course: he
// brakes, reverses back to the corner along the way he came, and takes the turn. It is what a driver
// does, and it is seen: no car jumps.
// The rival driver (rival-driver.mjs daxDrive) calls stepMissedTurn once a tick; while a manoeuvre
// runs, its input replaces the driver's and the watchdog waits.
// Pure: plain data in and out, no clock, no Math.random.

export const MISSED_TURN = Object.freeze({
  /** A corner: the course turns at least this much (rad) between `span` m before and after his metre. */
  turn: .6, span: 15,
  /** Past the kerb by this much (m), moving away from the course, nose along the street he came by (rad) and still
   * this far from the street he should be on (rad): a car sliding wide out of a drift has turned already, and is no missed turn. */
  past: 3, away: .3, along: .75, notTurned: .9, most: 24,
  /** Braking, then reversing at up to `backSpeed` m/s toward a point `aimBack` m before the corner. */
  stopped: .6, backSpeed: 4.5, aimBack: 8, steer: 1.6,
  /** Back on the carriageway this far inside the kerb (m), or `margin` m past where he left it: done. */
  inside: .8, margin: 4, reverseMost: 9,
  /** Not again for this long (s) after one ends. */
  again: 4,
});

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/**
 * Did he run on past a corner? ctx: { route, near (route.nearest of his car), car, v (his speed),
 * halfRoad (half the street's width there) }. Returns the corner's metre or null.
 */
export function missedCorner({ route, near, car, v, halfRoad }) {
  const M = MISSED_TURN;
  if (near.dist < halfRoad + M.past || v > M.most) return null;
  const before = route.at(Math.max(0, near.s - M.span)).heading, after = route.at(near.s + M.span).heading;
  const turn = wrap(after - before);
  if (Math.abs(turn) < M.turn) return null;
  // Both heading changes and lateral offsets are positive to the right.
  // Beyond the inside kerb the car is cutting across the bend. Let it
  // rejoin ahead instead of reversing back through the following cars.
  if (near.d * Math.sign(turn) > halfRoad) return null;
  const p = route.at(near.s), fx = Math.sin(car.heading), fz = -Math.cos(car.heading);
  const ux = (car.x - p.x) / near.dist, uz = (car.z - p.z) / near.dist;
  if (fx * ux + fz * uz < M.away || car.speed < -.5) return null;
  if (Math.abs(wrap(car.heading - before)) > M.along) return null;
  if (Math.abs(wrap(car.heading - after)) < M.notTurned) return null;
  return near.s;
}

/**
 * One tick of the manoeuvre. `miss`: null or { phase: 'brake' | 'reverse', t, s (the corner's metre),
 * leftAt (his distance from the course when it began) }. ctx: missedCorner's and { dt, clock, lane,
 * againAt }. Returns { miss, input (null: the driver drives), event (null | 'missed-turn' | 'turned') }.
 */
export function stepMissedTurn(miss, ctx) {
  const M = MISSED_TURN;
  const { route, near, car, dt, halfRoad, clock = 0, againAt = -Infinity, lane = 0 } = ctx;
  if (!miss) {
    if (clock < againAt) return { miss: null, input: null, event: null };
    const s = missedCorner(ctx);
    if (s === null) return { miss: null, input: null, event: null };
    miss = { phase: 'brake', t: 0, s, leftAt: near.dist };
    return { miss, input: { throttle: 0, brake: 1, steer: 0, drift: false, boost: false, actions: 0 }, event: 'missed-turn' };
  }
  const m = { ...miss, t: miss.t + dt };
  if (m.phase === 'brake') {
    if (Math.abs(car.speed) < M.stopped || m.t > 3) { m.phase = 'reverse'; m.t = 0; }
    return { miss: m, input: { throttle: 0, brake: 1, steer: 0, drift: false, boost: false, actions: 0 }, event: null };
  }
  // Reversing: the tail at a point before the corner on his line.
  const back = near.dist < halfRoad - M.inside && near.s <= m.s + M.margin;
  if (back || m.t > M.reverseMost) return { miss: null, input: null, event: 'turned' };
  const q = route.at(Math.max(0, m.s - M.aimBack), lane);
  const rear = car.heading + Math.PI, want = Math.atan2(q.x - car.x, -(q.z - car.z));
  const err = wrap(want - rear);
  const input = { throttle: car.speed > -M.backSpeed ? -.55 : 0, brake: car.speed < -M.backSpeed - .8 ? .3 : 0, steer: clamp(-err * M.steer, -1, 1), drift: false, boost: false, actions: 0 };
  return { miss: m, input, event: null };
}
