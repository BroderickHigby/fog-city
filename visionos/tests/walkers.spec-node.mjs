// The people who walk the side streets' pavements and the Ferry Building's market hall: the web
// game's main.js `neighborhoodWalkers` (promenade/neighborhood-walks.mjs over the side streets' kerb
// stream), which step round the café patios and bike-share docks its page's layers place. The drive
// core walks them with the game's own module over its own kerb stream and the slice's city
// (core/walkers.mjs), and hands on those of the chunks where the slice lays out the game's own walks
// (the people record's `walkers`, export-people.mjs). This file holds them to the game's own on its
// whole city: every one the drive hands on, every field, on every tick of drives along the course and
// off to either side, the patios and docks they step round the page's, and those it leaves out all
// of chunks out where the slice does not hold the city whole.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createDriveCore, alongWays } from '../core/drive-core.mjs';
import { makeSideCurbs, CHUNK_M } from '../core/side-curbs.mjs';
import { createStreetWalkers, walkerChunk, LOCAL_WALKER_IDS } from '../core/walkers.mjs';
import { gameSideCurbs } from './game-side-curbs.mjs';
import { gameLayers } from './game-walkers.mjs';
import { gamePatioPlan, gameBikeShare, marketPeople, walkerReach, mainStreetEdges, FIXTURE_REACH_M } from '../tools/game-walkers.mjs';
import { PEOPLE_FILE } from '../tools/export-people.mjs';
import { createNeighborhoodWalkers, localRoutes } from '../../waterfront/promenade/neighborhood-walks.mjs';
import { createForecourt } from '../../waterfront/street-fixes/forecourt.mjs';
import { stoneTop } from '../../waterfront/streetcar/riders/index.mjs';
import { waterfrontCurbs } from '../../waterfront/world.mjs';
import { meshGroundHeight } from '../../src/sim/world.ts';
import { makeCar } from '../../src/sim/car.ts';
import { sliceText, slice, city } from './traffic-city.mjs';

const recordText = readFileSync(PEOPLE_FILE('embarcadero'), 'utf8');
const committed = JSON.parse(recordText);
const def = slice.drive;
const DT = 1 / 60;
/** Points every 4 m along the drive's ways (the course, then the park ride), as the record's export takes them. */
const line = (core) => alongWays(core.ways, 4).map((p) => [p.x, p.z]);
const boxAway = (points, cx, cz) => {
  let best = Infinity;
  const x0 = cx * CHUNK_M, z0 = cz * CHUNK_M, x1 = x0 + CHUNK_M, z1 = z0 + CHUNK_M;
  for (const [x, z] of points) best = Math.min(best, Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(z0 - z, 0, z - z1)));
  return best;
};
/** A walker as the step left them: every field the view, the footsteps and the crowd read. */
const walkerText = (w) => JSON.stringify([w.id, w.x, w.y, w.z, w.v, w.heading, w.role, w.type, w.mode, w.visible, w.chat, w.tote]);

test('the people record keeps the chunks where the slice lays out the game\'s own walks, what the walkers step round, and who they are', async () => {
  const loaded = await city;
  const core = createDriveCore(sliceText);
  const game = await gameSideCurbs(loaded);
  const record = committed.walkers;
  const points = line(core);
  // (main.js walks up to MAIN_WALKERS more on a main street, `main`: the city's main streets' edges; the core has the record's)
  const main = mainStreetEdges(loaded.roads), ourMain = new Set(record.main);
  assert.equal(record.reach, walkerReach(def.buffer));
  // -- every kept chunk lays out on the slice the game's own walks, to the bit
  let walks = 0;
  for (const key of record.chunks) {
    const [cx, cz] = key.split(',').map(Number);
    const theirs = localRoutes(game.inspectChunk(cx, cz), loaded.world, main), mine = localRoutes(core.sideCurbs.inspectChunk(cx, cz), core.world, ourMain);
    assert.ok(theirs.length > 0, `chunk ${key} has walks`);
    assert.deepStrictEqual(mine, theirs, `the walks of chunk ${key}`);
    for (const w of theirs) assert.equal(walkerChunk(w.id), key);
    walks += theirs.length;
    assert.ok(boxAway(points, cx, cz) <= record.reach);
  }
  assert.equal(walks, record.checked.walks);
  // -- and every chunk with walks the cab passes within 100 m of is kept: within its buffer the slice holds the city whole
  const kept = new Set(record.chunks);
  const xs = points.map((p) => p[0]), zs = points.map((p) => p[1]);
  let near = 0, beside = 0, edge = 0;
  const heldIds = new Set(record.bike.stations.map((st) => st.id));
  const apart = gameBikeShare().stations.filter((st) => !heldIds.has(st.id) && points.some(([x, z]) => Math.hypot(x - st.x, z - st.z) < def.buffer * 0.7 + 270));
  for (let cx = Math.floor((Math.min(...xs) - 100) / CHUNK_M); cx <= Math.floor((Math.max(...xs) + 100) / CHUNK_M); cx++)
    for (let cz = Math.floor((Math.min(...zs) - 100) / CHUNK_M); cz <= Math.floor((Math.max(...zs) + 100) / CHUNK_M); cz++) {
      if (boxAway(points, cx, cz) > 100) continue;
      if (!localRoutes(game.inspectChunk(cx, cz), loaded.world, main).length) continue;
      near++;
      // (unless a walk of it passes a dock the slice cannot place as the page does, or the chunk
      // reaches out past the slice's buffer and its kerbs differ only out there: a chunk is 64 m)
      if (!kept.has(`${cx},${cz}`)) {
        const theirs = game.inspectChunk(cx, cz), walksOf = localRoutes(theirs, loaded.world, main);
        if (walksOf.some((w) => apart.some((st) => w.path.xs.some((x, i) => Math.hypot(x - st.x, w.path.zs[i] - st.z) < FIXTURE_REACH_M.dock)))) { beside++; continue; }
        const text = (g) => JSON.stringify(g), ours = core.sideCurbs.inspectChunk(cx, cz).segments;
        const mine = new Set(ours.map(text)), gameSet = new Set(theirs.segments.map(text));
        const differ = [...ours.filter((g) => !gameSet.has(text(g))), ...theirs.segments.filter((g) => !mine.has(text(g)))];
        const off = (p) => Math.min(...points.map(([x, z]) => Math.hypot(x - p.x, z - p.z)));
        assert.ok(differ.length && differ.every((g) => off(g.a) > def.buffer && off(g.b) > def.buffer),
          `chunk ${cx},${cz} (within 100 m of the ways) is kept, passes a dock the slice does not place, or differs only past the slice's ${def.buffer} m`);
        edge++;
      }
    }
  assert.ok(beside <= record.checked.besideApart, `${beside} chunks within 100 m left out beside a dock`);
  assert.ok(edge <= record.checked.unlike, `${edge} chunks within 100 m whose kerbs differ past the buffer`);
  assert.ok(near > 200 && record.chunks.length > 300 && walks > 500, `${near} chunks with walks within 100 m, ${record.chunks.length} kept, ${walks} walks, ${edge} differing only past the buffer`);
  // -- the patios are the page's own plan's, in its order, those near the course all of them; the docks' stations and lengths the page's
  const plan = JSON.parse(JSON.stringify(await gamePatioPlan(loaded)));
  const keys = plan.map((p) => p.key);
  assert.deepStrictEqual(record.patios, plan.filter((p) => record.patios.some((it) => it.key === p.key)));
  // (all of them within 300 m of the course, where the slice holds the traffic's wide ground, and
  // within 200 m of the park ride, whose slice is its buffer: the nearest left out there is 218 m off)
  const course = alongWays([core.ways[0]], 4).map((p) => [p.x, p.z]);
  for (const p of plan) {
    const d = Math.min(...course.map(([x, z]) => Math.hypot(x - p.x, z - p.z)));
    const dWays = Math.min(...points.map(([x, z]) => Math.hypot(x - p.x, z - p.z)));
    if (d < 300 || dWays < def.buffer + 40) assert.ok(record.patios.some((it) => it.key === p.key), `the patio ${p.key} (${Math.round(d)} m off the course, ${Math.round(dWays)} m off the ways)`);
  }
  assert.equal(record.patios.length + record.checked.patiosApart, plan.length);
  assert.equal(new Set(keys).size, keys.length);
  const bike = gameBikeShare();
  assert.deepStrictEqual(record.bike.lengths, bike.lengths);
  const byId = new Map(bike.stations.map((st) => [st.id, st]));
  for (const st of record.bike.stations) assert.deepStrictEqual(st, byId.get(st.id));
  // (of the stations a cab the drive keeps on can plan, BIKE_PLAN_M round it, those the slice places as the page does; all within
  // 110 m of the course; along the Fort Point ride, whose slice is only its buffer, one 86 m off it at Lincoln Blvd and Hoffman St
  // is left out: it snaps to a cross street whose kerbs run on past the slice, so the slice cannot say it places it as the page does)
  let reachable = 0;
  const rideApart = [];
  for (const st of bike.stations) {
    const d = Math.min(...course.map(([x, z]) => Math.hypot(x - st.x, z - st.z)));
    const dWays = Math.min(...points.map(([x, z]) => Math.hypot(x - st.x, z - st.z)));
    if (dWays < def.buffer * 0.7 + 260) reachable++;
    const held = record.bike.stations.some((it) => it.id === st.id);
    if (d < 110) assert.ok(held, `station ${st.id} (${Math.round(d)} m off the course)`);
    else if (dWays < 110 && !held) rideApart.push(st.id);
  }
  assert.deepEqual(rideApart, ['2009736356508496012'], 'the docks within 110 m of the Fort Point ride that the record leaves out');
  assert.equal(record.bike.stations.length + record.checked.stationsApart, reachable);

  // -- who they are: each walker of a kept chunk, then the market's people, each with a look
  const market = marketPeople(loaded.world);
  assert.equal(market.length, record.checked.market);
  assert.ok(market.length > 50 && market.every((p) => p.id < LOCAL_WALKER_IDS.from));
  const ids = committed.figures.walkers.map((row) => row[0]);
  assert.deepEqual(ids.slice(walks), market.map((p) => p.id));
  assert.equal(new Set(ids).size, ids.length);
  for (const id of ids.slice(0, walks)) assert.ok(kept.has(walkerChunk(id)));
  for (const [id, shape, palette, height, phase] of committed.figures.walkers) {
    assert.ok(shape >= 0 && shape < committed.figures.shapes.length && palette >= 0 && palette < committed.figures.palette.length, `walker ${id}'s look`);
    assert.ok(height > 0.5 && height < 1.5 && Number.isFinite(phase));
  }
});

const heldStations = new Set(committed.walkers.bike.stations.map((st) => st.id));
const heldPatios = new Set(committed.walkers.patios.map((p) => p.key));
/**
 * The page's layers' footprints (bike-share-layer.js, patio-layer.js footprints) of the patios and
 * docks the record keeps: a dock's circles, max(2, ceil(len / 1.4)) + 1 of them, in its place
 * among those placed; a patio's, max(1, ceil(width / 1.2)) + 1, in the plan's order, unless its
 * probes were checked and failed (the layer's stats lists the checked, in the plan's order).
 */
function heldFixtures(bikeShare, patio) {
  const out = [], docks = bikeShare.footprints();
  let k = 0;
  for (const st of bikeShare.placed()) {
    const n = Math.max(2, Math.ceil(st.len / 1.4)) + 1;
    if (heldStations.has(st.id)) out.push(...docks.slice(k, k + n));
    k += n;
  }
  assert.equal(k, docks.length);
  const patios = patio.footprints(), checked = patio.stats().probes;
  let c = 0;
  k = 0;
  for (const p of patio.items()) {
    const probe = checked[c];
    const isChecked = probe && probe.kind === p.kind && probe.x === Math.round(p.x) && probe.z === Math.round(p.z);
    if (isChecked) c++;
    if (isChecked && probe.y === false) continue;
    // (a set with no width, as the Hillstone terrace's tables, gives none: the layer's loop runs to NaN)
    const n = Math.max(1, Math.ceil(p.width / 1.2)) >= 0 ? Math.max(1, Math.ceil(p.width / 1.2)) + 1 : 0;
    if (heldPatios.has(p.key)) out.push(...patios.slice(k, k + n));
    k += n;
  }
  assert.equal(k, patios.length);
  assert.equal(c, checked.length);
  return out;
}

test('along the course and off to either side, every walker the drive hands on is the game\'s own on every tick, and so is what they step round', async () => {
  const loaded = await city;
  const { world, roads, route } = loaded;
  const core = createDriveCore(sliceText);
  const lines = [];
  for (const lateral of [0, -24, 24]) {
    // The game: its walkers over its stream on the whole city, with its page's patios and docks.
    const stream = await gameSideCurbs(loaded);
    const { routeCurbs } = waterfrontCurbs(route, roads, world, route);
    const forecourt = createForecourt(routeCurbs, (x, z) => meshGroundHeight(world, x, z), stoneTop(routeCurbs.segments));
    const { bikeShare, patio } = await gameLayers(loaded, { stream, routeSegments: routeCurbs.segments });
    const fixtures = () => [...bikeShare.footprints(), ...patio.footprints()];
    const theirs = createNeighborhoodWalkers(stream, world, { apronHeight: forecourt.height, fixtures, main: mainStreetEdges(roads) });
    // The drive's: over the slice's own stream and city, the record's patios and docks.
    const sides = makeSideCurbs(slice, core.world, core.route);
    const curbTop = stoneTop(core.curbs.segments);
    const mine = createStreetWalkers(committed.walkers, { stream: sides, world: core.world, routeSegments: core.curbs.segments, apronHeight: core.forecourt.height,
      sidewalk: (x, z) => curbTop(x, z) ?? sides.stoneTop(x, z) });
    let s = def.from, ticks = 0, handed = 0, most = 0, left = 0, leftNearest = Infinity, fixed = 0, market = 0, hidden = 0;
    const p0 = core.route.at(s, lateral);
    let car = makeCar(p0.x, p0.z, p0.heading, 0);
    stream.prime(car);
    sides.prime(car);
    while (s < def.to) {
      const p = core.route.at(s, lateral);
      car = { ...car, x: p.x, z: p.z, heading: p.heading };
      stream.update(car);
      sides.update(car);
      const a = theirs.step(car, car, null, DT), b = mine.step(car, DT);
      const byId = new Map(a.map((w) => [w.id, w]));
      for (const w of b) {
        const g = byId.get(w.id);
        if (!g || walkerText(g) !== walkerText(w)) assert.fail(`walker ${w.id} at tick ${ticks} (${lateral} m off the line): ${g ? walkerText(g) : 'not in the game'} in the game, ${walkerText(w)} on the slice`);
        if (w.id < LOCAL_WALKER_IDS.from) market++;
      }
      if (a.length !== b.length) {
        const held = new Set(b.map((w) => w.id));
        for (const w of a) {
          if (held.has(w.id)) continue;
          assert.ok(!committed.walkers.chunks.includes(walkerChunk(w.id)), `walker ${w.id} (tick ${ticks}) is of a chunk kept, yet left out`);
          left++;
          leftNearest = Math.min(leftNearest, Math.hypot(w.x - car.x, w.z - car.z));
        }
      }
      handed += b.length;
      most = Math.max(most, b.length);
      // (and what stands near a point, for a car the cab shoves: a kept walker's circle as the game's)
      if (ticks % 30 === 0 && b.length) {
        const w = b[ticks % b.length];
        const near = { x: w.x + 1, z: w.z - 1 };
        assert.deepStrictEqual(mine.nearby(near), theirs.nearby(near).filter((o) => mine.held(o.id)));
      }
      // The page's frame: its layers placed with the cab.
      bikeShare.update(car);
      patio.update(car);
      mine.frame(car);
      if (ticks % 15 === 0) {
        const f = mine.fixtures();
        assert.deepStrictEqual(f, heldFixtures(bikeShare, patio), `the patios and docks at tick ${ticks}`);
        fixed = Math.max(fixed, f.length);
        assert.deepStrictEqual(mine.docks.placed(), bikeShare.placed().filter((st) => heldStations.has(st.id)));
      }
      hidden += b.filter((w) => !w.visible).length;
      ticks++;
      s += 14 * DT;
    }
    // (the market's people come in sight at the start, at the Ferry Building; the walkers left out are far out)
    assert.ok(handed > ticks * 15 && most >= 25 && market > 1000, `${lateral} m: ${(handed / ticks).toFixed(1)} walkers handed on a tick, ${most} at most, ${market} market ticks`);
    assert.ok(leftNearest > 75, `the walkers left out are ${Math.round(leftNearest)} m and more from the cab`);
    assert.equal(hidden, 0, 'only those in sight are handed on');
    lines.push(`${lateral} m off: ${ticks} ticks, ${(handed / ticks).toFixed(1)} a tick (${most} at most), ${left} walker-ticks left out (${Math.round(leftNearest)} m and more away), ${fixed} patio and dock circles`);
  }
  console.log(`walkers: every one handed on equal to the game's own, ${lines.join('; ')}`);
});

test('the drive core hands them on with the people: as guests of the crowd, drawn with their looks, and the same again after a reset', async () => {
  const vision = createDriveCore(sliceText, { traffic: true });
  assert.equal(vision.streetWalkers, null, 'none on empty pavements');
  vision.populate(recordText);
  assert.ok(vision.streetWalkers, 'walkers with the people');
  const info = vision.peopleInfo();
  const base = info.count + 997 + committed.figures.transit.length + committed.figures.crosswalk.length;
  assert.equal(info.looks.length, base + committed.figures.walkers.length + committed.figures.fliers.length + committed.figures.visitors.length);
  assert.deepStrictEqual(info.looks.slice(base, base + committed.figures.walkers.length), committed.figures.walkers.map((row) => row.slice(1)));
  const looksById = new Map(committed.figures.walkers.map((row, k) => [row[0], base + k]));
  const run = (ticks) => {
    const out = [];
    let drawn = 0, market = 0;
    for (let tick = 0; tick < ticks; tick++) {
      vision.stepAssist({ gas: 1 });
      vision.takeEvents();
      const residents = vision.residents;
      out.push(residents.map(walkerText).join('|'));
      market = Math.max(market, residents.filter((w) => w.id < LOCAL_WALKER_IDS.from).length);
      if (tick % 20 === 0) {
        const packed = vision.peoplePacked();
        const drawnIndex = new Set();
        for (let k = 0; k < packed.length; k += 8) drawnIndex.add(packed[k]);
        // (each walker in sight within the view's reach is drawn with their own look, as long as the view's caps allow)
        for (const w of residents) if (Math.hypot(w.x - vision.car.x, w.z - vision.car.z) < 40) assert.ok(drawnIndex.has(looksById.get(w.id)), `walker ${w.id} drawn`);
        drawn = Math.max(drawn, residents.filter((w) => drawnIndex.has(looksById.get(w.id))).length);
      }
    }
    return { out, drawn, market };
  };
  const first = run(1800);
  assert.ok(first.drawn >= 10 && first.market >= 5, `${first.drawn} walkers drawn at once, ${first.market} of the market's in sight`);
  vision.reset();
  assert.deepEqual(vision.residents, [], 'a new drive starts with no one stepped');
  assert.deepStrictEqual(run(1800).out, first.out, 'the same drive again');
  // (and empty pavements have none)
  vision.populate(null);
  assert.equal(vision.streetWalkers, null);
  assert.deepEqual(vision.residents, []);
});
