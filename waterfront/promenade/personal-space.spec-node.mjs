import test from 'node:test';
import assert from 'node:assert/strict';
import { keepApart, outOfCar, PERSON_GAP, CAR_ROOM, MOST, MOST_INSIDE, INSIDE } from './personal-space.mjs';

const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
// Heading clockwise from north: forward is (sin h, -cos h). North (−Z) is 0, east (+X) is π/2.
const walker = (x, z, heading, v = 1.3) => ({ x, z, heading, v });
// An overlap is taken out over several ticks, never in one jump (#815): run the pass for a third of a
// second and check that no tick moved anybody further than MOST_INSIDE (MOST once they are no longer
// shoulder inside shoulder).
function settle(people, opts, ticks = 20) {
  let most = 0;
  for (let t = 0; t < ticks; t++) {
    const before = people.map((p) => [p.x, p.z]);
    keepApart(people, opts);
    people.forEach((p, i) => { most = Math.max(most, Math.hypot(p.x - before[i][0], p.z - before[i][1])); });
  }
  assert.ok(most <= MOST_INSIDE + 1e-9, `one tick moved someone ${most.toFixed(3)} m`);
}

test('two walkers on one spot of a sidewalk end shoulder to shoulder, not inside each other', () => {
  const a = walker(0, 0, 0), b = walker(.1, -.05, Math.PI);
  settle([a, b]);
  assert.ok(dist(a, b) >= PERSON_GAP - 1e-6, `apart ${dist(a, b)}`);
});

test('two walkers meeting head-on each step to their own right, not back along their way', () => {
  // a walks north, b walks south toward a, on the same line.
  const a = walker(0, 0, 0), b = walker(0, -.3, Math.PI);
  settle([a, b]);
  assert.ok(dist(a, b) >= PERSON_GAP - 1e-6);
  assert.ok(a.x > 0, 'a (going north) steps east, its right');
  assert.ok(b.x < 0, 'b (going south) steps west, its right');
  assert.ok(Math.abs(a.z) < 1e-9 && Math.abs(b.z + .3) < 1e-9, 'neither is pushed back along the way');
});

test('a walker goes round someone standing; the stander does not move', () => {
  const stander = { x: 0, z: 0, heading: 1, v: 0 }, a = walker(.2, 0, 0);
  settle([stander, a]);
  assert.deepEqual([stander.x, stander.z], [0, 0]);
  assert.ok(dist(a, stander) >= PERSON_GAP - 1e-6);
});

test('a wall takes no one: the other person makes all the room', () => {
  const wall = (x) => x < -.01;
  const a = { x: 0, z: 0, v: 0 }, b = { x: .2, z: 0, v: 0 };
  settle([a, b], { blocked: (x) => wall(x) });
  assert.equal(a.x, 0);
  assert.ok(dist(a, b) >= PERSON_GAP - 1e-6);
});

test('a person inside a parked or passing car steps out of its outline by the short way', () => {
  const car = { x: 0, z: 0, heading: 0, hl: 2.3, hw: .95 };
  const p = { x: .5, z: 1, v: 1 };
  keepApart([p], { cars: () => [car] });
  assert.ok(p.x >= car.hw + CAR_ROOM - 1e-6, `off the side: ${p.x}`);
  assert.equal(p.z, 1);
  assert.equal(outOfCar(car, 3, 0), null, 'someone beside the car stays');
  // A kerb car given as a circle.
  const q = { x: .1, z: 0, v: 0 };
  keepApart([q], { cars: () => [{ x: 0, z: 0, r: .9 }] });
  assert.ok(Math.hypot(q.x, q.z) >= .9 + CAR_ROOM - 1e-6);
});

test('people knocked over, leaping, aboard or out of sight are left as they are; other levels too', () => {
  const car = { x: 0, z: 0, heading: 0, hl: 2.3, hw: .95 };
  const people = [{ x: 0, z: 0, fall: { phase: 'over' } }, { x: 0, z: .1, dodge: { leap: true } }, { x: .1, z: 0, onFare: true }, { x: .2, z: 0, visible: false }];
  const before = people.map((p) => [p.x, p.z]);
  keepApart(people, { cars: () => [car] });
  assert.deepEqual(people.map((p) => [p.x, p.z]), before);
  const top = { x: 0, z: 0, y: 6, v: 1 }, under = { x: .1, z: 0, y: 0, v: 1 };
  keepApart([top, under], { cars: () => [{ ...car, y: 0 }] });
  assert.deepEqual([top.x, top.z], [0, 0], 'a walker on the bridge above is not in the car below');
});

test('a crowded pavement settles: nobody within the gap of anybody after a few ticks', () => {
  const people = [];
  for (let i = 0; i < 16; i++) people.push({ x: (i * 37 % 11) * .3, z: (i * 53 % 7) * .3, heading: (i % 2) * Math.PI, v: i % 3 ? 1.2 : 0 });
  for (let t = 0; t < 30; t++) keepApart(people);
  let worst = Infinity;
  for (let i = 0; i < people.length; i++) for (let j = i + 1; j < people.length; j++) worst = Math.min(worst, dist(people[i], people[j]));
  assert.ok(worst >= PERSON_GAP - .02, `closest pair ${worst.toFixed(3)} m`);
});

test('someone nudged off a curb keeps their feet on the road, and nobody is nudged up a wall', () => {
  // A 0.15 m curb for x > 1, a 2 m ledge for z > 5.
  const floor = (x, z) => (z > 5 ? 2 : 0) + (x > 1 ? .15 : 0);
  const car = { x: 2.2, z: 0, heading: 0, hl: 2.3, hw: .95 };
  const p = { x: 1.4, z: 0, y: .15, v: 1 };
  keepApart([p], { cars: () => [car], floor });
  assert.ok(p.x < 1, `stepped off the curb, out of the car: ${p.x}`);
  assert.ok(Math.abs(p.y - floor(p.x, p.z)) < 1e-9, `feet on the road: y ${p.y}`);
  const below = { x: 0, z: 4.9, y: 0, v: 0 }, walker = { x: 0, z: 4.75, y: 0, v: 1.2, heading: Math.PI / 2 };
  keepApart([below, walker], { floor });
  assert.ok(Math.abs(walker.y - floor(walker.x, walker.z)) < 1e-9 && walker.z <= 5, 'not carried up the ledge');
});

test('a walker on the sidewalk does not pass through the line of race fans at the curb', () => {
  // Fans stand 0.7 m apart along the curb (z = 0) and are put back on their spot every tick (race/fans-view.js).
  const spots = Array.from({ length: 9 }, (_, i) => ({ x: i * .7 - 2.8, z: 0 }));
  const fans = spots.map((s, i) => ({ id: 100 + i, x: s.x, z: s.z, v: 0, heading: 0 }));
  // A walker whose path runs right along the fan line, at 1.3 m/s.
  const walker = { id: 1, x: -4, z: .05, v: 1.3, heading: Math.PI / 2 };
  let closest = Infinity;
  for (let t = 0; t < 360; t++) {
    walker.x += 1.3 / 60;
    fans.forEach((f, i) => { f.x = spots[i].x; f.z = spots[i].z; });
    keepApart([walker, ...fans]);
    if (walker.x > -2.5 && walker.x < 2.5) for (const f of fans) closest = Math.min(closest, Math.hypot(f.x - walker.x, f.z - walker.z));
  }
  assert.ok(closest > .35, `walker came within ${closest.toFixed(2)} m of a fan`);
});

test('an overlap is taken out a little at a time, never in one jump sideways (#815)', () => {
  // Shoulder to shoulder but too close (38 cm): each moves at most MOST in a tick, and they are not
  // yet apart after one.
  const a = { x: 0, z: 0, v: 0 }, b = { x: .38, z: 0, v: 0 };
  keepApart([a, b]);
  assert.ok(Math.abs(a.x) <= MOST + 1e-9 && Math.abs(b.x - .38) <= MOST + 1e-9, `moved ${a.x} and ${b.x - .38}`);
  assert.ok(dist(a, b) < PERSON_GAP, 'not apart in one tick');
  // Shoulder inside shoulder (10 cm): faster, at most MOST_INSIDE a tick, out of each other within a
  // few ticks, then the rest of the gap at MOST.
  const c = { x: 0, z: 0, v: 0 }, e = { x: .1, z: 0, v: 0 };
  let ticks = 0;
  while (dist(c, e) < INSIDE && ticks < 60) { const c0 = c.x, e0 = e.x; keepApart([c, e]); ticks++; assert.ok(Math.abs(c.x - c0) <= MOST_INSIDE + 1e-9 && Math.abs(e.x - e0) <= MOST_INSIDE + 1e-9); }
  assert.ok(ticks <= 3, `inside each other for ${ticks} ticks`);
  // Someone squeezed between two others moves at most MOST in a tick for both pairs together.
  const l = { x: -.42, z: 0, v: 0 }, m = { x: 0, z: 0, v: 1.2, heading: 0 }, r = { x: .42, z: .01, v: 0 };
  const m0 = [m.x, m.z];
  keepApart([l, m, r]);
  assert.ok(Math.hypot(m.x - m0[0], m.z - m0[1]) <= MOST + 1e-9);
  settle([a, b]);
  assert.ok(dist(a, b) >= PERSON_GAP - 1e-6, `apart ${dist(a, b)}`);
});

test('a person whose owner sets x and z every tick is moved through shift, so the move is kept (#815)', () => {
  // The crowd places a walker from its spot on its lane each tick; a push written to x and z alone was undone
  // by the next tick and people sank back into each other.
  const a = { x: 0, z: 0, v: 0 }, b = { x: .3, z: 0, v: 0, lane: .3 };
  const shift = (p, dx, dz) => { if (p !== b) return false; p.lane += dx; p.x = p.lane; p.z += dz; return true; };
  for (let t = 0; t < 30; t++) { b.x = b.lane; keepApart([a, b], { shift }); }
  assert.ok(b.lane - a.x >= PERSON_GAP - 1e-6, `apart ${b.lane - a.x}`);
  // Without shift the owner puts b back every tick: they never get apart (the fault).
  const c = { x: 0, z: 0, v: 0 }, e = { x: .3, z: 0, v: 0 };
  for (let t = 0; t < 30; t++) { e.x = .3; c.x = 0; keepApart([c, e]); }
  assert.ok(e.x - c.x < PERSON_GAP);
});

test('someone put back on their own spot every tick, who cannot be shifted, gets the whole push each tick (#815)', () => {
  // A race fan or a run club runner is placed by its owner every tick: a little at a time would never get
  // them apart, so they keep the push of #818, worked out again each tick.
  const fan = { x: 0, z: 0, v: 0 }, other = { x: .3, z: 0, v: 0 };
  keepApart([fan, other], { kept: (p) => p !== fan });
  assert.ok(Math.abs(fan.x + .1) < 1e-9, `the fan takes its whole half of the push: ${fan.x}`);
  assert.ok(Math.abs(other.x - .3) <= MOST_INSIDE + 1e-9, 'the other, kept, moves a little at a time');
});
