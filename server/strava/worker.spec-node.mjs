// node --test server/strava/worker.spec-node.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { handle, allowedOrigin } from './worker.mjs';

const GAME = 'https://fogcity.fun';
const req = (path, init = {}) => new Request('https://fog-city-strava.example.workers.dev' + path, { ...init, headers: { origin: GAME, ...(init.headers ?? {}) } });
function fakeStrava() {
  const calls = [];
  const fetchImpl = async (url, init) => { calls.push({ url, init }); return new Response(JSON.stringify({ ok: true, url }), { status: 200, headers: { 'content-type': 'application/json' } }); };
  return { calls, fetchImpl };
}

test('only the game\'s pages may call it from a browser', () => {
  for (const o of ['https://fogcity.fun', 'https://www.fogcity.fun', 'http://localhost:5173', 'http://127.0.0.1:8080', 'https://fog-city-preview.broderickhigby.workers.dev']) assert.ok(allowedOrigin(o), o);
  for (const o of ['https://evil.example', 'http://fogcity.fun', 'https://fogcity.fun.evil.example', 'https://other.broderickhigby.workers.dev', '', null]) assert.ok(!allowedOrigin(o), String(o));
});
test('health, config and the CORS answer', async () => {
  assert.equal(await (await handle(req('/health'))).text(), 'ok');
  assert.deepEqual(await (await handle(req('/config'), { STRAVA_CLIENT_ID: '123' })).json(), { clientId: '123' });
  const pre = await handle(req('/api/uploads', { method: 'OPTIONS' }));
  assert.equal(pre.status, 204);
  assert.equal(pre.headers.get('access-control-allow-origin'), GAME);
  const bad = await handle(new Request('https://x.workers.dev/config', { headers: { origin: 'https://evil.example' } }));
  assert.equal(bad.status, 403);
});
test('the token trade uses the Worker\'s secret, or the one the page brings', async () => {
  const s = fakeStrava();
  await handle(req('/token', { method: 'POST', body: JSON.stringify({ grant_type: 'authorization_code', code: 'abc' }) }), { STRAVA_CLIENT_ID: '1', STRAVA_CLIENT_SECRET: 'sec' }, s.fetchImpl);
  assert.equal(s.calls[0].url, 'https://www.strava.com/oauth/token');
  assert.deepEqual(Object.fromEntries(new URLSearchParams(s.calls[0].init.body)), { client_id: '1', client_secret: 'sec', grant_type: 'authorization_code', code: 'abc' });
  await handle(req('/token', { method: 'POST', body: JSON.stringify({ grant_type: 'refresh_token', refresh_token: 'r', client_id: '9', client_secret: 'own' }) }), {}, s.fetchImpl);
  assert.deepEqual(Object.fromEntries(new URLSearchParams(s.calls[1].init.body)), { client_id: '9', client_secret: 'own', grant_type: 'refresh_token', refresh_token: 'r' });
  const none = await handle(req('/token', { method: 'POST', body: JSON.stringify({ grant_type: 'refresh_token', refresh_token: 'r' }) }), {}, s.fetchImpl);
  assert.equal(none.status, 503);
  const odd = await handle(req('/token', { method: 'POST', body: JSON.stringify({ grant_type: 'password' }) }), { STRAVA_CLIENT_ID: '1', STRAVA_CLIENT_SECRET: 's' }, s.fetchImpl);
  assert.equal(odd.status, 400);
});
test('only the upload, status, manual entry and athlete paths reach Strava, with the bearer token', async () => {
  const s = fakeStrava();
  const auth = { authorization: 'Bearer tok_123' };
  const up = await handle(req('/api/uploads', { method: 'POST', headers: { ...auth, 'content-type': 'multipart/form-data; boundary=x' }, body: 'file' }), {}, s.fetchImpl);
  assert.equal(up.status, 200);
  assert.equal(s.calls[0].url, 'https://www.strava.com/api/v3/uploads');
  assert.equal(s.calls[0].init.headers.authorization, 'Bearer tok_123');
  assert.equal(s.calls[0].init.headers['content-type'], 'multipart/form-data; boundary=x');
  await handle(req('/api/uploads/12345678901', { headers: auth }), {}, s.fetchImpl);
  assert.equal(s.calls[1].url, 'https://www.strava.com/api/v3/uploads/12345678901');
  for (const [method, path] of [['DELETE', '/api/activities/1'], ['GET', '/api/athlete/activities'], ['POST', '/api/uploads/1'], ['GET', '/api/segments/1']]) {
    assert.equal((await handle(req(path, { method, headers: auth }), {}, s.fetchImpl)).status, 404, method + ' ' + path);
  }
  assert.equal((await handle(req('/api/athlete'), {}, s.fetchImpl)).status, 401);
  assert.equal(s.calls.length, 2);
});
