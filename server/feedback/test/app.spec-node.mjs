// Issue 721, tests 5 to 8: the feedback server's checks, limits, review queue and GitHub posting.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createFeedbackApp, RATES } from '../app.mjs';
import { memoryStore } from '../store-memory.mjs';
import { d1Store } from '../store-d1.mjs';
import { fakeD1 } from './fake-d1.mjs';

const STORES = { memory: () => memoryStore(), d1: () => d1Store(fakeD1()) };

const ORIGIN = 'https://fogcity.fun';
const ADMIN = 'a'.repeat(32);

function setup({ github = null, transcribe = null, kind = 'memory' } = {}) {
  let t = Date.parse('2026-12-29T12:00:00Z');
  const store = STORES[kind]();
  const posted = [];
  const gh = github ?? {
    async createIssue(title, body) { posted.push({ kind: 'issue', title, body }); return { number: 900 + posted.length, url: 'https://github.com/x/y/issues/' + (900 + posted.length) }; },
    async comment(number, body) { posted.push({ kind: 'comment', number, body }); },
  };
  const app = createFeedbackApp({ store, config: { origins: [ORIGIN], adminToken: ADMIN, salt: 'pepper' }, github: gh, transcribe, now: () => t });
  const send = (text, ip = '203.0.113.9', more = {}) => app(new Request('https://fb.example/feedback', {
    method: 'POST', headers: { origin: ORIGIN, 'cf-connecting-ip': ip, 'content-type': 'application/json' }, body: JSON.stringify({ text, spoken: true, ...more }) }));
  const adminCall = (method, body, query = '') => app(new Request('https://fb.example/admin/feedback' + query, {
    method, headers: { authorization: 'Bearer ' + ADMIN, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }));
  return { app, store, posted, send, adminCall, tick: (ms) => { t += ms; } };
}

test('a request lands in the queue cleaned, with no address or audio kept (tests 5 and 7)', async () => {
  const s = setup();
  const res = await s.send('Add motorcycles! email me at kid@example.com or 415 555 0134', '198.51.100.7');
  assert.equal(res.status, 201);
  assert.equal((await res.json()).removed, 2);
  const kept = JSON.stringify(s.store.dump());
  for (const secret of ['kid@example.com', '555 0134', '198.51.100.7']) assert.ok(!kept.includes(secret), secret);
  assert.equal(s.posted.length, 0, 'nothing goes to GitHub before review');
});

test('only the game may send, and junk gets a reason (tests 4 and 6)', async () => {
  const s = setup();
  const foreign = await s.app(new Request('https://fb.example/feedback', { method: 'POST', headers: { origin: 'https://evil.example' }, body: '{"text":"add boats"}' }));
  assert.equal(foreign.status, 403);
  for (const text of ['hi', 'x'.repeat(700), 'lol lol lol lol lol', 'aaaaaaaaaaaaaaaa']) {
    const res = await s.send(text);
    assert.ok([413, 422].includes(res.status), text);
    assert.ok((await res.json()).message);
  }
});

for (const kind of Object.keys(STORES)) test(`limits per address and in all, ${kind} store (test 6)`, async () => {
  const s = setup({ kind });
  for (let i = 0; i < RATES.hour.limit; i++) assert.equal((await s.send(`please add boat number ${'abcdefghij'[i]} to the bay`)).status, 201);
  assert.equal((await s.send('please add a blimp over the bay')).status, 429);
  assert.equal((await s.send('please add a blimp over the bay', '192.0.2.1')).status, 201, 'another address is not held up');
  s.tick(RATES.hour.windowMs + 1);
  assert.equal((await s.send('please add a blimp over the bay')).status, 201);
  assert.equal((await s.send('please add a blimp over the bay')).status, 409, 'the same words again are refused');
  // day: 20 per address
  const s2 = setup({ kind });
  let sent = 0;
  for (let h = 0; h < 6; h++) { for (let i = 0; i < 5; i++) if ((await s2.send(`idea ${h} ${'abcde'[i]} more parks with trees`)).status === 201) sent++; s2.tick(RATES.hour.windowMs + 1); }
  assert.equal(sent, RATES.day.limit);
});

for (const kind of Object.keys(STORES)) test(`a group is approved into one issue, later requests become a +N comment, ${kind} store (tests 7 and 8)`, async () => {
  const s = setup({ kind });
  await s.send('add motorcycles', '192.0.2.1');
  await s.send('please add a motorbike @octocat', '192.0.2.2');
  await s.send('can we ride motorcycles', '192.0.2.3');
  await s.send('the music is too loud', '192.0.2.4');
  const { groups } = await (await s.adminCall('GET')).json();
  assert.equal(groups.length, 2);
  assert.equal(groups[0].count, 3);
  const approve = await s.adminCall('POST', { group: groups[0].id, action: 'approve' });
  assert.equal(approve.status, 200);
  assert.equal(s.posted.length, 1);
  assert.match(s.posted[0].title, /^Player request: /);
  assert.match(s.posted[0].body, /^3 players asked/);
  assert.ok(!s.posted[0].body.includes('@octocat'));
  assert.ok(!/192\.0\.2/.test(s.posted[0].body));
  await s.send('motorcycles please!!', '192.0.2.5');
  const again = await (await s.adminCall('GET')).json();
  const g = again.groups.find((x) => x.id === groups[0].id);
  assert.equal(g.unposted, 1);
  await s.adminCall('POST', { group: g.id, action: 'approve' });
  assert.equal(s.posted[1].kind, 'comment');
  assert.equal(s.posted[1].number, 901);
  assert.match(s.posted[1].body, /^\+1 more player/);
  const music = groups[1];
  await s.adminCall('POST', { group: music.id, action: 'reject' });
  assert.equal(s.posted.length, 2);
  assert.equal((await (await s.adminCall('GET', null, '?status=rejected')).json()).groups.length, 1);
});

test('the review routes need the admin token', async () => {
  const s = setup();
  assert.equal((await s.app(new Request('https://fb.example/admin/feedback'))).status, 401);
  assert.equal((await s.app(new Request('https://fb.example/admin/feedback', { headers: { authorization: 'Bearer wrong' } }))).status, 401);
});

test('speech to text is off unless a transcriber is set, and keeps nothing', async () => {
  const off = setup();
  const req = () => new Request('https://fb.example/feedback/transcribe', { method: 'POST', headers: { origin: ORIGIN, 'content-type': 'audio/webm' }, body: new Uint8Array(1000) });
  assert.equal((await off.app(req())).status, 503);
  const on = setup({ transcribe: async (bytes) => `heard ${bytes.byteLength} bytes` });
  const res = await on.app(req());
  assert.equal(res.status, 200);
  assert.equal((await res.json()).text, 'heard 1000 bytes');
  assert.equal(on.store.dump().requests.length, 0);
});

test('the game page may call it across origins', async () => {
  const s = setup();
  const pre = await s.app(new Request('https://fb.example/feedback', { method: 'OPTIONS', headers: { origin: ORIGIN } }));
  assert.equal(pre.headers.get('access-control-allow-origin'), ORIGIN);
});
