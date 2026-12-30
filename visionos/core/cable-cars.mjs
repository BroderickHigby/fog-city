// The Powell–Hyde cable car line (waterfront/cable-car) for the drive core: the game's own service
// (service.mjs stepCableCars) on the line its route.mjs builds, run as its index.js runs it for
// main.js: the cars' fixed circles for the cab's step (`nearby`), the points along each car the
// traffic gives way to (`yieldPoints`), one fixed tick (`update`), a race's hold on the street
// (`setHold`), a new drive (`reset`), the bell and the wheels' clatter (`events`), and the people its
// draw places: each car's riders (`riderLayout`), the crews at the tables (`crew`) and the waiting
// lines (`cableQueues`). index.js draws with three.js, which the core has not, so its few lines of
// glue are mirrored here and held to it by the drift guard, and
// visionos/tests/cable-cars.spec-node.mjs runs index.js itself beside this.
//
// The line runs up to 1.7 km from the drive's ways and crosses the race's at Hyde & Bay, so a
// slice carries the line as the game builds it on its whole city (export-slice.mjs `cableCars`:
// the path every metre, its crossings, stops, signals and tables, and each signal's phase group),
// not the line's streets and ground; a whole-city context builds it with route.mjs itself.
import { buildCableRoute, poseAt } from '../../waterfront/cable-car/route.mjs';
import { initialCableState, stepCableCars, cablePose, tableHeadings } from '../../waterfront/cable-car/service.mjs';
import { signalPhase } from '../../src/sim/traffic-signals.ts';
import * as turnaroundSite from '../../waterfront/hyde-pier/turnaround-site.mjs';
import { atob as atobHere, btoa as btoaHere } from './base64.mjs';

/**
 * index.js's distances (`const NEAR_M = 170, PEOPLE_M = 140, VIEW_M = 1400`: the near car within
 * nearM of the viewer, its riders, crews and the waiting lines within peopleM, the line drawn at all
 * while the viewer is within viewM of its slot), main.js's reach for the points the traffic gives
 * way to (`Math.abs(p.x - car.x) < 260 && Math.abs(p.z - car.z) < 260`), and model.js's car
 * (`CAR`: height) and index.js's ROOF_CLEAR (a body this far over the roof passes above it).
 */
export const CABLE_CARS = Object.freeze({ nearM: 170, peopleM: 140, viewM: 1400, yieldM: 260, carHeight: 3.2, roofClear: 0.1 });
/**
 * Each car in cableCarsPacked(), as index.js draws it: its body on the slot (cablePose, lifted by
 * makeLift), `inbound` (1 when it shows the Powell & Market board: on a table, the leg it leaves on
 * once it has turned), `pushing` (1 while the crew push it round on a table: its gripman and
 * conductor step off and two crew push at its ends), `table` (the table it stands on, an index in
 * CABLE_CAR_TABLES, or -1) and its speed.
 */
export const CABLE_CAR_FIELDS = Object.freeze(['x', 'y', 'z', 'heading', 'pitch', 'inbound', 'pushing', 'table', 'v']);
export const CABLE_CAR_TABLES = Object.freeze(['powell', 'hyde']);
/**
 * index.js's people (draw: `addPerson(kind, matrix, clothes, skin, idx)`), each one of model.js's two
 * figures (`personParts`: standing, seated) tinted by two colours: `clothes`, a place in model.js's
 * CLOTHES or CABLE_PEOPLE.uniform for UNIFORM (the gripman, the conductor and the table crews), and
 * `skin`, a place in SKIN. A car's riders stand in its frame (`riderLayout`, the same for a car
 * every tick): `crew` 1 for the gripman and the conductor, who step off while the car is pushed
 * round on a table. The waiting lines stand where the line's record puts them; the crews pushing a
 * car round and those idle at a table's edge change with the tick (cableCarCrew), each drawn while
 * its anchor (ax, az: the car pushed, the table, or the person in line) is within peopleM.
 */
export const CABLE_PEOPLE = Object.freeze({ kinds: Object.freeze(['stand', 'sit']), clothes: 10, skin: 6, uniform: 10 });
export const CABLE_RIDER_FIELDS = Object.freeze(['kind', 'x', 'y', 'z', 'yaw', 'clothes', 'skin', 'crew']);
export const CABLE_QUEUE_FIELDS = Object.freeze(['x', 'y', 'z', 'yaw', 'clothes', 'skin']);
export const CABLE_CREW_FIELDS = Object.freeze(['clothes', 'skin', 'x', 'y', 'z', 'yaw', 'pitch', 'ax', 'az']);

/** index.js makeLift: the rail top over the drawn ground, the street or the raised Hyde & Beach platform. */
export function makeLift(site) {
  const [hx, hz] = site.turntable;
  return (x, z) => {
    const d = Math.hypot(x - hx, z - hz);
    const w = d < 44 ? 1 : d > 60 ? 0 : 1 - (d - 44) / 16;
    return 0.245 + 0.205 * w;
  };
}

/** index.js hash: a car's riders, picked by its id and their place. */
function hash(a, b) {
  let h = (a * 374761393 + b * 668265263) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return (h >>> 8) / 16777216;
}

/** index.js riderLayout: riders of one car in local coordinates, [kind, x, y, z, yaw, role]. */
export function riderLayout(id) {
  const out = [['stand', 0, 0.72, -2.32, 0, 'gripman'], ['stand', 0.38, 0.72, 3.78, -Math.PI / 2, 'conductor']];
  let k = 0;
  for (const s of [-1, 1]) {
    for (const z of [-3.55, -2.95, -2.35, -1.75, -1.15]) if (hash(id, k++) < 0.72) out.push(['sit', s * 0.98, 1.08, z, s > 0 ? -Math.PI / 2 : Math.PI / 2, 'rider']);
    for (const z of [-3.25, -1.95, -0.85, 3.25]) if (hash(id, k++) < 0.55) out.push(['stand', s * 1.43, 0.49, z, s > 0 ? -Math.PI / 2 + 0.5 * s : Math.PI / 2 + 0.5 * s, 'board']);
  }
  return out;
}

/**
 * CABLE_RIDER_FIELDS of car `id`'s riders, as index.js draw tints them: the gripman and the
 * conductor in UNIFORM, the others `CLOTHES[(c.id * 7 + k * 3) % CLOTHES.length]`, each
 * `SKIN[(c.id * 5 + k) % SKIN.length]` (k: the rider's place in the layout).
 */
export function cableRiders(id) {
  const out = [];
  riderLayout(id).forEach(([kind, x, y, z, yaw, role], k) => {
    const uniform = role === 'gripman' || role === 'conductor';
    out.push(CABLE_PEOPLE.kinds.indexOf(kind), x, y, z, yaw, uniform ? CABLE_PEOPLE.uniform : (id * 7 + k * 3) % CABLE_PEOPLE.clothes, (id * 5 + k) % CABLE_PEOPLE.skin, uniform ? 1 : 0);
  });
  return out;
}

/** index.js's waiting lines as it lays them out, word for word: [{ x, z, y, yaw }], before draw turns each. */
export function queuePoints(route, site, ground) {
  const queues = [];
  {
    const q = site.queue;
    let left = 0.4, made = 0;
    for (let i = 1; i < q.length && made < 11; i++) {
      const a = q[i - 1], b = q[i], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const ux = (b[0] - a[0]) / l, uz = (b[1] - a[1]) / l;
      for (; left < l && made < 11; left += 0.92, made++) {
        const x = a[0] + ux * left - uz * 0.75, z = a[1] + uz * left + ux * 0.75;
        queues.push({ x, z, y: ground(x, z) + 0.38, yaw: -Math.atan2(-ux, uz) });
      }
      left -= l;
    }
    const pt = route.tables.find((t) => t.id === 'powell'), p = poseAt(route, 6);
    for (let k = 0; k < 9; k++) {
      const x = pt.x - p.tz * -7.2 + p.tx * (2 + k * 0.9), z = pt.z + p.tx * -7.2 + p.tz * (2 + k * 0.9);
      queues.push({ x, z, y: ground(x, z) + 0.2, yaw: -Math.atan2(-p.tx, p.tz) });
    }
  }
  return queues;
}

/**
 * The waiting lines as index.js lays them out (CABLE_QUEUE_FIELDS: at most 11 along the Hyde &
 * Beach queue rail, nine on the west side of Powell at Market), on main.js's ground, each turned as
 * draw turns it (`qp.yaw + Math.sin(k * 2.3) * 0.4`) and tinted `CLOTHES[(k * 3 + 1) % ...]`,
 * `SKIN[(k * 2) % ...]`.
 */
export function cableQueues(route, site, ground) {
  const queues = queuePoints(route, site, ground);
  const out = [];
  queues.forEach((qp, k) => out.push(qp.x, qp.y, qp.z, qp.yaw + Math.sin(k * 2.3) * 0.4, (k * 3 + 1) % CABLE_PEOPLE.clothes, (k * 2) % CABLE_PEOPLE.skin));
  return out;
}

const atobOf = () => (typeof globalThis.atob === 'function' ? globalThis.atob : atobHere);
const btoaOf = () => (typeof globalThis.btoa === 'function' ? globalThis.btoa : btoaHere);
/** A Float64Array as base64 of its little-endian bytes (exactly: every double as it is). */
export function doublesToBase64(values) {
  const bytes = new Uint8Array(Float64Array.from(values).buffer);
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoaOf()(text);
}
export function base64ToDoubles(text) {
  const raw = atobOf()(text), bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return new Float64Array(bytes.buffer);
}

/**
 * The slice's record of the line: route.mjs buildCableRoute's own result, its path as doubles, and
 * for each signal the phase group main.js's intersections give its approach (traffic-signals.ts
 * signalAspect: `control.approaches.get(edge)`, `control.groupCount`, `control.greenSeconds`), or
 * null where the junction has none (signalAspect answers null there).
 */
export function cableLineRecord(route, controls, ground) {
  const p = route.path;
  return {
    source: 'waterfront/cable-car/route.mjs buildCableRoute(roads, ground, site), main.js: ground roadGround, site hyde-pier/turnaround-site.mjs',
    path: { xs: doublesToBase64(p.xs), zs: doublesToBase64(p.zs), ys: doublesToBase64(p.ys), s: doublesToBase64(p.s), length: p.length, outbound: p.outbound, count: p.count },
    crossings: route.crossings, stops: route.stops, signals: route.signals, tables: route.tables,
    length: route.length, outbound: route.outbound, legs: route.legs,
    phases: route.signals.map((sg) => {
      const control = controls?.get(sg.node), group = control?.approaches.get(sg.edge);
      return control && group !== undefined ? { group, groupCount: control.groupCount, ...(control.greenSeconds !== undefined ? { greenSeconds: control.greenSeconds } : {}) } : null;
    }),
    // (index.js: the waiting lines on main.js's ground, which a slice has not at Powell & Market)
    queues: cableQueues(route, turnaroundSite, ground),
  };
}

/** The line from a slice's record: { route (as buildCableRoute gives it), phases }. */
export function restoreCableLine(record) {
  const p = record.path;
  const path = { xs: base64ToDoubles(p.xs), zs: base64ToDoubles(p.zs), ys: base64ToDoubles(p.ys), s: base64ToDoubles(p.s), length: p.length, outbound: p.outbound, count: p.count };
  const route = { path, crossings: record.crossings, stops: record.stops, signals: record.signals, tables: record.tables, length: record.length, outbound: record.outbound, legs: record.legs };
  return { route, phases: record.phases, queues: record.queues };
}

/** The line on a whole city, as main.js builds it: `createCablecars(scene, { roads, ground, site: turnaroundSite, ... })`. */
export function cityCableLine(roads, ground, controls) {
  const route = buildCableRoute(roads, ground, turnaroundSite);
  return restoreCableLine(cableLineRecord(route, controls, ground));
}

/**
 * The service as index.js runs it. line: { route, phases } (restoreCableLine or cityCableLine);
 * ground(x, z): main.js `ground` (roadGround), for the roof a body may pass over.
 */
export function createCableCars(line, { ground }) {
  const { route, phases } = line;
  const lift = makeLift(turnaroundSite);
  const headings = tableHeadings(route);
  const phaseOf = new Map(route.signals.map((sg, i) => [sg.node + '|' + sg.edge, phases[i]]));
  // (main.js: `aspect: (node, edge) => signalAspect(intersections.controls, node, edge, simTick)`)
  const aspectAt = (tick) => (node, edge) => {
    const phase = phaseOf.get(node + '|' + edge);
    return phase ? signalPhase(node, phase.group, tick, phase.groupCount, phase.greenSeconds).aspect : null;
  };
  let state = initialCableState(route, { cars: 6 }), railHold = null, events = [], time = 0;
  const lastBell = new Map(), lastClack = new Map();
  // (index.js draw: the heading each table's deck was last turned to; its mesh starts at the departure heading)
  const tablesTurn = {};
  const P = route.path;
  // (index.js poseOf: the service's pose lifted to the rail top)
  const poseOf = (c) => {
    const p = cablePose(route, c, headings);
    return { ...p, y: p.y + lift(p.x, p.z) };
  };
  // (index.js poses: once per service state, as nearby runs for every collision query of a tick)
  let poseState = null, poseList = [];
  function poses() {
    if (poseState !== state) { poseList = state.cars.map(poseOf); poseState = state; }
    return poseList;
  }
  // (index.js ends createCablecars with one draw, `draw({ x: 0, z: 0 }, 0)`: each table's deck takes
  // the heading of a car standing on it as the game loads)
  const turnTables = () => { const list = poses(); state.cars.forEach((c, i) => { if (c.mode === 'table') tablesTurn[c.table.id] = list[i].heading; }); };
  turnTables();
  function trackDistance(x, z) {
    let best = Infinity;
    for (let i = 0; i < P.count; i += 6) { const d = (P.xs[i] - x) ** 2 + (P.zs[i] - z) ** 2; if (d < best) best = d; }
    return Math.sqrt(best);
  }
  // (index.js view's `api.trackDistance(o.x, o.z) < VIEW_M`, answered at the first slot within reach:
  // the same answer, without the rest of the path's slots on a tick that has one near)
  function trackWithin(x, z, m) {
    const m2 = m * m;
    for (let i = 0; i < P.count; i += 6) if ((P.xs[i] - x) ** 2 + (P.zs[i] - z) ** 2 < m2) return true;
    return false;
  }
  return {
    route,
    get state() { return state; },
    lift,
    /** CABLE_QUEUE_FIELDS for each of the waiting lines (the line's record; none in an old one). */
    queues: line.queues ?? [],
    /** index.js nearby: fixed circles for the cab's step, each car within reach (rail-bound, it does not yield). */
    nearby(point) {
      const out = [];
      for (const p of poses()) {
        if (Math.abs(p.x - point.x) > 30 || Math.abs(p.z - point.z) > 30) continue;
        for (const a of [-3.15, -1.05, 1.05, 3.15]) {
          const x = p.x + p.tx * a, z = p.z + p.tz * a;
          if (point.y !== undefined && point.y > ground(x, z) + lift(x, z) + CABLE_CARS.carHeight + CABLE_CARS.roofClear) continue;
          out.push({ x, z, r: 1.24, person: false });
        }
      }
      return out;
    },
    /** index.js yieldPoints: points along each car body for traffic to yield to (as it yields to people). */
    yieldPoints() {
      const out = [], list = poses();
      for (let i = 0; i < list.length; i++) {
        const p = list[i], c = state.cars[i];
        for (const a of [-4, 0, 4]) out.push({ x: p.x + p.tx * a, z: p.z + p.tz * a, heading: p.heading, v: c.v, cable: true });
      }
      return out;
    },
    /** index.js setHold: a race holds the street where held(x, z) is true (null: no hold). */
    setHold(fn) { railHold = typeof fn === 'function' ? fn : null; },
    /**
     * index.js update, one fixed tick: vehicles [{ x, z, r }], people [{ x, z }], the tick main.js
     * has counted (simTick, for the signals), no player at the grip.
     */
    update({ dt, vehicles, people, tick }) {
      state = stepCableCars(route, state, { dt, vehicles, people, aspect: aspectAt(tick), driven: null, held: railHold });
      const list = poses();
      for (let i = 0; i < state.cars.length; i++) {
        const c = state.cars[i], p = list[i];
        if ((lastBell.get(c.id) ?? c.bell) < c.bell) events.push({ kind: 'bell', id: c.id, x: p.x, y: p.y, z: p.z, count: c.bell - lastBell.get(c.id) });
        if ((lastClack.get(c.id) ?? c.clack) < c.clack) events.push({ kind: 'clack', id: c.id, x: p.x, y: p.y, z: p.z, v: c.v });
        lastBell.set(c.id, c.bell);
        lastClack.set(c.id, c.clack);
      }
      if (events.length > 40) events = events.slice(-40);
    },
    /** index.js events: the sounds since the last call. */
    events() { const out = events; events = []; return out; },
    trackDistance,
    /**
     * index.js view(observer): the line is drawn while the viewer is within viewM of its slot, and
     * then each table's deck takes the heading of a car standing on it. Called once a drawn frame
     * in the game; here once a tick with the cab, after the tick.
     */
    view(observer, dt = 0) {
      // (index.js view: `time += dt`, the crews' bob, whether or not the line is drawn)
      time += dt;
      if (!trackWithin(observer.x, observer.z, CABLE_CARS.viewM)) return false;
      turnTables();
      return true;
    },
    /**
     * The tables' decks (each one's heading, in CABLE_CAR_TABLES' order) and the crews as index.js
     * draw places them after the last view: two pushing each car round at its ends while its table
     * turns (bobbing as they push, leant into it), and two idle at each table's edge, either side of
     * its deck, while no car turns on it (CABLE_CREW_FIELDS, anchored at the car and the table).
     */
    crew() {
      const out = CABLE_CAR_TABLES.map((id) => tablesTurn[id] ?? headings[id].depart);
      const list = poses();
      state.cars.forEach((c, i) => {
        const p = list[i];
        if (!(c.mode === 'table' && c.table.phase === 'turn')) return;
        for (const end of [-1, 1]) {
          const lz = end * 4.55, lx = end * 0.95, h = p.heading;
          const wx = p.x + Math.cos(h) * lx - Math.sin(h) * lz, wz = p.z + Math.sin(h) * lx + Math.cos(h) * lz;
          // Tangent of the end's path as the car turns clockwise.
          const rx = wx - p.x, rz = wz - p.z, tx = -rz, tz = rx, face = Math.atan2(tx, -tz);
          const bob = Math.abs(Math.sin(time * 3.2 + end)) * 0.03;
          // (draw: `e.set(-0.32, -face, 0, 'YXZ')` at (wx, p.y + 0.0 + bob, wz))
          out.push(CABLE_PEOPLE.uniform, (c.id + end + 2) % CABLE_PEOPLE.skin, wx, p.y + 0.0 + bob, wz, -face, -0.32, p.x, p.z);
        }
      });
      for (const t of route.tables) {
        const busy = state.cars.some((c) => c.mode === 'table' && c.table.id === t.id && c.table.phase === 'turn');
        if (busy) continue;
        // (draw: the deck's mesh at ground + lift - 0.012, turned `rotation.y = -tablesTurn[t.id]`)
        const y = t.y + lift(t.x, t.z) - 0.012, rotation = -(tablesTurn[t.id] ?? headings[t.id].depart);
        for (const k of [0, 1]) {
          const a = rotation + Math.PI / 2 + k * Math.PI + 0.35;
          const x = t.x + Math.cos(a) * 5.4, z = t.z + Math.sin(a) * 5.4;
          out.push(CABLE_PEOPLE.uniform, (k + 3) % CABLE_PEOPLE.skin, x, y, z, a, 0, t.x, t.z);
        }
      }
      return out;
    },
    /** Each table's deck heading as index.js last turned it (its mesh starts at the departure heading). */
    tableHeadings() { return CABLE_CAR_TABLES.map((id) => tablesTurn[id] ?? headings[id].depart); },
    /** CABLE_CAR_FIELDS for each car. */
    packed() {
      const out = [], list = poses();
      state.cars.forEach((c, i) => {
        const p = list[i];
        // (index.js draw: `const inbound = c.mode === 'table' ? (c.table.id === 'hyde') === (c.table.turn > 0.5) : c.s > route.outbound;`)
        const inbound = c.mode === 'table' ? (c.table.id === 'hyde') === (c.table.turn > 0.5) : c.s > route.outbound;
        const pushing = c.mode === 'table' && c.table.phase === 'turn';
        out.push(p.x, p.y, p.z, p.heading, p.pitch, inbound ? 1 : 0, pushing ? 1 : 0, c.mode === 'table' ? CABLE_CAR_TABLES.indexOf(c.table.id) : -1, c.v);
      });
      return out;
    },
    /** index.js reset: the cars spaced round the line again, as the game loaded them. */
    reset() { state = initialCableState(route, { cars: 6 }); lastBell.clear(); lastClack.clear(); events = []; },
  };
}
