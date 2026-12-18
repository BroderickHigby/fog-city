// The side streets' kerbs. The web game streams them round the cab in 64 m chunks over every street
// but the route's (waterfront/neighborhood-curbs.mjs, made by roadside.js createCurbView), draws a
// chunk while it is up, and its tyres touch them with the route's kerbs. The drive core runs that
// stream over the slice (core/side-curbs.mjs), which carries for it the streets meeting its own at
// their corners. This file holds it to the game's own stream on the whole city: every chunk within
// reach of the course strip for strip, the same chunks up on every tick of a drive, the core's
// 'curbView' events naming them, and the kerbs the tyres touch equal to the game's at every point
// within reach of the course.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createDriveCore, alongWays } from '../core/drive-core.mjs';
import { sideCurbStreets, sideCurbMarkings, chunkCode, chunkKeyOf, CHUNK_M } from '../core/side-curbs.mjs';
import { SIDE_CURB_NEAR_M } from '../tools/export-slice.mjs';
import { NEIGHBORHOOD_DEFAULTS, CURB_REACH_M } from '../../waterfront/neighborhood-curbs.mjs';
import { waterfrontCurbs } from '../../waterfront/world.mjs';
import { COURSE } from '../../waterfront/race/course.mjs';
import { sliceText, slice, city } from './traffic-city.mjs';
import { gameSideCurbs } from './game-side-curbs.mjs';

const def = slice.drive;
const scene = JSON.parse(readFileSync(new URL('../FogCityVision/Resources/Scene/embarcadero/scene.json', import.meta.url), 'utf8'));
const keys = (chunks) => chunks.map((c) => c.key).sort().join(' ');
/** Points every 4 m along the course's line. */
const line = (route) => {
  const out = [];
  for (let s = def.from; s <= def.to; s += 4) { const p = route.at(s, 0); out.push([p.x, p.z]); }
  return out;
};
const boxAway = (points, cx, cz) => {
  let best = Infinity;
  const x0 = cx * CHUNK_M, z0 = cz * CHUNK_M, x1 = x0 + CHUNK_M, z1 = z0 + CHUNK_M;
  for (const [x, z] of points) best = Math.min(best, Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(z0 - z, 0, z - z1)));
  return best;
};

test('the slice carries the streets that meet its own at their corners, in the city\'s order, and those corners\' junctions', async () => {
  const loaded = await city;
  const markings = await loaded.streetJson('street-markings.json');
  const streets = sideCurbStreets(slice).edges.map((e) => e.id);
  const order = new Map(loaded.roads.edges.map((e, i) => [e.id, i]));
  // (in the city's own order: the stream ranks strips by it)
  for (let i = 1; i < streets.length; i++) assert.ok(order.get(streets[i - 1]) < order.get(streets[i]), `${streets[i - 1]} before ${streets[i]}`);
  const corners = new Set(slice.roads.edges.flatMap((e) => [e.a, e.b]));
  const meeting = loaded.roads.edges.filter((e) => corners.has(e.a) || corners.has(e.b)).map((e) => e.id);
  const carried = new Set(streets);
  for (const id of [...meeting, ...slice.roads.edges.map((e) => e.id)]) assert.ok(carried.has(id), `the street ${id} is carried`);
  assert.equal(streets.length, new Set([...meeting, ...slice.roads.edges.map((e) => e.id)]).size);
  const junctions = new Set(sideCurbMarkings(slice).junctions.map((j) => j.id));
  for (const j of markings.junctions) if (corners.has(j.id)) assert.ok(junctions.has(j.id), `the junction at ${j.id} is carried`);
  // (each street as the city has it)
  const byId = new Map(loaded.roads.edges.map((e) => [e.id, e]));
  for (const { edge } of slice.kerbs.edges) assert.deepEqual(edge, byId.get(edge.id));
  assert.ok(slice.kerbs.edges.length > 50 && slice.kerbs.junctions.length > 20, `${slice.kerbs.edges.length} streets, ${slice.kerbs.junctions.length} junctions`);
});

test('every chunk of side-street kerbs within reach of the course and the park ride is the game\'s own, strip for strip', async () => {
  const loaded = await city;
  const game = await gameSideCurbs(loaded);
  const core = createDriveCore(sliceText);
  // (along both of the drive's ways, as export-slice.mjs checks them)
  const points = alongWays(core.ways, 4).map((p) => [p.x, p.z]);
  // (a car the core lets stray COURSE.onRoute from the line, its wheels about it, a strip reaching out of its chunk)
  assert.equal(SIDE_CURB_NEAR_M, COURSE.onRoute + 3 + CURB_REACH_M + 2);
  assert.equal(slice.kerbs.checked.nearM, SIDE_CURB_NEAR_M);
  const xs = points.map((p) => p[0]), zs = points.map((p) => p[1]);
  let chunks = 0, strips = 0;
  for (let cx = Math.floor((Math.min(...xs) - SIDE_CURB_NEAR_M) / CHUNK_M); cx <= Math.floor((Math.max(...xs) + SIDE_CURB_NEAR_M) / CHUNK_M); cx++)
    for (let cz = Math.floor((Math.min(...zs) - SIDE_CURB_NEAR_M) / CHUNK_M); cz <= Math.floor((Math.max(...zs) + SIDE_CURB_NEAR_M) / CHUNK_M); cz++) {
      if (boxAway(points, cx, cz) > SIDE_CURB_NEAR_M) continue;
      const mine = core.sideCurbs.inspectChunk(cx, cz), theirs = game.inspectChunk(cx, cz);
      assert.deepEqual(mine.segments, theirs.segments, `chunk ${cx},${cz}`);
      chunks++;
      strips += theirs.segments.length;
    }
  assert.deepEqual(slice.kerbs.checked, { nearM: SIDE_CURB_NEAR_M, chunks, strips });
  assert.ok(chunks > 150 && strips > 3000, `${chunks} chunks, ${strips} strips`);
});

test('within 25 m of the course the tyres touch the game\'s kerbs at every point: the route\'s and the side streets\', streamed round the cab', async () => {
  const loaded = await city;
  const game = await gameSideCurbs(loaded);
  const routeCurbs = waterfrontCurbs(loaded.route, loaded.roads, loaded.world).routeCurbs;
  const gameContact = game.contactWith(routeCurbs.contact);
  const core = createDriveCore(sliceText);
  let points = 0, onSideKerbs = 0;
  for (let s = def.from; s <= def.to; s += 2) {
    const p = core.route.at(s, 0), a = core.route.at(Math.min(s + 1, def.to), 0);
    const heading = Math.atan2(a.x - p.x, -(a.z - p.z));
    const cab = { x: p.x, z: p.z, heading, speed: 15, lateral: 0 };
    game.update(cab);
    core.sideCurbs.update(cab);
    for (let u = -COURSE.onRoute; u <= COURSE.onRoute; u += 0.5) {
      const x = p.x + Math.cos(heading) * u, z = p.z + Math.sin(heading) * u;
      const theirs = gameContact(x, z), mine = core.pavement(x, z);
      assert.equal(mine, theirs, `at route metre ${s}, ${u} m off the line`);
      points++;
      if (game.contact(x, z) > routeCurbs.contact(x, z)) onSideKerbs++;
    }
  }
  assert.ok(onSideKerbs > 5000, `${onSideKerbs} of ${points} points on side-street kerbs`);
});

test('along the course the core streams the chunks the game streams, tick by tick, and its curbView events name them', async () => {
  const loaded = await city;
  const game = await gameSideCurbs(loaded);
  const core = createDriveCore(sliceText, { traffic: false });
  const points = line(core.route);
  const reach = NEIGHBORHOOD_DEFAULTS.loadM + COURSE.onRoute;
  assert.equal(scene.sideCurbs.reachM, reach);
  assert.equal(scene.sideCurbs.chunkM, CHUNK_M);
  // (the drive starts: the stream put round the car where it stands, as main.js reset does)
  const up = new Set();
  const fold = (events) => {
    for (const e of events) {
      if (e.type !== 'curbView') continue;
      if (e.reset) up.clear();
      for (const c of e.hide) up.delete(c);
      for (const c of e.show) up.add(c);
    }
  };
  fold(core.takeEvents());
  core.reset();
  const start = core.frame();
  game.reset({ x: start.x, z: start.z, heading: start.heading, speed: 0, lateral: 0 });
  fold(core.takeEvents());
  assert.equal(keys(core.sideCurbs.liveChunks()), keys(game.liveChunks()));
  assert.equal([...up].sort((a, b) => a - b).map(chunkKeyOf).sort().join(' '), keys(game.liveChunks()));
  let ticks = 0, most = 0, seen = new Set();
  for (; ticks < 40000; ticks++) {
    const before = core.frame();
    // (main.js step: the stream round the cab first, where the cab stands before its tick)
    game.update({ x: before.x, z: before.z, heading: before.heading, speed: before.speed, lateral: before.lateral });
    const f = core.stepAssist({ cruise: 16 });
    const events = core.takeEvents();
    // (main.js recoverCab: a car put down anew has the stream put round it anew)
    if (events.some((e) => e.type === 'recover')) game.reset({ x: f.x, z: f.z, heading: f.heading, speed: f.speed, lateral: f.lateral });
    fold(events);
    const live = game.liveChunks();
    assert.equal(keys(core.sideCurbs.liveChunks()), keys(live), `tick ${ticks}`);
    assert.equal(up.size, live.length, `tick ${ticks}: the events name the chunks up`);
    for (const c of live) {
      assert.ok(up.has(chunkCode(c)), `tick ${ticks}: ${c.key} is named up`);
      // (every chunk the stream puts up is within the scene's reach of the course, so drawn if it has strips)
      if (!seen.has(c.key)) { seen.add(c.key); assert.ok(boxAway(points, c.cx, c.cz) <= reach, `${c.key} is within the scene's reach`); }
    }
    most = Math.max(most, live.length);
    if (f.routeS > def.to - 200 && f.speed < 0.5) break;
  }
  assert.ok(seen.size > 400 && most > 20, `${seen.size} chunks up over ${ticks} ticks, ${most} at once`);
  // (the stream's caps never bind on this course: which chunks are up depends on where the cab is alone)
  assert.ok(game.stats().deferredByCap === 0, JSON.stringify(game.stats()));
});

test('a chunk\'s code names the game\'s key, and back', () => {
  for (const [cx, cz] of [[0, 0], [-3, -1], [12, -40], [-62, 7], [1023, -1024]]) {
    const code = chunkCode({ cx, cz });
    assert.ok(Number.isSafeInteger(code) && code >= 0);
    assert.equal(chunkKeyOf(code), `${cx},${cz}`);
  }
});
