// The car brakes for corners by itself: node --test waterfront/phone-race/help.spec-node.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { createPhoneRace, HZ } from './race.mjs';
import { FILES, readPhoneRace } from './data/read.mjs';
import { HELP, helpHands, speedFor } from './help.mjs';

const [pack, boundary, street, race] = FILES.map((name, i) => { const bytes = fs.readFileSync(new URL('./data/' + name, import.meta.url)); return i ? JSON.parse(bytes) : new Uint8Array(bytes); });
const data = readPhoneRace({ pack, boundary, street, race }), parked = JSON.parse(fs.readFileSync(new URL('./looks/parked.json', import.meta.url))).rows;
const make = (options) => createPhoneRace(data, { seed: 1, cars: 6, parked, ...options });
const { route } = make().course, GAS = Object.freeze({ throttle: 1, brake: 0, steer: 0, drift: false, boost: false }), car = (speed) => ({ speed, lateral: 0 });

test('a straight leaves the hands alone; a sharp corner takes the gas away and brakes, in time and not before', () => {
  assert.equal(helpHands(GAS, route, car(50), 1000), GAS, 'nothing to do');
  assert.equal(helpHands(GAS, route, car(50), 2640 - 170), GAS, 'far from the corner');
  const near = helpHands(GAS, route, car(50), 2640 - 70);
  assert.equal(near.throttle, 0); assert.ok(near.brake > .9 && near.helped);
  assert.equal(helpHands(GAS, route, car(8), 2640 - 5), GAS, 'slow enough');
  const all = Array.from({ length: 480 }, (_, i) => speedFor(route, 60 + i * 10, 50));
  assert.ok(Math.min(...all) > 9 && Math.min(...all) < 18, `the sharpest corner is taken at ${(Math.min(...all) * 2.237).toFixed(0)} mph`);
  assert.ok(all.filter((v) => v < 50).length < 160, 'most of the route is free');
});

test('the brake and the way back are the player\'s, and Drift goes in quicker', () => {
  const own = { ...GAS, throttle: 0, brake: 1 }, back = { ...GAS, throttle: -1 };
  assert.equal(helpHands(own, route, car(50), 2600), own);
  assert.equal(helpHands(back, route, car(3), 2645), back);
  assert.ok(speedFor(route, 2640, 40, HELP.slide) > speedFor(route, 2640, 40) * 1.1);
});

/** A race with `steer` (the controls at a tick) and never a brake. */
function drive(steer, help, seconds = 200) {
  const it = make(); let slowest = Infinity, back = 0, still = 0, longest = 0;
  it.start();
  for (let i = 0; i < HZ * seconds && it.phase !== 'done'; i++) {
    const hands = { ...GAS, steer: steer(it, i) };
    it.step(help ? helpHands(hands, route, it.car, it.progress.s) : hands);
    if (it.phase !== 'race') continue;
    const v = Math.hypot(it.car.speed, it.car.lateral ?? 0);
    if (it.progress.best > 300) slowest = Math.min(slowest, v);
    still = v < 3 && it.progress.best > 100 ? still + 1 : 0; longest = Math.max(longest, still / HZ);
    back += it.events.filter((e) => e.type === 'back').length;
  }
  return { slowest, back, longest, place: it.place, seconds: it.seconds, done: it.phase === 'done' };
}

test('a thumb that only steers comes through every corner at speed; without the help it hits the walls and nearly stands', () => {
  const steer = (it, i) => it.autopilot({ boost: false, lateral: 13, cruise: 90 }).steer + .15 * Math.sin(i / 29);
  const helped = drive(steer, true), alone = drive(steer, false);
  assert.ok(helped.done && helped.back === 0);
  assert.ok(helped.slowest > 6, `the slowest moment: ${(helped.slowest * 2.237).toFixed(0)} mph`);
  // (.6 until the taxi got its sharp steering, 2026-12-24: it now gets off a wall faster without help too)
  assert.ok(alone.slowest < helped.slowest * .75, `the reason for the help: ${(alone.slowest * 2.237).toFixed(0)} mph without it`);
});

test('nobody stays at a wall: with no thumb on the screen at all the car still finds the way to the line', () => {
  const { done, back, longest, seconds } = drive(() => 0, true);
  assert.ok(done && back === 0, `put back ${back} times`);
  assert.ok(longest < 2.5, `it stood for ${longest.toFixed(1)} s`);
  assert.ok(seconds < 170, `${seconds.toFixed(0)} s`);
});
