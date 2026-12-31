// The people who walk the side streets' pavements and the Ferry Building's market hall, as the web
// game makes them (main.js `neighborhoodWalkers`: promenade/neighborhood-walks.mjs over the side
// streets' kerb stream), and what they step round (the café patios and bike-share docks the page's
// layers place): what the people record keeps of them for the drive (export-people.mjs), and the
// game's own layers built in Node for the tests that hold the core's to them.
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { localRoutes } from '../../waterfront/promenade/neighborhood-walks.mjs';
import { MAIN_STREETS } from '../../waterfront/promenade/main-streets.mjs';
import { createFerryShoppers } from '../../waterfront/promenade/ferry-shoppers.mjs';
import { ferryTransform } from '../../waterfront/south-waterfront/plan.mjs';
import { center } from '../../waterfront/south-waterfront/ferry-hall-plan.mjs';
import { PATIO_PLAN } from '../../waterfront/patio-plan.mjs';
import { STATION_LENGTH_M, BIKE_SHARE_RULES, STATION_FILES } from '../../waterfront/bike-share-placements.mjs';
import { circleBlocked } from '../../src/sim/world.ts';
import { CHUNK_M, NEIGHBORHOOD_DEFAULTS } from '../../waterfront/neighborhood-curbs.mjs';
import { BIKE_PLAN_M, walkerChunk } from '../core/walkers.mjs';
import { withoutPage, followed } from './game-crowd.mjs';

const root = new URL('../../', import.meta.url);
const publicDir = new URL('public/', root);

/** main.js's lines that make, step, reset and ask the walkers, and make and update their fixtures' layers. */
export const WALKER_MAIN_LINES = [
  'const neighborhoodWalkers = promenade && createNeighborhoodWalkers(curbs.stream, world, {',
  'apronHeight: forecourt.height,',
  'fixtures: () => [...(bikeShare?.footprints() ?? []), ...(patio?.footprints() ?? [])],',
  "main: low || params.get('busy') === '0' ? null : new Set(roads.edges.filter(e => MAIN_STREETS.has(e.name)).map(e => e.id)),",
  'const residents=neighborhoodWalkers?.step(walking.player ?? car,car,walking.player,DT) ?? [];',
  'guests=(crossings?.people ?? []).concat(transitPeople,trailLife.fliers,lagoonVisitors,shopVisitors,residents,walkOffs.people(),missions()?.people?.() ?? []);',
  'neighborhoodWalkers?.reset();',
  '...(neighborhoodWalkers?.nearby(point) ?? []).filter(notRobot),',
  "const bikeShare = params.get('bikeshare') === '0' ? null : createBikeShareLayer(scene, {",
  'routeSegments: routeCurbs.segments, stream: curbs.stream, assetRoot: CITY_ASSET_ROOT, shadows: !low,',
  "const patio = params.get('patio') === '0' ? null : createPatioLayer(scene, { knocks, sidewalk: (x, z) => curbTop(x, z) ?? curbs.stream.stoneTop(x, z), blocked: (x, z, r) => circleBlocked(world, x, z, r),",
  'bikeShare?.update(camera.position);',
  'patio?.update(camera.position);',
];
/** The patio layer's lines that make its plan (patio-layer.js), as gamePatioPlan makes it. */
export const PATIO_PLAN_LINES = [
  "import PLAN from './patio-plan.json';",
  "fetch(base.href + 'patio.json').then((r) => (r.ok ? r.json() : null)).then((doc) => {",
  'kit = doc;', 'plan = PLAN;',
];
/** The bike-share layer's lines that read its stations and lengths (bike-share-layer.js), as gameBikeShare reads them. */
export const BIKE_SHARE_LINES = [
  "fetch(new URL('stations.json', base)).then((r) => (r.ok ? r.json() : { stations: [] })).catch(() => ({ stations: [] }))",
  '.then((doc) => { stations = doc.stations ?? []; planKey = \'\';',
  "if (m) lengths = { 8: m['bike-station-08']?.lengthM ?? 7.52, 12: m['bike-station-12']?.lengthM ?? 10.72, 19: m['bike-station-19']?.lengthM ?? 16.32 };",
];

/**
 * How far off the course's line a chunk of side-street kerbs can be up: the drive puts the cab back
 * once it is 0.7 of the slice's `buffer` off the line (drive-core.mjs step), and the stream keeps a
 * chunk up within its unload radius of the cab (neighborhood-curbs.mjs NEIGHBORHOOD_DEFAULTS.unloadM).
 */
/**
 * main.js's `main` for the walkers: the main streets' edges (main-streets.mjs, by their names in roads.json), where up to
 * four more walk a chunk (neighborhood-walks.mjs localRoutes); the headset's quality is not low, nor are its sidewalks quiet.
 */
export const mainStreetEdges = (roads) => new Set(roads.edges.filter((e) => MAIN_STREETS.has(e.name)).map((e) => e.id));

export const walkerReach = (buffer) => Math.ceil(buffer * 0.7 + NEIGHBORHOOD_DEFAULTS.unloadM + 10);

/**
 * How far along its street's strips a dock's run is followed (an edge is a block or a few; the
 * longest along the course are shorter), how far round a patio's probes the chunks must be the
 * game's (a kerb strip reaches CURB_REACH_M out of its chunk, the stone top's cell is 4 m), and how
 * near a walk passes a patio or dock it may step round: a walker keeps those within 7 m of them
 * (neighborhood-walks.mjs), and a dock's row lies within its snap and half its length of the station.
 */
export const STREET_REACH_M = 400;
export const PATIO_PROBE_REACH_M = 20;
export const FIXTURE_REACH_M = Object.freeze({ dock: 7 * Math.SQRT2 + BIKE_SHARE_RULES.snapM + 19 / 2 + 1.1 + 2, patio: 7 * Math.SQRT2 + 4 + 1.2 + 1 });

/**
 * The patio layer's plan: patio-layer.js draws the game's patio-plan.json (patio-plan.mjs made it ahead: the game's
 * planPatios on storefronts.json, with the Hillstone terrace's tables). `loaded` is kept for the callers' shape.
 */
export async function gamePatioPlan(loaded) {
  followed('waterfront/patio-layer.js', PATIO_PLAN_LINES);
  return JSON.parse(readFileSync(PATIO_PLAN, 'utf8'));
}

/** The bike-share layer's stations and dock rows' lengths (bike-share-layer.js, from stations.json and bike-share.json). */
export function gameBikeShare() {
  followed('waterfront/bike-share-layer.js', BIKE_SHARE_LINES);
  const doc = JSON.parse(readFileSync(new URL('models/bike-share/stations.json', publicDir), 'utf8'));
  const m = JSON.parse(readFileSync(new URL('models/bike-share/bike-share.json', publicDir), 'utf8'))?.stations;
  const lengths = m ? { 8: m['bike-station-08']?.lengthM ?? 7.52, 12: m['bike-station-12']?.lengthM ?? 10.72, 19: m['bike-station-19']?.lengthM ?? 16.32 } : { ...STATION_LENGTH_M };
  return { stations: doc.stations ?? [], lengths };
}

/** bike-share-layer.js's lines that find a station's bikes in its close-up model and name its dock row's node. */
export const BIKE_MODEL_LINES = [
  "if (!lod) entry.bikes = entry[key].children.flatMap(function find(o) { return /^bike_\\d+$/.test(o.name) ? [o] : o.children.flatMap(find); });",
  "template(entry.plan.file + (lod ? '_lod1.glb' : '.glb')).then((src) => {",
  "show(entry.lod0.getObjectByName(entry.plan.file + '_base'), entry.row);",
];

/**
 * The close-up station models' nodes a car moves (bike-share-layer.js: the bikes, found by their names in the model as `find`
 * finds them, depth first, and the dock row's `<file>_base`), with every node above them: { [file]: [{ name, parent (index or
 * -1), t, r, s }] }, as three's GLTFLoader makes the nodes of the model's scene (position, quaternion and scale from the node's
 * translation, rotation and scale). Read from the GLB's own scene graph; the meshes are not needed.
 */
export function bikeStationModels() {
  followed('waterfront/bike-share-layer.js', BIKE_MODEL_LINES);
  const out = {};
  for (const file of Object.values(STATION_FILES)) {
    const b = readFileSync(new URL(`models/bike-share/${file}.glb`, publicDir));
    const doc = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString('utf8'));
    const nodes = [], wanted = (n) => /^bike_\d+$/.test(n.name) || n.name === file + '_base';
    // (depth first, as find walks the clone: a node is kept when it, or one below it, is wanted; nothing below a bike)
    const walk = (i, parent) => {
      const n = doc.nodes[i], at = nodes.length;
      nodes.push({ name: n.name ?? '', parent, t: n.translation ?? [0, 0, 0], r: n.rotation ?? [0, 0, 0, 1], s: n.scale ?? [1, 1, 1] });
      if (wanted(n)) return true;
      let any = false;
      for (const c of n.children ?? []) any = walk(c, at) || any;
      if (!any) nodes.length = at;
      return any;
    };
    for (const r of doc.scenes[doc.scene ?? 0].nodes) walk(r, -1);
    if (!nodes.some((n) => n.name === file + '_base') || !nodes.some((n) => /^bike_\d+$/.test(n.name))) throw Error(`bike share: ${file}.glb has no ${file}_base or no bike_<n>`);
    if (doc.nodes.some((n) => n.matrix)) throw Error(`bike share: ${file}.glb gives a node as a matrix`);
    out[file] = nodes;
  }
  return out;
}

/** The market hall's people (ferry-shoppers.mjs): each one's id and role, all of them at once. */
export function marketPeople(world) {
  const shoppers = createFerryShoppers(world, null);
  const ferry = ferryTransform();
  // (from the middle of the nave every one of them is in sight; none is in anyone's way)
  const [x, z] = ferry.toWorld(0, center);
  const seen = [];
  shoppers.step({ x, z }, null, () => false, 1 / 60, seen);
  return seen.map((p) => ({ id: p.id, role: p.role }));
}

const boxAway = (points, cx, cz) => {
  let best = Infinity;
  const x0 = cx * CHUNK_M, z0 = cz * CHUNK_M, x1 = x0 + CHUNK_M, z1 = z0 + CHUNK_M;
  for (const [x, z] of points) best = Math.min(best, Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(z0 - z, 0, z - z1)));
  return best;
};
/** A walk as the game lays it out, every number of it. */
const walkText = (walk) => JSON.stringify([walk.id, walk.segments, walk.path]);

/**
 * The walkers' part of the people record: the chunks of side-street kerbs whose walks the slice
 * gives as the game gives them on its whole city (localRoutes over the slice's stream and world,
 * and over the game's), among every chunk with kerbs within `reach` of the course's line `points`;
 * what they step round, of the page's patios and docks those the slice places as the page does;
 * and who walks there: each walker's id and role, for their looks. `game`: the game's stream of
 * side-street kerbs on the whole city; `mine`: the slice's, with `sliceWorld`. Throws where a chunk
 * has kerbs on the one but none on the other within the slice's buffer (the stream plans one chunk
 * a tick: such a chunk would move another's walkers by a tick).
 *
 * A dock is planned (planBikeStations) on the run of kerb strips nearest it within its snap, as far
 * as that street's strips run, away from a median: it is placed as the page places it where every
 * chunk under the strips of the streets within reach of it, and round them, has the game's strips.
 * A patio is placed where its probes find the game's stone (every chunk round them the game's)
 * and its row the game's walls. A walk that passes within reach of a patio or dock the slice
 * cannot place so is left out with its chunk, so that no walker handed on steps round other things.
 */
export async function walkersRecord({ loaded, buffer, points, game, mine, sliceWorld }) {
  followed('waterfront/main.js', WALKER_MAIN_LINES);
  const reach = walkerReach(buffer);
  const xs = points.map((p) => p[0]), zs = points.map((p) => p[1]);
  // (a chunk's strips on the slice are the game's)
  const same = new Map();
  const chunkSame = (cx, cz) => {
    const key = cx + ',' + cz;
    if (!same.has(key)) same.set(key, JSON.stringify(game.inspectChunk(cx, cz).segments) === JSON.stringify(mine.inspectChunk(cx, cz).segments));
    return same.get(key);
  };
  const chunksRound = (x, z, r, each) => {
    for (let cx = Math.floor((x - r) / CHUNK_M); cx <= Math.floor((x + r) / CHUNK_M); cx++)
      for (let cz = Math.floor((z - r) / CHUNK_M); cz <= Math.floor((z + r) / CHUNK_M); cz++) if (each(cx, cz) === false) return false;
    return true;
  };
  const sameRound = (x, z, r) => chunksRound(x, z, r, chunkSame);
  const gameStrips = (x, z, r) => {
    const out = [];
    chunksRound(x, z, r, (cx, cz) => { out.push(...game.inspectChunk(cx, cz).segments); });
    return out;
  };
  // What the walkers step round: the docks and patios the slice places as the page does.
  const bike = gameBikeShare();
  const near = (x, z, m) => points.some(([px, pz]) => (px - x) ** 2 + (pz - z) ** 2 < m * m);
  const stationReach = buffer * 0.7 + BIKE_PLAN_M + 10;
  const { snapM, medianM } = BIKE_SHARE_RULES;
  const stationHeld = (st) => {
    if (!sameRound(st.x, st.z, snapM + 2)) return false;
    // (every strip of the streets it can snap to, with the chunks round each for its medians)
    const edges = new Set(gameStrips(st.x, st.z, snapM + 8).filter((g) => Math.hypot((g.a.x + g.b.x) / 2 - st.x, (g.a.z + g.b.z) / 2 - st.z) < snapM + 8).map((g) => g.edge));
    return gameStrips(st.x, st.z, STREET_REACH_M).filter((g) => edges.has(g.edge))
      .every((g) => sameRound(g.a.x, g.a.z, medianM + 4) && sameRound(g.b.x, g.b.z, medianM + 4));
  };
  const reachable = bike.stations.filter((st) => near(st.x, st.z, stationReach));
  const stations = reachable.filter(stationHeld), stationsApart = reachable.filter((st) => !stationHeld(st));
  const plan = await gamePatioPlan(loaded);
  const wallsSame = (p) => {
    const tx = Math.cos(-p.yaw), tz = Math.sin(-p.yaw);
    for (let i = -12; i <= 12; i++) {
      const x = p.x + tx * (i * p.width) / 24, z = p.z + tz * (i * p.width) / 24;
      if (circleBlocked(loaded.world, x, z, 0.15) !== circleBlocked(sliceWorld, x, z, 0.15)) return false;
    }
    return true;
  };
  const patioHeld = (p) => (p.probes ?? [p.level ?? p]).every((q) => sameRound(q.x, q.z, PATIO_PROBE_REACH_M)) && wallsSame(p);
  const patios = plan.filter(patioHeld), patiosApart = plan.filter((p) => !patioHeld(p));
  const passes = (walk, x, z, r) => walk.path.xs.some((px, i) => (px - x) ** 2 + (walk.path.zs[i] - z) ** 2 < r * r);
  const besideApart = (walk) => stationsApart.some((st) => passes(walk, st.x, st.z, FIXTURE_REACH_M.dock)) || patiosApart.some((p) => passes(walk, p.x, p.z, FIXTURE_REACH_M.patio));

  const main = mainStreetEdges(loaded.roads), mainSeen = new Set();
  const chunks = [], walkers = [];
  let examined = 0, walks = 0, unlike = 0, emptyApart = 0, beside = 0;
  for (let cx = Math.floor((Math.min(...xs) - reach) / CHUNK_M); cx <= Math.floor((Math.max(...xs) + reach) / CHUNK_M); cx++)
    for (let cz = Math.floor((Math.min(...zs) - reach) / CHUNK_M); cz <= Math.floor((Math.max(...zs) + reach) / CHUNK_M); cz++) {
      const away = boxAway(points, cx, cz);
      if (away > reach) continue;
      const theirs = game.inspectChunk(cx, cz), ours = mine.inspectChunk(cx, cz);
      if (!theirs.segments.length !== !ours.segments.length) {
        if (away <= buffer) throw Error(`walkers: chunk ${cx},${cz} (${Math.round(away)} m off the course) has kerbs in ${theirs.segments.length ? 'the game' : 'the slice'} only`);
        emptyApart++;
      }
      if (!theirs.segments.length) continue;
      examined++;
      for (const s of theirs.segments) if (main.has(s.edge)) mainSeen.add(s.edge);
      const a = localRoutes(theirs, loaded.world, main), b = localRoutes(ours, sliceWorld, main);
      if (a.length !== b.length || a.some((w, i) => walkText(w) !== walkText(b[i]))) { unlike++; continue; }
      if (!a.length) continue;
      if (a.some(besideApart)) { beside++; continue; }
      chunks.push(theirs.key);
      walks += a.length;
      for (const w of a) {
        if (walkerChunk(w.id) !== theirs.key) throw Error(`walkers: ${w.id} is not of chunk ${theirs.key} (neighborhood-walks.mjs numbers them otherwise now)`);
        walkers.push({ id: w.id, role: 'neighborhood resident' });
      }
    }
  const market = marketPeople(loaded.world);
  return {
    record: {
      source: 'waterfront/promenade/neighborhood-walks.mjs',
      reach,
      chunks,
      // (the main streets' edges among the chunks' kerbs: main.js's `main`, as far as these chunks go)
      main: [...mainSeen].sort((p, q) => (p < q ? -1 : p > q ? 1 : 0)),
      patios,
      bike: { stations, lengths: bike.lengths, reach: Math.ceil(stationReach), models: bikeStationModels() },
      checked: { chunks: examined, kept: chunks.length, walks, unlike, emptyApart, besideApart: beside, market: market.length,
        stations: reachable.length, stationsApart: stationsApart.length, patios: plan.length, patiosApart: patiosApart.length },
    },
    // (who walks there, for the looks: the side streets' walkers of the chunks kept, then the market's)
    people: [...walkers, ...market],
  };
}

let jsonHooked = false;
/**
 * The page imports JSON as its bundler does, with no attribute (patio-layer.js `import PLAN from './patio-plan.json';`),
 * which Node refuses: here such a file loads as a module whose default is its value. Once a process.
 */
export function jsonAsBundled() {
  if (jsonHooked) return;
  jsonHooked = true;
  registerHooks({
    load(url, context, next) {
      if (url.startsWith('file:') && url.endsWith('.json') && !context.importAttributes?.type) {
        return { format: 'module', source: 'export default ' + readFileSync(new URL(url), 'utf8') + ';', shortCircuit: true };
      }
      return next(url, context);
    },
  });
}

/**
 * The page's own café patio and bike-share layers (patio-layer.js, bike-share-layer.js), built in
 * Node with no page: their files read from public/, their models never loaded (nothing they place
 * waits for one). `stream`: the side streets' kerbs; `routeSegments`; `sidewalk(x, z)` and
 * `blocked(x, z, r)` as main.js gives them; `knocks` (the patio layer's: add, moving, pose; null for
 * none). Returns { bikeShare, patio } once both have their plans.
 */
export async function gameFixtureLayers(loaded, { stream, routeSegments, sidewalk, blocked, knocks = null }) {
  jsonAsBundled();
  // (the page's own files, read from public/; the process keeps this fetch and location, and
  // drops the layers' word that a model did not load, as they ask for their models later)
  globalThis.location ??= { href: publicDir.href };
  if (!globalThis.fetch?.fromPublic) {
    globalThis.fetch = Object.assign(async (url) => {
      const at = new URL(String(url), publicDir.href);
      if (at.protocol !== 'file:') throw Error('no network here: ' + at.href);
      try { return new Response(readFileSync(at)); } catch { return new Response('', { status: 404 }); }
    }, { fromPublic: true });
    const warn = console.warn;
    console.warn = (...args) => { if (!/did not load/.test(String(args[0]))) warn(...args); };
  }
  return withoutPage(async () => {
    const T = await import('three');
    const { createBikeShareLayer } = await import('../../waterfront/bike-share-layer.js');
    const { createPatioLayer } = await import('../../waterfront/patio-layer.js');
    const scene = new T.Scene();
    const bikeShare = createBikeShareLayer(scene, { routeSegments, stream, assetRoot: '' });
    const patio = createPatioLayer(scene, { knocks, roads: loaded.roads, streetJson: loaded.streetJson, sidewalk, blocked, assetRoot: '' });
    // (their files arrive by promise: wait until both have planned)
    for (let i = 0; i < 400 && !(patio.items().length && bikeShare.stats().stations); i++) await new Promise((r) => setTimeout(r, 10));
    if (!patio.items().length || !bikeShare.stats().stations) throw Error('the patio or bike-share layer has no plan');
    return { bikeShare, patio };
  });
}
