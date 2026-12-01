// node --test server/leaderboard/test/
// The pieces under the app: names and the profanity filter, run tokens, the rate limiter, the
// config, the store contract, and the consent text the client shows.
import assert from 'node:assert/strict';
import test from 'node:test';
import { CONSENT_TEXTS, CURRENT_CONSENT } from '../consent.mjs';
import * as clientConsent from '../../../waterfront/profile/consent.mjs';
import { readConfig } from '../config.mjs';
import { friendlyName, isProfane, nameKey, nameProblem } from '../names.mjs';
import { createRateLimiter } from '../rate-limit.mjs';
import { readRun, signRun } from '../tokens.mjs';
import { STORE_METHODS } from '../store/interface.mjs';
import { openSqliteStore } from '../store/sqlite.mjs';

test('the client shows exactly the consent text the server stores', () => {
  assert.deepEqual(clientConsent.CONSENT_TEXTS, CONSENT_TEXTS);
  assert.equal(clientConsent.CURRENT_CONSENT, CURRENT_CONSENT);
});

test('friendly names look like FogRunner-4821, pass the rename rules and are never profane', () => {
  for (let i = 0; i < 12; i++) {
    const name = friendlyName((n) => (n === 10_000 ? 4821 : i % n));
    assert.match(name, /^[A-Za-z]+-4821$/);
    assert.equal(nameProblem(name), null, name);
  }
  assert.match(friendlyName((n) => (n === 10_000 ? 5 : 0)), /-0005$/);
});

test('the profanity filter folds case, separators, letter swaps and doubled letters', () => {
  for (const bad of ['fuck', 'FuCk3r', 'f_u-c_k', 'sh1t', 'b1tch', 'a$$hole', 'phuck'.replace('ph', 'f'), 'n4zi', 'shhiiit'])
    assert.ok(isProfane(bad), bad);
  for (const fine of ['FogRunner', 'Bay_Cruiser', 'Pier39Racer', 'GoldenGlider', 'MarinaDash'])
    assert.ok(!isProfane(fine), fine);
  assert.equal(nameKey('Bay_Cruiser'), nameKey('baycruiser'));
  assert.equal(nameKey('Bay-Cruiser'), nameKey('BAY_CRUISER'));
});

test('run tokens verify only with the right secret and unchanged contents', () => {
  const run = { id: 'run1', playerId: 'p1', courseId: 'north', issuedAt: 1000 };
  const token = signRun('s'.repeat(40), run);
  assert.deepEqual(readRun('s'.repeat(40), token), run);
  assert.equal(readRun('t'.repeat(40), token), null);
  assert.equal(readRun('s'.repeat(40), token + 'x'), null);
  assert.equal(readRun('s'.repeat(40), token + '.x'), null);
  assert.equal(readRun('s'.repeat(40), 'a.b'), null);
  assert.equal(readRun('s'.repeat(40), 42), null);
});

test('the rate limiter counts per bucket and key and resets after its window', () => {
  let t = 0;
  const rl = createRateLimiter({ a: { limit: 2, windowMs: 1000 } }, () => t);
  assert.equal(rl.hit('a', 'x'), null);
  assert.equal(rl.hit('a', 'x'), null);
  assert.equal(rl.hit('a', 'x'), 1);
  assert.equal(rl.hit('a', 'y'), null, 'another key');
  t = 1001;
  assert.equal(rl.hit('a', 'x'), null);
  assert.throws(() => rl.hit('nope', 'x'));
});

test('config: safe local defaults, a random secret when none is set, and a hard stop in production', () => {
  const warnings = [];
  const c = readConfig({}, (w) => warnings.push(w));
  assert.equal(c.port, 8788);
  assert.equal(c.host, '127.0.0.1');
  assert.ok(c.secret.length >= 32);
  assert.deepEqual(c.origins, []);
  assert.notEqual(readConfig({}).secret, c.secret);
  assert.throws(() => readConfig({ NODE_ENV: 'production' }), /LEADERBOARD_SECRET/);
  const set = readConfig({ LEADERBOARD_SECRET: 'k'.repeat(40), ALLOWED_ORIGINS: 'https://a.example, https://b.example', PORT: '9000', LEADERBOARD_PUBLIC_URL: 'https://board.example/' });
  assert.deepEqual([set.secret, set.origins, set.port, set.publicUrl], ['k'.repeat(40), ['https://a.example', 'https://b.example'], 9000, 'https://board.example']);
  readConfig({ LEADERBOARD_SECRET: 'short' }, (w) => warnings.push(w));
  assert.equal(warnings.length, 1);
});

test('the SQLite store keeps the interface contract', async () => {
  const s = openSqliteStore(':memory:');
  for (const m of STORE_METHODS) assert.equal(typeof s[m], 'function', m);
  const p = (id, name) => ({ id, name, nameKey: nameKey(name), secretHash: 'h' + id, createdAt: 1 });
  await s.createPlayer(p('a', 'Alpha'));
  await s.createPlayer(p('b', 'Bravo'));
  await assert.rejects(s.createPlayer(p('c', 'ALPHA')), { code: 'name_taken' });
  await assert.rejects(s.renamePlayer('b', 'alpha', 'alpha'), { code: 'name_taken' });
  await s.issueRun({ id: 'r1', playerId: 'a', courseId: 'north', issuedAt: 10 });
  assert.equal((await s.claimRun('r1', 20)).usedAt, 20);
  assert.equal(await s.claimRun('r1', 21), null);
  assert.equal(await s.claimRun('nope', 21), null);
  assert.deepEqual(await s.saveBest({ playerId: 'a', courseId: 'north', ms: 500, at: 1 }), { improved: true, best: { playerId: 'a', courseId: 'north', ms: 500, at: 1 } });
  assert.equal((await s.saveBest({ playerId: 'a', courseId: 'north', ms: 600, at: 2 })).improved, false);
  await s.saveBest({ playerId: 'b', courseId: 'north', ms: 400, at: 3 });
  assert.deepEqual(await s.rankOf('north', 500), { rank: 2, of: 2 });
  assert.deepEqual((await s.top('north', 1)).map((r) => r.name), ['Bravo']);
  await s.issueRun({ id: 'old', playerId: 'b', courseId: 'north', issuedAt: 1 });
  assert.equal(await s.pruneRuns(5), 1);
  await s.putEmail({ playerId: 'a', email: 'a@x.test', status: 'pending', consentAt: 5, consentVersion: 'v', confirmHash: 'c', unsubscribeHash: 'u' });
  assert.equal(await s.confirmEmail('c', 9), true);
  assert.equal(await s.confirmEmail('c', 9), false);
  assert.equal(await s.unsubscribe('u'), true);
  assert.equal(await s.getEmail('a'), null);
  assert.equal(await s.deletePlayer('a'), true);
  assert.equal(await s.getBest('a', 'north'), null);
  assert.equal(await s.deletePlayer('a'), false);
  await s.close();
});
