// Finds places for the street acts (street-acts.mjs) along the ten-minute drive and writes street-acts.json:
//   node waterfront/park-life/place-street-acts.mjs
// A place is a circle of open, level ground beside the sidewalk: clear of buildings, water, roads, street props, the
// streetcar bed and its median, the farmers market, the groups of places.mjs and the Marina's trail. Run it again when the route or the street data changes.
import fs from 'node:fs';
import { prepareWorld } from '../world.mjs';
import { makeFrame, framePoint, solidAt, STRIP_WIDTH } from '../promenade/places.mjs';
import { meshGroundHeight } from '../../src/sim/world.ts';
import { propsFromStreetDetail, propsNear } from '../../src/sim/props.ts';
import { buildAlignment, pathAt } from '../streetcar/alignment.mjs';
import { createTrackLine } from '../embarcadero/track-line.mjs';
import { roadHalfWidth } from '../../src/render/roads.ts';
import { ACTIVITIES } from './activities.mjs';
import { STYLES, PARK_STYLES } from '../street-music/bands.mjs';
import { TOWN } from './town-places.mjs';
import { PLAN, placeGroups } from './places.mjs';
import { makeMarinaTrail, TRAIL_WIDTH } from '../marina-trail/alignment.mjs';

const read = (f) => fs.readFileSync(new URL('../../public/tiles/sf/' + f, import.meta.url)), json = (f) => JSON.parse(read(f));
const { world, route, roads } = prepareWorld(read('world.colliders.bin'), json('roads.json'), json('boundary.json'));
world.props = propsFromStreetDetail({ furniture: json('street-furniture.json'), trees: json('street-trees.json'), signs: json('street-signs.json') });
/** Acts in the order they come along the drive, and how far apart (m along the route, about 8 s at 30 mph). */
const ORDER = ['busker', 'tour-group', 'street-dancers', 'cart-line', 'brass-band', 'balloon-seller', 'busker-duo', 'steps-friends', 'bucket-drummers', 'tour-group', 'steel-pan', 'juggler'];
const EVERY = 105, FROM = 2350, TO = 6980, MARKET = [100, 325];
/** The first minutes, Ferry Building to Pier 39: closer together, and every second act plays (never one tune twice in a row). */
const FIRST = ['brass-band', 'tour-group', 'bucket-drummers', 'juggler', 'busker-duo', 'balloon-seller', 'steel-pan', 'steps-friends',
  'street-dancers', 'cart-line', 'busker', 'balloon-seller', 'brass-band', 'juggler', 'fiddlers', 'tour-group', 'bucket-drummers', 'cart-line',
  'busker-duo', 'steps-friends', 'steel-pan', 'balloon-seller', 'street-dancers', 'juggler', 'brass-band', 'cart-line'];
const SMALL = ['steps-friends', 'balloon-seller', 'juggler', 'busker', 'tour-group'];
const FIRST_EVERY = 84, FIRST_FROM = 40, FIRST_TO = 2300;
/** More of the farmers market: stalls beside its two rows (route metres; the row's own distance from the curb), and its music. */
const STALLS = [104.5, 111, 117.5, 303, 309.5, 316], STALL_U = 6.85, MARKET_ACTS = [['balloon-seller', 178], ['fiddlers', 246]];
/** The first acts keep their numbers when more are added: this many stand before the rest of the drive in the file, the others at its end. */
const FIRST_IN_FILE = 20;

// The streetcar's rails (streetcar/), with a car's half width and a step to spare
const rails = buildAlignment(roads, json('muni.json'), (x, z) => meshGroundHeight(world, x, z)).tracks.map((t) => ({ half: 2.2,
  points: Array.from({ length: Math.ceil(t.path.length / 3) + 1 }, (_, i) => pathAt(t.path, Math.min(t.path.length, i * 3))) }));
// The bed goes on in the median north of the streetcars' own rails, to Pier 35: nobody stands on it or beside it there.
const bed = createTrackLine(roads);
const onMedian = (x, z, r) => { const at = bed.local(x, z); return !!at && at.d > -r && at.d < at.station.width + r; };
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
const others = placeGroups(PLAN.filter((p) => (!p.act || p.town) && !p.silly)).filter((g) => !g.path);
// (the silly groups stand in the city already: its acts keep clear of them; along the drive the acts choose first)
const silly = placeGroups(PLAN.filter((p) => p.silly));
const out = [], frames = { 1: makeFrame(route, 20, 6990, 1), '-1': makeFrame(route, 20, 6990, -1) };

function open(x, z, r, apart = 2, clear = []) {
  const g = meshGroundHeight(world, x, z);
  if (onMedian(x, z, r)) return false;
  if (lineGap(lines, x, z) < r + 0.4 || lineGap(trails, x, z) < r) return false;
  for (let a = 0; a < 16; a++) for (const k of [0.45, 0.75, 1]) {
    const px = x + Math.cos(a * Math.PI / 8) * r * k, pz = z + Math.sin(a * Math.PI / 8) * r * k;
    if (solidAt(world, px, pz, 0.4) || Math.abs(meshGroundHeight(world, px, pz) - g) > 0.3) return false;
  }
  return !propsNear(world, x, z, r + 1).some((q) => Math.hypot(q.x - x, q.z - z) < r + q.r)
    && ![...others, ...out, ...clear].some((o) => Math.hypot(o.x - x, o.z - z) < o.radius + r + apart);
}
/** Finds a place for `act` from s0 on, on one of `sides`, and adds it. */
function place(act, s0, every, sides, market = false) {
  const r = ACTIVITIES[act].radius;
  for (let ds = 0; ds < every; ds += 5) for (const side of sides) {
    const s = s0 + ds;
    if (!market && side > 0 && s > MARKET[0] && s < MARKET[1]) continue;
    for (let u = STRIP_WIDTH + r + 0.3; u < STRIP_WIDTH + r + 9; u += 1) {
      const p = framePoint(frames[side], s, u, {});
      if (!open(p.x, p.z, r)) continue;
      // Players stand with their back to the building or the bay and turned toward the cars that come; a cart has its back to it too.
      const front = act === 'cart-line' ? [-p.nx, -p.nz] : [-p.nx * 0.55 - p.tx * 0.84, -p.nz * 0.55 - p.tz * 0.84];
      // (the group faces its -z; the players' side is +z)
      return add(act, p, Math.atan2(-front[0], front[1]), s, side);
    }
  }
  return false;
}
const add = (activity, p, heading, s, side) => !!out.push({ activity, x: +p.x.toFixed(2), z: +p.z.toFixed(2), heading: +heading.toFixed(3), s, side, radius: ACTIVITIES[activity].radius });
for (const s of STALLS) {
  const p = framePoint(frames[1], s, STALL_U, {});
  if (open(p.x, p.z, ACTIVITIES['market-stand'].radius - 0.6, 0.6)) add('market-stand', p, Math.atan2(-p.nx, p.nz), s, 1);
}
for (const [act, s] of MARKET_ACTS) if (!place(act, s - 10, 25, [1], true)) console.warn('no room for', act, 'in the market');
let k = 0;
for (let s0 = FIRST_FROM; s0 < FIRST_TO; s0 += FIRST_EVERY) {
  const sides = k % 2 ? [-1, 1] : [1, -1];
  // (a narrow sidewalk has no room for a band: one of the small acts stands there)
  if (place(FIRST[k % FIRST.length], s0, FIRST_EVERY, sides)) k++; else SMALL.filter((act) => !out.some((o) => o.activity === act && s0 - o.s < 320)).some((act) => place(act, s0, FIRST_EVERY, sides));
}
const first = out.length;
k = 20;
// (another band of the same tune close by, from town-acts.json: the next act of the order takes the place)
const tuneOf = (act) => STYLES[act] ?? PARK_STYLES[act];
const echo = (act, s) => { const p = framePoint(frames[1], s + EVERY / 2, 0, {}); return tuneOf(act) && others.some((o) => tuneOf(o.activity) === tuneOf(act) && Math.hypot(o.x - p.x, o.z - p.z) < 170); };
for (let s0 = FROM; s0 < TO; s0 += EVERY) {
  if (echo(ORDER[k % ORDER.length], s0)) k++;
  if (place(ORDER[k % ORDER.length], s0, EVERY, k % 2 ? [-1, 1] : [1, -1])) k++;
}
const early = out.splice(0, first).sort((a, b) => a.s - b.s);
out.unshift(...early.slice(0, FIRST_IN_FILE));
out.push(...early.slice(FIRST_IN_FILE));
// The rest of the city: the open ground nearest to each point of town-places.mjs that a driver sees from the road, its players' backs away from it.
/** The nearest road point of `list` and the way to it. */
function toRoad(list, x, z) {
  let best = null;
  for (const { points } of list) for (let i = 1; i < points.length; i++) {
    const [ax, , az] = P(points[i - 1]), [bx, , bz] = P(points[i]), dx = bx - ax, dz = bz - az;
    const k = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1))), rx = ax + dx * k - x, rz = az + dz * k - z, d = Math.hypot(rx, rz);
    if (!best || d < best.d) best = { d, x: rx / (d || 1), z: rz / (d || 1) };
  }
  return best;
}
for (const { name, at: [hx, hz], acts } of TOWN) {
  const near = lines.filter(({ points }) => points.some((q) => { const [x, , z] = P(q); return Math.hypot(x - hx, z - hz) < 700; }));
  for (const act of acts) {
    const stall = act === 'market-stand', r = ACTIVITIES[act].radius, before = stall && out.findLast((o) => o.activity === act && Math.hypot(o.x - hx, o.z - hz) < 260);
    // (the stalls of one market stand side by side)
    const row = before ? [6.4, -6.4, 12.8, -12.8].map((k) => [before.x + Math.cos(before.heading) * k, before.z + Math.sin(before.heading) * k]) : null;
    let done = false;
    for (let i = 0; i < (row ? row.length : 2500) && !done; i++) {
      const a = i * 2.39996, rr = Math.sqrt(i) * 4.4, [x, z] = row ? row[i] : [hx + Math.cos(a) * rr, hz + Math.sin(a) * rr], gap = lineGap(near, x, z);
      if (gap < r + 0.4 || gap > r + (row ? 9 : 7) || !open(x, z, r, stall ? 0.3 : 2, silly)) continue;
      const to = toRoad(near, x, z);
      // (a stall's open side is its -z, the players look along +z: both toward the road)
      done = add(act, { x, z }, before ? before.heading : stall ? Math.atan2(to.x, -to.z) : Math.atan2(-to.x, to.z), null, 0);
      out.at(-1).town = name;
    }
    if (!done) console.warn('no room for', act, 'at', name);
  }
}
fs.writeFileSync(new URL('./street-acts.json', import.meta.url), '[\n' + out.map((g) => '  ' + JSON.stringify(g)).join(',\n') + '\n]\n');
console.log(out.length, 'acts;', [...new Set(out.map((g) => g.activity))].map((a) => a + ' ' + out.filter((g) => g.activity === a).length).join(', '));
console.log('s', out.filter((g) => !g.town).map((g) => g.s * g.side).join(' '));
