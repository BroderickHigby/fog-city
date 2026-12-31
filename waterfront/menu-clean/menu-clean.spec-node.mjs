// LC_ALL=C node --test waterfront/menu-clean/menu-clean.spec-node.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { arrangeMenu, cardPress, CHOICE_CARDS, stepIndex, padEdges } from './model.mjs';
import { createNameKeeper, renameLocalRows, NAME_KEY } from './name.mjs';
import { BOARD_KEY, autoName, onlineName } from '../sticky/board.mjs';
import { nameProblem } from '../../server/leaderboard/names.mjs';
import { STORE_KEY } from '../sticky/store.mjs';

const memory = (init = {}) => { const m = new Map(Object.entries(init)); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), map: m }; };
const TODAY = ['daily-card', 'intro-location', 'cab-style', 'intro-weather', 'intro-weather-quality', 'sticky-intro-race', 'drive', 'tour',
  'fly-start', 'qa-ride-start', 'intro-garage', 'next-sight', 'sight-street-view', 'album-intro', 'help'];

test('the race is the one big choice; free driving sits under it', () => {
  const p = arrangeMenu(TODAY);
  assert.equal(p.primary, 'sticky-intro-race');
  assert.equal(p.alt, 'drive');
});
test('the front keeps only start, car, quality, garage and album', () => {
  const p = arrangeMenu(TODAY);
  assert.deepEqual(p.fields, ['intro-location', 'cab-style', 'intro-weather-quality']);
  assert.deepEqual(p.shortcuts, ['intro-garage', 'album-intro']);
});
test('everything else goes to More, nothing is lost', () => {
  const p = arrangeMenu(TODAY);
  assert.deepEqual(p.more, ['daily-card', 'tour', 'fly-start', 'intro-weather', 'qa-ride-start', 'help']);
  const all = [p.primary, p.alt, ...p.fields, ...p.shortcuts, ...p.context, ...p.more];
  assert.deepEqual([...all].sort(), [...TODAY].sort());
});
test('an unknown item from a later build goes to More, after the known ones', () => {
  const p = arrangeMenu([...TODAY, 'other-x', 'board-panel']);
  assert.deepEqual(p.more.slice(-3), ['board-panel', 'help', 'other-x']);
});
test('with no opening race (a URL with a place), Take the wheel is the big choice', () => {
  const p = arrangeMenu(TODAY.filter((k) => k !== 'sticky-intro-race'));
  assert.equal(p.primary, 'drive');
  assert.equal(p.alt, null);
});
test('the bar of the load and the words under it stay in the menu, not in the closed More section', () => {
  // (a start in which nothing comes any more says so there while the player reads the Options: ../load-time/stands-still.mjs)
  const fixed = readFileSync(new URL('./index.js', import.meta.url), 'utf8').match(/const STATIC = new Set\(\[([^\]]*)\]\)/)[1];
  for (const id of ['load-status', 'load-bar', 'load-slow', 'load-retry']) assert.ok(fixed.includes(`'${id}'`), id);
});
test('an empty menu has no primary', () => assert.equal(arrangeMenu([]).primary, null));
test('focus steps wrap at the ends', () => {
  assert.equal(stepIndex(4, -1, 1), 0); assert.equal(stepIndex(4, -1, -1), 3);
  assert.equal(stepIndex(4, 3, 1), 0); assert.equal(stepIndex(4, 0, -1), 3); assert.equal(stepIndex(0, 0, 1), -1);
});
test('gamepad presses count once per press (d-pad and stick)', () => {
  const held = {}, pad = (b = {}, axes = [0, 0]) => ({ buttons: Array.from({ length: 16 }, (_, i) => ({ pressed: !!b[i] })), axes });
  assert.equal(padEdges(pad({ 13: 1 }), held).down, true);
  assert.equal(padEdges(pad({ 13: 1 }), held).down, false);
  assert.equal(padEdges(pad({}), held).down, false);
  assert.equal(padEdges(pad({}, [0, -0.9]), held).up, true);
  assert.equal(padEdges(pad({ 0: 1 }), held).a, true);
});

test('name: the automatic name shows until the player keeps one', () => {
  const storage = memory({ [STORE_KEY]: JSON.stringify({ name: 'Foggy Otter 42' }) });
  const k = createNameKeeper({ storage });
  assert.equal(k.get(), 'Foggy Otter 42');
  assert.equal(k.shouldAsk(), true);
});
test('name: one tap keeps it and the card does not ask again', async () => {
  const storage = memory({ [STORE_KEY]: JSON.stringify({ name: 'Foggy Otter 42' }) });
  const k = createNameKeeper({ storage });
  const r = await k.keep();
  assert.equal(r.ok, true); assert.equal(r.name, 'Foggy Otter 42');
  assert.equal(k.shouldAsk(), false);
  assert.equal(createNameKeeper({ storage }).shouldAsk(), false); // (kept after a reload)
});
test('name: a typed name is saved, cleaned, and this player\'s board rows take it', async () => {
  const storage = memory({ [STORE_KEY]: JSON.stringify({ name: 'Foggy Otter 42' }),
    [BOARD_KEY]: JSON.stringify({ opening: [{ name: 'Foggy Otter 42', seconds: 90, you: true }, { name: 'Foggy Otter 42', seconds: 80, you: false }] }) });
  const k = createNameKeeper({ storage });
  const seen = [];
  k.on((n) => seen.push(n));
  const r = await k.set('  Brody   H ');
  assert.equal(r.name, 'Brody H');
  assert.equal(k.get(), 'Brody H');
  assert.deepEqual(seen, ['Brody H']);
  const rows = JSON.parse(storage.getItem(BOARD_KEY)).opening;
  assert.deepEqual(rows.map((x) => x.name), ['Brody H', 'Foggy Otter 42']);
  assert.equal(JSON.parse(storage.getItem(NAME_KEY)).asked, true);
});
test('name: a bad name is refused with a note and nothing changes', async () => {
  const k = createNameKeeper({ storage: memory() });
  const r = await k.set('<b>');
  assert.equal(r.ok, false); assert.match(r.note, /3 to 20/);
  assert.equal(k.shouldAsk(), true);
});
test('name: with the leaderboard on, the shared board is renamed', async () => {
  const calls = [];
  const client = { name: 'FogRunner-0878', off: false, async rename(n) { calls.push(n); this.name = n; return { ok: true, data: { name: n } }; } };
  const k = createNameKeeper({ storage: memory(), profile: { name: () => client.name, client } });
  assert.equal(k.get(), 'FogRunner-0878');
  const r = await k.set('Sea Lion Sam');
  assert.deepEqual(calls, ['Sea-Lion-Sam']); // (the board takes no spaces: issue 883)
  assert.equal(k.get(), 'Sea Lion Sam');     // (as typed on this device)
  await k.set('Sea Lion Sam');
  assert.equal(calls.length, 1);             // (the board has it already)
  assert.equal(r.note, 'Saved on the leaderboard.');
});
test('name: every made-up name, and a typed one with spaces, reaches the servers in letters they take (issue 883)', () => {
  const seen = new Set();
  for (let seed = 0; seed < 12 * 12 * 89; seed++) {
    const name = autoName(seed), online = onlineName(name);
    assert.ok(nameProblem(name), name + ' is taken as it is: is this still needed?');
    assert.equal(nameProblem(online), null, name + ' as ' + online);
    seen.add(online);
  }
  assert.equal(seen.size, 12 * 12 * 89); // (no two names become one, none is cut)
  for (const [name, online] of [['Foggy Otter 42', 'Foggy-Otter-42'], ['J. Doe', 'J-Doe'], ["Ann O'Hara", 'Ann-OHara'], ['Zo\u00eb', 'Zoe'], ['- Bay -', 'Bay'],
    ['MarinaDash-2982', 'MarinaDash-2982'], ['a_b', 'a_b'], ['\u674e\u5c0f\u9f99', null], ['..', null], [null, null]]) assert.equal(onlineName(name), online, String(name));
  assert.equal(nameProblem(onlineName('Nineteen letters ok and more')), null); // (20 at most)
});
test('name: the board offline keeps the name on this device', async () => {
  const client = { name: 'FogRunner-1', off: false, async rename() { return { ok: false, offline: true }; } };
  const k = createNameKeeper({ storage: memory(), profile: { name: () => client.name, client } });
  const r = await k.set('Pelican Pat');
  assert.equal(r.ok, true); assert.equal(k.get(), 'Pelican Pat'); assert.match(r.note, /offline/);
});
test('name: no storage (private mode) still works for the page', async () => {
  const k = createNameKeeper({ storage: null });
  assert.equal(k.get(), null);
  assert.equal((await k.set('Gull Gail')).ok, true);
  assert.equal(k.get(), 'Gull Gail'); assert.equal(k.shouldAsk(), false);
});
test('renameLocalRows touches only this player\'s rows', () => {
  const storage = memory({ [BOARD_KEY]: JSON.stringify({ a: [{ name: 'X Y', you: true }], b: [{ name: 'X Y', you: false }] }) });
  assert.equal(renameLocalRows(storage, 'X Y', 'Z Q'), 1);
});

test('the up and down arrows leave the pause menu\'s name row; letters stay in it', async () => {
  const { PAUSE_NAME_PASS } = await import('./model.mjs');
  for (const key of ['Escape', 'ArrowUp', 'ArrowDown']) assert.ok(PAUSE_NAME_PASS.includes(key), key);
  for (const key of ['e', 'r', 't', 'w', ' ', 'ArrowLeft', 'Enter']) assert.ok(!PAUSE_NAME_PASS.includes(key), key);
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('./index.js', import.meta.url), 'utf8');
  assert.match(src, /quietKeys\(box, PAUSE_NAME_PASS\)/);
});
test('the up and down arrows go through the start menu\'s name box as well; every other key is the box\'s', async () => {
  // (the box of 2026-12-29 kept both: with the keyboard the focus went into "Your name" and never out of it, neither to the car nor to Start)
  const { staysInField } = await import('./model.mjs');
  for (const key of ['ArrowUp', 'ArrowDown']) {
    assert.equal(staysInField(key, 'text'), false, key + ' in a line of text goes to the next choice');
    assert.equal(staysInField(key, 'checkbox'), false, key + ' on a checkbox goes to the next choice');
    assert.equal(staysInField(key, 'range'), true, key + ' moves a slider');
    assert.equal(staysInField(key, 'number'), true, key + ' counts in a number field');
  }
  for (const key of ['e', 'r', ' ', 'ArrowLeft', 'ArrowRight', 'Escape', 'Enter']) assert.equal(staysInField(key, 'text'), true, key + ' stays in the field');
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('./index.js', import.meta.url), 'utf8');
  const startBox = src.slice(src.indexOf('export function attachStartName'));
  assert.match(startBox.slice(0, startBox.indexOf('\n}\n')), /quietKeys\(box, PAUSE_NAME_PASS\)/, 'the box lets them out');
  assert.match(src, /t instanceof HTMLInputElement && staysInField\(e\.key, t\.type\)\) return;/, 'the menu takes them');
});
test('a box in the start menu hands the arrows and Escape on, a list of choices left and right too, and nothing of a word that is still being put together', async () => {
  const { menuKey } = await import('./model.mjs');
  const input = { tagName: 'INPUT' }, list = { tagName: 'SELECT' };
  for (const key of ['ArrowUp', 'ArrowDown', 'Escape']) {
    assert.equal(menuKey({ key, target: input }), true, key);
    assert.equal(menuKey({ key, target: input, isComposing: true }), false, key + ' while an accent is being typed');
    assert.equal(menuKey({ key, target: input, isComposing: false, keyCode: 229 }), false, key + ' that ends a word in Safari');
  }
  for (const key of ['ArrowLeft', 'ArrowRight']) {
    assert.equal(menuKey({ key, target: input }), false, key + ' moves in the text');
    assert.equal(menuKey({ key, target: list }), true, key + ' chooses in a list');
  }
  for (const key of ['w', 'a', 's', 'd', 'e', ' ', 'Enter', 'Tab']) assert.equal(menuKey({ key, target: list }), false, key + ' stays');
});
test('a panel that scrolls over the running game is never quite solid', async () => {
  // Behind a solid one Chrome 158 leaves a piece of the 3D picture out, upside down: a dark box stood above the open Menu.
  const { readFile } = await import('node:fs/promises');
  const read = (path) => readFile(new URL(path, import.meta.url), 'utf8');
  for (const [name, text] of [['#options', await read('../style.css')], ['#mp-panel', await read('../multiplayer/ui.js')]]) {
    const rule = text.match(new RegExp('^' + name + ' \\{([^}]*)\\}', 'm'))[1];
    assert.match(rule, /overflow-y: auto/, name);
    const paint = rule.match(/background: (#[0-9a-f]+);/)[1];
    assert.ok(paint.length === 9 && parseInt(paint.slice(7), 16) < 255 && parseInt(paint.slice(7), 16) > 240, name + ' is ' + paint);
  }
});

test('a results card takes no press that was meant for the car: only after .6 s without one', async () => {
  const { CARD_QUIET_MS, cardQuiet } = await import('./model.mjs');
  let q = cardQuiet(null, 1000, false);
  assert.deepEqual(q, { since: 1000, takes: false }, 'the card is new');
  // a player who presses A to boost over the finish line, twice a second, starts nothing
  for (let t = 1400; t < 4000; t += 400) { q = cardQuiet(q.since, t, true); assert.equal(q.takes, false, t + ' ms'); }
  q = cardQuiet(q.since, 4100, false); assert.equal(q.takes, false);
  q = cardQuiet(q.since, 3800 + CARD_QUIET_MS, true); assert.equal(q.takes, true, 'and then one press is enough');
});

test('"Try again" answers the button A of a controller, on the page\'s message and on the loading photo, and never in a pause that ends by itself', async () => {
  const { messageButton } = await import('./model.mjs');
  const again = { id: 'retry-game' }, slow = (dock) => ({ id: 'load-retry', closest: (at) => (at === '#load-dock' && dock ? {} : null) });
  const page = ({ open = false, goesOn = false, retry = null }) => ({
    getElementById: (id) => ({ 'game-recovery': { open, classList: { contains: (name) => name === 'goes-on' && goesOn } }, 'retry-game': again, 'load-retry': retry })[id] ?? null,
  });
  assert.equal(messageButton(page({})), undefined, 'no message: the menu and the game have the controller');
  // "The game could not load", and the help for a browser without 3D graphics, which has more buttons: some of them are not in sight (graphics-check/screen.js).
  assert.equal(messageButton(page({ open: true })), again);
  // "The graphics paused. The game goes on by itself in a moment": A is the boost, and who holds it down in a race must not lose the race.
  assert.equal(messageButton(page({ open: true, goesOn: true })), null);
  assert.equal(messageButton(page({ open: true, goesOn: true, retry: slow(true) })), null);
  // A start in which nothing comes any more: the words stand on the photo. In the menu's Options the D-pad reaches them, as all that stands there.
  assert.equal(messageButton(page({ retry: slow(true) })).id, 'load-retry');
  assert.equal(messageButton(page({ retry: slow(false) })), undefined);
  // The loop asks for a message before all else, and a press counts only once the message has stood a moment: who pressed A at the photo did not mean it.
  const loop = readFileSync(new URL('./index.js', import.meta.url), 'utf8').split('function padLoop() {')[1];
  assert.match(loop, /^\s+requestAnimationFrame\(padLoop\);\s+const pad = [^\n]+\s+if \(!pad\) return;\s+const e = padEdges\(pad, held\);\s+(\/\/[^\n]*\s+)*const message = messageButton\(document\);/);
  assert.match(loop, /if \(message !== undefined\) \{ if \(e\.a && takesMessage\) message\.click\(\); return; \}/);
});

test('the run\'s results and the shift\'s total answer a controller: the d-pad moves, A chooses, B is the way back to the road', () => {
  const none = { up: false, down: false, left: false, right: false, a: false, b: false }, three = { count: 3, at: 0, takes: true };
  assert.equal(cardPress(none, three), null);
  assert.deepEqual(cardPress({ ...none, right: true }, three), { focus: 1 });
  assert.deepEqual(cardPress({ ...none, left: true }, three), { focus: 2 }, 'round the end');
  assert.deepEqual(cardPress({ ...none, a: true }, { ...three, at: 1 }), { click: 1 });
  assert.deepEqual(cardPress({ ...none, b: true }, three), { click: 2 }, '"Drive free" and "Keep driving" stand last');
  assert.equal(cardPress({ ...none, a: true, b: true }, { ...three, takes: false }), null, 'a press of the drive itself, .6 s');
  assert.equal(cardPress({ ...none, a: true }, { ...three, count: 0 }), null);
});
test('every card of the taxi loop is one that a controller answers, with the way back as its last button', () => {
  const source = readFileSync(new URL('../sticky/index.js', import.meta.url), 'utf8');
  const shown = [...source.matchAll(/showCard\('([^']+)'/g)].map((m) => m[1]);
  assert.ok(shown.length >= 2, 'the cards are found in the source');
  assert.deepEqual(shown.filter((kind) => !CHOICE_CARDS.includes(kind)), [], 'a new card: add it to CHOICE_CARDS');
  assert.match(source, /className: 'choices' \}, again, race0, done\)/, 'the shift: "Drive free" is last');
});

test('the time-and-weather row has a button for every weather choice, short names first', async () => {
  const { skyChoices } = await import('./model.mjs');
  const picker = [['morning', 'Early morning'], ['clear', 'Clear afternoon'], ['golden', 'Golden hour'], ['dusk', 'Wet dusk'], ['blue-hour', 'Blue hour'], ['night', 'Night'], ['fog', 'Marine fog'], ['snow', 'Snow']];
  assert.deepEqual(skyChoices(picker).map(([, l]) => l), ['Morning', 'Day', 'Golden', 'Dusk', 'Blue hour', 'Night', 'Fog', 'Snow']);
  assert.deepEqual(skyChoices(picker).map(([id]) => id), picker.map(([id]) => id));
  assert.deepEqual(skyChoices([]), []);
});
