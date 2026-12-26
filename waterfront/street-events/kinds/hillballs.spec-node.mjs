// Beach balls down the hill: four of six for whoever just drives on, all six for whoever steers; between the curbs, off the people.
import test from 'node:test';
import assert from 'node:assert/strict';
import { HILL, hillballs } from './hillballs.mjs';
import { createStage } from '../stage.mjs';

const start = (stage, m = 130) => { const run = hillballs.start(stage.env, stage.at(m)); assert.ok(run); return run; };
const each$ = HILL.cents + HILL.gold * 100;

test('up the hill and down it, at 20 to 90 mph, a car that keeps its lane meets at least four, and is soon through', () => {
  for (const mph of [20, 35, 60, 90]) for (const slope of [0.09, -0.09, 0.2, -0.2]) {
    const stage = createStage({ slope, length: 2500 }), run = start(stage, Math.max(105, mph * 0.447 * 8));
    let first = 0;
    const how = stage.drive(run, { mph, seconds: 60, u: 2.4, each: (i, t) => { if (i.hits && !first) first = t; } }), hits = run.info().hits, at = `${mph} mph, slope ${slope}`;
    assert.equal(how, 'joined', at); assert.ok(hits >= 4, `${at}: ${hits} hits`); assert.ok(stage.t - first < 14, `${at}: ${stage.t - first} s`);
    assert.ok(stage.cents >= hits * HILL.cents + 300 && stage.cents <= 6 * each$ + HILL.all, `${at}: ${stage.cents} cents`);
    run.end();
    assert.equal(stage.used(), 0);
  }
});
test('who steers for them gets all six, and the bonus', () => {
  const stage = createStage({ slope: -0.08, length: 2500 }), run = start(stage);
  const how = stage.drive(run, { mph: 30, seconds: 60, u: (t, car) => run.info().aim?.x ?? car.x });
  assert.equal(how, 'joined'); assert.equal(run.info().hits, 6); assert.ok(stage.cents >= 6 * HILL.cents + HILL.all); assert.ok(stage.sounds.includes('all-six'));
});
test('who is on the far side of a wide street gets nothing, loses nothing, and it is over', () => {
  const stage = createStage({ slope: 0.08, width: 60, length: 2500 }), run = start(stage);
  const how = stage.drive(run, { mph: 40, seconds: 60, u: (t, car) => (run.info().near?.lead < 60 ? car.x + 1 : 2) });
  assert.ok(how, 'it is over'); assert.ok(run.info().hits <= 3); assert.equal(stage.cents >= run.info().hits * HILL.cents, true);
  run.end();
  const away = createStage({ slope: 0.08 }), other = start(away);
  assert.equal(away.drive(other, { mph: 0, seconds: 80 }) !== null, true, 'nobody comes: over all the same'); assert.equal(away.cents, 0);
});
test('they stay between the curbs and never touch anyone', () => {
  const people = Array.from({ length: 14 }, (_, i) => ({ x: -4 + (i * 2.7) % 8, z: -40 - i * 14, r: 0.35 }));
  for (const slope of [0.12, -0.12]) {
    const stage = createStage({ slope, length: 1200, people }), balls = [], { env } = stage, take = env.actors.balls.take;
    env.actors.balls.take = (n) => { const block = take(n); return { ...block, put(i, x, y, z, q, r) { balls[i] = { x, z, r }; }, hide(i) { balls[i] = null; } }; };
    const run = start(stage, 120);
    let least = Infinity, out = 0;
    stage.drive(run, { mph: 30, seconds: 40, u: 2, each: () => { for (const b of balls) if (b) { out = Math.max(out, Math.abs(b.x) + b.r * 0.4); for (const p of people) least = Math.min(least, Math.hypot(b.x - p.x, b.z - p.z) - b.r - p.r); } } });
    assert.ok(least > 0.4, `slope ${slope}: ${least} m`); assert.ok(out < 6.2, `slope ${slope}: out to ${out} m`);
    run.end();
  }
});
test('end() at any moment, and twice, leaves nothing behind; no room, nothing taken', () => {
  for (const seconds of [0, 1, 4, 6, 7, 9, 30]) {
    const stage = createStage({ slope: 0.1 }), run = start(stage);
    stage.drive(run, { seconds }); run.end(); run.end();
    assert.equal(stage.used(), 0, 'after ' + seconds + ' s');
  }
  const full = createStage({ slope: 0.1 });
  full.env.actors.spots.take = () => null;
  assert.equal(hillballs.start(full.env, full.at(120)), null); assert.equal(full.used(), 0);
  assert.ok(hillballs.needs.slopeLeast >= 0.05);
});
