// The riders' requests on the headset (waterfront/fare-requests: the scenic way, to be there early, don't spill, quiet,
// a little air, a drift): core/request-session.mjs runs the game's own rules, sights and record under
// fare-requests/index.js's glue. Here the game's own attachFareRequests (tools/game-requests.mjs) runs beside it on the
// same fares, the same frames, the same fare run and the same bus, and every frame the request aboard, the card, the
// record, the tips, the `request` events and the notes are alike: on made-up rides that ask for every kind and end every
// way, and on a ride driven by hand in the drive.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createRequestSession, createRequestCard, REQUESTS, REQUEST_TONES } from '../core/request-session.mjs';
import { createDriveCore, FRAME_FIELDS } from '../core/drive-core.mjs';
import { createBridge } from '../core/bridge.mjs';
import { createGameEvents } from '../../waterfront/game-events.mjs';
import { KINDS, TUNE } from '../../waterfront/fare-requests/rules.mjs';
import { STORAGE_KEY } from '../../waterfront/fare-requests/record.mjs';
import { TONES } from '../../waterfront/loops/ui.js';
import { gameRequests } from '../tools/game-requests.mjs';
import { BUNDLE_FILE } from '../tools/build-core.mjs';
import { PEOPLE_FILE } from '../tools/export-people.mjs';
import { tourInput } from '../../waterfront/journey.mjs';

const read = (path) => readFileSync(new URL('../../' + path, import.meta.url), 'utf8');
const sliceText = readFileSync(new URL('../FogCityVision/Resources/embarcadero.slice.json', import.meta.url), 'utf8');
const recordText = readFileSync(PEOPLE_FILE('embarcadero'), 'utf8');
const WALLET = 'fog-city-waterfront.wallet.v2';

/** A store as localStorage is one. */
const store = (seed = {}) => {
  const m = new Map(Object.entries(seed));
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), map: m };
};
/** Let the wallet's promises run (the tips are booked in a `then`). */
const drain = () => new Promise((resolve) => setImmediate(resolve));

test('the requests keep the game\'s numbers', () => {
  const index = read('waterfront/fare-requests/index.js'), card = read('waterfront/fare-requests/card.js');
  for (const [name, key] of [['WRITE_S', 'writeS'], ['ASK_AFTER', 'askAfter'], ['MOOD_WAIT', 'moodWait'], ['LOST_AFTER', 'lostAfter']]) {
    assert.equal(REQUESTS[key], Number(index.match(new RegExp(`const ${name} = ([\\d.]+);`))[1]), name);
  }
  assert.ok(card.includes(`node.animate?.(POP, { duration: ${REQUESTS.popMs}, easing: 'ease-out' })`));
  assert.ok(card.includes(`const POP = [{ transform: 'scale(${REQUESTS.popScale})' }, { transform: 'none' }];`));
  assert.deepEqual(REQUEST_TONES, TONES);
  for (const k of Object.values(KINDS)) assert.ok(TONES[k.tone], k.id + ' in a tone the card has');
  // (the card writes only what changed, as card.js: the same words twice move nothing)
  const c = createRequestCard();
  c.show({ title: 'A', value: '1', goal: 'g', state: 'open' }, 'gold', '*');
  const v = c.version();
  c.show({ title: 'A', value: '1', goal: 'g', state: 'open' }, 'gold', '*');
  assert.equal(c.version(), v);
  c.show({ title: 'A', value: '1', goal: 'g', state: 'met' }, 'gold', '*');
  assert.deepEqual([c.version(), c.text().pops], [v + 1, 1], 'met while shown: one pop');
});

// ------------------------------------------------------------------------------------------- made-up rides
/** A street running west past the Ferry Building (sights.mjs ferry at 17.6, 0, radius 70), over a crest at x = 200. */
const ROUTE = Object.freeze({ at: (s) => ({ x: 600 - s, z: 30 }) });
const hill = (x) => Math.max(0, 10 - Math.abs(x - 200) * 0.5);

/**
 * The made-up rides: each a trip and a script of what happens, frame by frame. `kind`: the request asked (api.ask), or
 * null for the rider's own choice. `at`: [frame, what] — 'board' (the rider gets in: phase 'drop'), 'drive' { x, speed,
 * lateral, grounded, airTicks, hit, landing } (the car from now on), 'horn', 'left' (the fare's clock now),
 * 'tour' (the game takes the wheel), 'gone' (the fare goes without a drop-off), 'pay' { mode, cents, depleted } (the
 * drop-off: phase 'complete' and the bus's 'fare'), 'quiet' false | true (false: a Playground card up, no tips then),
 * 'card' (the fare run's end card up or gone), 'end' (the ride's frames end here).
 */
const RIDES = Object.freeze([
  { trip: 'm0', kind: null, rides: 0, at: [[0, 'board'], [500, 'pay', { cents: 1400 }]] }, // (the first fare: nothing asked)
  { trip: 'm1', kind: 'spill', at: [[0, 'board'], [320, 'drive', { hit: 1 }], [600, 'pay', { cents: 1500 }]] },
  { trip: 'm2', kind: 'quiet', at: [[0, 'board'], [300, 'horn'], [700, 'pay', { cents: 1600 }]] },
  { trip: 'm3', kind: 'late', allowance: 60, at: [[0, 'board'], [100, 'left', 50], [400, 'left', 31], [410, 'quiet', false], [600, 'pay', { cents: 2100 }], [700, 'quiet', true]] },
  { trip: 'm4', kind: 'scenic', at: [[0, 'board'], [20, 'drive', { x: 150, speed: 12 }], [700, 'pay', { cents: 1800 }]] },
  { trip: 'm5', kind: 'air', at: [[0, 'board'], [300, 'drive', { grounded: false, airTicks: 1 }], [340, 'drive', { grounded: true, airTicks: 0, landing: 3 }], [600, 'pay', { cents: 1700 }]] },
  { trip: 'm6', kind: 'drift', at: [[0, 'board'], [300, 'drive', { speed: 10, lateral: 3 }], [360, 'drive', { speed: 10, lateral: 0 }], [600, 'pay', { cents: 1700 }]] },
  { trip: 'm7', kind: 'spill', at: [[0, 'board'], [600, 'pay', { mode: 'ride_along', cents: 1500 }]] },
  { trip: 'm8', kind: 'quiet', at: [[0, 'board'], [350, 'tour'], [600, 'pay', { cents: 1500 }]] },
  { trip: 'm9', kind: 'drift', at: [[0, 'board'], [320, 'gone'], [600, 'end']] },
  { trip: 'm10', kind: 'spill', at: [[0, 'board'], [400, 'drive', { landing: 6 }], [600, 'pay', { cents: 1500 }]] },
  { trip: 'm11', kind: 'scenic', at: [[0, 'board'], [500, 'pay', { cents: 0, depleted: true }]] },
  // (a fare run's shift: its riders' moods, and the end card that holds the tips)
  { trip: 'm12', kind: null, mood: 'tourist', at: [[0, 'board'], [600, 'pay', { cents: 2000 }]] },
  { trip: 'm13', kind: null, mood: 'local', card: true, at: [[0, 'board'], [600, 'pay', { cents: 2000 }], [700, 'card', false]] },
  { trip: 'm14', kind: null, mood: 'hurry', at: [[0, 'board'], [600, 'pay', { cents: 2000 }]] },
  { trip: 'm15', kind: null, at: [[0, 'board'], [600, 'pay', { cents: 2000 }]] },
  { trip: 'm16', kind: null, at: [[0, 'board'], [600, 'pay', { cents: 2000 }]] },
]);

/** The two requests on one bus, one drive's facts: the core's session, and the game's attachFareRequests. */
function pair(seed = {}) {
  const bus = createGameEvents(() => 0);
  const facts = { g: null, state: null, rides: 3, sticky: false, current: null, card: false };
  const coreNotes = [], coreLines = [];
  const coreStore = store(seed), gameStore = store(seed);
  const host = (storage, lines) => ({
    storage, meter: { adjust: (id, cents) => { lines?.push([id, cents]); return Promise.resolve(true); }, read: () => ({ rides: facts.rides, cents: 0 }) },
    on: bus.on, ground: (x) => hill(x), get: () => ({ fare: facts.g?.fare ?? null }), state: () => facts.state,
    sticky: () => facts.sticky, current: () => facts.current, shiftCard: () => facts.card,
  });
  const core = createRequestSession({ ...host(coreStore, coreLines), emit: bus.emit, note: (n) => coreNotes.push(n), claimed: () => false });
  const game = gameRequests(host(gameStore, null));
  const told = [];
  bus.on((e) => { if (e.type === 'request') told.push((({ at, type, ...rest }) => ({ ...rest, type }))(e)); }, 'request');
  return { bus, facts, core, game, coreNotes, coreLines, coreStore, gameStore, told };
}

/** What differs between the two now (an empty list when they are alike). */
function differences(p, when) {
  const out = [];
  const same = (what, a, b) => { try { assert.deepEqual(a, b); } catch { out.push(`${when} ${what}: core ${JSON.stringify(a)} game ${JSON.stringify(b)}`); } };
  same('info', p.core.info(), p.game.requests.info());
  const c = p.core.card(), g = p.game.card();
  same('card', c && { title: c.title, value: c.value, goal: c.goal, glyph: c.glyph, tone: REQUEST_TONES[c.tone], met: c.state === 'met', missed: c.state === 'missed', pops: c.pops }, g);
  same('tips', p.coreLines, p.game.paid);
  same('events', p.told, p.game.emitted);
  same('notes', p.coreNotes, p.game.said);
  same('record', p.coreStore.getItem(STORAGE_KEY), p.gameStore.getItem(STORAGE_KEY));
  return out;
}

test('made-up rides: the game\'s own attachFareRequests beside the core\'s, every kind asked, met and missed, a ride along, the game at the wheel, a fare gone, the moods of a fare run, tips held for a quiet moment', async () => {
  const p = pair();
  const missed = [];
  let frame = 0, t = 0;
  const seen = { kinds: new Set(), met: 0, missed: 0, moods: [] };
  for (const ride of RIDES) {
    const fare = { phase: 'pickup', tripId: ride.trip, streetRoute: ROUTE, pickup: { s: 0 }, drop: { s: 900 }, allowance: ride.allowance ?? 90, left: ride.allowance ?? 90, overdue: 0, quoteCents: 2000, manual: true };
    const car = { x: 600, z: 30, heading: -Math.PI / 2, speed: 8, lateral: 0, grounded: true, airTicks: 0, hits: 0, personBumps: 0, landingSpeed: 0 };
    let mode = 'driver', quiet = true, ended = false, i = 0;
    p.facts.rides = ride.rides ?? 3;
    p.facts.sticky = Boolean(ride.mood);
    p.facts.current = ride.mood ? { tripId: ride.trip, mood: ride.mood } : null;
    if (ride.kind) { p.core.ask(ride.kind); p.game.requests.ask(ride.kind); }
    const script = new Map(ride.at.map(([n, what, arg]) => [n, [what, arg]]));
    for (; i < 900; i++, frame++) {
      const step = script.get(i);
      let pay = null;
      if (step) {
        const [what, arg] = step;
        if (what === 'board') fare.phase = 'drop';
        else if (what === 'drive') {
          if (arg.hit) car.hits += arg.hit;
          if (arg.landing) car.landingSpeed = arg.landing;
          for (const k of ['x', 'speed', 'lateral', 'grounded', 'airTicks']) if (k in arg) car[k] = arg[k];
        } else if (what === 'horn') { p.core.honk(); p.game.horn(); }
        else if (what === 'left') fare.left = arg;
        else if (what === 'tour') mode = 'tour';
        else if (what === 'gone') fare.phase = 'none';
        else if (what === 'quiet') quiet = arg;
        else if (what === 'card') p.facts.card = arg;
        else if (what === 'pay') { fare.phase = 'complete'; fare.depleted = Boolean(arg.depleted); pay = arg; if (ride.card) p.facts.card = true; }
        else if (what === 'end') ended = true;
      }
      if (ended) break;
      // (the car goes west along the street; in the air its flight counts up)
      car.x -= car.speed / 60;
      if (car.grounded === false) car.airTicks++;
      const g = { mode, autopilot: null, car, fare: fare.phase === 'none' ? null : fare };
      p.facts.g = g;
      p.facts.state = { driving: true, menu: false, fare: fare.phase, racing: false, run: null, card: !quiet, calm: false };
      // (the drop-off: the fare's 'fare' event on the bus, as main.js emits it before the meter settles)
      if (pay) p.bus.emit('fare', { mode: pay.mode ?? 'drive', cents: pay.cents, quote: fare.quoteCents, metres: 900, tripId: ride.trip });
      t += 1 / 60;
      const f = { dt: 1 / 60, ticks: 1, t, g, state: p.facts.state };
      p.core.frame(f);
      p.game.frame(f);
      await drain();
      const active = p.core.info().active;
      if (active) seen.kinds.add(active.kind);
      missed.push(...differences(p, `${ride.trip} frame ${i}`));
      if (missed.length > 12) break;
      if (pay) fare.phase = 'none';
    }
    if (ride.mood) seen.moods.push([ride.mood, p.core.info().last.kind]);
    if (missed.length > 12) break;
  }
  assert.deepEqual(missed.slice(0, 12), [], 'the core\'s requests are the game\'s');
  const totals = p.core.info().totals;
  assert.deepEqual([...seen.kinds].sort(), Object.keys(KINDS).sort(), 'every kind asked');
  for (const k of ['scenic', 'late', 'air', 'drift']) assert.ok(totals.kinds[k].met >= 1, `${k} met`);
  assert.equal(totals.kinds.quiet.met, 0, 'the horn broke the quiet');
  assert.ok(p.coreLines.length >= 4 && p.coreLines.every(([id, cents]) => id.startsWith('request:m') && cents > 0 && cents <= 900), JSON.stringify(p.coreLines));
  assert.ok(p.coreNotes.some((n) => n.title === 'Not this time') && p.coreNotes.some((n) => n.title.startsWith('Met · tip ')), JSON.stringify(p.coreNotes.map((n) => n.title)));
  for (const [mood, kind] of seen.moods) assert.ok(kind === null || ['scenic', 'spill', 'quiet', 'late', 'air', 'drift'].includes(kind), mood);
  console.log(`# made-up rides: ${frame} frames; ${JSON.stringify(totals.kinds)}; tips ${JSON.stringify(p.coreLines)}; moods ${JSON.stringify(seen.moods)}`);
});

// ------------------------------------------------------------------------------------------- a ride by hand
/** The player's own hands along the street to the fare's stops (as fares.spec's byHand). */
function byHand(core, { pace = 13 } = {}) {
  const way = core.navigation, car = core.car, near = way.nearest(car.x, car.z);
  const goal = core.shift.target() ?? way.at(Math.min(way.length - 4, near.s + 400), way.lane(near.s));
  const d = tourInput(way, car, near, goal, core.shift.standStill() ? 0 : pace);
  const braking = d.brake > 0.05;
  return core.step({ throttle: braking ? (car.speed > 0.4 ? -d.brake : 0) : d.throttle, steer: d.steer, handbrake: braking && car.speed <= 0.4 ? 1 : 0 });
}

test('two rides by hand in the drive on the fare run\'s shift: each rider asks (don\'t spill, then quiet), the horn is counted, the card, the tip and the notes, as the game\'s own attachFareRequests beside the core has them', { timeout: 900_000 }, async () => {
  const kept = { [WALLET]: JSON.stringify({ cents: 5000, rides: 3, recent: {} }) };
  let game = null;
  const core = createDriveCore(sliceText, { traffic: true, kept, requestsGame: (f) => game?.frame(f) });
  const gameStore = store(kept);
  game = gameRequests({ storage: gameStore, meter: { read: () => core.shift.wallet() }, on: core.onGameEvent, ground: (x, z) => core.ground(x, z),
    get: () => ({ fare: core.shift?.fare ?? null }), state: () => core.loopSoundsState(), sticky: () => Boolean(core.fareRunInfo()?.shift.on),
    current: () => core.fareRunInfo()?.shift.current ?? null, shiftCard: () => core.fareRunResult() !== null });
  core.populate(recordText);
  core.startShift({ kept });
  const missed = [];
  const lines = () => Object.entries(JSON.parse(core.shift.kept()[WALLET] ?? '{}').recent ?? {}).filter(([id]) => id.startsWith('request:'));
  const check = (t) => {
    const same = (what, a, b) => { try { assert.deepEqual(a, b); } catch { missed.push(`tick ${t} ${what}: core ${JSON.stringify(a)} game ${JSON.stringify(b)}`); } };
    same('info', core.requestInfo(), game.requests.info());
    const c = core.requestText().card, g = game.card();
    same('card', c && { title: c.title, value: c.value, goal: c.goal, glyph: c.glyph, tone: REQUEST_TONES[c.tone], met: c.state === 'met', missed: c.state === 'missed', pops: c.pops }, g);
    same('tips', lines(), game.paid);
    same('events', core.gameEvents().filter((e) => e.type === 'request').map(({ at, ...e }) => e), game.emitted);
    same('notes', core.requestNotes(), game.said);
  };
  let t = 0;
  for (; t < 12; t++) { byHand(core); await drain(); check(t); }
  core.takeEvents();
  // (the first rider asks not to spill; the fare run hands the second fare on at the drop-off, whose rider asks for quiet)
  assert.equal(core.askRequest('spill'), 'spill');
  game.requests.ask('spill');
  assert.equal(core.requestFare(), true);
  const rides = [];
  let v = core.frame().requestVersion, versions = 0, boarded = null, honked = -1;
  for (; t < 60 * 200; t++) {
    const f = byHand(core);
    const aboard = core.requestInfo().active?.tripId ?? null;
    if (aboard && aboard !== boarded) { boarded = aboard; rides.push({ trip: aboard, kind: core.requestInfo().active.kind, at: t, paid: -1, shown: -1 }); }
    const ride = rides.at(-1);
    // (the horn once the quiet rider has asked)
    if (ride?.kind === 'quiet' && honked < 0 && t >= ride.at + 600) { core.horn(); game.horn(); honked = t; }
    for (const e of core.takeEvents()) {
      if (e.type === 'fare' && e.phase === 'paid' && ride && ride.paid < 0) {
        ride.paid = t;
        if (rides.length === 1) { assert.equal(core.askRequest('quiet'), 'quiet'); game.requests.ask('quiet'); }
      }
    }
    if (f.requestVersion !== v) { v = f.requestVersion; versions++; if (ride && ride.shown < 0 && core.requestText().card) ride.shown = t; }
    await drain();
    check(t);
    if (missed.length > 12) break;
    if (rides.length === 2 && ride.paid > 0 && t > ride.paid + 240) break;
  }
  assert.deepEqual(missed.slice(0, 12), [], 'the core\'s requests are the game\'s');
  assert.deepEqual(rides.map((r) => r.kind), ['spill', 'quiet'], JSON.stringify(rides));
  // (the card comes up as the rider asks: the tick the request starts)
  for (const r of rides) assert.ok(r.shown === r.at && r.paid > r.shown, JSON.stringify(r));
  const info = core.requestInfo();
  assert.equal(info.horns, 1, 'the horn counted once');
  assert.deepEqual(info.owed, [], 'no tip left owed');
  assert.deepEqual([info.totals.kinds.spill, info.totals.kinds.quiet], [{ asked: 1, met: 1 }, { asked: 1, met: 0 }], 'a smooth ride, then the horn in a call');
  const tip = lines();
  assert.deepEqual(tip.map(([id]) => id), ['request:' + rides[0].trip], 'a tip for the request met');
  const said = core.requestNotes().map((n) => n.title);
  assert.deepEqual(said, [KINDS.spill.title, said[1], KINDS.quiet.title, 'Not this time'], JSON.stringify(said));
  assert.ok(said[1].startsWith('Met · tip '), said[1]);
  // (the career pays XP for the request met, as the game's does: career/xp.mjs 'request')
  assert.equal(core.careerInfo().by.request, 50, JSON.stringify(core.careerInfo().by));
  console.log(`# two rides by hand: ${JSON.stringify(rides)}; horn at ${honked}; ${versions} card changes; tips ${JSON.stringify(tip)}; notes ${JSON.stringify(said)}`);
});

test('the frame carries the request card\'s version, the bridge its text, a harness has none, and the bundle\'s is the module\'s', () => {
  const harness = createDriveCore(sliceText, { harness: true });
  assert.deepEqual([harness.requestText(), harness.requestInfo(), harness.requestNotes()], [null, null, null]);
  assert.equal(harness.stepAssist({ gas: 1 }).requestVersion, 0);
  assert.ok(FRAME_FIELDS.includes('requestVersion'));
  const bridge = createBridge(sliceText, { traffic: true });
  assert.deepEqual(JSON.parse(bridge.requestText()), { version: 0, card: null });
  const context = vm.createContext(Object.create(null));
  vm.runInContext(readFileSync(BUNDLE_FILE, 'utf8'), context, { filename: 'DriveCore.js' });
  context.sliceText = sliceText;
  const bundled = vm.runInContext('FogCityDriveCore.createDriveCore(sliceText, { traffic: true })', context);
  assert.equal(JSON.stringify(bundled.requestText()), JSON.stringify({ version: 0, card: null }));
  assert.equal(bundled.askRequest('late'), 'late');
  assert.equal(TUNE.askShare, 0.55);
});
