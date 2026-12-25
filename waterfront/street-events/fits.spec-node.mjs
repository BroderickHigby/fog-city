// Where an event may stand in the full game: between the parked cars, in front of the traffic, off the cable car's line, and when another
// part of the loops has the player (places.mjs, director.mjs gate). On one straight street, 11 m wide, its lane 1.75 m right of the line.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createPlaces, PLACES } from './places.mjs';
import { gate } from './director.mjs';
import { carry } from './sound.js';

const NEEDS = { width: 9, room: 20, tall: 2, wide: 4, long: 4 };
const way = { edge: { id: 'e1', name: 'Test St', widthM: 11, lanes: 2, oneway: false }, points: [[0, 0], [0, -700]], to: 'end' };
const car = { x: 1.75, y: 0, z: 0, heading: 0, speed: 15 };
/** A street that goes north (-z): `things` stand on it as circles { x, z, r }, `cars` drive on it. */
function street({ things = [], cars = [], rails } = {}) {
  const places = createPlaces({ streets: { exits: new Map(), into: new Map() }, wayAt: () => way, ground: () => 0, hides: () => false,
    standing: (p) => things.filter((o) => Math.abs(o.x - p.x) < 11 && Math.abs(o.z - p.z) < 11), cars: () => cars, ...(rails ? { rails } : {}) });
  places.look(car);
  return places;
}
/** Parked cars along both curbs: their middles 1.25 m from it, 0.95 m wide to each side, all the way. */
const parked = Array.from({ length: 460 }, (_, i) => [4.25, -4.25].map((x) => ({ x, z: -i * 1.5, r: 0.95 }))).flat();
const trafficCar = (x, s, heading, more = {}) => ({ state: { x, z: -s, heading }, ...more });

test('on an empty street a thing stands in the middle of the player\'s lane', () => {
  const at = street().spot(NEEDS, 150);
  assert.equal(at.lane, 1.75);
  assert.equal(at.route.lane(at.s), 1.75);
});

test('beside parked cars it moves over until it touches none, and the lane of its road says so there and only there', () => {
  const at = street({ things: parked }).spot(NEEDS, 150);
  assert.ok(at.lane + 2 <= 4.25 - 0.95 && at.lane > 0, 'its right side is clear of the parked cars: ' + at.lane);
  for (const a of [0, 2, 4]) assert.ok(Math.abs(at.route.lane(at.s + a) - at.lane) < 1e-9);
  assert.equal(at.route.lane(at.s + 60), 1.75);
  assert.equal(at.route.lane(at.s - 60), 1.75);
  const p = at.route.at(at.s, at.lane);
  assert.ok(parked.every((o) => Math.hypot(o.x - p.x, o.z - p.z) > o.r + 2), 'nothing within its half width');
});

test('where nothing fits it goes further on, and a street that is full has no spot', () => {
  const across = Array.from({ length: 12 }, (_, i) => ({ x: -5.5 + i, z: -152, r: 0.6 }));
  assert.ok(street({ things: across }).spot(NEEDS, 150).s > 152);
  const full = Array.from({ length: 80 }, (_, k) => Array.from({ length: 12 }, (__, i) => ({ x: -5.5 + i, z: -140 - k * 2, r: 0.6 }))).flat();
  assert.equal(street({ things: full }).spot(NEEDS, 150), null);
});

test('it keeps clear of a person in the road', () => {
  const person = { x: 1.2, z: -152, r: 0.3, person: true }, at = street({ things: [person] }).spot(NEEDS, 150), p = at.route.at(at.s, at.lane);
  assert.ok(Math.hypot(person.x - p.x, person.z - p.z) > PLACES.person + 2);
});

test('it stands in front of the first car that goes the player\'s way, never behind it', () => {
  assert.equal(street({ cars: [trafficCar(1.75, 90, 0)] }).spot(NEEDS, 150), null, 'a car ahead in the lane');
  assert.ok(street({ cars: [trafficCar(1.75, 200, 0)] }).spot(NEEDS, 150).s < 200, 'a car far enough on is no matter');
  assert.ok(street({ cars: [trafficCar(-1.75, 90, Math.PI)] }).spot(NEEDS, 150), 'nor one that comes the other way');
  assert.ok(street({ cars: [trafficCar(1.75, -30, 0)] }).spot(NEEDS, 150), 'nor one behind the player');
  for (const off of ['gone', 'taken', 'lent']) assert.ok(street({ cars: [trafficCar(1.75, 90, 0, { [off]: true })] }).spot(NEEDS, 150), off);
  assert.ok(street({ cars: [trafficCar(1.75, 90, 0)] }).spot(NEEDS, 150, undefined, false), 'a test may ask for any spot');
});

test('it never stands where a cable car runs', () => {
  const at = street({ rails: (x, z) => z < -140 && z > -200 }).spot(NEEDS, 150);
  assert.ok(at.s >= 200);
});

test('another part of the loops has the player: nothing during a delivery, small things on the way to a happening', () => {
  const free = { driving: true, free: true, roam: true };
  assert.equal(gate(free), 'all');
  assert.equal(gate({ ...free, busy: null }), 'all');
  assert.equal(gate({ ...free, busy: 'small' }), 'small');
  assert.equal(gate({ ...free, busy: 'stop' }), 'stop');
});

test('a call from down the road is heard: more than half of it at 120 ft, little of it three blocks away', () => {
  assert.equal(carry(0), 1);
  assert.ok(carry(37) > 0.55 && carry(37) < 0.7);
  assert.ok(carry(300) < 0.15);
});

test('who asks about the people near one place gets one answer: the game is not searched for each of ten robots', async () => {
  const { readFileSync } = await import('node:fs');
  const { createLab } = await import('../../scripts/qa/waterfront/street-lab/core.mjs');
  const { attachStreetEvents } = await import('./index.js');
  const lab = await createLab({ read: (name) => readFileSync(new URL('../../public/tiles/sf/' + name, import.meta.url)), kinds: [] });
  let asked = 0;
  const events = lab.events = attachStreetEvents({ ...lab.ctx, people: ({ x, z }) => { asked++; return [{ x, z, r: 0.35, person: true }]; } }, { kinds: [], reactions: [] });
  lab.start({ seed: 1 });
  for (let i = 0; i < 10; i++) assert.equal(events.env.people({ x: 60 + i * 0.25, z: -30 - i * 0.2 }).length, 1);
  assert.equal(asked, 1);
  events.env.people({ x: 80, z: -30 });
  assert.equal(asked, 2, 'another place is asked for');
  lab.step(1);
  events.env.people({ x: 60, z: -30 });
  assert.equal(asked, 3, 'and the same one again a little later: people walk on');
});

test('a wide street goes straight on over its crossings, where its two sides bend together and apart again', async () => {
  const { readFileSync } = await import('node:fs');
  const { createLab } = await import('../../scripts/qa/waterfront/street-lab/core.mjs');
  const lab = await createLab({ read: (name) => readFileSync(new URL('../../public/tiles/sf/' + name, import.meta.url)), kinds: [] });
  let long = 0, all = 0;
  for (let seed = 1; seed <= 30; seed++) {
    lab.start({ street: 'Geary Blvd', seed });
    lab.events.places.look(lab.car);
    const on = lab.events.places.ahead();
    all++; if (on && on.route.length - on.s0 > 300 && on.route.street(on.s0 + 200).name === 'Geary Blvd') long++;
  }
  assert.ok(long >= all * 0.8, long + ' of ' + all + ' (it was 0 to 2: the road ended at the next corner, 300 ft on)');
});
