// Free places on the streets near the player, for the battery packs: on a lane he can walk and drive to, never in a wall,
// a car or the water, nor on a freeway or its ramps. No three.js, DOM, clock or Math.random.
const AROUND = 88, AGAIN = 25, STEEP = .5; // m looked round; m he moves before the streets near him are listed anew; the most a place may lie over or under him, per m away
/** o: {edges (roads.json's), ground(x, z, y), solid(x, z, y) -> bool, cars(point) -> [{x, z, radius}]}. Returns spot(player, random) -> {x, y, z} or null. */
export function createStreetSpots({ edges, ground, solid, cars = () => [] }) {
  const parts = [];
  for (const e of edges) if (e.kind !== 'freeway' && e.kind !== 'ramp') for (let i = 1; i < e.points.length; i++) {
    const [[ax, az], [bx, bz]] = [e.points[i - 1], e.points[i]], l = Math.hypot(bx - ax, bz - az);
    if (l > 1) parts.push({ ax, az, dx: (bx - ax) / l, dz: (bz - az) / l, l, side: Math.max(0, e.widthM / 2 - 1.8) });
  }
  let near = [], at = null, total = 0;
  function list(p) {
    at = { x: p.x, z: p.z }; near = []; total = 0;
    for (const s of parts) {
      const along = Math.max(0, Math.min(s.l, (p.x - s.ax) * s.dx + (p.z - s.az) * s.dz));
      if (Math.hypot(s.ax + s.dx * along - p.x, s.az + s.dz * along - p.z) < AROUND + AGAIN) { near.push(s); total += s.l; }
    }
  }
  return (p, random) => {
    if (!at || Math.hypot(p.x - at.x, p.z - at.z) > AGAIN) list(p);
    if (!near.length) return null;
    let d = random() * total, s = near[0];
    for (s of near) { if (d < s.l) break; d -= s.l; }
    d = Math.min(d, s.l);
    const off = (random() * 2 - 1) * s.side, x = s.ax + s.dx * d - s.dz * off, z = s.az + s.dz * d + s.dx * off, y = ground(x, z, p.y + 2);
    const m = Math.hypot(x - p.x, z - p.z);
    if (m > AROUND || !Number.isFinite(y) || Math.abs(y - p.y) > 2 + m * STEEP || solid(x, z, y)) return null;
    return cars({ x, z }).some((c) => Math.hypot(c.x - x, c.z - z) < (c.radius ?? 1) + .8) ? null : { x, y, z };
  };
}
