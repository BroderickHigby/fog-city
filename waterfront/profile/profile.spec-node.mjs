// LC_ALL=C node --test waterfront/profile/profile.spec-node.mjs
// The leaderboard client (waterfront/profile): the board URL rule, the race watch, the client
// against a real loopback board, and the local fallback when no board answers.
import assert from 'node:assert/strict';
import test from 'node:test';
import { boardUrl, createBoardClient, recordLocal, DEFAULT_BOARD_URL } from './api.mjs';
import { createRaceWatch, formatTime } from './watch.mjs';
import { CONSENT_TEXTS, CURRENT_CONSENT } from './consent.mjs';
import { startBoard } from '../../server/leaderboard/test/helpers.mjs';
import { COURSES } from '../../server/leaderboard/courses.mjs';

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
