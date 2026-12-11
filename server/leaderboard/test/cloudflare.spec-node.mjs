// The hosted board: the D1 store against the store contract's key points, the run-token key and
// the shared rate windows, and the Worker (cloudflare/worker.mjs) driven with real Request objects.
import assert from 'node:assert/strict';
import test from 'node:test';
import worker from '../cloudflare/worker.mjs';
import { nameKey } from '../names.mjs';
import { DEFAULT_RATES } from '../rate-limit.mjs';
import { STORE_METHODS } from '../store/interface.mjs';
import { openD1Store } from '../store/d1.mjs';
import { fakeD1 } from './fake-d1.mjs';

const GAME = 'https://game.example';
const env = () => ({ DB: fakeD1(), ALLOWED_ORIGINS: GAME });

async function call(e, method, path, { body, token, headers = {} } = {}) {
  const h = { 'cf-connecting-ip': '203.0.113.9', ...headers };
  if (body !== undefined) h['content-type'] = 'application/json';
  if (token) h.authorization = 'Bearer ' + token;
  const res = await worker.fetch(new Request('https://board.example' + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) }), e);
  const text = await res.text();
  let data = text;
  try { data = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, data, headers: res.headers };
}

test('the D1 store keeps the interface contract', async () => {
  const s = openD1Store(fakeD1());
  for (const m of STORE_METHODS) assert.equal(typeof s[m], 'function', m);
  const p = (id, name) => ({ id, name, nameKey: nameKey(name), secretHash: 'h' + id, createdAt: 1 });
  await s.createPlayer(p('a', 'Alpha'));
  await s.createPlayer(p('b', 'Bravo'));
  await assert.rejects(s.createPlayer(p('c', 'ALPHA')), { code: 'name_taken' });
  await assert.rejects(s.renamePlayer('b', 'alpha', 'alpha'), { code: 'name_taken' });
  assert.deepEqual(await s.getPlayer('a'), p('a', 'Alpha'));
  assert.equal(await s.getPlayer('nope'), null);
  await s.issueRun({ id: 'r1', playerId: 'a', courseId: 'north', issuedAt: 10 });
  assert.deepEqual(await s.claimRun('r1', 20), { id: 'r1', playerId: 'a', courseId: 'north', issuedAt: 10, usedAt: 20 });
  assert.equal(await s.claimRun('r1', 21), null);
  assert.equal(await s.claimRun('nope', 21), null);
  assert.deepEqual(await s.saveBest({ playerId: 'a', courseId: 'north', ms: 500, at: 1 }), { improved: true, best: { playerId: 'a', courseId: 'north', ms: 500, at: 1 } });
  assert.equal((await s.saveBest({ playerId: 'a', courseId: 'north', ms: 600, at: 2 })).improved, false);
  await s.saveBest({ playerId: 'b', courseId: 'north', ms: 400, at: 3 });
  assert.deepEqual(await s.rankOf('north', 500), { rank: 2, of: 2 });
  assert.deepEqual(await s.top('north', 5), [{ rank: 1, name: 'Bravo', ms: 400, at: 3 }, { rank: 2, name: 'Alpha', ms: 500, at: 1 }]);
  await s.issueRun({ id: 'old', playerId: 'b', courseId: 'north', issuedAt: 1 });
  assert.equal(await s.pruneRuns(5), 1);
  const day = '2026-11-30';
  const best = (playerId, totalCents, at) => ({ playerId, day, totalCents, parts: { fares: totalCents, race: 0 }, at });
  assert.deepEqual(await s.saveDailyBest(best('a', 500, 10)), { improved: true, best: best('a', 500, 10) });
  assert.deepEqual(await s.saveDailyBest(best('a', 500, 12)), { improved: false, best: best('a', 500, 10) });
  await s.saveDailyBest(best('b', 500, 11));
  assert.deepEqual(await s.dailyTop(day, 20), [{ rank: 1, name: 'Alpha', totalCents: 500 }, { rank: 2, name: 'Bravo', totalCents: 500 }]);
  assert.deepEqual(await s.dailyRankOf(await s.getDailyBest('b', day)), { rank: 2, players: 2 });
  assert.deepEqual((await s.dailyHistory('a', '2026-12-02', 10)).map((r) => r.day), [day]);
  await s.putEmail({ playerId: 'a', email: 'a@x.test', status: 'pending', consentAt: 5, consentVersion: 'v', confirmHash: 'c', unsubscribeHash: 'u' });
  assert.equal((await s.getEmail('a')).status, 'pending');
  assert.equal(await s.confirmEmail('c', 9), true);
  assert.equal(await s.confirmEmail('c', 9), false);
  assert.equal(await s.unsubscribe('u'), true);
  assert.equal(await s.getEmail('a'), null);
  assert.equal(await s.deletePlayer('a'), true);
  assert.equal(await s.getBest('a', 'north'), null);
  assert.equal(await s.getDailyBest('a', day), null);
  assert.equal(await s.deletePlayer('a'), false);
});

test('the run-token key is made once and every instance reads the same one', async () => {
  const db = fakeD1();
  const first = await openD1Store(db).metaOnce('run_secret', () => 'one');
  const second = await openD1Store(db).metaOnce('run_secret', () => 'two');
  assert.deepEqual([first, second], ['one', 'one']);
});

test('a shared rate window counts across instances and starts again when it is over', async () => {
  const db = fakeD1(), rule = { limit: 2, windowMs: 1000 };
  const a = openD1Store(db), b = openD1Store(db);
  assert.equal(await a.hitWindow('create:ip', rule, 0), null);
  assert.equal(await b.hitWindow('create:ip', rule, 100), null);
  assert.equal(await a.hitWindow('create:ip', rule, 200), 1, 'the third in the window waits to its end');
  assert.equal(await b.hitWindow('create:other', rule, 200), null, 'another key has its own window');
  assert.equal(await a.hitWindow('create:ip', rule, 1000), null, 'a new window');
  assert.equal(await a.pruneWindows(5000), 2);
});

test('the Worker: a player, a race time, the top list and delete', async () => {
  const e = env();
  assert.deepEqual((await call(e, 'GET', '/health')).data, { ok: true });
  const made = await call(e, 'POST', '/players', { headers: { origin: GAME } });
  assert.equal(made.status, 201);
  assert.equal(made.headers.get('access-control-allow-origin'), GAME);
  const { token, name } = made.data;
  assert.equal((await call(e, 'GET', '/players/me', { token })).data.name, name);
  const renamed = await call(e, 'PATCH', '/players/me', { token, body: { name: 'Fog_Tester' } });
  assert.equal(renamed.data.name, 'Fog_Tester');
  const run = await call(e, 'POST', '/runs', { token, body: { courseId: 'wharf' } });
  assert.equal(run.status, 201);
  // (a time longer than the wall clock since the token is refused: the board's own check)
  const early = await call(e, 'POST', '/runs/finish', { token, body: { runToken: run.data.runToken, courseId: 'wharf', timeMs: 40_000 } });
  assert.deepEqual([early.status, early.data.error], [422, 'too_fast']);
  const again = await call(e, 'POST', '/runs/finish', { token, body: { runToken: run.data.runToken, courseId: 'wharf', timeMs: 40_000 } });
  assert.deepEqual([again.status, again.data.error], [409, 'token_used']);
  assert.deepEqual((await call(e, 'GET', '/courses/wharf/top')).data, { courseId: 'wharf', entries: [] });
  assert.equal((await call(e, 'GET', '/daily')).status, 200);
  assert.deepEqual((await call(e, 'DELETE', '/players/me', { token })).data, { deleted: true });
  assert.equal((await call(e, 'GET', '/players/me', { token })).status, 401);
});

test('the Worker: other pages are refused, preflight answers, and email is off', async () => {
  const e = env();
  assert.equal((await call(e, 'GET', '/health', { headers: { origin: 'https://evil.example' } })).status, 403);
  const pre = await call(e, 'OPTIONS', '/players', { headers: { origin: GAME } });
  assert.equal(pre.status, 204);
  assert.match(pre.headers.get('access-control-allow-methods'), /PATCH/);
  const { token } = (await call(e, 'POST', '/players')).data;
  const mail = await call(e, 'PUT', '/players/me/email', { token, body: { email: 'a@x.test', consent: true } });
  assert.deepEqual([mail.status, mail.data.error], [503, 'email_off']);
  const big = await call(e, 'PATCH', '/players/me', { token, body: { name: 'x'.repeat(5000) } });
  assert.equal(big.status, 413);
  assert.equal((await call(e, 'GET', '/nope')).status, 404);
});

test('the Worker: new players are limited for each address across instances', async () => {
  const e = env();
  for (let i = 0; i < DEFAULT_RATES.create.limit; i++) assert.equal((await call(e, 'POST', '/players')).status, 201);
  const refused = await call(e, 'POST', '/players');
  assert.equal(refused.status, 429);
  assert.ok(Number(refused.headers.get('retry-after')) > 0);
  assert.equal((await call(e, 'POST', '/players', { headers: { 'cf-connecting-ip': '198.51.100.7' } })).status, 201, 'another address is not held back');
  await worker.scheduled({}, e);
});

test('the Worker: a desktop link waits while there is no mail service, and the hourly run mails it once one is set', async () => {
  const e = env();
  const asked = await call(e, 'POST', '/desktop-link', { body: { email: 'rider@example.com', consentVersion: '2026-12-04', notify: true }, headers: { origin: GAME } });
  assert.deepEqual([asked.status, asked.data], [202, { accepted: true, mailing: false }]);
  await worker.scheduled({}, e);
  const store = openD1Store(e.DB);
  assert.equal((await store.pendingDesktopLinks(10, 5)).length, 1);

  // (the same database, now with a Cloudflare Email Service binding: a new instance in real life)
  const sent = [];
  const withMail = { ...e, EMAIL: { async send(m) { sent.push(m); return { messageId: 'm1' }; } }, MAIL_FROM: 'Fog City <play@fogcity.fun>' };
  await worker.scheduled({}, withMail);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, 'rider@example.com');
  assert.deepEqual(sent[0].from, { email: 'play@fogcity.fun', name: 'Fog City' });
  // (the remove-me link points at this Worker's own address, which the first request recorded)
  assert.match(sent[0].headers['List-Unsubscribe'], /^<https:\/\/board\.example\/email\/unsubscribe\?token=[\w-]+>$/);
  assert.deepEqual(await store.pendingDesktopLinks(10, 5), []);
  await worker.scheduled({}, withMail);
  assert.equal(sent.length, 1);
});
