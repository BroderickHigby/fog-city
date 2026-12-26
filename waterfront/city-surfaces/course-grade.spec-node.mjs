// The race course is as flat as the real street (drive notes 2026-11-29, item 5): no lattice crease
// over 2 degrees in 0.5 m, no step over 2 cm, along the racing line and 1.5 m either side on the
// streets that are flat in reality, and a car at race speed stays on the road there. The same checks
// on the surveyed lattice (no level streets, ungradeCourse) fail: that is the surface the owner drove.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { stats as levelStats, useStations } from '../road-level/index.mjs';
import { STATIONS } from '../road-level/stations.mjs';
import { prepareWorld } from '../world.mjs';
import { surfaceHeight, meshGroundHeight } from '../../src/sim/world.ts';
import { makeCar } from '../../src/sim/car.ts';
import { DT } from '../../src/sim/contract.ts';
import { roadGround } from '../crossings/streets.mjs';
import { ungradeCourse } from './course-grade.mjs';
import { carLimits, stepCarBody } from '../race/car-step.mjs';
import { RACE_TUNES } from '../race/tune.mjs';
import { raceAutopilot } from '../race/autopilot.mjs';
import { restingSuspension, wheelSupports } from '../suspension.mjs';

const read = (f) => fs.readFileSync(new URL('../../public/tiles/sf/' + f, import.meta.url));
const load = () => prepareWorld(read('world.colliders.bin'), JSON.parse(read('roads.json')), JSON.parse(read('boundary.json')));
const { world: level, route } = load(), laidAtStart = levelStats.laid;
let world = level;
/** Route metres of the course on streets that are flat in reality (the hills are Mason St and Bay St). */
// (route metres after the Embarcadero's median joins, 2026-11-29: 22.5 m shorter from metre 2,045)
const FLAT = [[24, 2200, 'The Embarcadero'], [2200, 2627, 'Beach St'], [4697, 5954, 'Marina Blvd']];
const H = (x, z) => surfaceHeight(world, x, z, meshGroundHeight(world, x, z));

/** Creases (> 2 degrees in 0.5 m) and steps (> 2 cm against the grade in 0.25 m) along a line at offset `k` from the racing line. */
function scan(k) {
  const out = { creases: 0, steps: 0, worstDeg: 0, worstStep: 0 };
  for (const [a, b] of FLAT) {
    let hist = [];
    for (let s = a; s <= b; s += 0.25) {
      const p = route.at(s, route.lane(s) + k), last = hist.at(-1);
      // (a polyline corner moves an offset point by more than the step: start the line again there)
      if (last && Math.abs(Math.hypot(p.x - last.x, p.z - last.z) - 0.25) > 0.05) hist = [];
      hist.push({ x: p.x, z: p.z, h: H(p.x, p.z) });
      if (hist.length > 5) hist.shift();
      const n = hist.length;
      if (n >= 3) {
        const jump = Math.abs(hist[n - 1].h - 2 * hist[n - 2].h + hist[n - 3].h);
        if (jump > 0.02) out.steps++;
        out.worstStep = Math.max(out.worstStep, jump);
      }
      if (n === 5) {
        const deg = Math.abs(Math.atan((hist[4].h - hist[2].h) / 0.5) - Math.atan((hist[2].h - hist[0].h) / 0.5)) * 180 / Math.PI;
        if (deg > 2) out.creases++;
        out.worstDeg = Math.max(out.worstDeg, deg);
      }
    }
  }
  return out;
}
/** The race tune at 45 m/s on the racing line from the Ferry Building to Beach St: ticks with the wheels off the road. */
function airOnTheEmbarcadero() {
  const tune = RACE_TUNES.taxi, wheels = ['pavement', 'pavement', 'pavement', 'pavement'], tire = () => 0;
  const road = { grip: 1, drag: 0, dragRight: 0, dragRear: 0, soft: 0, wheels };
  const p0 = route.at(30, route.lane(30));
  let car = { ...makeCar(p0.x, p0.z, p0.heading, roadGround(world, p0.x, p0.z)), speed: 30 };
  let susp = restingSuspension(wheelSupports(car, tire)), air = 0, landings = 0, jolt = 0;
  let last = [car.y, car.y];
  for (let t = 0; t < 120 * 60; t++) {
    const near = route.nearest(car.x, car.z);
    if (near.s > 2127) break;
    const input = raceAutopilot(route, car, near, { lateral: 17, cruise: 45, drift: false, boost: false });
    const was = car.grounded;
    ({ car, suspension: susp } = stepCarBody({ world, car, input: { throttle: input.throttle, steer: input.steer, brake: input.brake, actions: 0 },
      suspension: susp, limits: carLimits(car, susp, wheels, 1, { manual: true, tune }), roadFeel: road, tireHeight: tire, dt: DT }));
    if (!car.grounded) air++;
    if (car.grounded && !was) landings++;
    // the body's vertical acceleration (the springs over the road), m/s^2
    const body = car.y + susp.offset;
    if (t > 2) jolt = Math.max(jolt, Math.abs(body - 2 * last[1] + last[0]) / (DT * DT));
    last = [last[1], body];
  }
  return { air, landings, jolt };
}

// Ungraded (the owner's drive): on the racing line 145 creases over 2 degrees, 1.5 m either side 122 and
// 149, the worst 4.7 degrees. Graded: 10, 4 and 20, none over 3.5 degrees (they lie where a lattice
// triangle reaches the raised sidewalk or promenade beyond the kerb, which keeps its own height).
test('graded: along the racing line and 1.5 m either side no step over 2 cm and no crease over 3.5 degrees on the flat streets; under 25 over 2', () => {
  for (const k of [-1.5, 0, 1.5]) {
    const r = scan(k);
    assert.equal(r.steps, 0, `steps at ${k}: ${JSON.stringify(r)}`);
    assert.ok(r.worstDeg <= 3.5 && r.creases <= 25, `creases at ${k}: ${JSON.stringify(r)}`);
  }
});

test('graded: at 45 m/s the race taxi stays on the road from the Ferry Building to Beach St (it flew 27 times and was jolted at 91 m/s^2 before)', () => {
  const r = airOnTheEmbarcadero();
  assert.equal(r.landings, 0, JSON.stringify(r));
  assert.ok(r.jolt < 20, 'body vertical acceleration ' + r.jolt.toFixed(1) + ' m/s^2');
});

test('the ungraded lattice (the surface the owner drove) fails both checks', () => {
  useStations('');
  try {
    world = load().world;
    const undo = ungradeCourse(world.courseGrade);
    assert.ok(undo > 500);
    const line = scan(0);
    assert.ok(line.creases > 100 && line.worstDeg > 4, JSON.stringify(line));
    const flown = airOnTheEmbarcadero();
    // (the median joins of 2026-11-29 took the five jogs out of this line: 52 m/s^2 ungraded, was 91)
    assert.ok(flown.landings > 15 && flown.jolt > 40, JSON.stringify(flown));
  } finally {
    world = level; useStations(STATIONS);
  }
});

test('the start lays the level ground of the tiles that need it, not of the whole city', () => {
  const tiles = level.tiles.filter(t => t.ground?.cellSizeM === 2.5).length;
  assert.ok(tiles > 150, `${tiles} level tiles`);
  assert.ok(laidAtStart < tiles / 3, `${laidAtStart} of ${tiles} laid before the game starts`);
});
