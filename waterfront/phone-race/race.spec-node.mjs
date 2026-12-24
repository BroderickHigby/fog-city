// The small phone game's race, without a page: node --test waterfront/phone-race/race.spec-node.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { chaseOf, createPhoneRace, HZ, paceOf, RULES } from './race.mjs';
import { FILES, readPhoneRace } from './data/read.mjs';

const [pack, boundary, street, race] = FILES.map((name, i) => { const bytes = fs.readFileSync(new URL('./data/' + name, import.meta.url)); return i ? JSON.parse(bytes) : new Uint8Array(bytes); });
const data = readPhoneRace({ pack, boundary, street, race });
const make = (options) => createPhoneRace(data, { seed: 1, cars: 6, ...options });

test('six cars on the grid; nothing moves before the start', () => {
  const it = make();
  assert.equal(it.phase, 'grid');
  assert.equal(it.count, 0);
  assert.equal(it.rivals.length, 5);
  const { x, z } = it.car;
  for (let i = 0; i < HZ; i++) it.step({ throttle: 1, brake: 0, steer: 0, drift: false, boost: false });
  assert.ok(Math.hypot(it.car.x - x, it.car.z - z) < .5, 'the car waits for the start');
});

test('a whole race by itself: it starts, it ends once, and it can be driven again', () => {
  const it = make(), seen = [];
  it.start();
  assert.equal(it.phase, 'count');
  let ticks = 0;
  for (; ticks < HZ * 260 && it.phase !== 'done'; ticks++) { it.step(it.autopilot()); for (const e of it.events) if (e.type === 'go' || e.type === 'finish') seen.push(e.type); }
  assert.deepEqual(seen, ['go', 'finish']);
  assert.ok(it.seconds > 95 && it.seconds < 240, `a race takes two to four minutes: ${it.seconds.toFixed(1)} s`);
  assert.ok(it.place >= 1 && it.place <= 6);
  assert.ok(it.left < 5, 'the finish line');
  const place = it.place;
  for (let i = 0; i < HZ * 2; i++) it.step(it.autopilot());
  assert.equal(it.place, place, 'the place does not change after the finish');
  it.again();
  assert.equal(it.phase, 'count');
  assert.ok(it.progress.best < 120, 'back on the grid');
  assert.equal(it.rivals.length, 5);
});

test('nobody drives alone: a driver who takes every boost has rivals around him, and so has a slow one', () => {
  for (const [name, hands, least] of [['every boost', {}, .6], ['no boost and slow', { boost: false, cruise: 36, lateral: 9 }, .6]]) {
    const it = make(); let ticks = 0, near = 0;
    it.start();
    for (let i = 0; i < HZ * 260 && it.phase !== 'done'; i++) {
      it.step(it.autopilot(hands));
      if (it.phase !== 'race') continue;
      ticks++;
      if (it.rivals.some((r) => Math.abs(r.d.progress.best - it.progress.best) < 45)) near++;
    }
    assert.ok(near / ticks > least, `${name}: a rival within 45 m for ${Math.round(100 * near / ticks)} % of the race`);
  }
});

test('a rival far behind chases, but not in the last metres', () => {
  assert.equal(chaseOf(1, 2000), 0, 'in front');
  assert.equal(chaseOf(-5, 2000), 1, 'far behind');
  assert.equal(chaseOf(-5, 100), 0, 'near the line');
  assert.ok(paceOf(1, 6, 1, 2000) < .5, 'a leader waits');
  assert.ok(paceOf(1, 6, 1, 50) >= RULES.band.endLeast, 'but not at the line');
});

test('the same seed and the same hands give the same race', () => {
  const run = () => { const it = make({ seed: 7 }); it.start(); for (let i = 0; i < HZ * 20; i++) it.step(it.autopilot()); return [it.car.x, it.car.z, it.place, ...it.rivals.map((r) => r.car?.x ?? it.rivalPose(r, 1).pose.x)]; };
  assert.deepEqual(run(), run());
});
