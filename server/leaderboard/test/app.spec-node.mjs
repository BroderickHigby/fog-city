// node --test server/leaderboard/test/
// Every endpoint of the leaderboard app, the run-token rules, the consent, confirm, unsubscribe and
// delete paths, rate limits, input validation and CORS. A loopback server only: no network.
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, test } from 'node:test';
import { CONSENT_TEXTS, CURRENT_CONSENT } from '../consent.mjs';
import { COURSES } from '../courses.mjs';
import { linkToken, startBoard } from './helpers.mjs';

const CONSENT = { consent: true, consentVersion: CURRENT_CONSENT, consentText: CONSENT_TEXTS[CURRENT_CONSENT] };
const FLOOR = COURSES.north.floorMs;

let b;
beforeEach(async () => { b = await startBoard(); });
afterEach(async () => { await b.close(); });

/** Start a race and finish it after `ms` of race time (the clock moves by the same amount). */
async function race(token, ms, courseId = 'north') {
  const start = await b.req('POST', '/runs', { token, body: { courseId } });
  assert.equal(start.status, 201);
  b.advance(ms + 4000); // (the grid and countdown come before the timed part)
  return b.req('POST', '/runs/finish', { token, body: { runToken: start.data.runToken, courseId, timeMs: ms } });
}

describe('players', () => {
  test('health answers', async () => {
    assert.deepEqual((await b.req('GET', '/health')).data, { ok: true });
  });

  test('a new player gets a friendly name and a sign-in token', async () => {
    const r = await b.req('POST', '/players');
    assert.equal(r.status, 201);
    assert.match(r.data.name, /^[A-Za-z]+-\d{4}$/);
    assert.match(r.data.token, /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
    const me = await b.req('GET', '/players/me', { token: r.data.token });
    assert.equal(me.status, 200);
    assert.deepEqual(me.data, { id: r.data.id, name: r.data.name, email: null });
    // (only a hash of the secret is stored)
    const row = await b.store.getPlayer(r.data.id);
    assert.ok(!r.data.token.endsWith(row.secretHash));
  });

  test('requests without a valid token are refused', async () => {
    const p = await b.player();
    for (const token of [undefined, 'nonsense', p.id + '.' + 'x'.repeat(43)]) {
      const r = await b.req('GET', '/players/me', { token });
      assert.equal(r.status, 401, String(token));
    }
  });

  test('rename: rules, profanity filter, uniqueness by case and separators', async () => {
    const a = await b.player(), c = await b.player();
    const ok = await b.req('PATCH', '/players/me', { token: a.token, body: { name: 'Bay_Cruiser' } });
    assert.equal(ok.status, 200);
    assert.equal(ok.data.name, 'Bay_Cruiser');
    for (const name of ['ab', 'x'.repeat(21), 'has space', '-dash', '<script>', 42, null])
      assert.equal((await b.req('PATCH', '/players/me', { token: c.token, body: { name } })).status, 422, String(name));
    for (const name of ['Sh1tRacer', 'F_U_C_K', 'NaziDriver'])
      assert.equal((await b.req('PATCH', '/players/me', { token: c.token, body: { name } })).data.error, 'bad_name', name);
    for (const name of ['bay_cruiser', 'BAY-CRUISER', 'BayCruiser'])
      assert.equal((await b.req('PATCH', '/players/me', { token: c.token, body: { name } })).status, 409, name);
    // (renaming to your own name is fine)
    assert.equal((await b.req('PATCH', '/players/me', { token: a.token, body: { name: 'Bay_Cruiser' } })).status, 200);
  });

  test('bodies must be small JSON objects', async () => {
    const p = await b.player();
    const big = await b.req('PATCH', '/players/me', { token: p.token, body: { name: 'x'.repeat(5000) } });
    assert.equal(big.status, 413);
    const form = await b.req('PATCH', '/players/me', { token: p.token, raw: 'name=Bob', headers: { 'content-type': 'application/x-www-form-urlencoded' } });
    assert.equal(form.status, 415);
    const bad = await b.req('PATCH', '/players/me', { token: p.token, raw: '[1,2]', headers: { 'content-type': 'application/json' } });
    assert.equal(bad.status, 400);
    assert.equal((await b.req('GET', '/nowhere')).status, 404);
  });
});

describe('race times', () => {
  test('start, finish, best, rank and the top 20', async () => {
    const a = await b.player(), c = await b.player();
    const first = await race(a.token, FLOOR + 20_000);
    assert.equal(first.status, 200);
    assert.deepEqual([first.data.accepted, first.data.improved, first.data.rank, first.data.of], [true, true, 1, 1]);
    const other = await race(c.token, FLOOR + 10_000);
    assert.deepEqual([other.data.rank, other.data.of], [1, 2]);
    const slower = await race(a.token, FLOOR + 30_000);
    assert.deepEqual([slower.data.improved, slower.data.best.ms, slower.data.rank], [false, FLOOR + 20_000, 2]);
    const better = await race(a.token, FLOOR + 5_000);
    assert.deepEqual([better.data.improved, better.data.rank], [true, 1]);

    const top = await b.req('GET', '/courses/north/top');
    assert.deepEqual(top.data.entries.map((e) => [e.rank, e.ms]), [[1, FLOOR + 5_000], [2, FLOOR + 10_000]]);
    assert.ok(top.data.entries.every((e) => !('id' in e) && !('playerId' in e)), 'no ids on the public board');
    const me = await b.req('GET', '/courses/north/me', { token: c.token });
    assert.deepEqual([me.data.best.ms, me.data.rank, me.data.of], [FLOOR + 10_000, 2, 2]);
    const none = await b.req('GET', '/courses/wharf/me', { token: c.token });
    assert.deepEqual([none.data.best, none.data.rank], [null, null]);
    assert.equal((await b.req('GET', '/courses/nowhere/top')).status, 404);
  });

  test('the top list stops at 20', async () => {
    await b.close();
    b = await startBoard({ rates: { ...b.config.rates, create: { limit: 100, windowMs: 60_000 } } });
    for (let i = 0; i < 23; i++) await race((await b.player()).token, FLOOR + 1000 * i);
    const top = await b.req('GET', '/courses/north/top');
    assert.equal(top.data.entries.length, 20);
  });

  test('a time under the course floor is refused, and the token is spent', async () => {
    const p = await b.player();
    const start = await b.req('POST', '/runs', { token: p.token, body: { courseId: 'north' } });
    b.advance(FLOOR * 2);
    const fast = await b.req('POST', '/runs/finish', { token: p.token, body: { runToken: start.data.runToken, courseId: 'north', timeMs: FLOOR - 1 } });
    assert.deepEqual([fast.status, fast.data.error], [422, 'too_fast']);
    const retry = await b.req('POST', '/runs/finish', { token: p.token, body: { runToken: start.data.runToken, courseId: 'north', timeMs: FLOOR + 1 } });
    assert.deepEqual([retry.status, retry.data.error], [409, 'token_used']);
  });

  test('a time shorter than the wall clock since the token is refused', async () => {
    const p = await b.player();
    const start = await b.req('POST', '/runs', { token: p.token, body: { courseId: 'north' } });
    b.advance(FLOOR + 1000);
    const r = await b.req('POST', '/runs/finish', { token: p.token, body: { runToken: start.data.runToken, courseId: 'north', timeMs: FLOOR + 10_000 } });
    assert.deepEqual([r.status, r.data.error], [422, 'too_fast']);
  });

  test('tokens are single use, signed, bound to the player and course, and expire', async () => {
    const p = await b.player(), q = await b.player();
    const ok = await race(p.token, FLOOR + 1000);
    assert.equal(ok.status, 200);

    const start = await b.req('POST', '/runs', { token: p.token, body: { courseId: 'north' } });
    b.advance(FLOOR * 2);
    const body = { runToken: start.data.runToken, courseId: 'north', timeMs: FLOOR + 1000 };
    assert.equal((await b.req('POST', '/runs/finish', { token: q.token, body })).data.error, 'bad_token', 'another player');
    assert.equal((await b.req('POST', '/runs/finish', { token: p.token, body: { ...body, courseId: 'wharf' } })).data.error, 'bad_token', 'another course');
    const [head, mac] = start.data.runToken.split('.');
    const forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(head, 'base64url')), i: 0 })).toString('base64url') + '.' + mac;
    assert.equal((await b.req('POST', '/runs/finish', { token: p.token, body: { ...body, runToken: forged } })).data.error, 'bad_token', 'forged');
    assert.equal((await b.req('POST', '/runs/finish', { token: p.token, body })).status, 200);
    assert.equal((await b.req('POST', '/runs/finish', { token: p.token, body })).data.error, 'token_used');

    const late = await b.req('POST', '/runs', { token: p.token, body: { courseId: 'north' } });
    b.advance(31 * 60_000);
    const expired = await b.req('POST', '/runs/finish', { token: p.token, body: { ...body, runToken: late.data.runToken } });
    assert.equal(expired.data.error, 'token_expired');
  });

  test('bad course ids and times are refused', async () => {
    const p = await b.player();
    assert.equal((await b.req('POST', '/runs', { token: p.token, body: { courseId: 'moon' } })).status, 404);
    assert.equal((await b.req('POST', '/runs', { token: p.token, body: { courseId: '__proto__' } })).status, 404);
    const start = await b.req('POST', '/runs', { token: p.token, body: { courseId: 'north' } });
    for (const timeMs of [-1, 0, 1.5, '60000', 31 * 60_000, null])
      assert.equal((await b.req('POST', '/runs/finish', { token: p.token, body: { runToken: start.data.runToken, courseId: 'north', timeMs } })).data.error, 'bad_time', String(timeMs));
    assert.equal((await b.req('POST', '/runs', { body: { courseId: 'north' } })).status, 401);
  });
});

describe('update email: consent, double opt-in, unsubscribe', () => {
  test('consent must be ticked and match the current text', async () => {
    await b.close();
    b = await startBoard({ rates: { ...b.config.rates, email: { limit: 100, windowMs: 60_000 } } });
    const p = await b.player();
    const put = (body) => b.req('PUT', '/players/me/email', { token: p.token, body });
    assert.equal((await put({ email: 'a@b.co' })).data.error, 'no_consent');
    assert.equal((await put({ email: 'a@b.co', ...CONSENT, consent: 'yes' })).data.error, 'no_consent');
    assert.equal((await put({ email: 'a@b.co', ...CONSENT, consentVersion: '1999-01-01' })).data.error, 'bad_consent');
    assert.equal((await put({ email: 'a@b.co', ...CONSENT, consentText: 'Spam me' })).data.error, 'bad_consent');
    for (const email of ['nope', 'a@b', 'a b@c.co', 'x'.repeat(250) + '@b.co', 7])
      assert.equal((await put({ email, ...CONSENT })).data.error, 'bad_email', String(email));
    assert.equal(b.mailer.sent.length, 0);
  });

  test('sign-up stores the consent time and version, mails a confirm link, and stays pending until confirmed', async () => {
    const p = await b.player();
    const r = await b.req('PUT', '/players/me/email', { token: p.token, body: { email: 'Rider@Example.COM', ...CONSENT } });
    assert.equal(r.status, 202);
    assert.deepEqual(r.data.email, { address: 'R***@example.com', status: 'pending', consentVersion: CURRENT_CONSENT, consentAt: b.clock.t });
    const row = await b.store.getEmail(p.id);
    assert.deepEqual([row.email, row.consentAt, row.consentVersion, row.status], ['Rider@example.com', b.clock.t, CURRENT_CONSENT, 'pending']);
    const [mail] = b.mailer.sent;
    assert.equal(mail.to, 'Rider@example.com');
    assert.match(mail.headers['List-Unsubscribe'], /^<http:\/\/board\.test\/email\/unsubscribe\?token=/);
    assert.equal(mail.headers['List-Unsubscribe-Post'], 'List-Unsubscribe=One-Click');
    const confirm = linkToken(mail.text, '/email/confirm');
    assert.ok(confirm);
    assert.ok(!JSON.stringify(row).includes(confirm), 'only a hash of the mailed token is stored');

    // (opening the link does not confirm: a mail scanner may open it; the button does)
    const page = await b.req('GET', '/email/confirm?token=' + confirm);
    assert.equal(page.status, 200);
    assert.match(page.data, /<form method="post"/);
    assert.equal((await b.store.getEmail(p.id)).status, 'pending');
    const post = await b.req('POST', '/email/confirm', { raw: 'token=' + confirm, headers: { 'content-type': 'application/x-www-form-urlencoded' } });
    assert.equal(post.status, 200);
    assert.match(post.data, /Email confirmed/);
    assert.equal((await b.store.getEmail(p.id)).status, 'confirmed');
    assert.equal((await b.store.getEmail(p.id)).confirmedAt, b.clock.t);
    const again = await b.req('POST', '/email/confirm', { raw: 'token=' + confirm, headers: { 'content-type': 'application/x-www-form-urlencoded' } });
    assert.equal(again.status, 400);
    const wrong = await b.req('POST', '/email/confirm', { raw: 'token=wrong', headers: { 'content-type': 'application/x-www-form-urlencoded' } });
    assert.equal(wrong.status, 400);
  });

  test('the confirm page escapes the token it echoes', async () => {
    const page = await b.req('GET', '/email/confirm?token=' + encodeURIComponent('"><script>x</script>'));
    assert.ok(!page.data.includes('<script>x'));
    assert.match(page.headers.get('content-security-policy'), /default-src 'none'/);
  });

  test('one-click unsubscribe deletes the address (GET link and RFC 8058 POST)', async () => {
    for (const method of ['GET', 'POST']) {
      const p = await b.player();
      await b.req('PUT', '/players/me/email', { token: p.token, body: { email: 'one@click.test', ...CONSENT } });
      const token = linkToken(b.mailer.sent.at(-1).text, '/email/unsubscribe');
      const r = method === 'GET' ? await b.req('GET', '/email/unsubscribe?token=' + token)
        : await b.req('POST', '/email/unsubscribe?token=' + token, { raw: 'List-Unsubscribe=One-Click', headers: { 'content-type': 'application/x-www-form-urlencoded' } });
      assert.equal(r.status, 200, method);
      assert.match(r.data, /Unsubscribed/);
      assert.equal(await b.store.getEmail(p.id), null, method);
      assert.equal((await b.req('GET', '/players/me', { token: p.token })).data.email, null);
    }
    // (an unknown token gets the same page: it does not say who is on the list)
    assert.equal((await b.req('GET', '/email/unsubscribe?token=unknown')).status, 200);
  });

  test('a player can withdraw their email; a new sign-up replaces the old one and needs a new confirm', async () => {
    const p = await b.player();
    await b.req('PUT', '/players/me/email', { token: p.token, body: { email: 'old@a.test', ...CONSENT } });
    const oldConfirm = linkToken(b.mailer.sent.at(-1).text, '/email/confirm');
    await b.req('PUT', '/players/me/email', { token: p.token, body: { email: 'new@a.test', ...CONSENT } });
    const stale = await b.req('POST', '/email/confirm', { raw: 'token=' + oldConfirm, headers: { 'content-type': 'application/x-www-form-urlencoded' } });
    assert.equal(stale.status, 400);
    assert.equal((await b.store.getEmail(p.id)).email, 'new@a.test');
    const del = await b.req('DELETE', '/players/me/email', { token: p.token });
    assert.deepEqual(del.data, { deleted: true });
    assert.equal(await b.store.getEmail(p.id), null);
  });
});

describe('delete my data', () => {
  test('removes the player, their times, run tokens and email', async () => {
    const p = await b.player(), other = await b.player();
    await race(p.token, FLOOR + 1000);
    await race(other.token, FLOOR + 2000);
    await b.req('PUT', '/players/me/email', { token: p.token, body: { email: 'gone@a.test', ...CONSENT } });
    const pending = await b.req('POST', '/runs', { token: p.token, body: { courseId: 'north' } });
    const r = await b.req('DELETE', '/players/me', { token: p.token });
    assert.deepEqual([r.status, r.data], [200, { deleted: true }]);
    assert.equal(await b.store.getPlayer(p.id), null);
    assert.equal(await b.store.getEmail(p.id), null);
    assert.equal(await b.store.getBest(p.id, 'north'), null);
    assert.equal(await b.store.claimRun(JSON.parse(Buffer.from(pending.data.runToken.split('.')[0], 'base64url')).r, b.clock.t), null);
    const top = await b.req('GET', '/courses/north/top');
    assert.deepEqual(top.data.entries.map((e) => e.name), [other.name]);
    assert.equal((await b.req('GET', '/players/me', { token: p.token })).status, 401);
    // (the confirm link mailed before the delete is dead too)
    const confirm = linkToken(b.mailer.sent.at(-1).text, '/email/confirm');
    assert.equal((await b.req('POST', '/email/confirm', { raw: 'token=' + confirm, headers: { 'content-type': 'application/x-www-form-urlencoded' } })).status, 400);
  });
});

describe('rate limits', () => {
  test('per IP, on player creation and on email sign-ups', async () => {
    await b.close();
    b = await startBoard({ rates: { ip: { limit: 1000, windowMs: 60_000 }, player: { limit: 3, windowMs: 60_000 },
      create: { limit: 2, windowMs: 60_000 }, email: { limit: 1, windowMs: 60_000 }, emailLink: { limit: 2, windowMs: 60_000 } } });
    const p = await b.player();
    await b.player();
    const third = await b.req('POST', '/players');
    assert.equal(third.status, 429);
    assert.ok(Number(third.headers.get('retry-after')) > 0);
    // (per player)
    assert.equal((await b.req('PUT', '/players/me/email', { token: p.token, body: { email: 'r@a.test', ...CONSENT } })).status, 202);
    assert.equal((await b.req('PUT', '/players/me/email', { token: p.token, body: { email: 'r@a.test', ...CONSENT } })).status, 429);
    assert.equal((await b.req('GET', '/players/me', { token: p.token })).status, 200);
    assert.equal((await b.req('GET', '/players/me', { token: p.token })).status, 429, 'player limit');
    for (let i = 0; i < 2; i++) assert.equal((await b.req('GET', '/email/unsubscribe?token=x')).status, 200);
    assert.equal((await b.req('GET', '/email/unsubscribe?token=x')).status, 429);
    b.advance(61_000);
    assert.equal((await b.req('POST', '/players')).status, 201, 'the window resets');
  });

  test('per IP across all routes', async () => {
    await b.close();
    b = await startBoard({ rates: { ...b.config.rates, ip: { limit: 3, windowMs: 60_000 } } });
    for (let i = 0; i < 3; i++) assert.equal((await b.req('GET', '/health')).status, 200);
    assert.equal((await b.req('GET', '/health')).status, 429);
  });
});

describe('CORS', () => {
  test('the configured game origin and loopback pages are allowed; other origins are refused', async () => {
    const ok = await b.req('GET', '/courses/north/top', { headers: { origin: 'https://game.example' } });
    assert.equal(ok.headers.get('access-control-allow-origin'), 'https://game.example');
    const local = await b.req('GET', '/health', { headers: { origin: 'http://127.0.0.1:5173' } });
    assert.equal(local.headers.get('access-control-allow-origin'), 'http://127.0.0.1:5173');
    const pre = await b.req('OPTIONS', '/players/me', { headers: { origin: 'https://game.example', 'access-control-request-method': 'PATCH' } });
    assert.equal(pre.status, 204);
    assert.match(pre.headers.get('access-control-allow-headers'), /authorization/);
    assert.match(pre.headers.get('access-control-allow-methods'), /PATCH/);
    const evil = await b.req('POST', '/players', { headers: { origin: 'https://evil.example' } });
    assert.equal(evil.status, 403);
    assert.equal(evil.headers.get('access-control-allow-origin'), null);
    assert.equal((await b.req('OPTIONS', '/players', { headers: { origin: 'https://evil.example' } })).status, 403);
  });
});
