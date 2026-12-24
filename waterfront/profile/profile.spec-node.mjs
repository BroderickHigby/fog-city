// LC_ALL=C node --test waterfront/profile/profile.spec-node.mjs
// The leaderboard client (waterfront/profile): the board URL rule, the race watch, the client
// against a real loopback board, the local fallback when no board answers, reports, and the panel
// (Hide, Report, "Delete my online data") in a small fake DOM.
import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { boardSetup, boardUrl, createBoardClient, recordLocal, DEFAULT_BOARD_URL } from './api.mjs';
import { createRaceWatch, formatTime } from './watch.mjs';
import { CONSENT_TEXTS, CURRENT_CONSENT } from './consent.mjs';
import { REPORT_REASONS, createProfilePanel } from './panel.js';
import { attachProfile } from './index.js';
import { deleteOnlineData, deleteSummary, registerOnlineService } from '../online-safety/accounts.mjs';
import { hideDriver, isHidden, useHiddenStorage } from '../online-safety/hidden.mjs';
import { RULES_PAGE, RULES_VERSION, needsRules, rulesAgreed, useRulesStorage } from '../online-safety/rules.mjs';
import { startBoard } from '../../server/leaderboard/test/helpers.mjs';
import { REPORT_WHY } from '../../server/leaderboard/app.mjs';
import { COURSES } from '../../server/leaderboard/courses.mjs';
import { COURSES as RACE_COURSES } from '../race/courses.mjs';
import { RUN } from '../sticky/presidio-run.mjs';
import { courseRecord } from '../sticky/board.mjs';

function memoryStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), map: m };
}

test('the board URL: a page meta tag, a loopback ?boardUrl=, else the local default', () => {
  assert.equal(boardUrl(''), DEFAULT_BOARD_URL);
  assert.equal(boardUrl('?boardUrl=http://127.0.0.1:9999'), 'http://127.0.0.1:9999');
  assert.equal(boardUrl('?boardUrl=https://evil.example'), DEFAULT_BOARD_URL, 'a link cannot point the board elsewhere');
  assert.equal(boardUrl('', 'https://board.example/x'), 'https://board.example');
  assert.equal(boardUrl('', 'http://board.example'), DEFAULT_BOARD_URL, 'remote boards need https');
});

test('the race watch reports a start at the grid and one finish when the player crosses', () => {
  const w = createRaceWatch();
  const info = (phase, raceId, crossed) => ({ phase, raceId, course: { id: 'wharf' }, field: { crossed: crossed === undefined ? {} : { player: crossed } } });
  assert.deepEqual(w.update(info('idle', 0)), []);
  assert.deepEqual(w.update(info('grid', 1, 61.2)), [{ type: 'start', raceId: 1, courseId: 'wharf' }], 'a stale crossing at the grid is not a finish');
  assert.deepEqual(w.update(info('countdown', 1)), []);
  assert.deepEqual(w.update(info('racing', 1)), []);
  assert.deepEqual(w.update(info('racing', 1, 83.4567)), [{ type: 'finish', raceId: 1, courseId: 'wharf', ms: 83457 }]);
  assert.deepEqual(w.update(info('banner', 1, 83.4567)), []);
  assert.deepEqual(w.update(info('idle', 1, 83.4567)), []);
  assert.deepEqual(w.update(info('grid', 2)).map((e) => e.type), ['start']);
  assert.deepEqual(w.update(null), []);
  assert.equal(formatTime(83457), '1:23.46');
  assert.equal(formatTime(5000), '0:05.00');
  assert.equal(formatTime(59_999), '1:00.00');
});

test('the local opening can leave the banner between polls and still finish exactly once', () => {
  const watch = createRaceWatch();
  const racing = { phase: 'racing', raceId: 4, course: { id: 'opening' } };
  const idle = { ...racing, phase: 'idle', how: 'line', field: { crossed: { player: 152.25 } } };
  const finish = [{ type: 'finish', raceId: 4, courseId: 'opening', ms: 152250 }];
  assert.deepEqual(watch.update(idle), [], 'no observed race');
  watch.update(racing);
  assert.deepEqual(watch.update(idle), finish);
  assert.deepEqual(watch.update(idle), []);
  const atBanner = createRaceWatch();
  atBanner.update(racing);
  assert.deepEqual(atBanner.update({ ...idle, phase: 'banner' }), finish);
  assert.deepEqual(atBanner.update(idle), [], 'already recorded at the banner');
});

test('idle never credits a stale, cancelled, invalid or shared crossing', () => {
  const racing = { phase: 'racing', raceId: 4, course: { id: 'opening' } };
  const crossed = { field: { crossed: { player: 152.25 } } };
  for (const change of [
    { raceId: 5 }, { course: { id: 'north' } }, { how: null }, { how: 'forfeit' }, { how: 'time' },
    ...[0, -2, NaN, Infinity, null].map(player => ({ field: { crossed: { player } } })),
  ]) {
    const watch = createRaceWatch();
    watch.update(racing);
    assert.deepEqual(watch.update({ ...racing, phase: 'idle', how: 'line', ...crossed, ...change }), []);
  }
  const watch = createRaceWatch();
  const shared = { ...racing, course: { id: 'hills' } };
  watch.update(shared);
  assert.deepEqual(watch.update({ ...shared, phase: 'idle', how: 'line', ...crossed }), []);
  watch.update(racing);
  assert.deepEqual(watch.update({ ...racing, phase: 'banner', how: 'time', ...crossed }), []);
  // An accepted grid can retain the last race's crossing until the cars are placed.
  watch.update({ ...racing, phase: 'grid', ...crossed });
  assert.deepEqual(watch.update({ ...racing, phase: 'idle', how: null, ...crossed }), []);
});

test('which pages use the board: a hosted page that names it, a local page only with ?board=1', () => {
  const meta = { url: 'https://board.example', email: undefined };
  assert.deepEqual(boardSetup('', meta, 'fogcity.fun'), { on: true, base: 'https://board.example', email: false });
  assert.deepEqual(boardSetup('', { ...meta, email: 'on' }, 'fogcity.fun'), { on: true, base: 'https://board.example', email: true });
  assert.equal(boardSetup('?board=0', meta, 'fogcity.fun').on, false, '?board=0 turns it off');
  assert.equal(boardSetup('?perf=1', meta, 'fogcity.fun').on, false, 'hosted QA mode must not write public scores');
  assert.equal(boardSetup('?perf=1&board=1', meta, 'localhost').on, true, 'local QA works against an isolated board');
  assert.equal(boardSetup('', null, 'fogcity.fun').on, false, 'a hosted page with no board named');
  assert.equal(boardSetup('?board=1', null, 'fogcity.fun').on, false, 'a link cannot turn on a board the page does not name');
  assert.equal(boardSetup('', meta, '127.0.0.1').on, false, 'a page on this machine does not use the board by itself');
  assert.deepEqual(boardSetup('?board=1', meta, 'localhost'), { on: true, base: DEFAULT_BOARD_URL, email: true }, 'and never the public one');
  assert.equal(boardSetup('?board=1&boardUrl=http://127.0.0.1:9999', meta, '127.0.0.1').base, 'http://127.0.0.1:9999');
});

test('all gameplay IDs remain registered on the board', () => {
  // (and the Presidio run's loop time, sticky/presidio-run.mjs: a board course that is not a race course)
  assert.deepEqual(Object.keys(COURSES).sort(), [...RACE_COURSES.map(({ id }) => id), RUN.id].sort());
});

test('the northbound opening keeps a separate device best while other routes stay shared', () => {
  const shared = RACE_COURSES.map(({ id }) => courseRecord(id)).filter(r => r.shared);
  assert.deepEqual(Object.keys(COURSES).filter(id => id !== 'opening' && id !== RUN.id).sort(), shared.map(r => r.id).sort());
  const current = courseRecord('opening');
  assert.equal(current.shared, false);
  assert.notEqual(current.id, 'opening');
  const storage = memoryStorage();
  recordLocal(storage, 'opening', 65_000);
  assert.deepEqual(recordLocal(storage, current.id, 92_000), { best: 92_000, improved: true });
  assert.deepEqual(recordLocal(storage, 'opening', 72_000), { best: 65_000, improved: false });
});

test('opening the board and starting a race create only one player', async (t) => {
  const board = await startBoard();
  t.after(() => board.close());
  let creates = 0;
  const client = createBoardClient({ base: board.base, fetch: (...args) => {
    if (args[0].endsWith('/players') && args[1].method === 'POST') creates++;
    return fetch(...args);
  } });
  const [panel, race] = await Promise.all([client.ensurePlayer(), client.ensurePlayer()]);
  assert.equal(panel.ok, true);
  assert.equal(panel.data.id, race.data.id);
  assert.equal(creates, 1);
  assert.equal((await client.startRun('hills')).ok, true);
});

test('loading the page makes no player: only opening the board or a race does', async () => {
  const b = await startBoard();
  const storage = memoryStorage();
  const client = createBoardClient({ base: b.base, storage });
  const first = await client.signIn();
  assert.deepEqual([first.ok, first.fresh, first.data.name], [true, true, null]);
  assert.equal(storage.map.has('fogcity.board.v1'), false);
  assert.deepEqual(await client.startRun('north'), { offline: true }, 'no player, no run');
  const me = await client.ensurePlayer();
  assert.equal(me.ok, true);
  const back = await createBoardClient({ base: b.base, storage }).signIn();
  assert.deepEqual([back.ok, back.fresh, back.data.name], [true, undefined, me.data.name], 'a returning player is signed in');
  await client.deleteData();
  assert.equal((await client.signIn()).off, true);
  await b.close();
});

test('local fallback: no board answering, the game keeps a local name and local bests', async () => {
  const storage = memoryStorage();
  const client = createBoardClient({ base: 'http://127.0.0.1:9', storage, timeoutMs: 500 });
  const me = await client.ensurePlayer();
  assert.equal(me.offline, true);
  assert.match(me.data.name, /^FogRunner-\d{4}$/);
  assert.equal(client.online, false);
  assert.deepEqual(await client.startRun('north'), { offline: true });
  assert.deepEqual(recordLocal(storage, 'north', 90_000), { best: 90_000, improved: true });
  assert.deepEqual(recordLocal(storage, 'north', 95_000), { best: 90_000, improved: false });
  assert.deepEqual(recordLocal(storage, 'north', 80_000), { best: 80_000, improved: true });
  // (no fetch at all, and storage that throws, still do not break the game)
  const bare = createBoardClient({ fetch: null, storage: { getItem() { throw Error('blocked'); }, setItem() { throw Error('blocked'); }, removeItem() {} } });
  assert.equal((await bare.ensurePlayer()).offline, true);
});

test('the client against a real board: join, rename, race, email, delete my data', async () => {
  const b = await startBoard();
  const storage = memoryStorage();
  const client = createBoardClient({ base: b.base, storage });
  const me = await client.ensurePlayer();
  assert.equal(me.ok, true);
  assert.match(me.data.name, /-\d{4}$/);
  // (the identity survives a reload)
  const again = createBoardClient({ base: b.base, storage });
  assert.equal((await again.ensurePlayer()).data.id, me.data.id);

  assert.equal((await client.rename('Fog_Ace')).data.name, 'Fog_Ace');
  assert.equal(client.name, 'Fog_Ace');
  assert.equal((await client.rename('x')).ok, false);

  const start = await client.startRun('north');
  assert.equal(start.ok, true);
  const ms = COURSES.north.floorMs + 7000;
  b.advance(ms + 5000);
  const done = await client.finishRun(start.data.runToken, 'north', ms);
  assert.deepEqual([done.ok, done.data.rank, done.data.of, done.data.best.ms], [true, 1, 1, ms]);
  assert.equal((await client.top('north')).data.entries[0].name, 'Fog_Ace');

  const mail = await client.setEmail('me@example.com', CURRENT_CONSENT, CONSENT_TEXTS[CURRENT_CONSENT]);
  assert.equal(mail.data.email.status, 'pending');
  assert.equal(b.mailer.sent.length, 1);
  assert.equal((await client.removeEmail()).data.deleted, true);

  assert.equal((await client.deleteData()).ok, true);
  assert.equal(await b.store.getPlayer(me.data.id), null);
  assert.equal(client.off, true);
  assert.equal((await client.ensurePlayer()).off, true, 'no new player is made after a delete');
  assert.equal([...storage.map.keys()].some((k) => k === 'fogcity.board.v1'), false);
  client.join();
  assert.equal((await client.ensurePlayer()).ok, true, 'joining again makes a fresh player');
  await b.close();
});

// ------------------------------------------------------------------------------------- reports
/** A fetch that answers from a table ('METHOD /path' -> [status, body]) and keeps every request; anything else fails like no network. */
function fakeFetch(routes) {
  const sent = [];
  const fetch = async (url, init = {}) => {
    const path = new URL(url).pathname;
    sent.push({ to: init.method + ' ' + path, auth: init.headers?.authorization ?? null, body: init.body === undefined ? undefined : JSON.parse(init.body) });
    const answer = routes[init.method + ' ' + path];
    if (!answer) throw new TypeError('fetch failed');
    const [status, data] = answer;
    return { status, ok: status >= 200 && status < 300, json: async () => data };
  };
  return { fetch, sent };
}
const PLAYER = { id: 'p1', name: 'Fog-0001', token: 'p1.' + 's'.repeat(32) };

test('a report from a device with no player makes the player first, then sends the name, reason and place, signed', async () => {
  const { fetch, sent } = fakeFetch({ 'POST /players': [201, PLAYER], 'POST /reports': [200, { reported: true }] });
  const client = createBoardClient({ base: 'http://board.test', storage: memoryStorage(), fetch });
  assert.deepEqual(await client.report('Rude-Name', 'name', 'north'), { ok: true, data: { reported: true } });
  assert.deepEqual(sent.map((s) => s.to), ['POST /players', 'POST /reports']);
  assert.equal(sent[0].auth, null, 'making the player is not signed');
  assert.equal(sent[1].auth, 'Bearer ' + PLAYER.token);
  assert.deepEqual(sent[1].body, { name: 'Rude-Name', why: 'name', courseId: 'north' });
  assert.equal(client.name, PLAYER.name);
  // (the player is kept: later reports go straight out, with or without a place)
  await client.report('Rude-Name', 'cheating', 'daily');
  await client.report('Rude-Name', 'other');
  assert.deepEqual(sent.slice(2).map((s) => [s.to, s.body]), [
    ['POST /reports', { name: 'Rude-Name', why: 'cheating', courseId: 'daily' }],
    ['POST /reports', { name: 'Rude-Name', why: 'other' }],
  ]);
});

test('after "Delete my online data" a report sends nothing until the player joins again', async () => {
  const { fetch, sent } = fakeFetch({ 'POST /players': [201, PLAYER], 'DELETE /players/me': [200, { deleted: true }], 'POST /reports': [200, { reported: true }] });
  const client = createBoardClient({ base: 'http://board.test', storage: memoryStorage(), fetch });
  await client.ensurePlayer();
  assert.equal((await client.deleteData()).ok, true);
  const before = sent.length;
  assert.deepEqual(await client.report('Rude-Name', 'name', 'north'), { ok: false, message: 'Join the leaderboard to send a report.' });
  assert.equal(sent.length, before, 'no player is made and nothing is sent');
  client.join();
  assert.equal((await client.report('Rude-Name', 'name', 'north')).ok, true);
  assert.deepEqual(sent.slice(before).map((s) => s.to), ['POST /players', 'POST /reports']);
});

test('a report with no board answering is offline, with no player yet and with one', async () => {
  const none = fakeFetch({});
  assert.deepEqual(await createBoardClient({ storage: memoryStorage(), fetch: none.fetch }).report('Rude-Name', 'name', 'north'), { offline: true });
  assert.deepEqual(none.sent.map((s) => s.to), ['POST /players'], 'no report without a player');
  const storage = memoryStorage();
  storage.setItem('fogcity.board.v1', JSON.stringify(PLAYER));
  const down = fakeFetch({ 'POST /reports': [503, { error: 'busy' }] });
  assert.deepEqual(await createBoardClient({ storage, fetch: down.fetch }).report('Rude-Name', 'other'), { offline: true });
  assert.deepEqual(down.sent.map((s) => [s.to, s.auth]), [['POST /reports', 'Bearer ' + PLAYER.token]]);
});

test('while online play waits for the rules (inside the apps), the client makes no player, sends no report and starts no run', async () => {
  let waiting = true;
  const { fetch, sent } = fakeFetch({ 'POST /players': [201, PLAYER], 'POST /reports': [200, { reported: true }], 'POST /runs': [200, { runToken: 't' }], 'GET /courses/north/top': [200, { entries: [] }] });
  const client = createBoardClient({ base: 'http://board.test', storage: memoryStorage(), fetch, waits: () => waiting });
  assert.equal(client.off, true);
  assert.equal((await client.signIn()).off, true);
  assert.equal((await client.ensurePlayer()).off, true);
  assert.deepEqual(await client.report('Rude-Name', 'name', 'north'), { ok: false, message: 'Join the leaderboard to send a report.' });
  assert.deepEqual(await client.startRun('north'), { offline: true });
  assert.equal((await client.top('north')).ok, true, 'the lists stay readable');
  assert.deepEqual(sent.map((s) => s.to), ['GET /courses/north/top']);
  // (the player agreed)
  waiting = false;
  assert.equal(client.off, false);
  assert.equal((await client.ensurePlayer()).ok, true);
  assert.deepEqual(sent.map((s) => s.to), ['GET /courses/north/top', 'POST /players']);
});

test('reports against a real board: another driver\'s name goes in; one\'s own and a name nobody has are refused', async (t) => {
  const b = await startBoard();
  t.after(() => b.close());
  const other = await b.player();
  const client = createBoardClient({ base: b.base, storage: memoryStorage() });
  assert.deepEqual(await client.report(other.name, 'name', 'north'), { ok: true, data: { reported: true } });
  const own = await client.report(client.name, 'name');
  assert.deepEqual([own.ok, own.status, own.error], [false, 422, 'own_name']);
  const nobody = await client.report('Nobody-Here', 'other', 'daily');
  assert.deepEqual([nobody.ok, nobody.status, nobody.error], [false, 404, 'unknown_player']);
  assert.deepEqual((await b.store.reports(10)).map((r) => [r.reported, r.why, r.place]), [[other.name, 'name', 'course:north']]);
  // (the panel offers the reasons the board knows)
  assert.deepEqual(REPORT_REASONS.map((r) => r.why), [...REPORT_WHY]);
});

// ------------------------------------------------------------------------- the panel, in a fake DOM
/** Just enough DOM for the panel, its in-panel questions (online-safety/ask.js) and the results card. */
class FakeNode extends EventTarget {
  constructor(tag) { super(); Object.assign(this, { tag, children: [], parent: null, text: '', className: '', hidden: false }); }
  get textContent() { return this.text + this.children.map((c) => c.textContent).join(''); }
  set textContent(t) { this.replaceChildren(); this.text = String(t); }
  get value() { return this.picked ?? (this.tag === 'select' ? this.children[0]?.value ?? '' : ''); }
  set value(v) { this.picked = v; }
  get firstElementChild() { return this.children.find((c) => c.tag !== '#text') ?? null; }
  append(...nodes) { for (const n of nodes) this.put(typeof n === 'string' ? Object.assign(new FakeNode('#text'), { text: n }) : n, this.children.length); }
  put(node, at) { node.remove(); this.children.splice(at, 0, node); node.parent = this; }
  replaceChildren(...nodes) { for (const c of [...this.children]) c.remove(); this.text = ''; this.append(...nodes); }
  remove() { if (!this.parent) return; this.parent.children.splice(this.parent.children.indexOf(this), 1); this.parent = null; }
  after(node) { this.parent.put(node, this.parent.children.indexOf(this) + 1); }
  setAttribute(name, value) { if (name === 'role') this.role = String(value); }
  querySelector(selector) {
    const cls = /^:scope > \.([\w-]+)$/.exec(selector)?.[1];
    return cls ? this.children.find((c) => String(c.className).split(' ').includes(cls)) ?? null : null;
  }
  focus() {}
}
function fakeDocument() {
  const host = new FakeNode('div');
  return { head: new FakeNode('head'), body: new FakeNode('body'), host,
    createElement: (tag) => new FakeNode(tag), querySelector: (selector) => (selector === '#intro .start-panel' ? host : null) };
}
after(() => { delete globalThis.document; });

const tree = (n) => [n, ...n.children.flatMap(tree)];
const visible = (n) => { for (let x = n; x; x = x.parent) if (x.hidden) return false; return true; };
const buttonsIn = (n) => tree(n).filter((x) => x.tag === 'button' && visible(x));
/** Presses the one visible button with this label in `root`: returns what its handler returns. */
function press(root, label) {
  const found = buttonsIn(root).filter((b) => b.textContent === label);
  assert.equal(found.length, 1, 'one "' + label + '" button');
  return found[0].onclick();
}
const theList = (panel) => tree(panel).find((x) => x.tag === 'ol');
const rows = (panel) => theList(panel).children.map((li) => ({ li, cells: li.children.filter((c) => c.className !== 'acts').map((c) => c.textContent), acts: buttonsIn(li).map((b) => b.textContent) }));
const note = (panel) => tree(panel).find((x) => x.role === 'status').textContent;
const summaryText = (panel) => tree(panel).find((x) => x.tag === 'summary').textContent;
const askCard = (box) => box.children.find((c) => String(c.className).startsWith('fc-ask'));
async function until(ok, what = 'the panel') {
  for (const end = Date.now() + 3000; !ok();) {
    if (Date.now() > end) throw new Error('timed out waiting for ' + what);
    await new Promise((r) => setTimeout(r, 5));
  }
}

const ENTRIES = [{ rank: 1, name: 'Fast-1234', ms: 61_250 }, { rank: 2, name: 'Me-0001', ms: 70_000 }, { rank: 3, name: 'Slow-9999', ms: 80_000 }];
/** A board client that answers at once: `topAnswer` and `answer` (the report's) can be changed by the test. */
function fakeClient(entries = ENTRIES) {
  let off = false;
  const client = {
    calls: { top: [], reports: [] }, topAnswer: null, answer: { ok: true, data: { reported: true } },
    online: true,
    get name() { return off ? null : 'Me-0001'; },
    get off() { return off; },
    turnOff() { off = true; },
    join() { off = false; },
    signIn: async () => (off ? { off: true, data: { name: null, email: null } } : { ok: true, data: { name: 'Me-0001', email: null } }),
    ensurePlayer: () => client.signIn(),
    async top(id) { client.calls.top.push(id); return client.topAnswer ?? { ok: true, data: { entries } }; },
    async report(...args) { client.calls.reports.push(args); return client.answer; },
  };
  return client;
}
/** One list (the times), one summary and one status line in the panel, whatever question is open. */
function assertRoles(panel) {
  assert.deepEqual(['ol', 'ul', 'summary'].map((tag) => tree(panel).filter((x) => x.tag === tag).length), [1, 0, 1]);
  assert.deepEqual(['list', 'status'].map((role) => tree(panel).filter((x) => x.role === role).length), [0, 1]);
}
/** The panel in a fresh fake page with an empty hidden list, opened (the toggle loads the profile and the list). */
async function openPanel(client) {
  globalThis.document = fakeDocument();
  useHiddenStorage(memoryStorage());
  const panel = createProfilePanel({ client, courses: [{ id: 'north', name: 'North' }, { id: 'hills', name: 'Hills' }], host: document.host });
  panel.element.open = true;
  panel.element.dispatchEvent(new Event('toggle'));
  await until(() => theList(panel.element).children.length > 0);
  return panel;
}

test('the fastest times: Hide and Report on other drivers\' rows only; a hidden name redraws as Hidden driver with Show', async () => {
  const client = fakeClient();
  const { element: panel } = await openPanel(client);
  assert.equal(summaryText(panel), 'Leaderboard · Me-0001');
  assert.deepEqual(rows(panel).map((r) => [r.cells, r.acts]), [
    [['#1', 'Fast-1234', '1:01.25'], ['Hide', 'Report']],
    [['#2', 'Me-0001', '1:10.00'], []],
    [['#3', 'Slow-9999', '1:20.00'], ['Hide', 'Report']],
  ]);
  assert.equal(rows(panel)[1].li.className, 'me');
  // (tests/e2e/waterfront-touch-layout.spec.ts finds these by role: still one list, one status line and one summary)
  assertRoles(panel);

  const asked = client.calls.top.length;
  press(rows(panel)[0].li, 'Hide');
  assert.equal(note(panel), 'Fast-1234 is hidden.');
  assert.deepEqual([rows(panel)[0].cells, rows(panel)[0].acts, rows(panel)[0].li.className], [['#1', 'Hidden driver', '1:01.25'], ['Show'], 'hidden-name']);
  assert.equal(isHidden({ name: 'fast_1234' }), true, 'case and separators do not count');
  assert.equal(client.calls.top.length, asked, 'redrawn from the last answer, not asked again');
  press(rows(panel)[0].li, 'Show');
  assert.equal(note(panel), 'Fast-1234 is shown again.');
  assert.deepEqual(rows(panel)[0].acts, ['Hide', 'Report']);
  // (a driver hidden in another panel, the Multiplayer one with its account id, is hidden here too)
  hideDriver({ pid: 'mp-account-1', name: 'Slow-9999' });
  assert.deepEqual(rows(panel)[2].cells, ['#3', 'Hidden driver', '1:20.00']);
  assert.equal(client.calls.top.length, asked);
});

test('the empty and offline lists keep their one line and no buttons', async () => {
  const client = fakeClient([]);
  const p = await openPanel(client);
  const list = theList(p.element);
  assert.equal(list.textContent, 'No times yet. Be the first.');
  assert.equal(buttonsIn(list).length, 0);
  client.topAnswer = { offline: true };
  await p.showTop();
  assert.deepEqual([list.textContent, buttonsIn(list).length], ['Board offline.', 0]);
  client.topAnswer = { ok: false, message: 'Unknown course.' };
  await p.showTop();
  assert.deepEqual([list.textContent, buttonsIn(list).length], ['No list now.', 0]);
});

test('a list that comes back after the panel was closed is not drawn; opening the panel again loads it afresh', async () => {
  // (2026-12-14: a list asked for when the panel opened came back after its test ended and the page was gone)
  const client = fakeClient();
  const p = await openPanel(client);
  const names = () => rows(p.element).map((r) => r.cells[1]);
  assert.deepEqual(names(), ['Fast-1234', 'Me-0001', 'Slow-9999']);
  let answer;
  client.top = (id) => { client.calls.top.push(id); return new Promise((resolve) => { answer = resolve; }); };
  const pending = p.showTop();
  p.element.open = false;
  answer({ ok: true, data: { entries: [] } });
  await pending;
  assert.deepEqual(names(), ['Fast-1234', 'Me-0001', 'Slow-9999'], 'the closed panel keeps the list it showed');
  client.top = async (id) => { client.calls.top.push(id); return { ok: true, data: { entries: [] } }; };
  p.element.open = true;
  p.element.dispatchEvent(new Event('toggle'));
  await until(() => theList(p.element).textContent === 'No times yet. Be the first.', 'the list loaded again');
});

test('Report asks why right under the list, sends the name, reason and course, then hides the name', async () => {
  const client = fakeClient();
  const { element: panel } = await openPanel(client);
  const list = theList(panel);
  list.after(new FakeNode('div')); // (the ghost choice, waterfront/ghost, hangs its row under the list)
  const box = () => list.parent.children[list.parent.children.indexOf(list) + 1];

  let pending = press(rows(panel)[2].li, 'Report');
  const card = askCard(box());
  assert.ok(card, 'the question sits right under the list');
  assert.equal(card.children[0].textContent, 'Report Slow-9999. Why?');
  assert.deepEqual(buttonsIn(card).map((b) => b.textContent), ['Offensive name', 'Cheating', 'Other', 'Cancel']);
  assertRoles(panel);
  press(card, 'Cancel');
  await pending;
  assert.deepEqual(client.calls.reports, []);
  assert.equal(askCard(box()), undefined);

  pending = press(rows(panel)[2].li, 'Report');
  press(askCard(box()), 'Cheating');
  await pending;
  assert.deepEqual(client.calls.reports, [['Slow-9999', 'cheating', 'north']]);
  assert.equal(note(panel), 'Thanks. We aim to review every report within one day. You will not see this name again.');
  assert.deepEqual(rows(panel)[2].cells, ['#3', 'Hidden driver', '1:20.00']);

  // (a report the board did not take says why and hides nobody)
  client.answer = { offline: true };
  pending = press(rows(panel)[0].li, 'Report');
  press(askCard(box()), 'Offensive name');
  await pending;
  assert.equal(note(panel), 'Board offline. Try again later.');
  client.answer = { ok: false, status: 429, error: 'rate_limited', message: 'Too many requests. Try again soon.' };
  pending = press(rows(panel)[0].li, 'Report');
  press(askCard(box()), 'Other');
  await pending;
  assert.equal(note(panel), 'Too many requests. Try again soon.');
  assert.equal(isHidden({ name: 'Fast-1234' }), false);
  assert.deepEqual(client.calls.reports.slice(1), [['Fast-1234', 'name', 'north'], ['Fast-1234', 'other', 'north']]);
});

test('"Delete my online data" asks in the panel, deletes every online account and says what went', async (t) => {
  const client = fakeClient();
  const { element: panel } = await openPanel(client);
  const removed = [];
  let multiplayer = { offline: true };
  const offs = [
    registerOnlineService('leaderboard', { label: 'your leaderboard player (name, times, ghosts, email)', remove: async () => { removed.push('leaderboard'); client.turnOff(); return { ok: true }; } }),
    registerOnlineService('multiplayer', { label: 'your multiplayer account (driver name, races, reports about you)', remove: async () => { removed.push('multiplayer'); return multiplayer; } }),
  ];
  t.after(() => { for (const off of offs) off(); });
  const shown = (label) => buttonsIn(panel).some((b) => b.textContent === label);
  const noteNode = tree(panel).find((x) => x.role === 'status');
  const box = noteNode.parent.children[noteNode.parent.children.indexOf(noteNode) - 1]; // (the question goes under the buttons)

  let pending = press(panel, 'Delete my online data');
  const card = askCard(box);
  assert.equal(card.children[0].textContent, 'Delete your online data from the game servers: your leaderboard name, times, ghosts and email, and your multiplayer account? This cannot be undone.');
  assert.deepEqual(buttonsIn(card).map((b) => b.textContent), ['Delete my data', 'Cancel']);
  assertRoles(panel);
  press(card, 'Cancel');
  await pending;
  assert.deepEqual(removed, []);

  // (the leaderboard goes; the multiplayer server does not answer, so the button stays to try again)
  pending = press(panel, 'Delete my online data');
  press(askCard(box), 'Delete my data');
  await pending;
  assert.deepEqual(removed, ['leaderboard', 'multiplayer']);
  assert.equal(note(panel), 'Deleted your leaderboard player (name, times, ghosts, email). Not deleted yet: your multiplayer account (driver name, races, reports about you). The server did not answer. Try again in a moment.');
  assert.equal(summaryText(panel), 'Leaderboard · not joined');
  assert.deepEqual([shown('Join the leaderboard'), shown('Delete my online data')], [true, true]);

  multiplayer = { ok: true };
  pending = press(panel, 'Delete my online data');
  press(askCard(box), 'Delete my data');
  await pending;
  assert.equal(note(panel), 'Deleted your leaderboard player (name, times, ghosts, email) and your multiplayer account (driver name, races, reports about you). To play online again, join the lobby or the leaderboard.');
  assert.deepEqual([shown('Join the leaderboard'), shown('Delete my online data')], [true, false]);
});

/** Pretends that the page runs inside the apps (online-safety/accounts.mjs inApp), with `search`; undone after the test. */
function insideApps(t, search = '?analytics=off', hostname = 'local') {
  Object.defineProperty(globalThis, 'location', { value: { protocol: 'fogcity-game:', search, hostname }, configurable: true, writable: true });
  const rules = memoryStorage();
  useRulesStorage(rules);
  t.after(() => { delete globalThis.location; useRulesStorage(memoryStorage()); });
  return rules;
}
const rulesCard = (panel) => tree(panel).find((x) => x.className === 'fc-ask') ?? null;

test('inside the apps, Join the leaderboard asks the rules first: Not now makes no player, Agree and play online joins', async (t) => {
  const rules = insideApps(t);
  const client = fakeClient();
  const signIn = client.signIn;
  client.signIn = async () => (needsRules() ? { off: true, data: { name: null, email: null } } : signIn());
  Object.defineProperty(client, 'off', { get: () => needsRules() });
  const { element: panel } = await openPanel(client);
  assert.equal(summaryText(panel), 'Leaderboard · not joined');
  const first = press(panel, 'Join the leaderboard');
  const card = rulesCard(panel);
  assert.ok(card, 'the rules are asked in the panel');
  assert.equal(card.children[0].textContent, 'Rules for online play');
  assert.match(card.textContent, /We have no tolerance for offensive names or abuse/);
  const link = tree(card).find((x) => x.tag === 'a');
  assert.deepEqual([link.href, link.target, link.rel, link.textContent], [RULES_PAGE, '_blank', 'noopener', 'Read all the rules']);
  assert.deepEqual(buttonsIn(card).map((b) => b.textContent), ['Agree and play online', 'Not now']);
  press(card, 'Not now');
  await first;
  assert.equal(rulesCard(panel), null, 'the question is gone');
  assert.deepEqual([rulesAgreed(), rules.map.has('fogcity.rules.v1'), summaryText(panel)], [false, false, 'Leaderboard · not joined']);
  const again = press(panel, 'Join the leaderboard');
  press(rulesCard(panel), 'Agree and play online');
  await again;
  await until(() => summaryText(panel) === 'Leaderboard · Me-0001', 'the player');
  assert.equal(rulesAgreed(), true);
  assert.equal(JSON.parse(rules.map.get('fogcity.rules.v1')).version, RULES_VERSION);
  assert.equal(rulesCard(panel), null);
});

test('inside the apps the page makes no leaderboard player until the player agrees to the rules', async (t) => {
  const b = await startBoard();
  globalThis.document = fakeDocument();
  globalThis.localStorage = memoryStorage();
  insideApps(t, '?board=1&boardUrl=' + encodeURIComponent(b.base), 'localhost');
  useHiddenStorage(memoryStorage());
  const page = attachProfile({ race: { info: () => ({ phase: 'idle' }) }, pollMs: 60_000 });
  t.after(async () => {
    page.stop();
    registerOnlineService('leaderboard', { label: '', remove: async () => ({ ok: true }) })(); // (takes this page's leaderboard off the list)
    delete globalThis.localStorage;
    await b.close();
  });
  const panel = page.panel.element;
  panel.open = true;
  panel.dispatchEvent(new Event('toggle'));
  await until(() => summaryText(panel) === 'Leaderboard · not joined', 'the panel, not joined');
  assert.equal(localStorage.getItem('fogcity.board.v1'), null, 'no player on this device');
  const pending = press(panel, 'Join the leaderboard');
  press(rulesCard(panel), 'Agree and play online');
  await pending;
  await until(() => /-\d{4}$/.test(summaryText(panel)), 'the new player');
  assert.ok(JSON.parse(localStorage.getItem('fogcity.board.v1')).token, 'the player is made once the player agreed');
});

/** The game page with its leaderboard (index.js attachProfile) against board `b`, its player made by opening the panel. */
async function boardPage(t, b) {
  globalThis.document = fakeDocument();
  Object.assign(globalThis, { localStorage: memoryStorage(), location: { search: '?board=1&boardUrl=' + encodeURIComponent(b.base), hostname: 'localhost' } });
  useHiddenStorage(memoryStorage());
  const page = attachProfile({ race: { info: () => ({ phase: 'idle' }) }, pollMs: 60_000 });
  t.after(async () => {
    page.stop();
    registerOnlineService('leaderboard', { label: '', remove: async () => ({ ok: true }) })(); // (takes this page's leaderboard off the list)
    delete globalThis.localStorage;
    delete globalThis.location;
    await b.close();
  });
  const panel = page.panel.element;
  await until(() => summaryText(panel) === 'Leaderboard · fastest times', 'the page to load with no player');
  panel.open = true;
  panel.dispatchEvent(new Event('toggle'));
  await until(() => /-\d{4}$/.test(summaryText(panel)), 'the new player');
  return { page, panel, me: JSON.parse(localStorage.getItem('fogcity.board.v1')) };
}

test('the leaderboard on the page: report a name on the list, then "Delete my online data" removes the player from the board', async (t) => {
  const b = await startBoard();
  // (another driver with a time on the north course)
  const other = await b.player();
  const run = await b.req('POST', '/runs', { token: other.token, body: { courseId: 'north' } });
  const ms = COURSES.north.floorMs + 7000;
  b.advance(ms + 5000);
  assert.equal((await b.req('POST', '/runs/finish', { token: other.token, body: { runToken: run.data.runToken, courseId: 'north', timeMs: ms } })).status, 200);

  const { page, panel, me } = await boardPage(t, b);
  const course = tree(panel).find((x) => x.tag === 'select' && x.ariaLabel === 'Race course');
  course.value = 'north';
  course.dispatchEvent(new Event('change'));
  await until(() => rows(panel).some((r) => r.cells[1] === other.name), 'the north list');

  const list = theList(panel);
  const pending = press(rows(panel)[0].li, 'Report');
  press(askCard(list.parent.children[list.parent.children.indexOf(list) + 1]), 'Offensive name');
  await pending;
  assert.equal(note(panel), 'Thanks. We aim to review every report within one day. You will not see this name again.');
  assert.deepEqual((await b.store.reports(10)).map((r) => [r.reported, r.why, r.place]), [[other.name, 'name', 'course:north']]);
  assert.deepEqual(rows(panel)[0].cells, ['#1', 'Hidden driver', formatTime(ms)]);

  // (as when the Multiplayer panel's button runs it: this panel is closed and catches up)
  panel.open = false;
  const result = await deleteOnlineData();
  assert.equal(deleteSummary(result), 'Deleted your leaderboard player (name, times, ghosts, email). To play online again, join the lobby or the leaderboard.');
  assert.equal(await b.store.getPlayer(me.id), null);
  assert.equal(localStorage.getItem('fogcity.board.v1'), null);
  assert.equal(page.client.off, true);
  assert.equal(summaryText(panel), 'Leaderboard · not joined');
  assert.deepEqual(['Join the leaderboard', 'Delete my online data'].map((label) => buttonsIn(panel).some((x) => x.textContent === label)), [true, false]);
});

test('"Delete my online data" when the board already forgot the player (deleted in review): this device is cleared too', async (t) => {
  const b = await startBoard();
  const { page, panel, me } = await boardPage(t, b);
  panel.open = false;
  await b.store.deletePlayer(me.id);
  const result = await deleteOnlineData();
  assert.equal(result.ok, true);
  assert.equal(localStorage.getItem('fogcity.board.v1'), null);
  assert.equal(page.client.off, true);
  assert.equal(summaryText(panel), 'Leaderboard · not joined');
});

test('a run is not lost with one lost call: the start and the finish are sent again, and a lost answer is looked up', async () => {
  const board = await startBoard();
  try {
    let lose = [];
    // lose: per call, 'call' (never arrives) or 'answer' (arrives, but its answer is lost)
    const flaky = async (url, init) => {
      const what = init.method === 'POST' && url.includes('/runs') ? lose.shift() : null;
      if (what === 'call') throw Error('lost');
      const res = await fetch(url, init);
      if (what === 'answer') { await res.text(); throw Error('lost'); }
      return res;
    };
    const client = createBoardClient({ base: board.base, storage: memoryStorage(), fetch: flaky, retryMs: 1 });
    await client.ensurePlayer();
    const play = async (ms) => { const run = await client.startRun('wharf'); assert.ok(run.ok); board.advance(ms); return client.finishRun(run.data.runToken, 'wharf', ms); };

    lose = ['call', null, 'call', 'call'];
    const first = await play(90_000);
    assert.deepEqual([first.ok, first.data.improved, first.data.rank], [true, true, 1]);
    lose = [null, 'answer'];
    const second = await play(80_000);
    assert.deepEqual([second.ok, second.data.improved, second.data.best.ms], [true, true, 80_000], 'the board had it already');
    lose = [null, 'answer'];
    const slower = await play(85_000);
    assert.deepEqual([slower.ok, slower.data.improved, slower.data.best.ms], [true, false, 80_000]);
    lose = [null, 'answer'];
    assert.equal((await play(10_000)).ok, false, 'a refused time stays refused');
    lose = [null, 'call', 'call', 'call', 'call'];
    assert.equal((await play(70_000)).offline, true, 'a board that stays away is offline');
  } finally { await board.close(); }
});
