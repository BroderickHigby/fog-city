// node --test server/leaderboard/test/
// The pieces under the app: names and the profanity filter, run tokens, the rate limiter and its
// address keys, the config, the console mailer, the store contract, and the consent text the client shows.
import assert from 'node:assert/strict';
import test from 'node:test';
import { CONSENT_TEXTS, CURRENT_CONSENT } from '../consent.mjs';
import * as clientConsent from '../../../waterfront/profile/consent.mjs';
import { readConfig } from '../config.mjs';
import { consoleMailer } from '../mailer.mjs';
import { friendlyName, isProfane, nameKey, nameProblem } from '../names.mjs';
import { addressKey, createRateLimiter } from '../rate-limit.mjs';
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

test('the profanity filter refuses common crude words and their spellings, inside a name or as a whole word', () => {
  for (const bad of ['penis', 'vagina', 'dildo', 'blowjob', 'jizz', 'phuck', 'fck', 'shyt', 'cvnt', 'biatch', 'Big-Pen1s', 'xXdildoXx',
    'tits', 'cum', 'sex', 'anal', 'ass', 'piss', 'dyke', 'paki', 'kys', 'fuk', 'kunt'])
    assert.ok(nameProblem(bad), bad);
});

test('short words are refused as a whole word of the name, with letter swaps and digits around them, but not inside other words', () => {
  // (a word: between - and _, or at a lower-to-upper camelCase step; the whole name folded counts too, so "s_e_x" is one)
  for (const bad of ['Big-Ass', 'BigAss99', 'a55', 's3x', 'Sexy_69', 's_e_x', 'Fast_Tits', 'Pi55-Off',
    // (inside xX..Xx, after a digit, in a run of capitals)
    'xXAssXx', 'xXSexXx', 'Big1Ass', 'Fast69Tits', 'Pi55Off', 'SEXMachine', 'ASS99', 'Big-ASS'])
    assert.ok(nameProblem(bad), bad);
  for (const fine of ['Bass-Player', 'Class-Act', 'Sussex-Sam', 'Essex', 'Analyst', 'Cumulus', 'Title-Fight', 'Assist-King',
    'Document', 'Fukuoka', 'Passenger', 'Cumberland', 'Pakistan', 'Racer-7175', 'Peninsula', 'Happiness'])
    assert.equal(nameProblem(fine), null, fine);
});

test('ordinary words and names that hold a blocked word are fine, and the blocked word beside them is still refused', () => {
  for (const fine of ['Night-Rider', 'Midnight-Cab', 'Knight-7', 'Tonight', 'NightOwl-22', 'Nigel-88', 'Nigerian-Ace', 'Grape-Soda',
    'Sky-Scraper', 'Spicy-Taco', 'Peacock-Blue', 'Hancock-Park', 'Cockpit-Crew', 'Dickson-St', 'BASS-Drop', 'USS-Hornet'])
    assert.equal(nameProblem(fine), null, fine);
  for (const bad of ['Niiigga-1', 'N1ggaNight', 'Night-Shiiit', 'Fuuuck-Night', 'Grape-Fuck', 'SpicyDick', 'Peacock-Sucker-Cock'])
    assert.ok(nameProblem(bad), bad);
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

test('an address is its own rate-limit key; an IPv6 address counts by its /64', () => {
  assert.equal(addressKey('203.0.113.7'), '203.0.113.7');
  assert.equal(addressKey('::ffff:203.0.113.7'), '203.0.113.7', 'an IPv4 client on a dual-stack socket');
  assert.equal(addressKey(' 203.0.113.7 '), '203.0.113.7');
  // (every address of one /64 shares a key; the next /64 has its own)
  const key = addressKey('2001:db8:1:2:3:4:5:6');
  assert.equal(key, '2001:db8:1:2::/64');
  for (const same of ['2001:db8:1:2::9', '2001:DB8:0001:0002:ffff:ffff:ffff:ffff', '[2001:db8:1:2::1]', '2001:db8:1:2::1%eth0'])
    assert.equal(addressKey(same), key, same);
  assert.notEqual(addressKey('2001:db8:1:3::9'), key);
  assert.equal(addressKey('2001:db8::1'), '2001:db8:0:0::/64');
  assert.equal(addressKey('::1'), '0:0:0:0::/64');
  for (const none of [undefined, null, '', '  ']) assert.equal(addressKey(none), 'unknown');
});

test('the console mailer prints the link but masks the address', async () => {
  const lines = [];
  await consoleMailer((line) => lines.push(line)).send({ to: 'rider@example.com', subject: 'Confirm', text: 'Confirm: http://board.test/email/confirm?token=abc', headers: { 'List-Unsubscribe': '<http://board.test/u>' } });
  assert.equal(lines.length, 1);
  assert.match(lines[0], /To: r\*\*\*@example\.com/);
  assert.match(lines[0], /confirm\?token=abc/);
  assert.ok(!lines[0].includes('rider'), 'the whole address is not in the log');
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

  // The daily board: one best per player and day; the higher total first, then the earlier finish, then the lower id.
  const day = '2026-11-30', next = '2026-12-01';
  const best = (playerId, totalCents, at, on = day) => ({ playerId, day: on, totalCents, parts: { fares: totalCents, race: 0 }, at });
  assert.equal(await s.getDailyBest('a', day), null);
  assert.deepEqual(await s.dailyTop(day, 20), []);
  assert.deepEqual(await s.saveDailyBest(best('a', 500, 10)), { improved: true, best: best('a', 500, 10) });
  assert.deepEqual(await s.saveDailyBest(best('a', 400, 11)), { improved: false, best: best('a', 500, 10) }, 'a lower total changes nothing');
  assert.deepEqual(await s.saveDailyBest(best('a', 500, 12)), { improved: false, best: best('a', 500, 10) }, 'an equal total keeps the earlier finish');
  assert.deepEqual(await s.saveDailyBest({ ...best('a', 700, 13), parts: { fares: 200, race: 500 } }), { improved: true, best: { ...best('a', 700, 13), parts: { fares: 200, race: 500 } } });
  assert.deepEqual(await s.getDailyBest('a', day), { ...best('a', 700, 13), parts: { fares: 200, race: 500 } });
  await s.createPlayer(p('d', 'Delta'));
  await s.createPlayer(p('e', 'Echo'));
  await s.saveDailyBest(best('b', 700, 20));
  await s.saveDailyBest(best('e', 700, 20));
  await s.saveDailyBest(best('d', 900, 30));
  assert.deepEqual(await s.dailyTop(day, 20), [{ rank: 1, name: 'Delta', totalCents: 900 }, { rank: 2, name: 'Alpha', totalCents: 700 },
    { rank: 3, name: 'Bravo', totalCents: 700 }, { rank: 4, name: 'Echo', totalCents: 700 }], 'names and totals only, in board order');
  assert.deepEqual((await s.dailyTop(day, 2)).map((r) => r.name), ['Delta', 'Alpha']);
  for (const [id, rank] of [['d', 1], ['a', 2], ['b', 3], ['e', 4]])
    assert.deepEqual(await s.dailyRankOf(await s.getDailyBest(id, day)), { rank, players: 4 }, id + ': the rank is the place in the list');
  // (days do not mix)
  await s.saveDailyBest(best('a', 100, 40, next));
  assert.deepEqual(await s.dailyRankOf(await s.getDailyBest('a', next)), { rank: 1, players: 1 });
  assert.deepEqual((await s.dailyTop(next, 20)).map((r) => r.name), ['Alpha']);
  await s.saveDailyBest(best('a', 300, 50, '2026-11-28'));
  assert.deepEqual((await s.dailyHistory('a', '2026-12-02', 10)).map((r) => r.day), [next, day, '2026-11-28'], 'newest first');
  assert.deepEqual((await s.dailyHistory('a', next, 10)).map((r) => r.day), [day, '2026-11-28'], 'only days before the one given');
  assert.deepEqual(await s.dailyHistory('a', next, 1), [{ ...best('a', 700, 13), parts: { fares: 200, race: 500 } }]);
  assert.deepEqual(await s.dailyHistory('nobody', '2026-12-02', 10), []);
  await s.putEmail({ playerId: 'a', email: 'a@x.test', status: 'pending', consentAt: 5, consentVersion: 'v', confirmHash: 'c', unsubscribeHash: 'u' });
  assert.equal(await s.confirmEmail('c', 9), true);
  assert.equal(await s.confirmEmail('c', 9), false);
  assert.equal(await s.unsubscribe('u'), true);
  assert.equal(await s.getEmail('a'), null);
  assert.equal(await s.deletePlayer('a'), true);
  assert.equal(await s.getBest('a', 'north'), null);
  // (deleting the player deletes their daily rows on every day, and the others move up)
  assert.equal(await s.getDailyBest('a', day), null);
  assert.deepEqual(await s.dailyHistory('a', '2026-12-02', 10), []);
  assert.deepEqual((await s.dailyTop(day, 20)).map((r) => [r.rank, r.name]), [[1, 'Delta'], [2, 'Bravo'], [3, 'Echo']]);
  assert.deepEqual(await s.dailyRankOf(await s.getDailyBest('b', day)), { rank: 2, players: 3 });
  assert.deepEqual(await s.dailyTop(next, 20), []);
  assert.equal(await s.deletePlayer('a'), false);
  await s.close();
});
