// The Presidio run's tutorial lines (coach.mjs): one at a time, in order, each once, in the device's words.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createCoach, stepCoach, readSeen, writeSeen, STEPS, CONTROLS } from './coach.mjs';

const view = (o = {}) => ({ race: null, raceT: 0, fare: null, toDrop: null, ...o });
function play(coach, frames, device) {
  const lines = [];
  for (const [v, dt] of frames) {
    const r = stepCoach(coach, v, dt, device);
    coach = r.coach;
    if (r.line && lines.at(-1) !== r.line) lines.push(r.line);
  }
  return { coach, lines };
}

test('the first loop: each step shows once, in the order the player meets it', () => {
  const frames = [];
  for (let i = 0; i < 50; i++) frames.push([view({ race: 'countdown' }), .1]);
  for (let t = 0; t < 120; t += .5) frames.push([view({ race: 'racing', raceT: t }), .5]);
  for (let i = 0; i < 20; i++) frames.push([view({ fare: 'pickup' }), .5]);
  for (let d = 4000; d > 0; d -= 40) frames.push([view({ fare: 'drop', toDrop: d }), .5]);
  frames.push([view({ fare: 'complete' }), .5]);
  const { coach, lines } = play(createCoach(), frames, 'keys');
  assert.equal(lines.length, STEPS.length, lines.join('\n'));
  assert.match(lines[0], /Hold W/);
  assert.match(lines[1], /A and D/);
  assert.match(lines[2], /Space/);
  assert.match(lines[3], /green circle/);
  assert.match(lines[4], /Fort Point/);
  assert.match(lines[5], /gold circle/);
  assert.deepEqual(coach.seen, STEPS.map((s) => s.id));
  assert.equal(coach.current, null);
  // (a second loop in the same browser: nothing again)
  assert.equal(play(createCoach({ seen: coach.seen }), frames, 'keys').lines.length, 0);
});

test('a line goes when its job is done or its time is up', () => {
  let r = stepCoach(createCoach(), view({ race: 'countdown' }), .1);
  assert.match(r.line, /countdown/);
  r = stepCoach(r.coach, view({ race: 'racing', raceT: 0 }), .1);
  assert.equal(r.line, null, 'green: the launch line goes');
  assert.equal(r.changed, true);
  r = stepCoach(r.coach, view({ race: 'racing', raceT: 3 }), .1);
  assert.match(r.line, /Steer/);
  r = stepCoach(r.coach, view({ race: 'racing', raceT: 11 }), 8);
  assert.equal(r.line, null, 'shown for its time');
});

test('the words of the device in the hands', () => {
  for (const device of ['keys', 'touch', 'pad']) {
    const r = stepCoach(createCoach(), view({ race: 'grid' }), .1, device);
    assert.ok(r.line.includes(CONTROLS[device].gas), device + ': ' + r.line);
  }
  assert.equal(stepCoach(createCoach({ on: false }), view({ race: 'grid' }), .1).line, null);
});

test('the seen steps are kept on this device', () => {
  const m = new Map(), storage = { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) };
  assert.deepEqual(readSeen(storage), []);
  writeSeen(storage, ['launch', 'steer']);
  assert.deepEqual(readSeen(storage), ['launch', 'steer']);
  assert.deepEqual(readSeen({ getItem: () => 'nope' }), []);
});
