// The game's tyres stand on more than the road and its kerbs beside this course: the Ferry Building
// forecourt's graded apron, the north piers' floors, the south waterfront's walkable decks and Pier
// 39's entrance platforms (waterfront/main.js tireHeight and the `curbs.contact` its car steps on).
// The core carries them (core/decks.mjs): the forecourt and the pier floors as the game's own pure
// modules, the south waterfront's decks from the parts of the game's plan the slice carries, Pier
// 39's platforms from the game's own data. This file holds the core's tyre height to the game's own,
// put together as main.js puts it on the whole city, at every point out to where the drive turns the
// cab back, and drives across them beside the game.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createDriveCore, FRAME_FIELDS } from '../core/drive-core.mjs';
import { deckSurfaces, southDeckHeight } from '../core/decks.mjs';
import { waterfrontCurbs } from '../../waterfront/world.mjs';
import { sliceText, slice, city } from './traffic-city.mjs';
import { gameSideCurbs } from './game-side-curbs.mjs';
import { gameTyre, gameSouthDeck } from './game-tyre.mjs';

const def = slice.drive;
/** How far off the line the drive lets the cab go before it turns it back (drive-core.mjs: `def.buffer * 0.7`). */
const OUT_M = def.buffer * 0.7;

test('the slice carries the south waterfront\'s decks near the course as parts of the game\'s own plan, and the exporter checked them', () => {
  const decks = slice.decks;
  assert.equal(decks.source, 'waterfront/south-waterfront/index.js');
  assert.equal(decks.reachM, def.buffer);
  assert.deepEqual(decks.greens, [], 'no lawn bed near this course');
  assert.deepEqual(decks.strips.map((s) => s.id), ['rincon']);
  assert.ok(decks.walkable.some((w) => w.id === 'pier-one') && decks.walkable.some((w) => w.id === 'pier-7') && decks.walkable.some((w) => w.id === 'ferry-south-basin'));
  assert.equal(decks.gangways.length, 8);
  assert.equal(decks.floats.length, 6);
  // (every point 2 m along and 0.5 m across, out past where the cab is turned back)
  assert.ok(decks.checked.outM > OUT_M, `checked out to ${decks.checked.outM} m`);
  assert.ok(decks.checked.points > 1e6 && decks.checked.decked > 20000, JSON.stringify(decks.checked));
  // (index.js's ramps for the gangways and floats: 14 more surfaces, with heights of their own)
  const surfaces = deckSurfaces(decks);
  assert.equal(surfaces.filter((s) => s.heightAt).length, 14);
  assert.equal(southDeckHeight(surfaces)(NaN, 0), null);
});

test('out to where the drive turns the cab back, along every way of the drive, the tyres stand where the game\'s do: aprons, pier floors, West Bluff\'s decks, Aquatic Park\'s promenade, decks, platforms, kerbs', { timeout: 1_800_000 }, async () => {
  const loaded = await city;
  const stream = await gameSideCurbs(loaded);
  const game = await gameTyre(loaded, { stream });
  // (the slice's core with the game's own stream of side-street kerbs, so that both read the same chunks out there)
  const core = createDriveCore(sliceText, { context: { sideCurbs: stream } });
  const counts = Object.fromEntries(Object.keys(game.parts).map((k) => [k, 0]));
  const harbor = { points: 0, from: Infinity };
  const byWay = {};
  let points = 0, presidioOff = 0;
  for (const way of core.ways) {
    const along = byWay[way.id] = Object.fromEntries(Object.keys(game.parts).map((k) => [k, 0]));
    // (the course every half metre across; the park ride and the other courses every metre)
    const across = way.id === 'course' ? 0.5 : 1;
    for (let s = way.from; s <= way.to; s += 2) {
      const p = way.route.at(s, 0), a = way.route.at(Math.min(s + 1, way.to), 0);
      const heading = Math.atan2(a.x - p.x, -(a.z - p.z));
      stream.update({ x: p.x, z: p.z, heading, speed: 15, lateral: 0 });
      for (let u = -OUT_M; u <= OUT_M; u += across) {
        const x = p.x + Math.cos(heading) * u, z = p.z + Math.sin(heading) * u;
        const parts = Object.fromEntries(Object.entries(game.parts).map(([k, f]) => [k, f(x, z)]));
        for (const [k, v] of Object.entries(parts)) if (v != null) { counts[k]++; along[k]++; }
        points++;
        // (the harbour's grade by the Marina, past the course's finish: harbor.spec-node.mjs holds it near the park ride too)
        if (way.id === 'course' && parts.harbor != null) { harbor.points++; harbor.from = Math.min(harbor.from, s); }
        // (the Presidio's kerbs by the park ride's Lombard Gate: the one part of main.js's the core leaves out, counted below)
        if (parts.presidio != null && game.tireHeight(x, z) === parts.presidio) { presidioOff++; continue; }
        assert.equal(core.tireHeight(x, z), game.tireHeight(x, z), `${way.id}: at route metre ${s}, ${u} m off the line`);
        if (parts.presidio == null) assert.equal(core.kerbContact(x, z), game.contact(x, z), `${way.id}: kerb contact at route metre ${s}, ${u} m off the line`);
      }
    }
  }
  console.log(`# tyres: ${points} points out to ${OUT_M} m; the game's answers on ${JSON.stringify(byWay)}; the harbour's grade on ${harbor.points} from route metre ${harbor.from}; the Presidio's kerbs on ${presidioOff}`);
  assert.ok(byWay.course.apron > 4000 && byWay.course.pierFloor > 1000 && byWay.course.southDeck > 20000 && byWay.course.pier39 > 100, JSON.stringify(byWay.course));
  for (const k of ['china', 'bluff', 'shore', 'presidio']) assert.equal(byWay.course[k], 0, `${k}: nowhere near the course`);
  // (off the course: West Bluff's decks by the park ride, the cove's promenade, steps and sand by the Wharf course)
  assert.ok(byWay.park.bluff > 2000, `West Bluff's decks on ${byWay.park.bluff} points by the park ride`);
  assert.ok(byWay.wharf.shore > 3000, `Aquatic Park's shore on ${byWay.wharf.shore} points by the Wharf course`);
  assert.ok(counts.china === 0 && presidioOff < 300, `China Basin ${counts.china}, the Presidio's kerbs ${presidioOff}`);
  assert.ok(harbor.points > 300 && harbor.from > def.finish, `the harbour's grade on ${harbor.points} points from ${harbor.from} m, past the finish (the line at ${def.finish} m)`);
});

test('a cab driven across the forecourt\'s apron and onto the south waterfront\'s decks moves as the game\'s does on the whole city', async () => {
  const loaded = await city;
  const { world, roads, route, lawns } = loaded;
  // (and the game's street furniture kit, as the slice records it: street-kit.spec-node.mjs holds that record to the
  // game's own module on the whole city; the drive below sends a bench by the ferry terminal flying)
  const context = { world, roads, route, lawns, curbs: waterfrontCurbs(route, roads, world).routeCurbs, sideCurbs: await gameSideCurbs(loaded), southDeck: await gameSouthDeck(loaded), kit: slice.kit };
  const source = createDriveCore(slice, { context });
  const vision = createDriveCore(sliceText);
  // (from the grid, off the line to the right and onto the decks by the Ferry Building, and back;
  // then put down 3 m right of the line at route metre 170, turned toward the plaza, over the kerb
  // and up the apron, and back down onto the road)
  let onApron = 0, onDeck = 0;
  const check = (t, input) => {
    const want = source.step(input), got = vision.step(input);
    FRAME_FIELDS.forEach((k) => assert.equal(got[k], want[k], `tick ${t}: ${k}`));
    const car = vision.car;
    if (vision.forecourt.tireHeight(car.x, car.z) != null) onApron++;
    if (vision.southDeck(car.x, car.z) != null) onDeck++;
  };
  for (let t = 0; t < 400; t++) check(t, { throttle: 0.55, steer: t < 90 ? 0 : t < 150 ? 0.6 : t < 260 ? -0.25 : t < 330 ? 0.5 : -0.2 });
  const p = vision.route.at(170, 0), a = vision.route.at(171, 0), heading = Math.atan2(a.x - p.x, -(a.z - p.z));
  const x = p.x + Math.cos(heading) * 3, z = p.z + Math.sin(heading) * 3;
  for (const core of [source, vision]) { core.placeCar({ x, y: core.ground(x, z), z, heading: heading + 0.45, speed: 7 }); core.takeEvents(); }
  for (let t = 400; t < 760; t++) check(t, { throttle: t < 520 ? 0.3 : 0.15, steer: t < 560 ? 0 : -0.6 });
  console.log(`# across the forecourt: ${onApron} ticks with the cab's centre on the apron, ${onDeck} on a deck`);
  assert.ok(onApron > 30, `${onApron} ticks on the apron`);
});
