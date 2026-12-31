// "Start now" from the list after a race, as the web game takes a player to a challenge close by: race-end/offer.mjs endOffer lists
// the playground's nearest things to do (`playground?.nearest?.(car.x, car.z, 40)`, one of each kind, END.challenges), and a row
// picked runs `race.stop(car); playground?.startFromMap?.(id)`. playground/index.js startFromMap: letGo, then goTo(jumpTarget(start,
// challenge), name, ...) under hop.js's picture: the car is put at the challenge's line at once (hop.mjs 'move'), the picture stands
// while the streets there are built (the drive's slice is whole and built: HOP.least), the brakes held all the while (main.js
// hopCity.hold, `hopHeld`), then it fades in HOP.fade with the car free, and once it has gone the challenge begins (begin(id): its count).
// Held here on the drive's own streets after the Fisherman's Wharf stake race, its result card up beside the list.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createDriveCore } from '../core/drive-core.mjs';
import { PLAYGROUND_PHASES } from '../core/playground.mjs';
import { SLICE_FILE } from '../tools/export-slice.mjs';
import { HOP } from '../../waterfront/playground/hop.mjs';
import { RACE_PHASES } from '../core/race-session.mjs';
import { DT } from '../../src/sim/contract.ts';

const text = readFileSync(SLICE_FILE('embarcadero'), 'utf8');
const settle = () => new Promise(setImmediate);

test('Start now from the list after a race: the race ends, the car is put at the challenge\'s line under the cover, held, then the challenge counts in', { timeout: 1_200_000 }, async () => {
  const core = createDriveCore(text, { traffic: true });
  core.startRace({ course: 'wharf', rivals: 3, seed: 7 });
  let finish = null;
  for (let t = 0; t < 60 * 60 * 5 && !finish; t++) { core.stepRaceDriver(); for (const e of core.takeEvents()) if (e.type === 'finish') finish = e; }
  assert.ok(finish && finish.how === 'line', 'the wharf race was finished at its line');
  let list = null;
  for (let k = 0; k < 60 * 6 && !list; k++) { core.step({}); await settle(); if (core.takeEvents().some((e) => e.type === 'race-end' && e.go === 'list')) list = core.raceEndList(); }
  assert.ok(list, 'the list after the race');
  assert.equal(core.frame().racePhase, RACE_PHASES.result, 'beside the result card');
  // (the nearest of each kind: the time trial from Pier 39, 400 ft off, and the Embarcadero's speed trap)
  const tried = list.rows.filter((r) => r.id.startsWith('try:'));
  assert.deepEqual(tried.map((r) => [r.id, r.heading]), [['try:tt-pier39-ghirardelli', 'Around the city'], ['try:trap-embarcadero', null]]);
  const id = tried[0].id.slice(4), c = core.playgroundInfo().markers.find((m) => m.id === id);

  // the pick: the race stopped and left at once, the list gone, the car at the line, the cover up
  assert.equal(core.raceEndPick(tried[0].id), true);
  const picked = core.takeEvents();
  const kinds = picked.map((e) => e.type);
  assert.ok(kinds.indexOf('race-end') >= 0 && kinds.indexOf('race-end') < kinds.indexOf('leave') && kinds.indexOf('leave') < kinds.findIndex((t, i) => t === 'recover' && picked[i].playground),
    `race.stop() and the race left, then the car put there: ${kinds.join(', ')}`);
  assert.equal(core.race, null, 'the race is over');
  assert.equal(core.raceEndList(), null, 'the list is gone');
  const put = picked.find((e) => e.type === 'recover' && e.playground);
  assert.ok(Math.hypot(put.x - c.x, put.z - c.z) < 1e-6, 'jumpTarget: on the challenge\'s line');
  assert.deepEqual(core.playgroundText().hop, { name: c.name, line: null, phase: 'load' }, 'hop.js: the place\'s name on the picture');
  assert.equal(core.playgroundText().phase, PLAYGROUND_PHASES.free);

  // the picture stands HOP.least with the brakes held, whatever the pedals say; then it fades HOP.fade with the car free; then the count
  const steps = [];
  for (let k = 0; k < 120; k++) {
    const f = core.step({ throttle: 1 });
    await settle();
    const t = core.playgroundText(), events = core.takeEvents();
    steps.push({ k, phase: t.hop?.phase ?? null, stage: t.phase, throttle: f.throttle, speed: Math.hypot(core.car.speed, core.car.lateral ?? 0), started: events.some((e) => e.type === 'playground' && e.what === 'start' && e.id === id),
      off: events.some((e) => e.type === 'recover' && !e.playground), placed: events.find((e) => e.type === 'recover' && e.playground) ?? null });
  }
  const loads = steps.filter((s) => s.phase === 'load'), fades = steps.filter((s) => s.phase === 'fade'), start = steps.find((s) => s.started);
  // (hop.mjs sums the steps' seconds: 42 sixtieths come to a hair under 0.7, so it may stand a tick more)
  assert.ok(Math.abs(loads.length - HOP.least / DT) <= 1, `the picture stands HOP.least (${loads.length} ticks)`);
  assert.ok(loads.every((s) => s.throttle === 0 && s.speed < 0.05), `hopHeld: the brakes held under the picture (most ${Math.max(...loads.map((s) => s.speed)).toFixed(3)} m/s)`);
  assert.ok(Math.abs(fades.length - HOP.fade / DT) <= 1, `it fades HOP.fade (${fades.length} ticks)`);
  // (the hop steps after the drive's own step, as index.js's hop.frame() runs after main.js's: the tick it turns to its fade was still held)
  assert.ok(fades[0].throttle === 0 && fades.slice(1).every((s) => s.throttle === 1), `the car goes as the picture does (${fades.map((s) => s.throttle).join('')})`);
  assert.ok(start && start.k === fades.at(-1).k + 1 && start.phase === null, 'once the picture has gone the challenge begins');
  assert.equal(start.stage, PLAYGROUND_PHASES.count, 'its count');
  assert.ok(!steps.some((s) => s.off), 'no put-back off the line under it');
  // (begin(id) puts a trial's car on its line, facing its way: where the cover put it, with its heading, jumpTarget's `heading`)
  assert.ok(start.placed && Math.hypot(start.placed.x - put.x, start.placed.z - put.z) < 1e-6 && Math.abs(start.placed.heading - put.heading) < 1e-9,
    'the challenge begins where the cover put the car, facing the same way');
  console.log(JSON.stringify({ line: finish.tick ?? null, rows: list.rows.map((r) => r.id), at: [put.x, put.z, put.heading], load: loads.length, fade: fades.length, start: start.k }));
});
