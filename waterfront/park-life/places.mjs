// Where park-life groups stand. Each planned group names a venue, an activity and a hint point
// (local metres); placement keeps the hint when it is valid and otherwise searches outward on a
// fixed spiral for the nearest valid spot. Valid: inside the venue's lawn (OSM area), clear of
// buildings, water, flower beds, gardens, pitches and playgrounds, off the roads (except the groups
// that use the car-free park road), clear of the Panhandle's tree trunks, and apart from other
// groups. Deterministic: no clock and no random numbers. venues.json is OpenStreetMap (ODbL) plus the
// game's road centre lines.
import venues from './venues.json' with { type: 'json' };
import { ACTIVITIES } from './activities.mjs';
import { hash32 } from './rig.mjs';
import coast from '../landscape/surfaces.json' with { type: 'json' };
import { DATA as PANHANDLE, COURTS, inPark as inPanhandle, plantTrees, stripXZ, insidePolygon, polylineDistance, pathClearance } from '../panhandle/site.mjs';
// Read-only layouts of the neighbours: the Music Concourse (ggp-concourse) and Alamo Square (alamo-square).
import { toWorld, toConcourse, benchRows, concourseTrees, lamps as concourseLamps, FOUNTAINS, AXIS_ROTATION } from '../ggp-concourse/layout.mjs';
import { plantTrees as alamoTrees } from '../alamo-square/park.js';
import { onFeature as alamoFeature, POSTCARD } from '../alamo-square/park-plan.mjs';
import { parkRing as alamoRing } from '../alamo-square/site.mjs';
import townActs from './town-acts.json' with { type: 'json' }; // (place-town-acts.mjs)
import sillyActs from './silly-acts.json' with { type: 'json' }; // (place-silly-acts.mjs)
import { SILLY_RUNS, SILLY_SPOTS } from './silly.mjs';
import streetActs from './street-acts.json' with { type: 'json' }; // (place-street-acts.mjs)
import { QUEUE_AT, QUEUE_HEADING } from '../ice-cream-truck/site.mjs';
import { SALSA, TACO_CARTS } from '../mission/site.mjs';
import { ARSICAULT_LINE } from '../arguello/site.mjs';

// The coast's lawns are the photographed meadows of the ground (landscape/surfaces.json).
const meadow = (site, at) => coast.find((s) => s.id === site).areas.filter((a) => a.kind === 'meadow')[at].ring;
const COAST = { airfield: meadow('west', 0), 'east-beach': meadow('west', 1), roadside: meadow('west', 2), 'marina-east': meadow('marina', 2) };
export const VENUES = { ...venues, areas: { ...venues.areas, ...COAST } };
const toLocal = (lat, lon) => [(lon + 122.3937) * 88075.7734, -(lat - 37.7955) * 110992.5853];

// JFK Drive is car-free through the park east of the Music Concourse: the run club, the skaters
// and the swing class use it.
const JFK = [[-5533, 2725], [-5561, 2720], [-5659, 2705], [-5681, 2700], [-5749, 2688], [-5766, 2684], [-5840, 2669], [-5944, 2650]];
const panhandleAt = (u, v) => stripXZ(u, v);
const COURT = COURTS.find((c) => c.full);

/** The plan: venue, activity, hint [x, z], optional heading or a backdrop the group turns its back to. */
export const PLAN = [
  // Golden Gate Park: the Music Concourse (37.7706, -122.4676), on its walks, plazas and lawns
  { venue: 'concourse', activity: 'silent-disco', at: toWorld(0, 0) },
  { venue: 'concourse', activity: 'tourist-photo', at: toWorld(87.5, 0), backdrop: toWorld(100.5, 0) },
  { venue: 'concourse', activity: 'juggler', at: toWorld(24, -27) },
  { venue: 'concourse', activity: 'bubbles', at: toWorld(58, -27), heading: AXIS_ROTATION * -1 },
  // the bandshell stage and the benches in front of it
  { venue: 'stage', activity: 'band' },
  // park-fun: a crowd stands in the centre aisle in front of the stage, facing the band
  { venue: 'concourse', activity: 'stage-crowd', at: toWorld(-106, 0), backdrop: toWorld(-128, 0) },
  { venue: 'concourse', activity: 'bench-audience', benches: [[-114, 6.65], [-114, 9.4]] },
  { venue: 'concourse', activity: 'bench-audience', benches: [[-111.5, -7.1], [-111.5, -9.85]] },
  { venue: 'concourse', activity: 'bench-audience', benches: [[-104, 12.15], [-104, 14.9]] },
  { venue: 'concourse', activity: 'bench-audience', benches: [[-99, -12.6], [-99, -15.35]] },
  // the car-free park road (John F. Kennedy Drive)
  { venue: 'road', activity: 'skate-ring', at: [-6150, 2591], heading: 0.33 },
  { venue: 'road', activity: 'swing-class', at: [-6262, 2552], heading: 0.24 },
  { venue: 'road', activity: 'run-club', path: JFK },
  // the lawn in front of the Conservatory of Flowers (37.7722, -122.4603)
  { venue: 'conservatory', activity: 'picnic', at: [-5880, 2578] },
  { venue: 'conservatory', activity: 'tourist-photo', at: [-5826, 2578], backdrop: [-5852, 2540] },
  { venue: 'conservatory', activity: 'tai-chi', at: [-5942, 2612], heading: 0.3 },
  { venue: 'conservatory', activity: 'dog-circles', at: [-5786, 2612] },
  // park-fun: families and photographers in front of the Conservatory of Flowers, more picnics, a game of frisbee
  { venue: 'conservatory', activity: 'family-photo', at: [-5866, 2584], backdrop: [-5852, 2540] },
  { venue: 'conservatory', activity: 'picnic-family', at: [-5912, 2588] },
  { venue: 'conservatory', activity: 'picnic', at: [-5800, 2586] },
  { venue: 'conservatory', activity: 'frisbee', at: [-5870, 2632] },
  { venue: 'conservatory', activity: 'picnic-family', at: [-5958, 2640] },
  // the meadows east of them: Peacock Meadow, Hippie Hill and Robin Williams Meadow
  { venue: 'peacock', activity: 'duck-pitch', at: [-5630, 2652] },
  { venue: 'peacock', activity: 'standup', at: [-5612, 2678] },
  { venue: 'hippie', activity: 'drum-circle', at: [-5652, 2848] },
  { venue: 'hippie', activity: 'hula-hoops', at: [-5628, 2870] },
  { venue: 'robin', activity: 'frisbee', at: [-5650, 2932] },
  { venue: 'robin', activity: 'pyramid', at: [-5700, 2962] },
  { venue: 'robin', activity: 'kite', at: [-5622, 2985], heading: 0.6 },
  { venue: 'robin', activity: 'conga', at: [-5690, 2900] },
  { venue: 'robin', activity: 'picnic-family', at: [-5600, 2950] },
  { venue: 'hippie', activity: 'picnic', at: [-5680, 2820] },
  // the Panhandle
  { venue: 'panhandle', activity: 'basketball', court: true },
  { venue: 'panhandle', activity: 'picnic', at: panhandleAt(420, 52) },
  { venue: 'panhandle', activity: 'dog-circles', at: panhandleAt(250, 48) },
  { venue: 'panhandle', activity: 'phone-pacer', at: panhandleAt(560, 46) },
  { venue: 'panhandle', activity: 'standup', at: panhandleAt(905, 52) },
  { venue: 'panhandle', activity: 'bubbles', at: panhandleAt(700, 60) },
  { venue: 'panhandle', activity: 'hula-hoops', at: panhandleAt(1050, 50) },
  { venue: 'panhandle', activity: 'juggler', at: panhandleAt(140, 55) },
  // the Panhandle postcard (panhandle-fell): a picnic on the lawn past the path and a walker on the path
  { venue: 'panhandle', activity: 'picnic', at: [-4683, 2541] },
  { venue: 'panhandle', activity: 'phone-pacer', at: [-4655, 2542] },
  // park-fun: bikes on the Panhandle's shared path (the OSM cycleway west of Masonic Avenue)
  { venue: 'panhandle', activity: 'bike-ride', path: 'panhandle-cycleway' },
  // Alamo Square, the east lawn above the Painted Ladies (37.7763, -122.4338)
  // the postcard lawn: the east slope above Postcard Row, seen from the hilltop (postcard-day view)
  // spread through the frame, 42 to 105 m from the hilltop camera, nearest first
  { venue: 'alamo', activity: 'dog-circles', at: [-3538.7, 2162.4] },
  { venue: 'alamo', activity: 'lawn-sitters', at: [-3525.1, 2175.4], heading: Math.PI / 2 },
  { venue: 'alamo', activity: 'picnic', at: [-3525.2, 2150.9] },
  { venue: 'alamo', activity: 'row-photos', at: [-3510.8, 2162.4], heading: Math.PI / 2 },
  { venue: 'alamo', activity: 'tourist-photo', at: [-3500.5, 2149.5], heading: Math.PI / 2 },
  { venue: 'alamo', activity: 'picnic', at: [-3481.3, 2163.9] },
  { venue: 'alamo', activity: 'lawn-sitters', at: [-3483.5, 2130.4], heading: Math.PI / 2 },
  { venue: 'alamo', activity: 'kite', at: [-3600, 2080], heading: -1.3 },
  // park-fun: the west lawns of Alamo Square, away from the postcard slope
  { venue: 'alamo', activity: 'picnic-family', at: [-3628, 2098] },
  { venue: 'alamo', activity: 'picnic', at: [-3664, 2122] },
  // park-polish: the queue at the ice cream truck on Hayes Street, on the park sidewalk (waterfront/ice-cream-truck/)
  { venue: 'street', activity: 'icecream-queue', fixed: true, at: QUEUE_AT, heading: QUEUE_HEADING },
  // arguello: the line out the door of Arsicault Bakery, 397 Arguello Blvd at Clement (waterfront/arguello/site.mjs)
  { venue: 'street', activity: 'bakery-queue', fixed: true, at: ARSICAULT_LINE.at, heading: ARSICAULT_LINE.heading, lift: ARSICAULT_LINE.lift },
  // Marina Green, east of the lawn the Marina visitors already use
  { venue: 'marina', activity: 'standup', at: [-4100, -1215] },
  { venue: 'marina', activity: 'frisbee', at: [-4020, -1231] },
  { venue: 'marina', activity: 'tai-chi', at: [-3935, -1243], heading: 0.15 },
  { venue: 'marina', activity: 'pyramid', at: [-3860, -1252] },
  { venue: 'marina', activity: 'hula-hoops', at: [-4155, -1208] },
  // park-fun: picnics, a family with bikes and dogs on the Marina Green lawn
  { venue: 'marina', activity: 'picnic-family', at: [-4060, -1222] },
  { venue: 'marina', activity: 'picnic', at: [-3980, -1240] },
  { venue: 'marina', activity: 'dog-circles', at: [-3900, -1262] },
  { venue: 'marina', activity: 'picnic', at: [-4200, -1215] },
  { venue: 'marina', activity: 'family-photo', at: [-3810, -1258], backdrop: [-7380, -1698] }, // the family has its back to the Golden Gate Bridge
  // The drive from the Marina to Fort Point. `route` groups are left out in low quality mode: phones have no memory
  // left on this drive, and these groups would load the park people there.
  // The start: the plaza across The Embarcadero from the Ferry Building (its clock tower stands at 0, 0)
  { venue: 'plaza', activity: 'tourist-photo', at: [-116, 14], backdrop: [0, 0], fixed: true, route: true },
  { venue: 'plaza', activity: 'juggler', at: [-124, -8], fixed: true, route: true },
  { venue: 'plaza', activity: 'standup', at: [-112, 32], fixed: true, route: true },
  { venue: 'plaza', activity: 'phone-pacer', at: [-132, 24], fixed: true, route: true },
  // The drop at Fort Point: the open yard in front of the fort
  { venue: 'fort', activity: 'tourist-photo', at: [-7319, -1646], backdrop: [-7380, -1698], fixed: true, route: true },
  { venue: 'fort', activity: 'phone-pacer', at: [-7333, -1645], fixed: true, route: true },
  // The first pickup, on the lawn by Marina Boulevard
  { venue: 'marina-east', activity: 'lawn-sitters', at: [-3640, -1190], heading: 0, route: true },
  { venue: 'marina-east', activity: 'family-photo', at: [-3625, -1172], backdrop: [-7380, -1698], route: true },
  { venue: 'marina-east', activity: 'dog-circles', at: [-3652, -1202], route: true },
  { venue: 'marina-east', activity: 'picnic', at: [-3612, -1190], route: true },
  // Crissy Field: East Beach, the grass beside Mason Street and the old airfield
  { venue: 'east-beach', activity: 'picnic-family', at: [-5265, -1056], route: true },
  { venue: 'east-beach', activity: 'tourist-photo', at: [-5240, -1050], backdrop: [-7380, -1698], route: true },
  { venue: 'east-beach', activity: 'dog-circles', at: [-5290, -1060], route: true },
  { venue: 'roadside', activity: 'phone-pacer', at: [-5420, -965], route: true },
  { venue: 'roadside', activity: 'picnic', at: [-5520, -952], route: true },
  { venue: 'roadside', activity: 'lawn-sitters', at: [-5650, -928], heading: 0, route: true },
  { venue: 'airfield', activity: 'frisbee', at: [-5900, -880], route: true },
  { venue: 'airfield', activity: 'kite', at: [-5950, -925], heading: -1.2, route: true },
  { venue: 'airfield', activity: 'picnic', at: [-5985, -865], route: true },
  { venue: 'airfield', activity: 'dog-circles', at: [-6040, -880], route: true },
  { venue: 'airfield', activity: 'tai-chi', at: [-6100, -900], heading: -0.6, route: true },
  { venue: 'airfield', activity: 'picnic-family', at: [-6160, -885], route: true },
  { venue: 'airfield', activity: 'kite', at: [-6240, -940], heading: -1.2, route: true },
  { venue: 'airfield', activity: 'hula-hoops', at: [-6300, -905], route: true },
  { venue: 'airfield', activity: 'family-photo', at: [-6400, -930], backdrop: [-7380, -1698], route: true },
  // The acts beside the sidewalks of the whole drive (street-acts.mjs): only near ones are live, see `liveM`
  ...streetActs.map(({ activity, x, z, heading }) => ({ venue: 'street', activity, at: [x, z], heading, fixed: true, route: true, act: true, liveM: 190 })),
  // John F. Kennedy Drive has no cars east of the Music Concourse: people walk, skate and ride on it (not on phones: `route`)
  { venue: 'road', activity: 'park-road', path: [[-5440, 2729], [-5480, 2732], [-5533, 2725], [-5561, 2720], [-5659, 2705], [-5681, 2700], [-5749, 2688], [-5762, 2685]], route: true },
  { venue: 'road', activity: 'park-road', path: [[-5780, 2681], [-5840, 2669], [-5944, 2650], [-6020, 2633], [-6107, 2606], [-6128, 2599]], route: true },
  { venue: 'road', activity: 'park-road', path: [[-6290, 2549], [-6321, 2542], [-6361, 2541], [-6417, 2544], [-6435, 2546], [-6545, 2550]], route: true },
  // Small groups on the sidewalks of the main streets all over the city (town-acts.mjs; not on phones)
  ...townActs.map(({ activity, x, z, heading }) => ({ venue: 'street', activity, at: [x, z], heading, fixed: true, route: true, act: true, town: true, liveM: 150 })),
  // People who fool around, all over the city and along the drive (silly.mjs; not on phones)
  ...sillyActs.map(([kind, x, z, heading]) => ({ venue: 'street', activity: [...SILLY_RUNS, ...SILLY_SPOTS][kind], at: [x, z], heading, fixed: true, route: true, act: true, town: true, silly: true, liveM: 140 })),
  // The Mission (issue #725, waterfront/mission/site.mjs): salsa on the BART plazas and taco carts on the sidewalks.
  // Placed exactly, like the ice cream queue; appended last so the groups above keep their seeds.
  ...SALSA.map((p) => ({ venue: 'street', activity: 'salsa', fixed: true, at: p.at, heading: p.heading })),
  ...TACO_CARTS.map((p) => ({ venue: 'street', activity: 'taco-cart', fixed: true, at: p.at, heading: p.heading })),
  // Haight-Ashbury (issue #735, waterfront/haight-street): hand drummers on the north sidewalk of Haight Street,
  // 2.4 m out from the shopfronts, in front of Love on Haight at Masonic and of San Francisco Mercantile near Cole.
  // Appended last so the groups above keep their seeds.
  { venue: 'street', activity: 'sidewalk-drummers', fixed: true, at: [-4574.6, 2802.5], heading: 2.982 },
  { venue: 'street', activity: 'sidewalk-drummers', fixed: true, at: [-4965.2, 2866], heading: 2.982 },
];

export const CONCOURSE = toLocal(37.7706, -122.4676);

function ringDistance(x, z, ring) { return insidePolygon(x, z, ring) ? 0 : polylineDistance(x, z, [...ring, ring[0]]); }
function curbClearance(x, z) {
  let best = Infinity;
  for (const r of venues.roads) best = Math.min(best, polylineDistance(x, z, r.points) - r.half - r.walk);
  return best;
}
let trees = null;
const panhandleTrees = () => (trees ??= plantTrees());

// Obstacles as circles [x, z, r]: tree trunks and crowns that reach the ground, benches, fountain basins, lamp posts.
let concourse = null, alamo = null;
export function concourseObstacles() {
  if (concourse) return concourse;
  const trees = concourseTrees().map(([x, z]) => [x, z, 0.5, 'tree']);
  const benches = [];
  for (const [x, z, yaw] of benchRows()) for (const a of [-0.8, 0, 0.8]) benches.push([x + a * Math.cos(yaw), z - a * Math.sin(yaw), 0.5, 'bench']);
  const fountains = FOUNTAINS.map(([u, , , basin]) => { const [x, z] = toWorld(u, 0); return [x, z, basin + 0.4, 'fountain']; });
  const lamps = concourseLamps().map(([x, z]) => [x, z, 0.3, 'lamp']);
  return (concourse = { trees, benches, fountains, lamps, all: [...trees, ...benches, ...fountains, ...lamps] });
}
export function alamoObstacles() {
  if (alamo) return alamo;
  const trees = alamoTrees().map((t) => [t.x, t.z, Math.max(1.0, t.crown * 0.35), 'tree']);
  return (alamo = { trees, ring: alamoRing(), all: trees });
}
/** Why a person (radius r) at (x, z) in this venue would stand inside something ('' when clear). */
export function obstacleProblem(venue, x, z, r = 0.35, { benches = true } = {}) {
  if (venue === 'concourse') {
    const o = concourseObstacles();
    for (const [ox, oz, or, kind] of o.all) if ((benches || kind !== 'bench') && Math.hypot(x - ox, z - oz) < or + r) return kind;
  } else if (venue === 'alamo') {
    const o = alamoObstacles();
    for (const [ox, oz, or] of o.trees) if (Math.hypot(x - ox, z - oz) < or + r) return 'tree';
    if (alamoFeature(x, z, r + 0.6)) return 'playground fence, restroom, tennis court or flower bed';
    // edge walls and the steps in their gaps stand on the park ring; the grand stair climbs from the Steiner and Fulton corner
    if (polylineDistance(x, z, [...o.ring, o.ring[0]]) < r + 4.5) return 'edge wall or stair';
    if (Math.hypot(x - o.ring[0][0], z - o.ring[0][1]) < r + 19) return 'the grand stair';
  } else if (venue === 'panhandle') {
    for (const t of panhandleTrees()) if (Math.hypot(t[0] - x, t[1] - z) < r + 0.9) return 'tree';
  }
  return '';
}
/** The concourse benches nearest to (u, v) targets: [x, z, yaw] each. */
export function pickBenches(targets) {
  const rows = benchRows();
  return targets.map(([u, v]) => rows.reduce((best, b) => { const [bu, bv] = toConcourse(b[0], b[1]); const d = Math.hypot(bu - u, bv - v); return d < best.d ? { d, b } : best; }, { d: Infinity }).b);
}
/** The bandshell stage (the Spreckels Temple of Music landmark): a first guess on the axis, refined by the renderer. */
export const BANDSHELL = (() => { const lat = 37.76984662, lon = -122.468610611, heading = 48.16 * Math.PI / 180; const [x, z] = toLocal(lat, lon); return { x, z, heading }; })();
/** Live group cap and skinned near bodies: halved in low quality mode (?quality=low). */
export function liveCaps(low = false) { return low ? { groups: 10, near: 5 } : { groups: 20, near: 14 }; }
/**
 * The stage of the bandshell model (public/models/spreckels-temple-of-music.glb, mesh temple_stage_boards: a quad
 * from x -7.4 to 7.4 and z -11.49 (front) to 3.14 in the model frame, 1.316 m over the model origin). The act stands
 * 3.2 m behind the front edge, on the stage's centre line.
 */
export const STAGE = Object.freeze({ halfWidth: 7.4, front: -11.494, back: 3.142, top: 1.316, act: -8.3 });
export const POSTCARD_VIEW = Object.freeze({ eye: [-3575, 81.5, 2185], target: [-3448, 76.5, 2136], fov: 31, aspect: 1120 / 660 });

/** Why a circle of radius r at (x, z) is not a valid spot for a group in this venue ('' when valid). */
export function spotProblem(venue, x, z, r, spec = {}) {
  if (venue === 'panhandle') {
    if (!inPanhandle(x, z, r * 0.8)) return 'outside the Panhandle lawn';
    if (panhandleTrees().some((t) => Math.hypot(t[0] - x, t[1] - z) < r * 0.85 + 0.6)) return 'tree trunk';
    if (pathClearance(x, z) < r * 0.4) return 'on a path';
    if (ringDistance(x, z, PANHANDLE.playgrounds[0].ring) < r + 1) return 'playground';
    for (const c of COURTS) if (ringDistance(x, z, c.ring) < r + 1) return 'court';
    return '';
  }
  if (venue === 'road') {
    const road = venues.roads.find((q) => q.name === 'John F Kennedy Dr' && polylineDistance(x, z, q.points) < q.half);
    if (!road) return 'not on the park road';
  } else {
    const area = VENUES.areas[venue];
    if (!area || !insidePolygon(x, z, area)) return 'outside the venue';
    // the circle may reach to the venue's edge, not far beyond it
    const edge = polylineDistance(x, z, [...area, area[0]]);
    if (edge < r * 0.6) return 'too near the venue edge';
    if (curbClearance(x, z) < r * 0.7) return 'road';
  }
  if (venue === 'concourse' || venue === 'alamo') {
    const why = obstacleProblem(venue, x, z, r * 0.8, { benches: !spec.benches });
    if (why) return why;
  }
  for (const b of venues.blocks) {
    // the Music Concourse is drawn from ggp-concourse's layout (checked above), not from the older OSM fountains
    if (venue === 'concourse') break;
    if (spec.court && b.kind === 'pitch') continue;
    if (ringDistance(x, z, b.ring) < r + (b.kind === 'building' ? 2 : 0.8)) return b.kind + (b.name ? ' ' + b.name : '');
  }
  return '';
}

/** The park-side OSM cycleway west of Masonic. The two crossing ways belong to through traffic. */
const CYCLEWAY_IDS = [133856324, 529793463];
function namedPath(name) {
  if (name !== 'panhandle-cycleway') throw new Error('unknown path ' + name);
  const pts = [];
  for (const id of CYCLEWAY_IDS) for (const q of PANHANDLE.paths.find((w) => w.id === id).points) if (!pts.length || Math.hypot(pts.at(-1)[0] - q[0], pts.at(-1)[1] - q[1]) > 0.05) pts.push(q);
  // Riders reverse at each end. Allow the whole group to turn on the park side of the sidewalk.
  const canTurn = ([x, z]) => inPanhandle(x, z, ACTIVITIES['bike-ride'].radius);
  const first = pts.findIndex(canTurn), last = pts.findLastIndex(canTurn);
  if (first < 0 || last <= first) throw new Error('Panhandle cycleway has no park-side turnaround');
  return pts.slice(first, last + 1);
}
/** Resolve the plan into groups: { id, venue, activity, seed, x, z, heading, radius, path?, length? }. */
export function placeGroups(plan = PLAN, { low = false } = {}) {
  const groups = [];
  plan.forEach((p, id) => {
    if (low && p.route) return;
    const spec = ACTIVITIES[p.activity];
    const seed = hash32('park-life', id, p.activity, p.venue);
    let g;
    if (p.benches) {
      const list = pickBenches(p.benches);
      const mx = list.reduce((a, b) => a + b[0], 0) / list.length, mz = list.reduce((a, b) => a + b[1], 0) / list.length;
      const seats = [];
      for (const [bx, bz, yaw] of list) for (const a of [-0.66, 0, 0.66]) {
        // the seat centre, 4 cm in front of the bench origin; the sitter faces the bench front (-z of the model)
        const lz = -0.02;
        const sx = bx + a * Math.cos(yaw) + lz * Math.sin(yaw), sz = bz - a * Math.sin(yaw) + lz * Math.cos(yaw);
        // a seat beside a tree trunk or a lamp post is left empty
        if (!obstacleProblem('concourse', sx, sz, 0.3, { benches: false })) seats.push([sx - mx, sz - mz, -yaw]);
      }
      const [sx, sz] = toWorld(-128, 0);
      g = { x: mx, z: mz, heading: 0, seats, look: [sx - mx, sz - mz], benchList: list };
    } else if (p.venue === 'stage') {
      // model frame to world: x' = x cos h - z sin h, z' = x sin h + z cos h; the act at model (0, STAGE.act)
      const { x, z, heading } = BANDSHELL;
      g = { x: x - STAGE.act * Math.sin(heading), z: z + STAGE.act * Math.cos(heading), heading: heading + Math.PI, stage: true };
    } else if (p.fixed) {
      // placed exactly (the ice cream queue stands on a sidewalk, outside every lawn venue)
      const away = p.backdrop && Math.atan2(p.backdrop[0] - p.at[0], -(p.backdrop[1] - p.at[1]));
      g = { x: p.at[0], z: p.at[1], heading: p.heading ?? away ?? (hash32(seed, 9) % 628) / 100, fixed: true, ...(p.lift != null ? { lift: p.lift } : {}) };
    } else if (p.court) {
      g = { x: COURT.x, z: COURT.z, heading: COURT.heading, length: COURT.length, width: COURT.width };
    } else if (p.path) {
      if (typeof p.path === 'string') p = { ...p, path: namedPath(p.path) };
      const mx = p.path.reduce((s, q) => s + q[0], 0) / p.path.length, mz = p.path.reduce((s, q) => s + q[1], 0) / p.path.length;
      g = { x: mx, z: mz, heading: 0, path: p.path.map(([x, z]) => [x - mx, z - mz]) };
    } else {
      const [hx, hz] = p.at;
      let found = null;
      for (let k = 0; k < 600 && !found; k++) {
        const a = k * 2.39996, rr = Math.sqrt(k) * 1.3;
        const x = hx + Math.cos(a) * rr, z = hz + Math.sin(a) * rr;
        if (spotProblem(p.venue, x, z, spec.radius, spec)) continue;
        if (groups.some((o) => !o.path && Math.hypot(o.x - x, o.z - z) < o.radius + spec.radius + 1.5)) continue;
        found = [x, z];
      }
      if (!found) return; // no room: the group is left out (the spec reports it)
      const heading = p.heading ?? (p.backdrop ? Math.atan2(p.backdrop[0] - found[0], -(p.backdrop[1] - found[1])) : ((hash32(seed, 9) % 628) / 100));
      g = { x: Math.round(found[0] * 100) / 100, z: Math.round(found[1] * 100) / 100, heading };
    }
    groups.push({ id, venue: p.venue, ...(p.act && { act: true }), ...(p.town && { town: true }), ...(p.silly && { silly: true }), ...(p.liveM && { liveM: p.liveM }), activity: p.activity, seed, radius: spec.radius, ...g });
  });
  return groups;
}
