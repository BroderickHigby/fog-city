import test from 'node:test';
import assert from 'node:assert/strict';
import { makeCar, CAR } from '../../src/sim/car.ts';
import { buildWorld } from '../../src/sim/world.ts';
import { advanceCab, DT } from '../journey.mjs';
import { stepCurb, restingSuspension } from '../suspension.mjs';
import { CURB_HEIGHT } from '../curbs.mjs';
import { createImpactTracker, contactMass, placeSound } from './impacts.mjs';
import { collisionJolt } from './jolt.mjs';

const block = (x0, z0, x1, z1) => ({ id: 'w', footprint: [[x0, z0], [x1, z0], [x1, z1], [x0, z1]], baseY: 0, topY: 10 });
const walled = buildWorld([{ tileId: 'w', buildings: [block(-300, -60, 300, -50)], ground: null }]);
const flat = buildWorld([]);
const coast = { throttle: 0, steer: 0, brake: 0, actions: 0 };
const kerb = (x) => CURB_HEIGHT * Math.max(0, Math.min(1, (x + 0.12) / 0.24, (3.72 - x) / 0.24));

function drive({ world = flat, car, obstacles = () => [], ground = () => 0, input = coast, ticks = 120, withContacts = true, viewer, jolt = false }) {
  let s = restingSuspension();
  const tracker = createImpactTracker();
  const events = [],
    scrapes = [],
    poses = [];
  for (let t = 0; t < ticks; t++) {
    const before = car,
      prevSusp = s,
      contacts = [],
      obs = obstacles();
    const advanced = advanceCab(world, car, typeof input === 'function' ? input(t) : input, obs, contacts, 1);
    ({ car, suspension: s } = stepCurb(advanced, s, ground, DT, before));
    if (jolt) s = collisionJolt(s, before, advanced, contacts, DT);
    poses.push(s);
    const r = tracker.update({
      before,
      car,
      prevSusp,
      susp: s,
      contacts: withContacts ? contacts : null,
      obstacles: withContacts ? obs : null,
      viewer: viewer?.(car),
    });
    events.push(...r.events.map((e) => ({ ...e, tick: t })));
    if (r.scrape) scrapes.push(r.scrape);
  }
  return { events, scrapes, poses, tracker, car };
}
const kinds = (events) => events.map((e) => e.kind);

test('the contact impulse tells a cone, a parked sedan and a streetcar apart by their mass', () => {
  const cone = { key: 'cone-0', x: 0.4, z: -6, vx: 0, vz: 0, mass: 3.6 };
  const coneHit = drive({ car: { ...makeCar(0, 0, 0), speed: 9 }, obstacles: () => [{ x: cone.x, z: cone.z, r: 0.2, body: cone, person: false }], ticks: 40 });
  assert.deepEqual(kinds(coneHit.events), ['cone']);
  // The cone keeps touching the bumper as it is shoved: those are one hit.
  assert(coneHit.tracker.info().suppressed > 5);
  const parked = { key: 'parked-1', mass: 1500, x: 1.2, z: -9, vx: 0, vz: 0, box: { heading: 0, hl: 2.3, hw: 0.95 } };
  const car = drive({
    car: { ...makeCar(0, 0, 0), speed: 7 },
    obstacles: () => [-1.2, 0, 1.2].map((d) => ({ x: parked.x, z: parked.z + d, r: 0.95, body: parked, person: false })),
    ticks: 60,
  });
  assert.deepEqual(kinds(car.events), ['vehicle']);
  const tram = { key: 'tram', mass: 20000, x: 0, z: -12, vx: 0, vz: 0, box: { heading: Math.PI / 2, hl: 7, hw: 1.3 } };
  const rail = drive({ car: { ...makeCar(0, 0, 0), speed: 6 }, obstacles: () => [-4, -2, 0, 2, 4].map((dx) => ({ x: dx, z: -12, r: 1.3, body: tram, person: false })), ticks: 130 });
  assert.deepEqual(kinds(rail.events), ['streetcar']);
  // The impulse alone gives the mass: j = (1 + e) v m M / (m + M).
  for (const m of [3.6, 1500, 20000]) {
    const v = 5,
      j = ((1 + CAR.bodyRestitution) * v * m * CAR.mass) / (m + CAR.mass);
    assert(Math.abs(contactMass({ j, speed: v }) - m) / m < 1e-6);
  }
  // Louder with the energy the hit dissipates; a cone never as loud as a car.
  assert(car.events[0].level > coneHit.events[0].level * 0.7);
  assert(coneHit.events[0].energy < 200 && car.events[0].energy > 10000);
});

test('a wall, a post and a kerb are told apart, and each sound comes from where it struck', () => {
  const wall = drive({ world: walled, car: { ...makeCar(0, -44, 0, 0), speed: 10 }, ticks: 60 });
  assert.deepEqual(kinds(wall.events), ['wall']);
  const e = wall.events[0];
  assert(Math.abs(e.speed - 9.6) < 0.5 && e.mass === Infinity);
  assert(Math.abs(e.energy - 0.5 * CAR.mass * e.speed ** 2 * 0.99) < 1);
  // A pole off the left of the bumper, heard from a camera behind the cab: left.
  const pole = { x: -0.6, z: -6, r: 0.16, person: false };
  const behind = (c) => ({ x: c.x, z: c.z + 6, fx: 0, fz: -1 });
  const post = drive({ car: { ...makeCar(0, 0, 0), speed: 6 }, obstacles: () => [pole], ticks: 60, viewer: behind });
  assert.deepEqual(kinds(post.events), ['post']);
  assert(post.events[0].pan < -0.05, 'pan ' + post.events[0].pan);
  // Four tyres climb a square kerb: four strikes, the left pair left, the right pair right.
  const square = drive({ car: { ...makeCar(-4, 0, Math.PI / 2), speed: 12 }, ground: kerb, ticks: 32, viewer: behind });
  const climbs = square.events.filter((x) => x.kind === 'curb' && x.sub === 'climb');
  assert.deepEqual(climbs.map((x) => x.wheel).sort(), [0, 1, 2, 3]);
  assert(climbs.every((x) => x.level > 0.5));
  // The cab heads east, the camera is south: the front wheels are right of it.
  const front = climbs.filter((x) => x.wheel < 2);
  assert(front.every((x) => x.pan > 0));
});

test('a glancing slide along a wall is one hit and one continuous scrape', () => {
  const run = drive({
    world: walled,
    car: { ...makeCar(0, -47.8, Math.PI / 2 - 0.21, 0), speed: 12 },
    input: { ...coast, throttle: 0.4, steer: -0.12 },
    ticks: 150,
  });
  assert.deepEqual(kinds(run.events), ['wall']);
  assert(run.scrapes.length > 60, 'scrape ticks ' + run.scrapes.length);
  assert(run.scrapes.every((s) => s.material === 'concrete' && s.speed > 10));
  assert(run.scrapes.filter((s) => s.pulse > 0).length >= 3, 'the touches knock inside the scrape');
});

test('without the contact list the velocity change still gives the struck mass', () => {
  const cone = { key: 'cone-0', x: 0.4, z: -6, vx: 0, vz: 0, mass: 3.6 };
  const light = drive({ car: { ...makeCar(0, 0, 0), speed: 9 }, obstacles: () => [{ x: cone.x, z: cone.z, r: 0.2, body: cone, person: false }], ticks: 40, withContacts: false });
  assert.deepEqual(kinds(light.events), ['cone']);
  const parked = { key: 'p', mass: 1500, x: 1.2, z: -9, vx: 0, vz: 0, box: { heading: 0, hl: 2.3, hw: 0.95 } };
  const sedan = drive({
    car: { ...makeCar(0, 0, 0), speed: 7 },
    obstacles: () => [-1.2, 0, 1.2].map((d) => ({ x: parked.x, z: parked.z + d, r: 0.95, body: parked, person: false })),
    ticks: 60,
    withContacts: false,
  });
  assert.deepEqual(kinds(sedan.events), ['vehicle']);
  const wall = drive({ world: walled, car: { ...makeCar(0, -44, 0, 0), speed: 4 }, ticks: 90, withContacts: false });
  assert.deepEqual(kinds(wall.events), ['wall']);
});

test('repeated hits are limited, a person is never an impact, and plain driving is silent', () => {
  // Throttle held into a wall: the cab bounces and touches again and again.
  const pinned = drive({ world: walled, car: { ...makeCar(0, -46, 0, 0), speed: 6 }, input: { ...coast, throttle: 1 }, ticks: 240 });
  assert(pinned.events.length <= 2, kinds(pinned.events).join());
  const person = { x: 0.3, z: -6, r: 0.3, person: true };
  const bump = drive({ car: { ...makeCar(0, 0, 0), speed: 3 }, obstacles: () => [person], ticks: 60 });
  assert.equal(bump.events.length, 0);
  const road = drive({ car: { ...makeCar(0, 0, 0), speed: 20 }, input: (t) => ({ ...coast, steer: Math.sin(t / 20) }), ticks: 300 });
  assert.equal(road.events.length + road.scrapes.length, 0);
});

test('placement pans by the camera and falls back to the cabin', () => {
  const car = makeCar(0, 0, 0);
  assert(placeSound(3, 0, car, { x: 0, z: 6, fx: 0, fz: -1 }).pan > 0.3);
  assert(placeSound(-3, 0, car, null).pan < -0.9);
  assert(placeSound(0, 5, car, null, true).behind);
});

test('the proposed jolt turns a wall hit into a nose dive that unloads the rear tyres', () => {
  const plain = drive({ world: walled, car: { ...makeCar(0, -44, 0, 0), speed: 12 }, ticks: 70 });
  const jolted = drive({ world: walled, car: { ...makeCar(0, -44, 0, 0), speed: 12 }, ticks: 70, jolt: true });
  const dive = (r) => Math.min(...r.poses.map((s) => s.pitch));
  const rear = (r) => Math.min(...r.poses.map((s) => Math.min(s.normalLoad[2], s.normalLoad[3])));
  assert(dive(plain) > -0.01, 'today: under 0.6 degrees');
  assert(dive(jolted) < -0.04, 'jolt: ' + ((dive(jolted) * 180) / Math.PI).toFixed(2) + ' degrees');
  assert(rear(jolted) < 0.5 && rear(plain) > 0.85);
  // No contact: the same state object, so braking and kerbs are unchanged.
  const s = restingSuspension(),
    c = { ...makeCar(0, 0, 0), speed: 10 };
  assert.equal(collisionJolt(s, c, { ...c, speed: 9.9 }, []), s);
});
