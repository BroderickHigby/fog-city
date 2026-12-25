// Smooth cargo (kinds/cargo.mjs). The slosh meter on made-up drives (what fills it, what drains it, the same
// at 60, 30 and 20 frames a second), the score and the medals, a run on a made-up street, the six
// challenges on the real city, the game's own car driving them in Node with a keyboard driver (quick but
// smooth earns gold, gently delivers, flat out spills) and drives recorded in the game replayed through the meter.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { makeCar } from '../../../src/sim/car.ts';
import { groundWater, meshGroundHeight, pointInPolygon } from '../../../src/sim/world.ts';
import { prepareWorld } from '../../world.mjs';
import { createRig } from '../../race/feel.mjs';
import { QUICK_ROAD } from '../../race/tune.mjs';
import { keyboardSteering } from '../../keyboard-steering.mjs';
import { createStuntCourse } from '../../stunts/course.mjs';
import { ALL_CHALLENGES } from '../challenges.mjs';
import { createRun, resolveChallenge, RULES } from './index.mjs';
import { parClock } from './shared.mjs';
import { cargo, cargoCourse, cargoScore, createSlosh, stepSlosh, SLOSH } from './cargo.mjs';
import { miles } from '../../units.mjs';

const DT = 1 / 60;

// ------------------------------------------------------------------ made-up drives

/**
 * A car per tick from segments [{ s (seconds), a (m/s² along), turn (rad/s), ay (m/s² up), air, landingSpeed,
 * hits, impactSpeed }]: speed, heading and vy change steadily; landingSpeed, hits and impactSpeed hold
 * until a segment sets them, as the car's own fields do.
 */
function drive(segments, { v = 0, x = 0, z = 0, heading = 0 } = {}) {
  const cars = [];
  let vy = 0, landingSpeed = 0, hits = 0, impactSpeed = 0;
  for (const sg of segments) {
    landingSpeed = sg.landingSpeed ?? landingSpeed; hits = sg.hits ?? hits; impactSpeed = sg.impactSpeed ?? impactSpeed;
    if (!sg.ay) vy = 0;
    for (let i = 0, n = Math.round(sg.s / DT); i < n; i++) {
      v = Math.max(0, v + (sg.a ?? 0) * DT); heading += (sg.turn ?? 0) * DT; vy += (sg.ay ?? 0) * DT;
      x += Math.sin(heading) * v * DT; z -= Math.cos(heading) * v * DT;
      cars.push({ x, z, heading, speed: v, lateral: 0, vy, grounded: !sg.air, airTicks: sg.air ? i + 1 : 0, hits, impactSpeed, landingSpeed });
    }
  }
  return cars;
}
/** The meter over `cars`, one sample each `every` ticks (a frame rate of 60 / every). */
function meter(cars, every = 1, P = SLOSH) {
  const st = createSlosh(), causes = new Set(), lumps = [];
  for (let i = 0; i < cars.length; i += every) {
    stepSlosh(st, cars[i], every * DT, P);
    if (st.cause) causes.add(st.cause);
    if (st.lump) lumps.push(st.lump);
  }
  return { st, causes, lumps };
}
const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} against ${b} (± ${tol})`);

test('steady driving and gentle changes of speed never slosh the jar', () => {
  const { st } = meter(drive([{ s: 7, a: 2 }, { s: 10 }, { s: 7, a: -2 }, { s: 2 }]));
  assert.equal(st.peak, 0);
  assert.equal(meter(drive([{ s: 4, turn: 0.15 }], { v: 15 })).st.peak, 0, 'a bend at 0.23 g');
});

test('a hard stop, a full-throttle launch and a hard bend fill it, each as itself', () => {
  const stop = meter(drive([{ s: 1 }, { s: 2.5, a: -8 }], { v: 20 }));
  near(stop.st.peak, 0.47, 0.12, 'a stop from 45 mph at 0.8 g');
  assert.deepEqual([...stop.causes], ['brake']);
  const launch = meter(drive([{ s: 2.2, a: 6.8 }]));
  near(launch.st.peak, 0.22, 0.08, 'flat out from standing to 34 mph');
  assert.deepEqual([...launch.causes], ['launch']);
  const bend = meter(drive([{ s: 2, turn: 0.6 }], { v: 15 }));
  assert.ok(bend.st.peak > 0.3 && bend.st.peak < 1, 'a bend at 0.9 g: ' + bend.st.peak);
  assert.deepEqual([...bend.causes], ['corner']);
  // a crest at speed: the car goes light, then settles
  const crest = meter(drive([{ s: 1 }, { s: 0.5, ay: -16 }, { s: 0.5, ay: 16 }, { s: 1 }], { v: 15 }));
  assert.ok(crest.st.peak > 0.05, 'a crest: ' + crest.st.peak);
  assert.deepEqual([...crest.causes], ['bump']);
});

test('a landing and a hit fill it at once; a hop off a curb does not', () => {
  const land = meter(drive([{ s: 1 }, { s: 0.6, air: true }, { s: 1, landingSpeed: 4 }], { v: 15 }));
  assert.equal(land.lumps.length, 1);
  assert.equal(land.lumps[0].cause, 'landing');
  near(land.lumps[0].add, (4 - SLOSH.landing.from) * SLOSH.landing.per, 1e-9, 'a 4 m/s landing');
  const hop = meter(drive([{ s: 1 }, { s: 0.1, air: true }, { s: 1, landingSpeed: 0.9 }], { v: 15 }));
  assert.equal(hop.st.peak, 0);
  // (the hit stops the car in one tick, as the game's contact does)
  const hit = meter(drive([{ s: 1 }, { s: DT, a: -7 / DT, hits: 1, impactSpeed: 8 }, { s: 1 }], { v: 8 }));
  assert.equal(hit.lumps.length, 1);
  assert.equal(hit.lumps[0].cause, 'impact');
  near(hit.st.peak, (8 - SLOSH.impact.from) * SLOSH.impact.per, 0.02, 'a hit at 8 m/s (the stop of the hit itself is not counted twice)');
});

test('smooth driving drains it slowly; standing still drains it too', () => {
  const cars = drive([{ s: 2.2, a: 6.8 }, { s: 5 }]);
  const after = meter(cars.slice(0, Math.round(2.6 / DT))).st, end = meter(cars).st;
  near(after.level - end.level, SLOSH.drain * (5 - 0.4), 0.02, '4.6 s of cruising');
  // (a stop, a second for the starter to settle, then a second standing)
  const st = createSlosh(), stop = drive([{ s: 2.2, a: 6.8 }, { s: 3.2, a: -5 }, { s: 1 }]);
  for (const c of stop) stepSlosh(st, c, DT);
  const level = st.level;
  for (let i = 0; i < 60; i++) stepSlosh(st, stop.at(-1), DT);
  assert.ok(level > SLOSH.drain);
  near(level - st.level, SLOSH.drain, 1e-9, 'a second standing');
});

test('the same drive reads the same at 60, 30 and 20 frames a second', () => {
  const cars = drive([{ s: 2.5, a: 6 }, { s: 2, turn: 0.45 }, { s: 1 }, { s: 0.4, air: true }, { s: 0.6, landingSpeed: 2.5 }, { s: 2, a: -7 }], { v: 2 });
  const peaks = [1, 2, 3].map((k) => meter(cars, k).st.peak);
  assert.ok(peaks[0] > 0.5, 'the drive sloshes: ' + peaks[0]);
  for (const p of peaks) near(p, peaks[0], 0.02, 'peak at 60 / k frames a second');
});

test('a paused game or a frame without a sim tick changes nothing; a car put elsewhere starts fresh', () => {
  const cars = drive([{ s: 1.5, a: 7 }]), st = createSlosh();
  for (const c of cars) stepSlosh(st, c, DT);
  const before = JSON.stringify(st);
  for (let i = 0; i < 5; i++) stepSlosh(st, cars.at(-1), DT);
  assert.equal(JSON.stringify({ ...st, add: undefined, cause: undefined }), JSON.stringify({ ...JSON.parse(before), add: undefined, cause: undefined }));
  const level = st.level;
  stepSlosh(st, { ...cars.at(-1), x: cars.at(-1).x + 500, speed: 0 }, DT); // (placed 500 m away, standing)
  assert.equal(st.level, level);
});

// ------------------------------------------------------------------ the score

test('points: 1,000 at par, more when faster, 250 more for a calm jar; gold needs par and the calm jar', () => {
  assert.deepEqual(cargoScore(90, 90, 0.3), { score: 1250, medal: 'gold', detail: '1:30.0 · par 1:30 · slosh peak 30% · calm +250' });
  assert.deepEqual(cargoScore(90, 90, 0.6), { score: 1000, medal: 'silver', detail: '1:30.0 · par 1:30 · slosh peak 60%' });
  assert.equal(cargoScore(80, 90, 0.9).medal, 'silver');
  assert.deepEqual([cargoScore(108, 90, 0.2).score, cargoScore(108, 90, 0.2).medal], [1083, 'silver']);
  assert.equal(cargoScore(130, 90, 0.2).medal, 'bronze');
  assert.equal(cargoScore(150, 90, 0.2).medal, null);
  assert.ok(cargoScore(100, 90, 0.4).score > cargoScore(101, 90, 0.4).score);
  assert.ok(cargoScore(108, 90, 0.2).score > cargoScore(90, 90, 0.6).score, 'a calm jar beats a sloshy one up to a fifth faster');
});

// ------------------------------------------------------------------ a run on a made-up street

const STREET = { nodes: [{ id: 'a', x: 0, z: 0 }, { id: 'b', x: 0, z: -1200 }],
  edges: [{ id: 'e', a: 'a', b: 'b', name: 'Test St', kind: 'street', points: [[0, 0], [0, -600], [0, -1200]], widthM: 11, lanes: 2, oneway: false }] };
function madeUp(par = 90) {
  const course = cargoCourse(STREET, [['a', 'A'], ['b', 'B']]), p = course.startPose;
  return { id: 'cargo-test', kind: 'cargo', name: 'Test', par, course, start: { x: p.x, z: p.z, heading: p.heading } };
}
/** Steps a run with the cars; returns { out (the last step), steps, events }. */
function runWith(ch, cars) {
  const run = createRun(ch), steps = [], events = [];
  let out = null;
  for (let i = 0; i < cars.length; i++) {
    out = run.step({ t: (i + 1) * DT, dt: DT, car: cars[i] });
    steps.push(out); events.push(...out.events);
    if (out.status !== 'running') break;
  }
  return { out, steps, events };
}

test('on a made-up street: the start in the lane, a gentle run delivered with gold, the run box', () => {
  const ch = madeUp();
  assert.deepEqual([ch.course.start, ch.course.finish, ch.course.gates], [15, 1180, [415]]);
  near(ch.start.x, 1.75, 1e-9, 'the right lane (route.mjs lane: half a 3.5 m lane)'); near(ch.start.z, -15, 1e-9, 'route metre 15'); near(ch.start.heading, 0, 1e-9, 'north, along the street');
  const { out, steps } = runWith(ch, drive([{ s: 7, a: 2 }, { s: 120 }], { x: ch.start.x, z: ch.start.z }));
  assert.equal(out.status, 'done');
  near(out.result.seconds, 7 + (1165 - 49) / 14, 0.1, 'the time');
  assert.equal(out.result.peak, 0);
  assert.deepEqual([out.result.medal, out.result.score], ['gold', Math.round(1000 * 90 / out.result.seconds) + 250]);
  // (20 s in: 49 m speeding up and 13 s at 14 m/s from metre 15, so at metre 246 and 934 m to go)
  const h = steps[Math.round(20 / DT) - 1].hud;
  assert.deepEqual(h.lines, ['Par 1:30']);
  assert.deepEqual([h.target.label, h.target.way], ['0.6 mi to go', true], 'how far to go is on the arrow, once');
  assert.deepEqual(h.meter, { label: 'Slosh 0%', value: 0, tone: '#e9d3a6', warn: 0.75 });
  near(h.progress, 1 - 934 / 1165, 0.002, 'the bar');
});

test('the run box says why the meter rises; a landing shows a toast; a full jar is a spill', () => {
  const ch = madeUp();
  const braking = runWith(ch, drive([{ s: 6, a: 3 }, { s: 4 }, { s: 2.2, a: -8 }], { x: ch.start.x, z: ch.start.z }));
  assert.deepEqual(braking.out.hud.lines, ['Easy on the brake']);
  assert.match(braking.out.hud.meter.label, /^Slosh \d+%$/);
  const landing = runWith(ch, drive([{ s: 5, a: 2.4 }, { s: 1 }, { s: 0.5, air: true }, { s: 2, landingSpeed: 3 }, { s: 0.5, air: true }, { s: 2, landingSpeed: 3 }], { x: ch.start.x, z: ch.start.z }));
  const lumps = landing.events.filter((e) => e.type === 'lump');
  assert.deepEqual(lumps.map((e) => [e.cause, Math.round(e.add * 100), e.mark]), [['landing', 60, 0.5]]);
  assert.deepEqual(cargo.notify(lumps[0]), { toast: 'Thud! +60% · gold is gone', seconds: 1.6 });
  assert.deepEqual([landing.out.status, landing.out.reason], ['failed', 'Spilled. The cab has a culture now.']);
  assert.deepEqual(cargo.notify({ type: 'slosh', mark: 0.75 }), { toast: 'At the rim. Gently now', seconds: 1.8 });
});

test('the wrong way, off the route and out of time', () => {
  const ch = madeUp(30);
  // (up the street 150 m, a stop, then back down it: wrong way once 60 m back)
  const up = drive([{ s: 5, a: 2 }, { s: 10 }, { s: 5, a: -2 }], { x: ch.start.x, z: ch.start.z });
  const down = drive([{ s: 5, a: 2 }, { s: 3.5 }], { x: up.at(-1).x, z: up.at(-1).z, heading: Math.PI });
  const back = runWith(ch, [...up, ...down]);
  assert.equal(back.out.status, 'running');
  assert.equal(back.out.hud.lines[0], 'Wrong way!');
  assert.match(runWith(ch, [...up, ...down.slice(0, Math.round(5 / DT))]).out.hud.lines[0], /^Par 0:30$/, '25 m back is not yet the wrong way');
  const off = runWith(ch, drive([{ s: 3, a: 2 }], { x: 60, z: -100 }));
  assert.equal(off.out.hud.lines[0], 'Back to the route');
  const slow = runWith(ch, drive([{ s: 2, a: 1 }, { s: 100 }], { x: ch.start.x, z: ch.start.z }));
  assert.deepEqual([slow.out.status, slow.out.reason], ['failed', 'Out of time. The starter went flat.']);
  near(slow.steps.length * DT, 90, 0.05, 'three times par');
});

test('people first: a touch of a person fails the run with no score', () => {
  const ch = madeUp(), run = createRun(ch), cars = drive([{ s: 2, a: 2 }], { x: ch.start.x, z: ch.start.z });
  run.step({ t: DT, dt: DT, car: { ...cars[0], personBumps: 0 } });
  assert.equal(run.step({ t: 2 * DT, dt: DT, car: { ...cars[1], personBumps: 1 } }).status, 'failed');
});

// ------------------------------------------------------------------ the real city

const source = (name) => readFileSync(new URL('../../../public/tiles/sf/' + name, import.meta.url));
const { world, roads } = prepareWorld(source('world.colliders.bin'), JSON.parse(source('roads.json')), JSON.parse(source('boundary.json')));
const ground = (x, z) => meshGroundHeight(world, x, z);
const CITY = JSON.parse(source('districts.json')).districts;
const cityDistrict = (x, z) => CITY.find((d) => d.polygons.some(([o, ...h]) => pointInPolygon(x, z, o) && !h.some((q) => pointInPolygon(x, z, q))))?.id ?? null;
const RUNS = cargo.challenges.map((c) => resolveChallenge(c, { roads }));
const byId = Object.fromEntries(RUNS.map((c) => [c.id, c]));

test('six runs, each on streets with a local reason, in its own place, with a fair par', () => {
  const STREETS = { 'cargo-california': ['California St'], 'cargo-lombard': ['Lombard St', 'Leavenworth St'], 'cargo-vermont': ['Vermont St'],
    'cargo-elcamino': ['El Camino Del Mar'], 'cargo-seventeenth': ['Clayton St', '17th St', 'Eureka St', 'Market St'], 'cargo-dolores': ['Dolores St'] };
  const CITY_ID = { nob: 'nob-hill', russian: 'russian-hill' };
  assert.deepEqual(RUNS.map((c) => c.id).sort(), Object.keys(STREETS).sort());
  for (const c of RUNS) {
    assert.ok(c, 'resolves');
    assert.ok(c.course.length > 550 && c.course.length < 2000, `${c.id}: ${c.course.length.toFixed(0)} m`);
    assert.deepEqual([...new Set(c.course.route.streets.map((s) => s.name))], STREETS[c.id], c.id);
    assert.equal(cityDistrict(c.start.x, c.start.z), CITY_ID[c.district] ?? c.district, c.id);
    near(c.start.heading, c.course.route.at(c.course.start).heading, 1e-9, c.id + ' faces along its route');
    assert.ok(c.course.length / c.par > 8 && c.course.length / c.par < 20, `${c.id}: par ${c.par} s for ${c.course.length.toFixed(0)} m`);
    assert.equal(cargo.goal(c, 'card'), `Par ${parClock(c.par)} · gold: slosh under half`);
    assert.equal(cargo.goal(c, 'map'), `Par ${parClock(c.par)} · ${miles(c.course.length)} mi`);
  }
  // (the brief: at least two in the west or the south of the city, beyond the race's streets)
  assert.ok(RUNS.filter((c) => c.start.x < -6000 || c.start.z > 3000).length >= 2);
});

test('every cargo marker stands in its lane on a street, on dry ground, apart from every other marker', () => {
  const trucks = createStuntCourse(ground).trucks;
  const all = ALL_CHALLENGES.map((c) => resolveChallenge(c, { trucks, roads })).filter(Boolean);
  assert.equal(all.length, ALL_CHALLENGES.length);
  for (const c of RUNS) {
    const p = c.course.route.nearest(c.start.x, c.start.z);
    near(p.d, c.course.route.lane(c.course.start), 0.01, c.id + ' stands in its lane');
    assert.ok(!groundWater(world, c.start.x, c.start.z), c.id);
    for (const o of all) if (o.id !== c.id) assert.ok(Math.hypot(o.start.x - c.start.x, o.start.z - c.start.z) > 25, `${c.id} and ${o.id}`);
  }
});

// ------------------------------------------------------------------ the game's car on the real streets

// A keyboard driver that follows a line of points [[x, z, y]] every 2 m (the keys main.js maps today):
// the bends and the grade breaks ahead hold its speed down; with `push` it feathers the pedals.
function pilot(car, mem, pts, style, steerNow) {
  const n = pts.length, sp = 2, wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  let i = mem.i ?? 0, bd = Infinity;
  for (let j = Math.max(0, i - 3); j < Math.min(n, i + 40); j++) { const d = Math.hypot(pts[j][0] - car.x, pts[j][1] - car.z); if (d < bd) { bd = d; i = j; } }
  mem.i = i;
  const v = Math.hypot(car.speed, car.lateral ?? 0);
  // (a shorter look ahead and a softer hand since the car turns twice as fast, 2026-12-24: the old one cut Lombard's hairpins)
  const L = Math.max(4, Math.min(16, 2 + v * 0.6)), a = pts[Math.min(n - 1, i + Math.max(1, Math.round(L / sp)))];
  const want = Math.max(-1, Math.min(1, wrap(Math.atan2(a[0] - car.x, -(a[1] - car.z)) - car.heading) * 1.8));
  const keys = { left: false, right: false, gas: false, brake: false, i };
  if (want > 0.03) keys.right = steerNow < want; else if (want < -0.03) keys.left = steerNow > want;
  const head = (j) => { const p = pts[Math.max(0, Math.min(n - 2, j))], q = pts[Math.max(1, Math.min(n - 1, j + 1))]; return Math.atan2(q[0] - p[0], -(q[1] - p[1])); };
  const yy = (j) => pts[Math.max(0, Math.min(n - 1, j))][2];
  let vT = style.v;
  for (let k = 0, horizon = Math.ceil((v * v / (2 * style.decel) + 25) / sp); k <= horizon && i + k < n; k++) {
    const j = i + k, kappa = Math.abs(wrap(head(j + 2) - head(j - 2))) / (4 * sp), ypp = Math.abs(yy(j + 3) - 2 * yy(j) + yy(j - 3)) / (9 * sp * sp);
    const vc = Math.min(kappa > 1e-4 ? Math.sqrt(style.alat / kappa) : 99, ypp > 1e-5 ? Math.sqrt(style.avert / ypp) : 99);
    vT = Math.min(vT, Math.sqrt(vc * vc + 2 * style.decel * k * sp));
  }
  if (i >= n - 1) vT = 0;
  mem.t = ((mem.t ?? -1) + 1) % 30;
  const ask = Math.max(-style.decel, Math.min(style.push ?? 9, (vT - v) * 1.2));
  if (!style.push) { keys.gas = v < vT - 0.4; keys.brake = !keys.gas && v > vT + 0.9 && v > 0.6; return keys; }
  // (with `push`: the share of each half second to hold a key, from the push it wants and the grade)
  const need = ask - (-9.81 * (yy(i + 2) - yy(i - 1)) / (3 * sp) - 0.78 - 0.0012 * v * v);
  const share = (full) => { const f = Math.abs(need) / full; let sum = 0; for (let k = 1; k <= 30; k++) { sum += Math.min(1, 5.5 * k / 60) / 30; if (sum >= f) return k; } return 30; };
  // (the quick car, race/tune.mjs QUICK_ROAD: full gas pulls 16 m/s^2 up to 27 m/s, the brake 4 m/s^2 more)
  if (need > 0.25) keys.gas = mem.t < share(QUICK_ROAD.pull);
  else if (need < -0.25 && v > 0.6) keys.brake = mem.t < share(9 + QUICK_ROAD.brake);
  return keys;
}
/** main.js manualInput for the keyboard: the steering rate and the pedal's wind-up. */
function keysToInput(state, keys, speed) {
  const steer = keyboardSteering(state.steer, Number(keys.right) - Number(keys.left), speed, DT);
  const target = keys.brake ? -1 : Number(keys.gas);
  let pedal = state.pedal;
  if (pedal * target < 0 || target === 0) pedal = 0;
  pedal += Math.sign(target - pedal) * Math.min(Math.abs(target - pedal), DT * 5.5);
  state.steer = steer; state.pedal = pedal;
  return { throttle: target ? pedal : 0, steer: steer * (0.62 + 0.38 * Math.abs(steer)), brake: 0 };
}
const STYLES = {
  flatOut: { v: 24, alat: 7.5, decel: 7, avert: 40 },
  brisk: { v: 15, alat: 4.5, decel: 4, avert: 8 },
  steady: { v: 12, alat: 2.6, decel: 2.0, avert: 3.0, push: 2.6 },
  // quick but smooth: what par is made of (cargo.mjs, CHALLENGES)
  q14: { v: 14, alat: 2.6, decel: 2.0, avert: 3.0, push: 2.6 },
  q16: { v: 16, alat: 3.0, decel: 2.4, avert: 4.0, push: 3.0 },
  q18: { v: 18, alat: 3.2, decel: 2.6, avert: 4.5, push: 3.2 },
  q20: { v: 20, alat: 3.4, decel: 2.8, avert: 5.0, push: 3.4 },
  q22: { v: 22, alat: 3.6, decel: 3.0, avert: 5.5, push: 3.6 },
};
/** The game's car (race/feel.mjs createRig: main.js's step on the real city) put on the challenge's start and driven in a style; the run's last step. */
function driveRun(ch, style) {
  const r = ch.course.route, pts = [];
  for (let s = ch.course.start; s <= r.length; s += 2) { const q = r.at(s, r.lane(s)); pts.push([q.x, q.z, ground(q.x, q.z)]); }
  const rig = createRig({ world, car: makeCar(ch.start.x, ch.start.z, ch.start.heading, ground(ch.start.x, ch.start.z)) });
  const run = createRun(ch, { roads, world }), mem = {}, ks = { steer: 0, pedal: 0 };
  let out = null, last = 0;
  for (let tick = 1; tick <= ch.par * RULES.cargo.limit / DT + 1; tick++) {
    const input = keysToInput(ks, pilot(rig.car, mem, pts, STYLES[style], last), rig.car.speed);
    last = input.steer;
    rig.step(input);
    out = run.step({ t: tick * DT, dt: DT, car: rig.car });
    if (out.status !== 'running') return out;
  }
  return out;
}

test('the game\'s car, quick but smooth, earns gold on every run: par is fair', () => {
  // (California St's crossings are level since its race, race/california.mjs: small hops, so its smooth run is a little slower)
  const PAR_STYLE = { 'cargo-california': 'q18', 'cargo-lombard': 'q16', 'cargo-vermont': 'q16', 'cargo-elcamino': 'q20', 'cargo-seventeenth': 'q14', 'cargo-dolores': 'q22' };
  for (const c of RUNS) {
    const out = driveRun(c, PAR_STYLE[c.id]);
    assert.equal(out.status, 'done', c.id + ': ' + out.reason);
    assert.equal(out.result.medal, 'gold', `${c.id}: ${out.result.detail}`);
    assert.ok(out.result.seconds > c.par * 0.8, `${c.id}: ${out.result.detail} (par not too loose)`);
  }
});

test('flat out, every run spills', () => {
  for (const c of RUNS) {
    const out = driveRun(c, 'flatOut');
    assert.deepEqual([out.status, out.reason], ['failed', 'Spilled. The cab has a culture now.'], c.id);
  }
});

test('gently it delivers: California St steady for bronze; on the Vermont St bends steady delivers and brisk spills', () => {
  const ca = driveRun(byId['cargo-california'], 'steady');
  assert.deepEqual([ca.status, ca.result?.medal], ['done', 'bronze'], ca.result?.detail);
  assert.ok(ca.result.peak < 0.1, ca.result.detail);
  const vt = driveRun(byId['cargo-vermont'], 'steady');
  assert.deepEqual([vt.status, vt.result?.medal], ['done', 'silver'], vt.result?.detail);
  const fast = driveRun(byId['cargo-vermont'], 'brisk');
  assert.equal(fast.status, 'failed');
});

// ------------------------------------------------------------------ drives recorded in the game

/** The fixture's rows as cars (cargo.fixture.json says how they are packed). */
function decode(d) {
  const sum = (a, k) => { let v = 0; return a.map((dv) => (v += dv) / k); };
  const x = sum(d.x, 100), z = sum(d.z, 100), heading = sum(d.heading, 1e4), speed = sum(d.speed, 100), lateral = sum(d.lateral, 100), vy = sum(d.vy, 100);
  const cars = [];
  let air = false, landingSpeed = 0, hits = 0, impactSpeed = 0;
  for (let i = 0; i < d.rows; i++) {
    if (d.air.includes(i)) air = !air;
    const l = d.landings.find(([r]) => r === i), h = d.hits.find(([r]) => r === i);
    if (l) landingSpeed = l[1] / 100;
    if (h) { hits = h[1]; impactSpeed = h[2] / 100; }
    cars.push({ x: x[i], z: z[i], heading: heading[i], speed: speed[i], lateral: lateral[i], vy: vy[i], grounded: !air, airTicks: air ? 1 : 0, hits, impactSpeed, landingSpeed });
  }
  return cars;
}

test('drives recorded in the game: flat out spills at the landing, gently stays calm, a swerve into the parked cars spills', () => {
  const fixture = JSON.parse(readFileSync(new URL('./cargo.fixture.json', import.meta.url)));
  const at = (name, every) => {
    const cars = decode(fixture.drives[name]), st = createSlosh(), lumps = [];
    let spill = null;
    for (let i = 0; i < cars.length; i += every) {
      stepSlosh(st, cars[i], every * fixture.every * DT);
      if (st.lump) lumps.push(st.lump);
      if (st.level >= 1 && spill === null) spill = i * fixture.every * DT;
    }
    return { st, spill, lumps };
  };
  for (const every of [1, 2, 3]) { // (30, 15 and 10 frames a second)
    const flat = at('careless', every);
    near(flat.spill, 21.1, 0.1, 'the spill, flat out');
    assert.ok(flat.lumps.some((l) => l.cause === 'landing' && l.add > 0.9));
    assert.ok(at('steady', every).st.peak < 0.02);
    const swerve = at('swerve', every);
    near(swerve.spill, 10.5, 0.1, 'the spill at the hit');
    assert.ok(swerve.lumps.some((l) => l.cause === 'impact' && l.add > 0.7));
  }
});
