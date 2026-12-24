// Player safety online, the parts with no DOM: the drivers this player hid (kept on this device, matched by
// the account's public id or by name), "Delete my online data" across every online service, and the maps
// drawing a hidden driver without a name.
import test from 'node:test';
import assert from 'node:assert/strict';
import { HIDDEN_NAME, hiddenDrivers, hideDriver, isHidden, nameKey, onHiddenChange, showDriver, shownName, useHiddenStorage } from './hidden.mjs';
import { deleteOnlineData, deleteSummary, inApp, onlineServices, registerOnlineService } from './accounts.mjs';
import { clearOnline, onlineDrivers, setOnline } from '../multiplayer/online-store.mjs';
import { RULES_PAGE, RULES_TEXTS, RULES_VERSION, agreeToRules, needsRules, onRulesAgreed, rulesAgreed, rulesAsked, useRulesStorage } from './rules.mjs';

const KEY = 'fogcity.hidden.v1';

/** A stand-in for localStorage, kept in a Map (`kept`: what it holds to begin with). */
function memoryStorage(kept = {}) {
  const map = new Map(Object.entries(kept));
  return {
    map,
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
  };
}
/** The hidden list kept in a new, empty storage (each test starts with nobody hidden). */
function freshStorage() { const storage = memoryStorage(); useHiddenStorage(storage); return storage; }

// ------------------------------------------------------------------------------------ hidden drivers

test('a driver hidden by their pid stays hidden under a new or a reset name; another driver who takes the name is not hidden', () => {
  freshStorage();
  assert.equal(hideDriver({ pid: 'pid-ana', name: 'Ana' }), true);
  assert.equal(isHidden({ pid: 'pid-ana', name: 'Ana' }), true);
  assert.equal(isHidden({ pid: 'pid-ana', name: 'Ana-Banana' }), true, 'a rename keeps the hide');
  assert.equal(isHidden({ pid: 'pid-ana', name: 'FogRunner-4821' }), true, 'a name reset after reports keeps the hide');
  assert.equal(isHidden({ pid: 'pid-bo', name: 'Ana' }), false);
});

test('a driver with no pid (a fastest-times row) is hidden by name, whatever the case and the - or _', () => {
  freshStorage();
  assert.equal(nameKey('Fog_Runner'), 'fogrunner');
  assert.equal(hideDriver({ name: 'Fog_Runner' }), true);
  assert.equal(isHidden({ name: 'fogrunner' }), true);
  assert.equal(isHidden({ name: 'FOG-RUNNER' }), true);
  assert.equal(isHidden({ name: 'Fog_Runner_2' }), false);
  // (a row with the name of a driver hidden by pid is hidden too: names on those lists are unique)
  hideDriver({ pid: 'pid-ana', name: 'Ana' });
  assert.equal(isHidden({ name: 'ana' }), true);
});

test('a driver hidden by name alone is hidden in multiplayer under that name, whatever their pid', () => {
  freshStorage();
  hideDriver({ name: 'Fog_Runner' });
  assert.equal(isHidden({ pid: 'pid-1', name: 'fog-runner' }), true);
  assert.equal(isHidden({ pid: 'pid-2', name: 'Fog_Runner' }), true);
  assert.equal(isHidden({ pid: 'pid-1', name: 'Someone-Else' }), false);
});

test('a driver hidden by name from a fastest-times list, then hidden or reported with a pid, keeps that pid: a new name does not bring them back', (t) => {
  const storage = freshStorage();
  let heard = 0;
  t.after(onHiddenChange(() => heard++));
  assert.equal(hideDriver({ name: 'Fog_Runner' }), true);
  assert.equal(hideDriver({ pid: 'pid-fog', name: 'fog-runner' }), true, 'the pid is kept beside the name');
  assert.equal(heard, 2);
  assert.deepEqual(hiddenDrivers().map((d) => [d.pid, d.name]), [['pid-fog', 'fog-runner'], [null, 'Fog_Runner']]);
  assert.deepEqual(JSON.parse(storage.getItem(KEY)).map((e) => e.pid), ['pid-fog', null], 'and saved');
  assert.equal(isHidden({ pid: 'pid-fog', name: 'Renamed-Driver' }), true);
  assert.equal(isHidden({ name: 'Fog_Runner' }), true, 'the name on the lists stays hidden');
  assert.equal(isHidden({ pid: 'pid-other', name: 'Fog-Runner' }), true, 'and so does another driver of that name');
  // (once the pid is kept, nothing more changes for that driver)
  assert.equal(hideDriver({ pid: 'pid-fog', name: 'Renamed-Driver' }), false);
  assert.equal(heard, 2);
  // (a driver hidden by pid already is not given a second pid by a name-only entry)
  hideDriver({ name: 'Ana' });
  hideDriver({ pid: 'pid-ana', name: 'Bo' });
  assert.equal(hideDriver({ pid: 'pid-ana', name: 'Ana' }), false);
  assert.deepEqual(hiddenDrivers().map((d) => [d.pid, d.name]), [['pid-ana', 'Bo'], [null, 'Ana'], ['pid-fog', 'fog-runner'], [null, 'Fog_Runner']]);
});

test('a hidden driver is shown as HIDDEN_NAME and everyone else by their own name', () => {
  freshStorage();
  hideDriver({ pid: 'pid-ana', name: 'Ana' });
  assert.equal(shownName({ pid: 'pid-ana', name: 'Ana' }), HIDDEN_NAME);
  assert.equal(shownName({ pid: 'pid-ana', name: 'Ana-Banana' }), HIDDEN_NAME);
  assert.equal(shownName({ pid: 'pid-bo', name: 'Bo' }), 'Bo');
  assert.equal(shownName({ name: 'Cy' }), 'Cy');
});

test('showing a driver again takes them off the list, by pid or by name', () => {
  freshStorage();
  hideDriver({ pid: 'pid-ana', name: 'Ana' });
  hideDriver({ name: 'Fog_Runner' });
  assert.equal(showDriver({ pid: 'pid-ana', name: 'Ana-Banana' }), true);
  assert.equal(isHidden({ pid: 'pid-ana', name: 'Ana' }), false);
  assert.equal(isHidden({ name: 'Fog_Runner' }), true, 'the other driver stays hidden');
  assert.equal(showDriver({ name: 'FOGRUNNER' }), true);
  assert.equal(isHidden({ name: 'Fog_Runner' }), false);
  assert.deepEqual(hiddenDrivers(), []);
  assert.equal(showDriver({ pid: 'pid-ana', name: 'Ana' }), false, 'nobody left to show');
  // (as the Hidden drivers list hands them back)
  hideDriver({ name: 'Fog_Runner' });
  hideDriver({ pid: 'pid-bo', name: 'Bo' });
  for (const d of hiddenDrivers()) assert.equal(showDriver(d), true, d.name);
  assert.deepEqual(hiddenDrivers(), []);
});

test('the hidden list comes latest first, each driver as { pid, name, at }', (t) => {
  freshStorage();
  let clock = 1_000;
  t.mock.method(Date, 'now', () => clock);
  hideDriver({ pid: 'pid-ana', name: 'Ana' });
  clock = 2_000;
  hideDriver({ name: 'Fog_Runner' });
  clock = 3_000;
  hideDriver({ pid: 'pid-bo', name: 'Bo' });
  assert.deepEqual(hiddenDrivers(), [
    { pid: 'pid-bo', name: 'Bo', at: 3_000 },
    { pid: null, name: 'Fog_Runner', at: 2_000 },
    { pid: 'pid-ana', name: 'Ana', at: 1_000 },
  ]);
});

test('the list is saved under fogcity.hidden.v1 and read back from the same storage', () => {
  const storage = freshStorage();
  hideDriver({ pid: 'pid-ana', name: 'Ana' });
  hideDriver({ name: 'Fog_Runner' });
  assert.deepEqual([...storage.map.keys()], [KEY]);
  assert.deepEqual(JSON.parse(storage.getItem(KEY)).map((e) => [e.pid, e.name]), [[null, 'Fog_Runner'], ['pid-ana', 'Ana']]);
  const listed = hiddenDrivers();
  freshStorage();
  assert.deepEqual(hiddenDrivers(), [], 'another storage, another list');
  useHiddenStorage(storage);
  assert.deepEqual(hiddenDrivers(), listed);
  assert.equal(isHidden({ pid: 'pid-ana', name: 'Ana-Banana' }), true);
  assert.equal(isHidden({ name: 'fogrunner' }), true);
  showDriver({ name: 'Fog_Runner' });
  assert.deepEqual(JSON.parse(storage.getItem(KEY)).map((e) => e.name), ['Ana']);
});

test('a stored list that is not JSON, not a list, or holds things that are not drivers is passed over', () => {
  for (const kept of ['{not json', '{"pid":"pid-ana","name":"Ana"}', 'null', '"Ana"']) {
    const storage = memoryStorage({ [KEY]: kept });
    useHiddenStorage(storage);
    assert.deepEqual(hiddenDrivers(), [], kept);
    assert.equal(isHidden({ pid: 'pid-ana', name: 'Ana' }), false, kept);
    // (the next hide writes a good list over it)
    assert.equal(hideDriver({ pid: 'pid-bo', name: 'Bo' }), true, kept);
    assert.deepEqual(JSON.parse(storage.getItem(KEY)).map((e) => e.pid), ['pid-bo'], kept);
  }
  useHiddenStorage(memoryStorage({ [KEY]: JSON.stringify([null, 'Ana', { pid: 7, name: 'Seven' }, { pid: 'pid-x' }, { pid: 'pid-ana', name: 'Ana', key: 'ana', at: 5 }]) }));
  assert.deepEqual(hiddenDrivers(), [{ pid: 'pid-ana', name: 'Ana', at: 5 }]);
});

test('at most 200 hidden drivers are kept, the latest', () => {
  const storage = freshStorage();
  for (let i = 0; i < 205; i++) hideDriver({ pid: 'pid-' + i, name: 'Driver' + i });
  const list = hiddenDrivers();
  assert.equal(list.length, 200);
  assert.equal(list[0].pid, 'pid-204');
  assert.equal(list.at(-1).pid, 'pid-5');
  assert.equal(isHidden({ pid: 'pid-4', name: 'Driver4' }), false, 'the oldest fell off');
  assert.equal(JSON.parse(storage.getItem(KEY)).length, 200);
  // (a longer list in storage is cut to its first 200, the latest)
  const long = Array.from({ length: 250 }, (_, i) => ({ pid: 'p' + i, name: 'N' + i, key: 'n' + i, at: 250 - i }));
  useHiddenStorage(memoryStorage({ [KEY]: JSON.stringify(long) }));
  assert.equal(hiddenDrivers().length, 200);
  assert.equal(hiddenDrivers()[0].pid, 'p0');
});

test('onHiddenChange hears each hide and show, not one that changed nothing, and stops when asked', (t) => {
  freshStorage();
  let heard = 0;
  const stop = onHiddenChange(() => heard++);
  t.after(stop);
  hideDriver({ pid: 'pid-ana', name: 'Ana' });
  assert.equal(heard, 1);
  hideDriver({ pid: 'pid-ana', name: 'Ana' });
  showDriver({ pid: 'pid-bo', name: 'Bo' });
  assert.equal(heard, 1, 'already hidden, never hidden: nothing changed');
  showDriver({ pid: 'pid-ana', name: 'Ana' });
  assert.equal(heard, 2);
  // (a listener that throws stops neither the hide nor the listeners after it)
  const warn = t.mock.method(console, 'warn', () => {});
  stop();
  const stopBroken = onHiddenChange(() => { throw new Error('a broken panel'); });
  t.after(stopBroken);
  const stopAgain = onHiddenChange(() => heard++);
  t.after(stopAgain);
  assert.equal(hideDriver({ pid: 'pid-bo', name: 'Bo' }), true);
  assert.equal(isHidden({ pid: 'pid-bo', name: 'Bo' }), true);
  assert.equal(heard, 3);
  assert.equal(warn.mock.callCount(), 1);
  stopBroken();
  stopAgain();
  hideDriver({ pid: 'pid-cy', name: 'Cy' });
  showDriver({ pid: 'pid-bo', name: 'Bo' });
  assert.equal(heard, 3);
});

test('hiding a driver twice keeps one entry', () => {
  freshStorage();
  assert.equal(hideDriver({ pid: 'pid-ana', name: 'Ana' }), true);
  assert.equal(hideDriver({ pid: 'pid-ana', name: 'Ana' }), false);
  assert.equal(hideDriver({ pid: 'pid-ana', name: 'Ana-Banana' }), false);
  assert.equal(hideDriver({ name: 'Fog_Runner' }), true);
  assert.equal(hideDriver({ name: 'fog-runner' }), false);
  assert.deepEqual(hiddenDrivers().map((d) => d.name), ['Fog_Runner', 'Ana']);
});

test('a driver with neither a pid nor a name hides nothing and is never hidden', () => {
  freshStorage();
  hideDriver({ pid: 'pid-ana', name: 'Ana' });
  hideDriver({ name: 'Fog_Runner' });
  for (const d of [{ pid: '', name: '' }, {}, null, undefined, { name: '_-' }]) {
    assert.equal(hideDriver(d), false, JSON.stringify(d));
    assert.equal(isHidden(d), false, JSON.stringify(d));
  }
  assert.equal(hiddenDrivers().length, 2);
});

test('a storage that will not save, or will not be read, still hides drivers while the page is open', (t) => {
  useHiddenStorage({ getItem: () => null, setItem: () => { throw new Error('QuotaExceededError'); }, removeItem: () => {} });
  let heard = 0;
  t.after(onHiddenChange(() => heard++));
  assert.equal(hideDriver({ pid: 'pid-ana', name: 'Ana' }), true);
  assert.equal(shownName({ pid: 'pid-ana', name: 'Ana' }), HIDDEN_NAME);
  assert.equal(heard, 1);
  assert.equal(showDriver({ pid: 'pid-ana', name: 'Ana' }), true);
  assert.equal(isHidden({ pid: 'pid-ana', name: 'Ana' }), false);
  const refuse = () => { throw new Error('SecurityError'); };
  useHiddenStorage({ getItem: refuse, setItem: refuse, removeItem: refuse });
  assert.deepEqual(hiddenDrivers(), []);
  assert.equal(hideDriver({ name: 'Fog_Runner' }), true);
  assert.equal(isHidden({ name: 'fogrunner' }), true);
  // (and a page with no storage at all)
  useHiddenStorage(null);
  assert.equal(hideDriver({ pid: 'pid-bo', name: 'Bo' }), true);
  assert.equal(isHidden({ pid: 'pid-bo', name: 'Bo' }), true);
});

// ------------------------------------------------------------------------------ delete my online data

/** Register a service for one test: it comes off the list when the test ends, whatever happens. */
function register(t, id, service) { const off = registerOnlineService(id, service); t.after(off); return off; }

test('delete my online data asks every service in turn and says how each one went', async (t) => {
  const log = [];
  const remove = (id) => async () => { log.push(id + ' starts'); await new Promise((resolve) => setTimeout(resolve, 2)); log.push(id + ' ends'); return { ok: true }; };
  register(t, 'multiplayer', { label: 'your multiplayer account', remove: remove('multiplayer') });
  register(t, 'leaderboard', { label: 'your leaderboard player', remove: remove('leaderboard') });
  assert.deepEqual(onlineServices(), [{ id: 'multiplayer', label: 'your multiplayer account' }, { id: 'leaderboard', label: 'your leaderboard player' }]);
  const r = await deleteOnlineData();
  assert.deepEqual(log, ['multiplayer starts', 'multiplayer ends', 'leaderboard starts', 'leaderboard ends']);
  assert.deepEqual(r, { ok: true, results: [
    { id: 'multiplayer', label: 'your multiplayer account', ok: true, offline: false, message: null },
    { id: 'leaderboard', label: 'your leaderboard player', ok: true, offline: false, message: null },
  ] });
});

test('a service that throws is not deleted, and what it threw is the message', async (t) => {
  register(t, 'multiplayer', { label: 'your multiplayer account', remove: async () => { throw new Error('The server said no.'); } });
  register(t, 'leaderboard', { label: 'your leaderboard player', remove: () => { throw new TypeError('not ready yet'); } });
  register(t, 'garage', { label: 'your garage', remove: async () => { throw 'plain words'; } });
  const r = await deleteOnlineData();
  assert.equal(r.ok, false);
  assert.deepEqual(r.results, [
    { id: 'multiplayer', label: 'your multiplayer account', ok: false, offline: false, message: 'The server said no.' },
    { id: 'leaderboard', label: 'your leaderboard player', ok: false, offline: false, message: 'not ready yet' },
    { id: 'garage', label: 'your garage', ok: false, offline: false, message: 'plain words' },
  ]);
});

test('one service whose server did not answer makes the whole delete not ok', async (t) => {
  register(t, 'multiplayer', { label: 'your multiplayer account', remove: async () => ({ ok: true }) });
  register(t, 'leaderboard', { label: 'your leaderboard player', remove: async () => ({ offline: true }) });
  const r = await deleteOnlineData();
  assert.equal(r.ok, false);
  assert.equal(r.results[0].ok, true);
  assert.deepEqual(r.results[1], { id: 'leaderboard', label: 'your leaderboard player', ok: false, offline: true, message: null });
});

test('taking a service off the list removes only that registration, not one made again under its id', async (t) => {
  const asked = [];
  const remove = (who) => async () => { asked.push(who); return { ok: true }; };
  const offOld = register(t, 'multiplayer', { label: 'the old panel', remove: remove('old') });
  const offBoard = register(t, 'leaderboard', { label: 'your leaderboard player', remove: remove('board') });
  const offNew = register(t, 'multiplayer', { label: 'the new panel', remove: remove('new') });
  offOld();
  assert.deepEqual(onlineServices(), [{ id: 'multiplayer', label: 'the new panel' }, { id: 'leaderboard', label: 'your leaderboard player' }]);
  await deleteOnlineData();
  assert.deepEqual(asked, ['new', 'board']);
  offBoard();
  assert.deepEqual(onlineServices(), [{ id: 'multiplayer', label: 'the new panel' }]);
  offNew();
  assert.deepEqual(onlineServices(), []);
  assert.deepEqual(await deleteOnlineData(), { ok: true, results: [] });
});

test('the sentence after a delete says what was deleted, what was not, and why not', () => {
  const says = (sentence, ...phrases) => { for (const p of phrases) assert.ok(sentence.includes(p), `"${sentence}" should say "${p}"`); };
  const mp = { id: 'multiplayer', label: 'your multiplayer account' }, board = { id: 'leaderboard', label: 'your leaderboard player' }, garage = { id: 'garage', label: 'your garage' };
  const done = (s) => ({ ...s, ok: true, offline: false, message: null });
  const failed = (s, how = {}) => ({ ...s, ok: false, offline: false, message: null, ...how });
  says(deleteSummary({ ok: true, results: [] }), 'no online data to delete');
  const all = deleteSummary({ ok: true, results: [done(mp), done(board), done(garage)] });
  says(all, 'Deleted your multiplayer account, your leaderboard player and your garage.', 'To play online again');
  assert.equal(all.includes('Not deleted'), false);
  const offline = deleteSummary({ ok: false, results: [done(mp), failed(board, { offline: true })] });
  says(offline, 'Deleted your multiplayer account.', 'Not deleted yet: your leaderboard player.', 'The server did not answer.', 'Try again in a moment.');
  assert.equal(offline.includes('Deleted your leaderboard player'), false);
  const refused = deleteSummary({ ok: false, results: [failed(mp, { message: 'Sign in again.' }), done(board)] });
  says(refused, 'Deleted your leaderboard player.', 'Not deleted yet: your multiplayer account.', 'Sign in again.');
  assert.equal(refused.includes('did not answer'), false);
  const nothing = deleteSummary({ ok: false, results: [failed(mp), failed(board)] });
  says(nothing, 'Not deleted yet: your multiplayer account and your leaderboard player.', 'Try again.');
  assert.equal(nothing.startsWith('Not deleted yet'), true, 'nothing was deleted, so the sentence does not say so');
});

test('the game knows it runs inside the Mac, iPhone and iPad apps by the fogcity-game: address alone', (t) => {
  const before = Object.getOwnPropertyDescriptor(globalThis, 'location');
  t.after(() => { if (before) Object.defineProperty(globalThis, 'location', before); else delete globalThis.location; });
  delete globalThis.location;
  assert.equal(inApp(), false, 'no location at all');
  for (const [protocol, want] of [['fogcity-game:', true], ['https:', false], ['http:', false], ['file:', false], ['fogcity-game', false]]) {
    Object.defineProperty(globalThis, 'location', { value: { protocol }, configurable: true, writable: true });
    assert.equal(inApp(), want, protocol);
  }
});

// --------------------------------------------------------------------------------- the maps' store

test('the maps draw a driver this player hid without a name, whatever name they use now; everyone else keeps theirs', (t) => {
  freshStorage();
  clearOnline();
  t.after(() => clearOnline());
  hideDriver({ pid: 'pid-ana', name: 'Ana' });
  setOnline({ list: [[1, 'Ana', 0, 0, 0, 'pid-ana'], [2, 'Bo', 10, 0, 0, 'pid-bo'], [3, 'Cy', 20, 0, 0]], count: 4 }, 1000);
  assert.deepEqual(onlineDrivers(1000), [
    { id: 1, name: '', x: 0, z: 0, heading: 0 },
    { id: 2, name: 'Bo', x: 10, z: 0, heading: 0 },
    { id: 3, name: 'Cy', x: 20, z: 0, heading: 0 },
  ]);
  // (a new name does not bring a hidden driver back; showing them again does)
  setOnline({ list: [[1, 'Ana-Again', 0, 0, 0, 'pid-ana'], [3, 'Cy', 20, 0, 0]], count: 3 }, 2000);
  assert.deepEqual(onlineDrivers(2000).map((d) => [d.id, d.name]), [[1, ''], [3, 'Cy']]);
  showDriver({ pid: 'pid-ana', name: 'Ana' });
  assert.deepEqual(onlineDrivers(2000).map((d) => [d.id, d.name]), [[1, 'Ana-Again'], [3, 'Cy']]);
  // (a driver with no pid, hidden by name)
  hideDriver({ name: 'cy' });
  assert.deepEqual(onlineDrivers(2000).map((d) => [d.id, d.name]), [[1, 'Ana-Again'], [3, '']]);
});

// ------------------------------------------------------------------------- the rules for online play

test('the rules are asked inside the apps, and on the website only with ?rules=1', () => {
  assert.equal(rulesAsked({ app: true, search: '?analytics=off' }), true);
  assert.equal(rulesAsked({ app: true, search: '?rules=0' }), true, 'the apps always ask: their address is the app\'s own');
  assert.equal(rulesAsked({ app: false, search: '' }), false);
  assert.equal(rulesAsked({ app: false, search: '?mp=1&rules=1' }), true);
  assert.equal(rulesAsked({ app: false, search: '?rules=yes' }), false);
  // (the page's own address decides by default)
  const had = Object.getOwnPropertyDescriptor(globalThis, 'location');
  try {
    Object.defineProperty(globalThis, 'location', { value: { protocol: 'fogcity-game:', search: '?analytics=off' }, configurable: true, writable: true });
    assert.equal(rulesAsked(), true);
    Object.defineProperty(globalThis, 'location', { value: { protocol: 'https:', search: '' }, configurable: true, writable: true });
    assert.equal(rulesAsked(), false);
  } finally {
    if (had) Object.defineProperty(globalThis, 'location', had); else delete globalThis.location;
  }
});

test('"Agree and play online" is kept on the device with the version and the time; rules of a new version are asked again', (t) => {
  const storage = memoryStorage();
  useRulesStorage(storage);
  t.after(() => useRulesStorage(memoryStorage()));
  const app = { app: true, search: '' };
  assert.equal(needsRules(app), true);
  assert.equal(rulesAgreed(), false);
  let heard = 0;
  const stop = onRulesAgreed(() => heard++);
  agreeToRules(Date.UTC(2026, 11, 15, 3, 0, 0));
  assert.equal(heard, 1);
  assert.deepEqual(JSON.parse(storage.map.get('fogcity.rules.v1')), { version: RULES_VERSION, at: '2026-12-15T03:00:00.000Z' });
  assert.deepEqual([rulesAgreed(), needsRules(app)], [true, false]);
  assert.equal(needsRules({ app: false, search: '' }), false, 'the website never waits for the rules');
  // (a new page on the same device keeps the answer)
  useRulesStorage(storage);
  assert.equal(needsRules(app), false);
  // (an answer to an older version of the rules, or a broken one, asks again)
  storage.setItem('fogcity.rules.v1', JSON.stringify({ version: '2020-01-01', at: '2020-01-01T00:00:00.000Z' }));
  useRulesStorage(storage);
  assert.equal(needsRules(app), true);
  storage.setItem('fogcity.rules.v1', '{not json');
  assert.equal(needsRules(app), true);
  stop();
  agreeToRules();
  assert.equal(heard, 1, 'a listener that stopped hears nothing');
});

test('with no storage (private mode) the answer lasts the page', (t) => {
  useRulesStorage(null);
  t.after(() => useRulesStorage(memoryStorage()));
  assert.equal(needsRules({ app: true }), true);
  agreeToRules();
  assert.equal(needsRules({ app: true }), false);
  useRulesStorage(null); // (a new page)
  assert.equal(needsRules({ app: true }), true);
});

test('the rules say there is no tolerance for offensive names or abuse, and point to all of them', () => {
  const text = RULES_TEXTS[RULES_VERSION];
  assert.ok(text, 'the current version has its words');
  assert.match(text, /We have no tolerance for offensive names or abuse/);
  assert.match(text, /reset a name that breaks these rules/);
  assert.match(text, /close the account of a player who abuses others/);
  assert.match(text, /report and hide any driver/);
  assert.equal(RULES_PAGE, 'https://fogcity.fun/support/#rules');
  assert.ok(Object.isFrozen(RULES_TEXTS));
});
