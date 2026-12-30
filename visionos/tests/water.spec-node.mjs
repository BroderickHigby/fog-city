// Driving into the bay, as the web game has it (waterfront/water-crash.mjs, run by main.js's step):
// where the cab's nose meets open water with no deck over it the cab bursts into the water, the
// street holds still for the burst, and the cab is put back ashore where the game finds it a dry
// place, flashing three times. The core runs the game's own module; the slice carries the shore
// near the course (visionos/tools/export-slice.mjs shoreRecord, checked there against the game's
// water's edge with no decks). This file holds the core's water's edge, decks and all, to main.js's
// own deckAt and levelAt on the whole city, at every point the drive can put the cab or look for a
// dry place for it, and drives into the water beside the game's whole city.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createDriveCore, FRAME_FIELDS, SPLASH, CONTACT_VOICE, DIRECT_SOUND } from '../core/drive-core.mjs';
import { waterfrontCurbs } from '../../waterfront/world.mjs';
import { createWaterCrash, waterLevel } from '../../waterfront/water-crash.mjs';
import { sliceText, slice, city } from './traffic-city.mjs';
import { gameSideCurbs } from './game-side-curbs.mjs';
import { gameTyre, gameSouthDeck } from './game-tyre.mjs';

const def = slice.drive;
/** Out to where the drive turns the cab back, its nose, and the farthest the game looks for a dry place (respawnNearWater 26 m, dryCabPose 4 m). */
const OUT_M = Math.ceil(def.buffer * 0.7 + 3 + 26 + 5);

test('the slice carries the shore near the course, and the exporter held its water\'s edge to the game\'s', () => {
  const { shore, corridors } = slice.walls;
  assert.ok(shore.segs.length / 10 > 500 && shore.segs.length % 10 === 0, `${shore.segs.length / 10} shore segments`);
  assert.ok(shore.cells.length > 200);
  assert.deepEqual(corridors, [], 'no road over the water near this course');
  assert.equal(shore.checked.outM, OUT_M);
  assert.ok(shore.checked.points > 1.5e6 && shore.checked.wet > 2e5, JSON.stringify(shore.checked));
  const core = createDriveCore(sliceText, { traffic: false });
  assert.ok(core.world.walls.shore.segs instanceof Float64Array);
});

test('wherever the drive can take the cab, along every way, its water\'s edge is main.js\'s: the shore, the water and the decks over it', { timeout: 1_800_000 }, async () => {
  const loaded = await city;
  const game = await gameTyre(loaded, { stream: await gameSideCurbs(loaded) });
  const core = createDriveCore(sliceText, { traffic: false });
  const counts = Object.fromEntries(Object.keys(game.decks).map((k) => [k, 0]));
  let points = 0, wet = 0, decked = 0;
  for (const way of core.ways) for (let s = way.from; s <= way.to; s += 2) {
    const p = way.route.at(s, 0), a = way.route.at(Math.min(s + 1, way.to), 0);
    const heading = Math.atan2(a.x - p.x, -(a.z - p.z));
    for (let u = -OUT_M; u <= OUT_M; u += way.id === 'course' ? 0.5 : 1) {
      const x = p.x + Math.cos(heading) * u, z = p.z + Math.sin(heading) * u;
      const theirs = game.levelAt(x, z), mine = core.levelAt(x, z);
      if (!Object.is(mine, theirs)) assert.fail(`${way.id}: at route metre ${s}, ${u} m off the line: the core's water is at ${mine}, main.js's at ${theirs}`);
      points++;
      if (theirs !== null) wet++;
      // (a deck matters only over the water: main.js's deckAt is asked nowhere else)
      if (waterLevel(core.world, x, z, () => null) === null) continue;
      const deck = game.deckAt(x, z);
      if (deck !== null) {
        decked++;
        // (the harbour's grade answers with its walkway, not a height: the same walkway, at the same place on it)
        const mine = core.deckAt(x, z);
        if (typeof deck === 'object') assert.ok(mine?.site.id === deck.site.id && mine.t === deck.t && mine.d === deck.d && mine.level === deck.level, `${way.id}: the harbour's walkway at route metre ${s}, ${u} m off the line`);
        else assert.equal(mine, deck, `${way.id}: the deck at route metre ${s}, ${u} m off the line`);
        for (const [k, part] of Object.entries(game.decks)) if (part(x, z) !== null) { counts[k]++; break; }
      }
    }
  }
  console.log(`# the water's edge: ${points} points out to ${OUT_M} m, open water at ${wet}, a deck over the water at ${decked} (${JSON.stringify(counts)})`);
  assert.ok(wet > 1e5, `${wet} points of open water`);
  // (over the water near this course: the south waterfront's decks and the wharves', Pier 39's among them)
  assert.ok(counts.southDeck > 20000 && counts.wharf > 4000, JSON.stringify(counts));
  // (West Bluff's wharf deck, the core's from the places, is asked in main.js's order but stands over the levelled
  // shore, not the water, wherever the drive reaches: its floors meet the tyres in decks.spec-node.mjs; the parts of
  // main.js's deckAt the core leaves out have no deck over the water within the drive's reach)
  for (const k of ['china', 'fourth']) assert.equal(counts[k], 0, `${k}: no deck within the drive's reach`);
});

/** A cab put down 6 m right of the line at route metre `s`, turned to the bay, at 10 m/s. */
function toTheBay(core, s) {
  const p = core.route.at(s, 6), q = core.route.at(s + 1, 6);
  const heading = Math.atan2(q.x - p.x, -(q.z - p.z)) + Math.PI / 2;
  core.placeCar({ x: p.x, y: core.ground(p.x, p.z), z: p.z, heading, speed: 10 });
  core.takeEvents();
}

test('a cab driven off the promenade into the bay bursts into the water, holds the street still, and is put back ashore as the game puts it', async () => {
  const loaded = await city;
  const { world, roads, route, lawns } = loaded;
  const context = { world, roads, route, lawns, curbs: waterfrontCurbs(route, roads, world).routeCurbs, sideCurbs: await gameSideCurbs(loaded), southDeck: await gameSouthDeck(loaded) };
  const source = createDriveCore(slice, { context, traffic: false });
  const vision = createDriveCore(sliceText, { traffic: false });
  // (the game's own crash clock beside the core's, begun on the tick the core's splash is heard)
  const clock = createWaterCrash();
  let splashes = 0;
  for (const s of [700, 1100]) {
    toTheBay(source, s);
    toTheBay(vision, s);
    const seen = [];
    let entered = null, tickAtEntry = null;
    for (let t = 0; t < 320; t++) {
      const want = source.step({ throttle: 0.6, steer: 0 }), got = vision.step({ throttle: 0.6, steer: 0 });
      FRAME_FIELDS.forEach((k) => assert.equal(got[k], want[k], `route metre ${s}, call ${t}: ${k}`));
      // (the whole city here has no parked fleet: Pier 3's landing lot comes into the slice's view
      // near metre 700; tests/parked.spec-node.mjs holds the parked cars' view to the game's)
      const unparked = (events) => events.filter((e) => e.type !== 'parkedView');
      const ew = unparked(source.takeEvents()), eg = unparked(vision.takeEvents());
      assert.deepEqual(eg, ew, `route metre ${s}, call ${t}: events`);
      for (const e of eg) if (e.type === 'water' || e.type === 'recover' || (e.type === 'sound' && e.kind === 'splash')) seen.push([t, e.type, e.water ?? e.kind ?? null]);
      const water = eg.find((e) => e.type === 'water');
      if (water) {
        entered = t;
        tickAtEntry = got.tick;
        splashes++;
        clock.begin({ x: water.x, y: water.y, z: water.z, heading: water.heading }, { x: 0, z: 0, heading: 0 });
        const sound = eg.find((e) => e.type === 'sound');
        // (the water burst as the game's voice plays it since the sound bank: the bank's own splash, at the
        // burst's level and the voice's gain for a kind with none of its own, a little lower for its level)
        assert.deepEqual(sound.layers, [{ clip: 'splash', gain: SPLASH.level * CONTACT_VOICE.otherGain, rate: DIRECT_SOUND.rate - DIRECT_SOUND.fall * SPLASH.level, delay: 0 }]);
        assert.equal(water.y, 0, 'the bay\'s water is at 0');
      } else if (entered !== null) clock.advance(1 / 60);
      if (entered !== null) {
        const info = clock.info();
        assert.equal(got.water, info.event ? (info.phase === 'burst' ? 1 : 2) : 0, `call ${t}: the crash's phase`);
        assert.equal(got.cabHidden, info.visible ? 0 : 1, `call ${t}: the cab hidden or drawn`);
        // (in the burst the game counts no tick: main.js's step returns before simTick++)
        if (info.phase === 'burst') assert.equal(got.tick, tickAtEntry);
      }
    }
    // the splash, the cab put back once the burst is over (1.05 s: 63 ticks), turned inland, and the drive on
    assert.deepEqual(seen.map(([, type, what]) => [type, what]), [['water', null], ['sound', 'splash'], ['recover', true]], `route metre ${s}: ${JSON.stringify(seen)}`);
    assert.equal(seen[2][0] - seen[0][0], 63);
    assert.equal(vision.frame().water, 0, 'the crash is over within the drive');
    assert.ok(vision.levelAt(vision.car.x, vision.car.z) === null, 'ashore');
  }
  assert.equal(splashes, 2);
});

test('a drive started again forgets the crash, and the recover button is the same as ever', () => {
  const core = createDriveCore(sliceText, { traffic: false });
  toTheBay(core, 700);
  for (let t = 0; t < 120 && core.frame().water !== 1; t++) core.step({ throttle: 0.6, steer: 0 });
  assert.equal(core.frame().water, 1, 'in the water');
  core.reset();
  assert.deepEqual([core.frame().water, core.frame().cabHidden, core.frame().waterAge], [0, 0, 0]);
  core.step({ throttle: 0.6, steer: 0 });
  assert.equal(core.frame().tick, 1);
});
