// The way the player's car went, a point every 1.5 m: the cars that hunt it drive along it, so they turn where the player turned and
// never through a house. Ahead of the car it goes straight on, the way the car moves: there a car stands that has come alongside.
// Pure: no DOM, no three.js.
//
//   track.start(points)     the street behind the car, [[x, z], …] up to it: where a hunt that begins has its cars
//   track.push(car)         each tick: { x, z, heading, speed, lateral }
//   track.car()             the metre the player's car is at; at(s), bend(s): the way at metre s
export const STEP_M = 1.5;
/** So many points are kept (m behind the car: 1.5 times as many), and a car that is this far from its last point was put elsewhere. */
const KEEP = 700, JUMP_M = 30, AWAY_M = 5000;
const angle = (a) => Math.atan2(Math.sin(a), Math.cos(a));

export function createTrack() {
  let pts = [], base = 0, dir = 0;
  const car = { x: 0, z: 0 };
  const end = () => base + (pts.length - 1) * STEP_M;
  /** Points at even steps from the last one toward { x, z }. */
  function reach(x, z) {
    let last = pts.at(-1);
    if (!last) { pts.push({ x, z }); return; }
    let dx = x - last.x, dz = z - last.z, d = Math.hypot(dx, dz);
    while (d >= STEP_M) {
      pts.push(last = { x: last.x + (dx / d) * STEP_M, z: last.z + (dz / d) * STEP_M });
      dx = x - last.x; dz = z - last.z; d = Math.hypot(dx, dz);
    }
  }
  const off = (p, c) => Math.hypot(p.x - c.x, p.z - c.z);
  function push(c, dt = 1 / 60) {
    const last = pts.at(-1);
    if (last && off(last, c) > JUMP_M) { base = end() + AWAY_M; pts = []; }
    // (backing up: the way gets shorter again)
    while (pts.length > 4 && off(pts.at(-2), c) < off(pts.at(-1), c)) pts.pop();
    reach(c.x, c.z);
    if (pts.length > KEEP + 100) { pts.splice(0, 100); base += 100 * STEP_M; }
    const s = Math.sin(c.heading), co = Math.cos(c.heading), lateral = c.lateral ?? 0;
    const way = c.speed > 3 ? Math.atan2(s * c.speed + co * lateral, co * c.speed - s * lateral) : c.heading;
    dir = car.known ? dir + Math.max(-3 * dt, Math.min(3 * dt, angle(way - dir))) : way;
    car.x = c.x; car.z = c.z; car.known = true;
  }
  /** The k-th point; those after the last one straight on from the car. */
  const spot = { x: 0, z: 0 };
  function point(k, out) {
    const n = pts.length;
    if (k < n) { const p = pts[Math.max(0, k)]; out.x = p.x; out.z = p.z; if (k < 0) { const q = pts[Math.min(1, n - 1)], b = Math.atan2(q.x - p.x, -(q.z - p.z)); out.x += Math.sin(b) * k * STEP_M; out.z -= Math.cos(b) * k * STEP_M; } return out; }
    const m = (k - n + 1) * STEP_M - off(pts[n - 1], car);
    out.x = car.x + Math.sin(dir) * m; out.z = car.z - Math.cos(dir) * m;
    return out;
  }
  const a = { x: 0, z: 0 }, b = { x: 0, z: 0 };
  /** The way at metre s: { x, z, heading } (one object, filled again). */
  const here = { x: 0, z: 0, heading: 0 };
  function heading(i) { point(i - 2, a); point(i + 3, b); return Math.atan2(b.x - a.x, -(b.z - a.z)); }
  function at(s, out = here) {
    const f = (s - base) / STEP_M, i = Math.floor(f), k = f - i;
    point(i, a); point(i + 1, b);
    out.x = a.x + (b.x - a.x) * k; out.z = a.z + (b.z - a.z) * k;
    const h = heading(i);
    out.heading = h + angle(heading(i + 1) - h) * k;
    return out;
  }
  return {
    start(points) { pts = []; base = 0; car.known = false; for (const [x, z] of points) reach(x, z); },
    push, at,
    /** How sharply the way turns there, 1/m (+: to the right). */
    bend(s) { const i = Math.round((s - base) / STEP_M); return angle(heading(i + 3) - heading(i - 3)) / (6 * STEP_M); },
    car: () => (pts.length ? end() + off(pts.at(-1), car) : 0),
    from: () => base,
    dir: () => dir,
    /** The metre of the way nearest to { x, z }, looked for from metre `lo` to `hi`: { s, d (+: right of it), dist }. */
    nearest(x, z, lo = base, hi = end()) {
      let best = null;
      for (let i = Math.max(0, Math.floor((lo - base) / STEP_M)); i < pts.length && base + i * STEP_M <= hi; i++) { const d = Math.hypot(pts[i].x - x, pts[i].z - z); if (!best || d < best.dist) best = { i, dist: d }; }
      if (!best) return null;
      const h = heading(best.i), p = pts[best.i], s = Math.sin(h), c = Math.cos(h);
      return { s: base + best.i * STEP_M + (x - p.x) * s - (z - p.z) * c, d: (x - p.x) * c + (z - p.z) * s, dist: best.dist };
    },
    length: () => pts.length * STEP_M,
    spot,
  };
}

/**
 * The street behind a car, `metres` long, as points up to the car: straight back along its street, and on where that goes on (else round
 * the gentlest corner). `into`: the traffic's streets by the junction they lead to; `way`: the street the car is on (traffic.wayAt).
 */
export function streetBehind({ into }, way, car, metres = 260) {
  const line = [[car.x, car.z]];
  if (!way) return behindStraight(car, metres);
  const f = [Math.sin(car.heading), -Math.cos(car.heading)];
  let left = metres;
  const add = (x, z) => { const [px, pz] = line[0], d = Math.hypot(px - x, pz - z); if (d < 0.5) return; line.unshift([x, z]); left -= d; };
  // (the points of its own street that are behind it)
  for (let i = way.points.length - 1; i >= 0; i--) { const [x, z] = way.points[i]; if ((x - car.x) * f[0] + (z - car.z) * f[1] < -4) add(x, z); }
  const seen = new Set([way.edge.id]);
  let now = way;
  while (left > 0) {
    const out = Math.atan2(now.points[1][0] - now.points[0][0], -(now.points[1][1] - now.points[0][1]));
    let best = null, least = 2.2;
    for (const e of into.get(now.from) ?? []) {
      if (seen.has(e.edge.id)) continue;
      const p = e.points.at(-2), q = e.points.at(-1), turn = Math.abs(angle(Math.atan2(q[0] - p[0], -(q[1] - p[1])) - out));
      if (turn < least) { least = turn; best = e; }
    }
    if (!best) break;
    seen.add(best.edge.id);
    for (let i = best.points.length - 1; i >= 0 && left > 0; i--) add(best.points[i][0], best.points[i][1]);
    now = best;
  }
  return left > metres * 0.6 ? behindStraight(car, metres) : line;
}
const behindStraight = (car, metres) => [[car.x - Math.sin(car.heading) * metres, car.z + Math.cos(car.heading) * metres], [car.x, car.z]];
