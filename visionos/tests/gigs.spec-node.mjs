// Gigs on the headset (waterfront/gigs: three open goals, one small, one medium, one large, each counted from the game's
// events and paid in cash; a one-line tracker in the HUD's left column) run the game's own rules, templates and offer under
// gigs/index.js's glue (core/gigs-session.mjs), and draw the line tracker.js draws. Here:
//  - the numbers and the line's look are the game's (index.js WRITE_S, tracker.js LINE_TICKS, its tones and lights);
//  - made-up play: fares, races, challenges and flow banks on one bus, the HUD held and covered at random, the Playground
//    there and not, the record read again half way; the core's gigs and the game's own attachGigs on a page (tools/game-gigs.mjs)
//    hold the same slots, line, record, wallet lines, notes and 'gig' events on every frame;
//  - the flow drive by hand (FLOW_DRIVE) and two rides by hand on the fare run's shift, with the game's own gigs beside the
//    core on the drive's own bus, offer and column: the small flow gig and "Finish 2 fares" paid, as the game pays them;
//  - the frame's gigsVersion, the bridge's gigsText and the bundle's.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createGigsSession, createGigsTracker, GIGS, GIGS_TRACKER } from '../core/gigs-session.mjs';
import { createDriveCore, FRAME_FIELDS } from '../core/drive-core.mjs';
import { createBridge } from '../core/bridge.mjs';
import { createGameEvents } from '../../waterfront/game-events.mjs';
import { freshRecord, STORE_KEY } from '../../waterfront/gigs/rules.mjs';
import { SIZE_TONE, LINE_TICKS } from '../../waterfront/gigs/tracker.js';
import { TONES } from '../../waterfront/loops/ui.js';
import { gameGigs } from '../tools/game-gigs.mjs';
import { BUNDLE_FILE } from '../tools/build-core.mjs';
import { PEOPLE_FILE } from '../tools/export-people.mjs';
import { FLOW_DRIVE, steerInput } from '../tools/flow-drives.mjs';
import { bridgeCall } from '../tools/export-reference.mjs';
import { tourInput } from '../../waterfront/journey.mjs';

const read = (path) => readFileSync(new URL('../../' + path, import.meta.url), 'utf8');
const sliceText = readFileSync(new URL('../FogCityVision/Resources/embarcadero.slice.json', import.meta.url), 'utf8');
const recordText = readFileSync(PEOPLE_FILE('embarcadero'), 'utf8');
const WALLET = 'fog-city-waterfront.wallet.v2';
const roadsOf = () => JSON.parse(sliceText).roads;

/** A store as localStorage is one. */
const store = (seed = {}) => {
  const m = new Map(Object.entries(seed));
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), map: m };
};
/** Let the wallet's promises run (the pay is booked in a `then`). */
const drain = () => new Promise((resolve) => setImmediate(resolve));
/** SplitMix32 dice in [0, 1). */
const dice = (seed) => { let d = seed | 0; return () => { d = (d + 0x9e3779b9) | 0; let t = d ^ (d >>> 16); t = Math.imul(t, 0x21f0aaad); t ^= t >>> 15; t = Math.imul(t, 0x735a2d97); t ^= t >>> 15; return (t >>> 0) / 4294967296; }; };
/** The core's line as the game's harness reads the page's (the fill's transform in place of the number). */
const asPage = (line) => line && { ...line, scale: 'scaleX(' + line.scale.toFixed(3) + ')' };

test('the gigs keep the game\'s numbers, and the line\'s look and lights are tracker.js\'s', () => {
  const index = read('waterfront/gigs/index.js'), tracker = read('waterfront/gigs/tracker.js');
  const [, writeS, idleS] = index.match(/const WRITE_S = ([\d.]+), IDLE_WRITE_S = ([\d.]+);/);
  assert.deepEqual([GIGS.writeS, GIGS.idleWriteS], [Number(writeS), Number(idleS)]);
  assert.equal(LINE_TICKS, Number(tracker.match(/export const LINE_TICKS = (\d+);/)[1]));
  assert.deepEqual(GIGS_TRACKER.tone, SIZE_TONE);
  assert.deepEqual(SIZE_TONE, { S: TONES.blue, M: TONES.gold, L: TONES.violet });
  assert.equal(GIGS_TRACKER.done, TONES.mint);
  assert.match(tracker, /#gigs-tracker \.gt-line\.done\{--t:\$\{TONES\.mint\}\}/);
  const glow = tracker.match(/const GLOW = \[\{ opacity: ([\d.]+) \}, \{ opacity: 0 \}\];/), pop = tracker.match(/const POP = \[\{ transform: 'scale\(([\d.]+)\)' \}/);
  const rise = tracker.match(/const RISE = \[\{ transform: 'translateY\((\d+)px\)', opacity: 0 \}/);
  assert.deepEqual([GIGS_TRACKER.glowFrom, GIGS_TRACKER.popScale, GIGS_TRACKER.riseFrom], [Number(glow[1]), Number(pop[1]), Number(rise[1])]);
  assert.deepEqual([GIGS_TRACKER.glowMs, GIGS_TRACKER.popMs, GIGS_TRACKER.riseMs],
    [tracker.match(/idle\(glow, GLOW, \{ duration: (\d+)/)[1], tracker.match(/idle\(count, POP, \{ duration: (\d+)/)[1], tracker.match(/idle\(title, RISE, \{ duration: (\d+)/)[1]].map(Number));
  assert.match(tracker, new RegExp(`easing: 'cubic-bezier\\(${GIGS_TRACKER.popEasing.map((v) => String(v).replace(/^0\./, '.')).join(',')}\\)'`));
  assert.match(tracker, /transition:transform \.35s ease-out/);
  assert.equal(GIGS_TRACKER.barMs, 350);
  assert.match(tracker, /background:rgba\(15,26,29,\.8\)/);
});

test('made-up play: fares, races, challenges and flow banks on one bus; the core\'s gigs are the game\'s own attachGigs on a page, frame by frame, across a reload', { timeout: 600_000 }, async () => {
  const roll = dice(0x5eed);
  const bus = createGameEvents(() => 0);
  const seed = 0x51ce;
  const coreStore = store({ [STORE_KEY]: JSON.stringify(freshRecord(seed)) }), gameStore = store({ [STORE_KEY]: JSON.stringify(freshRecord(seed)) });
  const CHALLENGES = [
    { id: 'trap-a', kind: 'trap', name: 'Trap A', district: 'embarcadero', start: { x: 100, z: 50 } },
    { id: 'jump-b', kind: 'jump', name: 'Jump B', district: 'marina', start: { x: -3000, z: -600 } },
    { id: 'trial-c', kind: 'trial', name: 'Trial C', district: 'north-beach', start: { x: -1300, z: -1000 } },
    { id: 'drift-d', kind: 'drift', name: 'Drift D', district: 'russian-hill', start: { x: -2200, z: -560 } },
    { id: 'photo-e', kind: 'photo', name: 'Photo E', district: 'marina', start: { x: -3500, z: -700 } },
    { id: 'delivery-f', kind: 'delivery', name: 'Delivery F', district: 'fishermans-wharf', start: { x: -900, z: -1700 } },
  ];
  const bests = {};
  let open = true, modules = ['career', 'gigs', 'flow', 'sounds', 'requests', 'bigtip'];
  const playground = { list: () => (open ? CHALLENGES.map((c) => ({ ...c, start: { ...c.start } })) : []), state: () => ({ bests: JSON.parse(JSON.stringify(bests)) }) };
  let car = { x: 0, z: 0 }, shows = true, behind = false;
  const roads = roadsOf();
  // (what the old page heard stops at a reload: both its gigs leave the bus)
  let offs = [];
  const on = (fn, types) => { offs.push(bus.on(fn, types)); };
  const make = () => {
    for (const off of offs) off();
    offs = [];
    const coreLines = [], coreNotes = [], coreEmitted = [];
    const core = createGigsSession({ storage: coreStore, seed: 1, meter: { adjust: (id, cents) => { coreLines.push([id, cents]); } }, on,
      emit: (type, e) => coreEmitted.push({ type, ...e }), note: (n) => coreNotes.push(n), modules: () => modules, playground, car: () => car, roads,
      shows: () => shows, behind: () => behind });
    const game = gameGigs({ storage: gameStore, meter: { adjust: () => {} }, on, modules: () => modules, playground, car: () => car, roads, shows: () => shows });
    return { core, game, coreLines, coreNotes, coreEmitted };
  };
  let p = make();
  const missed = [], lines = [], notes = [], emitted = [];
  const same = (what, a, b) => { if (JSON.stringify(a) !== JSON.stringify(b)) missed.push(`${what}: core ${JSON.stringify(a)?.slice(0, 300)} game ${JSON.stringify(b)?.slice(0, 300)}`); };
  const MOVES = ['nearMiss', 'drift', 'air', 'big_air', 'hairpin'];
  const FRAMES = 60_000;
  let t = 0, upFrames = 0, behindFrames = 0, heldFrames = 0, lastUp = 0;
  // (the lines that came up with a light playing, and those that came after waiting, their lights long over)
  const comings = { lit: 0, dark: 0 };
  const sizes = new Set(), tpls = new Set();
  for (let i = 0; i < FRAMES && missed.length < 8; i++) {
    // (the column held for a while now and then, the line kept behind another thing, the pay's row shown or not)
    const hold = i % 7000 > 6400;
    if (i % 500 === 0) shows = roll() < 0.75;
    if (i % 113 === 0) behind = roll() < 0.2;
    if (i % 350 === 0) car = { x: (roll() - 0.6) * 4500, z: (roll() - 0.6) * 2400 };
    // (the Playground gone for a while, the flow's loop too, as a page without them offers neither)
    if (i === 20_000) { open = false; modules = ['career', 'gigs']; }
    if (i === 27_000) { open = true; modules = ['career', 'gigs', 'flow', 'sounds', 'requests', 'bigtip']; }
    // (half way the page is left and opened again: both records written, read back by new gigs)
    if (i === 33_000) {
      p.core.flush(); p.game.leave();
      same('the written record', coreStore.getItem(STORE_KEY), gameStore.getItem(STORE_KEY));
      lines.push(...p.coreLines); notes.push(...p.coreNotes); emitted.push(...p.coreEmitted);
      p = make();
    }
    const r = roll();
    if (r < 0.004) bus.emit('fare', { mode: roll() < 0.1 ? 'ride_along' : 'drive', cents: Math.round(700 + roll() * 3200), quote: 2200, metres: Math.round(150 + roll() * 1100), tripId: 'm' + i });
    else if (r < 0.0058) {
      const c = CHALLENGES[Math.floor(roll() * CHALLENGES.length)], medal = ['bronze', 'silver', 'gold', null][Math.floor(roll() * 4)], previousMedal = bests[c.id]?.medal ?? null;
      if (medal) bests[c.id] = { medal };
      bus.emit('challenge', { id: c.id, kind: c.kind, district: c.district, score: Math.round(roll() * 100), medal, previousMedal, medalUp: Boolean(medal && medal !== previousMedal), isNew: roll() < 0.5 });
    } else if (r < 0.0088) {
      const counts = {};
      for (const k of MOVES) if (roll() < 0.5) counts[k] = 1 + Math.floor(roll() * 4);
      bus.emit('flow', { moves: Object.values(counts).reduce((s, v) => s + v, 0), chain: 1 + Math.floor(roll() * 4), counts, cents: Math.round(roll() * 900), points: Math.round(roll() * 500) });
    } else if (r < 0.0094) bus.emit('race', { course: 'made-up', rematch: null, won: roll() < 0.3, how: roll() < 0.9 ? 'line' : 'forfeit', position: 1 + Math.floor(roll() * 4), field: 4, seconds: 80 });
    t += 1 / 60;
    const f = { dt: 1 / 60, ticks: 1, t, g: {}, state: { hold } };
    p.core.frame(f);
    p.game.frame(f, behind);
    if (i % 40 === 0) await drain();
    const line = p.core.tracker();
    same(`frame ${i} line`, asPage(line), p.game.line());
    same(`frame ${i} slots`, p.core.info(), p.game.info());
    if (line) upFrames++;
    if (line && behind) behindFrames++;
    if (line && line.up !== lastUp) { lastUp = line.up; comings[line.glows > line.came.glows ? 'lit' : 'dark']++; }
    if (hold) heldFrames++;
    for (const s of p.core.info().slots) { sizes.add(s.size); tpls.add(s.tpl); }
  }
  await drain();
  p.core.flush(); p.game.leave();
  same('the record at the end', coreStore.getItem(STORE_KEY), gameStore.getItem(STORE_KEY));
  lines.push(...p.coreLines); notes.push(...p.coreNotes); emitted.push(...p.coreEmitted);
  assert.deepEqual(missed, [], 'the core\'s gigs are the game\'s');
  // (what the game booked, said and emitted: the harness keeps its own lists across the reload too)
  const record = JSON.parse(coreStore.getItem(STORE_KEY));
  assert.ok(record.done >= 40, `${record.done} gigs done`);
  assert.equal(lines.length, record.done, 'each gig paid once');
  assert.ok(lines.every(([id, cents]) => id.startsWith('gig:') && cents >= 4000 && cents <= 60000), JSON.stringify(lines.slice(0, 4)));
  assert.equal(emitted.filter((e) => e.type === 'gig').length, record.done, 'a gig event for each');
  assert.ok(notes.some((n) => n.priority === 2) && notes.some((n) => n.priority === 1), 'a large gig\'s note, and one while the row could not show');
  assert.ok(tpls.size >= 20, `${tpls.size} templates dealt`);
  assert.ok(upFrames > 2000 && behindFrames > 100 && heldFrames > 2000, `${upFrames} frames with a line up, ${behindFrames} behind, ${heldFrames} held`);
  assert.ok(comings.lit > 20 && comings.dark > 20, JSON.stringify(comings));
  console.log(`# made-up play: ${FRAMES} frames; ${record.done} gigs done, $${record.paidCents / 100}; ${tpls.size} templates; ${notes.length} notes; line up ${upFrames} frames; comings ${JSON.stringify(comings)}`);
});

test('the tracker\'s line alone: news waits its turn, a paid gig comes at once, the line waits behind another thing and in a hold', () => {
  // (a stand-in for the rules: three slots whose counts the test moves)
  const slots = { S: null, M: null, L: null };
  let version = 0;
  const gigs = { slot: (s) => slots[s], version: () => version };
  const tracker = createGigsTracker({ gigs });
  const gig = (n, tpl, need, have = 0, done = false) => ({ n, tpl, arg: null, goal: null, need, cents: 5000, have, seen: [], done, show: 0 });
  slots.S = gig(1, 'fare-2', 2); slots.M = gig(2, 'flow-moves-m', 6); slots.L = gig(3, 'race-win', 1);
  version++;
  tracker.frame(1, true);
  assert.equal(tracker.text(), null, 'the first three stand on the Career page, not the road');
  slots.S = { ...slots.S, have: 1 }; slots.M = { ...slots.M, have: 3 }; version++;
  tracker.frame(1, true);
  assert.deepEqual([tracker.text().size, tracker.info().waiting], ['S', ['M']], 'the first step comes; the half way waits its turn');
  assert.equal(tracker.text().count, '1/2');
  slots.L = { ...slots.L, have: 1, done: true }; version++;
  tracker.frame(1, true);
  assert.deepEqual([tracker.text().size, tracker.text().done, tracker.text().count, tracker.has('paid')], ['L', true, '+$50', true], 'a paid gig at once');
  for (let i = 0; i < 100; i++) tracker.frame(1, true, true);
  assert.equal(tracker.text().size, 'L', 'its time does not run behind another thing');
  for (let i = 0; i < 100; i++) tracker.frame(1, false);
  assert.equal(tracker.text().size, 'L', 'nor in a hold');
  for (let i = 0; i < LINE_TICKS; i++) tracker.frame(1, true);
  assert.equal(tracker.text().size, 'M', 'then the one that waited');
  for (let i = 0; i < LINE_TICKS; i++) tracker.frame(1, true);
  assert.equal(tracker.text(), null, 'then none');
});

/** The player's own hands along the street to the fare's stops (as requests.spec's byHand). */
function byHand(core, { pace = 13 } = {}) {
  const way = core.navigation, car = core.car, near = way.nearest(car.x, car.z);
  const goal = core.shift.target() ?? way.at(Math.min(way.length - 4, near.s + 400), way.lane(near.s));
  const d = tourInput(way, car, near, goal, core.shift.standStill() ? 0 : pace);
  const braking = d.brake > 0.05;
  return core.step({ throttle: braking ? (car.speed > 0.4 ? -d.brake : 0) : d.throttle, steer: d.steer, handbrake: braking && car.speed <= 0.4 ? 1 : 0 });
}

/**
 * The game's own gigs beside a drive core, on its bus, its offer and its column; and a check of the two on a tick. Both start
 * from one new record (the page draws its seed from crypto, the drive from its dice): here the same record, from `seed`, is
 * kept for both.
 */
function beside(given = {}, { seed = 0x9a11 } = {}) {
  const kept = { ...given, [STORE_KEY]: JSON.stringify(freshRecord(seed)) };
  let game = null;
  const core = createDriveCore(sliceText, { traffic: true, kept, gigsGame: (f) => game?.frame(f, core.loopsBehind('gigs-tracker')) });
  game = gameGigs({ storage: store(kept), meter: { adjust: () => {} }, on: core.onGameEvent, modules: () => core.loopsModules(),
    playground: { list: () => core.playgroundList(), state: () => core.playgroundState() ?? {} }, car: () => ({ x: core.car.x, z: core.car.z }), roads: roadsOf(),
    shows: (cls) => core.loopsShows('gigs-tracker', cls) });
  const missed = [], stored = { ...kept };
  /** The drive's events since the last call, the store's writes kept. */
  const take = () => { const out = core.takeEvents(); for (const e of out) if (e.type === 'store') stored[e.key] = e.text; return out; };
  const paid = () => Object.entries(JSON.parse(stored[WALLET] ?? '{}').recent ?? {}).filter(([id]) => id.startsWith('gig:'));
  const check = (t) => {
    const same = (what, a, b) => { try { assert.deepEqual(a, b); } catch { missed.push(`tick ${t} ${what}: core ${JSON.stringify(a)?.slice(0, 300)} game ${JSON.stringify(b)?.slice(0, 300)}`); } };
    same('slots', core.gigsInfo(), game.info());
    same('line', asPage(core.gigsText().line), game.line());
    same('notes', core.gigsNotes(), game.said);
    same('events', core.gameEvents().filter((e) => e.type === 'gig').map(({ at, type, ...e }) => ({ type, ...e })), game.emitted);
    same('pay', paid().map(([id]) => id), game.paid.map(([id]) => id));
  };
  return { core, game: () => game, missed, check, paid, kept, take, stored };
}

test('the flow drive by hand, the game\'s own gigs beside the core on its bus: the small flow gig is banked and paid as the game pays it', { timeout: 900_000 }, async () => {
  // (one new record for both whose first deal is "Bank a ×2 chain", "Finish 2 fares", "Win a medal in a challenge")
  const b = beside({}, { seed: 11 });
  const { core } = b;
  assert.deepEqual(core.gigsOffer(), b.game().offer(), 'the same offer');
  assert.equal(core.gigsOffer().flow, true);
  let tick = 0, lineTicks = 0, first = null;
  for (const [seconds, kind, input] of FLOW_DRIVE) {
    for (let i = 0; i < Math.round(seconds * 60); i++, tick++) {
      const method = kind === 'steer' ? 'stepPad' : kind;
      core[method](kind === 'steer' ? steerInput(core, input) : input);
      b.take();
      await drain();
      b.check(tick);
      // (the first three are dealt at the loops' first frame)
      first ??= core.gigsInfo().slots.map((s) => s.tpl);
      if (core.gigsText().line) lineTicks++;
      if (b.missed.length > 8) break;
    }
  }
  assert.deepEqual(b.missed.slice(0, 8), [], 'the core\'s gigs are the game\'s');
  const info = core.gigsInfo();
  assert.deepEqual(first, ['flow-x2', 'first-fares', 'first-medal']);
  assert.ok(info.done >= 1, `a gig done: ${JSON.stringify(info)}`);
  assert.ok(b.paid().length === info.done && lineTicks > 0, `${JSON.stringify(b.paid())}, line up ${lineTicks} ticks`);
  console.log(`# the flow drive: ${tick} ticks; first ${JSON.stringify(first)}; done ${info.done}; paid ${JSON.stringify(b.paid())}; now ${JSON.stringify(info.slots.map((s) => s.title))}; line up ${lineTicks} ticks; notes ${JSON.stringify(core.gigsNotes().map((n) => n.title))}`);
});

test('two rides by hand on the fare run\'s shift, the game\'s own gigs beside the core: "Finish 2 fares" counts each drop-off and pays at the second, as the game pays it', { timeout: 900_000 }, async () => {
  const kept = { [WALLET]: JSON.stringify({ cents: 5000, rides: 3, recent: {} }) };
  const b = beside(kept);
  const { core } = b;
  core.populate(recordText);
  core.startShift({ kept: b.kept });
  let t = 0;
  for (; t < 12; t++) { byHand(core); b.take(); await drain(); b.check(t); }
  assert.equal(core.requestFare(), true);
  const paidAt = [], lineAt = [];
  let was = null;
  for (; t < 60 * 200; t++) {
    byHand(core);
    for (const e of b.take()) if (e.type === 'fare' && e.phase === 'paid') paidAt.push(t);
    await drain();
    b.check(t);
    const line = core.gigsText().line, key = line && `${line.size}|${line.count}|${line.done}`;
    if (key !== was) { was = key; if (line) lineAt.push([t, line.title, line.count, line.word]); }
    if (b.missed.length > 8) break;
    if (paidAt.length === 2 && t > paidAt[1] + 360) break;
  }
  assert.deepEqual(b.missed.slice(0, 8), [], 'the core\'s gigs are the game\'s');
  assert.equal(paidAt.length, 2, 'two fares paid');
  const fares = b.paid();
  assert.ok(fares.some(([, cents]) => cents === 12000), `"Finish 2 fares" paid $120: ${JSON.stringify(fares)}`);
  assert.ok(lineAt.some(([, title, count]) => title === 'Finish 2 fares' && count === '1/2'), JSON.stringify(lineAt));
  assert.ok(lineAt.some(([, title, count, word]) => title === 'Finish 2 fares' && count === '+$120' && word === 'Gig done'), JSON.stringify(lineAt));
  // (the career pays XP for the gig, as the game's does: career/xp.mjs 'gig')
  assert.ok(core.careerInfo().by.gig > 0, JSON.stringify(core.careerInfo().by));
  console.log(`# two rides by hand: paid at ${JSON.stringify(paidAt)}; lines ${JSON.stringify(lineAt)}; pay ${JSON.stringify(b.paid())}; notes ${JSON.stringify(core.gigsNotes().map((n) => n.title))}; career ${JSON.stringify(core.careerInfo().by)}`);
});

test('the frame carries the line\'s version, the bridge reads the line, a harness has no gigs, and the bundle\'s are the module\'s', async () => {
  const at = FRAME_FIELDS.indexOf('gigsVersion');
  assert.deepEqual(FRAME_FIELDS.slice(at - 2, at + 1), ['bigtipVersion', 'loopsFront', 'gigsVersion']);
  const swift = read('visionos/FogCityDriveKit/Sources/FogCityDriveKit/DriveFields.swift');
  assert.match(swift, /case bigtipVersion, loopsFront\s+(\/\/[^\n]*\n\s*)*case gigsVersion/);
  const harness = createDriveCore(sliceText, { harness: true });
  assert.deepEqual([harness.gigsText(), harness.gigsInfo()], [null, null]);
  assert.equal(harness.stepAssist({ gas: 1 }).gigsVersion, 0);
  const bridge = createBridge(sliceText, { traffic: true });
  const core = createDriveCore(sliceText, { traffic: true });
  const context = vm.createContext(Object.create(null));
  vm.runInContext(readFileSync(BUNDLE_FILE, 'utf8'), context, { filename: 'DriveCore.js' });
  context.sliceText = sliceText;
  const bundled = vm.runInContext('FogCityDriveCore.createDriveCore(sliceText, { traffic: true })', context);
  let tick = 0, seen = -1, readings = 0, lines = 0;
  for (const [seconds, kind, input] of FLOW_DRIVE) {
    for (let i = 0; i < Math.round(seconds * 60); i++, tick++) {
      const method = kind === 'steer' ? 'stepPad' : kind, given = kind === 'steer' ? steerInput(core, input) : input;
      const a = core[method](given), b = bundled[method](given), c = bridge.tick(...bridgeCall(method, given));
      core.takeEvents(); bundled.takeEvents(); bridge.events();
      await drain();
      assert.equal(b.gigsVersion, a.gigsVersion, `the bundle's gigsVersion at tick ${tick}`);
      assert.equal(c[at], a.gigsVersion, `the bridge's gigsVersion at tick ${tick}`);
      if (a.gigsVersion !== seen) {
        seen = a.gigsVersion; readings++;
        assert.deepEqual(JSON.parse(bridge.gigsText()), core.gigsText(), `the bridge's line at tick ${tick}`);
        assert.equal(JSON.stringify(bundled.gigsText()), JSON.stringify(core.gigsText()), `the bundle's line at tick ${tick}`);
        if (core.gigsText().line) lines++;
      }
    }
  }
  assert.ok(readings >= 3 && lines >= 1, `${readings} readings, ${lines} with a line`);
});
