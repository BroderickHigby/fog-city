import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { loadWorld } from '../world.mjs';
import { createNeighborhoodCurbs } from '../neighborhood-curbs.mjs';
import { RESIDENT_BLOCKS, residentRoutes, localRoutes, createNeighborhoodWalkers } from './neighborhood-walks.mjs';
import { carBox } from '../../src/sim/car.ts';
import { circleInBoxes } from '../../src/sim/collide.ts';
import { circleBlockedBand } from '../../src/sim/world.ts';
import { propsNear } from '../../src/sim/props.ts';
import { stoneTopIn } from '../curbs.mjs';
import { pathPoint } from '../../src/sim/roads.ts';

const tiles = new URL('../../public/tiles/sf/', import.meta.url);
const originalFetch = globalThis.fetch;
let game;
try {
  globalThis.fetch = async (url) =>
    new Response(fs.readFileSync(new URL(String(url).split('/').at(-1), tiles)));
  game = await loadWorld();
  game.markings = await game.streetJson('street-markings.json');
} finally {
  globalThis.fetch = originalFetch;
}
const { world, roads, route, markings } = game;
const stream = createNeighborhoodCurbs(roads, world, { route, markings });
const dt = 1 / 60;

test('four adult walking routes on each resident block use both sidewalks and clear walls and fixtures', () => {
  const ids = new Set();
  for (const block of RESIDENT_BLOCKS) {
    const routes = residentRoutes(block, stream, world);
    assert.equal(routes.length, 4, block.street);
    assert.equal(new Set(routes.map((r) => r.segments[0].side)).size, 2, block.street);
    for (const { id, path, segments } of routes) {
      assert.ok(!ids.has(id));
      ids.add(id);
      assert.ok(path.len >= 14);
      for (let s = 0; s <= path.len; s += 0.17) {
        const { x, z } = pathPoint(path, s),
          y = stoneTopIn(segments, x, z);
        assert.ok(Number.isFinite(y), 'feet have a drawn sidewalk');
        assert.ok(!circleBlockedBand(world, x, z, 0.32, y + 0.15, y + 1.9));
        assert.ok(propsNear(world, x, z, 2).every((p) => Math.hypot(x - p.x, z - p.z) > 0.35 + p.r));
      }
    }
  }
});

test('Irving Street residents walk both blocks adjoining 19th Avenue and leave the roster when the player leaves', () => {
  const walkers = createNeighborhoodWalkers(stream, world);
  const focus = { x: -7352.05, z: 3545.16 };
  const car = { ...focus, heading: 0 };
  const first = walkers.step(focus, car, null, dt).map(({ id, x, z }) => ({ id, x, z }));
  assert.deepEqual(first.map((person) => person.id), [760440, 760441, 760442, 760443]);
  assert.ok(first.some((person) => person.x < focus.x) && first.some((person) => person.x > focus.x));
  let people;
  for (let tick = 0; tick < 180; tick++) people = walkers.step(focus, car, null, dt);
  for (const [i, person] of people.entries()) {
    assert.ok(Math.hypot(person.x - first[i].x, person.z - first[i].z) > 2.5);
    assert.ok(walkers.nearby(person).some((p) => p.id === person.id));
  }
  assert.deepEqual(walkers.step({ x: focus.x + 250, z: focus.z }, car, null, dt), []);
  assert.deepEqual(walkers.nearby(people[0]), []);
});

test('residents walk, turn, yield to a sidewalk cab and replay with stable IDs after reset', () => {
  const block = RESIDENT_BLOCKS[0],
    focus = { x: block.center[0], z: block.center[1] };
  const car = { x: focus.x + 18, z: focus.z + 19, heading: 0 };
  const visitors = createNeighborhoodWalkers(stream, world);
  const capture = (n) => {
    let people;
    for (let i = 0; i < n; i++) people = visitors.step(focus, car, null, dt);
    return people.map(({ id, x, z, heading, v }) => ({ id, x, z, heading, v }));
  };
  const before = capture(1),
    after = capture(240);
  assert.deepEqual(
    after.map((p) => p.id),
    before.map((p) => p.id),
  );
  assert.ok(after.some((w, i) => Math.hypot(w.x - before[i].x, w.z - before[i].z) > 3));
  assert.ok(after.every((w) => visitors.nearby(w).some((p) => p.id === w.id && p.person)));
  visitors.reset();
  assert.deepEqual(capture(1), before);
  // A taxi already standing where a resident would start must never spawn inside them.
  const parked = { ...before[0] };
  visitors.reset();
  assert.ok(!visitors.step(focus, parked, null, dt).some((p) => p.id === parked.id));
  // Park two metres ahead along the sidewalk. The resident stops outside the car's bounds.
  visitors.reset();
  const home = capture(1)[0];
  const ahead = {
    x: home.x + Math.sin(home.heading) * 4.4,
    z: home.z - Math.cos(home.heading) * 4.4,
    heading: home.heading,
  };
  let stopped;
  for (let i = 0; i < 360; i++) {
    stopped = visitors.step(focus, ahead, null, dt).find((p) => p.id === home.id);
    assert.ok(stopped && !circleInBoxes(stopped.x, stopped.z, 0.32, [carBox(ahead)]));
  }
  assert.equal(stopped.v, 0);
  const beforeResume = { x: stopped.x, z: stopped.z };
  capture(120);
  const resumed = capture(1)[0];
  assert.ok(Math.hypot(resumed.x - beforeResume.x, resumed.z - beforeResume.z) > 1.5);
  // Endpoints turn the resident back on the same strip without leaving a curb.
  const headings = new Set();
  for (let i = 0; i < 3900; i++) {
    const p = visitors.step(focus, car, null, dt)[0];
    headings.add(Math.sign(Math.cos(p.heading)));
  }
  assert.equal(headings.size, 2);
  assert.deepEqual(visitors.step({ x: 2000, z: 1000 }, car, null, dt), []);
  assert.deepEqual(visitors.nearby(home), []);
});

test('a dock just clipping a route endpoint turns the resident around without hiding them', () => {
  const block = RESIDENT_BLOCKS[0], focus = { x: block.center[0], z: block.center[1] };
  const car = { x: 0, z: 0, heading: 0 };
  const { id, path } = residentRoutes(block, stream, world)[0];
  const end = pathPoint(path, 0);
  const reach = 1.1, clearance = reach + .32 + .12;
  // Only the final millimetre is blocked, beyond the last 12 cm lookahead sample.
  const dock = { x: end.x - end.tx * (clearance - .001), z: end.z - end.tz * (clearance - .001), reach };
  const walkers = createNeighborhoodWalkers(stream, world, { fixtures: () => [dock] });
  let approached = false, returned = false;
  for (let i = 0; i < 3900 && !returned; i++) {
    const person = walkers.step(focus, car, null, dt).find(p => p.id === id);
    assert.ok(person, 'walker stays visible');
    const gap = Math.hypot(person.x - dock.x, person.z - dock.z) - clearance;
    assert.ok(gap >= 0, 'walker stays outside the dock');
    if (gap < .12) approached = true;
    if (approached && gap > 1) returned = true;
  }
  assert.ok(returned, 'walker retraces the route');
});

test('a resident slows for a pedestrian, stops clear and eases back into stride', () => {
  const focus = { x: -1440, z: -526 }, car = { x: 0, z: 0, heading: 0 };
  const walkers = createNeighborhoodWalkers(stream, world);
  const step = (player = null) => walkers.step(focus, car, player, dt)[0];
  const p = step();
  const player = { x: p.x + Math.sin(p.heading) * 2.7, z: p.z - Math.cos(p.heading) * 2.7 };
  let last = p.v, slowing = false;
  for (let i = 0; i < 240; i++) {
    const next = step(player);
    assert.ok(Math.hypot(next.x - player.x, next.z - player.z) >= .72);
    if (next.v > 0 && next.v < last - .01) slowing = true;
    last = next.v;
  }
  assert.ok(slowing);
  assert.equal(last, 0);
  const resumed = step().v;
  assert.ok(resumed > 0 && resumed < .04);
});


test('thousands of distinct residents have continuous sidewalk routes without loading the city', () => {
  // Sample a band across the western and central neighborhoods. This is an
  // offline census of the real pavement, never part of loading the game.
  const ids = new Set();
  for (let x = -93; x < -13; x++) for (let z = 40; z < 62; z++) {
    const chunk = stream.inspectChunk(x, z);
    const routes = localRoutes(chunk, world);
    assert.ok(routes.length <= 2);
    for (const { id, path, segments } of routes) {
      assert.ok(!ids.has(id));
      ids.add(id);
      assert.ok(path.len >= 12);
      for (const segment of segments) assert.equal(segment.chunk, chunk.key);
      for (const fraction of [.1, .5, .9]) {
        const p = pathPoint(path, fraction * path.len);
        const y = stoneTopIn(segments, p.x, p.z);
        assert.ok(Number.isFinite(y));
        assert.ok(!circleBlockedBand(world, p.x, p.z, .32, y + .15, y + 1.9));
        assert.ok(propsNear(world, p.x, p.z, 2).every(o => Math.hypot(p.x - o.x, p.z - o.z) > .35 + o.r));
      }
    }
  }
  assert.ok(ids.size > 2000, ids.size + ' unique residents');
  assert.equal(stream.liveChunks().length, 0);
});

test('only visible pavement hosts walkers, with staggered arrivals, repeatable motion and late bike docks', () => {
  const car = { x: -6000, z: 3600, heading: 0 };
  const pavement = createNeighborhoodCurbs(roads, world, { route, markings });
  pavement.prime(car);
  let reads = 0, obstacles = [];
  const locals = createNeighborhoodWalkers(pavement, world, {
    fixtures: () => { reads++; return obstacles; },
  });
  assert.equal(reads, 0);
  const tick = () => locals.step(car, car, null, dt);
  const advance = n => {
    for (let i = 1; i < n; i++) tick();
    return structuredClone(tick());
  };
  assert.ok(tick().length <= 2);
  const settled = advance(59);
  assert.ok(settled.length >= 10 && settled.length <= pavement.liveChunks().length * 2);
  assert.equal(reads, 1, 'one shared snapshot');
  assert.ok(new Set(settled.map(p => p.v)).size >= 3);
  const later = advance(180);
  assert.ok(later.filter((p, i) => Math.hypot(p.x - settled[i].x, p.z - settled[i].z) > 2).length > .5 * later.length);
  for (const p of later) {
    assert.ok(Math.abs(pavement.stoneTop(p.x, p.z) - p.y) < .005);
    assert.ok(locals.nearby(p).some(q => q.id === p.id));
  }
  locals.reset();
  assert.deepEqual(advance(60), settled);
  const dock = { ...settled[0], reach: 1.1 };
  obstacles = [dock];
  assert.ok(advance(120).every(p => Math.hypot(p.x - dock.x, p.z - dock.z) > dock.reach));
  pavement.reset(null);
  assert.deepEqual(tick(), []);
  assert.deepEqual(locals.nearby(dock), []);
  pavement.dispose();
});

test('the same people stay on the sidewalk when the car is put back on the road, also one in the middle of a fall', () => {
  const car = { x: -6000, z: 3600, heading: 0 };
  const pavement = createNeighborhoodCurbs(roads, world, { route, markings });
  pavement.prime(car);
  const locals = createNeighborhoodWalkers(pavement, world);
  const tick = (at = car) => locals.step(at, at, null, dt);
  for (let i = 0; i < 120; i++) tick();
  const near = tick().filter(p => Math.hypot(p.x - car.x, p.z - car.z) < 60);
  assert.ok(near.length >= 3, 'people are close to the car');
  const hit = near[0], fall = hit.fall = { phase: 'air' }, before = near.map(p => [p.x, p.z]);
  // A crash that flips the car, or the reset key: main.js drops and makes every sidewalk near the car again.
  const back = { ...car, x: car.x + 6 };
  pavement.reset(back);
  const after = tick(back);
  near.forEach((p, i) => {
    assert.ok(after.includes(p), `person ${p.id} is the same one`);
    assert.ok(Math.hypot(p.x - before[i][0], p.z - before[i][1]) < .1, `person ${p.id} did not jump`);
  });
  assert.equal(after.find(p => p.id === hit.id).fall, fall, 'the fall goes on');
  assert.equal(new Set(after.map(p => p.id)).size, after.length, 'nobody is there twice');
  // Far away and back again: the sidewalks left behind are forgotten, and so are their people.
  const away = { x: -1460, z: -166, heading: 0 };
  pavement.reset(away);
  tick(away);
  pavement.reset(car);
  for (let i = 0; i < 60; i++) tick();
  assert.ok(tick().every(p => !near.includes(p)), 'people do not pile up in memory');
  pavement.dispose();
});
