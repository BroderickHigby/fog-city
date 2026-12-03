// The trailer's wreck (wreck.mjs), the out-of-race flag (presets.mjs outOfRace), the preload (preloadPoints,
// hold-world.js) and the drift driver (drift-line.mjs) (node --test).
import test from 'node:test';
import assert from 'node:assert/strict';
import { simulateWreck, wreckAt, drawnPose, faceOf, restSpan, seeded, BODY, WRECK } from './wreck.mjs';
import { PRESETS, outOfRace, wreckPlan, preloadPoints, STORY, WRECKS, pathAhead } from './presets.mjs';
import { createHoldWorld } from './hold-world.js';
import { driftInput, padForRace, driftKeyAt } from './drift-line.mjs';
import { raceKeys, createRaceKeysState } from '../race/input.mjs';

const P = PRESETS['dax-wreck'];
const sim = simulateWreck({ seed: P.wreck.seed, a0: P.wreck.s0, lane: P.wreck.lane });

test('the wreck is the same every take (fixed seed, fixed step)', () => {
  const again = simulateWreck({ seed: P.wreck.seed, a0: P.wreck.s0, lane: P.wreck.lane });
  assert.equal(again.frames.length, sim.frames.length);
  for (const i of [0, 500, 900, 1300, sim.frames.length - 1]) assert.deepEqual(again.frames[i], sim.frames[i]);
  assert.deepEqual(again.events, sim.events);
  const a = seeded(7), b = seeded(7);
  for (let i = 0; i < 5; i++) assert.equal(a(), b());
});

test('the sequence: cruise, the kerb clip, the slide, the trip, the rolls, rest; on its roof or side', () => {
  const kinds = sim.events.map((e) => e.kind);
  assert.equal(kinds[0], 'clip'); assert.equal(kinds[1], 'trip'); assert.equal(kinds.at(-1), 'rest');
  assert.ok(kinds.filter((k) => k === 'hit').length >= 3, 'it lands hard more than once');
  assert.equal(sim.clipAt, WRECK.cruise, 'the clip comes after the 2 s handle');
  assert.ok(sim.tripAt > sim.clipAt + .3 && sim.tripAt < sim.clipAt + 1.5, 'it yaws and slides before it trips');
  assert.ok(sim.turns >= 1.5 && sim.turns <= 3, 'rolls 1.5 to 3 times: ' + sim.turns.toFixed(2));
  assert.ok(['roof', 'left', 'right'].includes(sim.face), 'rests on its roof or a side: ' + sim.face);
  assert.ok(sim.restAt - sim.clipAt < 6, 'at rest within 6 s of the clip');
  // real weight: it leaves the road, but not by much (the centre of mass under 3 m)
  const top = Math.max(...sim.frames.map((f) => f.h));
  assert.ok(top > BODY.below + .5 && top < 3, 'airborne between rolls: ' + top.toFixed(2));
  // it yaws hard before the trip (the slide), not only rolls left to right
  const atTrip = wreckAt(sim, sim.tripAt);
  assert.ok(Math.abs(atTrip.psi) > 1.1, 'sideways at the trip: ' + atTrip.psi.toFixed(2));
  // sparks while the body scrapes, and it slows all the way
  assert.ok(sim.frames.some((f) => f.scrape > .3 && f.phase === 'roll'));
  const v = (t) => wreckAt(sim, t).v;
  assert.ok(v(sim.clipAt) > 28 && v(sim.tripAt + .5) < v(sim.clipAt) && v(sim.restAt) < .5);
});

test('after rest it stays where it lies (the car is out of the race: no reset, no drive away)', () => {
  const a = wreckAt(sim, sim.restAt + .5), b = wreckAt(sim, WRECK.cruise + WRECK.most - .1);
  assert.ok(Math.hypot(a.a - b.a, a.c - b.c) < .05, 'it does not move');
  assert.ok(Math.abs(a.theta - b.theta) < .05);
  assert.equal(faceOf(b.theta), sim.face);
});

test('it stays on the carriageway and the taxi has room to pass it; the taxi never brakes for it', () => {
  for (const f of sim.frames) assert.ok(f.c > WRECK.kerb - .5 && f.c < 2.5, 'across the road: ' + f.c.toFixed(2) + ' at ' + f.t);
  const [lo, hi] = restSpan(sim), plan = wreckPlan(P, sim);
  assert.ok(lo > WRECK.kerb - 1 && hi < 0, 'rests in the left and middle lanes: ' + lo.toFixed(1) + ' to ' + hi.toFixed(1));
  const taxiHalf = .95;
  for (let s = plan.restS - 15; s <= plan.restS + 15; s += 1) assert.ok(plan.lane(s) - taxiHalf - hi > 1.5, 'a gap of 1.5 m or more at ' + s);
  assert.ok(Math.max(...Array.from({ length: 300 }, (_, i) => plan.lane(P.wreck.s0 - 60 + i * 2))) <= 2.5, 'never into the parked cars and the bike lane');
  assert.ok(P.taxi.cruise >= P.taxi.speed, 'it holds its pace');
  assert.ok(plan.taxiS0 < P.wreck.s0 && plan.restS > P.wreck.s0 + 60);
});

test('the drawn pose puts the centre of mass where the wreck has it, upside down too', () => {
  const road = { x: 100, z: -50, heading: -.62 };
  for (const t of [0, sim.tripAt + .2, sim.tripAt + .6, sim.restAt + 1]) {
    const w = { ...wreckAt(sim, t), phase: 'roll' };
    const d = drawnPose(w, road, 3);
    // vehicle.js: chassis at (x, y + pivot, z), yaw -heading; body turned by Euler XYZ (pitch, 0, roll); COM (0, below - pivot, 0) in the body
    const k = BODY.below - BODY.pivot, cr = Math.cos(d.roll), sr = Math.sin(d.roll), cp = Math.cos(d.pitch), sp = Math.sin(d.pitch);
    const lx = -k * sr, ly = k * cr * cp, lz = k * cr * sp, h = d.car.heading;
    const com = [d.car.x + Math.cos(h) * lx - Math.sin(h) * lz, d.car.y + BODY.pivot + ly, d.car.z + Math.sin(h) * lx + Math.cos(h) * lz];
    assert.ok(Math.hypot(com[0] - road.x, com[2] - road.z) < 1e-9, 'over the road point');
    assert.ok(Math.abs(com[1] - (3 + w.h)) < 1e-9, 'at the height');
    assert.ok(Math.abs(d.car.heading - (road.heading + w.psi)) < 1e-12);
  }
});

test('the out-of-race flag: Dax wrecks in S28, so every later scene has him off the course', () => {
  assert.deepEqual(WRECKS.map((w) => [w.car, w.scene]), [['dax', 'S28']]);
  assert.deepEqual(outOfRace('S28'), [], 'he is in the race in his own wreck scene');
  for (const s of ['S29', 'S32', 'S33', 'S34', 'S37']) assert.deepEqual(outOfRace(s), ['dax'], s);
  for (const s of ['S08', 'S09', 'S11', 'S14', 'S27']) assert.deepEqual(outOfRace(s), [], s);
  assert.deepEqual(outOfRace('S09', new URLSearchParams('wrecked=dax')), ['dax'], '?wrecked=dax for any shot');
  assert.equal(STORY.length, 37);
});

test('the preload covers the whole shot: the drive path, the race route and a fixed camera', () => {
  for (const id of ['drift-palace', 'drift-coit']) {
    const p = PRESETS[id];
    for (const [name, rig] of Object.entries(p.angles)) {
      const pts = preloadPoints(p, rig, {}, 45);
      const first = pathAhead(p.path, p.path[0][0], p.path[0][1], p.start.along), last = pathAhead(p.path, p.path[0][0], p.path[0][1], p.start.along + p.duration * p.want);
      assert.ok(pts.some((q) => Math.hypot(q.x - first.x, q.z - first.z) < 1), id + ' ' + name + ' start');
      assert.ok(pts.some((q) => Math.hypot(q.x - last.x, q.z - last.z) < 46), id + ' ' + name + ' end');
      if (rig.kind === 'fixed') assert.ok(pts.some((q) => Math.hypot(q.x - rig.eye[0], q.z - rig.eye[2]) < 1), 'the camera eye');
    }
  }
  const road = (a, c) => ({ x: a, y: 0, z: c });
  const pts = preloadPoints(P, P.angles.front, { road }, 45);
  assert.ok(pts[0].x <= P.wreck.s0 - P.taxi.behind && pts.some((q) => q.x >= P.wreck.s0 + 240), 'the route from the taxi start past the rest point');
  assert.ok(pts.some((q) => Math.abs(q.x - P.angles.front.eye[0]) < 1), 'the front camera');
});

test('the hold walks the stream point over every point and waits for the city at each', async () => {
  globalThis.requestAnimationFrame = (f) => setImmediate(f);
  const hold = createHoldWorld();
  assert.equal(globalThis.__trailerHold, hold);
  assert.equal(hold.viewer(), null, 'nothing held: the game streams round its own focus');
  const seen = [];
  let busy = 0;
  const settled = () => { const v = hold.viewer(); seen.push(v && `${v.x},${v.z}`); return busy-- <= 0; };
  busy = 5;
  const stats = await hold.preload([{ x: 1, z: 2 }, { x: 3, z: 4 }], { settled, least: 2, most: 40 });
  assert.equal(stats.waits, 2); assert.equal(stats.unsettled, 0);
  assert.ok(seen.includes('1,2') && seen.includes('3,4'));
  const cam = { position: { set(x, y, z) { this.v = [x, y, z]; } }, lookAt() {}, updateMatrixWorld() {} };
  hold.setAim((c) => c.position.set(9, 9, 9));
  hold.aim(cam);
  assert.deepEqual(cam.position.v, [9, 9, 9], 'the trailer camera, set right after main.js view()');
  hold.setFocus({ x: 5, z: 6 });
  assert.deepEqual(hold.viewer(), { x: 5, z: 6, speed: 0 });
  assert.equal(await hold.settle({ settled: () => true, least: 1 }), true);
  delete globalThis.__trailerHold;
});

test('the drift driver: grip to the window, the button held through it, let go once the car comes round', () => {
  const p = PRESETS['drift-palace'], key = p.drift.keys[0];
  const at = (along, heading, speed = 18, lateral = 0) => { const q = pathAhead(p.path, p.path[0][0], p.path[0][1], along); return { x: q.x, z: q.z, heading: heading ?? q.heading, speed, lateral, yawRate: 0 }; };
  const before = driftInput(at(key.from - 20), { path: p.path, want: p.want, keys: p.drift.keys });
  assert.equal(before.drift, false);
  const kick = driftInput(at(key.from + .5), { path: p.path, want: p.want, keys: p.drift.keys, state: { released: new Set() } });
  assert.equal(kick.drift, true); assert.equal(Math.sign(kick.steer), key.side); assert.ok(Math.abs(kick.steer) > .5, 'over the 0.5 start');
  // pointed well past the line (spun round to the right): the button is let go and stays let go
  const state = { released: new Set() };
  // (a stunt key's `hold`: never let go before it, smoke-2)
  const after = Math.max(12, (key.hold ?? 0) + 1);
  const early = at(key.from + Math.min(after - 2, (key.hold ?? 0) - 2)); early.heading += 1.2;
  if (key.hold) assert.equal(driftInput(early, { path: p.path, want: p.want, keys: p.drift.keys, state: { released: new Set() } }).drift, true, 'held through the hold');
  const past = at(key.from + after); past.heading += 1.2;
  assert.equal(driftInput(past, { path: p.path, want: p.want, keys: p.drift.keys, state }).drift, false);
  assert.equal(driftInput(at(key.from + after + 1), { path: p.path, want: p.want, keys: p.drift.keys, state }).drift, false, 'stays let go');
  assert.equal(driftKeyAt(p.drift.keys, key.to + 1), null);
});

test('the race pad gives the race key map back the same input (stick, triggers, the drift button)', () => {
  for (const input of [{ throttle: .9, steer: 1, brake: 0, drift: true }, { throttle: 0, steer: -.4, brake: .6, drift: false }, { throttle: .3, steer: .05, brake: 0, drift: true }]) {
    const p = padForRace(input);
    const pad = { axes: p.axes, buttons: Array.from({ length: 12 }, (_, i) => ({ value: p.buttons[i] ?? 0, pressed: (p.buttons[i] ?? 0) > .5 })) };
    const r = raceKeys(createRaceKeysState(), {}, pad, 15, 1 / 60).input;
    assert.ok(Math.abs(r.steer - input.steer) < 1e-6, 'steer ' + r.steer);
    assert.ok(Math.abs(r.throttle - input.throttle) < 1e-6 || input.brake > 0, 'throttle ' + r.throttle);
    assert.ok(Math.abs(r.brake - input.brake) < 1e-6, 'brake ' + r.brake);
    assert.equal(r.drift, input.drift);
  }
});
