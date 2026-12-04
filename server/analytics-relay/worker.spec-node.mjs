import test from 'node:test';
import assert from 'node:assert/strict';
import { relay, upstreamFor } from './worker.mjs';

const base = 'https://fog-city-relay.example.workers.dev';

test('PostHog ingestion and asset paths go to PostHog; anything else is refused', () => {
  assert.equal(upstreamFor(base + '/e/?ip=0&_=1&ver=1.451.2&compression=gzip-js'), 'https://us.i.posthog.com/e/?ip=0&_=1&ver=1.451.2&compression=gzip-js');
  assert.equal(upstreamFor(base + '/i/v0/e/'), 'https://us.i.posthog.com/i/v0/e/');
  assert.equal(upstreamFor(base + '/batch/'), 'https://us.i.posthog.com/batch/');
  assert.equal(upstreamFor(base + '/flags/?v=2'), 'https://us.i.posthog.com/flags/?v=2');
  assert.equal(upstreamFor(base + '/static/array.js'), 'https://us-assets.i.posthog.com/static/array.js');
  for (const path of ['/', '/api/projects/1/', '/events', '/everything', '/admin']) assert.equal(upstreamFor(base + path), null, path);
});

test('a forwarded event keeps its body, drops cookies and carries the visitor address', async () => {
  let seen;
  const fake = async (url, init) => { seen = { url, init }; return new Response('{"status":1}', { status: 200 }); };
  const body = new Uint8Array([31, 139, 8, 0]);
  const response = await relay(new Request(base + '/e/?compression=gzip-js', {
    method: 'POST', body, headers: { cookie: 'session=1', 'content-type': 'text/plain', 'cf-connecting-ip': '203.0.113.9' },
  }), fake);
  assert.equal(response.status, 200);
  assert.equal(seen.url, 'https://us.i.posthog.com/e/?compression=gzip-js');
  assert.equal(seen.init.headers.get('cookie'), null);
  assert.equal(seen.init.headers.get('x-forwarded-for'), '203.0.113.9');
  assert.deepEqual(new Uint8Array(seen.init.body), body);
});

test('unknown paths never reach PostHog and /health answers', async () => {
  const fake = async () => { throw new Error('should not fetch'); };
  assert.equal((await relay(new Request(base + '/api/projects/'), fake)).status, 404);
  assert.equal(await (await relay(new Request(base + '/health'), fake)).text(), 'ok');
});
