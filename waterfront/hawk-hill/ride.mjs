// The Hawk Hill ride as a road of its own (like the heist's bridge, heist/deck.mjs): its height under the wheels, its
// edges as walls, where a rider who is put back stands, and how far along it a rider is. Pure: no three.js, no DOM.
//
// route.json (make-data.mjs) has a point every 2 m: x, z, road height, width, kind. Off the start the ride is the
// city's own streets; from `enter` on (where the way leaves the ground for the bridge's approach) it is this road.
import { buildWalls } from '../../src/sim/boundary.ts';
import { KIND } from './grid.mjs';

const STEP = 2;
const CELL = 24;
/** Beyond its edge a rider is still on the road by this much (the walls stand here). */
const EDGE = 0.5;
/** A rider this far over or under the road is not on it (Marine Dr under the bridge, the ground under the viaduct). */
const OVER = 2.5, UNDER = 1.2;

const mix = (a, b, t) => a + (b - a) * t;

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
  let walls = null;
  function world(base) {
    // (open at the deck's start, where the riders come on from the city's streets; closed across the summit)
    const left = edge(-1), right = edge(1);
    walls ??= buildWalls({ version: 1, shore: [], edges: [{ kind: 'kerb', closed: false, points: left }, { kind: 'kerb', closed: false, points: right }, { kind: 'kerb', closed: false, points: [left.at(-1), right.at(-1)] }] }, null);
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
  return { length: summit * STEP, enter, summit, points: P, at, height, on, rideSurface, world, back, point, isDeck: (i) => P[i]?.[4] === KIND.sidewalk };
}
