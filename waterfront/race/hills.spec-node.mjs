// LC_ALL=C node --test waterfront/race/hills.spec-node.mjs
// Course 5, Russian Hill (race/hills.mjs): the lap on the real hill streets and across the cable car line,
// its jumps (each throws the race taxi at race pace, lands it on the street, upright, with little speed
// lost), and the cable cars held safely for it: a car the race finds on the course drives out of it, and
// none stands in it when the field gets there.
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import { loadRaceCity } from './field-table.mjs';
import { HILLS_JUMPS, HILLS_GRADE } from './hills.mjs';
import { makeCar } from '../../src/sim/car.ts';
import { carLimits, stepCarBody } from './car-step.mjs';
import { RACE_TUNES } from './tune.mjs';
import { raceAutopilot } from './autopilot.mjs';
import { restingSuspension, wheelSupports, } from '../suspension.mjs';
import { upright } from './course.mjs';
import { railHoldFor } from './rail-hold.mjs';
import { GO_TICK } from './state.mjs';
import * as site from '../hyde-pier/turnaround-site.mjs';
import { buildCableRoute, poseAt } from '../cable-car/route.mjs';
import { initialCableState, stepCableCars, cableInHold } from '../cable-car/service.mjs';
import { meshGroundHeight } from '../../src/sim/world.ts';

const city = await loadRaceCity();
const { world, roads, ground } = city;
const hills = city.courses.find((c) => c.id === 'hills');
const roadsJson = JSON.parse(fs.readFileSync(new URL('../../public/tiles/sf/roads.json', import.meta.url)));

test('course 5 runs Russian Hill: Bay St, Polk St, Filbert St over Hyde St and down the steepest block, Taylor St; one lap, the legal way', () => {
  assert.equal(hills.closed, true); assert.equal(hills.laps, 1);
  assert.ok(hills.lapLength > 2500 && hills.lapLength < 3200, hills.lapLength.toFixed(0));
  const names = hills.route.lap.streets.map((st) => st.name);
  for (const n of ['Bay St', 'Polk St', 'Filbert St', 'Taylor St']) assert.ok(names.includes(n), n);
  // (Filbert St from Hyde St to Leavenworth St is one way, east, down the hill: the lap takes it that way)
  const steep = roadsJson.edges.find((e) => e.id === 'c5511000');
  assert.ok(steep.oneway && hills.route.lap.streets.some((st) => st.id === steep.id));
  const at = hills.route.lap.streets.find((st) => st.id === steep.id).s;
  const p = hills.route.lap.at(at + 5), a = steep.points[0], b = steep.points.at(-1);
  assert.ok((b[0] - a[0]) * Math.sin(p.heading) + (b[1] - a[1]) * -Math.cos(p.heading) > 0, 'the legal way');
  // the lap crosses the cable car line (Hyde St) twice: at Bay St and at the crest of Filbert St
  const cable = buildCableRoute(roads, (x, z) => meshGroundHeight(world, x, z), site);
  const crossings = [];
  for (let s = 0; s < hills.lapLength; s += 2) {
    const q = hills.route.lap.at(s);
    let near = Infinity;
    for (let k = 0; k < cable.length; k += 3) { const c = poseAt(cable, k); near = Math.min(near, Math.hypot(c.x - q.x, c.z - q.z)); if (near < 2) break; }
    if (near < 2 && !crossings.some((t) => Math.abs(t - s) < 60)) crossings.push(s);
  }
  assert.equal(crossings.length, 2, 'crossings at ' + crossings.join(', '));
  assert.ok(crossings[0] > 380 && crossings[0] < 470 && crossings[1] > 1520 && crossings[1] < 1580, crossings.join(', '));
  // and climbs more than 80 m from the flat by the Wharf to the crest
  let lo = Infinity, hi = -Infinity;
  for (let s = 0; s < hills.lapLength; s += 10) { const q = hills.route.lap.at(s), h = ground(q.x, q.z); lo = Math.min(lo, h); hi = Math.max(hi, h); }
  assert.ok(hi - lo > 80, (hi - lo).toFixed(1) + ' m');
  assert.ok(HILLS_GRADE.kerb >= 0.5);
});

/** The race taxi towed at v to `tow` m short of metre a, then free at race throttle to metre b. */
function overJump(a, b, v, tow = 120) {
  const DT = 1 / 60, tune = RACE_TUNES.taxi, wheels = ['pavement', 'pavement', 'pavement', 'pavement'], tire = () => 0;
  const road = { grip: 1, drag: 0, dragRight: 0, dragRear: 0, soft: 0, wheels }, r = hills.route;
  const s0 = a - tow, p0 = r.at(s0, r.lane(s0));
  let car = { ...makeCar(p0.x, p0.z, p0.heading, ground(p0.x, p0.z)), speed: v }, susp = restingSuspension(wheelSupports(car, tire));
  let s = s0, air = 0, flights = [], walls = 0, edge = -Infinity, before = v, lost = 0, tipped = false;
  for (let t = 0; t < 60 * 20 && s < b; t++) {
    const near = r.nearest(car.x, car.z, s); s = near.s;
    if (s < a) { const k = v / Math.max(1, Math.hypot(car.speed, car.lateral ?? 0)); car = { ...car, speed: car.speed * k, lateral: (car.lateral ?? 0) * k }; }
    const input = raceAutopilot(r, car, near, { lateral: 17, cruise: v, drift: false, boost: false });
    ({ car, suspension: susp } = stepCarBody({ world, car, input: { throttle: input.throttle, steer: input.steer, brake: s < a ? 0 : input.brake, actions: 0 }, suspension: susp,
      limits: carLimits(car, susp, wheels, 0, { manual: true, tune }), roadFeel: road, tireHeight: tire, dt: DT }));
    if (!car.grounded) { air++; before = Math.hypot(car.speed, car.lateral ?? 0); }
    else if (air) { flights.push({ s, t: air / 60 }); lost = Math.max(lost, 1 - Math.hypot(car.speed, car.lateral ?? 0) / before); air = 0; }
    if (car.sinceContact === 0) walls++;
    if (s >= a) { edge = Math.max(edge, Math.abs(near.d) - r.street(s).width / 2); tipped ||= !upright(car); }
  }
  return { flights, longest: Math.max(0, ...flights.map((f) => f.t)), lost, walls, edge, tipped, reached: s >= b };
}

test('each jump throws the race taxi at race pace and lands it on the street, upright, losing little speed', () => {
  const rows = [];
  for (const j of HILLS_JUMPS) for (const v of [30, 37, 45]) {
    const r = overJump(j.s - 20, j.s + 140, v, j.s > 2000 ? 60 : 120);
    rows.push({ jump: j.name, v, air: +r.longest.toFixed(2), lost: +(r.lost * 100).toFixed(1), edge: +r.edge.toFixed(1) });
    assert.ok(r.reached, j.name + ' at ' + v);
    assert.ok(r.longest <= 1.6, `${j.name} at ${v} m/s: ${r.longest.toFixed(2)} s in the air`);
    assert.ok(r.lost <= .05, `${j.name} at ${v} m/s: ${(r.lost * 100).toFixed(1)}% lost on landing`);
    assert.equal(r.walls, 0, j.name + ' at ' + v + ': against a wall');
    assert.ok(!r.tipped, j.name + ' at ' + v + ': tipped');
    // (the car stays on the carriageway: never more than half a metre past its edge)
    assert.ok(r.edge < .5, `${j.name} at ${v} m/s: ${r.edge.toFixed(1)} m past the edge`);
  }
  const air = (name, v) => rows.find((x) => x.jump === name && x.v === v).air;
  // the two big ones are jumps at race pace (37 m/s), and longer flights when boosted
  for (const name of ['Filbert St over Hyde St', 'Filbert St at Leavenworth St']) {
    assert.ok(air(name, 37) >= .4, name + ': ' + air(name, 37) + ' s at 37 m/s');
    assert.ok(air(name, 45) > air(name, 30), name + ' grows with speed');
  }
  assert.ok(air('Taylor St at Greenwich St', 37) >= .15);
  console.log(JSON.stringify(rows));
});

test('cable cars held for the race: a car on the course drives out of it, none stands in it when the field arrives, and none enters it', () => {
  const ground0 = (x, z) => meshGroundHeight(world, x, z);
  const cable = buildCableRoute(roads, ground0, site), held = railHoldFor(hills);
  // the field's earliest arrival at a held cell on the cable line: the countdown, then a car from the line
  // at 8 m/s^2 to the top speed of the race tunes (54 m/s), no sooner
  let first = Infinity;
  for (let k = 0; k < cable.length; k += 1) {
    const p = poseAt(cable, k);
    if (!held(p.x, p.z)) continue;
    const n = hills.route.lap.nearest(p.x, p.z);
    if (n.dist < 30) first = Math.min(first, n.s);
  }
  const d = first - hills.start, vTop = 54, aMax = 8, tTop = vTop / aMax, dTop = vTop * tTop / 2;
  const arrive = GO_TICK / 60 + (d <= dTop ? Math.sqrt(2 * d / aMax) : tTop + (d - dTop) / vTop);
  assert.ok(Number.isFinite(first) && first > hills.start && arrive > 10, 'first held cell at metre ' + first.toFixed(0) + ', the field there after ' + arrive.toFixed(1) + ' s');
  let worst = 0, waits = 0;
  // 16 states of the service, 40 s apart (a car every 30 s or so passes each crossing), each held from then
  let base = initialCableState(cable);
  for (let n = 0; n < 16; n++) {
    for (let i = 0; i < 40 * 60; i++) base = stepCableCars(cable, base, {});
    let st = base, clear = null;
    for (let i = 0; i < 3 * 60 * 60; i++) {
      st = stepCableCars(cable, st, { held });
      if (i % 6) continue;
      const inside = st.cars.filter((c) => c.mode !== 'table' && cableInHold(cable, c.s, held));
      if (!inside.length && clear === null) clear = i / 60;
      // (once clear, no car comes back onto the course while the race holds it)
      if (clear !== null) assert.equal(inside.length, 0, `state ${n}: a car on the course at ${(i / 60).toFixed(1)} s`);
      // (no car stands still on it: it drives out)
      for (const c of inside) assert.ok(i < 60 || c.v > .5 || c.mode === 'table', `state ${n}: ${c.id} stands on the course (${c.mode}, ${c.hold})`);
    }
    assert.ok(clear !== null, 'state ' + n + ' never clear');
    worst = Math.max(worst, clear);
    waits += st.cars.filter((c) => c.hold === 'race').length;
  }
  assert.ok(worst < arrive, `the course clear after ${worst.toFixed(1)} s at worst; the field arrives after ${arrive.toFixed(1)} s`);
  assert.ok(waits > 0, 'cars wait short of the course');
  // released: the service runs on
  let st = base;
  for (let i = 0; i < 120 * 60; i++) st = stepCableCars(cable, st, { held });
  const parked = st.cars.map((c) => c.s);
  for (let i = 0; i < 120 * 60; i++) st = stepCableCars(cable, st, {});
  assert.ok(st.cars.every((c, k) => Math.abs(c.s - parked[k]) > 1 || c.mode === 'table'), 'every car moves on after the race');
  console.log(JSON.stringify({ firstHeldMetre: Math.round(first), fieldArrives: +arrive.toFixed(1), worstClear: +worst.toFixed(1) }));
});
