// A start from the menu while the city behind it is not complete yet (2026-12-29): the loading photo comes to the front first, then the race takes
// its grid, and it counts when the player sees the game. The other way round 3, 2, 1 and GO rang behind the photo, and the rivals left there.
// showGame(), closeCurtain(), gameSeen(), chooseMode() and startFromMenu() are cut out of main.js as they are; the curtain, the photo and the race's
// state are the real ones.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MAX_HOLD_MS, createStartHold } from '../air-perf/ready.js';
import { createRaceState, startNow } from '../race/state.mjs';
import { createCurtain, photoForStart } from './curtain.mjs';
import { attachLoadingPhoto, coverGame, inLoadingPhoto, photoGone, startLoadingPhoto } from './loading-photo.mjs';

const main = readFileSync(new URL('../main.js', import.meta.url), 'utf8');
const cut = (from, to) => { const a = main.indexOf(from), b = main.indexOf(to, a); assert.ok(a > 0 && b > a, `${from} is no longer in main.js`); return main.slice(a, b); };
const code = cut('  function showGame() {', '  window.__fcCurtain = ') + cut('  function chooseMode(next, startNow = false, waited = false) {', '  function changeLeg(next) {')
  + cut('  function startFromMenu(start) {', "  $('fly-start').onclick = ") + cut("  $('drive').onclick = ", "  $('tour').onclick = ") + cut('  const cityStood = ', '  // (2026-12-04) A start waits');

/** The start menu. Behind it: the photo of the start, or, `open`, the city (a slow computer shows it unfinished after its limit). `waits`: what
 *  the city still waits for, null when it is complete. */
function menu({ waits, open = true }) {
  const byId = new Map(), timers = [];
  const element = (id = '') => {
    const names = new Set(), attributes = new Map();
    const el = { id, style: {}, dataset: {}, hidden: false, append() {}, after(next) { byId.set(next.id, next); },
      classList: { add: (...c) => c.forEach((k) => names.add(k)), remove: (...c) => c.forEach((k) => names.delete(k)), contains: (c) => names.has(c), toggle: (c, on) => (on ? names.add(c) : names.delete(c)) },
      getAttribute: (k) => attributes.get(k) ?? null, setAttribute: (k, v) => attributes.set(k, String(v)), removeAttribute: (k) => attributes.delete(k) };
    if (id) byId.set(id, el);
    return el;
  };
  const doc = { documentElement: element(), body: element(), getElementById: (id) => byId.get(id) ?? null, createElement: () => element() }, view = element('loading-view');
  view.setAttribute('src', 'poster.webp');
  const photo = attachLoadingPhoto({ doc, view, later: (run) => timers.push(run) });
  let t = 0;
  // What these functions use of main.js. Whatever is not named here does nothing.
  const none = new Proxy(function () {}, { get: (_, name) => (name === Symbol.toPrimitive ? () => 0 : none), apply: () => undefined });
  const now = { mode: 'intro', readyHold: true, cityReady: waits === null, stoodIn: null, weather: 'golden', worldReady: { waitingFor: waits }, curtain: createCurtain({ now: () => t }), document: doc,
    coverGame, photoForStart, photoGone: () => photoGone(doc), performance: { now: () => t }, afterCurtain: null, airPhase: { place: 0, way: null }, $: (id) => byId.get(id) ?? element(id),
    startHold: { ask: () => true, cancel() {} }, earlyGrid: { ask() { if (doc.body.classList.contains('city-shown')) return; startLoadingPhoto(); } }, atBaths: false, cliffVisit: false, bank: false, riding: null, autopilot: null, pickedView: null, sight: null, race: { locked: () => false, movesPlayer: () => false } };
  const scope = new Proxy(now, { has: (own, name) => name in own || !(name in globalThis), get: (own, name) => (typeof name === 'symbol' ? undefined : name in own ? own[name] : none) });
  const game = new Function('scope', `with (scope) { ${code}; return { showGame, closeCurtain, gameSeen, chooseMode, startFromMenu, startSelectedMode }; }`)(scope);
  if (open) { game.showGame(); photo.finish(true); } else now.curtain.close();
  return { ...game, now, photoUp: () => inLoadingPhoto(doc),
    /** Start race (sticky/index.js startGrid): the driver sits in the car, and the race asks whether the player sees the game. */
    startGrid() { now.earlyGrid.ask(); game.chooseMode('driver', true); return startNow(createRaceState(), null, true, true, game.gameSeen()).state.phase; },
    clock: () => t, press: (id) => byId.get(id).onclick(),
    /** One file never comes: frames until the photo goes at its limit. */
    limit() { for (let i = 0; i < 2000 && now.curtain.closed; i++) { t += 100; if (now.curtain.step('files', 16, null, 1)) { game.showGame(); photo.finish(true); } } for (const run of timers.splice(0)) run(); },
    /** The city is complete: frames until the photo is gone. */
    complete() { for (let i = 0; i < 200 && now.curtain.closed; i++) { t += 16; if (now.curtain.step(null, 16)) { game.showGame(); photo.finish(true); } } for (const run of timers.splice(0)) run(); } };
}

test('Start race before the city is complete: the photo stands in front, and the race waits on its grid until it is gone', () => {
  for (const open of [false, true]) {
    const page = menu({ waits: 'city', open });
    assert.deepEqual([page.photoUp(), page.gameSeen()], [false, open], 'the menu over the photo, or over an unfinished city');
    assert.equal(page.startGrid(), 'grid', 'no countdown behind the photo');
    assert.deepEqual([page.now.mode, page.photoUp(), page.gameSeen()], ['driver', true, false]);
    assert.equal(page.now.document.body.classList.contains('playing'), false, 'nothing of the drive stands over the photo');
    assert.equal(page.now.airPhase.place, 0, 'the player stays in the same place: what is known about it still counts');
    page.complete();
    assert.deepEqual([page.photoUp(), page.gameSeen()], [false, true]);
    assert.ok(page.now.document.body.classList.contains('playing'));
  }
});

test('Free drive, Ride along and the flight before the city is complete: the photo stands in front, and the start comes once, when it goes', () => {
  const page = menu({ waits: 'city', open: false }), starts = [];
  page.startFromMenu(() => { starts.push(page.now.document.body.classList.contains('city-shown')); page.chooseMode('driver', true); });
  assert.deepEqual([starts, page.photoUp(), page.now.mode], [[], true, 'intro']);
  page.now.cityReady = true; page.now.worldReady.waitingFor = null;
  page.complete();
  assert.deepEqual([starts, page.photoUp(), page.now.mode], [[true], false, 'driver']);
  assert.ok(page.now.document.body.classList.contains('playing'));
  // (and in a city that stands, at once)
  const stands = menu({ waits: null });
  stands.startFromMenu(() => starts.push('at once'));
  assert.deepEqual(starts, [true, 'at once']);
});

test('the photo went at its limit, before the city was complete: Ride along and Free drive have waited then, and wait no second time', () => {
  for (const gridReady of [true, false]) for (const [press, mode] of [['tour', 'tour'], ['drive', 'driver']]) {
    const page = menu({ waits: 'files', open: false }), hold = createStartHold({ ready: () => page.now.cityReady, now: page.clock });
    Object.assign(page.now, { startHold: hold, introMenu: { ready: true, enter: (next, start) => start(next) }, canDriveFromGrid: () => gridReady, openingStart: {}, startRide: null });
    if (press === 'tour') page.startSelectedMode('tour'); else page.press('drive');
    assert.deepEqual([page.now.mode, page.photoUp()], ['intro', true]);
    page.limit();
    assert.deepEqual([page.now.mode, page.photoUp(), hold.waiting], [mode, false, null], `${press}${gridReady ? '' : ', without the race grid'}`);
  }
});

test('Start race in a complete city: no photo, and the countdown begins with the press', () => {
  const page = menu({ waits: null });
  assert.equal(page.startGrid(), 'countdown');
  assert.equal(page.photoUp(), false);
});

test('the city stood complete behind the menu: what still arrives after that does not bring the photo back, another light does', () => {
  // (for a tenth of the time after the city shows something small is on its way: a press in such a moment brought the photo for half a second)
  const press = (weather) => {
    const page = menu({ waits: null });
    Object.assign(page.now, { cityReady: false, stoodIn: 'golden', weather });
    page.now.worldReady.waitingFor = 'view';
    return [page.startGrid(), page.photoUp()];
  };
  assert.deepEqual(press('golden'), ['countdown', false]);
  assert.deepEqual(press('night'), ['grid', true], 'the lamps of the night need programs and pictures of their own');
  assert.match(main, /cityReady = worldReady\.check\(\);\n\s+if \(cityReady\) stoodIn = weather;/);
  assert.match(main, /createStartHold\(\{ ready: \(\) => !readyHold \|\| cityStood\(\) \}\)/, 'and Free drive is not kept waiting either');
  const page = menu({ waits: null });
  page.now.stoodIn = 'golden';
  page.closeCurtain();
  assert.equal(page.now.stoodIn, null, 'another place is another city');
});

test('who presses twice "to start now" goes without the photo', () => {
  const page = menu({ waits: 'files' });
  page.chooseMode('driver'); // (the first press is kept, startHold; the second one asks for it)
  assert.deepEqual([page.now.mode, page.photoUp()], ['driver', false]);
});

test('a start that has waited its 25 seconds in the menu begins then, without the photo on top of the wait', () => {
  let t = 0;
  const hold = createStartHold({ ready: () => false, now: () => t }), page = menu({ waits: 'files' }); // (one file never comes)
  assert.equal(hold.ask('driver'), false, 'the first press waits for the city');
  t = MAX_HOLD_MS - 1; assert.equal(hold.take(), null);
  t = MAX_HOLD_MS; const kept = hold.take();
  assert.equal(kept, 'driver');
  // (the frame of main.js gives it on so)
  const line = main.match(/if \(kept\) (chooseMode\(kept, [^;]+\));/)[1];
  new Function('chooseMode', 'kept', line)(page.chooseMode, kept);
  assert.deepEqual([page.now.mode, page.photoUp(), page.gameSeen()], ['driver', false, true]);
});

test('the first picture after the press has little to do: the small map is painted behind the menu, and the race\'s clock begins with that picture', () => {
  // (test 23 of issue 421: a press answers within 0.15 second. The work of the press itself counted as the race's time: five steps at once)
  const frame = cut('  function frame(ms) {', '  document.addEventListener(\'visibilitychange\'');
  assert.match(frame, /\} else if \(mode === 'intro'\) instruments\.prepare\(car\);/);
  assert.match(frame, /if \(!sticky\.startGrid\(\)\) return false;\n\s+previous = performance\.now\(\);/);
  // (the car stands on the grid behind the menu already, with the curbs round it and what belongs to the course)
  const put = cut('  function recoverCab(', '  function reset(s, ');
  assert.match(put, /if \(moved > 1\) curbs\.stream\.reset\(car\); else curbs\.stream\.prime\(car\);/);
  const race = readFileSync(new URL('../race/index.js', import.meta.url), 'utf8'), preview = race.slice(race.indexOf('  function previewOpening() {'), race.indexOf('  function previewAll() {'));
  assert.match(preview, /\n    kitOf\(c\);/);
});
