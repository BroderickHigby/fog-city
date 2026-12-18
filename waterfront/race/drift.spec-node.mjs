// Race Dax M3: hold to drift, release for the kick (race plan 2.4).
import test from 'node:test';
import assert from 'node:assert/strict';
import { DRIFT, createDrift, stepDrift, driftLevel, driftHold, slipOf, driftPush } from './drift.mjs';
import { createRaceCar, stepRaceCar, settleRaceCar } from './race-car.mjs';
import { RACE_TUNES } from './tune.mjs';
import { BOOST } from './boost.mjs';

const dt = 1 / 60;
const DEG = Math.PI / 180;
const car = (speed = 22, slipDeg = 28) => ({ speed: speed * Math.cos(slipDeg * DEG), lateral: -speed * Math.sin(slipDeg * DEG), sinceContact: 600 });
function hold(d, c, ticks) {
  const events = [];
  let last = null;
  for (let i = 0; i < ticks; i++) { last = stepDrift(d, c(i), dt); d = last.drift; events.push(...last.events); }
  return { d, events, last };
}

test('the start: button held, steer over 0.5, speed over 14 m/s, on the first tick all three are true', () => {
  const base = { held: true, steer: .6, speed: 20, car: car(20, 0) };
  assert.equal(stepDrift(createDrift(), base, dt).drift.phase, 'drift');
  assert.equal(stepDrift(createDrift(), { ...base, steer: .5 }, dt).drift.phase, 'off');
  assert.equal(stepDrift(createDrift(), { ...base, speed: 14 }, dt).drift.phase, 'off');
  assert.equal(stepDrift(createDrift(), { ...base, held: false }, dt).drift.phase, 'off');
  // A press 150 ms before the steer still works.
  const r = hold(createDrift(), (i) => ({ ...base, steer: i < 9 ? 0 : -.8 }), 12);
  assert.equal(r.d.phase, 'drift');
  assert.equal(r.d.side, -1);
  assert.equal(r.events.filter((e) => e.type === 'start').length, 1);
});

test('the hold: 28 degrees centred, 40 steering in, 18 out; the path 1.0, 1.3 and 0.7 x the lateral limit', () => {
  const near = (a, b) => Math.abs(a - b) < 1e-9;
  assert.ok(near(driftHold(0).slip, 28 * DEG) && near(driftHold(0).line, 1));
  assert.ok(near(driftHold(1).slip, 40 * DEG) && near(driftHold(1).line, 1.3));
  assert.ok(near(driftHold(-1).slip, 18 * DEG) && near(driftHold(-1).line, .7));
  const r = stepDrift(createDrift(), { held: true, steer: -1, speed: 22, car: car() }, dt);
  assert.deepEqual({ side: r.cmd.side, exit: r.cmd.exit }, { side: -1, exit: false });
  assert.ok(near(r.cmd.line, 1.3), 'full steer toward the drift side is steer in');
});

test('levels at 0.6, 1.1 and 1.7 s; the kick +1.5, +3.0, +4.5 m/s paid at 9 m/s^2, power x1.25 for 0.4, 0.8, 1.2 s', () => {
  assert.deepEqual([.59, .6, 1.1, 1.7, 3].map(driftLevel), [0, 1, 2, 3, 3]);
  for (const [seconds, level] of [[.7, 1], [1.2, 2], [1.8, 3]]) {
    const ticks = Math.round(seconds * 60);
    const r = hold(createDrift(), (i) => ({ held: i < ticks, steer: i < 3 ? 1 : 0, throttle: 1, speed: 22, car: car() }), ticks + 120);
    const lv = DRIFT.levels[level - 1];
    const kick = r.events.find((e) => e.type === 'kick');
    assert.equal(kick?.level, level);
    // Re-run and add up the kick and the power ticks.
    let d = createDrift(), paid = 0, power = 0, most = 0;
    for (let i = 0; i < ticks + 120; i++) {
      const s = stepDrift(d, { held: i < ticks, steer: i < 3 ? 1 : 0, throttle: 1, speed: 22, car: car(22, i < ticks ? 28 : 0) }, dt);
      d = s.drift; paid += s.kick * dt; most = Math.max(most, s.kick); if (s.powerScale > 1) power++;
    }
    assert.ok(Math.abs(paid - lv.kick) < 1e-9, level + ': ' + paid);
    assert.ok(most <= DRIFT.kickRate + 1e-9, 'never more than 9 m/s^2');
    assert.equal(power, Math.round(lv.power * 60));
  }
  // Under 0.6 s: no kick.
  const short = hold(createDrift(), (i) => ({ held: i < 30, steer: 1, speed: 22, car: car() }), 60);
  assert.equal(short.events.find((e) => e.type === 'cancel')?.reason, 'release');
  assert.equal(short.events.some((e) => e.type === 'kick'), false);
});

test('no kick: the brake held 0.3 s, under 10 m/s, or a wall hit over 20 degrees', () => {
  const start = (extra) => hold(createDrift(), (i) => ({ held: true, steer: 1, speed: 22, car: car(), ...(i > 50 ? extra(i) : {}) }), 90);
  const braked = start(() => ({ brake: 1 }));
  assert.equal(braked.events.find((e) => e.type === 'cancel')?.reason, 'brake');
  const at = braked.events.findIndex((e) => e.type === 'cancel');
  assert.ok(at > 0);
  assert.equal(start(() => ({ brake: .3 })).d.phase, 'drift', 'a light brake does not end it');
  assert.equal(start(() => ({ speed: 9.5 })).events.find((e) => e.type === 'cancel')?.reason, 'slow');
  assert.equal(start(() => ({ wallSin: Math.sin(25 * DEG) })).events.find((e) => e.type === 'cancel')?.reason, 'wall');
  assert.equal(start(() => ({ wallSin: Math.sin(15 * DEG) })).d.phase, 'drift', 'a glancing touch keeps the drift');
});

test('the exit hands back to grip once the slip is under 5 degrees; the meter gains 10 per s of drift', () => {
  let r = hold(createDrift(), () => ({ held: true, steer: 1, speed: 22, car: car() }), 60);
  assert.ok(Math.abs(r.d.total - 1) < 1e-9);
  r = hold(r.d, () => ({ held: false, steer: 0, speed: 22, car: car(22, 12) }), 3);
  assert.equal(r.d.phase, 'exit');
  assert.equal(r.last.cmd.exit, true);
  r = hold(r.d, () => ({ held: false, steer: 0, speed: 22, car: car(22, 3) }), 2);
  assert.equal(r.d.phase, 'off');
  let gain = 0, d = createDrift();
  for (let i = 0; i < 90; i++) { const s = stepDrift(d, { held: true, steer: 1, speed: 22, car: car() }, dt); d = s.drift; gain += s.gain; }
  assert.ok(Math.abs(gain - 15) < 1e-6, String(gain));
});

test('a linked drift within 0.6 s of a kick keeps counting: a pair of corners reaches level 3, paid once', () => {
  let d = createDrift(), paid = 0;
  const run = (ticks, held, steer) => { for (let i = 0; i < ticks; i++) { const s = stepDrift(d, { held, steer, throttle: 1, speed: 22, car: car(22, held ? 28 : 2) }, dt); d = s.drift; paid += s.kick * dt; } };
  run(70, true, 1); // 1.17 s: level 2
  run(20, false, 0); // released: +3.0, 0.33 s
  run(40, true, -1); // linked, the other way: 1.17 + 0.67 = 1.83 s: level 3
  run(60, false, 0);
  assert.ok(Math.abs(paid - 4.5) < 1e-9, 'level 3 in all: 3.0 then 1.5 more: ' + paid);
});

test('race-car: the composed tune carries the drift, the kick, the thrust and the scales; settle stops both', () => {
  let rc = createRaceCar(100);
  const tune = RACE_TUNES.taxi;
  let r = stepRaceCar(rc, tune, { drift: true, boost: true, steer: 1, throttle: 1 }, { speed: 22, lateral: 0, sinceContact: 600 }, dt);
  assert.equal(r.tune.drift.side, 1);
  assert.equal(r.tune.thrust, BOOST.punch);
  assert.equal(r.tune.lateralScale, .92);
  assert.equal(r.tune.power, tune.power, 'the tune itself is unchanged');
  assert.equal(slipOf({ speed: 1, lateral: -1 }, 1) > 0, true);
  rc = settleRaceCar(r.raceCar);
  assert.equal(rc.drift.phase, 'off');
  assert.equal(rc.boost.t, -1);
  r = stepRaceCar(rc, tune, {}, { speed: 22, lateral: 0, sinceContact: 600 }, dt);
  assert.equal(r.tune.drift, null);
  assert.equal(r.tune.thrust, 0);
});

test('the push (physics pass): +4 m/s at 0.6 s of drift to +6.5 m/s at 2.0 s, paid evenly over 1.5 to 2.5 s, no power bonus', () => {
  assert.deepEqual(driftPush(.5), { gain: 0, seconds: 0 });
  assert.deepEqual(driftPush(.6), { gain: 4, seconds: 1.5 });
  assert.deepEqual(driftPush(2), { gain: 6.5, seconds: 2.5 });
  assert.deepEqual(driftPush(3), { gain: 6.5, seconds: 2.5 });
  assert.ok(Math.abs(driftPush(1.3).gain - 5.25) < 1e-9 && Math.abs(driftPush(1.3).seconds - 2) < 1e-9);
  for (const seconds of [.7, 1.2, 1.8, 2.4]) {
    const ticks = Math.round(seconds * 60);
    let d = createDrift(), paid = 0, most = 0, power = 0, first = -1, last = -1;
    for (let i = 0; i < ticks + 240; i++) {
      const r = stepDrift(d, { held: i < ticks, steer: i < 3 ? 1 : 0, throttle: 1, speed: 22, car: car(22, i < ticks ? 28 : 0), reward: 'push' }, dt);
      d = r.drift; paid += r.kick * dt; most = Math.max(most, r.kick); if (r.powerScale > 1) power++;
      if (r.kick > 0) { if (first < 0) first = i; last = i; }
    }
    const want = driftPush(Math.round(seconds * 60) / 60);
    assert.ok(Math.abs(paid - want.gain) < 1e-6, seconds + ': paid ' + paid);
    assert.ok(Math.abs((last - first + 1) / 60 - want.seconds) < 2 / 60, seconds + ': over ' + (last - first + 1) / 60);
    assert.ok(most <= 2.7 + 1e-9, 'paid at about 2.6 m/s^2');
    assert.equal(power, 0, 'no power bonus with the push');
  }
});

test('the race tunes push, the current tune kicks', () => {
  for (const [tune, want] of [[RACE_TUNES.taxi, 'push'], [{ ...RACE_TUNES.taxi, driftReward: undefined }, 'kick']]) {
    let rc = createRaceCar(), most = 0, paid = 0;
    for (let i = 0; i < 300; i++) {
      const r = stepRaceCar(rc, tune, { drift: i < 72, steer: i < 3 ? 1 : 0, throttle: 1, brake: 0 }, car(22, i < 72 ? 28 : 0), dt);
      rc = r.raceCar; most = Math.max(most, r.tune.kick); paid += r.tune.kick * dt;
    }
    if (want === 'push') assert.ok(most <= 2.7 + 1e-9 && Math.abs(paid - driftPush(1.2).gain) < 1e-6, 'push ' + paid);
    else assert.ok(most === DRIFT.kickRate && Math.abs(paid - DRIFT.levels[1].kick) < 1e-6, 'kick ' + paid);
  }
});
