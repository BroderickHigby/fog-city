// The people on the pavements. The web game makes its promenade crowd once, when it loads, from the
// whole city and from parts of its page (waterfront/main.js: the kerbs with the decks and the
// harbour's grade, the roadside), and steps it every tick (promenade/crowd.mjs stepCrowd).
// visionos/tools/export-people.mjs makes that crowd with the game's own code and writes its state
// before the first tick; the drive core puts it back over the slice and steps it with the game's
// own step. This file holds the result to the game: the record is today's export, the state put
// back is the game's person for person, and along a drive every person is where the game's own
// crowd, stepped on the whole city with its page's kerbs, has them on every tick.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createDriveCore, FRAME_FIELDS, WAITS, CORE_VERSION } from '../core/drive-core.mjs';
import { createBridge, MODES } from '../core/bridge.mjs';
import { restorePeople, restoreCrosswalks, crosswalkPlain, encodeGraph, decodeGraph, deckLattice, bandOf, quickContact, KERB_FINE, KERB_TOP_SPLIT, ATTACHED, TRACK_ATTACHED, FRAME_MARGIN_M, PEOPLE_FORMAT, PEOPLE_FORMAT_VERSION } from '../core/people.mjs';
import { CURB_CELL, CURB_HEIGHT } from '../../waterfront/curbs.mjs';
import { PEOPLE_FILE, gamePeople, DECK_CELL_M, PEOPLE_PAST_END_M } from '../tools/export-people.mjs';
import { gameCrowd, gameCrosswalks } from '../tools/game-crowd.mjs';
import { crowdDigest, stepCrowd, SIM_RADIUS, DT } from '../../waterfront/promenade/crowd.mjs';
import { AREAS, makeFrame, framePoint } from '../../waterfront/promenade/places.mjs';
import { pedestrianSpeedLimit } from '../../waterfront/promenade/crosswalks.mjs';
import { namedParked, parkedIds } from './parked-events.mjs';
import { sliceText, slice, city, wholeCity, snap } from './traffic-city.mjs';
import { gameWalkers } from './game-walkers.mjs';

const def = slice.drive;
const recordText = readFileSync(PEOPLE_FILE('embarcadero'), 'utf8');
const committed = JSON.parse(recordText);
/** Today's export, with the game's crowd it is made from (made once for the file). */
const today = city.then((loaded) => gamePeople('embarcadero', loaded));

/** A person's every field, as plain data a comparison can hold (a tick's whole state of them). */
const plain = (people) => people.map((w) => ({ ...w }));
/** A frame's columns as arrays. */
const columns = (f) => ({ n: f.n, s0: f.s0, s1: f.s1, side: f.side, cx: [...f.cx], cz: [...f.cz], nx: [...f.nx], nz: [...f.nz], hw: [...f.hw] });
/** A track less what it holds by reference. */
const bare = (track) => Object.fromEntries(Object.entries(track).filter(([k]) => !TRACK_ATTACHED.includes(k)));

test('the committed people are the game\'s crowd today (node visionos/tools/export-people.mjs)', async () => {
  const { record, game } = await today;
  assert.equal(committed.peopleVersion, record.peopleVersion, 'visionos/FogCityVision/Resources/embarcadero.people.json is stale: run node visionos/tools/export-people.mjs');
  assert.equal(committed.format, PEOPLE_FORMAT);
  assert.equal(committed.formatVersion, PEOPLE_FORMAT_VERSION);
  assert.equal(committed.slice, slice.sliceId);
  assert.equal(committed.dt, DT);
  assert.equal(committed.simRadius, SIM_RADIUS);
  // (the game's whole crowd: every stretch of its promenade, at the game's own density)
  assert.equal(committed.count, game.state.people.length);
  assert.equal(committed.tracks, game.state.tracks.length);
  assert.deepEqual(committed.source.made.areas, AREAS.map((a) => a.id));
  assert.equal(committed.source.made.density, 1);
  // (today's busier streets, PR 373: more people and groups)
  assert.ok(committed.count > 1200 && committed.count < 2200, `${committed.count} people`);
  assert.equal(committed.digest, crowdDigest(game.state));
  // (people are kept as far past the drive's end as the game steps them from a cab that can go there)
  assert.equal(committed.reach.to, def.to + PEOPLE_PAST_END_M);
  assert.ok(PEOPLE_PAST_END_M > SIM_RADIUS * Math.SQRT2 + 20);
  assert.equal(committed.decks.cell, DECK_CELL_M);
});

test('a state as written is the state read back: what JSON loses is kept, and one thing held twice is one thing again', () => {
  const shared = { n: 1 }, attached = () => 7;
  const state = { a: -0, b: undefined, c: NaN, d: Infinity, e: -Infinity, f: [shared, { again: shared }, null, 'text', true, 0, 1e-320], held: attached, deep: { list: [[1, 2], [3]] } };
  const doc = JSON.parse(JSON.stringify(encodeGraph(state, (v) => (v === attached ? { $attach: 'held' } : undefined))));
  const back = decodeGraph(doc, (name, argument) => (name === '$attach' && argument === 'held' ? attached : null));
  assert.deepStrictEqual(Object.keys(back), Object.keys(state));
  assert.ok(Object.is(back.a, -0) && 'b' in back && back.b === undefined && Number.isNaN(back.c) && back.d === Infinity && back.e === -Infinity);
  assert.equal(back.f[0], back.f[1].again, 'one object again');
  assert.deepStrictEqual(back.f[0], shared);
  assert.equal(back.held, attached);
  assert.deepStrictEqual(back.deep, state.deep);
  assert.deepStrictEqual(back.f.slice(2), state.f.slice(2));
  // (what is not plain data stops the export, with where it is)
  assert.throws(() => encodeGraph({ at: { time: new Date(0) } }), /not plain data at state\.at\.time/);
  assert.throws(() => encodeGraph({ fn() {} }), /not plain data at state\.fn/);
  assert.throws(() => encodeGraph({ $v: 1 }), /begins with \$/);
  // -- a deck's lattice: the nearest point's top, null off it
  const deck = deckLattice({ cell: 0.5, rows: [[4, 10, 3.25, 2, 3.5, 1], [4, 20, 1, 1], [-2, -3, 2, 3]] });
  assert.equal(deck(5, 2), 3.25);
  assert.equal(deck(5.7, 2.2), 3.25);
  assert.equal(deck(6, 1.8), 3.5);
  assert.equal(deck(6.5, 2), null);
  assert.equal(deck(10, 2), 1);
  assert.equal(deck(4.7, 2), null);
  assert.equal(deck(-1.5, -1), 2);
  assert.equal(deck(-0.6, -1.2), 2);
  assert.equal(deck(0, -1), null);
  assert.equal(deck(5, 3), null);
  // -- a plaza's band by the metre, held at its ends
  const band = bandOf({ plaza: { from: 30, table: [[1, 2], [3, 4], [5, 6]] } });
  assert.deepEqual([band(12), band(30.4), band(30.6), band(31.49), band(32), band(90)], [[1, 2], [1, 2], [3, 4], [3, 4], [5, 6], [5, 6]]);
  assert.deepEqual(bandOf({ strip: [0.4, 2] })(1234), [0.4, 2]);
});

test('the kerbs answered from small cells, and from pieces wholly on a strip\'s top, are the kerbs: the game\'s own number at every point asked', () => {
  const { curbs } = createDriveCore(sliceText);
  const quick = quickContact(curbs.segments);
  let asked = 0, raised = 0;
  const same = (x, z) => {
    const want = curbs.contact(x, z), got = quick(x, z);
    asked++;
    if (want > 0) raised++;
    if (got !== want) assert.fail(`at ${x}, ${z}: ${got} from the small cells, ${want} from the kerbs`);
  };
  // round every strip: across its two faces' bevels and past them, along its ends' slack and past it
  for (const seg of curbs.segments) {
    const { a, b, dx, dz, width } = seg;
    for (const along of [-0.03, -0.012, -0.0119, 0, 0.31, 0.5, 1, 1.0119, 1.012, 1.03]) {
      const nx = a.nx + (b.nx - a.nx) * along, nz = a.nz + (b.nz - a.nz) * along;
      for (const across of [-0.3, -0.12, -0.119, -0.06, 0, 0.11, width / 2, width, width + 0.06, width + 0.119, width + 0.12, width + 0.3]) {
        same(a.x + dx * along + nx * across, a.z + dz * along + nz * across);
      }
    }
  }
  // either side of the cells' own lines, the small ones and the kerbs' 16 m ones, by every strip
  const fine = CURB_CELL / KERB_FINE;
  for (const seg of curbs.segments) {
    const mx = (seg.a.x + seg.b.x) / 2 + seg.a.nx * seg.width / 2, mz = (seg.a.z + seg.b.z) / 2 + seg.a.nz * seg.width / 2;
    for (const size of [fine, CURB_CELL]) for (const k of [0, 1]) for (const eps of [-1e-9, 0, 1e-9]) {
      same((Math.floor(mx / size) + k) * size + eps, mz);
      same(mx, (Math.floor(mz / size) + k) * size + eps);
      same((Math.floor(mx / size) + k) * size + eps, (Math.floor(mz / size) + k) * size + eps);
    }
  }
  // on a 5 cm lattice over the small cells round every tenth strip, where a piece wholly on a
  // strip's top answers CURB_HEIGHT without reading the strips; and either side of every piece's lines
  const piece = fine / KERB_TOP_SPLIT, done = new Set();
  let lattice = 0, onTop = 0;
  for (let n = 0; n < curbs.segments.length; n += 10) {
    const seg = curbs.segments[n];
    const cx = Math.floor((seg.a.x + seg.b.x) / 2 / fine), cz = Math.floor((seg.a.z + seg.b.z) / 2 / fine);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      if (done.has(`${cx + i},${cz + j}`)) continue;
      done.add(`${cx + i},${cz + j}`);
      for (let x = (cx + i) * fine + 0.013; x < (cx + i + 1) * fine; x += 0.05) for (let z = (cz + j) * fine + 0.021; z < (cz + j + 1) * fine; z += 0.05) {
        same(x, z);
        lattice++;
        if (curbs.contact(x, z) === CURB_HEIGHT) onTop++;
      }
      for (let k = 0; k <= KERB_TOP_SPLIT; k++) for (const eps of [-1e-9, 0, 1e-9]) for (let t = 0.1; t < fine; t += 0.4) {
        same((cx + i) * fine + k * piece + eps, (cz + j) * fine + t);
        same((cx + i) * fine + t, (cz + j) * fine + k * piece + eps);
      }
    }
  }
  assert.ok(quick.tops > 10000 && onTop > lattice / 8, `${quick.tops} pieces on a strip's top; ${onTop} of ${lattice} lattice points on one`);
  // and where no strip is, nor any number: the kerbs' own cells answer 0
  for (const [x, z] of [[NaN, 0], [0, NaN], [Infinity, -1200], [-Infinity, 0], [1e12, -1e12], [-0, -0], [-1e-20, -1e-20], [-1e-300, 3]]) {
    assert.ok(Object.is(quick(x, z), curbs.contact(x, z)), `at ${x}, ${z}`);
  }
  // and anywhere within a few metres of a strip
  let seed = 20261216;
  const random = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  for (let n = 0; n < 400000; n++) {
    const seg = curbs.segments[Math.floor(random() * curbs.segments.length)];
    same(seg.a.x + (random() - 0.5) * 24, seg.a.z + (random() - 0.5) * 24);
  }
  assert.ok(raised > asked / 5, `${raised} of ${asked} points on a kerb`);
  console.log(`  ${curbs.segments.length} kerb strips in ${quick.cells} cells of ${fine} m: ${asked} points asked, ${raised} of them on a kerb, every answer the kerbs' own`);
});

test('put back over the slice, the crowd is the game\'s as it stood when the game loaded, person for person', async () => {
  const { game, traffic } = await today;
  const theirs = game.state;
  const vision = createDriveCore(sliceText, { traffic: true });
  assert.equal(vision.crowd, null, 'empty pavements until populate()');
  assert.equal(vision.info().people, 0);
  assert.deepEqual(vision.populate(recordText), { people: committed.count, tracks: committed.tracks });
  assert.equal(vision.info().people, committed.count);
  assert.equal(vision.info().coreVersion, CORE_VERSION);
  const mine = vision.crowd;
  assert.equal(crowdDigest(mine), committed.digest);
  // -- every person, every field (-0 and a missing field told from 0 and undefined)
  assert.deepStrictEqual(plain(mine.people), plain(theirs.people));
  // -- every pavement: its runs, its obstacles and stalls, and its frame and band made here from the slice's own route
  assert.equal(mine.tracks.length, theirs.tracks.length);
  const p = {}, q = {};
  theirs.tracks.forEach((track, i) => {
    const own = mine.tracks[i];
    assert.deepStrictEqual(bare(own), bare(track), `track ${i} (${track.area} ${track.kind})`);
    assert.deepStrictEqual(columns(own.frame), columns(track.frame), `the frame of track ${i}`);
    for (let s = track.frame.s0 - 3; s <= track.frame.s1 + 3; s += 0.25) {
      assert.deepStrictEqual(own.band(s), track.band(s), `the band of track ${i} at ${s}`);
      framePoint(track.frame, s, 1, p); framePoint(own.frame, s, 1, q);
      assert.ok(p.x === q.x && p.z === q.z);
    }
  });
  // (a stretch's strip and its plaza walk one frame, as the game's do; a plaza's stalls are the crowd's own)
  theirs.tracks.forEach((a, i) => theirs.tracks.forEach((b, j) => assert.equal(mine.tracks[i].frame === mine.tracks[j].frame, a.frame === b.frame)));
  const plaza = mine.tracks.find((t) => t.tents?.length);
  assert.ok(plaza && plaza.tents.every((tent) => mine.tents.includes(tent)), 'the market\'s stalls are held once');
  // -- the rest of the state, and what it holds by reference: the drive's own
  for (const key of Object.keys(theirs)) {
    if (ATTACHED.includes(key) || key === 'people' || key === 'tracks') continue;
    assert.deepStrictEqual(mine[key], theirs[key], key);
  }
  assert.deepStrictEqual(Object.keys(mine), Object.keys(theirs));
  assert.equal(mine.route, vision.route);
  assert.equal(mine.traffic, vision.traffic.vehicles);
  assert.equal(theirs.traffic, traffic.vehicles);
  // -- where each stands: the same height under everyone the drive can come within sight of, and
  // the same kerb under the feet the step asks about
  let seen = 0;
  for (const w of theirs.people) {
    if (vision.route.nearest(w.x, w.z).s > committed.reach.to) continue;
    seen++;
    assert.ok(Math.abs(mine.surface(w.x, w.z, w.base) - theirs.surface(w.x, w.z, w.base)) < 1e-9, `person ${w.id} stands at the game's height`);
    assert.equal(mine.curbs.contact(w.x, w.z), theirs.curbs.contact(w.x, w.z), `the kerb under person ${w.id}`);
  }
  assert.ok(seen > 400, `${seen} people within reach of the drive`);
  // -- the buildings a walker out past the slice's own can meet are the city's
  const { world } = await city;
  const extra = committed.buildings.flatMap((entry) => entry.buildings);
  for (const b of extra) {
    const [x, z] = b.footprint[0];
    assert.ok(mine.world.tiles.some((t) => t.buildings.some((it) => it.id === b.id)), `building ${b.id} stands in the crowd's world`);
    assert.ok(!vision.world.tiles.some((t) => t.buildings.some((it) => it.id === b.id)), 'and not in the car\'s: the slice is as it was');
    assert.ok(world.tiles.some((t) => t.buildings.some((it) => it.id === b.id && it.footprint[0][0] === x && it.footprint[0][1] === z)));
  }
  // -- a record of another drive or another format is refused
  assert.throws(() => vision.populate({ ...committed, slice: 'elsewhere' }), /the people are those of elsewhere/);
  assert.throws(() => vision.populate({ ...committed, formatVersion: 99 }), /people format 99/);
  assert.throws(() => vision.populate({ ...committed, route: { length: 5000 } }), /another route/);
  assert.throws(() => restorePeople('{}', { slice, world: vision.world, route: vision.route, curbs: vision.curbs }), /not a Fog City vision people record/);
  // (and null empties the pavements again)
  assert.deepEqual(vision.populate(null), { people: 0, tracks: 0 });
  assert.equal(vision.crowd, null);
});

test('a body knocked over lies on the asphalt where the game\'s does: the slice\'s driving surface tells a carriageway as the whole city\'s wherever a person can be', async () => {
  const { game } = await today;
  const vision = createDriveCore(sliceText, { traffic: true });
  vision.populate(recordText);
  const mine = vision.crowd.onRoad, theirs = game.state.onRoad;
  assert.equal(typeof mine, 'function', 'the drive gives the crowd its own driving surface\'s onRoad');
  assert.equal(typeof theirs, 'function', 'main.js gives the crowd its driving surface\'s onRoad');
  // (each pavement's band and 3 m either side of it, every half metre: where a person walks and falls)
  const p = {};
  let points = 0, road = 0;
  for (const track of game.state.tracks) for (const [a, b] of track.runs) for (let s = a; s <= b; s += 0.5) {
    const band = track.band(s);
    for (let u = band[0] - 3; u <= band[1] + 3; u += 0.5) {
      framePoint(track.frame, s, u, p);
      const on = theirs(p.x, p.z);
      if (mine(p.x, p.z) !== on) assert.fail(`at (${p.x.toFixed(2)}, ${p.z.toFixed(2)}) by the ${track.area} pavement the slice says ${!on ? 'road' : 'off the road'}`);
      points++; if (on) road++;
    }
  }
  console.log(`onRoad: ${points} points by the pavements, ${road} on a carriageway`);
  assert.ok(points > 1e5 && road > 1000, 'the pavements and the road beside them');
});

test('a body knocked over lies on the kerb stone and the paving behind it where the game\'s does: the drive\'s sidewalks\' backs are the page\'s wherever a person can be (since Dec 30, #894)', async () => {
  const { game } = await today;
  const vision = createDriveCore(sliceText, { traffic: true });
  vision.populate(recordText);
  const mine = vision.crowd.stoneTop, theirs = game.state.stoneTop;
  assert.equal(typeof mine, 'function', 'the drive gives the crowd the side streets\' stone and the sidewalks\' backs');
  assert.equal(typeof theirs, 'function', 'main.js\'s curbs give the crowd their stream\'s stone and roadside.js\'s backTop');
  // (since CORE_VERSION 87 the drive parts its crowd as main.js does, keepApart's partShift: the record's state carries
  // crowd.mjs's nudge, core/people.mjs crowdNudge, which moves each walker as the game's own nudge moves the same one)
  const fresh = game.make(), pushes = [[0.03, 0], [0, -0.02], [-0.07, 0.05]];
  let nudged = 0;
  vision.crowd.people.forEach((w, i) => {
    const [dx, dz] = pushes[i % 3], moved = vision.crowd.nudge(w, dx, dz);
    assert.equal(moved, fresh.nudge(fresh.people[i], dx, dz), `person ${w.id} nudged or left as the game's`);
    if (moved) nudged++;
  });
  assert.deepStrictEqual(plain(vision.crowd.people), plain(fresh.people), 'everyone nudged as the game nudges them');
  assert.ok(nudged > vision.crowd.people.length / 2, `walkers along their lanes (${nudged})`);
  // (each pavement's band and 3 m either side of it, every half metre, as above: the paving behind the route's strips
  // all along, and the side streets' stone and backs round the start, where the stream has its chunks on both)
  const p = {};
  let points = 0, paved = 0, worst = 0, where = null;
  for (const track of game.state.tracks) for (const [a, b] of track.runs) for (let s = a; s <= b; s += 0.5) {
    const band = track.band(s);
    for (let u = band[0] - 3; u <= band[1] + 3; u += 0.5) {
      framePoint(track.frame, s, u, p);
      const want = theirs(p.x, p.z), got = mine(p.x, p.z);
      if ((want === null) !== (got === null)) assert.fail(`at (${p.x.toFixed(2)}, ${p.z.toFixed(2)}) by the ${track.area} pavement the game has ${want === null ? 'no paving' : 'paving at ' + want.toFixed(3)}, the drive ${got === null ? 'none' : got.toFixed(3)}`);
      if (want !== null) { paved++; const d = Math.abs(want - got); if (d > worst) { worst = d; where = `(${p.x.toFixed(1)}, ${p.z.toFixed(1)}) ${track.area}`; } }
      points++;
    }
  }
  console.log(`stoneTop: ${points} points by the pavements, ${paved} paved behind a strip or on a side street's stone; worst ${worst.toExponential(2)} m ${where ?? ''}`);
  assert.ok(paved > 1000, 'the paving behind the strips');
  assert.equal(worst, 0);
});

test('along the assisted drive, the whole course: everyone is where the game\'s own crowd has them on every tick, and the cab and the traffic among them drive as on the whole city', async () => {
  const loaded = await city, context = await wholeCity();
  // The game's own crowd, on its whole city and its page's kerbs, watching the reference drive's
  // traffic; its side-street kerbs streamed in round the cab as main.js streams them.
  const game = await gameCrowd(loaded, { traffic: context.traffic.vehicles });
  // (and the game's people at the crosswalks, made on the whole city once its city has loaded, on its own signals)
  const gameCrossings = await gameCrosswalks(loaded, game);
  const reference = createDriveCore(sliceText, {
    traffic: true,
    // (and the game's walkers of the side streets and the market, over the core's own stream on the whole city)
    context: { ...context, people: { fresh: () => game.make(), before: (car) => game.curbs.stream.update(car), crosswalks: () => gameCrossings,
      walkers: await gameWalkers(loaded, { stream: context.sideCurbs, routeSegments: context.curbs.segments }) } },
  });
  const vision = createDriveCore(sliceText, { traffic: true });
  vision.populate(recordText);
  const kept = parkedIds(vision), nameTheirs = namedParked(reference, kept), nameMine = namedParked(vision, kept);
  const LIMIT = 60 * 720;
  const see = (core, frame, events) => JSON.stringify([FRAME_FIELDS.map((k) => frame[k]), events, core.traffic.vehicles.map(snap), core.waiting()]);
  let ticks = LIMIT, crossingTicks = 0, most = 0, stepped = 0, slowed = 0, hits = 0, heights = 0, off = 0, offMost = 0, waits = new Map(), atCrosswalks = 0;
  assert.ok(vision.crossings && reference.crossings === gameCrossings, 'the people at the crosswalks, on each');
  for (let tick = 0; tick < LIMIT; tick++) {
    const a = reference.stepAssist({ gas: 1 }), b = vision.stepAssist({ gas: 1 });
    const ea = nameTheirs(reference.takeEvents()), eb = nameMine(vision.takeEvents());
    if (see(vision, b, eb) !== see(reference, a, ea)) assert.fail(`the slice's drive leaves the whole city's at tick ${tick}`);
    const theirs = reference.crowd, mine = vision.crowd;
    if (crowdDigest(mine) !== crowdDigest(theirs)) assert.fail(`the crowd leaves the game's at tick ${tick}`);
    assert.deepEqual(mine.crossing.map((w) => w.id), theirs.crossing.map((w) => w.id), `who is crossing at tick ${tick}`);
    assert.deepEqual(vision.crossings.crossing.map((w) => w.id), gameCrossings.crossing.map((w) => w.id), `who is crossing at a crosswalk at tick ${tick}`);
    if (vision.crossings.crossing.length) atCrosswalks++;
    if (tick % 120 === 0) {
      assert.deepStrictEqual(plain(mine.people), plain(theirs.people), `everyone at tick ${tick}`);
      assert.deepStrictEqual(crosswalkPlain(vision.crossings), crosswalkPlain(gameCrossings), `everyone at the crosswalks at tick ${tick}`);
    }
    // -- what the drive among people is
    for (const e of eb) if (e.type === 'hit') hits++;
    if (mine.crossing.length) crossingTicks++;
    most = Math.max(most, mine.crossing.length);
    const kind = vision.waiting().kind;
    if (kind) waits.set(kind, (waits.get(kind) ?? 0) + 1);
    // (the pace the cab may keep for the people crossing in its way: main.js pedestrianLimit)
    if (pedestrianSpeedLimit(vision.car, mine.crossing, 17) < 17) slowed++;
    if (tick % 30 === 0) {
      const car = vision.car;
      for (let i = 0; i < mine.people.length; i++) {
        const w = mine.people[i];
        if (Math.abs(w.x - car.x) >= SIM_RADIUS || Math.abs(w.z - car.z) >= SIM_RADIUS) continue;
        stepped++;
        // (as the game draws them: within 175 m, promenade/view.js FAR_M)
        if (Math.abs(w.x - car.x) > 175 || Math.abs(w.z - car.z) > 175) continue;
        heights++;
        const d = Math.abs(mine.surface(w.x, w.z, w.base) - theirs.surface(w.x, w.z, w.base));
        if (d > 1e-6) { off++; offMost = Math.max(offMost, d); }
      }
    }
    if (b.finished && Math.abs(b.speed) < 0.02 && b.routeS > def.finish + 3) { ticks = tick + 1; break; }
  }
  assert.ok(ticks < LIMIT, 'the drive reached its stop');
  assert.deepStrictEqual(plain(vision.crowd.people), plain(reference.crowd.people), 'everyone at the end');
  assert.deepStrictEqual(crosswalkPlain(vision.crossings), crosswalkPlain(gameCrossings), 'everyone at the crosswalks at the end');
  // (the people at the crosswalks of Beach St, Bay St and Marina Blvd cross on the walk as the cab comes by)
  const across = vision.crossings.people.reduce((n, w) => n + w.completed, 0);
  assert.ok(atCrosswalks > 600 && across > 10, `someone crossing at a crosswalk on ${atCrosswalks} ticks, ${across} crossings made`);
  assert.equal(vision.crowd.tick, ticks, 'the crowd stepped once a tick');
  assert.equal(hits, 0, 'the cab struck nothing');
  // (people do cross the side streets' mouths along the course, and the cab's pace gives way to them)
  assert.ok(crossingTicks > ticks / 4 && most >= 5, `someone crossing on ${crossingTicks} ticks, ${most} at once`);
  assert.ok(slowed > 60, `the cab held its pace for someone crossing on ${slowed} ticks`);
  // (a standing height is the page's but for a step or two at a deck's very edge, where the record's
  // eighth-metre lattice and the page's own deck differ)
  assert.ok(off <= heights / 20000 && offMost < 0.4, `${off} of ${heights} standing heights differ, by ${offMost.toFixed(2)} m at most`);
  console.log(`people: ${ticks} ticks (${Math.floor(ticks / 3600)}:${String(Math.round(ticks / 60) % 60).padStart(2, '0')}) with all ${vision.crowd.people.length} people equal to the game's own crowd on every tick; ${(stepped / Math.ceil(ticks / 30)).toFixed(0)} stepped a tick on average; someone crossing on ${crossingTicks} ticks (${most} at most), the cab's pace held for them on ${slowed}; at the crosswalks ${vision.crossings.people.length} people all as the game's, crossing on ${atCrosswalks} ticks; waits ${JSON.stringify([...waits])}; standing heights ${off} of ${heights} off (${offMost.toFixed(2)} m at most)`);
});

test('a new drive stands everyone where they stood, the same drive is the same again, and a step writes nothing a new drive shares', async () => {
  const vision = createDriveCore(sliceText, { traffic: true });
  vision.populate(recordText);
  const start = plain(vision.crowd.people), frames = vision.crowd.tracks.map((t) => columns(t.frame));
  const run = () => {
    const out = [];
    for (let tick = 0; tick < 1500; tick++) {
      const f = vision.stepAssist({ gas: 1 });
      vision.takeEvents();
      out.push(f.x, f.z, f.speed, crowdDigest(vision.crowd));
    }
    return out;
  };
  const first = run();
  const moved = vision.crowd.people.filter((w, i) => w.x !== start[i].x || w.z !== start[i].z).length;
  assert.ok(moved > 60, `${moved} people moved in 25 s`);
  const was = vision.crowd;
  vision.reset();
  assert.notEqual(vision.crowd, was, 'a new state');
  assert.equal(vision.crowd.tick, 0);
  assert.deepStrictEqual(plain(vision.crowd.people), start, 'everyone where they stood');
  assert.equal(crowdDigest(vision.crowd), committed.digest);
  assert.deepStrictEqual(run(), first, 'the same drive again');
  // (the frames a new state shares with the last are as the game made them)
  vision.crowd.tracks.forEach((t, i) => {
    assert.deepStrictEqual(columns(t.frame), frames[i]);
    const area = AREAS.find((a) => a.id === t.area);
    assert.deepStrictEqual(columns(t.frame), columns(makeFrame(vision.route, area.s[0] - FRAME_MARGIN_M, area.s[1] + FRAME_MARGIN_M, t.side)));
  });
  // -- a race starts with everyone at their places too, and steps them
  vision.startRace({ rivals: 3, seed: 1 });
  assert.deepStrictEqual(plain(vision.crowd.people), start);
  for (let tick = 0; tick < 600; tick++) { vision.stepRaceDriver({ boost: true }); vision.takeEvents(); }
  assert.equal(vision.crowd.tick, 600);
  assert.notEqual(crowdDigest(vision.crowd), committed.digest);
});

test('the guided cab stands for someone crossing in its way and says so; the traffic stands for them too; a drive without people is as it was', async () => {
  const vision = createDriveCore(sliceText, { traffic: true });
  vision.populate(recordText);
  const route = vision.route;
  // (under way on the Embarcadero, then someone stands in the cab's lane 30 m on: put among those
  // crossing before each tick, as the crowd's own step leaves its list for the next)
  for (let tick = 0; tick < 600; tick++) { vision.stepAssist({ gas: 1 }); vision.takeEvents(); }
  const from = vision.frame();
  assert.ok(from.speed > 8, `under way at ${from.speed.toFixed(1)} m/s`);
  const spot = route.at(from.routeS + 30, from.routeD);
  const someone = { id: -1, x: spot.x, z: spot.z, heading: spot.heading + Math.PI / 2, v: 0, pref: 1.3, mode: 'cross' };
  let stood = null, nearest = Infinity;
  for (let tick = 0; tick < 600; tick++) {
    vision.crowd.crossing = [...vision.crowd.crossing, someone];
    const f = vision.stepAssist({ gas: 1 });
    vision.takeEvents();
    nearest = Math.min(nearest, Math.hypot(f.x - someone.x, f.z - someone.z));
    if (!stood && f.waiting === WAITS.crosswalk) stood = { tick, frame: f };
    if (stood) {
      assert.equal(f.waiting, WAITS.crosswalk, `still standing at tick ${tick}`);
      assert.equal(vision.waiting().kind, 'crosswalk');
      assert.ok(Math.abs(f.speed) < 1);
    }
  }
  assert.ok(stood, 'the cab stood for them');
  // (crosswalks.mjs pedestrianSpeedLimit: the cab stops 2.1 m short of them, nose first)
  assert.ok(nearest > 2.36 + 1.2 && nearest < 2.36 + 2.1 + 1.5, `the cab stopped ${nearest.toFixed(2)} m from them`);
  assert.equal(vision.frame().hits, from.hits, 'and touched nothing');
  // -- they are gone: the cab drives on
  let moving = null;
  for (let tick = 0; tick < 300 && !moving; tick++) { const f = vision.stepAssist({ gas: 1 }); vision.takeEvents(); if (f.speed > 4 && f.waiting === 0) moving = f; }
  assert.ok(moving && moving.routeS > stood.frame.routeS + 2, 'and drives on once they have crossed');
  // -- by hand the player is not stopped for anyone, and nothing is said
  vision.reset();
  for (let tick = 0; tick < 200; tick++) {
    vision.crowd.crossing = [...vision.crowd.crossing, { ...someone, ...route.at(vision.frame().routeS + 12, vision.frame().routeD) }];
    const f = vision.step({ throttle: 1 });
    vision.takeEvents();
    assert.equal(f.waiting, 0);
  }
  assert.ok(vision.frame().speed > 8);
  // -- the traffic: a car under way stands for someone in its lane, as traffic.mjs has it wait for people
  vision.reset();
  let car = null;
  for (let tick = 0; tick < 1200 && !car; tick++) {
    vision.stepAssist({ gas: 0 });
    vision.takeEvents();
    car = vision.traffic.vehicles.find((v) => v.active && !v.gone && v.state.speed > 6 && !v.wait) ?? null;
  }
  assert.ok(car, 'a traffic car under way');
  const c = car.state, ahead = { id: -2, x: c.x + Math.sin(c.heading) * 22, z: c.z - Math.cos(c.heading) * 22, heading: c.heading + Math.PI / 2, v: 0, pref: 1.3, mode: 'cross' };
  let waited = 0, close = Infinity;
  for (let tick = 0; tick < 360; tick++) {
    vision.crowd.crossing = [...vision.crowd.crossing, ahead];
    vision.stepAssist({ gas: 0 });
    vision.takeEvents();
    close = Math.min(close, Math.hypot(car.state.x - ahead.x, car.state.z - ahead.z));
    if (car.wait === 'people') { waited++; assert.ok(Math.abs(car.state.speed) < 2.5, `waiting at ${car.state.speed.toFixed(1)} m/s`); }
  }
  assert.ok(waited > 60, `the car waited for them for ${waited} ticks`);
  assert.ok(close > car.model.lengthM / 2 + 1, `and stopped ${close.toFixed(1)} m from them`);
  // -- the bridge: the people by their record's text; none, and the drive is the one it was
  const hand = createBridge(sliceText, { traffic: true }), quiet = createBridge(sliceText, { traffic: true });
  assert.equal(JSON.parse(hand.info()).people, 0);
  assert.equal(hand.populate(recordText), committed.count);
  assert.equal(JSON.parse(hand.info()).people, committed.count);
  assert.equal(hand.populate(''), 0);
  assert.equal(hand.core.crowd, null);
  for (let tick = 0; tick < 900; tick++) assert.deepEqual(hand.tick(MODES.assist, 0, 1, 0, 0, 0), quiet.tick(MODES.assist, 0, 1, 0, 0, 0), `tick ${tick}`);
  assert.throws(() => hand.populate('{"format":"other"}'), /not a Fog City vision people record/);
});

test('the pavements can be kept empty beside a race, and the race is the same race; a free drive after it has its people again', () => {
  // (the web game walks its people beside its race. A race tick with them costs twice one without
  // where JavaScript has no JIT, so the app may leave them out of the race: DriveCore.populate(people:inRace:))
  const walks = createBridge(sliceText, { traffic: true }), empty = createBridge(sliceText, { traffic: true });
  assert.equal(walks.populate(recordText), committed.count);
  assert.equal(empty.populate(recordText, false), committed.count);
  const start = walks.peopleDigest();
  assert.equal(empty.peopleDigest(), start, 'the free drive has its people either way');
  walks.startRace(3, 7);
  empty.startRace(3, 7);
  assert.equal(walks.peopleDigest(), start);
  assert.equal(empty.core.crowd, null);
  assert.equal(empty.peopleDigest(), 0);
  assert.deepEqual(empty.peoplePoses(), []);
  assert.equal(JSON.parse(empty.info()).people, 0);
  // (how the people look is still told: the app's figures are made once, whichever drive comes first)
  assert.equal(JSON.parse(empty.people()).count, committed.count);
  for (let tick = 0; tick < 2400; tick++) {
    assert.deepEqual(empty.tick(MODES.driver, 1), walks.tick(MODES.driver, 1), `tick ${tick}`);
    if (tick % 300 === 0) assert.deepEqual(empty.rivals(1), walks.rivals(1), `tick ${tick}: the rivals`);
    empty.events(); walks.events();
  }
  assert.notEqual(walks.peopleDigest(), start, 'the people walked on beside the race');
  assert.equal(empty.core.crowd, null);
  // -- the race left for a free drive: everyone where they stood
  empty.reset();
  walks.reset();
  assert.equal(empty.peopleDigest(), start);
  assert.deepEqual(empty.peoplePoses(), walks.peoplePoses());
  // -- and handed over again as the game has them, they walk beside the next race
  empty.populate(recordText);
  empty.startRace(3, 7);
  assert.equal(empty.peopleDigest(), start);
});
