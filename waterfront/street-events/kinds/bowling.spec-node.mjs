// Robot bowling (bowling.mjs) on a straight, level street drawn here, with the game's own knocks: how many fall, what they pay,
// what the robots do afterwards, and that nothing is left behind.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeCar } from '../../../src/sim/car.ts';
import { createKnocks } from '../../knockables/knocks.mjs';
import { WEIGHTS } from '../../knockables/weights.mjs';
import { makeRoute } from '../../route.mjs';
import { pinGeometry } from '../actors/pins.js';
import { BOWL, HALF, PINS, bowling, middleOf } from './bowling.mjs';

const DT = 1 / 60, MPH = 0.44704, S = 200;
const rng = (seed) => () => { seed = (seed + 0x6d2b79f5) >>> 0; let t = Math.imul(seed ^ (seed >>> 15), seed | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
/** The street, the event on it and all it takes. `drive(seconds, each)`: the car goes on, straight, where `lane` says (m to the right). */
function street({ width = 12, lanes = 2, oneway = false, rand = () => 0, people = [], vehicles = [], mph = 35, from = 60, lane = null, few = {} } = {}) {
  const route = makeRoute({ edges: [{ id: 'e', name: 'Main St', width, lanes, oneway, points: [[0, 0], [0, -900]] }], districts: [] });
  const log = { sounds: [], paid: 0, scene: [], sources: new Set(), blocks: 0, bursts: 0, pins: new Map(), loud: 0 };
  const near = (p) => people.filter((o) => Math.hypot(o.x - p.x, o.z - p.z) < 30), knocks = createKnocks({ floor: () => 0, people: near }), { add, remove } = knocks;
  knocks.add = (s) => { log.sources.add(s); return add(s); }; knocks.remove = (s) => { log.sources.delete(s); remove(s); };
  const pool = (name) => ({ take(n) {
    if (n > (few[name] ?? 99)) return null;
    log.blocks++;
    let free = false;
    return { put: (i, x, y, z, turn, size = 1) => { if (name === 'pins') log.pins.set(i, { x, y, z, size }); }, hide: (i) => { if (name === 'pins') log.pins.delete(i); }, tint() {}, free() { if (!free) log.blocks--; free = true; if (name === 'pins') log.pins.clear(); } };
  } });
  const x = lane ?? route.lane(S), s = { route, log, knocks, people, car: { ...makeCar(x, -S + from, 0, 0), speed: mph * MPH }, ends: [] };
  const env = {
    rand, ground: () => 0, blocked: (px) => Math.abs(px) > width / 2 + 3, people: near, time: () => 0, car: () => s.car, knocks, places: { sees: () => true },
    actors: { pins: pool('pins'), boxes: pool('boxes'), confetti: { burst: () => { log.bursts++; } } }, crowd: { loud: () => { log.loud++; } },
    sound: { play: (score) => log.sounds.push(score.id) }, pay: { add: (cents) => { log.paid += cents; } }, traffic: { vehicles, scene: (points) => { log.scene = points.map((p) => ({ ...p })); } },
  };
  s.run = bowling.start(env, { ...route.at(S), s: S, route, s0: S - from, width, oneway, slope: 0, street: 'Main St' });
  s.drive = (seconds, each = () => {}) => {
    for (let i = 0; i < seconds * 60; i++) {
      s.car = knocks.step({ ...s.car, z: s.car.z - s.car.speed * DT }, DT);
      const how = s.run.step(DT, s.car);
      if (how) s.ends.push(how);
      if (i % 2) s.run.draw(2 * DT, s.car);
      each(i / 60);
    }
    return s;
  };
  return s;
}
const nothingLeft = ({ log, knocks }) => assert.deepEqual([log.sources.size, log.blocks, log.scene.length, knocks.info().loose.length, log.pins.size], [0, 0, 0, 0, 0]);
const middle = (s) => s.run.info().aim.x;

test('ten in a triangle, its point toward the player; each weighs and measures what the table of weights says, and looks so', () => {
  assert.equal(PINS.length, 10);
  assert.deepEqual([0, 1, 2, 3].map((r) => PINS.filter((p) => Math.abs(p.a - r * BOWL.apart * 0.87) < 1e-9).length), [1, 2, 3, 4]);
  assert.ok(Math.abs(PINS.reduce((a, p) => a + p.u, 0)) < 1e-9);
  assert.deepEqual(WEIGHTS['street-pin'].size, BOWL.size); assert.equal(WEIGHTS['street-pin'].kg, BOWL.kg);
  const g = pinGeometry();
  g.computeBoundingBox();
  const { min, max } = g.boundingBox;
  assert.ok(Math.abs(min.y) < 0.01 && Math.abs(max.y - BOWL.size[1]) < 0.01 && max.x - min.x < BOWL.size[0] + 0.1 && max.z - min.z < BOWL.size[2] + 0.1);
  assert.ok(g.attributes.position.count / 3 < 1500, 'cheap enough for ten of them');
});

test('they stand beside the player\'s way, toward the middle of the street, clear of the cars parked along the curbs', () => {
  for (const width of [9, 11, 14, 20]) for (const aside of BOWL.aside) {
    const lane = Math.min(3.5 / 2, width / 4), u = middleOf({ width, oneway: false }, lane, aside);
    assert.ok(u <= lane && Math.abs(u) + HALF <= Math.max(HALF, width / 2 - BOWL.parked) + 1e-9, `${width} m: ${u}`);
  }
  assert.ok(middleOf({ width: 16, oneway: true }, 0, 1, true) < 0 && middleOf({ width: 16, oneway: true }, 0, 1, false) > 0);
});

test('through the middle: all ten, a note higher each, $20, a fanfare, confetti, all heads turn; then it is over', () => {
  const s = street();
  s.car.x = middle(s);
  s.drive(12);
  assert.equal(s.run.info().fallen, 10); assert.equal(s.log.paid, 2000); assert.deepEqual(s.ends, ['joined']);
  assert.deepEqual(s.log.sounds.filter((n) => /^coin/.test(n)).slice(0, 4), ['coin0', 'coin1', 'coin2', 'coin3']);
  for (const [name, times] of [['uh-oh', 1], ['crash', 1], ['pop', 1], ['strike', 1], ['giggle', 2]]) assert.equal(s.log.sounds.filter((n) => n === name).length, times, name);
  assert.ok(s.log.sounds.lastIndexOf('coin9') < s.log.sounds.indexOf('strike') && s.log.bursts === 4 && s.log.loud === 1);
  s.run.end(); s.run.end();
  nothingLeft(s);
});

test('a driver who keeps to the lane at 35 mph strikes about four times in ten, and always gets some; one who steers for it nearly always', () => {
  const rand = rng(11), n = 60, count = (aim) => { let all = 0, least = 10; for (let i = 0; i < n; i++) { const s = street({ width: [10, 12, 14, 18][i % 4], rand, mph: 30 + (i % 11), from: 40 }); if (aim) s.car.x = middle(s); s.drive(6); const f = s.run.info().fallen; all += f === 10; least = Math.min(least, f); } return { share: all / n, least }; };
  const lane = count(false), aimed = count(true);
  assert.ok(lane.share >= 0.28 && lane.share <= 0.52, 'strikes ' + lane.share); assert.ok(lane.least >= 2, 'at least ' + lane.least);
  assert.ok(aimed.share >= 0.95, 'aimed ' + aimed.share);
});

test('slow, fast and at a crawl: they fall by their weight, and the car hardly feels them', () => {
  for (const mph of [8, 20, 60, 90]) {
    const s = street({ mph });
    s.car.x = middle(s);
    s.drive(60 / (mph * MPH) + 8);
    assert.ok(s.run.info().fallen >= 6, `${s.run.info().fallen} at ${mph} mph`); assert.ok(s.car.speed > mph * MPH * 0.8);
    assert.equal(s.log.paid, s.run.info().fallen * BOWL.each + (s.run.info().fallen === 10 ? BOWL.strike : 0));
  }
});

test('they lie and giggle, get up where they fell, and roll off along the curb, not over the sidewalk; all gone by the end', () => {
  const s = street({ mph: 25 });
  s.car.x = middle(s);
  s.drive(60 / (25 * MPH) + 0.5);
  const was = new Map();
  s.drive(9, () => { for (const [i, p] of s.log.pins) { const o = was.get(i); if (o && p.size > 0 && o.size > 0) assert.ok(Math.hypot(p.x - o.x, p.z - o.z) < 1.1, 'it jumped ' + Math.hypot(p.x - o.x, p.z - o.z)); was.set(i, { ...p }); } });
  assert.equal([...s.log.pins].filter(([, p]) => p.size > 0).length, 0);
  assert.ok(BOWL.tail + 1.1 > BOWL.lieMost + 0.5 + BOWL.riseS + BOWL.bowS + BOWL.goS - 0.2, 'the tail is long enough for it');
});

test('nobody is hit: what flies and what rolls stops short of people in the road', () => {
  const people = [{ x: 1, z: -S - 14, r: 0.35 }, { x: -3.2, z: -S - 9, r: 0.35 }, { x: 3.4, z: -S - 20, r: 0.35 }];
  const s = street({ people, mph: 40 });
  s.car.x = middle(s) - 0.2;
  let least = Infinity;
  s.drive(60 / (40 * MPH)); s.car.speed = 0; // (the car stops there)
  s.drive(9, () => { for (const [i, p] of s.log.pins) if (i < 10 && p.size > 0 && p.y < 1.8) for (const o of people) least = Math.min(least, Math.hypot(p.x - o.x, p.z - o.z)); });
  assert.ok(least > 0.6, 'nearest ' + least.toFixed(2) + ' m');
});

test('driven by without touching one: passed, nothing paid, they roll off all the same', () => {
  const s = street({ width: 24, lanes: 4, lane: 9 });
  s.drive(20);
  assert.deepEqual(s.ends, ['passed']); assert.equal(s.log.paid, 0); assert.ok(!s.log.sounds.includes('strike'));
  s.run.end();
  nothingLeft(s);
});

test('nobody comes: a player who stands there for a minute does not keep them', () => {
  const s = street({ mph: 0 });
  s.drive(BOWL.waitS + 2);
  assert.deepEqual(s.ends, ['left']);
});

test('they jump over a car of the traffic that comes through, whichever way it goes; it is not stopped before one lies on the road', () => {
  for (const [heading, z0, v] of [[0, -S + 40, 9], [Math.PI, -S - 60, 9]]) {
    const van = { state: { x: -0.4, y: 0, z: z0, heading, speed: v }, model: { lengthM: 5.4, heightM: 2.1 } }, s = street({ vehicles: [van], from: 150, mph: 12 });
    let under = 0;
    s.drive(9, () => {
      van.state.z -= Math.cos(heading) * v * DT;
      for (const [i, p] of s.log.pins) if (i < 10 && Math.abs(p.x + 0.4) < 0.95 && Math.abs(p.z - van.state.z) < 2.7) { under++; assert.ok(p.y > 1.9, `pin ${i} at ${p.y.toFixed(2)} m over the road, the van is 2.1 m tall`); }
      assert.equal(s.log.scene.length, 0);
    });
    assert.ok(under > 20, 'it went through them'); assert.equal(s.run.info().fallen, 0);
  }
  const s = street();
  s.car.x = middle(s); s.drive(4.6);
  assert.ok(s.log.scene.length > 0, 'nobody drives over who lies in the road');
});

test('a race in the middle of it takes everything away at once; without free boxes there is no lane, without pins no event', () => {
  for (const seconds of [1, 4, 5.5, 8]) { const s = street(); s.car.x = middle(s); s.drive(seconds); s.run.end(); nothingLeft(s); s.run.end(); nothingLeft(s); }
  const bare = street({ few: { boxes: 0 } });
  bare.drive(8); bare.run.end();
  nothingLeft(bare);
  const none = street({ few: { pins: 5 } });
  assert.equal(none.run, null); assert.equal(none.log.blocks, 0); assert.equal(none.log.sources.size, 0);
});
