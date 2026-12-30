// What the level streets leave as it is (bake.mjs only; the game does not load this file).
// - Places that lay their own ground: Telegraph Hill, the Cliff House bend, Third and Folsom, Bryant over Delancey,
//   Marine Drive, Lombard's crooked block. The streets around them are laid to meet them.
// - The hills that throw a car: the jumps of the playground, the cable car jump on Hyde Street, the California
//   Street jump, the hill course, the crest of the north course on Bay Street. These streets become level from curb
//   to curb and keep their crest.
import { ARGUELLO_EDGES } from '../arguello/width.mjs';
import { heightOnField } from '../../src/sim/world.ts';
import { californiaRoute, lipMetre as californiaLip } from '../california-jump/crest.mjs';
import { hydeRoute, lipMetre as hydeLip } from '../cablecar-jump/crest.mjs';
import { GRADE } from '../city-surfaces/course-grade.mjs';
import { EDGE_EAST, EDGE_WEST } from '../lombard/site.mjs';
import { ALL_CHALLENGES, resolveChallenge } from '../playground/challenges.mjs';
import { COURSES, START_COURSES, buildCourse } from '../race/courses.mjs';
import { HILLS_GRADE } from '../race/hills.mjs';
import { extendItinerary } from '../presidio/mason.mjs';
import { buildItinerary, makeRoute } from '../route.mjs';
import { buildAlignment } from '../streetcar/alignment.mjs';
import { LAYOUT } from '../streetcar/layout.mjs';
import { shippedGround, tileIdAt } from './index.mjs';
import { CREST_KEPT, GROUND } from './solve.mjs';
import { LOTS, SITES } from '../harbor-grade/sites.mjs';

const AUTHORED = .02, NEAR = 7.5; // metres the place moved the ground, and how near that must be
const PAST = 60, ASIDE = 5; // metres of street past a crest, and beside its line
const SHARPER = { california: 1, franklin: 3, hyde: .8, 'jump-steiner': .5, raised: .8 }; // (a car only just clears these)
const HILL_RACES = ['california', 'fillmore', 'divisadero'], FRANKLIN = 887; // (California St's race metre at Franklin St)
const FILLMORE = 640;            // (its race metre past Geary Boulevard, which runs in a trench there: the two share one height before it)
const LIP = 12;                  // metres on each side of it
const ENTRY = 24;                // metres before Franklin St's: the level road there starts as sharply as the hill's did
const AS_IS = { 'jump-pierce': [-66, -44] }; // metres from the crest: the step in the hill that this car leaves from
/** Ground beside the streets that stays: steep blocks without a street that a car flies down: the ground there stays, though streets on both sides move. */
export const GAPS = [{ half: 5.5, own: false, points: [[-2507, -788.8], [-2498, -790], [-2489, -791.2], [-2480, -792.4], [-2473, -793.4]] }]; // Chestnut St above Culebra Ter
const HARBOR = 45;                // metres from the harbor's walls and lots
const TELEGRAPH = new Set(['c12479001', 'c12479002']); // (its two banks are graded as one)

/** The streetcar tracks in the middle of the Embarcadero: the rails lie on the ground between the two level roadways. */
export function trackBed(roads, muni, ground) {
  const { bumpers, frameWorld } = buildAlignment(roads, muni, ground), ends = bumpers.map(b => b.a), mid = (LAYOUT.nb + LAYOUT.sb) / 2, points = [];
  for (let a = Math.min(...ends); a <= Math.max(...ends); a += 5) { const p = frameWorld(a, mid); points.push([p.x, p.z]); }
  return { half: Math.abs(LAYOUT.nb - LAYOUT.sb) / 2 + 1.5, own: false, points };
}

// Jefferson Street ends at Aquatic Park, whose promenade and its ramp are built to the surveyed ground: x, z, radius.
const SHORE_END = [-2476.6, -1327.1, 16];
// Where a street ends at the foot (or the head) of steep stairs, the hill begins before the last house: the Filbert Steps, Vallejo and Baker Streets. A
// street cut level into it would leave a wall in front of the first step.
const STAIR_ENDS = [[-854.2, -733.9, 12], [-1684.8, -286, 12], [-4516.8, 199, 12]];

/** The streets that a race runs over. */
export const racedStreets = roads => new Set([...COURSES, ...START_COURSES].flatMap(c => {
  const { route } = buildCourse(roads, c, { north: makeRoute(extendItinerary(buildItinerary(roads), roads)) }), ids = [];
  for (let s = 0; s <= route.length; s += 5) ids.push(route.street(s)?.id);
  return ids;
}));

// The Presidio up to Lyon Street and Pacific Avenue, and everything from Arguello Boulevard to the ocean: few streets cross that line.
// (HELD: level streets that would press on one outside that touches or runs beside them)
const HELD = new Set(['c2180101', 'c2180202', 'c4542000', 'c5423000', 'c12609000', 'c19643000', 'c4528000', 'c4733000', 'c9801000', 'c6000102', 'c6000103', 'c6000202',
  'c10620101', 'c10620201', 'c11500000', 'c11501000', 'c6419000', 'c6420000', 'c2180203', 'c7534000']);
export const inWest = ({ id, points }) => !HELD.has(id) && points.every(([x, z]) => x < -5786 || x < -4637 + .122 * (z - 402) && z < 396 - .19 * (x + 4633));
// Upper Market Street, from Guerrero Street to Douglass Street (issue 733): on the survey it tilted and humped, worst past Castro
// Street. Only Market itself: the streets that cross it stay on the survey and the solver lets Market run into them.
// West of Douglass, up the Twin Peaks grade to Portola Drive, Market keeps the survey for now: laid level there, the steep side
// streets it meets (Ord, Hattie, Grand View, Short, Copper Alley, Glendale) got new steps and folds where they join it.
const MARKET_FROM_X = -2745, MARKET_TO_X = -4027;
export const onUpperMarket = ({ name, points }) => name === 'Market St' && points.every(([x]) => x < MARKET_FROM_X && x > MARKET_TO_X);
// Arguello Boulevard from Pacific Avenue to Fulton Street (issue 690): 16 m wide since arguello/width.mjs, its outer lanes lay on
// the survey's ridges. Only Arguello itself: the streets that cross it stay on the survey and run into it.
export const onArguello = ({ id }) => ARGUELLO_EDGES.has(id);
// Everything south of a line that follows the street grid from Mission Creek past the Civic Center to Lone Mountain and the park,
// and the two islands. The ground along that line is nearly flat, so the streets that cross it meet the survey without a step.
// The hills north of it wait: Nob, Russian and Telegraph Hill carry the race jumps, and downtown has the most to draw.
// (East of Mission Creek it runs along the row of tiles at z 2000: the streets by the Bay Bridge lie on the finer ground of their own places.)
export const SOUTH_FROM = x => x > -1000 ? 2030 : 1600 - .1635 * (Math.min(x, -2130) + 2130);
const onIslands = (x, z) => x > 1200 && z < -1000;
// Stanyan Street between Fulton and Grove Streets crosses the line: it is laid level with the block that it leads into.
const JOINS = new Set(['c12081000']);
export const inSouth = ({ id, points }) => JOINS.has(id) || points.every(([x, z]) => z > SOUTH_FROM(x)) || points.every(([x, z]) => onIslands(x, z));
// Where the hillside stood highest over a road in the hills north of that line, ahead of the rest of them: the foot of Telegraph Hill's cliff, which lay
// over the west side of Sansome Street from Filbert to Green Street, 2 m at the curb and as high as a roof behind it, and the ends of the streets above it. The streets that cross these stay on the survey and run into them.
const UNDER_HILLS = new Set(['c11557000', 'c11558000', 'c7774000', 'c7773002', 'c13691000', 'c8433000', 'c3523000', 'c9317101', 'c9317201', 'c9318101', 'c9318201',
  'c8435000', 'c12836000', 'c7773001', 'c2222000', 'c3953000', 'c12556102']);
// (streets that only meet those: on the survey's ground a wheel would feel a kink there)
const MEET_THEM = new Set(['c19965000', 'c2221002', 'c3992000', 'c6415000', 'c9315101', 'c9315102', 'c9315201', 'c12478000', 'c10388000', 'c6416000', 'c12837000', 'c9314000']);
export const underHills = ({ id }) => UNDER_HILLS.has(id);
/** The streets that are laid level (bake.mjs). */
export const inLevel = e => inWest(e) || onUpperMarket(e) || inSouth(e) || onArguello(e) || underHills(e) || MEET_THEM.has(e.id);

export function keeps(world, roads) {
  const fields = new Map(world.tiles.map(t => [t.tileId, t.ground])), shipped = new Map();
  const authored = (x, z) => {
    const f = fields.get(tileIdAt(x, z)); if (!f) return false;
    if (!shipped.has(f)) shipped.set(f, shippedGround(f));
    return shipped.get(f) !== f && Math.abs(heightOnField(f, x, z) - heightOnField(shipped.get(f), x, z)) > AUTHORED;
  };
  const lines = [];
  const along = (route, from, to, kind = CREST_KEPT) => { const line = []; line.kind = kind; line.course = true; for (let s = Math.max(0, from); s <= Math.min(to, route.length); s += 4) { const p = route.at(s, 0); line.push([p.x, p.z]); } lines.push(line); };
  for (const c of ALL_CHALLENGES.filter(c => c.kind === 'jump' && !c.truck).map(c => resolveChallenge(c, {}))) {
    const fx = Math.sin(c.heading), fz = -Math.cos(c.heading), line = [];
    for (let s = -c.runUp - 8; s <= PAST; s += 4) line.push([c.crest.x + fx * s, c.crest.z + fz * s]);
    if (AS_IS[c.id]) { const [a, b] = AS_IS[c.id], own = [a, b].map(s => [c.crest.x + fx * s, c.crest.z + fz * s]); own.kind = GROUND; lines.push(own); }
    line.kind = CREST_KEPT + (SHARPER[c.id] ?? 0); lines.push(line);
  }
  // (the hill races of 2026-12-25: California, Fillmore and Divisadero Streets throw a car at their crossings)
  for (const c of [...COURSES, ...START_COURSES].filter(c => HILL_RACES.includes(c.id)).map(c => buildCourse(roads, c))) {
    const route = c.route.lap ?? c.route;
    if (c.id === 'california') along(route, FRANKLIN - ENTRY, FRANKLIN + LIP, CREST_KEPT + SHARPER.franklin);
    along(route, c.id === 'fillmore' ? FILLMORE : c.grade?.from ?? 0, c.grade?.to ?? c.route.length);
  }
  // (a road that falls too gently to throw a car: its race stands level places a little proud of it, race/twin-peaks.mjs)
  for (const c of [...COURSES, ...START_COURSES]) for (const [s, half, ramp, lift] of c.grade?.tables ?? []) {
    if (lift) along(buildCourse(roads, c).route, s - half - ramp, s + half + ramp, CREST_KEPT + SHARPER.raised);
  }
  // (sharper only at the lip itself: elsewhere the street's own bumps would grow with it)
  for (const [{ route, marks }, lipOf, more] of [[californiaRoute(roads), californiaLip, SHARPER.california], [hydeRoute(roads), hydeLip, SHARPER.hyde]]) {
    const lip = lipOf(marks);
    along(route, lip - LIP, lip + LIP, CREST_KEPT + more); along(route, 0, route.length);
  }
  const hills = buildCourse(roads, COURSES.find(c => c.id === 'hills')).route; along(hills.lap ?? hills, ...HILLS_GRADE.kerbSpan);
  const north = makeRoute(extendItinerary(buildItinerary(roads), roads)); for (const [a, b] of GRADE.keep) along(north, a - GRADE.keepBlend, b + GRADE.keepBlend);
  // (the promenades and lots of the Marina harbor are graded to the streets beside them as surveyed)
  const harbor = [...SITES.flatMap(s => s.wall), ...LOTS.flatMap(l => l.ring ?? l.points ?? [])];
  const cells = new Set(); for (const [x, z] of lines.flat()) for (let i = -1; i <= 1; i++) for (let k = -1; k <= 1; k++) cells.add(Math.round(x / 8 + i) + ',' + Math.round(z / 8 + k));
  // (on a course only the street that runs along it: one that crosses meets it)
  const near = (x, z, ux, uz) => lines.find(l => l.some((p, i) => {
    if (!i) return false;
    const [ax, az] = l[i - 1], dx = p[0] - ax, dz = p[1] - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    if (l.course && Math.abs(ux * dx + uz * dz) < .8 * Math.hypot(dx, dz)) return false;
    return Math.hypot(ax + dx * t - x, az + dz * t - z) < ASIDE;
  }));
  return (id, x, z, dx, dz) => {
    if ([SHORE_END, ...STAIR_ENDS].some(p => Math.hypot(x - p[0], z - p[1]) < p[2])) return GROUND;
    if (id === EDGE_WEST || id === EDGE_EAST || TELEGRAPH.has(id)) return GROUND;
    for (const [a, b] of [[0, 0], [NEAR, 0], [-NEAR, 0], [0, NEAR], [0, -NEAR]]) if (authored(x + a, z + b)) return GROUND;
    if (harbor.some(p => Math.hypot(p[0] - x, p[1] - z) < HARBOR)) return GROUND;
    return cells.has(Math.round(x / 8) + ',' + Math.round(z / 8)) ? near(x, z, dx, dz)?.kind ?? 0 : 0;
  };
}
