// Finds places for the people who fool around (silly.mjs) all over the city and along the ten-minute drive, and writes
// silly-acts.json ([kind, x, z, heading] each; the kind is an index in [...SILLY_RUNS, ...SILLY_SPOTS]):
//   node waterfront/park-life/place-silly-acts.mjs
// Run it again when the streets, the street props or the other groups change (after place-town-acts.mjs).
import fs from 'node:fs';
import { propsFromStreetDetail, propsNear } from '../../src/sim/props.ts';
import { meshGroundHeight } from '../../src/sim/world.ts';
import { roadHalfWidth } from '../../src/render/roads.ts';
import { buildAlignment, pathAt } from '../streetcar/alignment.mjs';
import { createTrackLine } from '../embarcadero/track-line.mjs';
import { makeMarinaTrail, TRAIL_WIDTH } from '../marina-trail/alignment.mjs';
import { makeFrame, framePoint, solidAt, STRIP_WIDTH } from '../promenade/places.mjs';
import { MAIN_STREETS } from '../promenade/main-streets.mjs';
import { SILLY_RUN, SILLY_RUNS, SILLY_SPOT, SILLY_SPOTS } from './silly.mjs';
import { PLAN, placeGroups } from './places.mjs';
import { buildCourse, COURSES } from '../race/courses.mjs';
import { holdParkGroups } from '../race/field-game.js';
import { gameStreets, stripFinder } from './strip-places.mjs';

const KINDS = [...SILLY_RUNS, ...SILLY_SPOTS];
/** How far apart (m) along the drive, a main street, a busy street and a quiet street. */
const DRIVE = 85, MAIN = 100, BUSY = 230, QUIET = 700, APART = 55;
/** Groups nearer than this never do the same thing (m). */
const VARIED = 700;
const game = await gameStreets(), { world, roads, route } = game, out = [];
const others = placeGroups(PLAN.filter((p) => !p.silly)).filter((g) => !g.path), strips = stripFinder(game, others);
const isRun = (k) => k < SILLY_RUNS.length, near = (x, z) => out.filter((g) => Math.hypot(g.x - x, g.z - z) < VARIED);
/** The kind of this size of place that nobody near does, the rarest one first. */
function kindFor(x, z, run) {
  const seen = near(x, z), count = (k) => out.reduce((n, g) => n + (g.kind === k), 0), nearest = (k) => Math.min(VARIED, ...seen.filter((g) => g.kind === k).map((g) => Math.hypot(g.x - x, g.z - z)));
  return KINDS.map((_, k) => k).filter((k) => isRun(k) === run).sort((a, b) => nearest(b) - nearest(a) || count(a) - count(b))[0];
}
const put = (at, run) => { const g = { kind: kindFor(at.x, at.z, run), x: at.x, z: at.z, heading: at.heading, radius: run ? SILLY_RUN.half : SILLY_SPOT.half }; out.push(g); return g; };

// 1. The drive from the Ferry Building to Fort Point: beside the strip of its walkers, on both sides.
const json = (f) => JSON.parse(fs.readFileSync(new URL('../../public/tiles/sf/' + f, import.meta.url)));
const drive = { ...world, props: propsFromStreetDetail({ furniture: json('street-furniture.json'), trees: json('street-trees.json'), signs: json('street-signs.json') }) };
const P = (p) => (Array.isArray(p) ? [p[0], p.at(-1)] : [p.x, p.z]), trail = makeMarinaTrail(route, roads);
/** Nobody fools around beside the rails: the streetcar's strip in the middle of the Embarcadero is not a sidewalk (m from a track). */
const RAILS = 8;
const bed = createTrackLine(roads), lines = [
  // (the bed that goes on north to Pier 35: its whole median)
  { points: bed.stations.map((r) => bed.place(r, r.width / 2)), half: Math.max(...bed.stations.map((r) => r.width)) / 2 + 0.5 },
  ...buildAlignment(roads, json('muni.json'), (x, z) => meshGroundHeight(world, x, z)).tracks.map((t) => ({ half: 1.4 + RAILS, points: Array.from({ length: Math.ceil(t.path.length / 3) + 1 }, (_, i) => pathAt(t.path, Math.min(t.path.length, i * 3))) })),
  ...[...roads.edges, ...json('roads.json').edges].filter((e) => !e.tunnel).map((e) => ({ points: e.points, half: roadHalfWidth(e) + 0.4 })),
  { points: Array.from({ length: Math.ceil(trail.length / 4) }, (_, i) => trail.at(i * 4)), half: TRAIL_WIDTH / 2 },
].map(({ points, half }) => ({ half, points: points.map(P) }));
const lineGap = (list, x, z) => {
  let best = Infinity;
  for (const { points, half } of list) for (let i = 1; i < points.length; i++) {
    const [ax, az] = points[i - 1], [bx, bz] = points[i], dx = bx - ax, dz = bz - az, k = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    best = Math.min(best, Math.hypot(ax + dx * k - x, az + dz * k - z) - half);
  }
  return best;
};
/** The two sides of the Embarcadero each have a strip toward the tracks: that one is not a sidewalk. */
const onBed = (at, r) => { const l = bed.local(at.x, at.z); return !!l && l.d > -r - 0.5 && l.d < l.station.width + r + 0.5; };
const frames = { 1: makeFrame(route, 20, 6990, 1), '-1': makeFrame(route, 20, 6990, -1) }, MARKET = [90, 335];
function openStrip(p, size) {
  const g = meshGroundHeight(world, p.x, p.z), close = lines.filter(({ points }) => points.some(([x, z], i) => { const [ax, az] = points[Math.max(0, i - 1)]; return Math.min(x, ax) < p.x + 25 && Math.max(x, ax) > p.x - 25 && Math.min(z, az) < p.z + 25 && Math.max(z, az) > p.z - 25; }));
  if ([...others, ...out].some((o) => Math.hypot(o.x - p.x, o.z - p.z) < o.radius + size.half + 3)) return false;
  for (let a = -size.half; a <= size.half + 0.01; a += size.half / 8) for (const b of [-1, 0, 1]) {
    const x = p.x + p.tx * a + p.nx * b * size.deep, z = p.z + p.tz * a + p.nz * b * size.deep;
    if (solidAt(world, x, z, 0.4) || Math.abs(meshGroundHeight(world, x, z) - g) > 0.35 || lineGap(close, x, z) < 0.3) return false;
    if (propsNear(drive, x, z, 2).some((o) => Math.hypot(o.x - x, o.z - z) < o.r + 0.4)) return false;
  }
  return true;
}
let along = 0;
for (let s0 = 60, k = 0; s0 < 6960; s0 += DRIVE, k++) {
  search: for (const run of k % 2 ? [true, false] : [false, true]) for (let ds = 0; ds < DRIVE; ds += 6) for (const side of k % 2 ? [-1, 1] : [1, -1]) {
    const s = s0 + ds, size = run ? SILLY_RUN : SILLY_SPOT;
    if (side > 0 && s > MARKET[0] && s < MARKET[1]) continue;
    for (let u = STRIP_WIDTH + size.deep + 0.3; u < STRIP_WIDTH + size.deep + 8; u += 1) {
      const p = framePoint(frames[side], s, u, {});
      if (!openStrip(p, size)) continue;
      put({ x: p.x, z: p.z, heading: Math.atan2(-p.nx, p.nz) }, run); along++;
      break search;
    }
  }
}
// 2. The sidewalks of the city: the main streets first, then the other busy ones, then the quiet ones.
const last = new Map(), counts = [along], CITY = { arterial: BUSY, collector: BUSY, residential: QUIET };
function fill(edges, every) {
  const from = out.length;
  strips.along(edges, (id, seg) => {
    const before = last.get(id) ?? [];
    if (before.some((g) => Math.hypot(g.x - seg.a.x, g.z - seg.a.z) < every) || (every === QUIET && near(seg.a.x, seg.a.z).some((g) => Math.hypot(g.x - seg.a.x, g.z - seg.a.z) < 420))) return;
    for (const run of out.length % 2 ? [true, false] : [false, true]) {
      const at = strips.behind(seg, run ? SILLY_RUN : SILLY_SPOT, out, APART);
      if (at && !onBed(at, run ? SILLY_RUN.half : SILLY_SPOT.half)) { last.set(id, [...before, put(at, run)]); return; }
    }
  });
  counts.push(out.length - from);
}
fill(roads.edges.filter((e) => MAIN_STREETS.has(e.name)), MAIN);
fill(roads.edges.filter((e) => !MAIN_STREETS.has(e.name) && CITY[e.kind] === BUSY), BUSY);
fill(roads.edges.filter((e) => !MAIN_STREETS.has(e.name) && CITY[e.kind] === QUIET), QUIET);
// 3. Later groups filled the gaps between the earlier ones, so doubles came close to each other: everybody takes the
// kind with the fewest and farthest doubles around (a place for a run is long enough for a spot too).
for (let sweep = 0; sweep < 12; sweep++) for (const g of out) {
  const crowd = KINDS.map((_, k) => (isRun(k) && g.radius < SILLY_RUN.half ? Infinity : 0));
  for (const o of out) { const d = Math.hypot(o.x - g.x, o.z - g.z); if (o !== g && d < VARIED) crowd[o.kind] += Math.exp(-d / 80); }
  const best = crowd.indexOf(Math.min(...crowd));
  if (crowd[best] < crowd[g.kind] - 1e-6) g.kind = best;
}
// 4. Nobody stands so near to the races in the parks that they would have to leave for them.
const raced = [...out];
for (const id of ['ggp', 'alamo']) holdParkGroups({ groups: raced }, buildCourse(roads, COURSES.find((c) => c.id === id)));
out.splice(0, out.length, ...out.filter((g) => raced.includes(g)));
fs.writeFileSync(new URL('./silly-acts.json', import.meta.url), '[\n' + out.map((g) => JSON.stringify([g.kind, +g.x.toFixed(1), +g.z.toFixed(1), +g.heading.toFixed(2)])).join(',\n') + '\n]\n');
console.log(out.length, 'places: drive, main, busy, quiet', counts.join(' '), '\n' + KINDS.map((k, i) => k + ' ' + out.filter((g) => g.kind === i).length).join(', '));
