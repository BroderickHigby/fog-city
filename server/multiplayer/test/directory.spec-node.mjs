// Accounts, sessions and "Sign in with Google" (against a key pair made here, never Google itself),
// what a race result adds to an account, and which open room a driver is sent to.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../app.mjs';
import { toBase64Url, readToken, signToken } from '../auth.mjs';
import { createDirectory, memoryKv, REPORTS } from '../directory.mjs';
import { MP, capacity } from '../../../waterfront/multiplayer/protocol.mjs';

const CLIENT = 'test-client.apps.googleusercontent.com';
const text = new TextEncoder();

/** A stand-in for Google: a key pair, its public key as Google publishes them, and ID tokens signed by it. */
async function fakeGoogle() {
  const pair = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
  const jwk = { ...await crypto.subtle.exportKey('jwk', pair.publicKey), kid: 'k1' };
  async function idToken(claims, key = pair.privateKey) {
    const head = toBase64Url(text.encode(JSON.stringify({ alg: 'RS256', kid: 'k1', typ: 'JWT' })));
    const body = toBase64Url(text.encode(JSON.stringify({ iss: 'https://accounts.google.com', aud: CLIENT, exp: Math.floor(Date.now() / 1000) + 600, ...claims })));
    const sig = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, text.encode(head + '.' + body)));
    return head + '.' + body + '.' + toBase64Url(sig);
  }
  return { keys: async () => [jwk], idToken };
}

async function setup() {
  const google = await fakeGoogle();
  const kv = memoryKv();
  const directory = createDirectory({ kv, googleClientId: CLIENT, googleKeys: google.keys });
  return { google, kv, directory };
}

test('a token is only read when this server signed it and it has not run out', async () => {
  const token = await signToken('secret-a', { a: 'x', exp: Date.now() + 1000 });
  assert.deepEqual((await readToken('secret-a', token)).a, 'x');
  assert.equal(await readToken('secret-b', token), null);
  assert.equal(await readToken('secret-a', token, Date.now() + 2000), null);
  assert.equal(await readToken('secret-a', token.slice(0, -2) + 'AA'), null);
  assert.equal(await readToken('secret-a', 'nonsense'), null);
});

test('a new device gets a guest account once, and comes back to it by its secret or its token', async () => {
  const { directory } = await setup();
  const first = await directory.session({});
  assert.ok(first.guest.id && first.guest.secret);
  assert.equal(first.account.signedIn, false);
  assert.match(first.account.name, /^[A-Za-z]+-\d{4}$/);
  const byToken = await directory.session({ token: first.token });
  assert.equal(byToken.account.id, first.account.id);
  assert.equal(byToken.guest, undefined);
  const bySecret = await directory.session({ guest: first.guest });
  assert.equal(bySecret.account.id, first.account.id);
  // (a wrong secret is a new device)
  const stranger = await directory.session({ guest: { id: first.guest.id, secret: 'wrong' } });
  assert.notEqual(stranger.account.id, first.account.id);
  const who = await directory.verify(first.token);
  assert.deepEqual(who, { account: first.account.id, name: first.account.name, signedIn: false, pid: who.pid });
  assert.equal(await directory.verify('junk'), null);
});

test('Sign in with Google: the guest becomes the Google account and keeps its results; another device gets the same account', async () => {
  const { directory, google } = await setup();
  const guest = await directory.session({});
  await directory.record({ course: 'wharf', field: 3, rows: [{ account: guest.account.id, place: 1, ms: 61_000 }] });
  const signed = await directory.session({ token: guest.token, google: await google.idToken({ sub: '1234', given_name: 'Zoë' }) });
  assert.equal(signed.account.id, guest.account.id);
  assert.equal(signed.account.signedIn, true);
  assert.deepEqual(signed.account.stats, { races: 1, wins: 1, podiums: 1, best: { wharf: 61_000 } });
  // (the old device secret no longer opens it: Google does)
  assert.notEqual((await directory.session({ guest: guest.guest })).account.id, guest.account.id);
  const other = await directory.session({ google: await google.idToken({ sub: '1234', given_name: 'Zoë' }) });
  assert.equal(other.account.id, guest.account.id);
  // (a second person on a fresh device: their own account, named from their first name)
  const second = await directory.session({ google: await google.idToken({ sub: '999', given_name: 'Sam' }) });
  assert.notEqual(second.account.id, guest.account.id);
  assert.match(second.account.name, /^Sam-\d{4}$/);
});

test('a Google token is refused when it is for another app, out of date, from someone else, or signed by another key', async () => {
  const { directory, google } = await setup();
  const other = await fakeGoogle();
  for (const bad of [
    await google.idToken({ sub: '1', aud: 'someone-else' }),
    await google.idToken({ sub: '1', exp: Math.floor(Date.now() / 1000) - 5 }),
    await google.idToken({ sub: '1', iss: 'https://evil.example' }),
    await other.idToken({ sub: '1' }),
    'a.b.c', '',
  ].filter(Boolean)) assert.equal((await directory.session({ google: bad })).error, 'google');
  // (with no client id set, Google sign-in is off altogether)
  const off = createDirectory({ kv: memoryKv(), googleKeys: google.keys });
  assert.equal((await off.session({ google: await google.idToken({ sub: '1' }) })).error, 'google');
});

test('results: a win needs someone to beat, a best time only gets faster, a car that did not finish gets a race and nothing else', async () => {
  const { directory } = await setup();
  const a = await directory.session({}), b = await directory.session({});
  await directory.record({ course: 'north', field: 1, rows: [{ account: a.account.id, place: 1, ms: 200_000 }] });
  await directory.record({ course: 'north', field: 2, rows: [{ account: a.account.id, place: 1, ms: 210_000 }, { account: b.account.id, place: 2, ms: null }, { account: null, place: 3, ms: null }] });
  assert.deepEqual((await directory.me(a.token)).stats, { races: 2, wins: 1, podiums: 1, best: { north: 200_000 } });
  assert.deepEqual((await directory.me(b.token)).stats, { races: 1, wins: 0, podiums: 0, best: {} });
});

test('rename follows the name rules; delete removes the account', async () => {
  const { directory, google } = await setup();
  const s = await directory.session({ google: await google.idToken({ sub: '77' }) });
  assert.equal((await directory.rename(s.token, 'x')).error, 'name');
  assert.equal((await directory.rename(s.token, 'Sh1tHead')).error, 'name');
  assert.equal((await directory.rename(s.token, 'Karl_the_Fog')).account.name, 'Karl_the_Fog');
  assert.equal(await directory.remove(s.token), true);
  assert.equal(await directory.me(s.token), null);
  // (signing in again starts afresh)
  const again = await directory.session({ google: await google.idToken({ sub: '77' }) });
  assert.notEqual(again.account.id, s.account.id);
});

test('the lobby: the fullest open room with space, else an empty one; full rooms and refused ones are passed over', async () => {
  let t = 5_000_000;
  const directory = createDirectory({ kv: memoryKv(), now: () => t });
  assert.deepEqual(directory.quick(), { code: 'OPEN1', count: 0 });
  assert.equal(capacity('OPEN1'), MP.lobbyPlayers);
  assert.ok(MP.lobbyPlayers > MP.maxPlayers, 'the lobby holds more than a private room');
  directory.report('OPEN1', MP.lobbyPlayers); directory.report('OPEN2', 3); directory.report('OPEN3', 5); directory.report('ABCDE', 2);
  assert.deepEqual(directory.quick(), { code: 'OPEN3', count: 5 });
  assert.deepEqual(directory.quick(['OPEN3']), { code: 'OPEN2', count: 3 });
  directory.report('OPEN3', 0);
  assert.deepEqual(directory.quick(), { code: 'OPEN2', count: 3 });
  // (a room that has not been heard from is taken as empty)
  t += 5 * 60_000;
  assert.deepEqual(directory.quick(), { code: 'OPEN1', count: 0 });
});

test('the HTTP routes: sessions, the account, CORS for the game pages only', async () => {
  const { directory } = await setup();
  const app = createApp({ directory, origins: ['https://game.example'] });
  const call = async (method, path, { body, token, origin = 'https://game.example' } = {}) => {
    const res = await app.handle(new Request('https://rooms.example' + path, { method, headers: { ...(origin ? { origin } : {}), ...(token ? { authorization: 'Bearer ' + token } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined }));
    return { res, data: res.status === 204 ? null : await res.json() };
  };
  assert.deepEqual((await call('GET', '/mp/health')).data, { ok: true });
  assert.equal((await call('GET', '/mp/config')).data.googleClientId, CLIENT);
  const made = await call('POST', '/mp/session', { body: {} });
  assert.equal(made.res.status, 200);
  assert.equal(made.res.headers.get('access-control-allow-origin'), 'https://game.example');
  const me = await call('GET', '/mp/me', { token: made.data.token });
  assert.equal(me.data.account.id, made.data.account.id);
  assert.equal((await call('GET', '/mp/me', { token: 'junk' })).res.status, 401);
  assert.equal((await call('PATCH', '/mp/me', { token: made.data.token, body: { name: 'New-Name' } })).data.account.name, 'New-Name');
  assert.equal((await call('GET', '/mp/quick?not=OPEN1')).data.code, 'OPEN2');
  assert.equal((await call('OPTIONS', '/mp/session')).res.status, 204);
  // (another site gets an answer its browser will refuse; loopback pages may)
  assert.equal((await call('GET', '/mp/health', { origin: 'https://evil.example' })).res.headers.get('access-control-allow-origin'), null);
  assert.equal((await call('GET', '/mp/health', { origin: 'http://127.0.0.1:5173' })).res.headers.get('access-control-allow-origin'), 'http://127.0.0.1:5173');
  assert.equal((await call('DELETE', '/mp/me', { token: made.data.token })).data.deleted, true);
  assert.equal((await call('GET', '/mp/nothing')).res.status, 404);
  assert.equal(await app.handle(new Request('https://rooms.example/index.html')), null);
});

test('public ids: the same for an account in every room, not its account id, and gone with the account', async () => {
  const { directory, kv } = await setup();
  const s = await directory.session({});
  const who = await directory.verify(s.token);
  assert.match(who.pid, /^[A-Za-z0-9_-]{12}$/);
  assert.notEqual(who.pid, s.account.id);
  assert.equal((await directory.verify(s.token)).pid, who.pid);
  assert.equal(await kv.get('pid:' + who.pid), s.account.id);
  // (another account, another id)
  assert.notEqual((await directory.verify((await directory.session({})).token)).pid, who.pid);
  // (an account from before public ids, whose page has not started over: a room asks who it is, and a report by pid finds it)
  const old = await directory.session({});
  const kept = await kv.get('acct:' + old.account.id);
  await kv.delete('pid:' + kept.pid);
  await kv.put('acct:' + old.account.id, { ...kept, pid: undefined });
  const again = await directory.verify(old.token);
  assert.equal(again.pid, kept.pid);
  assert.equal(await kv.get('pid:' + again.pid), old.account.id);
  assert.equal((await kv.get('acct:' + old.account.id)).pid, again.pid);
  await directory.remove(s.token);
  assert.equal(await kv.get('pid:' + who.pid), undefined);
});

test('reports: an offensive name reported by three drivers goes back to a friendly one; three resets keep the name', async () => {
  let t = 50_000_000;
  const directory = createDirectory({ kv: memoryKv(), now: () => t });
  const bad = await directory.session({});
  await directory.rename(bad.token, 'Rude-Name');
  const pid = (await directory.verify(bad.token)).pid;
  const reporters = await Promise.all([1, 2, 3, 4].map(() => directory.session({})));
  // (only accounts at least a day old count toward a reset: three new ones made to gang up do nothing)
  const fresh = await Promise.all([1, 2, 3].map(() => directory.session({})));
  t += REPORTS.reporterAgeMs;
  await directory.rename(bad.token, 'Ganged-Up');
  const ganged = await Promise.all([1, 2, 3].map(() => directory.session({})));
  for (const g of ganged) assert.deepEqual(await directory.flag({ by: g.account.id, target: pid, name: 'Ganged-Up', why: 'name' }), { ok: true, renamed: null });
  assert.equal((await directory.me(bad.token)).name, 'Ganged-Up');
  // (and three old accounts that pick another reason rename nobody)
  for (const f of fresh) assert.deepEqual(await directory.flag({ by: f.account.id, target: pid, name: 'Ganged-Up', why: 'driving' }), { ok: true, renamed: null });
  assert.equal((await directory.me(bad.token)).name, 'Ganged-Up');
  await directory.rename(bad.token, 'Rude-Name');
  // (a driver cannot report themselves; an unknown driver is refused)
  assert.equal((await directory.flag({ by: bad.account.id, target: pid, why: 'name' })).ok, false);
  assert.equal((await directory.flag({ by: reporters[0].account.id, target: 'nobody-here', why: 'name' })).ok, false);
  // (the same reporter twice counts once)
  assert.deepEqual(await directory.flag({ by: reporters[0].account.id, target: pid, name: 'Rude-Name', why: 'name' }), { ok: true, renamed: null });
  assert.deepEqual(await directory.flag({ by: reporters[0].account.id, target: pid, name: 'Rude-Name', why: 'name' }), { ok: true, renamed: null });
  // (a report about driving is kept for review and renames nobody)
  assert.deepEqual(await directory.flag({ by: reporters[1].account.id, target: bad.account.id, name: 'Rude-Name', why: 'driving' }), { ok: true, renamed: null });
  assert.deepEqual(await directory.flag({ by: reporters[1].account.id, target: pid, name: 'Rude-Name', why: 'name' }), { ok: true, renamed: null });
  const third = await directory.flag({ by: reporters[2].account.id, target: pid, name: 'Rude-Name', why: 'name' });
  assert.ok(third.renamed && third.renamed !== 'Rude-Name', 'the third reporter resets the name');
  assert.equal((await directory.me(bad.token)).name, third.renamed);
  const [listed] = await directory.reports();
  assert.equal(listed.id, bad.account.id);
  assert.equal(listed.pid, pid);
  assert.equal(listed.count, 11);
  assert.deepEqual(listed.why, { name: 7, driving: 4 });
  assert.equal(listed.names.find((n) => n.name === 'Rude-Name').reporters, 3);
  assert.equal(listed.names.find((n) => n.name === 'Rude-Name').nameReporters, 3);
  assert.ok(listed.names.find((n) => n.name === 'Rude-Name').reset);
  assert.deepEqual(listed.names.find((n) => n.name === 'Ganged-Up'), { name: 'Ganged-Up', count: 6, reporters: 6, nameReporters: 0 });
  // (three resets, and the name stays the friendly one)
  for (let round = 2; round <= 3; round++) {
    await directory.rename(bad.token, 'Rude-Again' + round);
    for (const r of reporters.slice(0, 3)) await directory.flag({ by: r.account.id, target: pid, name: 'Rude-Again' + round, why: 'name' });
  }
  assert.equal((await directory.me(bad.token)).nameLocked, true);
  assert.equal((await directory.rename(bad.token, 'Another-Name')).error, 'locked');
  // (the owner can unlock the name; the reset count starts over)
  assert.equal((await directory.moderate(pid, 'unlock')).nameLocked, false);
  assert.equal((await directory.rename(bad.token, 'Another-Name')).account.name, 'Another-Name');
  assert.equal((await directory.me(bad.token)).nameLocked, undefined);
});

test('reports: the name a reporter typed is kept as plain text; a record that falls off the review list is deleted', async () => {
  let t = 70_000_000;
  const kv = memoryKv();
  const directory = createDirectory({ kv, now: () => t });
  const me = await directory.session({});
  const them = await directory.session({});
  await directory.flag({ by: me.account.id, target: them.account.id, name: '\u202eEvil\u0007Name\u200b-and-a-very-long-tail', why: 'other' });
  const [listed] = await directory.reports();
  assert.deepEqual(listed.names.map((n) => n.name), ['EvilName-and-a-very-long']);
  // (an empty or blank name stands for the driver's name now)
  await directory.flag({ by: me.account.id, target: them.account.id, name: ' \u200b ', why: 'other' });
  assert.ok((await directory.reports())[0].names.some((n) => n.name === them.account.name));
  // (the list keeps REPORTS.listed accounts; one more drops the oldest, and its record goes too)
  const list = Array.from({ length: REPORTS.listed }, (_, i) => 'old-' + i);
  for (const id of list) await kv.put('flag:' + id, { id, count: 1, why: { other: 1 }, names: { 'n:x': { count: 1, by: [me.account.id] } }, first: t, last: t });
  await kv.put('flags', list);
  t += 61 * 60_000;
  await directory.flag({ by: me.account.id, target: them.account.id, why: 'other' });
  const kept = await kv.get('flags');
  assert.equal(kept.length, REPORTS.listed);
  assert.equal(kept[0], them.account.id);
  assert.equal(await kv.get('flag:old-' + (REPORTS.listed - 1)), undefined);
  assert.ok(await kv.get('flag:old-0'));
});

test('reports: a driver may send a handful an hour; deleting an account removes the reports about it', async () => {
  let t = 9_000_000;
  const directory = createDirectory({ kv: memoryKv(), now: () => t });
  const me = await directory.session({});
  const others = [];
  for (let i = 0; i < 22; i++) others.push(await directory.session({}));
  let kept = 0;
  for (const o of others) if ((await directory.flag({ by: me.account.id, target: o.account.id, why: 'other' })).ok) kept++;
  assert.equal(kept, 20);
  t += 61 * 60_000;
  assert.equal((await directory.flag({ by: me.account.id, target: others[21].account.id, why: 'other' })).ok, true);
  await directory.remove(others[0].token);
  assert.equal((await directory.reports(500)).some((r) => r.id === others[0].account.id), false);
});

test('the owner bans an account: it can no longer sign in or join a room; unban brings it back', async () => {
  const { directory } = await setup();
  const s = await directory.session({});
  const pid = (await directory.verify(s.token)).pid;
  assert.equal((await directory.moderate(pid, 'ban')).banned, true);
  assert.deepEqual(await directory.verify(s.token), { banned: true });
  assert.equal((await directory.session({ token: s.token })).error, 'banned');
  assert.equal((await directory.session({ guest: s.guest })).error, 'banned');
  assert.equal((await directory.moderate(s.account.id, 'unban')).banned, false);
  assert.equal((await directory.verify(s.token)).account, s.account.id);
  const before = (await directory.me(s.token)).name;
  assert.notEqual((await directory.moderate(pid, 'reset-name')).name, before);
  assert.equal((await directory.moderate(pid, 'shout')).error, 'action');
  assert.equal((await directory.moderate('nobody-here', 'ban')).error, 'unknown');
});

test('the HTTP routes: a report by public id, and the owner\'s review only with the admin token', async () => {
  const { directory } = await setup();
  const ADMIN = 'admin-token-for-tests-0123456789';
  const app = createApp({ directory, origins: ['fogcity-game://local'], adminToken: ADMIN });
  const call = async (method, path, { body, token, origin = 'fogcity-game://local' } = {}) => {
    const res = await app.handle(new Request('https://rooms.example' + path, { method, headers: { ...(origin ? { origin } : {}), ...(token ? { authorization: 'Bearer ' + token } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined }));
    return { res, data: res.status === 204 ? null : await res.json() };
  };
  const a = (await call('POST', '/mp/session', { body: {} })).data, b = (await call('POST', '/mp/session', { body: {} })).data;
  // (the game inside the apps is one of the pages that may use the server)
  assert.equal((await call('GET', '/mp/health')).res.headers.get('access-control-allow-origin'), 'fogcity-game://local');
  const pid = (await directory.verify(b.token)).pid;
  assert.equal((await call('POST', '/mp/report', { body: { pid, why: 'name' } })).res.status, 401);
  assert.equal((await call('POST', '/mp/report', { token: a.token, body: { pid, name: b.account.name, why: 'name', where: 'map' } })).data.reported, true);
  assert.equal((await call('POST', '/mp/report', { token: a.token, body: { pid: 'nobody-here' } })).res.status, 404);
  // (without the admin token the review routes are not there at all)
  assert.equal((await call('GET', '/mp/admin/reports')).res.status, 404);
  assert.equal((await call('GET', '/mp/admin/reports', { token: a.token })).res.status, 404);
  const list = await call('GET', '/mp/admin/reports', { token: ADMIN });
  assert.equal(list.data.reports[0].pid, pid);
  assert.equal((await call('POST', '/mp/admin/moderate', { token: ADMIN, body: { id: pid, action: 'ban' } })).data.banned, true);
  assert.equal((await call('POST', '/mp/session', { body: { token: b.token } })).data.error, 'banned');
  // (a server with no admin token has no review routes, whatever the request says)
  const closed = createApp({ directory });
  assert.equal((await closed.handle(new Request('https://rooms.example/mp/admin/reports', { headers: { authorization: 'Bearer ' } }))).status, 404);
});

/** memoryKv, and every key ever written to it (to read the whole store back). */
function keyedKv() {
  const kv = memoryKv(), keys = new Set();
  return { ...kv, keys, put: async (k, v) => { keys.add(k); await kv.put(k, v); } };
}

test('deleting an account takes its id off the reports it sent: the counts stay, and the drivers it reported keep their data', async () => {
  const kv = keyedKv();
  let t = 80_000_000;
  const directory = createDirectory({ kv, now: () => t });
  const everything = async () => { const out = []; for (const k of kv.keys) { const v = await kv.get(k); if (v !== undefined) out.push([k, v]); } return JSON.stringify(out); };
  const a = await directory.session({}), b = await directory.session({}), c = await directory.session({}), d = await directory.session({});
  const pidB = (await directory.verify(b.token)).pid, firstName = b.account.name;
  t += REPORTS.reporterAgeMs; // (old enough to count toward a reset, so A is on that list too)
  await directory.flag({ by: a.account.id, target: pidB, name: firstName, why: 'name' });
  await directory.flag({ by: d.account.id, target: pidB, name: firstName, why: 'name' });
  // (B again under a new name: A's id is on both of B's names)
  await directory.rename(b.token, 'Bay-Breeze');
  await directory.flag({ by: a.account.id, target: pidB, name: 'Bay-Breeze', why: 'driving' });
  await directory.flag({ by: a.account.id, target: c.account.id, why: 'driving' });
  // (A was reported too, so it is on the review list)
  await directory.flag({ by: b.account.id, target: a.account.id, why: 'other' });
  assert.deepEqual((await kv.get('flag:' + b.account.id)).names['n:' + firstName].by, [a.account.id, d.account.id]);
  assert.deepEqual((await kv.get('flag:' + b.account.id)).names['n:' + firstName].nameBy, [a.account.id, d.account.id]);
  const bBefore = await kv.get('acct:' + b.account.id);
  assert.equal(await directory.remove(a.token), true);
  assert.equal((await everything()).includes(a.account.id), false, 'no record names the deleted account');
  assert.deepEqual(await kv.get('flags'), [c.account.id, b.account.id]);
  const aboutB = await kv.get('flag:' + b.account.id), aboutC = await kv.get('flag:' + c.account.id);
  assert.equal(aboutB.count, 3);
  assert.deepEqual(aboutB.why, { name: 2, driving: 1 });
  assert.deepEqual(aboutB.names, { ['n:' + firstName]: { count: 2, by: [d.account.id], nameBy: [d.account.id] }, 'n:Bay-Breeze': { count: 1, by: [] } });
  assert.equal(aboutC.count, 1);
  assert.deepEqual(aboutC.why, { driving: 1 });
  assert.deepEqual(aboutC.names, { ['n:' + c.account.name]: { count: 1, by: [] } });
  assert.deepEqual((await directory.reports()).map((r) => [r.id, r.count]), [[c.account.id, 1], [b.account.id, 3]]);
  // (B's own account is as it was, and B still plays)
  assert.deepEqual(await kv.get('acct:' + b.account.id), bBefore);
  assert.equal(await kv.get('pid:' + pidB), b.account.id);
  assert.equal((await directory.verify(b.token)).account, b.account.id);
});

test('reports: names such as constructor, toString and __proto__ are kept like any other name, and change no other object', async () => {
  const directory = createDirectory({ kv: memoryKv() });
  const me = await directory.session({});
  const named = [];
  for (const name of ['constructor', 'toString', 'valueOf', 'hasOwnProperty']) {
    const s = await directory.session({});
    assert.equal((await directory.rename(s.token, name)).account.name, name);
    named.push([s.account.id, name]);
    // (once under the driver's name now, once under the name the reporter says they saw)
    assert.deepEqual(await directory.flag({ by: me.account.id, target: s.account.id, why: 'name' }), { ok: true, renamed: null });
    assert.deepEqual(await directory.flag({ by: me.account.id, target: s.account.id, name, why: 'other' }), { ok: true, renamed: null });
  }
  const other = await directory.session({});
  assert.deepEqual(await directory.flag({ by: me.account.id, target: other.account.id, name: '__proto__', why: 'other' }), { ok: true, renamed: null });
  assert.equal(({}).count, undefined, 'no report landed on every object');
  assert.equal(({}).by, undefined);
  const listed = await directory.reports();
  for (const [id, name] of named) assert.deepEqual(listed.find((r) => r.id === id).names, [{ name, count: 2, reporters: 1, nameReporters: 0 }]);
  assert.deepEqual(listed.find((r) => r.id === other.account.id).names, [{ name: '__proto__', count: 1, reporters: 1, nameReporters: 0 }]);
  // (deleting the reporter still finds its id on every one of those records)
  assert.equal(await directory.remove(me.token), true);
  assert.ok((await directory.reports()).every((r) => r.names.every((n) => n.reporters === 0)));
});

test('reports: a record keeps at most twelve different names, and past that a new name counts under the driver\'s name now', async () => {
  const directory = createDirectory({ kv: memoryKv() });
  const me = await directory.session({}), them = await directory.session({});
  assert.equal(REPORTS.names, 12);
  await directory.flag({ by: me.account.id, target: them.account.id, why: 'other' });
  for (let n = 1; n <= 14; n++) await directory.flag({ by: me.account.id, target: them.account.id, name: 'Seen-Name-' + n, why: 'other' });
  // (a name already on the record still counts under itself)
  await directory.flag({ by: me.account.id, target: them.account.id, name: 'Seen-Name-5', why: 'other' });
  const [listed] = await directory.reports();
  assert.equal(listed.count, 16);
  assert.equal(listed.names.length, REPORTS.names);
  assert.deepEqual(listed.names.map((n) => n.name), [them.account.name, ...Array.from({ length: 11 }, (_, i) => 'Seen-Name-' + (i + 1))]);
  assert.equal(listed.names.find((n) => n.name === them.account.name).count, 4);
  assert.equal(listed.names.find((n) => n.name === 'Seen-Name-5').count, 2);
});

test('reports: only a live account can report; a deleted or banned one is refused and goes on no record', async () => {
  const kv = memoryKv();
  const directory = createDirectory({ kv });
  const target = await directory.session({}), gone = await directory.session({}), banned = await directory.session({});
  await directory.remove(gone.token);
  assert.deepEqual(await directory.flag({ by: gone.account.id, target: target.account.id, why: 'name' }), { ok: false, error: 'auth' });
  await directory.moderate(banned.account.id, 'ban');
  assert.deepEqual(await directory.flag({ by: banned.account.id, target: target.account.id, why: 'name' }), { ok: false, error: 'auth' });
  assert.equal(await kv.get('flag:' + target.account.id), undefined);
  assert.deepEqual(await directory.reports(), []);
  // (over HTTP: a session that checked out, but whose account is gone when the report is kept, is told to sign in again)
  const app = createApp({ directory: { ...directory, verify: async () => ({ account: gone.account.id }) } });
  const res = await app.handle(new Request('https://rooms.example/mp/report', { method: 'POST', headers: { authorization: 'Bearer any', 'content-type': 'application/json' },
    body: JSON.stringify({ pid: (await directory.verify(target.token)).pid }) }));
  assert.equal(res.status, 401);
  assert.equal((await res.json()).error, 'auth');
});

test('a banned account cannot rename itself, and can still delete its data', async () => {
  const { directory } = await setup();
  const s = await directory.session({});
  await directory.moderate(s.account.id, 'ban');
  assert.deepEqual(await directory.rename(s.token, 'New-Name'), { error: 'banned', message: 'This account can no longer play online.' });
  assert.equal((await directory.me(s.token)).name, s.account.name);
  const app = createApp({ directory });
  const res = await app.handle(new Request('https://rooms.example/mp/me', { method: 'PATCH', headers: { authorization: 'Bearer ' + s.token, 'content-type': 'application/json' }, body: JSON.stringify({ name: 'New-Name' }) }));
  assert.equal(res.status, 400);
  assert.equal((await res.json()).error, 'banned');
  assert.equal(await directory.remove(s.token), true);
  assert.equal(await directory.me(s.token), null);
});

test('the owner deletes an account (a player asks by email): the account, its ids and the reports about it go, and its id leaves the reports it sent', async () => {
  const google = await fakeGoogle();
  const kv = keyedKv();
  let t = Date.now();
  const directory = createDirectory({ kv, now: () => t, googleClientId: CLIENT, googleKeys: google.keys });
  const everything = async () => { const out = []; for (const k of kv.keys) { const v = await kv.get(k); if (v !== undefined) out.push([k, v]); } return JSON.stringify(out); };
  // (A is a Google account with a race result; B and C are guests)
  const a = await directory.session({ google: await google.idToken({ sub: 'g-41', given_name: 'Ana' }) });
  const b = await directory.session({}), c = await directory.session({});
  await directory.record({ course: 'wharf', field: 2, rows: [{ account: a.account.id, place: 1, ms: 61_000 }, { account: b.account.id, place: 2, ms: 62_000 }] });
  const pidA = (await directory.verify(a.token)).pid, pidB = (await directory.verify(b.token)).pid;
  t += REPORTS.reporterAgeMs; // (old enough to count toward a reset, so A is on that list too)
  await directory.flag({ by: a.account.id, target: pidB, why: 'name' });
  await directory.flag({ by: c.account.id, target: pidB, why: 'driving' });
  await directory.flag({ by: b.account.id, target: pidA, why: 'other' });
  assert.equal(await kv.get('google:g-41'), a.account.id);
  assert.deepEqual(await kv.get('flags'), [a.account.id, b.account.id]);
  const bBefore = await kv.get('acct:' + b.account.id);
  // (by its public id, as the review list shows it)
  assert.deepEqual(await directory.moderate(pidA, 'delete'), { id: a.account.id, pid: pidA, deleted: true });
  assert.equal((await everything()).includes(a.account.id), false, 'no record names the deleted account');
  assert.equal(await kv.get('acct:' + a.account.id), undefined);
  assert.equal(await kv.get('pid:' + pidA), undefined);
  assert.equal(await kv.get('google:g-41'), undefined);
  assert.equal(await kv.get('flag:' + a.account.id), undefined);
  assert.deepEqual(await kv.get('flags'), [b.account.id]);
  // (the report that A sent stays, with its count, but no longer names A)
  const aboutB = await kv.get('flag:' + b.account.id);
  assert.equal(aboutB.count, 2);
  assert.deepEqual(aboutB.why, { name: 1, driving: 1 });
  assert.deepEqual(aboutB.names, { ['n:' + b.account.name]: { count: 2, by: [c.account.id], nameBy: [] } });
  // (A's session is no longer good; B is as it was)
  assert.equal(await directory.me(a.token), null);
  assert.equal(await directory.verify(a.token), null);
  assert.deepEqual(await kv.get('acct:' + b.account.id), bBefore);
  assert.equal((await directory.verify(b.token)).account, b.account.id);
  // (the same request again finds no account, by either id)
  assert.equal((await directory.moderate(pidA, 'delete')).error, 'unknown');
  assert.equal((await directory.moderate(a.account.id, 'delete')).error, 'unknown');
  // (the person signs in again: a new account, with no results)
  const again = await directory.session({ google: await google.idToken({ sub: 'g-41', given_name: 'Ana', exp: Math.floor(t / 1000) + 600 }) });
  assert.notEqual(again.account.id, a.account.id);
  assert.deepEqual(again.account.stats, { races: 0, wins: 0, podiums: 0, best: {} });
});

test('the HTTP routes: the owner deletes an account only with the admin token, and a delete also ends a ban', async () => {
  const { directory } = await setup();
  const ADMIN = 'admin-token-for-tests-0123456789';
  const app = createApp({ directory, adminToken: ADMIN });
  const call = async (method, path, { body, token } = {}) => {
    const res = await app.handle(new Request('https://rooms.example' + path, { method, headers: { ...(token ? { authorization: 'Bearer ' + token } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined }));
    return { res, data: await res.json() };
  };
  const moderate = (body, token) => call('POST', '/mp/admin/moderate', { token, body });
  const a = (await call('POST', '/mp/session', { body: {} })).data, b = (await call('POST', '/mp/session', { body: {} })).data;
  const pidA = (await directory.verify(a.token)).pid;
  // (without the admin token, or with a player's own token, the route is not there and nothing is deleted)
  assert.equal((await moderate({ id: a.account.id, action: 'delete' })).res.status, 404);
  assert.equal((await moderate({ id: a.account.id, action: 'delete' }, b.token)).res.status, 404);
  assert.equal((await moderate({ id: a.account.id, action: 'delete' }, a.token)).res.status, 404);
  assert.equal((await call('GET', '/mp/me', { token: a.token })).data.account.id, a.account.id);
  const done = await moderate({ id: a.account.id, action: 'delete' }, ADMIN);
  assert.equal(done.res.status, 200);
  assert.deepEqual(done.data, { id: a.account.id, pid: pidA, deleted: true });
  assert.equal((await call('GET', '/mp/me', { token: a.token })).res.status, 401);
  // (the other account is as it was; a second delete finds nothing; an action the server does not know is refused)
  assert.equal((await call('GET', '/mp/me', { token: b.token })).data.account.id, b.account.id);
  const twice = await moderate({ id: a.account.id, action: 'delete' }, ADMIN);
  assert.deepEqual([twice.res.status, twice.data.error], [400, 'unknown']);
  const odd = await moderate({ id: b.account.id, action: 'erase' }, ADMIN);
  assert.deepEqual([odd.res.status, odd.data.error], [400, 'action']);
  assert.equal((await call('GET', '/mp/me', { token: b.token })).res.status, 200);
  // (the deleted guest's device starts afresh: its old secret opens nothing)
  assert.notEqual((await call('POST', '/mp/session', { body: { guest: a.guest } })).data.account.id, a.account.id);
  // (a delete also ends a ban: the server keeps nothing to know the device by, so it gets a new account)
  assert.equal((await moderate({ id: b.account.id, action: 'ban' }, ADMIN)).data.banned, true);
  assert.equal((await call('POST', '/mp/session', { body: { guest: b.guest } })).data.error, 'banned');
  assert.equal((await moderate({ id: b.account.id, action: 'delete' }, ADMIN)).data.deleted, true);
  const fresh = await call('POST', '/mp/session', { body: { guest: b.guest } });
  assert.equal(fresh.res.status, 200);
  assert.notEqual(fresh.data.account.id, b.account.id);
});

test('a Google first name that fails the name rules becomes a friendly name', async () => {
  const { directory, google } = await setup();
  for (const [sub, given] of [['501', 'Sh1tHead'], ['502', '李'], ['503', 'Q']]) {
    const name = (await directory.session({ google: await google.idToken({ sub, given_name: given }) })).account.name;
    assert.match(name, /^[A-Za-z]+-\d{4}$/, given);
    assert.doesNotMatch(name, /^(Sh1tHead|Q)-/, given);
  }
});
