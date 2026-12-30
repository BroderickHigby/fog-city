// Finds places for the street acts (street-acts.mjs) along the ten-minute drive and writes street-acts.json:
//   node waterfront/park-life/place-street-acts.mjs
// A place is a circle of open, level ground beside the sidewalk: clear of buildings, water, roads, street props, the
// farmers market, the groups of places.mjs and the Marina's trail. Run it again when the route or the street data changes.
import fs from 'node:fs';
import { prepareWorld } from '../world.mjs';
import { makeFrame, framePoint, solidAt, STRIP_WIDTH } from '../promenade/places.mjs';
import { meshGroundHeight } from '../../src/sim/world.ts';
import { propsFromStreetDetail, propsNear } from '../../src/sim/props.ts';
import { buildAlignment, pathAt } from '../streetcar/alignment.mjs';
import { roadHalfWidth } from '../../src/render/roads.ts';
import { ACTIVITIES } from './activities.mjs';
import { PLAN, placeGroups } from './places.mjs';
import { makeMarinaTrail, TRAIL_WIDTH } from '../marina-trail/alignment.mjs';

const read = (f) => fs.readFileSync(new URL('../../public/tiles/sf/' + f, import.meta.url)), json = (f) => JSON.parse(read(f));
const { world, route, roads } = prepareWorld(read('world.colliders.bin'), json('roads.json'), json('boundary.json'));
world.props = propsFromStreetDetail({ furniture: json('street-furniture.json'), trees: json('street-trees.json'), signs: json('street-signs.json') });
/** Acts in the order they come along the drive, and how far apart (m along the route, about 8 s at 30 mph). */
const ORDER = ['busker', 'tour-group', 'cart-line', 'street-dancers', 'steps-friends', 'busker-duo', 'cart-line', 'tour-group'];
const EVERY = 105, FROM = 40, TO = 6980, MARKET = [100, 325];

// The streetcar's rails (streetcar/), with a car's half width and a step to spare
const rails = buildAlignment(roads, json('muni.json'), (x, z) => meshGroundHeight(world, x, z)).tracks.map((t) => ({ half: 2.2,
  points: Array.from({ length: Math.ceil(t.path.length / 3) + 1 }, (_, i) => pathAt(t.path, Math.min(t.path.length, i * 3))) }));
// (the game moves some streets a little: keep clear of them as surveyed and as drawn)
const lines = [...rails, ...[...roads.edges, ...json('roads.json').edges].filter((e) => !e.tunnel).map((e) => ({ points: e.points, half: roadHalfWidth(e) }))];
const trail = makeMarinaTrail(route, roads);
const trails = [{ points: Array.from({ length: Math.ceil(trail.length / 4) }, (_, i) => trail.at(i * 4)), half: TRAIL_WIDTH / 2 }];
function lineGap(list, x, z) {
  let best = Infinity;
  for (const { points, half } of list) for (let i = 1; i < points.length; i++) {
    const [ax, , az] = P(points[i - 1]), [bx, , bz] = P(points[i]);
    if (Math.min(ax, bx) > x + 60 || Math.max(ax, bx) < x - 60 || Math.min(az, bz) > z + 60 || Math.max(az, bz) < z - 60) continue;
    const dx = bx - ax, dz = bz - az, k = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    best = Math.min(best, Math.hypot(ax + dx * k - x, az + dz * k - z) - half);
  }
  return best;
}
const P = (p) => (Array.isArray(p) ? (p.length === 2 ? [p[0], 0, p[1]] : p) : [p.x, 0, p.z]);
const others = placeGroups(PLAN.filter((p) => !p.act)).filter((g) => !g.path);
const out = [], frames = { 1: makeFrame(route, 20, 6990, 1), '-1': makeFrame(route, 20, 6990, -1) };

function open(x, z, r) {
  const g = meshGroundHeight(world, x, z);
  if (lineGap(lines, x, z) < r + 0.4 || lineGap(trails, x, z) < r) return false;
  for (let a = 0; a < 16; a++) for (const k of [0.45, 0.75, 1]) {
    const px = x + Math.cos(a * Math.PI / 8) * r * k, pz = z + Math.sin(a * Math.PI / 8) * r * k;
    if (solidAt(world, px, pz, 0.4) || Math.abs(meshGroundHeight(world, px, pz) - g) > 0.3) return false;
  }
  return !propsNear(world, x, z, r + 1).some((q) => Math.hypot(q.x - x, q.z - z) < r + q.r)
    && ![...others, ...out].some((o) => Math.hypot(o.x - x, o.z - z) < o.radius + r + 2);
}
let k = 0;
for (let s0 = FROM; s0 < TO; s0 += EVERY) {
  const act = ORDER[k % ORDER.length], r = ACTIVITIES[act].radius, sides = k % 2 ? [-1, 1] : [1, -1];
  let found = null;
  for (let ds = 0; ds < EVERY && !found; ds += 5) for (const side of sides) {
    const s = s0 + ds;
    if (side > 0 && s > MARKET[0] && s < MARKET[1]) continue;
    for (let u = STRIP_WIDTH + r + 0.3; u < STRIP_WIDTH + r + 9 && !found; u += 1) {
      const p = framePoint(frames[side], s, u, {});
      if (open(p.x, p.z, r)) found = { s, side, u, p };
    }
    if (found) break;
  }
  if (!found) continue;
  const { p, side } = found;
  // Players stand with their back to the building or the bay and turned toward the cars that come; a cart has its back to it too.
  const front = act === 'cart-line' ? [-p.nx, -p.nz] : [-p.nx * 0.55 - p.tx * 0.84, -p.nz * 0.55 - p.tz * 0.84];
  // (the group faces its -z; the players' side is +z)
  const heading = Math.atan2(-front[0], front[1]);
  out.push({ activity: act, x: +p.x.toFixed(2), z: +p.z.toFixed(2), heading: +heading.toFixed(3), s: found.s, side, radius: r });
  k++;
}
fs.writeFileSync(new URL('./street-acts.json', import.meta.url), '[\n' + out.map((g) => '  ' + JSON.stringify(g)).join(',\n') + '\n]\n');
console.log(out.length, 'acts;', ORDER.map((a) => a + ' ' + out.filter((g) => g.activity === a).length).join(', '));
console.log('s', out.map((g) => g.s * g.side).join(' '));
