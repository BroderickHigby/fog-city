// The game's career on the headset (waterfront/career: XP for what a driver does, thirty ranks, a new rank's cash, the
// rank chip, the prizes in the garage) and its HUD notes (hud-notes/): core/career-session.mjs and core/loop-notes.mjs run
// the game's own modules under career/index.js's and hud-notes/index.js's glue. Here the game's own attachCareer and
// notes layer (tools/game-career.mjs) run beside them on the same facts, the same clock and the same busy moments, and
// every tick the chip, the record, the wallet's lines, the garage's grants, the `rank` events and the note card are alike.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createCareerSession, CAREER } from '../core/career-session.mjs';
import { createLoopNotes, NOTE_LABELS, NOTE_TONES } from '../core/loop-notes.mjs';
import { createDriveCore, FRAME_FIELDS } from '../core/drive-core.mjs';
import { createBridge } from '../core/bridge.mjs';
import { createGameEvents } from '../../waterfront/game-events.mjs';
import { STORE_KEY } from '../../waterfront/career/record.mjs';
import { gameCareer } from '../tools/game-career.mjs';
import { runFlowDrive, FLOW_DRIVE, steerInput } from '../tools/flow-drives.mjs';
import { BUNDLE_FILE } from '../tools/build-core.mjs';
import { bridgeCall } from '../tools/export-reference.mjs';
import { PEOPLE_FILE } from '../tools/export-people.mjs';
import { tourInput } from '../../waterfront/journey.mjs';
import { SHOW_S } from '../../waterfront/finish/look.mjs';

const read = (path) => readFileSync(new URL('../../' + path, import.meta.url), 'utf8');
const sliceText = readFileSync(new URL('../FogCityVision/Resources/embarcadero.slice.json', import.meta.url), 'utf8');
const slice = JSON.parse(sliceText);
const msOf = (tick) => (tick * 1000) / 60;

/** A store as localStorage is one. */
const store = (seed = {}) => {
  const m = new Map(Object.entries(seed));
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), map: m };
};
/** The garage's door (progress/index.js fogCityProgress.grant): an item given once, true when it was new. */
const door = () => {
  const owned = new Set(), grants = [];
  return { grants, grant(kind, id, source) { grants.push([kind, id, source]); if (owned.has(kind + ':' + id)) return false; owned.add(kind + ':' + id); return true; } };
};
/** The wallet (main.js meter): its lines, and the rides it has counted. */
const wallet = (rides = 0) => {
  const lines = [];
  return { lines, adjust(id, cents) { lines.push([id, cents]); return Promise.resolve(true); }, read: () => ({ rides, cents: 0 }) };
};

test('the career keeps the game\'s numbers', () => {
  const index = read('waterfront/career/index.js'), chip = read('waterfront/career/chip.js'), notes = read('waterfront/hud-notes/index.js');
  const earning = index.match(/const EARNING = Object\.freeze\((\[[^\]]+\])\)/)[1];
  assert.deepEqual(CAREER.earning, JSON.parse(earning.replace(/'/g, '"')));
  assert.equal(CAREER.saveEvery, Number(index.match(/const SAVE_EVERY = ([\d.]+);/)[1]));
  assert.equal(CAREER.gainMs, Number(chip.match(/gainUntil = now \+ (\d+);/)[1]));
  assert.ok(chip.includes('const p = Math.round(s.progress * ' + CAREER.barSteps + ') / ' + CAREER.barSteps + ';'));
  const tones = notes.match(/const TONES = Object\.freeze\((\{[^}]+\})\)/)[1];
  assert.deepEqual(NOTE_TONES, JSON.parse(tones.replace(/(\w+):/g, '"$1":').replace(/'/g, '"')));
  const labels = notes.match(/const KIND_LABEL = Object\.freeze\((\{[^}]+\})\)/)[1];
  assert.deepEqual(NOTE_LABELS, JSON.parse(labels.replace(/(\w+):/g, '"$1":').replace(/'/g, '"')));
  // (every fact the drive tells is one the career pays for: the fares, the races, the challenges and the flow)
  for (const type of ['fare', 'race', 'challenge', 'flow']) assert.ok(CAREER.earning.includes(type), type);
});

/**
 * The made-up career: facts as the drive tells them, at set ticks, with a race that holds the HUD and a finish show that
 * holds the notes. [tick, type, detail] or [tick, 'busy', true | false] or [tick, 'hold', true | false].
 */
const MADE_UP = Object.freeze([
  [30, 'fare', { mode: 'ride_along', cents: 2200, quote: 2200, metres: 1800, tripId: 't1' }],
  [200, 'fare', { mode: 'drive', cents: 3100, quote: 3000, metres: 2450, tripId: 't2' }],
  [260, 'challenge', { id: 'trap-embarcadero', kind: 'trap', district: null, score: 31.2, medal: null, previousMedal: null, medalUp: false, isNew: true }],
  [400, 'challenge', { id: 'trap-embarcadero', kind: 'trap', district: null, score: 38.9, medal: 'silver', previousMedal: null, medalUp: true, isNew: true }],
  [402, 'flow', { points: 900, cents: 900, moves: 3, chain: 3, top: 'Drift', counts: { drift: 1, speed: 2 } }],
  [600, 'hold', true],
  [640, 'race', { course: 'opening', rematch: null, won: true, how: 'line', position: 1, field: 8, seconds: 166.4, opening: true }],
  [700, 'flow', { points: 12, cents: 12, moves: 1, chain: 1, top: 'Flat out', counts: { speed: 1 } }],
  [900, 'hold', false],
  [905, 'busy', true],
  [1100, 'busy', false],
  [1500, 'race', { course: 'wharf', rematch: null, won: false, how: 'line', position: 2, field: 8, seconds: 201.9, opening: false }],
  [1520, 'race', { course: 'wharf', rematch: null, won: false, how: 'forfeit', position: 8, field: 8, seconds: 20, opening: false }],
  [1540, 'race', { course: 'wharf', rematch: null, won: false, how: 'time', position: 5, field: 8, seconds: 300, opening: false }],
  [1700, 'challenge', { id: 'trap-embarcadero', kind: 'trap', district: null, score: 44, medal: 'gold', previousMedal: 'silver', medalUp: true, isNew: true }],
  [1701, 'challenge', { id: 'trial-marina', kind: 'trial', district: null, score: 61.5, medal: 'bronze', previousMedal: null, medalUp: true, isNew: true }],
  [2400, 'fare', { mode: 'drive', cents: 900, quote: 900, metres: 30, tripId: 't3' }],
  [2600, 'flow', { points: 5000, cents: 5000, moves: 9, chain: 9, top: 'Fly-by', counts: { air: 2, near: 7 } }],
]);
const MADE_UP_TICKS = 3400;
const CHALLENGES = [{ id: 'trap-embarcadero', name: 'Embarcadero speed trap' }, { id: 'trial-marina', name: 'Marina time trial' }];
/** An old save made before the career (backpay.mjs readOld): rides in the wallet, a Playground best, the opening race run. */
const OLD_SAVE = { 'fog-city-playground.v1': JSON.stringify({ bests: { 'trap-embarcadero': { medal: 'bronze', tries: 4, score: 30 } }, runs: 4 }),
  'fog-city-sticky.v1': JSON.stringify({ opening: { runs: 2, bestPlace: 3 } }) };

/** The two careers on one bus: the core's session and notes, and the game's attachCareer and notes layer. */
function pair({ seed = {}, rides = 0 } = {}) {
  const bus = createGameEvents(() => 0);
  let ms = 0, hold = false, busy = false, notesHold = false;
  const coreStore = store(seed), gameStore = store(seed), coreDoor = door(), gameDoor = door(), coreWallet = wallet(rides), gameWallet = wallet(rides);
  const notes = createLoopNotes();
  const session = createCareerSession({ storage: coreStore, meter: coreWallet, on: bus.on, emit: bus.emit, note: (n) => notes.note(n, ms), door: () => coreDoor,
    challenges: () => CHALLENGES, roads: slice.roads, ms: () => ms, now: () => 0 });
  const game = gameCareer({ storage: gameStore, meter: gameWallet, on: bus.on, door: gameDoor, challenges: () => CHALLENGES, roads: slice.roads,
    busy: () => notesHold, now: () => ms });
  const ranks = [];
  bus.on((e) => ranks.push({ ...e }), 'rank');
  return {
    bus, session, game, notes, coreStore, gameStore, coreDoor, gameDoor, coreWallet, gameWallet, ranks,
    set: (k, v) => { if (k === 'hold') hold = v; else busy = v; },
    /** One tick: the notes' frame (busy: the loops' hold of the last frame, or the outside's), then the careers' frames. */
    tick(t) {
      ms = msOf(t);
      notesHold = hold || busy;
      notes.frame(ms, { hold: notesHold, covered: false });
      game.notesFrame(ms);
      const f = { dt: 1 / 60, ticks: 1, t: t / 60, g: { menuOpen: false }, state: { hold } };
      session.frame(f);
      game.frame(f);
    },
  };
}

/** What differs between the two careers now (an empty list when they are alike). */
function differences(p, t) {
  const out = [];
  const same = (what, a, b) => { try { assert.deepEqual(a, b); } catch { out.push(`tick ${t} ${what}: core ${JSON.stringify(a)} game ${JSON.stringify(b)}`); } };
  const c = p.session.chip(), g = p.game.chip();
  same('chip', { rank: c.rank, title: c.title, progress: c.progress, gain: c.gain, celebrations: c.celebrations },
    { rank: g.rank, title: g.title, progress: g.progress, gain: g.gain, celebrations: g.celebrations });
  same('chip on the page', { text: String(c.rank), p: c.progress }, { text: g.text, p: g.p });
  if (c.gain > 0) same('gain words', c.gainText, g.gainText);
  same('chip words', c.aria, g.aria.replace(' Open the Career panel.', ''));
  const ci = p.session.info(), gi = p.game.info();
  same('record', { xp: ci.xp, rank: ci.rank, paid: ci.paid, counts: ci.counts, by: ci.by, log: ci.log, backPay: ci.backPay?.xp ?? null, limits: ci.limits, lastUp: ci.lastUp, prizes: ci.prizes },
    { xp: gi.xp, rank: gi.rank, paid: gi.paid, counts: gi.counts, by: gi.by, log: gi.log, backPay: gi.backPay?.xp ?? null, limits: gi.limits, lastUp: gi.lastUp, prizes: gi.prizes });
  if (p.coreWallet) same('wallet', p.coreWallet.lines, p.gameWallet.lines);
  if (p.coreDoor) same('garage', p.coreDoor.grants, p.gameDoor.grants);
  same('ranks', p.ranks.map(({ at, ...r }) => r), p.game.emitted);
  const cn = p.notes.info(), gn = p.game.note(), card = p.notes.card();
  same('notes', { showing: cn.showing, waiting: cn.waiting }, { showing: gn.showing, waiting: gn.waiting });
  same('note card', card ? { kind: card.kind, label: card.label, title: card.title, line: card.line, glyph: card.glyph, tone: card.tone } : null, gn.card);
  return out;
}

test('a made-up career: the game\'s own attachCareer and notes beside the core\'s, every fact the drive tells, a race and a finish show that hold', () => {
  const p = pair({ seed: OLD_SAVE, rides: 12 });
  const missed = [];
  const seen = { notes: new Set(), celebrations: 0, gains: 0 };
  let at = 0;
  for (let t = 0; t < MADE_UP_TICKS; t++) {
    while (at < MADE_UP.length && MADE_UP[at][0] === t) {
      const [, type, detail] = MADE_UP[at++];
      if (type === 'hold' || type === 'busy') p.set(type, detail); else p.bus.emit(type, detail);
    }
    p.tick(t);
    missed.push(...differences(p, t));
    if (missed.length > 12) break;
    const card = p.notes.card();
    if (card) seen.notes.add(card.title);
  }
  assert.deepEqual(missed, [], 'the core\'s career and notes are the game\'s');
  const info = p.session.info(), chip = p.session.chip();
  console.log(`# ${MADE_UP_TICKS} ticks: ${info.xp} XP, rank ${info.rank} (${info.title}); back pay ${info.backPay.xp}; wallet ${JSON.stringify(p.coreWallet.lines)}; garage ${JSON.stringify(p.coreDoor.grants)}; notes ${JSON.stringify([...seen.notes])}; chip ${JSON.stringify(chip)}`);
  // (what happened: the back pay, ranks with their cash and a prize, the glow held through the race, the notes held through it)
  assert.ok(info.backPay.xp > 0, 'the old save is paid back');
  assert.ok(info.rank >= 5, `rank ${info.rank}`);
  assert.ok(p.coreWallet.lines.length >= 4 && p.coreWallet.lines.every(([id, c]) => /^rank:\d+$/.test(id) && c >= 10000));
  assert.ok(p.coreDoor.grants.length >= 1, 'a rank prize is granted in the garage');
  assert.ok([...seen.notes].some((t) => t.startsWith('Back pay:')), 'the back pay\'s note');
  // (rewards.mjs rankText keeps each part on one line: its spaces are no-break spaces)
  assert.ok([...seen.notes].filter((t) => /^Rank\s\d+/.test(t)).length >= 2, 'the ranks\' notes');
  assert.ok(chip.celebrations >= 2 && chip.gains >= 8, JSON.stringify(chip));
  for (const kind of ['fare', 'race', 'challenge', 'flow']) assert.ok(info.by[kind] > 0, kind);
  assert.equal(info.counts.rideAlongs, 1);
  assert.equal(info.counts.wins, 1);
  // (the record is in the store under the game's key, as the game's is)
  p.session.flush();
  assert.equal(JSON.parse(p.coreStore.getItem(STORE_KEY)).xp, info.xp);
});

// ------------------------------------------------------------------ the core's own drives, the game's career beside them
const recordText = readFileSync(PEOPLE_FILE('embarcadero'), 'utf8');

/**
 * A drive core with the game's own career and notes beside it: the game's attachCareer hears the core's bus
 * (`core.onGameEvent`) on the core's loops' clock (`core.loopsMs()`), and frames with the core's loops (the core's
 * `careerGame` hook, in the career's place among the loops: the frame of each tick, the time, and whether the notes are held and
 * covered, as the core's are). The career frames before the flow, as MODULES runs them: a chain banked is the chip's on the next frame.
 */
function beside(make) {
  let hold = false, covered = false, game = null;
  const core = make({ careerGame: (f, at) => { hold = at.notesHold; covered = at.notesCovered; game.notesFrame(at.ms); game.frame(f); } });
  const gameDoor = door(), gameWallet = wallet();
  game = gameCareer({ storage: store(), meter: gameWallet, on: core.onGameEvent, door: gameDoor, challenges: () => core.playgroundInfo()?.markers ?? [],
    roads: slice.roads, busy: () => hold, covered: () => covered, now: () => core.loopsMs() });
  const ranks = [];
  core.onGameEvent((e) => ranks.push({ ...e }), 'rank');
  return { core, game, gameWallet, gameDoor, ranks,
    session: { chip: () => core.careerText(), info: () => core.careerInfo() },
    notes: { info: () => core.notesInfo(), card: () => core.noteText().card } };
}

/** Each tick of a drive: what differs, and when each note first showed. */
function watch(p) {
  const missed = [], shown = [];
  let last = null;
  return {
    missed, shown,
    tick(t) {
      if (missed.length < 12) missed.push(...differences(p, t));
      const card = p.notes.card();
      if (card && card.seq !== last) shown.push({ tick: t, title: card.title, kind: card.kind });
      last = card?.seq ?? null;
    },
  };
}

/** The player's own hands on the wheel toward the shift's stop (tests/fares.spec-node.mjs byHand). */
function byHand(core, { pace = 13 } = {}) {
  const way = core.navigation, car = core.car, near = way.nearest(car.x, car.z);
  const goal = core.shift.target() ?? way.at(Math.min(way.length - 4, near.s + 400), way.lane(near.s));
  const d = tourInput(way, car, near, goal, core.shift.standStill() ? 0 : pace);
  const braking = d.brake > 0.05;
  return core.step({ throttle: braking ? (car.speed > 0.4 ? -d.brake : 0) : d.throttle, steer: d.steer, handbrake: braking && car.speed <= 0.4 ? 1 : 0 });
}

test('a ride by hand: the fare on the bus, its XP, the first new rank\'s cash and note, as the game\'s career beside the core has them', { timeout: 900_000 }, () => {
  const p = beside((hook) => createDriveCore(sliceText, { traffic: true, ...hook }));
  const { core } = p;
  core.populate(recordText);
  core.startShift();
  const w = watch(p);
  let t = 0, paidAt = -1;
  for (; t < 12; t++) { byHand(core); w.tick(t); }
  core.takeEvents();
  assert.equal(core.requestFare(), true);
  for (; t < 60 * 170 && (paidAt < 0 || t < paidAt + 60 * 12); t++) {
    byHand(core);
    if (core.takeEvents().some((e) => e.type === 'fare' && e.phase === 'paid') && paidAt < 0) paidAt = t;
    w.tick(t);
  }
  assert.deepEqual(w.missed, [], 'the core\'s career and notes are the game\'s');
  assert.ok(paidAt > 0, 'the ride was paid');
  const fare = core.gameEvents().find((e) => e.type === 'fare');
  assert.equal(fare.mode, 'drive', 'the player\'s own ride');
  const info = core.careerInfo();
  assert.equal(info.counts.fares, 1);
  assert.ok(info.rank >= 2, 'a new rank with the first fare');
  assert.deepEqual(p.gameWallet.lines.map(([id]) => id).slice(0, 1), ['rank:2'], 'the rank\'s cash into the wallet');
  assert.ok(w.shown.some((n) => n.kind === 'rank'), JSON.stringify(w.shown));
  console.log(`# a ride by hand: paid at tick ${paidAt} (${fare.cents} cents, ${Math.round(fare.metres)} m); ${info.xp} XP, rank ${info.rank}; notes ${JSON.stringify(w.shown)}`);
});

test('the opening race: its place on the bus, the notes held through the race and its finish show, as the game\'s career beside the core has them', { timeout: 900_000 }, () => {
  const p = beside((hook) => createDriveCore(sliceText, { traffic: true, ...hook }));
  const { core } = p;
  core.startRace({ rivals: 3, seed: 1 });
  const w = watch(p);
  let t = 0, finishAt = -1;
  for (; t < 60 * 60 * 6 && (finishAt < 0 || t < finishAt + Math.round(SHOW_S * 60) + 60 * 8); t++) {
    core.stepRaceDriver();
    if (core.takeEvents().some((e) => e.type === 'finish') && finishAt < 0) finishAt = t;
    w.tick(t);
  }
  assert.deepEqual(w.missed, [], 'the core\'s career and notes are the game\'s');
  assert.ok(finishAt > 0, 'the race was finished');
  const race = core.gameEvents().find((e) => e.type === 'race');
  assert.equal(race.opening, true);
  assert.equal(race.field, 4);
  const info = core.careerInfo();
  assert.equal(info.by.race > 0, true);
  const rank = w.shown.find((n) => n.kind === 'rank');
  assert.ok(rank, JSON.stringify(w.shown));
  assert.ok(rank.tick >= finishAt + Math.round(SHOW_S * 60), 'the new rank\'s note waits for the finish show');
  console.log(`# the opening race: finished at tick ${finishAt}, place ${race.position} of ${race.field}; ${info.xp} XP, rank ${info.rank}; notes ${JSON.stringify(w.shown)}`);
});

test('the flow drive: the banked chains on the bus and the rank they bring, as the game\'s career beside the core has them', { timeout: 900_000 }, async () => {
  const p = beside((hook) => createDriveCore(sliceText, { traffic: true, ...hook }));
  const w = watch(p);
  const ticks = await runFlowDrive(p.core, (f, events, t) => w.tick(t));
  assert.deepEqual(w.missed, [], 'the core\'s career and notes are the game\'s');
  const info = p.core.careerInfo();
  assert.ok(info.by.flow > 0 && info.rank >= 2);
  assert.ok(w.shown.some((n) => n.kind === 'rank'));
  console.log(`# the flow drive: ${ticks} ticks; ${info.xp} XP, rank ${info.rank}; notes ${JSON.stringify(w.shown)}`);
});

test('the frame carries the rank and the chip\'s and the notes\' versions, the bridge their text, a harness has none, and the bundle\'s are the module\'s', async () => {
  const bridge = createBridge(sliceText, { traffic: true });
  const core = createDriveCore(sliceText, { traffic: true });
  const harness = createDriveCore(sliceText, { harness: true });
  assert.deepEqual([harness.careerText(), harness.careerInfo(), harness.noteText(), harness.notesInfo()], [null, null, null, null]);
  const h = harness.stepAssist({ gas: 1 });
  assert.deepEqual([h.rank, h.careerVersion, h.noteVersion], [0, 0, 0]);
  const at = FRAME_FIELDS.indexOf('rank');
  assert.deepEqual(FRAME_FIELDS.slice(at, at + 3), ['rank', 'careerVersion', 'noteVersion']);
  const context = vm.createContext(Object.create(null));
  vm.runInContext(readFileSync(BUNDLE_FILE, 'utf8'), context, { filename: 'DriveCore.js' });
  context.sliceText = sliceText;
  const bundled = vm.runInContext('FogCityDriveCore.createDriveCore(sliceText, { traffic: true })', context);
  let tick = 0, chips = 0, cards = 0, seenChip = -1, seenNote = -1;
  for (const [seconds, kind, input] of FLOW_DRIVE) {
    for (let i = 0; i < Math.round(seconds * 60); i++, tick++) {
      const method = kind === 'steer' ? 'stepPad' : kind, given = kind === 'steer' ? steerInput(core, input) : input;
      const a = core[method](given), b = bundled[method](given), c = bridge.tick(...bridgeCall(method, given));
      core.takeEvents(); bundled.takeEvents(); bridge.events();
      for (const k of ['rank', 'careerVersion', 'noteVersion']) {
        assert.equal(b[k], a[k], `the bundle's ${k} at tick ${tick}`);
        assert.equal(c[FRAME_FIELDS.indexOf(k)], a[k], `the bridge's ${k} at tick ${tick}`);
      }
      if (a.careerVersion !== seenChip) {
        seenChip = a.careerVersion; chips++;
        assert.deepEqual(JSON.parse(bridge.careerText()), core.careerText(), `the bridge's chip at tick ${tick}`);
        assert.equal(JSON.stringify(bundled.careerText()), JSON.stringify(core.careerText()), `the bundle's chip at tick ${tick}`);
      }
      if (a.noteVersion !== seenNote) {
        seenNote = a.noteVersion; cards++;
        assert.deepEqual(JSON.parse(bridge.noteText()), core.noteText(), `the bridge's note at tick ${tick}`);
        assert.equal(JSON.stringify(bundled.noteText()), JSON.stringify(core.noteText()), `the bundle's note at tick ${tick}`);
      }
    }
  }
  const last = core.frame();
  assert.equal(last.rank, 2);
  assert.ok(chips >= 4 && cards >= 2, `${chips} chips, ${cards} notes`);
});

test('what the device kept is read at the drive\'s start: a saved career starts at its rank and is never written over by a fresh one, in the module, the bridge and the bundle', () => {
  // (the headset's record: 1,200 XP, rank 5 paid, back pay done, as the kit's CareerTests hands it)
  const record = JSON.stringify({ v: 1, xp: 1200, paid: 5, backPay: { xp: 0, at: 0 }, by: { fare: 1200 }, counts: { fares: 14 }, log: [] });
  const kept = { [STORE_KEY]: record };
  const context = vm.createContext(Object.create(null));
  vm.runInContext(readFileSync(BUNDLE_FILE, 'utf8'), context, { filename: 'DriveCore.js' });
  context.sliceText = sliceText;
  context.kept = kept;
  const drives = {
    module: createDriveCore(sliceText, { traffic: true, kept }),
    bundle: vm.runInContext('FogCityDriveCore.createDriveCore(sliceText, { traffic: true, kept })', context),
  };
  const bridge = createBridge(sliceText, { traffic: true, kept });
  // (a drive with nothing kept starts at rank 1)
  assert.equal(createDriveCore(sliceText, { traffic: true }).careerText().rank, 1);
  for (const [name, core] of Object.entries(drives)) {
    const chip = core.careerText();
    assert.deepEqual([chip.rank, chip.celebrations, chip.gains], [5, 0, 0], `${name}: the kept rank, nothing to celebrate`);
    assert.equal(core.noteText().card, null, `${name}: and nothing to say`);
    const written = [];
    for (let i = 0; i < 90; i++) {
      const f = core.stepAssist({});
      assert.equal(f.rank, 5, `${name}: rank at tick ${i}`);
      for (const e of core.takeEvents()) if (e.type === 'store' && e.key === STORE_KEY) written.push(JSON.parse(e.text));
    }
    core.flowFlush();
    for (const e of core.takeEvents()) if (e.type === 'store' && e.key === STORE_KEY) written.push(JSON.parse(e.text));
    assert.ok(written.every((r) => r.xp === 1200 && r.paid === 5), `${name}: the kept record stands (${JSON.stringify(written.map((r) => r.xp))})`);
    assert.deepEqual([core.careerInfo().xp, core.careerInfo().paid], [1200, 5], name);
  }
  assert.equal(JSON.parse(bridge.careerText()).rank, 5, 'the bridge: the kept rank');
  const b = bridge.tick(...bridgeCall('stepAssist', {}));
  assert.equal(b[FRAME_FIELDS.indexOf('rank')], 5, 'the bridge\'s frame');
});
