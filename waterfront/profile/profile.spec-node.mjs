// LC_ALL=C node --test waterfront/profile/profile.spec-node.mjs
// The leaderboard client (waterfront/profile): the board URL rule, the race watch, the client
// against a real loopback board, and the local fallback when no board answers.
import assert from 'node:assert/strict';
import test from 'node:test';
import { boardSetup, boardUrl, createBoardClient, recordLocal, DEFAULT_BOARD_URL } from './api.mjs';
import { createRaceWatch, formatTime } from './watch.mjs';
import { CONSENT_TEXTS, CURRENT_CONSENT } from './consent.mjs';
import { startBoard } from '../../server/leaderboard/test/helpers.mjs';
import { COURSES } from '../../server/leaderboard/courses.mjs';
import { COURSES as RACE_COURSES } from '../race/courses.mjs';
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
  assert.deepEqual(Object.keys(COURSES).sort(), RACE_COURSES.map(({ id }) => id).sort());
});

test('the northbound opening keeps a separate device best while other routes stay shared', () => {
  const shared = RACE_COURSES.map(({ id }) => courseRecord(id)).filter(r => r.shared);
  assert.deepEqual(Object.keys(COURSES).filter(id => id !== 'opening').sort(), shared.map(r => r.id).sort());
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
