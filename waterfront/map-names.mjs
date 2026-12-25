// The street names on the small map: upright, large enough to read at a glance, and only the main streets near the player
// (owner, 2026-12-24: "add the street names back into the game. On the map. On the bottom left"). Pure.
import { named } from './street-here.mjs';

/** "Fillmore St" -> "Fillmore"; "3rd St" and "3rd Ave" keep theirs, for there are both. */
export const shortName = (name) => (/^\d/.test(name) ? name : name.replace(/ St(reet)?$/, ''));

/**
 * Where the names go. roads: { kind, name, width, highway, points }; car: { x, z, heading }; view: { w, h, scale, cx, cy } the
 * map's size, its scale (px a metre), the car's place on it, and `tall`: how much taller the letters are drawn, since the
 * page shows the map flatter than it is, and `keep`: boxes { x0, x1, y0, y1 } that stay free (a button on the map); skip: the street that has a line of its own; size: the
 * letters' height (px); measure(text): its width; before: the names shown last time ({ name, x, z }), which stay where they are.
 * Gives [{ name, text, x, z, px, py }].
 */
export function placeNames({ roads, car, view, skip = null, size, measure, before = [], most = 4 }) {
  const { w, h, scale, cx, cy, tall = 1, keep = [] } = view, cos = Math.cos(car.heading), sin = Math.sin(car.heading);
  const toMap = (x, z) => [cx + ((x - car.x) * cos + (z - car.z) * sin) * scale, cy + (-(x - car.x) * sin + (z - car.z) * cos) * scale];
  const streets = new Map();
  for (const road of roads) {
    if (!named(road) || road.name === skip || road.highway) continue;
    let street = streets.get(road.name);
    if (!street) streets.set(road.name, street = { name: road.name, width: 0, seen: 0, spots: [] });
    for (let i = 1; i < road.points.length; i++) {
      const [ax, az] = road.points[i - 1], dx = road.points[i][0] - ax, dz = road.points[i][1] - az, length = Math.hypot(dx, dz), n = Math.max(1, Math.ceil(length / 12));
      for (let k = 0; k < n; k++) {
        const x = ax + dx * (k + .5) / n, z = az + dz * (k + .5) / n, [px, py] = toMap(x, z);
        if (px < 0 || px > w || py < 0 || py > h) continue;
        street.seen += length / n;
        street.width = Math.max(street.width, road.width);
        street.spots.push({ x, z, px, py });
      }
    }
  }
  const old = new Map(before.map((b) => [b.name, b]));
  // (the widest and longest first; a name on the map stays before a new one comes)
  const rank = (s) => s.width * Math.min(150, s.seen) * (old.has(s.name) ? 1.6 : 1);
  const placed = [], half = size * .62 * tall;
  // (the car and the way ahead stay free)
  const taken = [{ x0: cx - size * .6, x1: cx + size * .6, y0: cy - size * 1.2 * tall, y1: cy + size * tall }, ...keep];
  for (const street of [...streets.values()].filter((s) => s.seen > 35).sort((a, b) => rank(b) - rank(a))) {
    if (placed.length >= most) break;
    const text = shortName(street.name), wide = measure(text) / 2 + 3, last = old.get(street.name);
    const box = (s) => ({ x0: s.px - wide, x1: s.px + wide, y0: s.py - half, y1: s.py + half });
    const free = (s) => { const b = box(s); return b.x0 >= 2 && b.x1 <= w - 2 && b.y0 >= 2 && b.y1 <= h - 2 && !taken.some((t) => b.x0 < t.x1 && b.x1 > t.x0 && b.y0 < t.y1 && b.y1 > t.y0); };
    // (beside the car's own street when there is room; near where it was)
    const cost = (s) => (last ? Math.hypot(s.x - last.x, s.z - last.z) * scale : Math.hypot(s.px - cx, s.py - cy) * .5) + Math.max(0, wide + 8 - Math.abs(s.px - cx)) * 2;
    let best = null, least = Infinity;
    for (const s of street.spots) { const c = cost(s); if (c < least && free(s)) { best = s; least = c; } }
    if (!best) continue;
    taken.push(box(best));
    placed.push({ name: street.name, text, ...best });
  }
  return placed;
}
