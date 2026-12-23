// The local server end to end, over real sockets on loopback: sign in, take a place in a room, see
// each other's cars, race, and find the result on the account.
import test from 'node:test';
import assert from 'node:assert/strict';
import { WebSocket } from 'ws';
import { RATES } from '../app.mjs';
import { startServer } from '../main.mjs';

function client(base, code, { origin } = {}) {
  const ws = new WebSocket(base + '/mp/room/' + code, origin ? { headers: { origin } } : undefined);
  const got = [], waiting = [];
  ws.on('message', (data) => {
    const m = JSON.parse(data.toString());
    got.push(m);
    for (const w of [...waiting]) if (w.test(m)) { waiting.splice(waiting.indexOf(w), 1); w.resolve(m); }
  });
  return {
    ws, got,
    opened: new Promise((resolve, reject) => { ws.once('open', resolve); ws.once('error', reject); }),
    closed: new Promise((resolve) => ws.once('close', (code) => resolve(code))),
    send: (m) => ws.send(JSON.stringify(m)),
    /** The next (or an already received) message that passes `test`. */
    next(testFn, ms = 3000) {
      const have = got.find(testFn);
      if (have) return Promise.resolve(have);
      return new Promise((resolve, reject) => {
        const w = { test: testFn, resolve };
        waiting.push(w);
        setTimeout(() => reject(Error('no such message in ' + ms + ' ms; got ' + JSON.stringify(got.slice(-5)))), ms).unref();
      });
    },
  };
}

test('two drivers sign in, meet in a room, see each other and race', async (t) => {
  let now = Date.now();
  // (the test moves the room's clock itself, so the race's waits take no real time)
  const running = await startServer({ port: 0, now: () => now });
  t.after(() => running.close());
  const post = async (path, body) => (await fetch(running.url + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json();
  const ana = await post('/mp/session', {}), ben = await post('/mp/session', {});
  await fetch(running.url + '/mp/me', { method: 'PATCH', headers: { authorization: 'Bearer ' + ana.token, 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Ana' }) });

  const a = client(running.ws, 'QUAKE');
  await a.opened;
  a.send({ t: 'hello', v: 1, session: ana.token, car: 'taxi' });
  const welcomeA = await a.next((m) => m.t === 'welcome');
  assert.equal(welcomeA.players[0].name, 'Ana');

  const b = client(running.ws, 'QUAKE', { origin: 'http://127.0.0.1:5173' });
  await b.opened;
  b.send({ t: 'hello', v: 1, session: ben.token, car: 'riptide-spider' });
  const welcomeB = await b.next((m) => m.t === 'welcome');
  assert.equal(welcomeB.you, 1);
  assert.equal((await a.next((m) => m.t === 'join')).p.car, 'riptide-spider');

  a.send({ t: 'p', c: 1, s: [100, 2, -300, 1.5, 12, 0, 0, 0, 0.1], f: 0 });
  assert.deepEqual((await b.next((m) => m.t === 'p')).s, [100, 2, -300, 1.5, 12, 0, 0, 0, 0.1]);
  b.send({ t: 'ping', c: 42 });
  assert.equal((await b.next((m) => m.t === 'pong')).c, 42);
  b.send({ t: 'honk' });
  assert.equal((await a.next((m) => m.t === 'honk')).i, 1);

  a.send({ t: 'race', a: 'propose', course: 'wharf' });
  await b.next((m) => m.t === 'race' && m.phase === 'gather');
  b.send({ t: 'race', a: 'in' });
  await a.next((m) => m.t === 'race' && m.phase === 'grid');
  a.send({ t: 'race', a: 'ready' }); b.send({ t: 'race', a: 'ready' });
  const count = await a.next((m) => m.t === 'race' && m.phase === 'countdown');
  now = count.goAt + 1;
  await a.next((m) => m.t === 'race' && m.phase === 'racing', 2000);
  now += 62_000;
  a.send({ t: 'race', a: 'finish', ms: 62_000 });
  await b.next((m) => m.t === 'race' && m.phase === 'racing' && m.done.length === 1);
  now += 3_000;
  b.send({ t: 'race', a: 'finish', ms: 65_000 });
  const result = await a.next((m) => m.t === 'race' && m.phase === 'result');
  assert.deepEqual(result.rows.map((r) => [r.place, r.name, r.ms]), [[1, 'Ana', 62_000], [2, welcomeB.players[1].name, 65_000]]);

  // (the result reaches the accounts)
  await new Promise((r) => setTimeout(r, 50));
  const me = await (await fetch(running.url + '/mp/me', { headers: { authorization: 'Bearer ' + ana.token } })).json();
  assert.deepEqual(me.account.stats, { races: 1, wins: 1, podiums: 1, best: { wharf: 62_000 } });

  b.ws.close();
  assert.equal((await a.next((m) => m.t === 'leave')).i, 1);
  a.ws.close();
});

test('the door: a page on another site is refused, a bad code is refused, a silent or rude socket is closed', async (t) => {
  const running = await startServer({ port: 0 });
  t.after(() => running.close());
  await assert.rejects(client(running.ws, 'QUAKE', { origin: 'https://evil.example' }).opened);
  await assert.rejects(client(running.ws, 'no').opened);
  const rude = client(running.ws, 'QUAKE');
  await rude.opened;
  rude.send({ t: 'p', c: 1, s: [], f: 0 });
  assert.equal(await rude.closed, 4007);
  const old = client(running.ws, 'QUAKE');
  await old.opened;
  old.send({ t: 'hello', v: 0 });
  assert.equal((await old.next((m) => m.t === 'err')).code, 'version');
  assert.equal(await old.closed, 4004);
  // (no session: a visitor still gets a seat, under a friendly name and not the one its hello asks for)
  const visitor = client(running.ws, 'QUAKE');
  await visitor.opened;
  visitor.send({ t: 'hello', v: 1, name: 'Karl-the-Fog' });
  assert.match((await visitor.next((m) => m.t === 'welcome')).players[0].name, /^[A-Za-z]+-\d{4}$/);
  visitor.ws.close();
});

test('the game inside the apps: its origin opens room and online sockets when the server lists it; another origin is refused', async (t) => {
  const APP = 'fogcity-game://local';
  const running = await startServer({ port: 0, origins: [APP] });
  t.after(() => running.close());
  const opens = (url, origin) => new Promise((resolve) => {
    const ws = new WebSocket(url, { headers: { origin } });
    ws.once('open', () => { ws.close(); resolve(true); });
    ws.once('error', () => resolve(false));
  });
  const room = client(running.ws, 'QUAKE', { origin: APP });
  await room.opened;
  room.send({ t: 'hello', v: 1 });
  assert.equal((await room.next((m) => m.t === 'welcome')).code, 'QUAKE');
  room.ws.close();
  assert.equal(await opens(running.ws + '/mp/online', APP), true);
  for (const path of ['/mp/room/QUAKE', '/mp/online']) assert.equal(await opens(running.ws + path, 'https://evil.example'), false, path);
  // (a server that does not list the apps' origin refuses it)
  const plain = await startServer({ port: 0 });
  t.after(() => plain.close());
  for (const path of ['/mp/room/QUAKE', '/mp/online']) assert.equal(await opens(plain.ws + path, APP), false, path);
});

test('open rooms: the directory sends the next driver where the others are', async (t) => {
  const running = await startServer({ port: 0 });
  t.after(() => running.close());
  const quick = async (not = '') => (await fetch(running.url + '/mp/quick' + (not ? '?not=' + not : ''))).json();
  assert.deepEqual(await quick(), { code: 'OPEN1', count: 0 });
  const a = client(running.ws, 'OPEN2');
  await a.opened;
  a.send({ t: 'hello', v: 1 });
  assert.equal((await a.next((m) => m.t === 'welcome')).open, true);
  assert.deepEqual(await quick(), { code: 'OPEN2', count: 1 });
  a.ws.close();
  await a.closed;
  await new Promise((r) => setTimeout(r, 30));
  assert.deepEqual(await quick(), { code: 'OPEN1', count: 0 });
});

test('a room is one room however slowly its drivers say hello', async (t) => {
  // (the room's clock ticks between a socket opening and its hello: the room must not be thrown away meanwhile)
  const running = await startServer({ port: 0 });
  t.after(() => running.close());
  const a = client(running.ws, 'SLOWA');
  await a.opened;
  await new Promise((r) => setTimeout(r, 700));
  const b = client(running.ws, 'SLOWA');
  await b.opened;
  await new Promise((r) => setTimeout(r, 700));
  a.send({ t: 'hello', v: 1 });
  await a.next((m) => m.t === 'welcome');
  b.send({ t: 'hello', v: 1 });
  assert.equal((await b.next((m) => m.t === 'welcome')).players.length, 2);
  a.ws.close(); b.ws.close();
});

test('who is online: two open games see each other on the map without a room, and a stranger site is refused', async (t) => {
  const running = await startServer({ port: 0 });
  t.after(() => running.close());
  const ana = await (await fetch(running.url + '/mp/session', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).json();
  await fetch(running.url + '/mp/me', { method: 'PATCH', headers: { authorization: 'Bearer ' + ana.token, 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Ana' }) });
  const open = (headers) => {
    const ws = new WebSocket(running.ws + '/mp/online', headers ? { headers } : undefined);
    const got = [];
    ws.on('message', (d) => got.push(JSON.parse(d.toString())));
    return { ws, got, opened: new Promise((resolve, reject) => { ws.once('open', resolve); ws.once('error', reject); }), send: (m) => ws.send(JSON.stringify(m)) };
  };
  const wait = async (fn) => { for (let i = 0; i < 100; i++) { const v = fn(); if (v) return v; await new Promise((r) => setTimeout(r, 20)); } throw Error('timed out'); };
  const a = open(), b = open();
  await Promise.all([a.opened, b.opened]);
  a.send({ t: 'hello', v: 1, session: ana.token });
  b.send({ t: 'hello', v: 1 });
  await wait(() => running.online.size === 2 && [...running.online.values()].every(Boolean));
  a.send({ t: 'at', x: 100.4, z: -200, h: 1.5 });
  await wait(() => a.got.length);
  b.send({ t: 'at', x: 0, z: 0, h: 0 });
  const seen = await wait(() => b.got.find((m) => m.t === 'online'));
  assert.deepEqual(seen.list.map(([, name, x, z, h]) => [name, x, z, h]), [['Ana', 100, -200, 1.5]]);
  assert.equal(seen.count, 2);
  b.send({ t: 'at', x: 1, z: 1, h: 0 });
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(b.got.length, 1, 'a second place within a second is not answered');
  b.ws.close();
  await wait(() => running.online.size === 1);

  const stranger = new WebSocket(running.ws + '/mp/online', { headers: { origin: 'https://example.org' } });
  const refused = await new Promise((resolve) => { stranger.once('error', () => resolve(true)); stranger.once('open', () => resolve(false)); });
  assert.ok(refused);
  a.ws.close();
});

test('many players behind one address: only new accounts count against its limit', async (t) => {
  const running = await startServer({ port: 0 });
  t.after(() => running.close());
  const post = (body) => fetch(running.url + '/mp/session', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const first = await (await post({})).json();
  for (let i = 1; i < RATES.session.limit; i++) assert.equal((await post({})).status, 200);
  assert.equal((await post({})).status, 429, 'one new account too many');
  assert.equal((await post({ token: 'made-up', guest: { id: 'x', secret: 'y' } })).status, 429, 'a made-up key is a new account');
  // (a device that has played before comes back, by its token or by its guest key)
  assert.equal((await post({ token: first.token })).status, 200);
  assert.equal((await (await post({ guest: first.guest })).json()).account.id, first.account.id);
});
