// The Powell–Hyde cable car line (waterfront/cable-car) for the drive core: the game's own service
// (service.mjs stepCableCars) on the line its route.mjs builds, run as its index.js runs it for
// main.js: the cars' fixed circles for the cab's step (`nearby`), the points along each car the
// traffic gives way to (`yieldPoints`), one fixed tick (`update`), a race's hold on the street
// (`setHold`), a new drive (`reset`), the bell and the wheels' clatter (`events`). index.js draws
// with three.js, which the core has not, so its few lines of glue are mirrored here and held to it
// by the drift guard, and visionos/tests/cable-cars.spec-node.mjs runs index.js itself beside this.
//
// The line runs up to 1.7 km from the drive's ways and crosses the race's at Hyde & Bay, so a
// slice carries the line as the game builds it on its whole city (export-slice.mjs `cableCars`:
// the path every metre, its crossings, stops, signals and tables, and each signal's phase group),
// not the line's streets and ground; a whole-city context builds it with route.mjs itself.
import { buildCableRoute } from '../../waterfront/cable-car/route.mjs';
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

/** index.js makeLift: the rail top over the drawn ground, the street or the raised Hyde & Beach platform. */
export function makeLift(site) {
  const [hx, hz] = site.turntable;
  return (x, z) => {
    const d = Math.hypot(x - hx, z - hz);
    const w = d < 44 ? 1 : d > 60 ? 0 : 1 - (d - 44) / 16;
    return 0.245 + 0.205 * w;
  };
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
export function cableLineRecord(route, controls) {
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
  };
}

/** The line from a slice's record: { route (as buildCableRoute gives it), phases }. */
export function restoreCableLine(record) {
  const p = record.path;
  const path = { xs: base64ToDoubles(p.xs), zs: base64ToDoubles(p.zs), ys: base64ToDoubles(p.ys), s: base64ToDoubles(p.s), length: p.length, outbound: p.outbound, count: p.count };
  const route = { path, crossings: record.crossings, stops: record.stops, signals: record.signals, tables: record.tables, length: record.length, outbound: record.outbound, legs: record.legs };
  return { route, phases: record.phases };
}

/** The line on a whole city, as main.js builds it: `createCablecars(scene, { roads, ground, site: turnaroundSite, ... })`. */
export function cityCableLine(roads, ground, controls) {
  const route = buildCableRoute(roads, ground, turnaroundSite);
  return restoreCableLine(cableLineRecord(route, controls));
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
  let state = initialCableState(route, { cars: 6 }), railHold = null, events = [];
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
  return {
    route,
    get state() { return state; },
    lift,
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
    view(observer) {
      if (trackDistance(observer.x, observer.z) >= CABLE_CARS.viewM) return false;
      turnTables();
      return true;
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
