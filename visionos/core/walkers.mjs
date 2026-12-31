// The people who walk the side streets' pavements and the Ferry Building's market hall (main.js
// `neighborhoodWalkers`: waterfront/promenade/neighborhood-walks.mjs createNeighborhoodWalkers over
// the side streets' kerb stream, the Ferry Building forecourt's apron height, and the café patios'
// and bike-share docks' footprints for fixtures). The game's own module walks them here, over the
// drive's own stream of side-street kerbs (core/side-curbs.mjs) and the slice's city.
//
// A stretch of pavement is walked where its chunk's strips and what stands on them (the buildings'
// walls, the posts and trees) let a person through: the slice holds the city only `buffer` m
// either side of the course, so a chunk further out can have other strips or fewer obstacles, and
// its walkers other stretches. The people record keeps the chunks where the slice gives the game's
// own walks (visionos/tools/export-people.mjs walkersRecord, every chunk the drive can stream
// checked against the game's on the whole city); a walker of any other chunk is stepped as the
// game steps them, so that the rest keep the game's ticks, but is not handed on: not drawn, heard
// or kept clear of. Walkers never meet each other, so the rest are the game's own to the bit.
//
// What they step round: the game's café patios (patio-layer.js) and bike-share docks
// (bike-share-layer.js), browser layers that draw them, place them as the camera comes near and
// give their `footprints()`. Their placing is mirrored here, without the drawing, under a drift
// guard (visionos/tests/drift-guard.spec-node.mjs): the patios' plan and the docks' stations are
// the record's (the game's own planPatios and stations.json); the docks are planned by the game's
// own planBikeStations over the stream's live chunks. The page updates them once a drawn frame
// with its camera; here once a tick with the cab, after the walkers' step, as the frame follows it.
// Pure data and the game's modules: no three.js, no DOM.
import { createNeighborhoodWalkers } from '../../waterfront/promenade/neighborhood-walks.mjs';
import { planBikeStations, planReach, STATION_LENGTH_M } from '../../waterfront/bike-share-placements.mjs';
import { PATIO_HIDE_M } from '../../waterfront/patio-placements.mjs';
import { CURB_HEIGHT } from '../../waterfront/curbs.mjs';
import { circleBlocked } from '../../src/sim/world.ts';

/**
 * The walkers a side-street chunk lays out (neighborhood-walks.mjs localRoutes: two ids a chunk,
 * `10_000_000 + 2 * ((cx + 512) * 1024 + cz + 512) + n`, and on a main street up to MAIN_WALKERS more,
 * `20_000_000 + MAIN_WALKERS * ((cx + 512) * 1024 + cz + 512) + n`); the market's and the resident blocks'
 * people have ids below them.
 */
export const LOCAL_WALKER_IDS = Object.freeze({ from: 10_000_000, perChunk: 2, span: 1024, shift: 512, mainFrom: 20_000_000, mainPerChunk: 4 });
/** The chunk key ("cx,cz", the stream's) of a side-street walker's id, or null for anyone else. */
export function walkerChunk(id) {
  if (!(id >= LOCAL_WALKER_IDS.from)) return null;
  const onMain = id >= LOCAL_WALKER_IDS.mainFrom;
  const k = onMain ? Math.floor((id - LOCAL_WALKER_IDS.mainFrom) / LOCAL_WALKER_IDS.mainPerChunk) : Math.floor((id - LOCAL_WALKER_IDS.from) / LOCAL_WALKER_IDS.perChunk);
  return `${Math.floor(k / LOCAL_WALKER_IDS.span) - LOCAL_WALKER_IDS.shift},${(k % LOCAL_WALKER_IDS.span) - LOCAL_WALKER_IDS.shift}`;
}

/** bike-share-layer.js: stations within PLAN_M of the camera are planned. */
export const BIKE_PLAN_M = 260;

/**
 * The bike-share docks as bike-share-layer.js places them (its replan and footprints, without the
 * models): `stations` (stations.json's), `lengths` (bike-share.json's, as the layer reads them),
 * `routeSegments` (the route's kerbs), `stream` (the side streets' kerbs).
 */
export function createBikeDocks({ stations = [], lengths = STATION_LENGTH_M } = {}, { routeSegments = [], stream } = {}) {
  let planKey = '', laying = 0, frame = 0;
  const placed = new Map(); // station id -> { plan, laying } (laying: which laying of the sidewalks it was last planned on)
  function replan(position) {
    if (!stations.length) return;
    const chunks = stream?.liveChunks?.() ?? [];
    const key = chunks.map((c) => c.key).sort().join(';') + '|' + Math.round(position.x / 64) + ',' + Math.round(position.z / 64);
    if (key === planKey) return;
    planKey = key;
    const segments = [];
    for (const chunk of chunks) segments.push(...chunk.segments);
    for (const seg of routeSegments) if ((seg.a.x - position.x) ** 2 + (seg.a.z - position.z) ** 2 < (BIKE_PLAN_M + 40) ** 2) segments.push(seg);
    const near = (st) => (st.x - position.x) ** 2 + (st.z - position.z) ** 2 < BIKE_PLAN_M * BIKE_PLAN_M;
    const plan = planBikeStations(segments, stations, { near, lengths });
    const keep = new Set();
    for (const st of plan.stations) {
      keep.add(st.id);
      const old = placed.get(st.id);
      if (old && old.plan.file === st.file && Math.hypot(old.plan.x - st.x, old.plan.z - st.z) < 0.05) { old.laying = laying; continue; }
      placed.set(st.id, { plan: st, laying });
    }
    // A station whose curb left the live chunks keeps its spot while it is still near. One that the sidewalks laid again have no room for goes,
    // as soon as all the squares of street that its plan depends on are drawn: behind the cab that can be long after they were laid.
    const drawn = new Set(chunks.map((c) => c.key));
    const lost = ({ laying: then, plan: { station: { x, z }, len } }) => {
      if (then === laying) return false;
      const reach = planReach(len), square = (at) => Math.floor(at / 64);
      for (let cx = square(x - reach); cx <= square(x + reach); cx++) for (let cz = square(z - reach); cz <= square(z + reach); cz++) if (!drawn.has(cx + ',' + cz)) return false;
      return true;
    };
    for (const [id, entry] of placed) if (!keep.has(id) && (!near(entry.plan) || lost(entry))) placed.delete(id);
  }
  return {
    /** Once a drawn frame, with the camera (here the cab). */
    update(position) {
      if (frame++ % 15 === 0) replan(position);
    },
    placed: () => [...placed.values()].map((e) => e.plan),
    /**
     * The sidewalks were laid again (bike-share-layer.js refresh, main.js afterFullWorld, once the
     * game's whole city has come in after its start area): the rows are planned again at the next
     * look. The drive's slice is whole from the start and never asks.
     */
    refresh() { planKey = ''; laying++; },
    /** Circles ({x, z, reach}) along each placed station's dock row, for other layers to keep clear of. */
    footprints() {
      const out = [];
      for (const { plan: st } of placed.values()) {
        // Local +X (the dock row) in the world is (cos yaw, -sin yaw); see bike-share-placements.mjs.
        const ux = Math.cos(st.yaw), uz = -Math.sin(st.yaw), n = Math.max(2, Math.ceil(st.len / 1.4));
        for (let i = 0; i <= n; i++) {
          const a = -st.len / 2 + (st.len * i) / n;
          out.push({ x: st.x + ux * a, z: st.z + uz * a, reach: 1.1, kind: 'bike-share' });
        }
      }
      return out;
    },
  };
}

/**
 * The café patios as patio-layer.js places them (its write's probe checks and footprints, without
 * the models): `plan` (the game's patio-plan.json: patio-placements.mjs on storefronts.json with the
 * Hillstone terrace's tables, made ahead by patio-plan.mjs), `sidewalk(x, z)` (the stone top or null: the
 * route's kerbs, then the stream's), `blocked(x, z, r)` (a building there), `moving()` (main.js
 * `knocks.moving()`: a knocked thing still in motion, which has the layer write again each frame),
 * `changes()` (the knockables' count of strikes and resets, knocks.changes: a change dirties the layer).
 */
export function createPatios(plan = [], { sidewalk, blocked, moving, changes } = {}) {
  let dirty = true, frame = 0, walled = 0, seen = 0;
  const placed = new Map(); // key -> y once its probes pass, false while they fail
  const last = { x: Infinity, z: Infinity };
  // A neighbour's facade can stand proud of the shop's own wall: a set there would sit inside it.
  function inWall(p) {
    if (!blocked) return false;
    const tx = Math.cos(-p.yaw), tz = Math.sin(-p.yaw), r = 0.15;
    const n = Math.max(1, Math.ceil((p.width - 2 * r) / 0.4));
    for (let i = 0; i <= n; i++) {
      const a = -p.width / 2 + r + ((p.width - 2 * r) * i) / n;
      if (blocked(p.x + tx * a, p.z + tz * a, r)) return true;
    }
    return false;
  }
  // Sidewalk probe: every probe on stone, within 0.35 m of the centre's stone top.
  function level(p) {
    if (p.floorY !== undefined) return p.floorY;
    if (p.lane) {
      const y = sidewalk(p.level.x, p.level.z);
      return y == null ? false : y - CURB_HEIGHT;
    }
    const ys = p.probes.map((q) => sidewalk(q.x, q.z)), kerb = ys.slice(3);
    if (kerb.some((y) => y == null)) return false;
    if (inWall(p)) { walled++; return false; }
    const y = kerb[1];
    return ys.every((v) => v == null || Math.abs(v - y) < 0.35) ? y : false;
  }
  function write(position) {
    for (const p of plan) {
      const d2 = (p.x - position.x) ** 2 + (p.z - position.z) ** 2;
      if (d2 > PATIO_HIDE_M ** 2) continue;
      if (!placed.has(p.key) || placed.get(p.key) === false) { placed.set(p.key, level(p)); }
    }
    last.x = position.x;
    last.z = position.z;
    dirty = false;
  }
  return {
    /** Once a drawn frame, with the camera (here the cab). */
    update(position) {
      if (!plan.length) return;
      // (patio-layer.js: `if (knocks && seen !== knocks.changes()) { seen = knocks.changes(); dirty = true; ... }`, the rest
      // of that block draws a knocked group's pieces)
      if (changes && seen !== changes()) { seen = changes(); dirty = true; }
      // Failed probes are checked again on each write: curb chunks stream in as the camera moves.
      if (frame++ % 60 === 0) dirty = true;
      if (dirty || moving?.() || (position.x - last.x) ** 2 + (position.z - last.z) ** 2 > 16) write(position);
    },
    /** key -> the set's stone top, or false where its probes failed (checked ones only). */
    placed: () => new Map(placed),
    /**
     * The layer's source of knockables (patio-layer.js since Dec 24, `knocks?.add({ near(point, reach) { ... } })`): each set
     * placed on its stone within reach, whole. (The layer offers a group, a row of tables or a bar corner, piece by piece once its
     * close-up model has loaded and its pieces are found, splitPieces; until then whole, as here. No group stands by the drive:
     * visionos/tests/patio.spec-node.mjs.)
     */
    near(point, reach) {
      const out = [];
      for (const p of plan) {
        const y = placed.get(p.key);
        if (y === undefined || y === false || Math.abs(p.x - point.x) > reach + 3.5 || Math.abs(p.z - point.z) > reach + 3.5) continue;
        out.push({ key: p.key, kind: p.kind, x: p.x, z: p.z, y, yaw: p.yaw });
      }
      return out;
    },
    walled: () => walled,
    /** Circles ({x, z, reach}) over every patio that is shown or not checked yet, for the furniture plan. */
    footprints() {
      const out = [];
      for (const p of plan) {
        if (placed.get(p.key) === false) continue;
        const tx = Math.cos(-p.yaw), tz = Math.sin(-p.yaw), n = Math.max(1, Math.ceil(p.width / 1.2));
        for (let i = 0; i <= n; i++) {
          const a = -p.width / 2 + (p.width * i) / n;
          out.push({ x: p.x + tx * a, z: p.z + tz * a, reach: Math.max(0.6, p.depth / 2) + 0.2, kind: 'patio' });
        }
      }
      return out;
    },
  };
}

/**
 * The walkers over the drive: `record` (the people record's `walkers`: the chunks kept, the
 * patios' plan, the docks' stations), `stream` (the side streets' kerbs), `world` (the slice's),
 * `routeSegments` (the route's kerbs, `curbs.segments`), `apronHeight` (the Ferry Building
 * forecourt's, forecourt.height), `sidewalk(x, z)` (main.js: `curbTop(x, z) ?? curbs.stream.stoneTop(x, z)`),
 * `moving()` and `changes()` (the knockables', as main.js hands the patio layer its `knocks`).
 * Returns { step(car, dt): those in sight now (main.js `residents`), nearby(point): main.js's
 * neighborhoodWalkers.nearby, frame(position): the patios' and docks' frame, reset(),
 * fixtures(): what they step round now, docks, patios, walkers: the game's module }.
 */
export function createStreetWalkers(record, { stream, world, routeSegments, apronHeight, sidewalk, moving, changes }) {
  const docks = createBikeDocks(record.bike ?? {}, { routeSegments, stream });
  const patios = createPatios(record.patios ?? [], { sidewalk, blocked: (x, z, r) => circleBlocked(world, x, z, r), moving, changes });
  // (main.js: `fixtures: () => [...(bikeShare?.footprints() ?? []), ...(patio?.footprints() ?? [])]`)
  const fixtures = () => [...docks.footprints(), ...patios.footprints()];
  // (main.js: `main: low || params.get('busy') === '0' ? null : new Set(roads.edges.filter(e => MAIN_STREETS.has(e.name)).map(e => e.id))`,
  // the record's as far as its chunks go; none in a record from before it)
  const walkers = createNeighborhoodWalkers(stream, world, { apronHeight, fixtures, main: record.main ? new Set(record.main) : null });
  const kept = new Set(record.chunks ?? []);
  const held = (id) => {
    const chunk = walkerChunk(id);
    return chunk === null || kept.has(chunk);
  };
  let people = [];
  return {
    /** main.js: `const residents=neighborhoodWalkers?.step(walking.player ?? car,car,walking.player,DT) ?? [];` */
    step(car, dt) {
      people = walkers.step(car, car, null, dt).filter((p) => held(p.id));
      return people;
    },
    /** Those in sight after the last step. */
    get people() { return people; },
    nearby: (point) => walkers.nearby(point).filter((o) => held(o.id)),
    frame(position) {
      docks.update(position);
      patios.update(position);
    },
    /** main.js restart: `neighborhoodWalkers?.reset();` (the page's layers keep what they placed). */
    reset() {
      walkers.reset();
      people = [];
    },
    fixtures, docks, patios, walkers, held,
    /** The station models' nodes a car moves (tools/game-walkers.mjs bikeStationModels), for core/bike-share.mjs; none in a record from before them. */
    bikeModels: record.bike?.models ?? null,
  };
}
