// The Powell–Hyde cable car service (pure, plain-JSON state, fixed ticks; no three.js or DOM).
//
//   const state0 = initialCableState(route, { cars: 6 });
//   const state1 = stepCableCars(route, state0, { dt, vehicles, people, aspect, driven });
//
// A car runs on the cable at 4.25 m/s. Every tick it takes the lowest of these speeds:
//   cable speed; a braking curve to its next corner stop; to the turntable; to the car ahead
//   (14.5 m centre to centre, so 6 m between bumpers); to the terminal zone while another car
//   holds it; to a red or yellow signal (the same signal phases the streetcars and the cab
//   obey, src/sim/traffic-signals.ts); and to anything on the rails ahead (a vehicle or a
//   person), 2.5 m short of it.
// At a turntable the car stops on the deck, the crew turn it through a half turn by hand and
// it waits for its riders before it rolls off on the other track.
// The player can hold the grip (driven = { id, grip, brake }): the car then follows the grip
// and the brake, but the car ahead, the terminal zone and anything on the rails still stop it.

import { CABLE_SPEED, poseAt } from './route.mjs';

export const SERVICE = Object.freeze({
  cableSpeed: CABLE_SPEED,
  accel: 0.55, // grip take-up
  brake: 1.0, // service brake
  maxBrake: 2.8, // track brake
  gap: 14.5, // centre to centre (car 8.6 m)
  zone: 46, // terminal interlock either side of a table
  halfLength: 4.3,
  halfWidth: 1.22,
  clearance: 1.75, // half the swept width with riders on the running boards
  lookahead: 34,
  settle: 3,
  turn: 22,
  board: 18,
});

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const wrap = (s, L) => ((s % L) + L) % L;
const curve = (d, b) => Math.sqrt(Math.max(0, 2 * b * d));

/** Cars spaced evenly round the cycle; the first stands on the Hyde & Beach table. */
export function initialCableState(route, { cars = 6 } = {}) {
  const L = route.length, list = [];
  for (let k = 0; k < cars; k++) {
    const s = wrap(route.outbound + (k * L) / cars, L);
    list.push(carAt(route, k + 1, s));
  }
  return { tick: 0, cars: list, holds: { signal: 0, car: 0, zone: 0, obstacle: 0 } };
}

/** One car at cycle distance s (snapped onto a table when within 2 m of one). */
export function carAt(route, id, s, turn = null) {
  const L = route.length;
  const table = route.tables.find((t) => Math.min(Math.abs(wrap(s - t.s, L)), Math.abs(wrap(t.s - s, L))) < 2);
  const car = { id, s: table ? (table.s === 0 ? L : table.s) : s, v: table ? 0 : CABLE_SPEED, mode: 'run', t: 0, served: -1, hold: '', bell: 0, clack: 0, table: null, gripped: true };
  if (table) {
    car.mode = 'table';
    car.table = { id: table.id, phase: turn === null ? 'settle' : 'turn', t: turn === null ? SERVICE.settle : SERVICE.turn * (1 - turn), turn: turn ?? 0 };
  }
  return car;
}

/** Arrival and departure headings at each table (the car turns from one to the other). */
export function tableHeadings(route) {
  const out = {};
  for (const t of route.tables) {
    const arrive = t.s === 0 ? route.length - 0.01 : t.s - 0.01, depart = t.s === 0 ? 0.01 : t.s + 0.01;
    out[t.id] = { arrive: poseAt(route, arrive).heading, depart: poseAt(route, depart).heading };
  }
  return out;
}

/** Turn progress (0..1) eased as two people push: slow start, steady walk, slow stop. */
export const easeTurn = (u) => u * u * (3 - 2 * u);

/** A car's world pose: on a table the heading follows the turn. */
export function cablePose(route, car, headings = tableHeadings(route)) {
  if (car.mode === 'table') {
    const t = route.tables.find((k) => k.id === car.table.id), h = headings[t.id];
    const base = poseAt(route, car.table.id === 'powell' ? 0.01 : t.s + 0.01);
    // Turn clockwise from the arrival heading to the departure heading.
    let sweep = wrap(h.depart - h.arrive, Math.PI * 2);
    if (sweep < 0.3) sweep += Math.PI * 2;
    const heading = h.arrive + sweep * easeTurn(car.table.turn);
    return { ...base, x: t.x, z: t.z, heading, pitch: 0, tx: Math.sin(heading), tz: -Math.cos(heading), turning: car.table.phase === 'turn' };
  }
  return poseAt(route, car.s);
}

function nextStop(route, car) {
  const stops = route.stops;
  for (let k = 0; k < stops.length; k++) {
    if (k === car.served) continue;
    if (stops[k].s > car.s - 0.35) return k;
  }
  return -1;
}

function zoneOf(route, s) {
  const L = route.length;
  for (const t of route.tables) {
    const d = Math.min(wrap(s - t.s, L), wrap(t.s - s, L));
    if (d <= SERVICE.zone) return t.id;
  }
  return null;
}

/**
 * Distance along the path to the first obstacle on the rails ahead, or Infinity.
 * obstacles: [{ x, z, r }] (r: the obstacle's half size).
 */
function obstacleAhead(route, car, pose, obstacles, reach) {
  let best = Infinity;
  const near = obstacles.filter((o) => Math.abs(o.x - pose.x) < reach + 6 && Math.abs(o.z - pose.z) < reach + 6);
  if (!near.length) return best;
  const L = route.length;
  const legEnd = car.s <= route.outbound ? route.outbound : L;
  for (let d = SERVICE.halfLength - 1; d <= reach; d += 1.25) {
    if (car.s + d > legEnd + 0.5) break;
    const p = poseAt(route, wrap(car.s + d, L));
    for (const o of near) {
      const dx = o.x - p.x, dz = o.z - p.z;
      const across = Math.abs(dx * -p.tz + dz * p.tx), along = dx * p.tx + dz * p.tz;
      if (across < SERVICE.clearance + (o.r ?? 0.3) && Math.abs(along) < 0.8 + (o.r ?? 0.3)) { best = Math.min(best, d - SERVICE.halfLength); }
    }
    if (best < Infinity) break;
  }
  return best;
}

/**
 * One fixed tick. input: { dt, vehicles: [{x,z,r}], people: [{x,z}], aspect(node, edge) ->
 * 'green' | 'yellow' | 'red' | null, driven: { id, grip, brake } | null }.
 */
/** A race's hold on the street: looked for this far past the braking distance, this far ahead of a stop; stopped this far short (m). */
export const CABLE_HOLD = Object.freeze({ look: 30, dwell: 40, short: 6 });
/** Metres from the car's grip to the first point `held` along its line, within `reach`; Infinity if none. */
export function cableHeldAhead(route, s, reach, held) {
  for (let d = 0; d <= reach; d += 4) { const p = poseAt(route, ((s + d) % route.length + route.length) % route.length); if (held(p.x, p.z)) return d; }
  return Infinity;
}
/**
 * True when a car's grip or its rear half (grip − SERVICE.halfLength) stands where `held` is true: a car a
 * race finds on its course (race/hills.mjs) drives on out of it on its own line, past its stops and
 * signals, and only then waits. (A car stopped short of the course has only its nose near it: it waits.)
 */
export function cableInHold(route, s, held) {
  for (let d = -SERVICE.halfLength; d <= 1e-9; d += SERVICE.halfLength / 4) { const p = poseAt(route, ((s + d) % route.length + route.length) % route.length); if (held(p.x, p.z)) return true; }
  return false;
}
export function stepCableCars(route, state, input = {}) {
  // held(x, z): true where a race holds the street (race/rail-hold.mjs): a car stops short of it, at
  // its stop when it is there, and goes on once it is clear. Without it nothing changes.
  const { dt = 1 / 60, vehicles = [], people = [], aspect = () => null, driven = null, held = null } = input;
  const L = route.length, S = SERVICE;
  const holds = { ...state.holds };
  const order = state.cars.map((c, i) => ({ c, i })).sort((a, b) => a.c.s - b.c.s);
  const obstacles = vehicles.concat(people.map((p) => ({ x: p.x, z: p.z, r: 0.35 })));
  const cars = state.cars.map((c) => ({ ...c, table: c.table && { ...c.table } }));
  const zones = {};
  for (const c of state.cars) { const z = zoneOf(route, c.s); if (z) (zones[z] ??= []).push(c.id); }

  order.forEach(({ c: before, i }, k) => {
    const car = cars[i];
    const ahead = order[(k + 1) % order.length].c;
    let gap = order.length > 1 ? wrap(ahead.s - before.s, L) : Infinity;
    if (order.length > 1 && gap === 0) gap = L;
    const player = driven && driven.id === car.id ? driven : null;
    car.hold = '';

    if (car.mode === 'table') {
      const tb = car.table;
      tb.t -= dt;
      if (tb.phase === 'turn') tb.turn = clamp(1 - tb.t / S.turn, 0, 1);
      if (tb.t <= 0) {
        if (tb.phase === 'settle') { tb.phase = 'turn'; tb.t = S.turn; }
        else if (tb.phase === 'turn') { tb.phase = 'board'; tb.t = S.board; tb.turn = 1; }
        else {
          // Roll off on the other track.
          car.mode = 'run';
          car.s = tb.id === 'powell' ? 0.02 : route.outbound + 0.02;
          car.table = null;
          car.v = 0;
          car.served = -1;
          car.bell += 2;
        }
      }
      return;
    }
    // (a car the race found on its course: no stop, no signal holds it there)
    const inside = Boolean(held) && !player && cableInHold(route, car.s, held);
    if (car.mode === 'dwell') {
      car.t -= dt;
      if (inside) { car.mode = 'run'; car.hold = 'clearing'; car.bell += 2; return; }
      const stop = route.stops[car.served];
      const red = stop && signalRed(aspect, stop, 0, 0);
      if (red) { car.hold = 'signal'; holds.signal++; }
      const raced = held && cableHeldAhead(route, car.s, CABLE_HOLD.dwell, held) < Infinity;
      if (raced) car.hold = 'race';
      if (car.t <= 0 && !red && !raced && gap - S.gap > 1) { car.mode = 'run'; car.bell += 2; }
      return;
    }

    // Running.
    const pose = poseAt(route, wrap(car.s, L));
    const limits = [];
    const want = player ? (player.grip ? S.cableSpeed : 0) : S.cableSpeed;
    limits.push([want, player ? (player.brake ? 'brake' : player.grip ? '' : 'released') : '']);
    // The table at the end of this leg.
    const legEnd = car.s < route.outbound ? route.outbound : L;
    const toTable = legEnd - car.s;
    limits.push([curve(toTable - 0.05, S.brake) + (toTable > 0.4 ? 0.15 : 0), 'table']);
    // Corner stops (the player skips them when holding the grip).
    const k2 = nextStop(route, car);
    const stop = k2 >= 0 ? route.stops[k2] : null;
    if (stop && !player && !inside && stop.s < legEnd) limits.push([curve(stop.s - car.s, S.brake) + 0.12, 'stop']);
    // The car ahead.
    if (gap < Infinity) limits.push([curve(gap - S.gap, S.brake), 'car']);
    // A race on the street ahead: stop short of it.
    if (held && !inside) {
      const d = cableHeldAhead(route, car.s, car.v * car.v / (2 * S.brake) + CABLE_HOLD.look, held);
      if (d < Infinity) limits.push([curve(d - CABLE_HOLD.short, S.brake), 'race']);
    }
    // The terminal zone.
    const entering = route.tables.map((t) => {
      const ts = t.s === 0 ? L : t.s, entry = ts - S.zone;
      return { t, d: entry - car.s };
    }).find((e) => e.d > -0.5 && e.d < 60);
    if (entering && (zones[entering.t.id] ?? []).some((id) => id !== car.id)) limits.push([curve(entering.d - 0.5, S.brake), 'zone']);
    // Signals (the player at the grip keeps to them as well).
    for (const sg of inside ? [] : route.signals) {
      const d = sg.s - car.s;
      if (d < -0.3 || d > 70) continue;
      if (signalRed(aspect, sg, d, car.v)) { limits.push([curve(d, S.brake), 'signal']); break; }
    }
    // Anything on the rails.
    const reach = Math.min(S.lookahead, car.v * car.v / (2 * S.brake) + 12);
    const obstacle = obstacleAhead(route, car, pose, obstacles, reach);
    if (obstacle < Infinity) limits.push([curve(obstacle - 2.5, S.maxBrake), 'obstacle']);

    let target = Infinity, why = '';
    for (const [v, w] of limits) if (v < target) { target = v; why = w; }
    target = Math.max(0, target);
    const brakeHard = why === 'obstacle' || why === 'car' || why === 'zone';
    if (player?.brake) target = Math.min(target, Math.max(0, car.v - S.brake * dt));
    car.v = car.v < target ? Math.min(target, car.v + S.accel * dt) : Math.max(target, car.v - (brakeHard ? S.maxBrake : S.brake * 1.6) * dt);
    if (target < 0.05 && why && why !== 'stop' && why !== 'table' && why !== '') {
      car.hold = why;
      if (holds[why] !== undefined && car.v < 0.05) holds[why]++;
    }
    const prev = car.s;
    let next = car.s + car.v * dt;
    // Never past the car ahead, a stop, a table or an obstacle.
    if (inside) car.hold = 'clearing';
    if (stop && !player && !inside && prev <= stop.s && next >= stop.s - 0.3 && car.v < 0.5) {
      next = stop.s;
      car.v = 0;
      car.mode = 'dwell';
      car.t = stop.dwell;
      car.served = k2;
    } else if (stop && next > stop.s + 0.3) car.served = k2;
    if (next >= legEnd - 0.3 && car.v < 0.6) {
      next = legEnd;
      car.v = 0;
      car.mode = 'table';
      const t = route.tables.find((tb) => (tb.s === 0 ? L : tb.s) === legEnd);
      car.table = { id: t.id, phase: 'settle', t: S.settle, turn: 0 };
    }
    if (gap < Infinity) next = Math.min(next, prev + Math.max(0, gap - S.gap));
    next = Math.min(next, legEnd);
    // Clatter over each street crossing the front truck passes.
    for (const cr of route.crossings) if (prev + 2.2 < cr.s && next + 2.2 >= cr.s) car.clack++;
    car.s = next;
    if (car.mode === 'table' && car.table.id === 'powell') car.s = L;
    car.gripped = car.v > 0.1 || (player ? player.grip : true);
  });
  // Wrap the cycle: a car on the Powell table sits at L until it rolls off at 0.
  return { tick: state.tick + 1, cars, holds };
}

function signalRed(aspect, sg, d, v) {
  const a = aspect(sg.node, sg.edge);
  if (a === 'red') return true;
  // Yellow: stop if it can do so at the service brake.
  return a === 'yellow' && v * v / (2 * SERVICE.brake) < d + 0.5;
}

/** Plain summary for info(): each car's place, speed, mode and hold reason. */
export function cableInfo(route, state) {
  return state.cars.map((c) => {
    const p = poseAt(route, wrap(c.s, route.length));
    return { id: c.id, s: +c.s.toFixed(2), v: +c.v.toFixed(2), mode: c.mode, hold: c.hold, table: c.table && { ...c.table, t: +c.table.t.toFixed(2), turn: +c.table.turn.toFixed(3) },
      x: +p.x.toFixed(1), z: +p.z.toFixed(1), y: +p.y.toFixed(1), leg: c.s < route.outbound ? 'outbound' : 'inbound' };
  });
}

/** Centre-to-centre spacing (m along the cycle) from each car to the car ahead. */
export function spacings(route, state) {
  const s = state.cars.map((c) => c.s).sort((a, b) => a - b), L = route.length;
  return s.map((v, i) => wrap((s[(i + 1) % s.length] - v), L) || L);
}
