// The east area's hill spills (kinds/oranges.mjs) on the real city, proved the way kinds/oranges.spec-node.mjs
// proves the kind's own: a steep block from the marker to the foot street, every piece rolling down to it with
// the car at the marker, and the game's car, driven down by a plain chaser, winning a medal without a curb.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { makeCar } from '../../../src/sim/car.ts';
import { prepareWorld } from '../../world.mjs';
import { roadGround } from '../../crossings/streets.mjs';
import { createRig } from '../../race/feel.mjs';
import { createStuntCourse } from '../../stunts/course.mjs';
import { ALL_CHALLENGES, ALL_DISTRICTS } from '../challenges.mjs';
import { forward } from '../kinds/shared.mjs';
import { createRun, resolveChallenge } from '../kinds/index.mjs';
import { CARGO, LINES, PIECE } from '../kinds/oranges.mjs';
import { east } from './east.mjs';

const car = (o = {}) => ({ x: 0, z: 0, y: 0, heading: 0, speed: 0, lateral: 0, grounded: true, airTicks: 0, landingSpeed: 0, roll: 0, pitch: 0, personBumps: 0, hits: 0, ...o });
const view = { x: 0, z: 0, fx: 0, fz: -1 };

const source = (name) => readFileSync(new URL('../../../public/tiles/sf/' + name, import.meta.url));
const { world, roads } = prepareWorld(source('world.colliders.bin'), JSON.parse(source('roads.json')), JSON.parse(source('boundary.json')));
const ground = (x, z) => roadGround(world, x, z); // (the game's: main.js hands the Playground this one)
const trucks = createStuntCourse(ground).trucks;
const everyone = ALL_CHALLENGES.map((c) => resolveChallenge(c, { trucks, roads, world, ground })).filter(Boolean);
const SPILLS = east.challenges.filter((c) => c.kind === 'oranges');
const spills = SPILLS.map((c) => resolveChallenge(c, { roads, world, ground }));

test('the east spills: a cargo with its lines, a name and a line that fit, medals in order within the pieces', () => {
  assert.ok(SPILLS.length >= 1);
  for (const c of SPILLS) {
    assert.ok(c.name.length <= 40 && c.line.length <= 100 && ALL_DISTRICTS.some((d) => d.id === c.district), c.id);
    assert.ok(CARGO[c.cargo] && LINES[c.cargo], c.id);
    assert.ok(c.medals[0] < c.medals[1] && c.medals[1] < c.medals[2] && c.medals[2] <= c.bursts.reduce((a, [, n]) => a + n, 0), c.id);
  }
});

for (const c of spills) test(`${c.name}: a steep block of ${c.street} from its marker to ${c.bottom}, apart from the other markers`, () => {
  const edge = roads.edges.find((e) => e.id === c.edge);
  assert.equal(edge.name, c.street);
  const foot = roads.edges.filter((e) => e.name === c.bottom).some((e) => [e.a, e.b].includes(edge.a) || [e.a, e.b].includes(edge.b));
  assert.ok(foot, `${c.street} meets ${c.bottom}`);
  // the marker stands on the street, facing down it
  const p = c.path.at(c.startAt, { x: 0, z: 0, fx: 0, fz: 0 });
  assert.ok(Math.hypot(c.start.x - p.x, c.start.z - p.z) < c.halfWidth - 1, 'on the street');
  const end = c.path.at(c.lostAt, { x: 0, z: 0, fx: 0, fz: 0 }), { fx, fz } = forward(c.start.heading);
  const d = Math.hypot(end.x - c.start.x, end.z - c.start.z);
  assert.ok(((end.x - c.start.x) * fx + (end.z - c.start.z) * fz) > 0.98 * d, 'heading down the block');
  // and it is steep: at least 15 m down from the crate to the bottom, a quarter or more at its steepest
  assert.ok(ground(c.crate.x, c.crate.z) - ground(end.x, end.z) > 15);
  let steepest = 0;
  for (let s = c.crateAt; s < c.lipAt; s += 1) steepest = Math.min(steepest, c.profile.grade(s));
  assert.ok(steepest < -0.24, String(steepest));
  for (const o of everyone) if (o.id !== c.id) assert.ok(Math.hypot(o.start.x - c.start.x, o.start.z - c.start.z) > 25, o.id);
});

for (const c of spills) test(`${c.name}: with the car at its marker, every piece rolls down to ${c.bottom} on the roadway`, () => {
  const run = createRun(c, { ground }), y = ground(c.start.x, c.start.z);
  let widest = 0, out = null, t = 0;
  for (let i = 0; i < 60 * 30 && !out; i++) {
    t += 1 / 30;
    const step = run.step({ t, dt: 1 / 30, car: car({ x: c.start.x, z: c.start.z, heading: c.start.heading, y }), onFoot: null, view });
    const k = run.state.cargo;
    for (let j = 0; j < k.n; j++) if (k.state[j] !== PIECE.WAIT && k.s[j] > 0 && k.s[j] < c.lipAt) widest = Math.max(widest, Math.abs(k.u[j]));
    if (step.status !== 'running') out = step;
  }
  assert.equal(out.result.caught, 0);
  assert.ok(out.result.seconds < 25, String(out.result.seconds));
  for (let i = 0; i < run.state.cargo.n; i++) assert.ok(run.state.cargo.s[i] >= c.lostAt, `piece ${i} stopped at ${run.state.cargo.s[i].toFixed(1)} m`);
  assert.ok(widest <= c.halfWidth - CARGO[c.cargo].radius + 1e-9);
});

// ------------------------------------------------------------ the game's own car
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
/** A plain chaser (kinds/oranges.spec-node.mjs): picks the piece ahead it can reach, steers onto its line and closes on it a little faster than it rolls. */
function chaser(c, k, carNow, vMax = 14) {
  const f = c.path.frameOf(carNow.x, carNow.z), p = c.path.at(f.s, { x: 0, z: 0, fx: 0, fz: 0 });
  let best = -1, bd = Infinity;
  for (let i = 0; i < k.n; i++) {
    if (k.state[i] !== PIECE.ROLL && k.state[i] !== PIECE.AIR) continue;
    const ds = k.s[i] - f.s;
    if (ds < 0.5 || ds > 40) continue;
    const score = ds * 0.6 + 3 * Math.abs(k.u[i] - f.u) - (c.lostAt - k.s[i]) * 0.05;
    if (score < bd) { bd = score; best = i; }
  }
  const uWant = best < 0 ? 0 : Math.max(-3.2, Math.min(3.2, k.u[best]));
  const vWant = best < 0 ? (f.s < c.crateAt ? vMax : 4) : Math.min(vMax, Math.hypot(k.vs[best], k.vu[best]) + 0.6 * (k.s[best] - f.s) + 1);
  const he = wrap(carNow.heading - Math.atan2(p.fx, -p.fz)), look = Math.max(6, carNow.speed * 0.9);
  const steer = Math.max(-1, Math.min(1, (Math.atan2(uWant - f.u, look) - he) * 2.2)), dv = vWant - carNow.speed;
  return { throttle: dv > 0.3 ? Math.min(1, dv * 0.5) : 0, brake: dv < -0.3 ? Math.min(1, -dv * 0.4) : 0, steer };
}

for (const c of spills) test(`${c.name}: the game's car, driven down by a plain chaser, wins a medal without touching a curb`, () => {
  const rig = createRig({ world, car: makeCar(c.start.x, c.start.z, c.start.heading, ground(c.start.x, c.start.z)) });
  const run = createRun(c, { roads, world, ground });
  const hits = rig.car.hits;
  let out = null;
  for (let tick = 0; tick < 60 * 45 && !out; tick++) {
    rig.step(chaser(c, run.state.cargo, rig.car));
    const step = run.step({ t: (tick + 1) / 60, dt: 1 / 60, car: rig.car, onFoot: null, view });
    if (step.status !== 'running') out = step;
  }
  assert.equal(out?.status, 'done');
  assert.ok(out.result.medal, `${out.result.caught} of ${out.result.total}`);
  assert.ok(out.result.caught < out.result.total, 'not a sweep for a plain bot');
  assert.equal(rig.car.hits, hits);
});
