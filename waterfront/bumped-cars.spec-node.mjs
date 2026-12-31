// A car of the street that the player bumps stops short of everybody on foot (issue 951; CLAUDE.md: vehicles never hurt people).
// The traffic halts it before whoever it is told about, and the game tells it about everybody.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { prepareStreetDetail, prepareWorld } from './world.mjs';
import { makeIntersections } from './intersections.mjs';
import { createTraffic } from './traffic.mjs';

const read = (f) => fs.readFileSync(new URL('../public/tiles/sf/' + f, import.meta.url)), file = (n) => JSON.parse(read(n + '.json'));
const main = fs.readFileSync(new URL('./main.js', import.meta.url), 'utf8');

test('the game tells the traffic about everybody on foot: who crosses the street, the crowds and the rider at the curb too', () => {
  const everyone = main.match(/ {2}function everyoneBy\(point\) \{\n[\s\S]*?\n {2}\}\n/)?.[0], near = main.match(/const peopleNear = [^\n]*/)?.[0];
  assert.ok(near && /traffic\.update\(contacts, car, simTick, movingPeople, \[\], peopleNear/.test(main), 'the list that the traffic gets');
  // (the game's own lines, with lists of this test)
  const at = (id, x) => ({ id, x, z: 2 }), rider = { ...at('the rider at the curb', 10), visible: true };
  const lists = {
    nearbyObjects: () => [{ id: 'a small group', x: 1, z: 1, r: .3, person: true }, { id: 'a post', x: 2, z: 2, r: .2 }],
    promenade: { state: { people: [at('the crowd', 3), at('far away', 30), at('a robot now', 4)], others: [at('a runner', 6), at('the Wharf', 9)], passenger: rider } },
    guests: [at('crosses the street', 5)], runClub: { people: () => [at('a runner', 6)] },
    window: { __parkLife: { membersNear: () => [at('a park', 7)] } },
    notRobot: (p) => p.id !== 'a robot now', walking: { player: { x: 8, z: 2 } },
  };
  const here = () => new Function(...Object.keys(lists), `${everyone ?? ''}\n${near}\nreturn peopleNear;`)(...Object.values(lists))({ x: 0, z: 0 }), places = () => here().map((p) => p.x).sort((a, b) => a - b);
  assert.deepEqual(places(), [1, 3, 5, 6, 7, 8, 9, 10]);
  assert.ok(here().every((p) => p.person === true && p.r > .2), 'each one as a circle that a car stops for');
  rider.visible = false; assert.deepEqual(places(), [1, 3, 5, 6, 7, 8, 9], 'a rider who sits in the car is not on the street');
  lists.promenade = null; assert.deepEqual(places(), [1, 5, 6, 7, 8], 'without the crowd of the sidewalks the run club is still there');
});

test('a car that was hit rolls on, but not into whoever crosses before it', () => {
  const { route, world, roads } = prepareWorld(read('world.colliders.bin'), file('roads'), file('boundary'));
  const { furniture, markings } = prepareStreetDetail({ furniture: file('street-furniture'), markings: file('street-markings'), signs: file('street-signs') });
  const intersections = makeIntersections(roads, file('signals'), markings, furniture);
  /** A car of the tour's street is hit and rolls at `mps`; somebody stands `ahead` m before its middle. How far it rolls and how near it comes. `apart`: two
   *  people there who cross, that far to its left and to its right and on their way to the middle, with a gap between them that the car fits through. */
  const roll = (mps, ahead, apart = 0) => {
    const traffic = createTraffic(world, route, roads, intersections, { ambientCars: 0 }), player = { ...route.at(0, 0), speed: 0 };
    let tick = 0; traffic.update([], player, ++tick, [], []);
    const v = traffic.vehicles.find((o) => !o.gone && o.path === route) ?? traffic.vehicles[0], c = v.state;
    Object.assign(player, { x: c.x - Math.sin(c.heading) * 12, z: c.z + Math.cos(c.heading) * 12 });
    const from = { x: c.x, z: c.z }, S = Math.sin(c.heading), C = Math.cos(c.heading), one = ahead ? { x: c.x + S * ahead, z: c.z - C * ahead, r: .35, person: true } : null;
    const two = apart ? [-1, 1].map((side) => ({ ...one, x: one.x + C * side * apart, z: one.z + S * side * apart, heading: c.heading - side * Math.PI / 2, v: 1.3, pace: 1.3 })) : [];
    Object.assign(v.state, { speed: mps, lateral: 0, yawRate: 0 }); v.hitTime = 2.2;
    let nearest = Infinity;
    for (let i = 0; i < 120; i++) {
      for (const w of two) { w.x += Math.sin(w.heading) * w.pace / 60; w.z -= Math.cos(w.heading) * w.pace / 60; }
      traffic.nearby(player); traffic.update([], player, ++tick, two, [], () => (apart ? two : one ? [one] : []));
      const { x, z, heading } = v.state; if (one) nearest = Math.min(nearest, (one.x - x) * Math.sin(heading) - (one.z - z) * Math.cos(heading) - v.model.dimensions.halfLength - one.r);
    }
    return { rolled: Math.hypot(v.state.x - from.x, v.state.z - from.z), nearest };
  };
  for (const mps of [5.4, 15.6, 26.8]) { // 12, 35 and 60 mph
    const free = roll(mps), stopped = roll(mps, 9);
    assert.ok(free.rolled > 5, `with nobody near it rolls on, ${free.rolled.toFixed(1)} m`);
    assert.ok(stopped.nearest > .2, `at ${mps} m/s it halts ${stopped.nearest.toFixed(2)} m before them`);
  }
  // (its driver waited for them with a foot on the brake: through a gap it would roll into the one who walks on)
  for (const [mps, apart] of [[5.4, 3.2], [8, 2.75]]) {
    const between = roll(mps, 7.5, apart);
    assert.ok(between.nearest > .2, `at ${mps} m/s it halts ${between.nearest.toFixed(2)} m before the line that two people walk on`);
  }
});
