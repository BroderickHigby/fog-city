// LC_ALL=C node --test waterfront/race/smoke-2.spec-node.mjs
// Smoke-2 (trailer verdict 1, 2026-12-01): the smoke's shape, density and start; the late layer of the cinema look;
// the trailer's stunt tune and its scope (trailer drift presets only; the game's drift unchanged).
import assert from 'node:assert/strict';
import test from 'node:test';
import { TYRE_SMOKE, createSmoke, emitTyres, stepSmoke, look } from './tyre-smoke.mjs';
import { DRIFT, STUNT, driftHold, stepDrift, createDrift } from './drift.mjs';
import { RACE_TUNES, HOT_TUNE, CURRENT_TUNES } from './tune.mjs';
import { stepRaceCar, createRaceCar } from './race-car.mjs';
import { PRESETS } from '../trailer/presets.mjs';
import { LATE_LAYER, markLate, routeLate, unmarkLate, lateUniforms, LATE_GLSL } from '../look/late.js';

const DT = 1 / 60;
/** A drift north at 17 m/s for `seconds`, then `after` s of the smoke hanging; returns the sim and the puffs made. */
function run(seconds = 1.5, after = 0) {
  const sim = createSmoke(5);
  let car = { x: 0, y: 0, z: 0, heading: 0, speed: 15, lateral: -8 };
  const made = new Set();
  for (let t = 0; t < seconds; t += DT) {
    car = { ...car, z: car.z - car.speed * DT };
    emitTyres(sim, 'player', car, { smoking: true, ground: () => 0, dt: DT });
    for (const p of sim.list) made.add(p);
    stepSmoke(sim, DT);
  }
  for (let t = 0; t < after; t += DT) stepSmoke(sim, DT);
  return { sim, made: [...made] };
}
const top = (p) => { const L = look(p); return L.mid + L.size * .3; }; // the drawn billow's top (mid is a third of its height up; its shape fills ~0.8 of the cell)

test('shape: puffs differ in rise and size, some climb 3 to 4 m, the top is uneven (no flat slab)', () => {
  const { sim, made } = run(1.5, 1.5);
  const risers = made.filter((p) => p.riser), low = made.filter((p) => !p.riser);
  assert.ok(risers.length > made.length * .15 && risers.length < made.length * .45, 'about a third rise: ' + risers.length + '/' + made.length);
  assert.ok(new Set(made.map((p) => p.up.toFixed(2))).size > 20, 'each puff its own rise speed');
  const tops = sim.list.filter((p) => p.kind === 'smoke').map(top).sort((a, b) => a - b);
  const q = (f) => tops[Math.floor(f * (tops.length - 1))];
  assert.ok(q(.95) > 3 && q(.95) < 5.5, 'the highest reach 3 to 4 m: ' + q(.95).toFixed(2));
  assert.ok(q(.95) - q(.3) > 1, 'a ragged top, not a slab: ' + q(.3).toFixed(2) + ' to ' + q(.95).toFixed(2));
  // (the base stays on the road at first, then lifts unevenly)
  const young = made.filter((p) => p.age < .5 && p.age > .1);
  for (const p of young) assert.ok(p.y < .9, 'young puff on the road: ' + p.y.toFixed(2));
  assert.ok(new Set(made.map((p) => p.lift.toFixed(2))).size > 20, 'each lifts off at its own time');
});

test('density: thick near the tyre for the first half second, then thin, with holes', () => {
  const { made } = run(1.5);
  const a = (p, t) => look({ ...p, age: t }).alpha;
  const mean = (f) => made.reduce((s, p) => s + f(p), 0) / made.length;
  const early = mean((p) => a(p, .1)), late = mean((p) => a(p, 1.5));
  assert.ok(early > .4, 'thick at first: ' + early.toFixed(2));
  assert.ok(late < early * .45, 'thin after: ' + late.toFixed(2) + ' vs ' + early.toFixed(2));
  // (holes: some puffs are wisps)
  const a0 = made.map((p) => p.a0 * p.hole).sort((x, y) => x - y);
  assert.ok(a0[Math.floor(a0.length * .1)] < a0[Math.floor(a0.length * .9)] * .6, 'a spread of puff densities');
  assert.equal(TYRE_SMOKE.smoke.holes.length, 2);
});

test('start: the two rear streams join within about 0.3 s (no ropes from above), the fronts are light', () => {
  const S = TYRE_SMOKE.smoke;
  // (two puffs 1.56 m apart (the rear track): each at 0.3 s is wider than half that gap, from its own size alone)
  const mid = (r) => (r[0] + r[1]) / 2;
  const p = { kind: 'smoke', y: 0, age: .3, life: 4, s0: mid(S.s0), s1: mid(S.s1) * .85, tau: mid(S.tau), a0: .6, aspect: 1 };
  assert.ok(look(p).width > 1.56, 'joined at 0.3 s: ' + look(p).width.toFixed(2));
  assert.ok(S.s0[0] >= .5, 'born 0.5 m or more');
  assert.ok(S.front <= .15);
});

test('the smoke still hangs 3 s or more and fades out with no pop', () => {
  const S = TYRE_SMOKE.smoke;
  assert.ok(S.life[0] * .75 >= 2.2 && S.life[1] >= 5);
  const p = { kind: 'smoke', y: 0, age: 0, life: 4, s0: .6, s1: 3, tau: .3, a0: .6, aspect: 1, grow: 1 };
  let prev = 0;
  // (in over 2 to 3 frames, thinning as it swells in its first half second, then never more than 0.02 a frame: a long fade out)
  for (let t = 0; t <= 4; t += DT) { const al = look({ ...p, age: t }).alpha; assert.ok(Math.abs(al - prev) < (t < .06 ? .4 : t < .6 ? .12 : .02), 'no pop at ' + t.toFixed(2)); prev = al; }
  assert.ok(prev < .01);
});

test('the same seed and ticks give the same smoke (every camera of a take sees the same puffs)', () => {
  const a = run(1.2, .5).sim.list.map((p) => [p.x, p.y, p.z].map((v) => v.toFixed(5)).join()), b = run(1.2, .5).sim.list.map((p) => [p.x, p.y, p.z].map((v) => v.toFixed(5)).join());
  assert.deepEqual(a, b);
});

test('stunt tune: a wide arc for a trailer take only; the game drift is unchanged', () => {
  // the game's drift: the same numbers as before smoke-2
  assert.deepEqual(driftHold(0), { slip: DRIFT.slip, line: 1 });
  assert.equal(driftHold(-1).line, DRIFT.lineOut); assert.equal(driftHold(1).line, DRIFT.lineIn);
  // the stunt: a wider path steered out, the slip held between 25 and 36 degrees
  assert.ok(driftHold(-1, STUNT).line < DRIFT.lineOut && driftHold(0, STUNT).line < 1);
  for (const k of [-1, 0, 1]) { const s = driftHold(k, STUNT).slip * 180 / Math.PI; assert.ok(s >= 25 - 1e-9 && s <= 36 + 1e-9, 'slip ' + s); }
  // no game tune carries it; stepRaceCar passes it only when the tune has it
  for (const t of [...Object.values(RACE_TUNES), HOT_TUNE, ...Object.values(CURRENT_TUNES)]) assert.equal(t.stunt, undefined);
  const car = { speed: 20, lateral: 0 };
  let a = createRaceCar(), b = createRaceCar();
  let ra, rb;
  // (a right-hand drift started with the steer in, then steered out)
  for (let i = 0; i < 30; i++) { const controls = { drift: true, steer: i === 0 ? 1 : -1, throttle: 1, brake: 0 }; ra = stepRaceCar(a, RACE_TUNES.taxi, controls, car, DT); a = ra.raceCar; rb = stepRaceCar(b, { ...RACE_TUNES.taxi, stunt: STUNT }, controls, car, DT); b = rb.raceCar; }
  assert.equal(ra.tune.drift.line, DRIFT.lineOut, 'game: steered out, 0.7 of the limit');
  assert.equal(rb.tune.drift.line, STUNT.lineOut, 'stunt: a wide arc');
  // stepDrift without a stunt gives the same command as before
  const d = stepDrift(createDrift(), { held: true, steer: .6, speed: 20, car }, DT);
  assert.deepEqual(d.cmd && { slip: d.cmd.slip, line: d.cmd.line }, driftHold(.6));
  // only the trailer drift presets ask for it, and each holds its slide with a `hold`
  const stunts = Object.entries(PRESETS).filter(([, p]) => p.stunt).map(([id]) => id).sort();
  assert.deepEqual(stunts, ['drift-cityhall', 'drift-coit', 'drift-ferry', 'drift-lombard', 'drift-palace']); // (drift-takes-2: S17, S10, S12)
  for (const id of stunts) assert.ok(PRESETS[id].drift.keys[0].hold >= 45, id);
});

test('the late layer: marked meshes leave the main layer at the cinema level and come back after', () => {
  const layers = { mask: 1, set(n) { this.mask = 1 << n; } };
  const mesh = { layers, visible: true, parent: {}, geometry: { drawRange: { count: 6 } } };
  markLate(mesh);
  assert.equal(routeLate(true), 1);
  assert.equal(layers.mask, 1 << LATE_LAYER);
  routeLate(false);
  assert.equal(layers.mask, 1);
  unmarkLate(mesh);
  assert.equal(routeLate(true), 0);
  assert.equal(layers.mask, 1, 'unmarked: stays on the main layer');
  assert.equal(lateUniforms.fcLateOn.value, 0, 'off outside the late pass: the soft depth test keeps every pixel');
  assert.match(LATE_GLSL, /float lateSoft\(float fragDepth\)/);
});

test('drift-takes-2: a trailer launch burn-out smokes the rear tyres at a standstill, fades out, and is off by default', async () => {
  const { launchBurnAt } = await import('./tyre-smoke.mjs');
  assert.equal(launchBurnAt(-.1), 0);
  assert.equal(launchBurnAt(.2, { seconds: 1.6 }), 1);
  assert.ok(launchBurnAt(1.2, { seconds: 1.6 }) > 0 && launchBurnAt(1.2, { seconds: 1.6 }) < 1);
  assert.equal(launchBurnAt(1.6, { seconds: 1.6 }), 0);
  const car = { x: 0, y: 0, z: 0, heading: 0, speed: 1.5, lateral: 0 };
  const quiet = createSmoke(3), burn = createSmoke(3);
  for (let i = 0; i < 30; i++) {
    emitTyres(quiet, 'c', car, { smoking: true, dt: 1 / 60 });
    emitTyres(burn, 'c', car, { smoking: true, burn: 1, dt: 1 / 60 });
  }
  assert.equal(quiet.list.length, 0, 'no smoke at 1.5 m/s without the burn');
  assert.ok(burn.list.length > 20, 'the burn smokes at 1.5 m/s: ' + burn.list.length);
});
