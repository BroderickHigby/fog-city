// Playground: scoring, medals, personal bests and the run state machines (synthetic cars, no world).
import assert from 'node:assert/strict';
import test from 'node:test';
import { landing, jumpScore, jumpPoints, trialScore, trialPar, driftRate, driftScore, trapScore, photoScore, deliveryScore, medalFor, clock } from './score.mjs';
import { createBests, STORE_KEY } from './bests.mjs';
import { createRun, judgePhoto, slipDeg, frame } from './runs.mjs';
import { resolveChallenge, CHALLENGES, forward } from './challenges.mjs';

const memory = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), m }; };
const car = (o = {}) => ({ x: 0, z: 0, y: 0, heading: 0, speed: 0, lateral: 0, grounded: true, airTicks: 0, landingSpeed: 0, roll: 0, pitch: 0, personBumps: 0, hits: 0, ...o });

test('landing grades: clean, hard, rough, rolled', () => {
  assert.equal(landing({ landingSpeed: 2 }).label, 'Clean landing');
  assert.equal(landing({ landingSpeed: 5 }).factor, 0.75);
  assert.equal(landing({ landingSpeed: 9 }).factor, 0.5);
  assert.equal(landing({ landingSpeed: 1, roll: 1.2 }).label, 'Rolled it');
  assert.equal(landing({ landingSpeed: 2, yawOff: 0.6 }).label, 'Hard landing');
});

test('jump points grow with distance and air; a clean par jump wins gold, half of it bronze', () => {
  assert.equal(jumpPoints(10, 0.5), 120);
  assert.ok(jumpPoints(20, 1) > jumpPoints(10, 0.5));
  assert.equal(jumpScore({ dist: 33, air: 1.45, land: { landingSpeed: 2 } }, 24).medal, 'gold');
  assert.equal(jumpScore({ dist: 16, air: 0.7, land: { landingSpeed: 2 } }, 24).medal, 'bronze');
  assert.equal(jumpScore({ dist: 33, air: 1.45, land: { landingSpeed: 9 } }, 24).medal, 'bronze'); // (a rough landing halves it)
  assert.equal(jumpScore({ dist: 3, air: 0.2, land: {} }, 24).medal, null);
});

test('trial: par is the route at cruise speed; faster scores more; medals by time', () => {
  assert.equal(trialPar(2100), 100);
  const atPar = trialScore(100, 100), slow = trialScore(130, 100), fast = trialScore(90, 100);
  assert.equal(atPar.score, 1000);
  assert.ok(fast.score > atPar.score && slow.score < atPar.score);
  assert.equal(atPar.medal, 'gold'); assert.equal(slow.medal, 'bronze'); assert.equal(trialScore(140, 100).medal, null);
  assert.equal(clock(83.25), '1:23.3');
  assert.equal(clock(119.96), '2:00.0');
});

test('drift rate needs slip and speed; trap and photo and delivery medals', () => {
  assert.equal(driftRate(5, 20), 0);
  assert.equal(driftRate(30, 3), 0);
  assert.ok(driftRate(30, 15) > driftRate(20, 15));
  assert.equal(driftScore(1600).medal, 'gold');
  assert.equal(trapScore(45).medal, 'silver'); // 101 mph
  assert.equal(trapScore(30).medal, null);
  assert.equal(photoScore(3, 3, 100).medal, 'gold');
  assert.equal(photoScore(1, 3, 100).score, 300);
  assert.equal(deliveryScore(5, 5, 40, true).score, 1300);
  assert.equal(deliveryScore(4, 5, 40, true).score, 800);
  assert.equal(medalFor(5, [10, 20, 30]), null);
});

test('personal bests: kept per challenge, only a higher score replaces it, the best medal stays', () => {
  const s = memory(), b = createBests(s);
  let r = b.record('jump-green', { score: 300, medal: 'silver', detail: 'a' });
  assert.ok(r.isNew && r.medalUp);
  r = b.record('jump-green', { score: 200, medal: 'bronze' });
  assert.ok(!r.isNew && !r.medalUp);
  assert.equal(b.get('jump-green').score, 300);
  r = b.record('jump-green', { score: 350, medal: 'bronze' });
  assert.ok(r.isNew);
  assert.equal(b.get('jump-green').medal, 'silver');
  assert.equal(b.get('jump-green').tries, 3);
  // (a new page reads the same record)
  const again = createBests(s);
  assert.equal(again.get('jump-green').score, 350);
  assert.equal(again.runs(), 3);
  assert.deepEqual(again.tally(), { bronze: 0, silver: 1, gold: 0, done: 1 });
  assert.ok(JSON.parse(s.m.get(STORE_KEY)).bests['jump-green']);
  // (no storage, or broken storage: still works for the session)
  const none = createBests(null); none.record('x', { score: 1 }); assert.equal(none.get('x').score, 1);
  const broken = { getItem: () => '{bad', setItem: () => { throw Error('full'); } };
  assert.equal(createBests(broken).record('x', { score: 2 }).isNew, true);
});

test('a jump run: approach, take-off at the crest, air, landing, score', () => {
  const ch = resolveChallenge(CHALLENGES.find((c) => c.id === 'jump-green'));
  const { fx, fz } = forward(ch.heading);
  const run = createRun(ch);
  const at = (along) => ({ x: ch.crest.x + fx * along, z: ch.crest.z + fz * along });
  let out, t = 0;
  for (let a = -100; a <= 0; a += 5) out = run.step({ t: t += 0.2, dt: 0.2, car: car({ ...at(a), heading: ch.heading, speed: 20 }) });
  assert.equal(out.status, 'running');
  for (let k = 1; k <= 60; k++) out = run.step({ t: t += 1 / 60, dt: 1 / 60, car: car({ ...at(k / 3), heading: ch.heading, speed: 20, grounded: false, airTicks: k }) });
  out = run.step({ t: t += 1 / 60, dt: 1 / 60, car: car({ ...at(20.5), heading: ch.heading, speed: 19, landingSpeed: 2 }) });
  assert.equal(out.status, 'done');
  assert.ok(Math.abs(out.result.dist - 20.5) < 0.01 && Math.abs(out.result.air - 61 / 60) < 1e-9);
  assert.match(out.result.detail, /Clean landing/);
  assert.equal(out.result.medal, 'gold'); // (par 14 m)
});

test('a jump run fails with no air past the crest, and any touch of a person voids a run', () => {
  const ch = resolveChallenge(CHALLENGES.find((c) => c.id === 'jump-green'));
  const { fx, fz } = forward(ch.heading);
  let run = createRun(ch), out;
  for (let a = -50; a <= 60; a += 5) out = run.step({ t: 1, dt: .1, car: car({ x: ch.crest.x + fx * a, z: ch.crest.z + fz * a, speed: 8 }) });
  assert.equal(out.status, 'failed');
  run = createRun(ch);
  run.step({ t: 0, dt: .1, car: car({ ...ch.start }) });
  out = run.step({ t: .1, dt: .1, car: car({ ...ch.start, personBumps: 1 }) });
  assert.equal(out.status, 'failed'); assert.match(out.reason, /People first/);
});

test('trap: the speed through the gate, crossing it forward', () => {
  const ch = resolveChallenge(CHALLENGES.find((c) => c.id === 'trap-embarcadero'));
  const { fx, fz } = forward(ch.heading), run = createRun(ch);
  let out;
  for (const a of [-20, -5, 4]) out = run.step({ t: 1, dt: .1, car: car({ x: ch.gate.x + fx * a, z: ch.gate.z + fz * a, speed: 29 }) });
  assert.equal(out.status, 'done');
  assert.equal(out.result.score, Math.round(29 * 2.23694 * 10));
});

test('drift: points only inside the ring and while sliding', () => {
  const ch = resolveChallenge(CHALLENGES.find((c) => c.id === 'drift-beach')), run = createRun(ch);
  let out, t = 0;
  const slide = car({ ...ch.center, speed: 14, lateral: -6 }); // ~23 degrees
  assert.ok(slipDeg(slide) > 20);
  for (let k = 0; k < 60; k++) out = run.step({ t: t += .1, dt: .1, car: slide });
  const inside = run.state.points;
  assert.ok(inside > 300, String(inside));
  for (let k = 0; k < 60; k++) out = run.step({ t: t += .1, dt: .1, car: car({ x: ch.center.x + 500, z: ch.center.z, speed: 14, lateral: -6 }) });
  assert.equal(run.state.points, inside);
  for (let k = 0; k < 200 && out.status === 'running'; k++) out = run.step({ t: t += .1, dt: .1, car: slide });
  assert.equal(out.status, 'done');
});

test('delivery: stop at each door in order; scrapes cost the clean bonus', () => {
  const ch = resolveChallenge(CHALLENGES.find((c) => c.id === 'deliver-ferry'));
  const drops = [{ x: 0, z: 100, street: 'A' }, { x: 100, z: 100, street: 'B' }];
  const run = createRun(ch, { drops });
  let out = run.step({ t: 1, dt: .1, car: car({ x: 0, z: 100, speed: 8 }) });
  assert.equal(run.state.next, 0); // (too fast)
  out = run.step({ t: 2, dt: .1, car: car({ x: 3, z: 100, speed: 1 }) });
  assert.equal(out.events[0].type, 'drop');
  out = run.step({ t: 3, dt: .1, car: car({ x: 50, z: 100, speed: 10, hits: 1 }) });
  out = run.step({ t: 4, dt: .1, car: car({ x: 100, z: 104, speed: 0, hits: 1 }) });
  assert.equal(out.status, 'done');
  assert.equal(out.result.score, 2 * 200 + Math.round((150 - 4) * 5));
});

test('photo: stopped, in range, facing the sight; the hunt ends with all three', () => {
  const ch = resolveChallenge(CHALLENGES.find((c) => c.id === 'photo-embarcadero')), run = createRun(ch);
  const ferry = ch.targets[0];
  const view = (dx, dz, look) => ({ x: ferry.x + dx, z: ferry.z + dz, fx: Math.sin(look), fz: -Math.cos(look) });
  // (200 m west of the clock tower, looking east)
  let s = { t: 1, dt: .1, car: car({ speed: 0 }), view: view(-200, 0, Math.PI / 2), snap: true };
  assert.equal(judgePhoto([ferry], { ...s, car: car({ speed: 10 }) }).hint, 'Stop to frame the photo');
  assert.equal(judgePhoto([ferry], { ...s, view: view(-200, 0, -Math.PI / 2) }).target, null);
  let out = run.step(s);
  assert.equal(out.events[0].type, 'photo');
  for (const t of ch.targets.slice(1)) {
    const v = { x: t.x - 300, z: t.z, fx: 1, fz: 0 };
    out = run.step({ ...s, t: 50, view: v });
  }
  assert.equal(out.status, 'done');
  assert.equal(out.result.medal, 'gold');
});

test('frame: along and across a heading', () => {
  const f = frame({ x: 0, z: 0 }, 0, { x: 2, z: -10 }); // heading north; the point 10 m ahead, 2 m right
  assert.ok(Math.abs(f.along - 10) < 1e-9 && Math.abs(f.across - 2) < 1e-9);
});
