// The bump meter's rules (rules.mjs, issue 585): what counts as a bump, and what it does to the tip and the face.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MOODS, boarded, settleFare, startShift } from '../sticky/fare-run.mjs';
import { createShow, rateRide, stepShow } from '../lively-fares/show.mjs';
import { makeCar } from '../../src/sim/car.ts';
import { buildWorld } from '../../src/sim/world.ts';
import { DT } from '../../src/sim/contract.ts';
import { restingSuspension, wheelSupports } from '../suspension.mjs';
import { carLimits, stepCarBody } from '../race/car-step.mjs';
import { createKerbCars } from '../street-life/kerb-cars.mjs';
import { priceFare, scoreRide } from '../taximeter.mjs';
import { BUMPS, WILD, changeOf, countBumps, createCount, dealText, faceOf, isCar, isPleased, isWild, ratingOf, resultLine, signed, tipOf } from './rules.mjs';

/** The player drives north (z falls) at `v` m/s and touches a car ahead of the hood: the normal points back to the player. */
const ahead = (key) => ({ key, nx: 0, nz: 1, speed: 5 });
const car = (speed, lateral = 0) => ({ heading: 0, speed, lateral });

test('a scrape of three seconds along one car is one bump, and the car next to it is another', () => {
  const count = createCount();
  let fresh = 0;
  for (let tick = 0; tick < 180; tick++) fresh += countBumps(count, [{ key: 'kerb-7', nx: 1, nz: 0, speed: .4 }], car(9, -.4), tick);
  assert.equal(fresh, 1);
  assert.equal(count.n, 1);
  assert.equal(countBumps(count, [{ key: 'kerb-8', nx: 1, nz: 0, speed: .4 }], car(9, -.4), 180), 1);
  assert.equal(count.n, 2);
});

test('the same car counts again after a second without a touch, not before', () => {
  const count = createCount();
  assert.equal(countBumps(count, [ahead('traffic-3')], car(8), 100), 1, 'in the tick of the hit');
  assert.equal(countBumps(count, [ahead('traffic-3')], car(4), 100 + BUMPS.again), 0, 'the cars bounced apart and touched again');
  assert.equal(countBumps(count, [ahead('traffic-3')], car(4), 100 + BUMPS.again + 30), 0, 'the second counts from the last touch');
  assert.equal(countBumps(count, [ahead('traffic-3')], car(6), 100 + 2 * BUMPS.again + 31), 1);
  assert.equal(count.n, 2);
});

test('only cars count: no cone, bin, cart, person, streetcar or blast', () => {
  for (const key of ['traffic-0', 'traffic-23', 'kerb-4', 'parked:12:left:3', 'race:dax']) assert.ok(isCar(key), key);
  for (const key of ['cone-3', 'layer:bins/4', 'patio:2', 'run-club:1', 'wreck', 'metro-2', 'tray', 'hydrant-7', undefined]) assert.ok(!isCar(key), String(key));
  const count = createCount();
  assert.equal(countBumps(count, ['cone-3', 'layer:bins/4', 'run-club:1', 'wreck'].map(ahead), car(20), 1), 0);
  assert.equal(count.n, 0);
});

test('a car that runs into the player is not the player\'s bump, whether the taxi stands or drives slower', () => {
  const count = createCount();
  // (from behind: the normal points forward, the way the player drives)
  assert.equal(countBumps(count, [{ key: 'traffic-1', nx: 0, nz: -1, speed: 6 }], car(3), 1), 0);
  assert.equal(countBumps(count, [{ key: 'traffic-2', nx: 1, nz: 0, speed: 6 }], car(0), 2), 0, 'standing');
  assert.equal(count.n, 0);
  // (still touching it, the player steers into it: now it is)
  assert.equal(countBumps(count, [{ key: 'traffic-2', nx: 1, nz: 0, speed: 1 }], car(4, -1), 20), 1);
});

/** The game's own car runs north at `v` m/s (`aside`: so far beside the middle of what stands there) for `seconds`; what the meter makes of each tick. */
function drive({ v, aside = 0, throttle = 0, cars, seconds = 3, world = FLAT }) {
  const kerb = createKerbCars(), count = createCount(), at = [];
  let fare = { phase: 'drop', quoteCents: 2600 }, old = fare; // (what it pays, and what it paid before the bump meter)
  let me = { ...makeCar(aside, 12, 0), speed: v }, suspension = restingSuspension(wheelSupports(me, () => 0));
  for (let tick = 1; tick <= seconds * 60; tick++) {
    const contacts = [], before = me;
    ({ car: me, suspension } = stepCarBody({ world, car: me, input: { throttle, steer: 0, brake: 0, actions: 0 }, contacts, suspension, roadFeel: ROAD, tireHeight: () => 0, dt: DT,
      obstacles: cars.flatMap((c) => circlesOf(kerb, c)), limits: carLimits(me, suspension, ROAD.wheels, 0, { manual: true }) }));
    if (countBumps(count, contacts, before, tick)) at.push({ tick, touched: contacts.length });
    fare = scoreRide(fare, before, me, contacts.some((k) => isCar(k.key))); old = scoreRide(old, before, me);
    kerb.hit(contacts); kerb.step(world, DT, () => cars, () => []);
  }
  return { n: count.n, at, me, fare: priceFare(fare), old: priceFare(old) };
}
const FLAT = buildWorld([{ tileId: 'flat', buildings: [], ground: null }]);
const ROAD = { grip: 1, drag: 0, dragRight: 0, dragRear: 0, soft: 0, wheels: ['pavement', 'pavement', 'pavement', 'pavement'] };
const standing = (x, z, angle = Math.PI / 2) => ({ x, y: 0, z, angle, half: 2.4, r: 0.9, type: 'sedan', pitch: 0, sx: 1, sy: 1, sz: 1 });
const circlesOf = (kerb, c) => [-1.5, 0, 1.5].map((a) => ({ x: c.x + Math.sin(c.angle) * a, z: c.z + Math.cos(c.angle) * a, r: c.r, person: false, body: kerb.body(c) }));

test('in the game\'s own physics: running into a standing car counts in the tick of the hit, at a crawl and at 45 mph', () => {
  for (const v of [2.5, 6, 13, 20]) {
    const r = drive({ v, throttle: v < 5 ? .3 : 0, cars: [standing(0, 0)], seconds: 4 });
    assert.ok(r.n >= 1 && r.n <= 2, v + ' m/s: ' + r.n + ' bumps'); assert.ok(r.at[0].touched > 0, 'it was touching then');
  }
  assert.equal(drive({ v: 13, cars: [standing(6, 0)] }).n, 0, 'past it is no bump');
});

test('in the game\'s own physics: clipping one car and running into the next are two bumps', () => {
  const r = drive({ v: 22, throttle: 1, cars: [standing(-2.9, 0), standing(-8, -24)], seconds: 4 });
  assert.equal(r.n, 2, r.at.map((o) => o.tick).join(', '));
});

test('in the game\'s own physics: a bump into a car takes only the tip, a wall still costs some of the fare', () => {
  for (const v of [2.5, 7, 13, 20]) {
    const r = drive({ v, throttle: v < 5 ? .3 : 0, cars: [standing(0, 0)], seconds: 4 });
    assert.ok(r.n >= 1, v + ' m/s: ' + r.n + ' bumps'); assert.equal(r.fare, 2600, v + ' m/s: the fare stays'); assert.ok(r.old < 2600, 'it cost ' + (2600 - r.old) + ' cents of the fare too');
  }
  const wall = buildWorld([{ tileId: 'wall', buildings: [{ id: 'wall', baseY: 0, topY: 9, footprint: [[-9, -9], [9, -9], [9, -4], [-9, -4]] }], ground: null }]), r = drive({ v: 13, cars: [], world: wall });
  assert.equal(r.n, 0); assert.ok(r.fare < 2600 && r.fare === r.old, 'the wall: ' + r.fare);
});

test('several cars in one tick each count', () => {
  const count = createCount();
  assert.equal(countBumps(count, [ahead('traffic-1'), ahead('kerb-1'), ahead('kerb-1')], car(12), 5), 2);
});

test('a careful passenger takes $2 off the $10 for each bump, down to nothing', () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6, 9].map((n) => tipOf(false, n)), [1000, 800, 600, 400, 200, 0, 0, 0]);
  assert.deepEqual([0, 1, 5, 6].map((n) => changeOf(false, n)), [0, -200, -200, 0]);
});

test('a passenger who loves a wild ride starts at nothing and adds $2 for each bump, up to $20', () => {
  assert.deepEqual([0, 1, 4, 9, 10, 14].map((n) => tipOf(true, n)), [0, 200, 800, 1800, 2000, 2000]);
  assert.deepEqual([0, 1, 10, 11].map((n) => changeOf(true, n)), [0, 200, 200, 0]);
});

test('about two in five passengers love a wild ride, and each of them is a mood of the taxi', () => {
  assert.ok(WILD.every((id) => MOODS.some((m) => m.id === id)));
  assert.equal(MOODS.filter((m) => isWild(m.id)).length / MOODS.length, .4);
  // (a passenger who asks for a slow or a smooth ride is never one of them)
  for (const m of MOODS) if (m.calm > 0) assert.ok(!isWild(m.id), m.id);
});

test('the face tells the two kinds apart before the first bump, and changes with the tip', () => {
  assert.notEqual(faceOf(true, 0), faceOf(false, 0));
  assert.deepEqual([0, 1, 2, 3, 4, 5, 8].map((n) => faceOf(false, n)), ['glad', 'uneasy', 'uneasy', 'upset', 'upset', 'angry', 'angry']);
  assert.deepEqual([0, 1, 3, 4, 9, 10, 12].map((n) => faceOf(true, n)), ['wild', 'grin', 'grin', 'laugh', 'laugh', 'stars', 'stars']);
});

test('the words: at most three on the meter, at most six in the result, whole dollars', () => {
  assert.equal(dealText(false), 'Bumps −$2');
  assert.equal(dealText(true), 'Bumps +$2');
  assert.equal(resultLine(4, tipOf(false, 4)), '4 bumps · Tip $2');
  assert.equal(resultLine(1, tipOf(false, 1)), '1 bump · Tip $8');
  assert.equal(resultLine(0, tipOf(false, 0)), 'No bumps · Tip $10');
  assert.equal(signed(-200), '−$2');
  const words = (t) => t.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
  for (const wild of [false, true]) for (let n = 0; n < 15; n++) {
    assert.ok(words(resultLine(n, tipOf(wild, n))) <= 6);
    assert.ok(words(dealText(wild)) <= 3);
  }
});

test('the pay of a ride is the tip on the meter, for ten rides of each kind with 0 to 9 bumps', () => {
  const words = (text) => text.split(/[\s·]+/).filter(Boolean).length;
  for (const mood of MOODS) {
    const wild = isWild(mood.id);
    for (let n = 0; n < 10; n++) {
      const trip = 't' + n, fare = 1410, tip = tipOf(wild, n);
      // (a combo of three and a late ride too: nothing multiplies the meter's tip, and nothing takes it away)
      for (const [chain, left] of [[0, 30], [9, 30], [0, 0]]) {
        const start = { ...boarded(startShift(), { tripId: trip, metres: 800, sequence: 0 }), chain };
        const shift = { ...start, current: { ...start.current, mood: mood.id, left, crashes: n, bumps: n, tip } };
        const { pay, shift: after } = settleFare(shift, trip, fare);
        assert.equal(pay.tip, tip); assert.equal(pay.bumps, n); assert.equal(pay.calm, 0);
        const plain = settleFare({ ...shift, current: { ...shift.current, bumps: undefined, tip: undefined, crashes: 1 } }, trip, fare).pay;
        assert.equal(pay.total - plain.total, tip, `${mood.id}, ${n} bumps: the meter's tip comes on top as it is`);
        assert.equal(pay.extra, pay.total - fare); assert.equal(after.cents, pay.total);
        // what is said at the drop-off
        const cues = stepShow({ ...createShow(), stage: 'ride', trip }, { tripId: trip, phase: 'complete', pay }, 1 / 60).cues, shown = cues.find((c) => c.type === 'tip');
        assert.deepEqual([shown.bumps, shown.tip, shown.total], [n, tip, pay.total]);
        assert.ok(words(resultLine(shown.bumps, shown.tip)) <= 6);
        assert.deepEqual({ stars: rateRide(pay).stars, word: rateRide(pay).word }, ratingOf(wild, n));
        assert.equal(pay.line, isPleased(wild, n) ? mood.good : mood.poor);
      }
    }
  }
});

test('the stars go by the face: a smooth ride has five, a ride without a tip one, and a wild one needs its bumps', () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5, 9].map((n) => ratingOf(false, n).stars), [5, 4, 4, 2, 2, 1, 1]);
  assert.deepEqual([0, 1, 3, 4, 9].map((n) => ratingOf(true, n).stars), [2, 4, 4, 5, 5]);
  assert.equal(isPleased(false, 0), true); assert.equal(isPleased(false, 1), false, 'nobody says "Five stars" and gives four'); assert.equal(isPleased(false, 3), false); assert.equal(isPleased(true, 0), false); assert.equal(isPleased(true, 1), true);
});
