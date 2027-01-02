// The big tipper on the drive (core/bigtip-session.mjs, waterfront/big-tipper) and the HUD's left column it stands in
// (core/loops-hud.mjs, loops/hud.js and front.mjs): the core's against the game's own modules, run beside it on the same facts.
//
//   node --test visionos/tests/bigtip.spec-node.mjs
//
// The column against the game's createHud on a page (tools/game-page.mjs): which card or note shows, who waits behind it, what the
// cards may say and when the notes wait, over a long made-up run of the column's moments. The big tipper against the game's
// attachBigTipper with its own card.js (tools/game-bigtip.mjs): made-up fares of every kind, frames on and off the screen, stepped
// and late; then two rides by hand on a fare run's shift, the first rider tipping big, frame by frame beside the drive.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createBigTipSession, createBigTipCard, BIG_TIP_CARD } from '../core/bigtip-session.mjs';
import { createLoopsHud, LOOPS_FRONT } from '../core/loops-hud.mjs';
import { NOTE_OUT_MS } from '../core/loop-notes.mjs';
import { createDriveCore, FRAME_FIELDS } from '../core/drive-core.mjs';
import { createBridge } from '../core/bridge.mjs';
import { createGameEvents } from '../../waterfront/game-events.mjs';
import { BIG_TIP, REVEAL, revealWords } from '../../waterfront/big-tipper/rules.mjs';
import { KEY } from '../../waterfront/big-tipper/record.mjs';
import { createBigTipCard as gameCard } from '../../waterfront/big-tipper/card.js';
import { createHud } from '../../waterfront/loops/hud.js';
import { NOTES } from '../../waterfront/loops/front.mjs';
import { TONES } from '../../waterfront/loops/ui.js';
import { gameBigTip } from '../tools/game-bigtip.mjs';
import { createPage } from '../tools/game-page.mjs';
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
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), m };
};
/** Seeded dice (the same sequence for the core and the game). */
const dice = (seed) => () => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 4294967296);
const drain = () => new Promise((resolve) => setImmediate(resolve));

// ------------------------------------------------------------------------------------------- the numbers and the card
test('the card\'s look and entrance are card.js\'s, and it writes only when the step changes, as card.js does', () => {
  const card = read('waterfront/big-tipper/card.js');
  assert.ok(card.includes('#bigtip-card{--t:${TONES.gold};'));
  assert.ok(card.includes('#bigtip-card.paid{--t:${TONES.mint}}'));
  assert.ok(card.includes("const IN = [{ transform: 'scale(.92)', opacity: 0 }, { transform: 'none', opacity: 1 }];"));
  assert.ok(card.includes("node.animate?.(IN, { duration: 260, easing: 'cubic-bezier(.2,1.4,.4,1)' })"));
  assert.deepEqual([BIG_TIP_CARD.tone, BIG_TIP_CARD.paid, BIG_TIP_CARD.inMs, BIG_TIP_CARD.inScale, [...BIG_TIP_CARD.easing]], [TONES.gold, TONES.mint, 260, 0.92, [0.2, 1.4, 0.4, 1]]);
  assert.ok(read('waterfront/hud-notes/index.js').includes(`setTimeout(() => old.remove(), ${NOTE_OUT_MS});`));
  // (the core's card and the game's own on a page, told the same steps: the same words, classes and entrances)
  const page = createPage();
  let pops = 0;
  const game = page.run(() => { const c = gameCard(); c.node.animate = () => { pops++; }; return c; });
  const core = createBigTipCard();
  const words = revealWords(3500);
  let version = core.version();
  for (const step of ['first', 'first', 'then', null, null, 'then', 'first', null]) {
    page.run(() => game.show(step, words));
    const moved = core.version() !== version;
    core.show(step, words);
    assert.deepEqual(core.info(), game.info(), String(step));
    assert.equal(core.there(), !game.node.hidden);
    assert.equal(core.has('paid'), game.node.classList.contains('paid'), 'the amount\'s mint, kept while hidden');
    assert.equal(core.text()?.pops ?? pops, pops, 'an entrance for each step shown');
    void moved;
    version = core.version();
  }
  assert.equal(core.version(), 6, 'the same step twice writes nothing');
});

// ------------------------------------------------------------------------------------------- the column
/** The game's left column on a page: its createHud, the notes' layer as loops/index.js places it, the two cards, Dax's caption and card. */
function gameColumn() {
  const page = createPage();
  return page.run(() => {
    const doc = page.document, made = (id, hidden = true) => { const n = doc.createElement('div'); n.id = id; n.hidden = hidden; return n; };
    doc.body.append(made('hud', false));
    const caption = made('race-caption'), raceCard = made('race-card');
    doc.body.append(caption, raceCard);
    const hud = createHud({ $: (id) => doc.getElementById(id) });
    // (loops/index.js attachNotes `place: (layer) => { layer.dataset.hold = 'keep'; hud.slot('left', layer, { order: 100 }); }`)
    const layer = made(NOTES, false);
    layer.querySelector = (sel) => {
      const cards = layer.children.filter((n) => n.classList.contains('note'));
      return sel === '.note:not(.out)' ? cards.find((n) => !n.classList.contains('out')) ?? null : sel === '.note' ? cards[0] ?? null : null;
    };
    layer.dataset.hold = 'keep';
    hud.slot('left', layer, { order: 100 });
    // (fare-requests/index.js `ctx.hud?.slot?.('left', card.node, { order: 12 });`, big-tipper `ctx.hud?.slot?.('left', tipCard.node, { order: 9 });`)
    const request = made('request-card'), tip = made('bigtip-card');
    tip.dataset.calm = 'now';
    hud.slot('left', request, { order: 12 });
    hud.slot('left', tip, { order: 9 });
    // (gigs/index.js `ctx.hud?.slot?.('left', tracker.node, { order: 10 });`: a button never hidden, drawn only with a line up)
    const gig = made('gigs-tracker', false);
    hud.slot('left', gig, { order: 10 });
    return { page, hud, layer, request, tip, gig, caption, raceCard };
  });
}
/** What hud.js's CSS leaves of `node` on the screen (its rules, in the order written there). */
function cssShows(g, node) {
  const layer = g.hud.layer;
  // (`#loops-hud[hidden]{display:none}`)
  if (layer.hidden) return false;
  // (`#loops-hud.hold .loops-col>:not([data-hold=keep]){display:none}`)
  if (layer.classList.contains('hold') && node.dataset.hold !== 'keep') return false;
  // (`#loops-hud.card .loops-col>*,#loops-hud.calm .loops-col>:not([data-calm=now]){display:none}`)
  if (layer.classList.contains('card')) return false;
  if (layer.classList.contains('calm') && node.dataset.calm !== 'now') return false;
  // (`#loops-hud .loops-col>[data-behind]{display:none}`)
  if (node.hasAttribute('data-behind')) return false;
  // (gigs/tracker.js `#gigs-tracker{...display:none...}` `#gigs-tracker.one{display:block}`)
  if (node.id === 'gigs-tracker' && !node.classList.contains('one')) return false;
  return !node.hidden;
}

test('the column is loops/hud.js\'s: which card or note shows, who waits behind it, what a card may say and when the notes wait, as the game\'s createHud has it', () => {
  const g = gameColumn();
  let talk = false;
  const col = createLoopsHud({ talking: () => talk });
  const thing = (node) => ({ id: node.id, there: () => !node.hidden, has: (c) => node.classList.contains(c), get calm() { return node.dataset.calm === 'now'; } });
  col.slot(thing(g.request));
  col.slot(thing(g.tip));
  col.slot({ ...thing(g.gig), drawn: () => g.gig.classList.contains('one') });
  const roll = dice(20270102);
  const s = { quiet: false, hold: false, card: false, calm: false, rest: false, request: false, requestNow: false, tip: false, paid: false, gig: false, gigPaid: false, note: null, caption: null, raceCard: false };
  const flip = (p) => roll() < p;
  const missed = [], seen = { fronts: new Set(), covered: 0, behind: new Set() };
  let noteCard = null;
  for (let i = 0; i < 6000 && missed.length < 12; i++) {
    // (the moments change now and then, as a drive's do)
    for (const k of ['quiet', 'hold', 'card', 'calm', 'rest']) if (flip(k === 'quiet' ? 0.01 : 0.04)) s[k] = !s[k];
    for (const k of ['request', 'requestNow', 'tip', 'paid', 'gig', 'gigPaid', 'raceCard']) if (flip(0.06)) s[k] = !s[k];
    if (flip(0.05)) s.caption = s.caption ? null : flip(0.5) ? 'words' : 'name';
    if (flip(0.08)) s.note = s.note === null ? 'up' : s.note === 'up' ? (flip(0.5) ? 'going' : 'up') : null;
    g.page.run(() => {
      g.request.hidden = !s.request; g.request.dataset.calm = s.requestNow ? 'now' : '';
      g.tip.hidden = !s.tip; g.tip.classList.toggle('paid', s.paid);
      // (tracker.js showOne: `node.classList.add('one'); node.classList.toggle('paid', rows[i].done);`, clearOne removes both)
      g.gig.classList.toggle('one', s.gig); g.gig.classList.toggle('paid', s.gig && s.gigPaid);
      g.caption.hidden = s.caption === null; g.caption.classList.toggle('name-only', s.caption === 'name'); g.raceCard.hidden = !s.raceCard;
      // (the notes' layer: a card up, or the last one fading out: hud-notes/index.js draw)
      if (s.note === 'up' && (!noteCard || noteCard.classList.contains('out'))) { g.layer.replaceChildren(); noteCard = g.page.document.createElement('div'); noteCard.className = 'note'; g.layer.append(noteCard); }
      if (s.note === 'going' && noteCard) noteCard.classList.add('out');
      if (s.note === null && noteCard) { g.layer.replaceChildren(); noteCard = null; }
    });
    talk = (s.caption === 'words') || s.raceCard;
    const state = { quiet: s.quiet, hold: s.hold, card: s.card, calm: s.calm, rest: s.rest };
    g.page.run(() => g.hud.update(state));
    col.update(state);
    const same = (what, a, b) => { try { assert.deepEqual(a, b); } catch { missed.push(`step ${i} ${what}: core ${JSON.stringify(a)} game ${JSON.stringify(b)} (${JSON.stringify(s)})`); } };
    // (what the modules ask in their frames)
    g.page.run(() => {
      for (const node of [g.request, g.tip, g.gig]) {
        same(node.id + ' shows', col.shows(node.id), g.hud.shows(node));
        same(node.id + ' on screen', col.onScreen(node.id), g.hud.onScreen(node));
      }
      // (gigs/index.js: `!ctx.hud?.shows?.(tracker.node, 'paid')` makes the "Paid" note)
      same('gig shows paid', col.shows('gigs-tracker', 'paid'), g.hud.shows(g.gig, 'paid'));
      same('notes covered', col.notesCovered(), g.hud.notesCovered());
    });
    // (after the modules: hud.arrange())
    const note = noteCard ? (noteCard.classList.contains('out') ? 'going' : 'up') : null;
    g.page.run(() => g.hud.arrange());
    col.arrange(note);
    g.page.run(() => {
      same('front', col.info().front, g.hud.info().front);
      same('behind', col.info().behind, [g.layer, g.request, g.tip, g.gig].filter((n) => n.hasAttribute('data-behind')).map((n) => n.id));
      // (tracker.js frame reads its node's `data-behind`)
      same('gig behind', col.behind('gigs-tracker'), g.gig.hasAttribute('data-behind'));
      for (const node of [g.layer, g.request, g.tip, g.gig]) same(node.id + ' visible', col.visible(node.id), cssShows(g, node));
      same('notes covered after', col.notesCovered(), g.hud.notesCovered());
      // (the one place the app draws: the note while it is up and its layer shows, else the card that shows)
      const want = note === 'up' && cssShows(g, g.layer) ? LOOPS_FRONT[NOTES] : cssShows(g, g.request) ? LOOPS_FRONT['request-card'] : cssShows(g, g.tip) ? LOOPS_FRONT['bigtip-card'] : cssShows(g, g.gig) ? LOOPS_FRONT['gigs-tracker'] : 0;
      same('the one thing', col.front(note === 'up'), want);
      seen.fronts.add(want);
      if (g.hud.notesCovered()) seen.covered++;
      for (const n of col.info().behind) seen.behind.add(n);
    });
  }
  assert.deepEqual(missed, [], 'the core\'s column is the game\'s');
  assert.deepEqual([...seen.fronts].sort(), [0, 1, 2, 3, 4], 'each of the column\'s things in front at some moment');
  assert.ok(seen.covered > 100, 'the notes waited for the tip card or Dax');
  assert.deepEqual([...seen.behind].sort(), ['bigtip-card', 'gigs-tracker', NOTES, 'request-card'].sort(), 'each waited behind another');
});

// ------------------------------------------------------------------------------------------- made-up fares
test('made-up fares: the core\'s big tipper is the game\'s attachBigTipper with its own card, frame by frame (rolls, once a trip, ride along, nothing paid, on and off the screen, stepped, late, never seen)', () => {
  const bus = createGameEvents(() => 0);
  let t = 100, standing = false, sure = false;
  // (the same dice for both; a sure roll for the fares that open the two long spells off the screen)
  const rolled = (d) => () => { const v = d(); return sure ? 0 : v; };
  const coreStore = store(), gameStore = store(), coreLines = [], coreNotes = [];
  const core = createBigTipSession({ storage: coreStore, meter: { adjust: (id, cents) => { coreLines.push([id, cents]); } }, on: bus.on, note: (n) => coreNotes.push(n),
    random: rolled(dice(7)), force: true, now: () => t, onScreen: () => core.node.there() && standing });
  const game = gameBigTip({ storage: gameStore, on: bus.on, random: rolled(dice(7)), force: true, now: () => t, standing: () => standing });
  const roll = dice(99);
  const missed = [];
  const compare = (when) => {
    const same = (what, a, b) => { try { assert.deepEqual(a, b); } catch { missed.push(`${when} ${what}: core ${JSON.stringify(a)} game ${JSON.stringify(b)}`); } };
    same('info', core.info(), game.info());
    same('card', core.card(), game.card());
    same('lines', coreLines, game.paid);
    same('notes', coreNotes, game.said);
    same('record', coreStore.m.get(KEY), gameStore.m.get(KEY));
  };
  const seen = { first: 0, then: 0, late: 0, gaveUp: 0, plain: 0, stepped: 0 };
  let trip = 0;
  for (let i = 0; i < 40000 && missed.length < 12; i++) {
    const r = roll();
    // (a big tip that waits off the screen for 25 s, so it comes late, and one for 100 s, so it is never seen: a note says it; no
    // other fare meanwhile)
    const away = (i >= 10000 && i < 11500) || (i >= 25000 && i < 31000);
    // (a fare now and then: mostly driven and paid, some ridden along, some paying nothing, some heard twice)
    if (r < 0.004 && !away) {
      const kind = roll();
      const e = { mode: kind < 0.1 ? 'ride_along' : 'drive', cents: kind > 0.15 ? 800 + Math.floor(roll() * 5000) : 0, tripId: kind > 0.95 && trip ? 'x' + trip : 'x' + ++trip };
      bus.emit('fare', e);
      compare(`fare ${e.tripId}`);
    }
    if (away) standing = false;
    if (i === 10000 || i === 25000) { sure = true; bus.emit('fare', { mode: 'drive', cents: 2000, tripId: 'x' + ++trip }); sure = false; compare(`sure fare x${trip}`); }
    // (on and off the screen in stretches; now and then a long time off it, or a stepped frame of many ticks)
    if (roll() < 0.01 && !away) standing = !standing;
    // (the long spells off the screen run on plain frames: their length is the frames')
    const ticks = roll() < 0.002 && !away ? 600 : 1;
    if (ticks > 1) seen.stepped++;
    if (roll() < 0.0005 && !away) t += 15 + roll() * 90;
    t += ticks / 60;
    const f = { dt: 1 / 60, ticks };
    core.frame(f);
    game.frame(f);
    const step = core.card()?.step;
    if (step === 'first') seen.first++;
    if (step === 'then') seen.then++;
    if (core.info().showing?.late) seen.late++;
    compare(`frame ${i}`);
  }
  assert.deepEqual(missed.slice(0, 12), [], 'the core\'s big tipper is the game\'s');
  const info = core.info();
  seen.gaveUp = coreNotes.length;
  assert.ok(info.count >= 3, `big tips: ${info.count}`);
  assert.equal(coreLines.length, info.count, 'one wallet line each');
  assert.ok(coreLines.every(([id, c]) => id.startsWith('bigtip:x') && c >= BIG_TIP.least && c <= BIG_TIP.most && c % BIG_TIP.step === 0), JSON.stringify(coreLines));
  assert.ok(seen.first > 0 && seen.then > 0, 'both steps shown');
  assert.ok(seen.late > 0, 'a card met late: the amount alone');
  assert.ok(seen.gaveUp > 0 && coreNotes.every((n) => n.key === 'bigtip-paid' && n.tone === 'mint' && n.title.startsWith('+$')), 'a card never seen: a note says the amount');
  console.log(`# made-up fares: ${trip} trips, ${info.count} big tips (${JSON.stringify(coreLines)}), since ${info.since}; frames of "Big tipper!" ${seen.first}, of the amount ${seen.then}; late ${seen.late}; notes ${coreNotes.length}; stepped ${seen.stepped}`);
});

// ------------------------------------------------------------------------------------------- two rides by hand
/** The player's own hands along the street to the fare's stops (as fares.spec's byHand). */
function byHand(core, { pace = 13 } = {}) {
  const way = core.navigation, car = core.car, near = way.nearest(car.x, car.z);
  const goal = core.shift.target() ?? way.at(Math.min(way.length - 4, near.s + 400), way.lane(near.s));
  const d = tourInput(way, car, near, goal, core.shift.standStill() ? 0 : pace);
  const braking = d.brake > 0.05;
  return core.step({ throttle: braking ? (car.speed > 0.4 ? -d.brake : 0) : d.throttle, steer: d.steer, handbrake: braking && car.speed <= 0.4 ? 1 : 0 });
}

test('two rides by hand on the fare run\'s shift: the first rider tips big (?bigtip=1), "Big tipper!" on the screen, then the amount, the notes waiting for the card, the second left to the dice, as the game\'s own attachBigTipper beside the core has it', { timeout: 900_000 }, async () => {
  const kept = { [WALLET]: JSON.stringify({ cents: 5000, rides: 3, recent: {} }) };
  let game = null;
  const core = createDriveCore(sliceText, { traffic: true, kept, bigtipForce: true, bigtipRandom: dice(11), bigtipGame: (f) => game?.frame(f) });
  game = gameBigTip({ storage: store(kept), on: core.onGameEvent, random: dice(11), force: true, now: () => core.loopsSeconds(), standing: () => core.loopsStanding('bigtip-card') });
  core.populate(recordText);
  core.startShift({ kept });
  const missed = [];
  const lines = () => Object.entries(JSON.parse(core.shift.kept()[WALLET] ?? '{}').recent ?? {}).filter(([id]) => id.startsWith('bigtip:'));
  const check = (t) => {
    const same = (what, a, b) => { try { assert.deepEqual(a, b); } catch { missed.push(`tick ${t} ${what}: core ${JSON.stringify(a)} game ${JSON.stringify(b)}`); } };
    same('info', core.bigTipInfo(), game.info());
    same('card', core.bigTipText().card, game.card());
    same('tips', lines(), game.paid);
    same('notes', core.bigTipNotes(), game.said);
  };
  let t = 0;
  for (; t < 12; t++) { byHand(core); await drain(); check(t); }
  core.takeEvents();
  assert.equal(core.requestFare(), true);
  const paid = [], steps = [], fronts = [], notes = [];
  let bv = core.frame().bigtipVersion, nv = core.frame().noteVersion, front = core.frame().loopsFront;
  for (; t < 60 * 200; t++) {
    const f = byHand(core);
    for (const e of core.takeEvents()) if (e.type === 'fare' && e.phase === 'paid') paid.push({ trip: e.trip, at: t, cents: e.amount });
    if (f.bigtipVersion !== bv) { bv = f.bigtipVersion; steps.push([t, core.bigTipText().card?.step ?? null]); }
    if (f.noteVersion !== nv) { nv = f.noteVersion; notes.push([t, core.noteText().card?.title ?? null]); }
    if (f.loopsFront !== front) { front = f.loopsFront; fronts.push([t, front]); }
    await drain();
    check(t);
    if (missed.length > 12) break;
    if (paid.length === 2 && t > paid[1].at + 240) break;
  }
  assert.deepEqual(missed.slice(0, 12), [], 'the core\'s big tipper is the game\'s');
  assert.equal(paid.length, 2, JSON.stringify(paid));
  // (the first paid fare: "Big tipper!" from the drop-off for REVEAL.first s on the screen, then the amount for REVEAL.then s)
  const [drop] = paid;
  assert.deepEqual(steps.map(([, s]) => s), ['first', 'then', null], JSON.stringify(steps));
  assert.equal(steps[0][0], drop.at, 'the card at the drop-off');
  assert.ok(Math.abs(steps[1][0] - steps[0][0] - REVEAL.first * 60) <= 1, '"Big tipper!" for 1.6 s');
  assert.ok(Math.abs(steps[2][0] - steps[1][0] - REVEAL.then * 60) <= 1, 'the amount for 4.2 s');
  const info = core.bigTipInfo();
  assert.deepEqual([info.count, info.since, info.last.tripId], [1, 1, drop.trip], 'one big tip, then a plain fare');
  const cents = Math.min(BIG_TIP.most, Math.max(BIG_TIP.least, Math.round(drop.cents * 2 / BIG_TIP.step) * BIG_TIP.step));
  assert.deepEqual(lines(), [['bigtip:' + drop.trip, cents]], 'the tip\'s own line in the wallet');
  assert.equal(core.bigTipText().card, null);
  // (the column: the tip card in front while it stands, and the notes wait for it: the next note comes as it goes)
  assert.ok(fronts.some(([at, code]) => at === drop.at && code === LOOPS_FRONT['bigtip-card']), JSON.stringify(fronts));
  assert.ok(!notes.some(([at, title]) => title && at > drop.at && at <= steps[2][0]), `no note over the tip card: ${JSON.stringify(notes)}`);
  assert.ok(notes.some(([at, title]) => title && at === steps[2][0] + 1), `a note waited for it: ${JSON.stringify(notes)}`);
  assert.deepEqual(core.bigTipNotes(), [], 'the card said it: no note');
  console.log(`# two rides by hand: paid ${JSON.stringify(paid)}; steps ${JSON.stringify(steps)}; column ${JSON.stringify(fronts)}; notes ${JSON.stringify(notes)}`);
});

// ------------------------------------------------------------------------------------------- frame, bridge, bundle
test('the frame carries the tip card\'s version and the column\'s one thing, the bridge reads the card, and the bundle has them', () => {
  assert.ok(FRAME_FIELDS.includes('bigtipVersion') && FRAME_FIELDS.includes('loopsFront'));
  const kept = { [WALLET]: JSON.stringify({ cents: 5000, rides: 3, recent: {} }) };
  const bridge = createBridge(sliceText, { traffic: false, kept, bigtipForce: true });
  const start = JSON.parse(bridge.bigTipText());
  assert.deepEqual(start, { version: 0, card: null });
  const frame = bridge.frame();
  assert.equal(frame[FRAME_FIELDS.indexOf('bigtipVersion')], 0);
  assert.equal(frame[FRAME_FIELDS.indexOf('loopsFront')], 0);
  const off = createBridge(sliceText, { traffic: false, bigtip: false });
  assert.equal(JSON.parse(off.bigTipText()), null, 'none without the big tipper');
  // (the bundle the app loads has the same)
  const context = vm.createContext({ console });
  vm.runInContext(readFileSync(BUNDLE_FILE, 'utf8'), context);
  const b = context.FogCityDriveCore.createBridge(sliceText, { traffic: false, kept, bigtipForce: true });
  assert.deepEqual(JSON.parse(b.bigTipText()), { version: 0, card: null });
  assert.deepEqual([...context.FogCityDriveCore.FRAME_FIELDS], FRAME_FIELDS);
});
