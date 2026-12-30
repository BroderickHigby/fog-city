// The Hawk Hill ride as a road of its own (like the heist's bridge, heist/deck.mjs): its height under the wheels, its
// edges as walls, where a rider who is put back stands, and how far along it a rider is. Pure: no three.js, no DOM.
//
// route.json (make-data.mjs) has a point every 2 m: x, z, road height, width, kind. Off the start the ride is the
// city's own streets; from `enter` on (where the way leaves the ground for the bridge's approach) it is this road.
import { buildWalls } from '../../src/sim/boundary.ts';
import { KIND, LANE_MIDDLE, laneSpan } from './grid.mjs';

const STEP = 2;
const CELL = 24;
/** Beyond its edge a rider is still on the road by this much (the walls stand here). */
const EDGE = 0.5;
/** A rider this far over or under the road is not on it (Marine Dr under the bridge, the ground under the viaduct). */
const OVER = 2.5, UNDER = 1.2;

const mix = (a, b, t) => a + (b - a) * t;
/** On the road a rider nobody steers keeps this far in from the right edge (m): the bike lane's middle, or near it. */
const RIGHT_OF_EDGE = 1.2;
/** The wall across the summit stands this far short of the road's end (m). */
const END_BACK = 2.5;

/**
 * route: { points: [[x, z, y, width, kind]], enter, summit }. Returns
 *   length                    metres from the Welcome Center to the summit
 *   at(x, z, near?)           the nearest place on the road: { i, u, s, d (to the right +), y, half, kind } or null
 *   height(x, z, y?)          the road's height there (a rider at about y), or null off it
 *   on(car)                   is a car (x, y, z) on this road, past its start?
 *   rideSurface(car)          for stepCarBody, or undefined while the car is not on it
 *   world(base)               the base world with the road's edges for walls in place of the city's walls and buildings
 *   back(car)                 where Reset puts a rider: { x, y, z, heading, speed }
 *   point(s)                  { x, y, z, heading } s metres along
 */
export function createRide(route) {
  const P = route.points, n = P.length, enter = route.enter ?? 0, summit = route.summit ?? n - 1;
  const heading = (i) => { const a = P[Math.max(0, Math.min(n - 2, i))], b = P[Math.max(1, Math.min(n - 1, i + 1))]; return Math.atan2(b[0] - a[0], -(b[1] - a[1])); };
  // the segments by cell
  const cells = new Map(), key = (i, j) => i * 100003 + j;
  for (let k = 0; k < n - 1; k++) {
    const i = Math.floor(P[k][0] / CELL), j = Math.floor(P[k][1] / CELL);
    for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) { const c = key(i + di, j + dj); if (!cells.has(c)) cells.set(c, []); cells.get(c).push(k); }
  }

  function at(x, z, y = null) {
    let best = null, score = Infinity;
    for (const k of cells.get(key(Math.floor(x / CELL), Math.floor(z / CELL))) ?? []) {
      const a = P[k], b = P[k + 1], dx = b[0] - a[0], dz = b[1] - a[1], len2 = dx * dx + dz * dz;
      const u = Math.min(1, Math.max(0, ((x - a[0]) * dx + (z - a[1]) * dz) / len2)), ex = x - a[0] - dx * u, ez = z - a[1] - dz * u;
      const d2 = ex * ex + ez * ez, ry = mix(a[2], b[2], u);
      // (where the road passes over itself, the level nearer the rider wins)
      const s2 = d2 + (y === null ? 0 : Math.max(0, Math.abs(y - ry) - 1) ** 2 * 4);
      if (s2 < score) {
        score = s2;
        const len = Math.sqrt(len2);
        best = { i: k, u, s: (k + u) * STEP, d: (-ex * dz + ez * dx) / len, y: ry, half: mix(a[3], b[3], u) / 2, kind: a[4] };
      }
    }
    return best;
  }
  function height(x, z, y = null) {
    const p = at(x, z, y);
    if (!p || p.i < enter || Math.abs(p.d) > p.half + EDGE) return null;
    if (y !== null && (y > p.y + OVER || y < p.y - UNDER)) return null;
    return p.y;
  }
  const on = (car) => height(car.x, car.z, car.y) !== null;

  const probe = 1.2;
  function rideSurface(car) {
    if (!on(car)) return undefined;
    return (base, x, z, h, feet) => {
      const y = height(x, z, feet);
      if (y === null) return base;
      const sx = Math.sin(h), sz = -Math.cos(h), there = (dx, dz) => height(x + dx * probe, z + dz * probe, y) ?? y;
      return { h: y, slopeF: (there(sx, sz) - there(-sx, -sz)) / (2 * probe), slopeR: (there(-sz, sx) - there(sz, -sx)) / (2 * probe) };
    };
  }

  // the edges: left and right of the way from `enter` to the summit
  const edge = (side) => {
    const out = [];
    for (let i = enter; i <= summit; i++) {
      const h = heading(i), w = P[i][3] / 2 + EDGE;
      out.push([P[i][0] + Math.cos(h) * w * side, P[i][1] + Math.sin(h) * w * side]);
    }
    return out;
  };
  /** A line with the points dropped that lie within `tol` metres of the straight line between their neighbours kept. */
  function simplify(pts, tol = 0.03) {
    const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
    const stack = [[0, pts.length - 1]];
    while (stack.length) {
      const [a, b] = stack.pop(); let far = -1, worst = tol;
      const [ax, az] = pts[a], [bx, bz] = pts[b], dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz) || 1;
      for (let k = a + 1; k < b; k++) { const d = Math.abs((pts[k][0] - ax) * dz - (pts[k][1] - az) * dx) / len; if (d > worst) { worst = d; far = k; } }
      if (far > 0) { keep[far] = 1; stack.push([a, far], [far, b]); }
    }
    return pts.filter((_, k) => keep[k]);
  }
  // (the wall across the summit stands END_BACK short of the road's end: the bike stops with its centre at the wall, and
  //  its front wheel, a metre ahead, then still on the road and not on the grass beyond, MacBook ride at 842404a9)
  const across = (s) => { const q = point(s), w = P[summit][3] / 2 + EDGE; return [-1, 1].map((side) => [q.x + Math.cos(q.heading) * w * side, q.z + Math.sin(q.heading) * w * side]); };
  let walls = null;
  function world(base) {
    // (open at the deck's start, where the riders come on from the city's streets; closed across the summit)
    // (joints only where the edge bends: a bike ground along a straight wall caught on the joints of one drawn every
    //  2 m and stayed there, ride.spec-node.mjs at 2640 m by the north tower)
    const left = simplify(edge(-1)), right = simplify(edge(1));
    walls ??= buildWalls({ version: 1, shore: [], edges: [{ kind: 'kerb', closed: false, points: left }, { kind: 'kerb', closed: false, points: right }, { kind: 'kerb', closed: false, points: across(summit * STEP - END_BACK) }] }, null);
    return { ...base, walls, cells: new Map(), cellBoxes: new Map() };
  }

  function point(s) {
    const f = Math.max(0, Math.min(n - 1.001, s / STEP)), i = Math.floor(f), u = f - i, a = P[i], b = P[i + 1];
    return { x: mix(a[0], b[0], u), y: mix(a[2], b[2], u), z: mix(a[1], b[1], u), heading: heading(i) };
  }
  function back(car) {
    const p = at(car.x, car.z, car.y);
    const s = Math.max((enter + 2) * STEP, Math.min(summit * STEP, p ? p.s : enter * STEP));
    return { ...point(s), speed: 4 };
  }
  /**
   * The steering for a rider nobody steers (a trainer rider hands off, trainer/index.js): toward a point ahead on the
   * ride's line, kept right of the middle on the road (in the bike lane where there is one) and in the middle of a path
   * or the sidewalk. Same law as the guided cab's (journey.mjs tourInput). -1 left … 1 right.
   */
  let lastDeck = 0;
  for (let i = 0; i < n; i++) if (P[i][4] === KIND.sidewalk) lastDeck = i;
  const [laneFrom, laneTo] = laneSpan(P);
  function steer(car) {
    const p = at(car.x, car.z, car.y);
    if (!p) return 0;
    const v = Math.max(0, car.speed ?? 0);
    let look = Math.max(5, Math.min(14, 3 + v * 0.7));
    // (in the bike lane a shorter look on a tight bend, so the bike follows the lane round it rather than across it:
    //  no more than 0.7 R, R from the bend over the next 6 m; the hairpin at 3320 m has R ≈ 9 m)
    if (P[Math.min(n - 1, Math.round(p.s / STEP))] && p.s / STEP >= laneFrom && p.s / STEP < laneTo) {
      let b6 = point(Math.min(summit * STEP, p.s + 6)).heading - heading(p.i); b6 = Math.abs(Math.atan2(Math.sin(b6), Math.cos(b6)));
      if (b6 > 1e-3) look = Math.max(3.5, Math.min(look, 0.3 * 6 / b6));
    }
    const s = Math.min(summit * STEP, p.s + look), q = point(s), k = Math.min(n - 1, Math.round(s / STEP));
    // (the bend between here and there: a point that far ahead lies inside the curve by about look·bend/4 more than the
    //  rider will, so the right-hand offset gives that back on a right-hand bend and the bike keeps off the inside wall;
    //  MacBook-style test at 320 W, pinned on the inside of the 37 m bend at 4650 m)
    let bend = q.heading - heading(p.i); bend = Math.atan2(Math.sin(bend), Math.cos(bend));
    // (in the bike lane's middle below McCullough Rd, and only a little out of it on a right-hand bend; above, right of
    //  the middle)
    const inLane = k >= laneFrom && k < laneTo;
    const keep = P[k][4] === KIND.road && k > lastDeck ? Math.max(0, P[k][3] / 2 - (inLane ? LANE_MIDDLE : RIGHT_OF_EDGE)) : 0;
    // (in the lane, both ways: a point `look` ahead on a bend of radius R lies look²/8R inside the arc the rider holds,
    //  and bend ≈ look/R, so bend·look/8 gives it back on either hand and the wheels stay between the lane's lines)
    const off = Math.max(-keep, keep - (inLane ? bend * look / 5 : Math.max(0, bend) * look / 4)) - (p.d > p.half - 0.2 ? 0.8 : p.d < -p.half + 0.2 ? -0.8 : 0);
    const tx = q.x + Math.cos(q.heading) * off, tz = q.z + Math.sin(q.heading) * off;
    let error = Math.atan2(tx - car.x, -(tz - car.z)) - car.heading;
    error = Math.atan2(Math.sin(error), Math.cos(error));
    return Math.max(-1, Math.min(1, error * (2.1 + v * 0.18) - (car.yawRate ?? 0) * 0.36));
  }
  return { length: summit * STEP, enter, steer, lane: [laneFrom, laneTo], summit, points: P, at, height, on, rideSurface, world, back, point, isDeck: (i) => P[i]?.[4] === KIND.sidewalk };
}
