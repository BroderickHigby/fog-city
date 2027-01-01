// Export a drive slice for the visionOS app from the web game itself: the game's own world load
// (waterfront/world.mjs loadWorld, every correction and grade it applies), its north route, the
// opening race's grid, its landmarks (content/landmarks.json through src/render/landmarks.ts),
// gameplay constants, audio IDs and credits. Nothing is written by hand: run this again after the game
// changes and commit the result (visionos/tests/slice.spec-node.mjs fails while it is stale).
//
//   node visionos/tools/export-slice.mjs            write visionos/FogCityVision/Resources/embarcadero.slice.json
//   node visionos/tools/export-slice.mjs --check    exit 1 if the committed slice differs from a fresh export
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { loadWorld, waterfrontCurbs } from '../../waterfront/world.mjs';
import { highwayWalls } from '../../waterfront/highway/index.mjs';
import { buildItinerary, makeRoute } from '../../waterfront/route.mjs';
import { extendItinerary } from '../../waterfront/presidio/mason.mjs';
import { buildCourse, courseCells, courseBoostSpots, COURSE_RULES, COURSES } from '../../waterfront/race/courses.mjs';
import { gridSlots, OPENING_SLOT, FIELD, GRID } from '../../waterfront/race/field.mjs';
import { layoutPickups, crosswalksNear, PICKUPS } from '../../waterfront/race/pickups.mjs';
import { createWaypoints } from '../../waterfront/race/waypoints-view.js';
import { WAYPOINTS } from '../../waterfront/race/waypoints.mjs';
import { isRealTurn } from '../../waterfront/turn-ahead.mjs';
import { OPENING_REWARD_CENTS } from '../../waterfront/race/state.mjs';
import { OPENING_COURSE, OPENING_SIGHTS } from '../../waterfront/sticky/opening-course.mjs';
import { COURSE, RESPAWN, HELP } from '../../waterfront/race/course.mjs';
import { CAR } from '../../src/sim/car.ts';
import { DT, SIM_VERSION } from '../../src/sim/contract.ts';
import { meshGroundHeight, circleBlocked } from '../../src/sim/world.ts';
import { propsFromStreetDetail } from '../../src/sim/props.ts';
import { forestProps, hasForest } from '../../waterfront/presidio/forest.mjs';
import { SHORE_SEARCH_M } from '../../src/sim/boundary.ts';
import { waterLevel } from '../../waterfront/water-crash.mjs';
import { placeLandmark } from '../../src/render/landmarks.ts';
import { SKYLINE_LANDMARKS } from '../../waterfront/city/landmarks.js';
import { CURB_HEIGHT, CURB_BASE_LIFT } from '../../waterfront/curbs.mjs';
import { RECORDED } from '../../waterfront/car-sound.mjs';
import { createParked } from '../../waterfront/parked.mjs';
import { parkedLevel, thinParked } from '../../waterfront/parked-share.mjs';
import { MISSIONS, ringRoom } from '../../waterfront/missions/table.mjs';
import { robotNight } from '../../waterfront/story/robot-night.mjs';
import { crossingCircles } from '../../waterfront/marina-trail/crossings.mjs';
import { placeShowCars } from '../../waterfront/sports-cars.mjs';
import { sportsVehicles, streetVariant } from '../../waterfront/street-vehicles.mjs';
import { spawnCab } from '../../waterfront/journey.mjs';
import { makeMarinaFare } from '../../waterfront/marina-fare.mjs';
import { roadGround } from '../../waterfront/crossings/streets.mjs';
import { steinerParkedCars } from '../../waterfront/alamo-square/steiner-parked.mjs';
import { lombardQueueCars } from '../../waterfront/lombard/queue.mjs';
import { landingParkedCars } from '../../waterfront/south-waterfront/landing-parking.mjs';
import { createPresidioSite } from '../../waterfront/presidio-frontages/site.mjs';
import { createTraffic } from '../../waterfront/traffic.mjs';
import { createNeighborhoodCurbs, CHUNK_M, CURB_REACH_M } from '../../waterfront/neighborhood-curbs.mjs';
import { curbRoads } from '../../waterfront/presidio-frontages/site.mjs';
import { sideCurbStreets, sideCurbMarkings } from '../core/side-curbs.mjs';
import { deckSurfaces, southDeckHeight, makeSouthDeck } from '../core/decks.mjs';
import { createSouthContacts } from '../core/south-contacts.mjs';
import { createPlaceContacts, PLACE_ORDER } from '../core/place-contacts.mjs';
import { gamePlaces, PLACE_NAMES, PLACE_HOOKS } from './game-places.mjs';
const GAME_PLACE_FILES = Object.fromEntries(Object.entries(PLACE_HOOKS).map(([k, v]) => [k, v.file]));
import { withoutPage } from './game-crowd.mjs';
import { gameKit, knockAt } from './game-kit.mjs';
import { createKnocks } from '../../waterfront/knockables/knocks.mjs';
import { KIT, createStreetKit, kitItems } from '../core/street-kit.mjs';
import { gameHarbor } from './game-harbor.mjs';
import { createHarbor, HARBOR } from '../core/harbor.mjs';
import { gamePublicArt } from './game-public-art.mjs';
import { createSliceArt, LOOP_REACH } from '../core/public-art.mjs';
import { restoreTraffic, TRAFFIC_OPTIONS } from '../core/slice-traffic.mjs';
import { SLICE_FORMAT, SLICE_FORMAT_VERSION, WATER_SURVEYS, WATER_SURVEY_ORDER, restoreWorld } from '../core/slice-world.mjs';
import { levelSource } from '../../waterfront/road-level/index.mjs';
import { SLICES, COURSE_LINE } from '../core/slices.mjs';
import { gameCredits } from './credits.mjs';
import { cableLineRecord } from '../core/cable-cars.mjs';
import { buildCableRoute } from '../../waterfront/cable-car/route.mjs';
import * as turnaroundSite from '../../waterfront/hyde-pier/turnaround-site.mjs';

const root = new URL('../../', import.meta.url);
const tilesDir = new URL('public/tiles/sf/', root);
export const SLICE_FILE = (id) => new URL(`visionos/FogCityVision/Resources/${id}.slice.json`, root);
const TILE = 500;

/** The files the game's world load reads, hashed into the slice's source record. */
const SOURCE_FILES = ['world.colliders.bin', 'roads.json', 'boundary.json', 'signals.json', 'street-markings.json',
  'street-furniture.json', 'street-trees.json', 'street-signs.json', 'parking.json', 'street-grass.json', 'districts.json'];

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

function gitCommit() {
  try { return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: fileURLToPath(root), encoding: 'utf8' }).trim(); } catch { return null; }
}

/** Points every `step` m along the route from metre a to b: the corridor's spine. */
function spine(route, a, b, step = 4) {
  const out = [];
  for (let s = a; s <= b; s += step) { const p = route.at(s); out.push([p.x, p.z]); }
  return out;
}

/**
 * Exact distance from (x, z) to the spine (a polyline), for points within `reach` of it; Infinity
 * beyond. Each spine segment is listed in every 50 m cell within reach of it.
 */
function corridorDistance(points, reach) {
  const cell = 50, grid = new Map();
  for (let i = 0; i + 1 < points.length; i++) {
    const [ax, az] = points[i], [bx, bz] = points[i + 1];
    for (let cx = Math.floor((Math.min(ax, bx) - reach) / cell); cx <= Math.floor((Math.max(ax, bx) + reach) / cell); cx++)
      for (let cz = Math.floor((Math.min(az, bz) - reach) / cell); cz <= Math.floor((Math.max(az, bz) + reach) / cell); cz++) {
        const k = cx + ',' + cz;
        (grid.get(k) ?? grid.set(k, []).get(k)).push(i);
      }
  }
  return (x, z) => {
    let best = Infinity;
    for (const i of grid.get(Math.floor(x / cell) + ',' + Math.floor(z / cell)) ?? []) {
      const [ax, az] = points[i], [bx, bz] = points[i + 1];
      const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
      const t = l2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)) : 0;
      const d = Math.hypot(ax + dx * t - x, az + dz * t - z);
      if (d < best) best = d;
    }
    return best <= reach ? best : Infinity;
  };
}

/**
 * The ride the game offers after the opening race, as main.js reserveParkRide routes it from the
 * course's line in its lane (sticky/index.js books it at the race's start and starts it at a winning
 * finish): waterfront/marina-fare.mjs makeMarinaFare over the game's whole city. Only its way is the
 * slice's: the core books the ride itself, its stops where its own kerbs leave room. `to`: the end of
 * the drop's street on the way (the drop is somewhere on it), and `runOut` metres more.
 */
function parkRideOf(def, { loaded, route, finish }) {
  const origin = route.at(finish, route.lane(finish));
  const trip = makeMarinaFare({ roads: loaded.roads, world: loaded.world, parked: null, kerb: null, car: origin, viewer: origin, sequence: 1, canLoad: () => true });
  if (!trip) throw Error('the game offers no park ride from the opening course\'s line');
  const way = trip.route, dropStreet = way.street(trip.fare.drop.s);
  const after = way.streets.find((street) => street.s > dropStreet.s);
  const to = Math.min(way.length, (after?.s ?? way.length) + def.parkRide.runOut);
  // (the calm ride, issue 911: the list's row after the opening race books the rider on Mason St at Crissy Field, on the same way)
  const calm = makeMarinaFare({ roads: loaded.roads, world: loaded.world, parked: null, kerb: null, car: origin, viewer: origin, sequence: 1, canLoad: () => true, at: 'crissy' });
  if (!calm) throw Error('the game offers no calm ride from the opening course\'s line');
  if (calm.fare.drop.s > to) throw Error('the calm ride ends past the park ride\'s way');
  return { origin, trip, way, to, calm };
}
/** The park ride as the core makes it on the slice's own streets and world, against the game's whole city. */
function checkParkRide(slice, park) {
  const mine = makeMarinaFare({ roads: slice.roads, world: restoreWorld(slice), parked: null, kerb: null, car: park.origin, viewer: park.origin, sequence: 1, canLoad: () => true });
  if (!mine) throw Error('the park ride: the slice\'s streets give no ride from the line');
  const a = mine.route.path, b = park.way.path;
  if (a.xs.length !== b.xs.length || a.xs.some((x, i) => x !== b.xs[i] || a.zs[i] !== b.zs[i]))
    throw Error('the park ride: the slice\'s streets give another way than the whole city\'s');
  for (const key of ['s', 'x', 'z', 'heading']) {
    if (mine.fare.pickup[key] !== park.trip.fare.pickup[key] || mine.fare.drop[key] !== park.trip.fare.drop[key]) throw Error(`the park ride: the slice's stops differ (${key})`);
  }
  if (mine.fare.quoteCents !== park.trip.fare.quoteCents || mine.fare.allowance !== park.trip.fare.allowance) throw Error('the park ride: the slice\'s quote differs');
  // the calm ride from Crissy Field: the same way, its stops and quote the whole city's
  const calm = makeMarinaFare({ roads: slice.roads, world: restoreWorld(slice), parked: null, kerb: null, car: park.origin, viewer: park.origin, sequence: 1, canLoad: () => true, at: 'crissy' });
  if (!calm) throw Error('the calm ride: the slice\'s streets give no ride from the line');
  const c = calm.route.path, d = park.calm.route.path;
  if (c.xs.length !== d.xs.length || c.xs.some((x, i) => x !== d.xs[i] || c.zs[i] !== d.zs[i])) throw Error('the calm ride: the slice\'s streets give another way than the whole city\'s');
  for (const key of ['s', 'x', 'z', 'heading', 'label']) {
    if (calm.fare.pickup[key] !== park.calm.fare.pickup[key] || calm.fare.drop[key] !== park.calm.fare.drop[key]) throw Error(`the calm ride: the slice's stops differ (${key})`);
  }
  if (!calm.fare.calm || calm.fare.quoteCents !== park.calm.fare.quoteCents || calm.fare.allowance !== park.calm.fare.allowance) throw Error('the calm ride: the slice\'s quote differs');
}

/** Least distance from a polyline (sampled every 2 m) to the spine. */
function lineDistance(distance, pts) {
  let best = Infinity;
  for (let i = 0; i < pts.length; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[Math.min(i + 1, pts.length - 1)];
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 2));
    for (let k = 0; k <= n; k++) best = Math.min(best, distance(ax + (bx - ax) * k / n, az + (bz - az) * k / n));
  }
  return best;
}

/** Least distance from the spine's points to a rectangle. */
function rectDistance(points, x0, z0, x1, z1) {
  let best = Infinity;
  for (const [x, z] of points) best = Math.min(best, Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(z0 - z, 0, z - z1)));
  return best;
}
/**
 * How far from the course's line the side streets' kerbs must be the game's to the bit: a car the
 * core lets stray to COURSE.onRoute, its wheels 3 m about it, and a strip reaching CURB_REACH_M out
 * of the chunk that holds it (waterfront/neighborhood-curbs.mjs).
 */
export const SIDE_CURB_NEAR_M = COURSE.onRoute + 3 + CURB_REACH_M + 2;

/**
 * The side streets' kerbs (core/side-curbs.mjs). The game streams them round the cab over the whole
 * city's streets, and trims each strip at its street's corners by every street that meets it there
 * and by that corner's junction legs: so, beyond the slice's own streets, the streets that meet them
 * at their corners (each with `at`, how many of the slice's streets come before it in the city's
 * list: the stream ranks strips by that order) and those corners' junction records. Then the check:
 * the game's stream made on the slice has every chunk within SIDE_CURB_NEAR_M of the course as the
 * game's own stream on the whole city has it, strip for strip, to the bit.
 */
/**
 * The south waterfront's walkable decks the game's tyres stand on near the course (main.js
 * wheelDeck: south-waterfront/index.js deckHeight, built with its page). The game's own
 * createSouthWaterfront is run on the whole city as main.js runs it, and the parts of its plan
 * that index.js makes the deck surfaces from are kept where a surface comes within `reach` of the
 * course: the greens, the walkable decks before index.js adds the ramps, the strips those name,
 * the gangways and the floats. core/decks.mjs makes them into deck heights as index.js does; this
 * fails unless those equal the game's own at every point 2 m along the course and 0.5 m across,
 * out to where the drive turns the cab back.
 */
async function southDeckRecord({ loaded, points, reach }) {
  const { world, roads } = loaded;
  const ground = (x, z) => roadGround(world, x, z);
  const { sw, budget } = await withoutPage(async () => {
    const T = await import('three');
    const { createSouthWaterfront, BUDGET } = await import('../../waterfront/south-waterfront/index.js');
    // (main.js: `createSouthWaterfront(scene, { world, ground, roads, waterY: sky.waterY, quality, shadows: !low, benchModels: true })`; sky.waterY is 0 as the game loads)
    return { sw: createSouthWaterfront(new T.Scene(), { world, ground, roads, waterY: 0, quality: 'high', shadows: true, benchModels: true }), budget: BUDGET };
  });
  const { plan } = sw;
  const contacts = southContactsRecord({ sw, plan, points, reach, cell: budget.colliderCell });
  // (index.js adds a ramp for each gangway and float after the plan's own walkable decks)
  const own = plan.walkable.slice(0, plan.walkable.length - plan.gangways.length - plan.floats.length);
  if (own.some((w) => w.heightAt)) throw Error('south waterfront: a walkable deck of the plan has its own heights: follow index.js in core/decks.mjs');
  const near = (poly) => poly.some(([x, z]) => points.some(([px, pz]) => Math.abs(px - x) <= reach + 60 && Math.abs(pz - z) <= reach + 60 && Math.hypot(px - x, pz - z) <= reach + 60));
  const round = (poly) => poly.map(([x, z]) => [x, z]);
  const greens = plan.greens.filter((g) => near(g.polygon)).map((g) => ({ id: g.id, polygon: round(g.polygon), top: g.top }));
  const strips = [];
  const walkable = own.filter((w) => {
    if (!w.strip) return near(w.polygon);
    const s = plan.strips.find((q) => q.id === w.id);
    if (!near([...s.outer, ...s.inner])) return false;
    strips.push({ id: s.id, outer: round(s.outer), inner: round(s.inner), top: [...s.top] });
    return true;
  }).map((w) => (w.strip ? { id: w.id, strip: true } : { id: w.id, polygon: round(w.polygon), top: w.top }));
  const ramp = (a, b, width) => { const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = (b[1] - a[1]) / L * width / 2, nz = -(b[0] - a[0]) / L * width / 2; return [[a[0] - nx, a[1] - nz], [b[0] - nx, b[1] - nz], [b[0] + nx, b[1] + nz], [a[0] + nx, a[1] + nz]]; };
  const gangways = plan.gangways.filter((g) => near(ramp(g.a, g.b, g.width))).map(({ id, a, b, width }) => ({ id, a: [...a], b: [...b], width }));
  const floats = plan.floats.filter((f) => near(ramp([f.x - Math.sin(f.heading) * f.length / 2, f.z + Math.cos(f.heading) * f.length / 2], [f.x + Math.sin(f.heading) * f.length / 2, f.z - Math.cos(f.heading) * f.length / 2], f.width)))
    .map(({ id, x, z, heading, length, width, top }) => ({ id, x, z, heading, length, width, top }));
  const record = { source: 'waterfront/south-waterfront/index.js', reachM: reach, greens, walkable, strips, gangways, floats };
  // (the heights the core makes of the record, against the game's own)
  const mine = southDeckHeight(deckSurfaces(JSON.parse(JSON.stringify(record))));
  const out = reach * 0.7 + 2;
  let checked = 0, decked = 0;
  for (let i = 0; i + 1 < points.length; i++) {
    const [ax, az] = points[i], [bx, bz] = points[i + 1];
    const L = Math.hypot(bx - ax, bz - az) || 1, tx = (bx - ax) / L, tz = (bz - az) / L;
    for (let t = 0; t < L; t += 2) for (let u = -out; u <= out; u += 0.5) {
      const x = ax + tx * t - tz * u, z = az + tz * t + tx * u;
      const want = sw.deckHeight(x, z), got = mine(x, z);
      checked++;
      if (want !== null) decked++;
      if (!Object.is(want, got)) throw Error(`south waterfront: the slice's decks give ${got} at ${x.toFixed(2)}, ${z.toFixed(2)} where the game's give ${want}`);
    }
  }
  sw.dispose?.();
  record.checked = { outM: out, points: checked, decked };
  return { decks: record, contacts };
}

/**
 * The south waterfront's circles the drive can meet (index.js nearby: the plan's colliders, binned
 * in BUDGET.colliderCell cells under index.js's own hash of the cell, the 3 x 3 cells round the car;
 * a lamp post's is the breakable lamp of plan.lamps). Every collider whose cell's key is a key of
 * a cell the drive can reach (within `reach` of the course, and the cells round it) is carried, in
 * the plan's order, so each list the core reads is the game's own, hash and all. core/south-contacts.mjs
 * makes them the game's obstacles; this fails unless they equal the game's own nearby at every
 * point 2 m along the course and 1 m across out to where the drive turns the cab back, for a car
 * standing and for one fast enough to knock a lamp post over.
 */
function southContactsRecord({ sw, plan, points, reach, cell }) {
  // (index.js, word for word)
  const key = (cx, cz) => cx * 73856093 ^ cz * 19349663;
  const keys = new Set(), span = Math.ceil(reach / cell) + 2;
  for (const [px, pz] of points) {
    const cx = Math.floor(px / cell), cz = Math.floor(pz / cell);
    for (let i = -span; i <= span; i++) for (let j = -span; j <= span; j++) keys.add(key(cx + i, cz + j));
  }
  // (index.js: `const lampIds=new Map(plan.lamps.map((lamp,index)=>[lamp.id,index]));`)
  const lampIds = new Map(plan.lamps.map((lamp, index) => [lamp.id, index]));
  const lamps = [], mine = new Map();
  const circles = plan.colliders.filter((c) => keys.has(key(Math.floor(c.x / cell), Math.floor(c.z / cell)))).map((c) => {
    const index = lampIds.get(c.id);
    if (index === undefined) return [c.x, c.z, c.r, -1];
    if (!mine.has(index)) {
      const l = plan.lamps[index];
      mine.set(index, lamps.length);
      lamps.push({ id: l.id, x: l.x, y: l.y, z: l.z });
    }
    return [c.x, c.z, c.r, mine.get(index)];
  });
  const record = { source: 'waterfront/south-waterfront/index.js', cellM: cell, circles, lamps };
  // (what the core makes of the record, against the game's own)
  const core = createSouthContacts(JSON.parse(JSON.stringify(record)));
  const out = reach * 0.7 + 2;
  let checked = 0, met = 0;
  for (let i = 0; i + 1 < points.length; i++) {
    const [ax, az] = points[i], [bx, bz] = points[i + 1];
    const L = Math.hypot(bx - ax, bz - az) || 1, tx = (bx - ax) / L, tz = (bz - az) / L;
    for (let t = 0; t < L; t += 2) for (let u = -out; u <= out; u += 1) {
      const x = ax + tx * t - tz * u, z = az + tz * t + tx * u;
      for (const speed of [0, 14]) {
        const car = { x, z, speed, lateral: 0 };
        const want = sw.nearby(car), got = core.nearby(car);
        checked++;
        if (want.length) met++;
        if (JSON.stringify(got) !== JSON.stringify(want)) throw Error(`south waterfront: the slice's circles at ${x.toFixed(2)}, ${z.toFixed(2)} are ${JSON.stringify(got)} where the game's are ${JSON.stringify(want)}`);
      }
    }
  }
  record.checked = { outM: out, points: checked, met };
  return record;
}

/**
 * The solid pieces of the city's own places the drive can meet (main.js nearbyObjects: West Bluff,
 * the inner lagoon's guardrails, the Hyde and Beach turnaround and its park sign, Hyde Street Pier,
 * the bakery court, the wharf's sign post, the SkyStar wheel's boarding queue, Pier 41's plaza,
 * Little Embarcadero), each place made on the whole city as main.js makes it (tools/game-places.mjs)
 * and its circles carried as it keeps them: every one of each place's lists, and of West Bluff's grid
 * the cells within reach of the drive's ways. core/place-contacts.mjs mirrors each nearby; this fails
 * unless what it makes of the record equals the game's own at every point 2 m along the drive's ways
 * and 1 m across, out to where the drive turns the cab back (West Bluff's shop door and its visitor, and
 * the lagoon walk's walkers, as the game has them before their first step: the core runs the game's own
 * shop-visitor.js on the hut's floor, `hutFloor`, and steps the walkers on the lagoon walk's `routes`
 * as lagoon-walk.js does, place-contacts.spec-node.mjs).
 */
async function placeContactsRecord({ loaded, points, reach }) {
  if (PLACE_ORDER.join() !== PLACE_NAMES.join()) throw Error('places: core/place-contacts.mjs and tools/game-places.mjs list them in different orders');
  const { places, ground } = await gamePlaces(loaded);
  const plain = (v) => JSON.parse(JSON.stringify(v));
  const C = (name) => places[name].__contacts;
  // (West Bluff's grid: the cells of its obstacles within reach, each as the grid keeps it, `Math.floor(x/8)*4096+Math.floor(z/8)`)
  const grid = C('westBluff').obstacles, cells = [];
  const near = (x, z, m) => points.some(([px, pz]) => Math.abs(px - x) <= m && Math.abs(pz - z) <= m);
  for (let i = Math.floor((-7415 - 5) / 8); i <= Math.floor((-6660 + 5) / 8); i++) for (let j = Math.floor((-1741 - 5) / 8); j <= Math.floor((-1382 + 5) / 8); j++) {
    const list = grid.get(i * 8, j * 8);
    if (list.length && near(i * 8 + 4, j * 8 + 4, reach + 12)) cells.push([i * 4096 + j, plain(list)]);
  }
  // (the park sign's place inside its bed: the last circle its nearby gives anywhere in its box)
  const entrance = C('turnaround').entrance, ring = plain(entrance.ring);
  const inside = entrance.nearby({ x: (ring[0][0] + ring[2][0]) / 2, z: (ring[0][1] + ring[2][1]) / 2 }).at(-1);
  const record = {
    source: 'waterfront/main.js nearbyObjects',
    places: {
      westBluff: { source: PLACE_HOOKS_FILE('westBluff'), cells, hutFloor: C('westBluff').hutFloor, deckY: C('westBluff').deckY, floors: plain(C('westBluff').floors) },
      lagoonWalk: { source: PLACE_HOOKS_FILE('lagoonWalk'), envelope: plain(C('lagoonWalk').envelope), routes: plain(C('lagoonWalk').routes), lane: C('lagoonWalk').LANE },
      turnaround: { source: PLACE_HOOKS_FILE('turnaround'), fixed: plain(C('turnaround').fixed), fence: plain(C('turnaround').fence), entrance: { ring, sign: [inside.x, inside.z] } },
      hydePier: { source: PLACE_HOOKS_FILE('hydePier'), obstacles: plain(C('hydePier').obstacles), barriers: plain(C('hydePier').barriers) },
      bakeryCourt: { source: PLACE_HOOKS_FILE('bakeryCourt'), fixed: plain(C('bakeryCourt').fixed) },
      wharfWheels: { source: PLACE_HOOKS_FILE('wharfWheels'), sign: { x: C('wharfWheels').SIGN.x, z: C('wharfWheels').SIGN.z }, signPost: plain(C('wharfWheels').signPost) },
      skyStarBoarding: { source: PLACE_HOOKS_FILE('skyStarBoarding'), wheel: { x: C('skyStarBoarding').WHEEL.x, z: C('skyStarBoarding').WHEEL.z }, circles: plain(C('skyStarBoarding').circles) },
      pier41Plaza: { source: PLACE_HOOKS_FILE('pier41Plaza'), obstacles: plain(C('pier41Plaza').obstacles) },
      littleEmbarcadero: { source: PLACE_HOOKS_FILE('littleEmbarcadero'), obstacles: plain(C('littleEmbarcadero').obstacles) },
    },
  };
  // (what the core makes of the record, against the game's own, the lagoon's walkers among them)
  const core = createPlaceContacts(JSON.parse(JSON.stringify(record)), { ground });
  const theirs = (name, p) => places[name].nearby(p);
  // (West Bluff's decks, where its shop visitor walks: every half metre of deckAt's box alike)
  let decks = 0;
  for (let x = -7412; x <= -6665; x += 0.5) for (let z = -1735; z <= -1387; z += 0.5) {
    const want = places.westBluff.deckAt(x, z), got = core.deckAt(x, z);
    if (got !== want) throw Error(`places: West Bluff's deck at ${x}, ${z} is ${got} where the game's is ${want}`);
    if (want !== undefined) decks++;
  }
  const out = reach * 0.7 + 2;
  let checked = 0, met = 0;
  const each = Object.fromEntries(PLACE_NAMES.map((n) => [n, 0]));
  for (let i = 0; i + 1 < points.length; i++) {
    const [ax, az] = points[i], [bx, bz] = points[i + 1];
    const L = Math.hypot(bx - ax, bz - az) || 1, tx = (bx - ax) / L, tz = (bz - az) / L;
    for (let t = 0; t < L; t += 2) for (let u = -out; u <= out; u += 1) {
      const x = ax + tx * t - tz * u, z = az + tz * t + tx * u, p = { x, z };
      checked++;
      let any = false;
      for (const name of PLACE_NAMES) {
        const want = JSON.stringify(theirs(name, p)), got = JSON.stringify(core.each[name](p));
        if (got !== want) throw Error(`places: ${name} at ${x.toFixed(2)}, ${z.toFixed(2)} gives ${got} where the game's gives ${want}`);
        if (want !== '[]') { each[name]++; any = true; }
      }
      if (any) met++;
    }
  }
  record.checked = { outM: out, points: checked, met, each, decks };
  return record;
}
const PLACE_HOOKS_FILE = (name) => GAME_PLACE_FILES[name];

/**
 * The public art the drive can see or meet (main.js createPublicArt, run on the whole city by
 * tools/game-public-art.mjs): index.js's level-of-detail radii, the ribbon's id, the two
 * sculptures' anchors and solid circles (index.js obstacles(), in its order), and each work of the
 * loop gallery the viewer can come within its far reach and hold of (`reach` of the course) with
 * its contact circles as the gallery cuts them from its far model, in the gallery's order.
 * core/public-art.mjs makes the game's choices of it; this fails unless what the cab meets of it
 * there equals the game's own nearby at every point 2 m along the course and 1 m across, out to
 * where the drive turns the cab back, and on a half-metre grid round each piece.
 */
async function publicArtRecord({ loaded, points, reach }) {
  const { art, budget } = await gamePublicArt(loaded, { decks: false });
  const info = art.info(), anchors = art.anchors();
  const [ribbon, ...pieces] = info.installations;
  if (ribbon.id !== 'promenade-ribbon' || pieces.map((p) => p.id).join() !== anchors.map((a) => a.id).join()) throw Error('public art: index.js no longer lists the ribbon, then the sculptures it anchors');
  const sight = LOOP_REACH.far + LOOP_REACH.farHold + reach;
  const loop = info.loop.installations.filter((w) => pointDistance(points, w.x, w.z) <= sight).map((w) => {
    // (every contact the gallery cut for the work: those of its work within 200 m of its place)
    const contacts = art.nearby({ x: w.x, z: w.z }, 200).filter((c) => c.art === w.id);
    if (!contacts.length || contacts.some((c) => c.person !== false || Math.hypot(c.x - w.x, c.z - w.z) > 150)) throw Error(`public art: ${w.id}'s contacts are not the gallery's circles round it now`);
    return { id: w.id, x: w.x, z: w.z, contacts: contacts.map((c) => [c.x, c.z, c.r]) };
  });
  const record = {
    source: 'waterfront/public-art/index.js (loop-gallery.js)',
    radii: { ...budget },
    ribbon: ribbon.id,
    anchors: anchors.map(({ id, x, z }) => ({ id, x, z })),
    solids: art.obstacles().map((c) => [c.x, c.z, c.r, c.art]),
    loop,
  };
  // (what the core makes of the record, against the game's own)
  const mine = createSliceArt(JSON.parse(JSON.stringify(record)));
  const same = (x, z) => {
    const want = JSON.stringify(art.nearby({ x, z })), got = JSON.stringify(mine.nearby({ x, z }));
    if (want !== got) throw Error(`public art: the slice's art gives ${got} at ${x.toFixed(2)}, ${z.toFixed(2)} where the game's gives ${want}`);
    return want !== '[]';
  };
  const out = reach * 0.7 + 2;
  let checked = 0, met = 0;
  for (let i = 0; i + 1 < points.length; i++) {
    const [ax, az] = points[i], [bx, bz] = points[i + 1];
    const L = Math.hypot(bx - ax, bz - az) || 1, tx = (bx - ax) / L, tz = (bz - az) / L;
    for (let t = 0; t < L; t += 2) for (let u = -out; u <= out; u += 1) { checked++; if (same(ax + tx * t - tz * u, az + tz * t + tx * u)) met++; }
  }
  for (const p of [...anchors, ...loop]) for (let dx = -40; dx <= 40; dx += 0.5) for (let dz = -40; dz <= 40; dz += 0.5) { checked++; if (same(p.x + dx, p.z + dz)) met++; }
  record.checked = { outM: out, points: checked, met };
  return record;
}

/** boundary.ts buildShoreIndex: the numbers of one shore segment ([ax, az, bx, bz, nx, nz, nax, naz, nbx, nbz]). */
const SHORE_STRIDE = 10;

/**
 * The shore near the course, for the water's edge (waterfront/water-crash.mjs waterLevel, which
 * main.js asks where the cab's nose goes): the game's shore index (boundary.ts) cut to the
 * segments within SHORE_SEARCH_M of anywhere the drive can put the cab or look for a dry place to
 * put it back, renumbered in order, with the game's own cells; and the road corridors over water
 * near it (boundary.ts inCorridor). Past SHORE_SEARCH_M from every shore the index asks the
 * ground's water mask, which the slice's tiles carry.
 */
/**
 * The game's street furniture kit near the drive (tools/game-kit.mjs: waterfront/street-furniture-kit/
 * index.js as main.js stands it on the whole city): each thing the kit places within `reach` of the
 * drive's ways, in index.js's order, as [its knock key or null, kind, x, z, the height index.js gives
 * it when the cab comes near, heading]. core/street-kit.mjs makes them the game's circles and
 * knockables; this fails unless what it gives equals the game's own module's nearby (for a cab and
 * after a knock) and its knockables' source at every point 2 m along the ways and 1 m across, out
 * to where the drive turns the cab back.
 */
async function kitRecord({ loaded, points, reach }) {
  const { kit, knocks, source, heightOf } = await gameKit(loaded);
  const near = (p) => points.some(([x, z]) => Math.abs(p.x - x) <= reach && Math.abs(p.z - z) <= reach && Math.hypot(p.x - x, p.z - z) <= reach);
  const items = kit.placements.filter(near).map((p) => [p.knock ?? null, p.kind, p.x, p.z, heightOf(p), p.heading]);
  const record = { source: 'waterfront/street-furniture-kit/index.js', reachM: reach, fields: [...KIT.fields], items };
  // (what the core makes of the record, against the game's own: standing, then with every knockable knocked)
  const mine = createKnocks(), core = createStreetKit(kitItems(JSON.parse(JSON.stringify(record))), { knocks: mine });
  const out = reach * 0.7 + 2, listReach = CAR.halfLength + 2;
  const along = (visit) => {
    for (let i = 0; i + 1 < points.length; i++) {
      const [ax, az] = points[i], [bx, bz] = points[i + 1];
      const L = Math.hypot(bx - ax, bz - az) || 1, tx = (bx - ax) / L, tz = (bz - az) / L;
      for (let t = 0; t < L; t += 2) for (let u = -out; u <= out; u += 1) visit({ x: ax + tx * t - tz * u, z: az + tz * t + tx * u });
    }
  };
  const same = (what, point, want, got) => {
    if (JSON.stringify(got) !== JSON.stringify(want)) throw Error(`street furniture kit: the slice's ${what} at ${point.x.toFixed(2)}, ${point.z.toFixed(2)} are ${JSON.stringify(got)} where the game's are ${JSON.stringify(want)}`);
  };
  let checked = 0, met = 0, listed = 0;
  along((point) => {
    const want = kit.nearby(point);
    same('circles', point, want, core.nearby(point));
    // (the knockables' source, as knocks.step asks it round a car)
    const list = source.near(point, listReach);
    same('knockables', point, list, core.near(point, listReach));
    checked++;
    if (want.length) met++;
    if (list.length) listed++;
  });
  // (and with every knockable knocked, as each knocks holds them: their circles are gone)
  for (const it of kit.placements) if (it.knock && near(it)) { knockAt(knocks, it, DT); knockAt(mine, it, DT); }
  const down = items.filter(([key]) => key && knocks.knocked(key) && mine.knocked(key)).length;
  if (down !== items.filter(([key]) => key).length) throw Error(`street furniture kit: ${down} of the ${items.filter(([key]) => key).length} knockables were knocked in both`);
  along((point) => same('circles after a knock', point, kit.nearby(point), core.nearby(point)));
  record.checked = { outM: out, points: checked, met, listed, knocked: down };
  return record;
}

/**
 * The Marina harbour's grade (waterfront/harbor-grade): the ground as world.mjs gradeHarborWorld read
 * it to build its model, where the slice's tiles hold another now: each sample that the harbour's
 * grade or a later one changed (the course grades, the opening return, the two crests, in world.mjs's
 * order) as it was before the first of them ([tile id, sample index, height], the harbour's changes
 * first, in each grade's order), so that the core measures the game's own model on the same ground
 * the game did.
 */
function harborRecord({ world, heldTiles }) {
  const graded = world.harborGrade;
  if (!graded) throw Error('the loaded city is not graded by the harbour');
  const later = [world.courseGrade, ...(world.courseGrades ?? []), world.hydeCrest, world.californiaCrest].filter(Boolean);
  for (const grade of later) if (!Array.isArray(grade.undo)) throw Error('a grade after the harbour\'s keeps no undo record: follow world.mjs in visionos/tools/export-slice.mjs harborRecord');
  const tileOf = new Map(world.tiles.filter((t) => t.ground).map((t) => [t.ground, t.tileId]));
  const original = [], seen = new Map();
  for (const grade of [graded, ...later]) for (const [g, k, before] of grade.undo) {
    const id = tileOf.get(g);
    if (id === undefined) throw Error('a grade changed a field no tile holds');
    if (!seen.has(g)) seen.set(g, new Set());
    if (seen.get(g).has(k)) continue;
    seen.get(g).add(k);
    if (heldTiles.has(id)) original.push([id, k, before]);
  }
  return { source: 'waterfront/harbor-grade/grade.mjs', original };
}

async function checkHarbor({ loaded, slice, points, out }) {
  const game = await gameHarbor(loaded);
  const mine = createHarbor(JSON.parse(JSON.stringify(slice.harbor)), restoreWorld(slice), slice.roads);
  let checked = 0, decked = 0, railed = 0;
  for (let i = 0; i + 1 < points.length; i++) {
    const [ax, az] = points[i], [bx, bz] = points[i + 1];
    const L = Math.hypot(bx - ax, bz - az) || 1, tx = (bx - ax) / L, tz = (bz - az) / L;
    for (let t = 0; t < L; t += 2) for (let u = -out; u <= out; u += 0.5) {
      const point = { x: ax + tx * t - tz * u, z: az + tz * t + tx * u };
      const want = game.contact(point.x, point.z), got = mine.contact(point.x, point.z);
      if (!Object.is(want, got)) throw Error(`harbour grade: the slice's contact at ${point.x.toFixed(2)}, ${point.z.toFixed(2)} is ${got} where the game's is ${want}`);
      const circles = game.nearby(point), ours = mine.nearby(point);
      if (JSON.stringify(ours) !== JSON.stringify(circles)) throw Error(`harbour grade: the slice's railing near ${point.x.toFixed(2)}, ${point.z.toFixed(2)} is ${JSON.stringify(ours)} where the game's is ${JSON.stringify(circles)}`);
      checked++;
      if (want) decked++;
      if (circles.length) railed++;
    }
  }
  return { outM: out, points: checked, decked, railed, nearM: HARBOR.nearM };
}

function shoreRecord(world, points, reach) {
  const far = corridorDistance(points, reach + SHORE_SEARCH_M + 10);
  const { shore, corridors } = world.walls, s = shore.segs, keep = new Map();
  for (let i = 0; i < s.length / SHORE_STRIDE; i++) {
    const o = i * SHORE_STRIDE;
    if (lineDistance(far, [[s[o], s[o + 1]], [s[o + 2], s[o + 3]]]) <= reach + SHORE_SEARCH_M) keep.set(i, keep.size);
  }
  const segs = [...keep.keys()].flatMap((i) => Array.from(s.subarray(i * SHORE_STRIDE, (i + 1) * SHORE_STRIDE)));
  const cells = [];
  for (const [key, list] of shore.cells) {
    const mapped = list.filter((k) => keep.has(k)).map((k) => keep.get(k));
    if (mapped.length) cells.push([key, mapped]);
  }
  const near = corridors.filter((c) => rectDistance(points, c.minX, c.minZ, c.maxX, c.maxZ) <= reach)
    .map((c) => ({ ...c, ring: Array.from(c.ring) }));
  return { segs, cells, corridors: near };
}

/**
 * The water's edge on the slice's world against the game's, at every point 2 m along and 0.5 m
 * across out to `out` from the line: waterLevel with no decks over it (the decks are the core's
 * and main.js's deckAt, held to the game's by visionos/tests/water.spec-node.mjs).
 */
function checkWater(world, sliceWorld, points, out) {
  const none = () => null;
  let checked = 0, wet = 0;
  for (let i = 0; i + 1 < points.length; i++) {
    const [ax, az] = points[i], [bx, bz] = points[i + 1];
    const L = Math.hypot(bx - ax, bz - az) || 1, tx = (bx - ax) / L, tz = (bz - az) / L;
    for (let t = 0; t < L; t += 2) for (let u = -out; u <= out; u += 0.5) {
      const x = ax + tx * t - tz * u, z = az + tz * t + tx * u;
      const want = waterLevel(world, x, z, none), got = waterLevel(sliceWorld, x, z, none);
      checked++;
      if (want !== null) wet++;
      if (!Object.is(want, got)) throw Error(`the slice's water's edge gives ${got} at ${x.toFixed(2)}, ${z.toFixed(2)} where the game's gives ${want}`);
    }
  }
  return { outM: out, points: checked, wet };
}

function sideCurbRecord({ loaded, markings, sliceRoads, junctions, part, points }) {
  const { roads, world, route } = loaded;
  const own = new Set(sliceRoads.edges.map((e) => e.id));
  const corners = new Set(sliceRoads.edges.flatMap((e) => [e.a, e.b]));
  const edges = [];
  let at = 0;
  for (const e of roads.edges) {
    if (own.has(e.id)) at++;
    else if (corners.has(e.a) || corners.has(e.b)) edges.push({ at, edge: e });
  }
  const have = new Set(junctions.map((j) => j.id));
  const kerbs = { edges, junctions: (markings?.junctions ?? []).filter((j) => !have.has(j.id) && corners.has(j.id)) };
  const sliceLike = { roads: sliceRoads, markings: { junctions }, kerbs };
  const game = createNeighborhoodCurbs(curbRoads(roads), world, { route, markings });
  const mine = createNeighborhoodCurbs(curbRoads(sideCurbStreets(sliceLike)), restoreWorld(part), { route, markings: sideCurbMarkings(sliceLike) });
  const xs = points.map((p) => p[0]), zs = points.map((p) => p[1]), near = SIDE_CURB_NEAR_M;
  let chunks = 0, strips = 0;
  for (let cx = Math.floor((Math.min(...xs) - near) / CHUNK_M); cx <= Math.floor((Math.max(...xs) + near) / CHUNK_M); cx++)
    for (let cz = Math.floor((Math.min(...zs) - near) / CHUNK_M); cz <= Math.floor((Math.max(...zs) + near) / CHUNK_M); cz++) {
      if (rectDistance(points, cx * CHUNK_M, cz * CHUNK_M, (cx + 1) * CHUNK_M, (cz + 1) * CHUNK_M) > near) continue;
      const a = game.inspectChunk(cx, cz).segments, b = mine.inspectChunk(cx, cz).segments;
      if (JSON.stringify(a) !== JSON.stringify(b)) throw Error(`side-street kerbs: chunk ${cx},${cz} (within ${near} m of the course) has ${b.length} strips on the slice, ${a.length} in the game, or not the game's`);
      chunks++;
      strips += a.length;
    }
  kerbs.checked = { nearM: near, chunks, strips };
  return kerbs;
}

/**
 * The opening race on this stretch: the web game's opening course (waterfront/sticky/opening-course.mjs
 * built by race/courses.mjs buildCourse) from its own grid to the slice's finish, with the gates, the
 * rivals' burst metres and the NOS cells the game lays on it (race/index.js kitOf: courseCells,
 * layoutPickups about the real crosswalks and colliders) and its waypoints (the arrow gates over the
 * course and the chevron boards at its turns, as the game's own race/waypoints-view.js
 * createWaypoints places them about the real buildings). The drive core races it with the game's own
 * modules on the slice's route, so the course must be that route street by street: checked here.
 */
function openingRace(def, { roads, route, world, junctions }) {
  const course = buildCourse(roads, OPENING_COURSE);
  // (a slice that ends on the course's own line takes the line's metre, and the course's name, from the game)
  const whole = def.finish === COURSE_LINE;
  def = { ...def, finish: whole ? course.finish : def.finish };
  if (whole && (def.name !== course.name || def.short !== OPENING_COURSE.short)) throw Error('the slice is the whole opening course: it takes the course\'s own name');
  // (the course's own route ends where its run-out does, past the slice's end: checked as far as both go)
  if (course.route.length < def.to) throw Error('the slice runs on past the end of the opening course\'s route');
  for (let s = 0; s <= Math.min(def.to + 200, course.route.length); s += 2) {
    const a = route.at(s), b = course.route.at(s), sa = route.street(s), sb = course.route.street(s);
    if (a.x !== b.x || a.z !== b.z || a.heading !== b.heading || route.lane(s) !== course.route.lane(s) || sa.width !== sb.width || Boolean(sa.oneway) !== Boolean(sb.oneway))
      throw Error(`the opening course leaves the north route at metre ${s}: the slice cannot race it on its own route`);
  }
  if (def.finish > course.finish) throw Error('the slice ends past the opening course');
  if (def.to < def.finish + 120) throw Error('the slice leaves less than 120 m to pull up in past its line');
  const { rows, gold } = courseCells(course);
  const cells = layoutPickups(course.route, crosswalksNear(course.route, junctions, course.start, course.finish),
    { rows, gold, blocked: (x, z) => circleBlocked(world, x, z, 1.2) });
  // (the cells before the slice's line; the game lays the rows first, so their ids stay the game's own)
  const kept = cells.filter((c) => c.s < def.finish);
  if (kept.some((c, i) => c.id !== i)) throw Error('the cells before the finish are not the first of the layout');
  // The waypoints of the whole course, built by the game's own view code as race/index.js kitOf builds
  // them (it runs without a page: no pictures, nothing drawn). The slice keeps the turns before its
  // line with all their boards, and the gates before its line.
  const ground = (x, z) => meshGroundHeight(world, x, z);
  const way = createWaypoints({ scene: { add() {} }, route: course.route, world, ground, from: course.start, to: course.finish });
  const turns = way.corners.filter((c) => c.s < def.finish);
  if (turns.some((c, i) => c !== way.corners[i])) throw Error('the turns before the finish are not the first of the course');
  return {
    course: course.id, name: course.name,
    start: course.start, finish: def.finish, pace: course.pace ?? 1,
    // (a gate counts up to 100 m before a course's line: courses.mjs buildCourse)
    gates: course.gates.filter((g) => g < def.finish - 100),
    boostSpots: [...courseBoostSpots(course.route, course.start, def.finish)],
    cells: kept,
    arrows: {
      // (`told`: the turn warning calls it, waypoints-view.js: a real turn or a bend sharp enough to brake for, turn-ahead.mjs)
      corners: turns.map((c) => ({ s: c.s, angle: c.angle, side: c.side, sharp: c.sharp, told: Boolean(c.sharp || isRealTurn(course.route, c)) })),
      // (a board: its centre `y` m over the ground there, facing `heading`; side -1 points left)
      boards: way.boards.filter((b) => b.corner < turns.length).map((b) => ({ corner: b.corner, s: b.s, x: b.x, z: b.z, ground: b.ground, y: b.y, heading: b.heading, side: b.side })),
      gates: way.gates.filter((g) => g.s < def.finish).map((g) => ({ s: g.s, x: g.x, z: g.z, ground: ground(g.x, g.z), heading: g.heading })),
      board: WAYPOINTS.board, gate: WAYPOINTS.gate, near: WAYPOINTS.near,
    },
    grid: { ...GRID, playerSlot: OPENING_SLOT, slots: gridSlots(course).map((p) => ({ i: p.i, s: p.s, offset: p.offset, x: p.x, z: p.z, heading: p.heading })) },
    // (who races: the game's field, its cars and paints; the core drives them with the game's own drivers)
    field: FIELD.map((f) => ({ id: f.id, key: 'race:' + f.id, name: f.name, style: f.style, model: f.model, paint: f.paint })),
    rewardCents: OPENING_REWARD_CENTS,
    cell: { radius: PICKUPS.radius, types: PICKUPS.types },
    cues: JSON.parse(readFileSync(new URL('waterfront/race/start-cues.json', root), 'utf8')),
    // (the web game's own line, at Marina Boulevard, and all its gates: a slice of part of the course stops the race at its own finish)
    web: { finish: course.finish, gates: [...course.gates], gateEvery: COURSE_RULES.gateEvery },
  };
}

/**
 * One of the game's other courses (race/courses.mjs COURSES, slices.mjs `courses`): built on the
 * whole city as race/index.js builds every course (buildCourses), with the cells, waypoints and
 * finish its kitOf lays on it, its grid, and its streets in order (the slice carries the city along
 * them). The core builds the course again from the game's own definition on the slice's streets
 * (checkCourses); what it races is the game's: its stake against Dax and its purse by place
 * (race/state.mjs STAKE_CENTS, field.mjs PURSE).
 */
function courseRace(id, { roads, route, world, junctions }) {
  const def = COURSES.find((c) => c.id === id);
  if (!def || def.north || def.opening) throw Error('slices.mjs courses: ' + id + ' is not one of the game\'s other courses');
  const course = buildCourse(roads, def, { north: route });
  const to = course.closed ? course.start + course.lapLength : course.finish;
  const { rows, gold } = courseCells(course);
  const cells = layoutPickups(course.route, crosswalksNear(course.route, junctions, course.start, to), { rows, gold, blocked: (x, z) => circleBlocked(world, x, z, 1.2) });
  const ground = (x, z) => meshGroundHeight(world, x, z);
  // (race/index.js kitOf: the waypoints over one lap, the way its view code places them about the buildings)
  const way = createWaypoints({ scene: { add() {} }, route: course.route, world, ground, from: course.start, to, laps: course.laps, lapLength: course.closed ? course.lapLength : 0 });
  const record = {
    course: course.id, name: course.name, short: course.short, laps: course.laps, closed: course.closed,
    start: course.start, finish: course.finish, lapLength: course.lapLength, length: course.length, pace: course.pace ?? 1,
    gates: [...course.gates], boostSpots: [...course.boostSpots],
    cells,
    arrows: {
      corners: way.corners.map((c) => ({ s: c.s, angle: c.angle, side: c.side, sharp: c.sharp, told: Boolean(c.sharp || isRealTurn(course.route, c)) })),
      boards: way.boards.map((b) => ({ corner: b.corner, s: b.s, x: b.x, z: b.z, ground: b.ground, y: b.y, heading: b.heading, side: b.side })),
      gates: way.gates.map((g) => ({ s: g.s, x: g.x, z: g.z, ground: ground(g.x, g.z), heading: g.heading })),
      board: WAYPOINTS.board, gate: WAYPOINTS.gate, near: WAYPOINTS.near,
    },
    grid: { ...GRID, slots: gridSlots(course).map((p) => ({ i: p.i, s: p.s, offset: p.offset, x: p.x, z: p.z, heading: p.heading })) },
    // (its streets in order, each once: the city along them is the slice's)
    streets: [...new Set(course.route.streets.map((street) => street.id))],
    routeLength: course.route.length,
  };
  return { course, record };
}
/** Each other course as the core builds it, from the game's definition on the slice's own streets, against the whole city's. */
function checkCourses(slice, others, route) {
  for (const { course } of others) {
    const def = COURSES.find((c) => c.id === course.id);
    const mine = buildCourse(slice.roads, def, { north: route });
    const a = mine.route.path, b = course.route.path;
    if (a.xs.length !== b.xs.length || a.xs.some((x, i) => x !== b.xs[i] || a.zs[i] !== b.zs[i]))
      throw Error(`the ${course.id} course: the slice's streets give another way than the whole city's`);
    if (mine.start !== course.start || mine.finish !== course.finish || mine.lapLength !== course.lapLength || mine.gates.join() !== course.gates.join())
      throw Error(`the ${course.id} course: the slice's course differs from the game's`);
  }
}

/**
 * The kerbs main.js always keeps clear of kerb-parked cars of both kinds, clearKerbCars `[...zones, ...missionRings,
 * ...crossingCircles(2.4)]`: the rings a mission starts from (missions/table.mjs ringRoom over MISSIONS and
 * story/robot-night.mjs robotNight(), as the game makes `missionRings` with its missions on) and where the shore path
 * crosses a street (marina-trail/crossings.mjs). The game's own circles { x, z, r }, in its order.
 */
export const kerbClearZones = () => [...ringRoom([...MISSIONS, robotNight()]), ...crossingCircles(2.4)].map(({ x, z, r }) => ({ x, z, r }));

/**
 * The game's parked fleet as waterfront/main.js fills it at load: the kerb cars of parked.mjs
 * createParked, then its lots (Pier 45's bakery court, the Presidio, Pier 3's landing, Steiner
 * Street, Lombard's queue), then the show cars by its two waterfront starts (sports-cars.mjs
 * placeShowCars), then every car's street variant. main.js does this inline, in its page; each
 * line is looked for in its source here, so a change there stops the export until this follows.
 * Returns { fleet (the game's parked record), cars (all, in the game's order), kerb (createParked's
 * own), landing (Pier 3's landing lot, south-waterfront/landing-parking.mjs), base (each kerb and
 * landing car's model before the show cars and variants), deckAt (the south waterfront's deck
 * tops, which the game draws a car standing on one level with), drawLift (main.js vehicleSurface's
 * drawLift, Pier 45's bakery court apron) }.
 */
export async function gameParked(loaded) {
  const { world, roads, route } = loaded;
  const main = readFileSync(new URL('waterfront/main.js', root), 'utf8');
  for (const line of PARKED_LINES) {
    if (!main.includes(line)) throw Error('waterfront/main.js no longer has `' + line + '`: follow it in visionos/tools/export-slice.mjs gameParked');
  }
  const starts = main.slice(main.indexOf('const startPositions = {'), main.indexOf('};', main.indexOf('const startPositions = {')));
  const startMetre = (name) => {
    const m = new RegExp(`^\\s*${name}: ?([\\d.]+),$`, 'm').exec(starts);
    if (!m) throw Error('waterfront/main.js startPositions has no ' + name);
    return Number(m[1]);
  };
  // (the pages' parts build without a page: no pictures, nothing drawn. A model one of them asks
  // for by URL cannot load here; its warning is dropped, the parked cars do not wait for it.)
  const warn = console.warn;
  console.warn = (...args) => { if (!/did not load/.test(String(args[0]))) warn(...args); };
  try {
    const T = await import('three');
    const { bakeryParkedCars, bakeryDrawLift } = await import('../../waterfront/pier45/bakery-court.js');
    const { createSouthWaterfront } = await import('../../waterfront/south-waterfront/index.js');
    // (parked-share.mjs: how many parked cars the city has; none today, and the same cars at every level)
    const level = parkedLevel();
    const parked = createParked(world, roads, route, loaded.parking, level);
    const kerb = parked.cars.slice(), base = new Map(kerb.map((v) => [v.id, v.model.id]));
    const ground = (x, z) => roadGround(world, x, z);
    const { routeCurbs } = waterfrontCurbs(route, roads, world, route);
    const presidio = createPresidioSite({ world, roads, routeCurbs });
    // (sky.waterY is 0 when the game loads: low-sky.js, atmosphere.js)
    const southWaterfront = createSouthWaterfront(new T.Scene(), { world, ground, roads, waterY: 0, quality: 'high', shadows: false, benchModels: true });
    const { yardParkedCars } = await import('../../waterfront/marina-landmarks/fort-mason-yard.mjs');
    const terrainGround = (x, z) => meshGroundHeight(world, x, z);
    const allLanding = landingParkedCars(southWaterfront.deckHeight);
    const lots = level > 0 ? thinParked([...bakeryParkedCars(world), ...presidio.parkedCars(), ...presidio.terminusParkedCars(), ...allLanding,
      ...yardParkedCars(terrainGround), ...steinerParkedCars(world), ...lombardQueueCars(world)], level) : [];
    const landing = lots.filter((v) => allLanding.includes(v));
    for (const v of landing) base.set(v.id, v.model.id);
    parked.cars.push(...lots);
    placeShowCars(parked.cars, [{ ...spawnCab(world, route, startMetre('ferry')), reach: 520 }, spawnCab(world, route, startMetre('marina'))], sportsVehicles);
    for (const v of parked.cars) v.model = streetVariant(v.model, v.seed >>> 20);
    await new Promise((done) => setImmediate(done));
    return { fleet: parked, cars: parked.cars, kerb, landing, level, base, deckAt: southWaterfront.deckHeight, drawLift: bakeryDrawLift };
  } finally {
    console.warn = warn;
  }
}
/** The lines of waterfront/main.js that gameParked follows. */
const PARKED_LINES = [
  'parked = createParked(world, roads, route, parking, parkedLevel());',
  'const { routeCurbs, northSegments } = waterfrontCurbs(northRoute, roads, world, route);',
  'const presidio = createPresidioSite({ world, roads, routeCurbs });',
  'const southWaterfront = await pieces(southWaterfrontSteps(scene, { world, ground, roads, waterY: sky.waterY, quality, shadows: !low, benchModels: true }));',
  'if (parkedLevel() > 0) parked.cars.push(...thinParked([...bakeryParkedCars(world), ...presidio.parkedCars(), ...presidio.terminusParkedCars(), ...landingParkedCars(southWaterfront.deckHeight),',
  '...yardParkedCars(terrainGround), ...steinerParkedCars(world), ...lombardQueueCars(world)]));',
  'placeShowCars(parked.cars, [{...spawnCab(world, northRoute, startPositions.ferry), reach: 520}, spawnCab(world, northRoute, startPositions.marina)], sportsVehicles);',
  'for (const v of parked.cars) v.model = streetVariant(v.model, v.seed >>> 20);',
];

/**
 * The slice's kerb-parked cars. The drive core parks them itself, with the game's createParked on
 * the slice's streets and the parking rules of the slice's road edges (`rules`); that gives the
 * game's own cars wherever the slice holds the city round them. The slice adds what the core
 * cannot work out: `absent`, the few cars its streets would give that the game does not have
 * (out past the slice's buildings, where a wall that blocks a space is missing), and `show`, the
 * game's show cars among the rest. Checked here: every car the game parks within the slice's reach
 * of the route is one the slice's streets give, to the same place, facing and model.
 * `lots`: the car parks the core fills with the game's own function after the kerb cars, as main.js
 * does: `landing`, Pier 3's landing lot (south-waterfront/landing-parking.mjs landingParkedCars on
 * the slice's decks), with how many cars it gives; checked here to give the game's own cars.
 */
function sliceParked(def, game, part, parking, distance, decks) {
  const edgeIds = new Set(part.roads.edges.map((e) => e.id));
  const rules = parking.rules.filter((rule) => edgeIds.has(rule.edge));
  // (the world and the roads as the core restores them from the slice's text)
  const text = JSON.parse(json({ format: SLICE_FORMAT, formatVersion: SLICE_FORMAT_VERSION, ...part }));
  const own = createParked(restoreWorld(text), text.roads, makeRoute(text.itinerary), { rules }, game.level);
  const byId = new Map(game.kerb.map((v) => [v.id, v]));
  const same = (v) => {
    const g = byId.get(v.id);
    return Boolean(g) && g.home.x === v.home.x && g.home.z === v.home.z && g.home.y === v.home.y && g.home.heading === v.home.heading
      && game.base.get(v.id) === v.model.id && g.seed === v.seed;
  };
  const kept = own.cars.filter(same), keptIds = new Set(kept.map((v) => v.id));
  // (the core draws each at its kerb on the ground's own plane: none may stand on a deck, which the game draws level)
  for (const v of kept) if (game.deckAt(v.home.x, v.home.z) != null) throw Error(`the game parks ${v.id} on a deck of the south waterfront, which the core does not have`);
  for (const g of game.kerb) {
    if (!keptIds.has(g.id) && distance(g.home.x, g.home.z) <= def.buffer)
      throw Error(`the game parks ${g.id} ${distance(g.home.x, g.home.z).toFixed(0)} m from the route, and the slice's streets do not give that car`);
  }
  // Pier 3's landing lot: when any of its cars is within the slice's reach, the core parks the whole
  // lot with the game's landingParkedCars on its own decks, which must give the game's cars.
  const lots = {};
  const lotIds = new Set();
  if (game.landing.some((g) => distance(g.home.x, g.home.z) <= def.buffer)) {
    const mine = thinParked(landingParkedCars(makeSouthDeck({ decks: JSON.parse(JSON.stringify(decks)) })), game.level);
    const lot = (v, model) => JSON.stringify([v.id, v.home.x, v.home.z, v.home.y, v.home.heading, v.seed, model, v.drawRange]);
    if (mine.length !== game.landing.length) throw Error(`Pier 3's landing: the slice's decks give ${mine.length} cars, the game's ${game.landing.length}`);
    mine.forEach((v, i) => {
      const g = game.landing[i];
      if (lot(v, v.model.id) !== lot(g, game.base.get(g.id))) throw Error(`Pier 3's landing: ${v.id} is not the game's car on the slice's decks: ${lot(v, v.model.id)} ${lot(g, game.base.get(g.id))}`);
      lotIds.add(v.id);
    });
    lots.landing = mine.length;
  }
  // (main.js vehicleSurface's drawLift lifts a car on Pier 45's bakery court apron; the core does not carry it, so no car it parks may stand there)
  for (const id of [...keptIds, ...lotIds]) {
    const v = game.cars.find((g) => g.id === id);
    if (game.drawLift(v.home.x, v.home.z) !== undefined) throw Error(`the game draws ${id} lifted on Pier 45's bakery court apron, which the core does not carry`);
  }
  return {
    rules,
    level: game.level,
    absent: own.cars.filter((v) => !keptIds.has(v.id)).map((v) => v.id),
    show: game.cars.filter((g) => g.show && (keptIds.has(g.id) || lotIds.has(g.id))).map((g) => ({ id: g.id, model: g.model.id, tint: g.tint, occupied: Boolean(g.occupied) })),
    count: kept.length,
    ...(lots.landing ? { lots } : {}),
  };
}

const pointDistance = (points, x, z) => points.reduce((b, [px, pz]) => Math.min(b, Math.hypot(px - x, pz - z)), Infinity);

/** The streets traffic drives (traffic.mjs DRIVABLE: named, of these kinds). */
const TRAFFIC_KINDS = ['residential', 'collector', 'arterial'];
const trafficStreet = (e) => Boolean(e.name) && TRAFFIC_KINDS.includes(e.kind) && e.points.length >= 2;

/** Is (x, z) on a street or within `margin` m of its kerb line? The streets' segments by 40 m cell. */
function streetBand(edges, margin) {
  const cell = 40, grid = new Map();
  for (const e of edges) {
    const r = (e.widthM ?? 12) / 2 + margin;
    for (let i = 0; i + 1 < e.points.length; i++) {
      const [ax, az] = e.points[i], [bx, bz] = e.points[i + 1];
      for (let cx = Math.floor((Math.min(ax, bx) - r) / cell); cx <= Math.floor((Math.max(ax, bx) + r) / cell); cx++)
        for (let cz = Math.floor((Math.min(az, bz) - r) / cell); cz <= Math.floor((Math.max(az, bz) + r) / cell); cz++) {
          const k = cx + ',' + cz;
          (grid.get(k) ?? grid.set(k, []).get(k)).push([ax, az, bx, bz, r]);
        }
    }
  }
  return (x, z) => {
    for (const [ax, az, bx, bz, r] of grid.get(Math.floor(x / cell) + ',' + Math.floor(z / cell)) ?? []) {
      const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
      const t = l2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)) : 0;
      if (Math.hypot(ax + dx * t - x, az + dz * t - z) <= r) return true;
    }
    return false;
  };
}

/** Does a closed outline (sampled every 2 m) come into the band? */
function outlineIn(band, ring) {
  for (let i = 0; i < ring.length; i++) {
    const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % ring.length];
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 2));
    for (let k = 0; k < n; k++) if (band(ax + (bx - ax) * k / n, az + (bz - az) * k / n)) return true;
  }
  return false;
}

/**
 * Which exits of a street graph lead nowhere, as traffic.mjs works it out before any street is
 * found blocked (its streetExits and deadExits; a drift guard holds this to the game's lines).
 * Only a check of the cut graph: the drive core runs the game's own module. Exits are named by
 * their edge and direction.
 */
function exitsOf(edges) {
  const exits = new Map();
  const add = (edge, reverse) => {
    const from = reverse ? edge.b : edge.a;
    if (!exits.has(from)) exits.set(from, []);
    exits.get(from).push({ edge, to: reverse ? edge.a : edge.b, key: edge.id + (reverse ? '<' : '>') });
  };
  for (const edge of edges) {
    if (!trafficStreet(edge)) continue;
    add(edge, false);
    if (!edge.oneway) add(edge, true);
  }
  const dead = new Set();
  for (let changed = true; changed; ) {
    changed = false;
    for (const list of exits.values()) for (const exit of list) {
      if (dead.has(exit)) continue;
      if ((exits.get(exit.to) ?? []).some((on) => on.edge !== exit.edge && !dead.has(on))) continue;
      dead.add(exit);
      changed = true;
    }
  }
  return { exits, dead: new Set([...dead].map((e) => e.key)) };
}

/**
 * Moving traffic (waterfront/traffic.mjs createTraffic, as main.js makes it): what the game's own
 * module needs, beyond the corridor, to give on this slice the traffic it gives in the whole city.
 *  - The street graph within `graph` m of the route, in the city's order, with the streets of
 *    every car's own first way (most of the 53 cars start far across the city and come to the
 *    streets round the player from there). Checked: the cars and their ways come out the same,
 *    and within `sure` m of the route no junction has lost an exit and no exit leads nowhere that
 *    leads on in the city, or the other way about (a cut street is a dead end, and the game never
 *    sends a car into one, so the cut must stand well beyond any exit a car's way ahead is read from).
 *  - The signals, the junction records (their stop lines) and the stop signs within `rules` m:
 *    intersections.mjs makeIntersections reads these. A car acts on a rule within 64 m of it.
 * The ground and the buildings out to `ground` m travel with the slice's tiles.
 */
function sliceTraffic(def, { loaded, world, roads, route, points, wide, markings, furniture, signals, held }) {
  const T = def.traffic;
  const game = createTraffic(world, route, roads, loaded.intersections, TRAFFIC_OPTIONS);
  const own = new Set([...route.streets.map((s) => s.id), ...game.vehicles.flatMap((v) => v.path.streets.map((s) => s.id))]);
  const fromSpine = (x, z) => pointDistance(points, x, z);
  const edges = roads.edges.filter((e) => own.has(e.id) || e.points.some(([x, z]) => fromSpine(x, z) <= T.graph));
  const nodeIds = new Set(edges.flatMap((e) => [e.a, e.b]));
  const graph = { nodes: roads.nodes.filter((n) => nodeIds.has(n.id)), edges };

  const city = exitsOf(roads.edges), cut = exitsOf(edges);
  for (const n of graph.nodes) {
    if (fromSpine(n.x, n.z) > T.sure) continue;
    const there = (city.exits.get(n.id) ?? []).map((e) => e.key), here = (cut.exits.get(n.id) ?? []).map((e) => e.key);
    if (there.join() !== here.join()) throw Error(`traffic: junction ${n.id}, ${fromSpine(n.x, n.z).toFixed(0)} m from the route, has lost an exit in the cut graph: widen slices.mjs traffic.graph`);
    for (const key of here) if (city.dead.has(key) !== cut.dead.has(key))
      throw Error(`traffic: exit ${key} at ${n.id}, ${fromSpine(n.x, n.z).toFixed(0)} m from the route, leads ${cut.dead.has(key) ? 'nowhere' : 'on'} in the cut graph and not in the city: widen slices.mjs traffic.graph`);
  }

  const near = (r) => wide(r.x, r.z) <= T.rules;
  const record = {
    cars: game.vehicles.length,
    roads: graph,
    signals: signals.signals.filter(near),
    junctions: markings.junctions.filter((r) => near(r) && !held.has(r.id)),
    stopSigns: furniture.stopSigns.filter(near).map((s) => s.id),
  };
  return { record, game };
}

/**
 * The Powell–Hyde cable car line as main.js makes it (`createCablecars(scene, { roads, ground, site:
 * turnaroundSite, ... })`, index.js `buildCableRoute(roads, ground, site)`, main.js's ground
 * roadGround) on the game's whole city, with each of its signals' phase groups from main.js's
 * intersections (core/cable-cars.mjs cableLineRecord). The line runs on Powell, Jackson, Hyde and
 * Washington, up to 1.7 km from the drive's ways and across the race's at Hyde & Bay, so the slice
 * carries the line itself, not those streets and their ground (the waiting lines stand on it at
 * Powell & Market: index.js lays them on that ground, so the record holds them laid).
 */
function cableCarsRecord(loaded) {
  const { world, roads, intersections } = loaded;
  const ground = (x, z) => roadGround(world, x, z);
  const route = buildCableRoute(roads, ground, turnaroundSite);
  return cableLineRecord(route, intersections.controls, ground);
}

function typed(v) {
  return v instanceof Float32Array ? 'Float32Array' : v instanceof Uint8Array ? 'Uint8Array' : v ? 'Array' : null;
}

/**
 * Which of WATER_SURVEYS put this tile's surveyedWater there, in the game's order. Each list of them
 * (WATER_SURVEY_ORDER, any of them left out) is applied to the tile without its survey; the one that
 * gives back the tile's own function (pier41), or a function that answers as the tile's does at every
 * point of a half-metre grid over the whole tile, names it (the clubs' shore and the level streets'
 * make their functions afresh). A list must answer somewhere on the tile, and the shortest wins.
 */
function waterSurveysOf(tile, levelWater) {
  const fn = tile.ground?.surveyedWater;
  if (!fn) return [];
  const bare = { ...tile, ground: { ...tile.ground, surveyedWater: undefined, neverSea: undefined } };
  const record = { levelWater };
  const lists = [];
  for (let m = 1; m < 1 << WATER_SURVEY_ORDER.length; m++) lists.push(WATER_SURVEY_ORDER.filter((_, i) => m >> i & 1));
  lists.sort((a, b) => a.length - b.length);
  const applied = lists.map((names) => {
    let t = bare;
    for (const name of names) t = WATER_SURVEYS[name](t, record);
    return [names, t.ground?.surveyedWater, t.ground?.neverSea];
  }).filter(([, f]) => f);
  const neverSea = Boolean(tile.ground.neverSea);
  for (const [names, f, never] of applied) if (f === fn && Boolean(never) === neverSea) return names;
  const step = 0.5, x0 = tile.ix * TILE, z0 = tile.iz * TILE;
  const same = (f) => {
    for (let z = z0; z <= z0 + TILE; z += step) for (let x = x0; x <= x0 + TILE; x += step) if (f(x, z) !== fn(x, z)) return false;
    return true;
  };
  const answers = (f) => {
    for (let z = z0; z <= z0 + TILE; z += step) for (let x = x0; x <= x0 + TILE; x += step) if (f(x, z) != null) return true;
    return false;
  };
  // (quick refusals on a 5 m grid first: most lists differ somewhere there)
  const roughly = (f) => {
    for (let z = z0; z <= z0 + TILE; z += 5) for (let x = x0; x <= x0 + TILE; x += 5) if (f(x, z) !== fn(x, z)) return false;
    return true;
  };
  for (const [names, f, never] of applied) if (Boolean(never) === neverSea && roughly(f) && answers(f) && same(f)) return names;
  throw Error(`tile ${tile.tileId} has a surveyedWater function the slice cannot name: add it to visionos/core/slice-world.mjs WATER_SURVEYS`);
}

function audioIds() {
  // The radio playlist and preference keys as the game declares them (waterfront/radio.js keeps
  // them in vite imports, so they are read from its source).
  const radio = readFileSync(new URL('waterfront/radio.js', root), 'utf8');
  const urls = new Map([...radio.matchAll(/^import (\w+) from '\.\/(assets\/radio\/[^']+\.mp3)\?url';$/gm)].map((m) => [m[1], 'waterfront/' + m[2]]));
  const list = radio.slice(radio.indexOf('const broadcasts = ['), radio.indexOf('];', radio.indexOf('const broadcasts = [')));
  // (an entry's third element is the song's trim, `trim.gain.value = broadcasts[index][2] ?? 1`: the
  // level that brings it to the others')
  const playlist = [...list.matchAll(/\['([^']+)', (\w+)(?:, (\.?\d[\d.]*))?\]/g)].map(([, title, name, trim]) => ({ title, file: urls.get(name), level: trim === undefined ? 1 : Number(trim) }));
  const entries = list.split('\n').filter((line) => /^\s*\['/.test(line)).length;
  if (playlist.length !== entries || playlist.some((t) => !t.file || !(t.level > 0))) throw Error(`waterfront/radio.js lists ${entries} songs, the slice read ${playlist.length}: read its broadcasts again`);
  const prefs = [...new Set([...radio.matchAll(/remembered\('(\w+)'/g)].map((m) => m[1]))];
  const hostKey = /localStorage\.getItem\('(bayFmHost)'\)/.exec(radio)?.[1];
  const guide = JSON.parse(readFileSync(new URL('waterfront/bay-fm/guide-lines.json', root), 'utf8'));
  const engine = JSON.parse(readFileSync(new URL('public/audio/engine/manifest.json', root), 'utf8'));
  return {
    bayFm: {
      playlist,
      hosts: Object.entries(guide.hosts).map(([id, h]) => ({ id, label: h.label, voiceName: h.voiceName })),
      // (the game's localStorage keys: bayFmOn music, bayFmVoice host lines, bayFmHost the host)
      preferences: { music: prefs.includes('bayFmOn') ? 'bayFmOn' : null, voice: prefs.includes('bayFmVoice') ? 'bayFmVoice' : null, host: hostKey ?? null },
    },
    guidePlaces: guide.places,
    engine: { taxi: RECORDED.four.set, sets: Object.fromEntries(Object.entries(engine.sets).map(([id, set]) => [id, {
      label: set.label, idleRpm: set.idleRpm, redlineRpm: set.redlineRpm,
      loops: set.loops.map((l) => ({ name: l.name, load: l.load, rpm: l.rpm, loopStartS: l.loopStartS, loopEndS: l.loopEndS, file: l.files?.mp3 ?? l.files?.ogg })),
    }])) },
  };
}

/** JSON, keeping negative zero (JSON.stringify writes -0 as 0; JSON.parse reads -0 back as -0). */
const NEG_ZERO = '__negative_zero__';
const json = (value) => JSON.stringify(value, (k, v) => (Object.is(v, -0) ? NEG_ZERO : v)).replaceAll(`"${NEG_ZERO}"`, '-0');
/**
 * The game's street props as placements ({ id, kind, x, z, height? }), in the order of its files. Since Dec 30 the game's world
 * holds them packed (src/sim/props.ts PropRows: columns in the order of their ids, world.mjs `result.world.props = tables.props`);
 * the slice keeps the placements its world is given (core/slice-world.mjs `world.props = slice.props`, which the game's
 * propIndexSteps takes as well), listed as the game's own propsFromStreetDetail lists them from the same corrected files, and
 * held here to the game's rows: the same props, places, kinds and tree heights, one for one.
 */
export async function gamePlacements(loaded) {
  const rows = loaded.world.props;
  if (Array.isArray(rows)) return rows;
  // (world.mjs prepareTablesSteps: `packedPropsSteps({ furniture, trees: hasForest(params) ? { ...trees, trees: [...trees.trees, ...forestProps()] } : trees, signs })`)
  const trees = await loaded.streetJson('street-trees.json');
  const list = propsFromStreetDetail({ trees: hasForest() ? { ...trees, trees: [...trees.trees, ...forestProps()] } : trees, furniture: await loaded.streetJson('street-furniture.json'), signs: await loaded.streetJson('street-signs.json') });
  const idOf = (name) => (typeof name === 'number' ? `tree:${name}` : name);
  if (list.length !== rows.names.length) throw new Error(`the game packs ${rows.names.length} props, its files list ${list.length}`);
  // (rows in id order, a tie in the order given: the files' order, as a stable sort leaves it)
  const sorted = list.map((p, n) => ({ p, n })).sort((a, b) => (a.p.id < b.p.id ? -1 : a.p.id > b.p.id ? 1 : a.n - b.n));
  sorted.forEach(({ p }, n) => {
    const s = rows.sorts[rows.sort[n]];
    const same = idOf(rows.names[n]) === p.id && rows.xs[n] === p.x && rows.zs[n] === p.z && s.kind === p.kind && (p.kind !== 'tree' || s.height === (p.height ?? 6));
    if (!same) throw new Error(`prop ${n}: the game packs ${idOf(rows.names[n])} ${s.kind} at ${rows.xs[n]}, ${rows.zs[n]}, the files list ${JSON.stringify(p)}`);
  });
  return list;
}

export async function exportSlice(id = 'embarcadero') {
  const def = SLICES[id];
  if (!def) throw Error('unknown slice ' + id);
  const read = (file) => readFileSync(new URL(file, tilesDir));
  const loaded = await loadWorld(async (url) => new Response(read(url.split('/').at(-1))));
  const { world, roads, route, lawns } = loaded;

  // The route, as the game builds it (world.mjs prepareWorld), from its plain itinerary.
  const itinerary = extendItinerary(buildItinerary(roads), roads);
  const rebuilt = makeRoute(itinerary);
  if (rebuilt.path.xs.length !== route.path.xs.length || rebuilt.path.xs.some((x, i) => x !== route.path.xs[i] || rebuilt.path.zs[i] !== route.path.zs[i]))
    throw Error('the exported itinerary does not rebuild the game route');

  // The opening race (its line is where the park ride starts).
  const crosswalks = (await loaded.streetJson('street-markings.json'))?.junctions ?? [];
  const race = openingRace(def, { roads, route, world, junctions: crosswalks });
  const park = def.parkRide ? parkRideOf(def, { loaded, route, finish: race.finish }) : null;
  // The game's other courses the drive races (each on its own route through the city).
  const others = (def.courses ?? []).map((id) => courseRace(id, { roads, route, world, junctions: crosswalks }));
  // The drive's ways: the course, the park ride on past its line, and the other courses, everything
  // below within reach of any.
  const points = [...spine(route, def.from, def.to), ...(park ? spine(park.way, 0, park.to) : []), ...others.flatMap((o) => spine(o.course.route, 0, o.course.route.length))];
  const reach = def.buffer;
  const distance = corridorDistance(points, reach + 40);

  // Tiles: every tile with ground within reach keeps its whole lattice; buildings within reach, and the highway's walls.
  // For the traffic (sliceTraffic), further out: the ground to its `ground` m, and there the
  // buildings that reach into a street, which a car driving the street can touch.
  const T = def.traffic ?? null;
  const wide = T ? corridorDistance(points, Math.max(T.ground, T.rules) + 60) : distance;
  const inStreet = T ? streetBand(roads.edges.filter((e) => trafficStreet(e) && e.points.some(([x, z]) => wide(x, z) <= T.ground + 40)), T.band) : () => false;
  const highwayWallIds = new Set(highwayWalls().map((b) => b.id));
  const tiles = [];
  let streetBuildings = 0;
  for (const tile of world.tiles) {
    const x0 = tile.ix * TILE, z0 = tile.iz * TILE;
    if (rectDistance(points, x0, z0, x0 + TILE, z0 + TILE) > Math.max(reach + 15, T?.ground ?? 0)) continue;
    const g = tile.ground;
    const buildings = tile.buildings.filter((b) => {
      if (lineDistance(distance, [...b.footprint, b.footprint[0]]) <= reach) return true;
      // (the Presidio's highway barriers, tunnel walls and columns, highway/index.mjs addHighwayWalls: every one on a kept
      // tile, so a car that drives up a ramp stays on its deck as in the game, world.level standing it there)
      if (highwayWallIds.has(b.id)) return true;
      if (!T || lineDistance(wide, [...b.footprint, b.footprint[0]]) > T.ground || !outlineIn(inStreet, b.footprint)) return false;
      streetBuildings++;
      return true;
    });
    // (a levelled tile's shore answers from the shipped ground's cells where its survey says nothing: road-level/index.mjs)
    const from = g && levelSource(g)?.from;
    const levelWater = from?.water ? { x0: from.x0, z0: from.z0, cellSizeM: from.cellSizeM, nx: from.nx, nz: from.nz, water: Array.from(from.water) } : null;
    tiles.push({
      tileId: tile.tileId, ix: tile.ix, iz: tile.iz,
      ground: g && {
        x0: g.x0, z0: g.z0, cellSizeM: g.cellSizeM, nx: g.nx, nz: g.nz,
        heights: Array.from(g.heights), heightsType: typed(g.heights),
        ...(g.water ? { water: Array.from(g.water), waterType: typed(g.water) } : {}),
      },
      buildings,
      ...(levelWater ? { levelWater } : {}),
      waterSurveys: waterSurveysOf(tile, levelWater),
    });
  }

  // Walls: the game's segments within reach, renumbered in order, with the game's own cells.
  const keep = new Map();
  world.walls.segments.forEach((w, k) => {
    if (lineDistance(distance, [[w.ax, w.az], [w.bx, w.bz]]) <= reach) keep.set(k, keep.size);
  });
  const segments = [...keep.keys()].map((k) => world.walls.segments[k]);
  const cells = [];
  for (const [key, list] of world.walls.cells) {
    const mapped = list.filter((k) => keep.has(k)).map((k) => keep.get(k));
    if (mapped.length) cells.push([key, mapped]);
  }

  const props = (await gamePlacements(loaded)).filter((p) => distance(p.x, p.z) <= reach);
  // Junction records (street-markings.json after the game's own corrections, world.mjs
  // prepareStreetDetail): the scene draws each junction's asphalt patch, crosswalks and stop bars
  // from them with the web game's renderer code (src/render/street-markings.ts).
  const markings = await loaded.streetJson('street-markings.json');
  const junctions = (markings?.junctions ?? []).filter((r) => distance(r.x, r.z) <= reach + 30);
  const routeEdges = new Set(itinerary.edges.map((e) => e.id));
  const edges = roads.edges.filter((e) => routeEdges.has(e.id) || lineDistance(distance, e.points) <= reach + 30);
  const nodeIds = new Set(edges.flatMap((e) => [e.a, e.b]));
  const sliceRoads = { ...roads, nodes: roads.nodes.filter((n) => nodeIds.has(n.id)), edges };
  const grass = lawns.grass.filter((g) => {
    const ring = g.rings?.[0] ?? [];
    let best = Infinity;
    for (let i = 0; i + 1 < ring.length; i += 2) best = Math.min(best, distance(ring[i], ring[i + 1]));
    return best <= reach;
  });

  const { decks, contacts: southContacts } = await southDeckRecord({ loaded, points, reach: def.buffer });
  const publicArt = await publicArtRecord({ loaded, points, reach: def.buffer });
  const placeContacts = await placeContactsRecord({ loaded, points, reach: def.buffer });
  const kit = await kitRecord({ loaded, points, reach: def.buffer });
  const parked = sliceParked(def, await gameParked(loaded), { tiles, walls: { segments, cells }, props, roads: sliceRoads, itinerary: { edges: itinerary.edges, districts: itinerary.districts } }, loaded.parking, distance, decks);

  // Moving traffic: the record, and the check that the game's module makes of it the game's cars
  // (each with its number, model, pace and first way, standing where the game starts it).
  let traffic = null;
  if (T) {
    const made = sliceTraffic(def, { loaded, world, roads, route, points, wide, markings, furniture: await loaded.streetJson('street-furniture.json'),
      signals: await loaded.streetJson('signals.json'), held: new Set(junctions.map((r) => r.id)) });
    traffic = made.record;
    const part = { format: SLICE_FORMAT, formatVersion: SLICE_FORMAT_VERSION, tiles, walls: { segments, cells }, props, roads: sliceRoads, markings: { junctions }, traffic };
    const { traffic: mine } = restoreTraffic(part, restoreWorld(part), route);
    const plan = (v) => JSON.stringify([v.id, v.kind, v.model.id, v.cruise, v.s, v.path.streets.map((s) => s.id), v.state.x, v.state.z, v.state.heading, v.state.speed]);
    if (mine.vehicles.length !== made.game.vehicles.length) throw Error(`traffic: ${mine.vehicles.length} cars on the slice's streets, ${made.game.vehicles.length} in the game`);
    mine.vehicles.forEach((v, i) => { if (plan(v) !== plan(made.game.vehicles[i])) throw Error(`traffic: ${v.id} is not the game's car on the slice's streets`); });
    traffic.streetBuildings = streetBuildings;
  }

  const kerbs = sideCurbRecord({ loaded, markings, sliceRoads, junctions, points,
    part: { format: SLICE_FORMAT, formatVersion: SLICE_FORMAT_VERSION, tiles, walls: { segments, cells }, props, roads: sliceRoads, markings: { junctions } } });

  const shore = shoreRecord(world, points, def.buffer);

  const finish = race.finish;
  const grid = race.grid.slots[OPENING_SLOT];
  const ground = (x, z) => meshGroundHeight(world, x, z);
  const landmarksDoc = JSON.parse(readFileSync(new URL('content/landmarks.json', root), 'utf8'));
  const landmarks = landmarksDoc.landmarks
    .map((entry) => ({ entry, place: placeLandmark(entry, ground) }))
    // (and, wherever they stand, the game's own skyline: the landmarks it places for the whole route, the
    // Golden Gate Bridge and Sutro Tower among them, waterfront/city/landmarks.js SKYLINE_LANDMARKS)
    .filter(({ entry, place }) => pointDistance(points, place.x, place.z) <= def.skylineRadius || SKYLINE_LANDMARKS.has(entry.id))
    .map(({ entry, place }) => ({ id: entry.id, model: place.url, x: place.x, y: place.y, z: place.z, rotationY: place.rotationY, scale: place.scale, replaces: place.replaces }));
  const sights = OPENING_SIGHTS.filter((s) => s.s >= def.from && s.s <= finish + 10);

  // The city tiles the scene exporter draws (public/tiles/sf/t*.glb), nearest first.
  const drawTiles = world.tiles
    .map((t) => ({ id: t.tileId, d: rectDistance(points, t.ix * TILE, t.iz * TILE, (t.ix + 1) * TILE, (t.iz + 1) * TILE) }))
    .filter((t) => t.d <= def.drawRadius && existsSync(new URL(t.id + '.glb', tilesDir)))
    .sort((a, b) => a.d - b.d || (a.id < b.id ? -1 : 1))
    .map((t) => t.id);

  const audio = audioIds();
  const corridorBox = points.reduce((b, [x, z]) => [Math.min(b[0], x), Math.min(b[1], z), Math.max(b[2], x), Math.max(b[3], z)], [Infinity, Infinity, -Infinity, -Infinity]);
  const slice = {
    format: SLICE_FORMAT,
    formatVersion: SLICE_FORMAT_VERSION,
    sliceId: id,
    sliceVersion: null,
    source: {
      exporter: 'visionos/tools/export-slice.mjs',
      commit: gitCommit(),
      simVersion: SIM_VERSION,
      files: Object.fromEntries(SOURCE_FILES.map((f) => ['public/tiles/sf/' + f, sha256(read(f))])),
      landmarks: sha256(readFileSync(new URL('content/landmarks.json', root))),
    },
    drive: {
      ...def,
      finish,
      grid: { x: grid.x, z: grid.z, heading: grid.heading, s: grid.s },
      corridor: corridorBox.map((v) => Math.round(v)),
      sights,
      // (the park ride's way, as the game routes it: its streets in order, how far the slice carries the city along it, and its length)
      ...(park ? { parkRide: { ...def.parkRide, streets: park.way.streets.map((street) => street.id), to: park.to, length: park.way.length } } : {}),
    },
    constants: {
      dt: DT, simVersion: SIM_VERSION,
      car: { ...CAR }, course: { start: COURSE.start, onRoute: COURSE.onRoute, jump: COURSE.jump, wrongWay: COURSE.wrongWay, slot: COURSE.slot },
      respawn: { ...RESPAWN }, help: { ...HELP }, curb: { height: CURB_HEIGHT, baseLift: CURB_BASE_LIFT },
    },
    race,
    // (the game's other courses the drive races, slices.mjs `courses`)
    courses: others.map((o) => o.record),
    itinerary: { edges: itinerary.edges, districts: itinerary.districts },
    tiles,
    walls: { segments, cells, shore: { segs: shore.segs, cells: shore.cells }, corridors: shore.corridors },
    props,
    roads: sliceRoads,
    parked,
    // (the kerbs kept clear of parked cars on every drive: main.js clearKerbCars)
    kerbClear: kerbClearZones(),
    ...(traffic ? { traffic } : {}),
    lawns: { ...lawns, grass },
    markings: { junctions },
    // (the streets meeting the slice's at their corners, and those corners' junctions: for the side streets' kerbs)
    kerbs,
    // (the south waterfront's walkable decks within reach of the course, the parts of the game's plan of them: for the tyres)
    decks,
    // (the south waterfront's lamp posts, benches, bollards and railings whose cells the drive can reach: what the cab meets there)
    southContacts,
    // (the public art the drive can see or meet: what the cab meets of it, and where the game shows which model)
    publicArt,
    // (the solid pieces of the city's own places along the drive's ways, as each place keeps them: what the cab meets there)
    placeContacts,
    // (the game's street furniture kit within reach of the drive's ways: the benches, bins, racks, cabinets and shelter the cab meets and knocks about)
    kit,
    // (the Powell–Hyde cable car line, which the race crosses at Hyde & Bay: built on the whole city as main.js builds it)
    cableCars: cableCarsRecord(loaded),
    // (the Marina harbour's grade: the ground under its walkways as it was before the game graded it, for the game's own model of them)
    harbor: harborRecord({ world, heldTiles: new Set(tiles.map((t) => t.tileId)) }),
    landmarks,
    render: { tiles: drawTiles },
    audio: {
      ...audio,
      guidePlaces: audio.guidePlaces.filter((p) => pointDistance(points, p.x, p.z) <= p.radius + 150),
    },
    // The game's credits (its menu's list and the pages that list links to), for the launcher.
    credits: gameCredits(),
  };
  // (the water's edge, checked where the drive can take the cab: out to where it turns it back,
  // its nose, and the farthest the game looks for a dry place to put it back, respawnNearWater's 26 m and dryCabPose's 4 m)
  slice.walls.shore.checked = checkWater(world, restoreWorld(slice), points, Math.ceil(def.buffer * 0.7 + 3 + 26 + 5));
  if (park) checkParkRide(slice, park);
  checkCourses(slice, others, route);
  // (the harbour's walkways and railing, out to where the drive turns the cab back, and a car's length past)
  slice.harbor.checked = await checkHarbor({ loaded, slice, points, out: Math.ceil(def.buffer * 0.7 + 3) });
  // (the version is the content's own hash, so the app and the tests can tell two exports apart)
  slice.sliceVersion = sha256(json({ ...slice, source: { ...slice.source, commit: null } })).slice(0, 16);
  return slice;
}

export const serialize = (slice) => json(slice) + '\n';

if (import.meta.url === `file://${process.argv[1]}`) {
  const id = process.argv.find((a) => a.startsWith('--slice='))?.slice(8) ?? 'embarcadero';
  const slice = await exportSlice(id);
  const file = SLICE_FILE(id);
  if (process.argv.includes('--check')) {
    const committed = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
    if (committed?.sliceVersion !== slice.sliceVersion) {
      console.error(`${fileURLToPath(file)} is stale: committed ${committed?.sliceVersion ?? 'none'}, fresh ${slice.sliceVersion}. Run node visionos/tools/export-slice.mjs`);
      process.exit(1);
    }
    console.log('slice up to date', slice.sliceVersion);
  } else {
    writeFileSync(file, serialize(slice));
    console.log('wrote', fileURLToPath(file), slice.sliceVersion, (serialize(slice).length / 1e6).toFixed(2), 'MB',
      'tiles', slice.tiles.length, 'buildings', slice.tiles.reduce((n, t) => n + t.buildings.length, 0),
      'walls', slice.walls.segments.length, 'props', slice.props.length, 'edges', slice.roads.edges.length,
      'parked', slice.parked.count, 'rules', slice.parked.rules.length, 'absent', slice.parked.absent.length, 'show', slice.parked.show.length, 'lots', JSON.stringify(slice.parked.lots ?? {}),
      'traffic', slice.traffic ? `${slice.traffic.cars} cars, ${slice.traffic.roads.edges.length} edges, ${slice.traffic.signals.length} signals, ${slice.traffic.junctions.length} more junctions, ${slice.traffic.stopSigns.length} stop signs, ${slice.traffic.streetBuildings} street buildings` : 'none',
      'landmarks', slice.landmarks.map((l) => l.id).join(','), 'draw tiles', slice.render.tiles.length);
  }
}
