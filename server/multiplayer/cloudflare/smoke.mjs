// Checks a running multiplayer server from the outside: `node smoke.mjs <base url> [page origin]`.
// Two drivers sign in, meet in a private room, see each other's cars and get a race to its
// countdown. With a page origin, also checks that the page may call the server and another site may not.
const base = (process.argv[2] ?? 'http://127.0.0.1:8790').replace(/\/$/, '');
const pageOrigin = process.argv[3] ?? null;
const wsBase = base.replace(/^http/, 'ws');

function check(ok, what) {
  if (!ok) { console.error('FAIL: ' + what); process.exit(1); }
  console.log('ok: ' + what);
}
const json = async (method, path, { body, token, origin } = {}) => {
  const res = await fetch(base + path, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: 'Bearer ' + token } : {}), ...(origin ? { origin } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { res, data: await res.json().catch(() => null) };
};
function driver(code) {
  const ws = new WebSocket(wsBase + '/mp/room/' + code);
  const got = [], waiting = [];
  ws.addEventListener('message', (event) => {
    const m = JSON.parse(event.data);
    got.push(m);
    for (const w of [...waiting]) if (w.test(m)) { waiting.splice(waiting.indexOf(w), 1); w.resolve(m); }
  });
  return {
    ws,
    opened: new Promise((resolve, reject) => { ws.addEventListener('open', resolve, { once: true }); ws.addEventListener('error', () => reject(Error('socket refused')), { once: true }); }),
    send: (m) => ws.send(JSON.stringify(m)),
    next: (test, what) => got.find(test) ? Promise.resolve(got.find(test)) : new Promise((resolve, reject) => {
      waiting.push({ test, resolve });
      setTimeout(() => reject(Error('timed out waiting for ' + what)), 15_000);
    }),
  };
}

const health = await json('GET', '/mp/health');
check(health.res.ok && health.data?.ok, 'health');
const config = await json('GET', '/mp/config');
check(config.data?.version === 1, 'config (Google sign-in ' + (config.data?.googleClientId ? 'on' : 'off') + ')');
const one = await json('POST', '/mp/session', { body: {} }), two = await json('POST', '/mp/session', { body: {} });
check(one.data?.token && two.data?.token && one.data.account.id !== two.data.account.id, 'two guest sessions');
const me = await json('GET', '/mp/me', { token: one.data.token });
check(me.data?.account?.id === one.data.account.id, 'the account by its token');

const code = 'SMK' + Array.from({ length: 4 }, () => 'ABCDEFGHJKMNPQRSTUVWXYZ'[Math.floor(Math.random() * 23)]).join('');
const a = driver(code), b = driver(code);
await Promise.all([a.opened, b.opened]);
a.send({ t: 'hello', v: 1, session: one.data.token, car: 'taxi' });
const welcome = await a.next((m) => m.t === 'welcome', 'welcome');
check(welcome.code === code && welcome.players.length === 1, 'first driver seated in ' + code);
b.send({ t: 'hello', v: 1, session: two.data.token, car: 'taxi' });
await b.next((m) => m.t === 'welcome', 'welcome');
await a.next((m) => m.t === 'join', 'join');
check(true, 'second driver seated; the first was told');

const pose = [12.5, 3, -40.25, 1.571, 14, 0, 0, 0, 0];
const sent = Date.now();
a.send({ t: 'p', c: sent, s: pose, f: 0 });
const seen = await b.next((m) => m.t === 'p' && m.c === sent, 'pose');
check(JSON.stringify(seen.s) === JSON.stringify(pose), 'a car\'s place crosses the room in ' + (Date.now() - sent) + ' ms');
a.send({ t: 'ping', c: 7 });
const pong = await a.next((m) => m.t === 'pong', 'pong');
check(Math.abs(pong.now - Date.now()) < 60_000, 'the room\'s clock');

a.send({ t: 'race', a: 'propose', course: 'wharf' });
await b.next((m) => m.t === 'race' && m.phase === 'gather', 'race offer');
b.send({ t: 'race', a: 'in' });
await a.next((m) => m.t === 'race' && m.phase === 'grid', 'grid');
a.send({ t: 'race', a: 'ready' }); b.send({ t: 'race', a: 'ready' });
const count = await b.next((m) => m.t === 'race' && m.phase === 'countdown', 'countdown');
check(count.goAt > count.now, 'a race gets to its countdown');
a.send({ t: 'race', a: 'quit' }); b.send({ t: 'race', a: 'quit' });
await a.next((m) => m.t === 'race' && m.phase === 'idle', 'idle');
a.ws.close(); b.ws.close();

// who is online: two open games, no room, see each other's places
{
  const open = () => {
    const ws = new WebSocket(wsBase + '/mp/online'), got = [];
    ws.addEventListener('message', (event) => got.push(JSON.parse(event.data)));
    return { ws, got, opened: new Promise((resolve, reject) => { ws.addEventListener('open', resolve, { once: true }); ws.addEventListener('error', () => reject(Error('online socket refused')), { once: true }); }) };
  };
  const waitFor = async (fn, what) => { for (let i = 0; i < 150; i++) { const v = fn(); if (v) return v; await new Promise((r) => setTimeout(r, 100)); } throw Error('timed out waiting for ' + what); };
  const x = open(), y = open();
  await Promise.all([x.opened, y.opened]);
  x.ws.send(JSON.stringify({ t: 'hello', v: 1, session: one.data.token }));
  y.ws.send(JSON.stringify({ t: 'hello', v: 1, session: two.data.token }));
  await new Promise((r) => setTimeout(r, 1500));
  x.ws.send(JSON.stringify({ t: 'at', x: 321, z: -123, h: 0.5 }));
  await waitFor(() => x.got.length, 'the first answer');
  y.ws.send(JSON.stringify({ t: 'at', x: 0, z: 0, h: 0 }));
  const seen = await waitFor(() => y.got.find((m) => m.t === 'online' && m.list.some((e) => e[2] === 321 && e[3] === -123)), 'the other driver online');
  check(seen.count >= 2, 'who is online: a driver with no room is seen on the others\' map (' + seen.count + ' online)');
  x.ws.close(); y.ws.close();
}

if (pageOrigin) {
  const allowed = await json('GET', '/mp/health', { origin: pageOrigin });
  check(allowed.res.headers.get('access-control-allow-origin') === pageOrigin, 'the game page may call the server');
  const other = await json('GET', '/mp/health', { origin: 'https://example.org' });
  check(!other.res.headers.get('access-control-allow-origin'), 'another site may not');
}
await json('DELETE', '/mp/me', { token: one.data.token });
await json('DELETE', '/mp/me', { token: two.data.token });
console.log('Multiplayer server at ' + base + ' is up.');
process.exit(0);
