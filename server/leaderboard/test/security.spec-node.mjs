// node --test server/leaderboard/test/
// The security pass over the whole server: body size limits, a rate limit for each player and each
// address on every route, no email, location or device id in any response or log, the secret is
// never logged, a request that is not a URL does not stop the server, and "delete my data" leaves
// no row (nor the bytes of one in the database file). A loopback server only.
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import net from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, test } from 'node:test';
import { CONSENT_TEXTS, CURRENT_CONSENT } from '../consent.mjs';
import { COURSES } from '../courses.mjs';
import { DAILY_MIN_SHIFT_MS, dayOf } from '../daily.mjs';
import { encodeGhost } from '../../../waterfront/ghost/codec.mjs';
import { GHOST_MAX_BODY } from '../ghosts.mjs';
import { openSqliteStore } from '../store/sqlite.mjs';
import { linkToken, startBoard } from './helpers.mjs';

const CONSENT = { consent: true, consentVersion: CURRENT_CONSENT, consentText: CONSENT_TEXTS[CURRENT_CONSENT] };
const FORM = { 'content-type': 'application/x-www-form-urlencoded' };

let b;
beforeEach(async () => { b = await startBoard(); });
afterEach(async () => { await b.close(); });

const today = () => dayOf(b.clock.t);

/** One raw request on its own connection: the whole answer as text. */
function raw(port, text) {
  return new Promise((resolve, reject) => {
    const socket = net.connect(port, '127.0.0.1', () => socket.write(text));
    let data = '';
    socket.setTimeout(5000, () => { socket.destroy(); reject(Error('no answer: ' + JSON.stringify(data))); });
    socket.on('data', (chunk) => { data += chunk; });
    socket.on('close', () => resolve(data));
    socket.on('error', reject);
  });
}

/** A race and a daily shift for this player, both accepted. */
async function play(token, { raceMs = COURSES.north.floorMs + 5000, totalCents = 12_345 } = {}) {
  const run = await b.req('POST', '/runs', { token, body: { courseId: 'north' } });
  b.advance(raceMs + 4000);
  const race = await b.req('POST', '/runs/finish', { token, body: { runToken: run.data.runToken, courseId: 'north', timeMs: raceMs } });
  assert.equal(race.status, 200);
  const shift = await b.req('POST', '/daily/runs', { token, body: { day: today() } });
  b.advance(DAILY_MIN_SHIFT_MS + 60_000);
  const daily = await b.req('POST', '/daily/finish', { token, body: { runToken: shift.data.runToken, day: today(), totalCents, parts: { fares: totalCents, race: 0 } } });
  assert.equal(daily.status, 200);
  return [run, race, shift, daily];
}

/** Every route of the server: [method, path, needs a sign-in, a small valid body]. */
const routes = (day) => [
  ['GET', '/health', false],
  ['POST', '/players', false],
  ['GET', '/players/me', true],
  ['PATCH', '/players/me', true, { name: 'Bay_Cruiser' }],
  ['DELETE', '/players/me/email', true],
  ['PUT', '/players/me/email', true, { email: 'rider@example.com', ...CONSENT }],
  ['GET', '/players/me/history', true],
  ['POST', '/runs', true, { courseId: 'north' }],
  ['POST', '/runs/finish', true, { runToken: 'a.b', courseId: 'north', timeMs: 60_000 }],
  ['GET', '/courses/north/top', false],
  ['GET', '/courses/north/me', true],
  ['PUT', '/courses/north/ghost', true, { timeMs: 60_000, data: 'RkcBCg' }],
  ['GET', '/courses/north/ghost?who=leader', false],
  ['GET', '/courses/north/ghost?who=me', true],
  ['GET', '/daily', false],
  ['POST', '/daily/runs', true, { day }],
  ['POST', '/daily/finish', true, { runToken: 'a.b', day, totalCents: 1, parts: { fares: 1, race: 0 } }],
  ['GET', `/daily/${day}/top`, false],
  ['GET', `/daily/${day}/me`, true],
  ['GET', '/email/confirm?token=x', false],
  ['POST', '/email/confirm', false, 'token=x'],
  ['GET', '/email/unsubscribe?token=x', false],
  ['POST', '/email/unsubscribe?token=x', false, 'List-Unsubscribe=One-Click'],
  ['DELETE', '/players/me', true],
];
const send = (token, [method, route, signed, body]) => b.req(method, route, {
  token: signed ? token : undefined,
  ...(typeof body === 'string' ? { raw: body, headers: FORM } : { body }),
});

describe('body size limits', () => {
  test('every route that reads a body refuses one over 4 KB (a ghost run: over its own limit)', async () => {
    const p = await b.player();
    for (const [method, route, signed, body] of routes(today()).filter((r) => r[3] !== undefined)) {
      const big = 'x'.repeat((route.endsWith('/ghost') ? GHOST_MAX_BODY : 4096) + 900);
      const form = typeof body === 'string';
      const r = await b.req(method, route, { token: signed ? p.token : undefined, raw: form ? 'token=' + big : JSON.stringify({ pad: big }),
        headers: form ? FORM : { 'content-type': 'application/json' } });
      assert.deepEqual([r.status, r.data.error], [413, 'too_large'], method + ' ' + route);
    }
  });

  test('a body that says it is too large is refused before it is read, and the connection closes', async () => {
    const p = await b.player();
    // (the headers promise a megabyte and no body follows: an answer means the server did not wait for it)
    const answer = await raw(b.port, `POST /daily/finish HTTP/1.1\r\nHost: x\r\nAuthorization: Bearer ${p.token}\r\n`
      + 'Content-Type: application/json\r\nContent-Length: 1000000\r\n\r\n');
    assert.match(answer, /^HTTP\/1\.1 413 /);
    assert.match(answer, /connection: close/i);
    assert.match(answer, /"error":"too_large"/);
  });

  test('a body sent in pieces with no length is cut off at the limit', async () => {
    const p = await b.player();
    const piece = 'x'.repeat(1024), chunk = piece.length.toString(16) + '\r\n' + piece + '\r\n';
    const answer = await raw(b.port, `PATCH /players/me HTTP/1.1\r\nHost: x\r\nAuthorization: Bearer ${p.token}\r\n`
      + 'Content-Type: application/json\r\nTransfer-Encoding: chunked\r\n\r\n' + chunk.repeat(5));
    assert.match(answer, /^HTTP\/1\.1 413 /);
    assert.match(answer, /connection: close/i);
  });

  test('a request target that is not a URL gets a 400, and the server keeps answering', async () => {
    for (const target of ['//[', 'http://[', '//:x']) {
      const answer = await raw(b.port, `GET ${target} HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n`);
      assert.match(answer, /^HTTP\/1\.1 400 /, target);
      assert.match(answer, /"error":"bad_url"/, target);
    }
    assert.deepEqual((await b.req('GET', '/health')).data, { ok: true });
    assert.deepEqual(b.logged, [], 'a refused request is not an error in the log');
  });
});

describe('rate limits on every route', () => {
  test('each address: every route, the preflight included, counts against the address', async () => {
    await b.close();
    b = await startBoard({ rates: { ...structuredClone(b.config.rates), ip: { limit: 0, windowMs: 60_000 } } });
    for (const r of routes(today())) {
      const res = await send('aaaaaaaaaaaaaaaa.' + 'b'.repeat(43), r);
      assert.deepEqual([res.status, res.data.error], [429, 'rate_limited'], r[0] + ' ' + r[1]);
      assert.ok(Number(res.headers.get('retry-after')) > 0, r[0] + ' ' + r[1]);
    }
    assert.equal((await b.req('OPTIONS', '/daily/finish', { headers: { origin: 'https://game.example' } })).status, 429);
    assert.equal((await b.req('GET', '/health', { headers: { origin: 'https://evil.example' } })).status, 429, 'also from a page that may not use the board');
    assert.equal((await b.req('GET', '/nowhere')).status, 429);
  });

  test('each player: every signed-in route counts against the player', async () => {
    await b.close();
    b = await startBoard({ rates: { ...structuredClone(b.config.rates), player: { limit: 0, windowMs: 60_000 } } });
    const p = await b.player();
    const signed = routes(today()).filter((r) => r[2]);
    assert.equal(signed.length, 14);
    for (const r of signed) {
      const res = await send(p.token, r);
      assert.deepEqual([res.status, res.data.error], [429, 'rate_limited'], r[0] + ' ' + r[1]);
    }
    // (the routes with no sign-in do not use a player's count)
    for (const r of routes(today()).filter((r) => !r[2])) assert.notEqual((await send(p.token, r)).status, 429, r[0] + ' ' + r[1]);
    assert.notEqual(await b.store.getPlayer(p.id), null, 'the refused delete deleted nothing');
  });

  test('a player on another address in the same IPv6 /64 shares the address count; another /64 does not', async () => {
    await b.close();
    b = await startBoard({ clientIpHeader: 'x-test-ip', rates: { ...structuredClone(b.config.rates), ip: { limit: 2, windowMs: 60_000 } } });
    const from = (ip) => b.req('GET', '/daily', { headers: { 'x-test-ip': ip } });
    assert.equal((await from('2001:db8:1:2::1')).status, 200);
    assert.equal((await from('2001:db8:1:2::2')).status, 200);
    assert.equal((await from('2001:db8:1:2:ffff::3')).status, 429);
    assert.equal((await from('2001:db8:1:3::1')).status, 200);
    assert.equal((await from('203.0.113.7')).status, 200);
    assert.equal((await from('::ffff:203.0.113.7')).status, 200);
    assert.equal((await from('203.0.113.7')).status, 429);
  });
});

describe('what responses and logs hold', () => {
  const PRIVATE_KEY = /^(ip|ipAddress|location|geo|lat|lng|lon|latitude|longitude|city|country|region|timezone|device|deviceId|userAgent|fingerprint)$/i;
  function keysOf(value, into = new Set()) {
    if (value && typeof value === 'object') for (const [k, v] of Object.entries(value)) { if (!Array.isArray(value)) into.add(k); keysOf(v, into); }
    return into;
  }

  test('no response holds an address, a location, a device id, another player or the secret; nothing is logged', async () => {
    const printed = [];
    const real = { log: console.log, error: console.error, warn: console.warn, info: console.info };
    for (const name of Object.keys(real)) console[name] = (...args) => printed.push(name + ': ' + args.join(' '));
    try {
      const me = await b.player(), other = await b.player();
      const mine = 'rider.one@example.com', theirs = 'second.driver@example.org';
      const seen = [];
      const call = async (...args) => { const r = await b.req(...args); seen.push({ what: args[0] + ' ' + args[1], ...r }); return r; };

      // (the other player's own answers may name the other player; they still may not hold an address or the secret)
      for (const r of [await b.req('PUT', '/players/me/email', { token: other.token, body: { email: theirs, ...CONSENT } }),
        await b.req('PATCH', '/players/me', { token: other.token, body: { name: 'Second_Driver' } }), ...(await play(other.token, { totalCents: 20_000 }))])
        seen.push({ what: 'other plays', ...r });
      await call('PUT', '/players/me/email', { token: me.token, body: { email: mine, ...CONSENT } });
      const confirm = linkToken(b.mailer.sent.at(-1).text, '/email/confirm');
      await call('GET', '/email/confirm?token=' + confirm);
      await call('POST', '/email/confirm', { raw: 'token=' + confirm, headers: FORM });
      seen.push(...(await play(me.token)).map((r) => ({ what: 'me plays', ...r })));
      for (const [method, route, signed, body] of routes(today()).filter((r) => r[0] === 'GET'))
        await call(method, route, { token: signed ? me.token : undefined, body });
      await call('GET', '/courses/north/top', { headers: { origin: 'https://game.example' } });
      await call('GET', '/nowhere');
      await call('POST', '/daily/finish', { token: me.token, body: { runToken: 'a.b', day: today(), totalCents: 1, parts: { fares: 1, race: 0 } } });
      await call('GET', '/players/me', { token: 'nonsense' });
      await call('DELETE', '/players/me/email', { token: me.token });
      await call('DELETE', '/players/me', { token: me.token });
      assert.ok(seen.length > 25);

      for (const r of seen) {
        const all = r.text + ' ' + JSON.stringify([...r.headers]);
        assert.ok(!all.includes(mine) && !all.includes(theirs), r.what + ': a whole address');
        assert.ok(!all.includes(b.config.secret), r.what + ': the secret');
        if (r.what !== 'other plays') {
          assert.ok(!all.includes(other.id), r.what + ': another player\'s id');
          assert.ok(!all.includes(other.token.split('.')[1]), r.what + ': another player\'s sign-in');
        }
        for (const key of keysOf(r.data)) assert.ok(!PRIVATE_KEY.test(key), r.what + ': the field ' + key);
      }
      // (the public lists: names and results only, so no address in any form, and no ids)
      for (const r of seen.filter((r) => /^GET \/(courses\/north|daily\/[^/]+)\/top|^GET \/(daily|health)$/.test(r.what))) {
        assert.equal(r.status, 200, r.what);
        assert.ok(!r.text.includes('@'), r.what);
        assert.ok(!r.text.includes(me.id) && !r.text.includes(other.id), r.what);
      }
      // (a player's own profile shows their address masked, to them only)
      const profile = seen.find((r) => r.what === 'GET /players/me' && r.status === 200);
      assert.equal(profile.data.email.address, 'r***@example.com');

      assert.deepEqual(b.logged, [], 'no error line in a session without a server error');
      assert.deepEqual(printed, [], 'nothing printed');
    } finally { Object.assign(console, real); }
  });

  test('a server error is logged as one line with no address and no secret, and the answer says nothing', async () => {
    await b.close();
    const failing = { async send({ to }) { throw Object.assign(Error(`550 mailbox ${to} refused (key ${b.config.secret})`), { to, response: 'RCPT TO:<' + to + '>' }); } };
    b = await startBoard({}, { mailer: failing });
    const p = await b.player();
    const r = await b.req('PUT', '/players/me/email', { token: p.token, body: { email: 'rider@example.com', ...CONSENT } });
    assert.deepEqual([r.status, r.data], [500, { error: 'server', message: 'Server error.' }]);
    assert.equal(b.logged.length, 1);
    const [line] = b.logged;
    assert.match(line, /^leaderboard: request failed: Error: 550 mailbox \[email\] refused \(key \[secret\]\)/);
    assert.ok(!line.includes('rider@example.com') && !line.includes('example.com'), 'no address in the log');
    assert.ok(!line.includes(b.config.secret), 'no secret in the log');
    assert.ok(!line.includes(p.token.split('.')[1]), 'no sign-in token in the log');
  });
});

describe('delete my data leaves no row', () => {
  test('no table holds the player, and the database file holds none of their bytes', async () => {
    await b.close();
    const dir = mkdtempSync(path.join(tmpdir(), 'fog-city-board-'));
    const file = path.join(dir, 'board.sqlite');
    try {
      b = await startBoard({}, { store: openSqliteStore(file) });
      const p = await b.player(), other = await b.player();
      const email = 'gone.for.good@example.com', name = 'Gone_Driver_77';
      assert.equal((await b.req('PATCH', '/players/me', { token: p.token, body: { name } })).status, 200);
      await b.req('PUT', '/players/me/email', { token: p.token, body: { email, ...CONSENT } });
      await b.req('POST', '/email/confirm', { raw: 'token=' + linkToken(b.mailer.sent.at(-1).text, '/email/confirm'), headers: FORM });
      const [, raced] = await play(p.token);
      await play(other.token);
      // (and the packed run of that time, for ghost races)
      const run = encodeGhost(Array.from({ length: Math.ceil(raced.data.timeMs / 100) + 1 }, (_, i) => ({ x: 0, z: -i, y: 0, heading: 0 })));
      assert.equal((await b.req('PUT', '/courses/north/ghost', { token: p.token, body: { timeMs: raced.data.timeMs, data: run } })).status, 200);
      b.advance(24 * 60 * 60_000);
      await play(p.token, { totalCents: 23_456 });
      // (and run tokens still open, one of each kind)
      await b.req('POST', '/runs', { token: p.token, body: { courseId: 'wharf' } });
      await b.req('POST', '/daily/runs', { token: p.token, body: { day: today() } });
      // (and reports: one this player sent, one about them)
      assert.equal((await b.req('POST', '/reports', { token: p.token, body: { name: other.name, why: 'other' } })).status, 200);
      assert.equal((await b.req('POST', '/reports', { token: other.token, body: { name, why: 'name' } })).status, 200);
      // (and the game's menu settings, with the name in them)
      assert.equal((await b.req('PUT', '/players/me/settings', { token: p.token, body: { settings: { v: 1, keys: { 'fog-city-name.v1': { name } } } } })).status, 200);

      const look = new DatabaseSync(file, { readOnly: true });
      const tables = look.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((t) => t.name);
      assert.deepEqual(tables.toSorted(), ['bests', 'daily_bests', 'emails', 'ghosts', 'meta', 'players', 'reports', 'runs', 'settings']);
      const rows = () => Object.fromEntries(tables.map((t) => [t, look.prepare(`SELECT * FROM ${t}`).all()]));
      const holding = (all) => tables.filter((t) => JSON.stringify(all[t]).includes(p.id));
      assert.deepEqual(holding(rows()).toSorted(), ['bests', 'daily_bests', 'emails', 'ghosts', 'players', 'reports', 'runs', 'settings'], 'before: a row in every table');

      assert.deepEqual((await b.req('DELETE', '/players/me', { token: p.token })).data, { deleted: true });
      const after = rows();
      assert.deepEqual(holding(after), [], 'after: no row in any table');
      const text = JSON.stringify(after);
      assert.ok(!text.includes(email) && !text.includes(name) && !text.includes(name.toLowerCase().replace(/_/g, '')));
      // (the other player's rows are all still there)
      assert.deepEqual(tables.filter((t) => JSON.stringify(after[t]).includes(other.id)).toSorted(), ['bests', 'daily_bests', 'players', 'runs']);
      look.close();

      // (the file itself: deleted content is overwritten, not only unlinked)
      await b.close();
      for (const f of readdirSync(dir)) {
        const bytes = readFileSync(path.join(dir, f)).toString('latin1');
        for (const secret of [email, 'gone.for.good', name, p.id]) assert.ok(!bytes.includes(secret), f + ' still holds ' + secret);
        if (f === 'board.sqlite') assert.ok(bytes.includes(other.id), 'the other player is still in the file');
      }
    } finally { await b.close(); rmSync(dir, { recursive: true, force: true }); }
  });
});
