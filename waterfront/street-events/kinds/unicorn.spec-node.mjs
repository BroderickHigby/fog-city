// The loose unicorn: whoever just drives on hits it, it bursts into gold, it touches nobody, it leaves nothing behind.
import test from 'node:test';
import assert from 'node:assert/strict';
import { UNI, unicorn } from './unicorn.mjs';
import { createStage } from '../stage.mjs';
import { RULES } from '../director.mjs';

const start = (stage, m = 130) => { const run = unicorn.start(stage.env, stage.at(m)); assert.ok(run); return run; };

test('a player who just drives on hits it at least six times, at 20, 35, 60 and 90 mph, on the flat, uphill and downhill', () => {
  for (const mph of [20, 35, 60, 90]) for (const slope of [0, 0.11, -0.11]) {
    const stage = createStage({ slope, length: 5000 }), run = start(stage, 300);
    let hits = 0, r = 0, first = 0;
    const how = stage.drive(run, { mph, seconds: 140, u: 2.4, each: (i, t) => { if (i.hits && !first) first = t; hits = i.hits; r = Math.max(r, i.r); } }), at = `${mph} mph, slope ${slope}`;
    assert.equal(how, 'joined', at); assert.ok(hits >= 6, `${at}: ${hits} hits`); assert.ok(run.info().popped, at);
    assert.ok(stage.t - first < UNI.most + 12, `${at}: on for ${stage.t - first} s`);
    assert.ok(stage.cents >= hits * UNI.cents + 600 && stage.cents <= 4000, `${at}: ${stage.cents} cents`);
    assert.ok(r > 1.8, 'it grew'); assert.ok(stage.sounds.includes('pop') && stage.sounds.includes('gold') && stage.sounds.includes('boing5'));
    run.end();
    assert.equal(stage.used(), 0);
  }
});
test('a clumsy player gets there as well', () => {
  const stage = createStage({ length: 5000 }), run = start(stage, 200);
  assert.equal(stage.drive(run, { mph: (t) => 32 + 14 * Math.sin(t * 0.5), seconds: 140, u: (t) => 1.5 + 3 * Math.sin(t * 0.7) + 1.5 * Math.sin(t * 1.9) }), 'joined');
  assert.ok(run.info().hits >= 6, 'hits ' + run.info().hits);
});
test('who drives round it is left in peace after two hops, and pays and gets nothing', () => {
  const stage = createStage({ width: 40, length: 4000 }), run = start(stage, 150);
  let hops = 0;
  const how = stage.drive(run, { mph: 45, seconds: 90, u: (t, car) => { const i = run.info(); return i.lead > -5 && i.lead < 70 ? (i.x > car.x ? car.x - 9 : car.x + 9) : car.x; }, each: (i) => { hops = Math.max(hops, i.hops); } });
  assert.equal(how, 'passed'); assert.ok(hops <= UNI.patience[0]); assert.equal(stage.cents, 0);
  const y = run.info().up;
  stage.drive(run, { mph: 45, seconds: 5 });
  assert.ok(run.info().up > y + 10, 'it floats off into the sky');
  run.end();
  assert.equal(stage.used(), 0);
});
test('the player stops: it waits a few steps off, and goes when nobody comes', () => {
  const stage = createStage({ slope: -0.08, length: 3000 }), run = start(stage, 120);
  let stop = false, near = 0, lead = [];
  const how = stage.drive(run, { mph: () => (stop ? 0 : 35), seconds: 90, each: (i, t) => { if (i.hits >= 2 && !stop) { stop = true; near = t; } if (stop && t > near + 7 && !i.popped) lead.push(i.lead); } });
  assert.equal(how, 'joined'); assert.ok(lead.length > 200); assert.ok(Math.max(...lead) < 45 && Math.min(...lead) > 3, `${Math.min(...lead)} to ${Math.max(...lead)} m ahead`);
  assert.ok(run.info().popped, 'they took part and are there: they get the gold');
});
test('the player turns off or turns round: it comes after them over the houses', () => {
  const stage = createStage({ length: 1600 }), { env, car } = stage, run = start(stage, 120), side = stage.street([[-600, -420], [900, -420]]);
  let turned = false, came = null;
  const dt = 1 / 60;
  env.places.ahead = () => (turned ? { route: side, s0: car.x + 600 } : { route: stage.route, s0: -car.z });
  car.speed = 15;
  for (let i = 0; i < 60 * 60 && came === null; i++) {
    if (car.z > -420) { stage.move(34, 2); } else { turned = true; car.heading = Math.PI / 2; car.x += 15 * dt; }
    stage.t += dt; run.step(dt, car); run.draw(dt, car);
    if (turned && car.x > 60) { const i2 = run.info(); if (i2.x > car.x + 3 && Math.abs(i2.z + 420) < 6 && i2.up < 6) came = i2; }
  }
  assert.ok(run.info().hits > 1); assert.ok(came, 'it is ahead of the car on the other street');
  let far = 0;
  for (let i = 0; i < 150; i++) { car.x += 15 * dt; stage.t += dt; run.step(dt, car); far = Math.max(far, run.info().x - car.x); }
  assert.ok(far < 22, `it stays close when it is down: ${far} m ahead`);
  const at = car.x; // (and now back again)
  car.heading = -Math.PI / 2; env.places.ahead = () => ({ route: stage.street([[900, -420], [-600, -420]]), s0: 900 - car.x });
  let back = false;
  for (let i = 0; i < 60 * 8 && !back; i++) { car.x -= 14 * dt; stage.t += dt; if (run.step(dt, car)) break; const i2 = run.info(); back = i2.lead > 3 && i2.x < car.x - 3; }
  assert.ok(at > 60 && back, 'and on the way back');
  run.end();
});
test('the player turns off long before they reach it: it comes all the way, and they hit it on the other street', () => {
  const stage = createStage({ length: 1600 }), { env, car } = stage, run = start(stage, 560), side = stage.street([[-600, -420], [900, -420]]), dt = 1 / 60;
  let turned = 0, hit = 0, high = 0;
  env.places.ahead = () => (turned ? { route: side, s0: car.x + 600 } : { route: stage.route, s0: -car.z });
  for (let i = 0; i < 60 * 60 && !hit; i++) {
    if (car.z > -420) stage.move(34, 2); else { turned ||= stage.t; car.heading = Math.PI / 2; car.speed = Math.min(15, 5 + 3 * (stage.t - turned)); car.x += car.speed * dt; }
    stage.t += dt;
    assert.equal(run.step(dt, car), null);
    const now = run.info(); high = Math.max(high, now.up);
    if (now.hits) hit = stage.t;
  }
  assert.ok(turned && hit > turned && hit < turned + 10, `hit ${hit - turned} s after the corner`); assert.ok(high > 15, `over the houses: ${high} m`);
  run.end();
  assert.equal(stage.used(), 0);
});
test('it never touches anyone who stands or walks in the street', () => {
  const people = Array.from({ length: 24 }, (_, i) => ({ x: -4.5 + (i * 3.1) % 9, z: -180 - i * 34, r: 0.35 }));
  for (const mph of [25, 55]) {
    const stage = createStage({ length: 2000, people }), run = start(stage, 120);
    let least = Infinity, closest = null;
    stage.drive(run, { mph, seconds: 70, u: 1.5, each: (i) => { if (i.popped || i.left) return; for (const p of people) { p.x += Math.sin(stage.t + p.z) * 0.01; const d = Math.hypot(i.x - p.x, i.z - p.z) - i.r - p.r; if (d < least) { least = d; closest = i; } } } });
    assert.ok(least > 0.4, `${mph} mph: ${least} m, ${JSON.stringify(closest)}`); assert.ok(run.info().hits >= 3);
  }
});
test('end() at any moment, and twice, leaves nothing behind; nothing to start with, nothing taken', () => {
  for (const seconds of [0, 0.5, 6, 9, 20, 45, 60]) {
    const stage = createStage({ length: 4000 }), run = start(stage);
    stage.drive(run, { seconds });
    assert.ok(stage.used() > 0);
    run.end(); run.end();
    assert.equal(stage.used(), 0, 'after ' + seconds + ' s');
  }
  const full = createStage();
  full.env.actors.coins.take = () => null;
  assert.equal(unicorn.start(full.env, full.at(120)), null); assert.equal(full.used(), 0);
});
test('a balloon that nobody comes to is not there for ever', () => {
  const stage = createStage(), run = start(stage, 120);
  const how = stage.drive(run, { mph: 0, seconds: UNI.untouchedS + 5 });
  assert.equal(how, 'left'); assert.ok(RULES.cool.big > 0 && unicorn.size === 'big' && unicorn.family === 'push');
});
