// Accounts, sessions and "Sign in with Google" (against a key pair made here, never Google itself),
// what a race result adds to an account, and which open room a driver is sent to.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../app.mjs';
import { toBase64Url, readToken, signToken } from '../auth.mjs';
import { createDirectory, memoryKv } from '../directory.mjs';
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
  assert.deepEqual(await directory.verify(first.token), { account: first.account.id, name: first.account.name, signedIn: false });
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
