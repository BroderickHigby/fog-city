// High five: whoever keeps their lane gets all ten hands, at any speed; too close is fun too; past it nothing is lost.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { CAR } from '../../../src/sim/car.ts';
import { createKnocks } from '../../knockables/knocks.mjs';
import { makeRoute } from '../../route.mjs';
import { createActors } from '../actors/index.js';
import { FIVE, highfive, hopAt, lineFor, spinAt } from './highfive.mjs';

const DT = 1 / 60, MPH = 0.44704;
const street = ({ width = 12, lanes = 2, oneway = false } = {}) => makeRoute({ edges: [{ id: 'e', name: 'Test St', width, lanes, oneway, points: [[0, 0], [0, -600]] }], districts: [] });
/** A straight street north with the row 150 m on, and a driver `off` metres to the right of their lane. */
function play({ off = 0, mph = 35, seconds = 40, steer = null, stop = null, speedAt = null, ...road } = {}) {
  const route = street(road), lane = route.lane(150), scenes = [], paid = [], sounds = [], loud = [];
  const actors = createActors({ scene: new T.Scene(), rand: () => 0.5 }), knocks = createKnocks({ floor: () => 0 });
  let car = { x: lane, y: 0, z: 0, heading: 0, speed: mph * MPH, lateral: 0, grounded: true }, how = null, ended = 0;
  const env = {
    actors, knocks, rand: () => 0.5, ground: () => 0, blocked: () => false, car: () => car, places: { sees: () => true }, crowd: { loud: () => loud.push(1) },
    traffic: { scene: (p) => scenes.push(p.length) }, pay: { add: (c) => paid.push(c) }, sound: { play: (s) => sounds.push(s.id) },
  };
  const spot = { route, s: 150, ...route.at(150), slope: 0 }, run = highfive.start(env, spot);
  if (!run) return { run };
  for (let t = 0; t < seconds; t += DT) {
    const speed = speedAt ? speedAt(t, car) : mph * MPH, z = car.z - speed * DT, x = lane + (steer ? steer(t, car) : off);
    car = knocks.step({ ...car, x, z, speed }, DT);
    how = run.step(DT, car) ?? how; run.draw(DT, car); actors.frame(DT);
    if (how && (ended += DT) > run.tail) break;
    if (stop?.(t, car, run)) break;
  }
  const info = run.info();
  run.end(); run.end();
  for (let i = 0; i < 200; i++) actors.frame(DT);
  return { run, how, info, scenes, loud, sounds, cents: paid.reduce((a, b) => a + b, 0), used: Object.values(actors.info()).reduce((n, p) => n + p.used, 0), standing: knocks.info(spot).standing.length, loose: knocks.info().loose.length };
}
const clean = (g) => { assert.equal(g.used, 0, 'no actor left'); assert.equal(g.standing + g.loose, 0, 'nothing left to knock over'); assert.equal(g.scenes.at(-1), 0, 'the traffic drives on'); };

for (const mph of [12, 20, 45, 90]) test(`who keeps the lane at ${mph} mph gets all ten and knocks nobody over`, () => {
  const g = play({ mph });
  assert.deepEqual([g.how, g.info.done, g.info.fallen, g.cents], ['joined', 10, 0, 10 * FIVE.each + FIVE.all]);
  assert.deepEqual(g.sounds.filter((s) => s.startsWith('five')), Array.from({ length: 10 }, (_, i) => 'five' + i), 'each a note higher');
  assert.ok(g.sounds.includes('all-ten') && g.loud.length === 1);
  clean(g);
});
test('thumbs on glass: half a yard to either side, or weaving, still gets all ten', () => {
  for (const off of [-0.5, 0.5, 0.8]) assert.deepEqual([play({ off }).info.done, play({ off }).info.fallen], [10, 0], off + ' m');
  assert.equal(play({ steer: (t) => 0.6 * Math.sin(t * 2.1) }).info.done, 10);
});
test('too close: they go over, giggle, and it counts just the same', () => {
  const g = play({ off: -(CAR.halfWidth + FIVE.beside) });
  assert.equal(g.how, 'joined'); assert.ok(g.info.fallen >= 6, g.info.fallen + ' fell'); assert.equal(g.info.done, 10); assert.equal(g.cents, 1500);
  assert.ok(g.sounds.includes('giggle'));
  clean(g);
});
test('on the wrong side of the row the hands swing over', () => {
  const g = play({ off: -2 * (CAR.halfWidth + FIVE.beside), width: 16, lanes: 4 });
  assert.deepEqual([g.info.done, g.info.fallen], [10, 0]);
});
test('who drives by far out has met it and loses nothing; who stops before it is not nagged and may go on', () => {
  const far = play({ off: 4.4, width: 20, lanes: 4, steer: (t) => (t > 0.5 ? 4.4 : 0) });
  assert.deepEqual([far.how, far.info.done, far.cents], ['passed', 0, 0]); clean(far);
  const wait = play({ speedAt: (t, car) => (car.z < -130 && t < 25 ? 0 : 15), seconds: 60 });
  assert.deepEqual([wait.how, wait.info.done], ['joined', 10]);
  assert.equal(wait.sounds.filter((s) => s === 'hands-up').length, 1);
});
test('half of them, then away: it is joined and pays for those', () => {
  const g = play({ steer: (t, car) => (car.z < -160 ? 5 : 0), width: 20, lanes: 4 });
  assert.equal(g.how, 'joined'); assert.ok(g.info.done >= 3 && g.info.done <= 6); assert.equal(g.cents, g.info.done * 100); clean(g);
});
test('taken away in the middle (a race begins), standing or tumbling, nothing stays behind', () => {
  for (const off of [0, -2.2]) clean(play({ off, stop: (t, car) => car.z < -160 }));
  clean(play({ stop: (t) => t > 0.5 }));
});
test('the row leaves the lane free and stands in the street, clear of parked cars, on every street it may come to', () => {
  let none = 0;
  for (const oneway of [false, true]) for (let lanes = 1; lanes <= 6; lanes++) for (let width = 8; width <= 28; width += 2) {
    const route = street({ width, lanes, oneway }), lane = route.lane(150);
    for (const x of [null, -width / 2, 0, lane, width / 4, width / 2]) {
      const off = lineFor(route, 150, x === null ? null : { x, z: 0 });
      if (off === null) { none++; continue; }
      assert.ok(Math.abs(off) + 0.37 <= width / 2 - FIVE.parked, `width ${width}, ${lanes} lanes: ${off}`);
      if (x === null || x === lane) assert.ok(lane - CAR.halfWidth - (off + 0.37) > 0.8, 'room for the car');
    }
  }
  assert.ok(none < 60, none + ' of 792 have no room');
  assert.equal(play({ width: 6, lanes: 1, oneway: true }).run, null);
});
test('on a wide street the row stands beside the lane the player is in', () => {
  const route = street({ width: 22, lanes: 6 });
  assert.ok(Math.abs(lineFor(route, 150, { x: 5.2, z: 0 }) - (5.2 - CAR.halfWidth - FIVE.beside)) < 1e-6);
  assert.ok(lineFor(route, 150, { x: -5, z: 0 }) >= route.lane(150) - CAR.halfWidth - FIVE.beside - 1e-6, 'not on the wrong side of the road');
});
test('a slapped hand turns whole turns and stands again; the robot is back on the ground', () => {
  assert.equal(spinAt(0), 0); assert.ok(Math.abs(spinAt(9) - FIVE.spins * 2 * Math.PI) < 1e-9);
  for (let t = 0; t < 2; t += 0.05) { assert.ok(spinAt(t + 0.05) >= spinAt(t)); assert.ok(hopAt(t) >= -1e-9 && hopAt(t) <= FIVE.hop + 1e-9); }
  assert.equal(hopAt(1), 0);
});
