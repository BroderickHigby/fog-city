import assert from 'node:assert/strict';
import { createServer, get } from 'node:http';
import { randomBytes } from 'node:crypto';
import test from 'node:test';
import { createLine } from './line.mjs';

// One loopback server whose answers go through the line; each test downloads from it.
async function serve(line, bodies) {
  const server = createServer((req, res) => {
    const body = bodies[req.url];
    line.send(res, 200, { 'content-length': body.length }, body);
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  return server;
}
const fetchBody = (port, url) => new Promise((ok, fail) => {
  const t0 = performance.now();
  get({ host: '127.0.0.1', port, path: url }, (res) => {
    const parts = [];
    let firstAt = null;
    res.on('data', (part) => { firstAt ??= performance.now() - t0; parts.push(part); });
    res.on('end', () => ok({ body: Buffer.concat(parts), ms: performance.now() - t0, firstAt }));
  }).on('error', fail);
});

test('the line sends every byte at its speed, after its latency', async () => {
  const line = createLine({ mbps: 8, latencyMs: 60 }); // 1,000,000 bytes a second
  const body = randomBytes(250_000);
  const server = await serve(line, { '/a': body });
  try {
    const got = await fetchBody(server.address().port, '/a');
    assert.ok(got.body.equals(body), 'the same bytes');
    assert.ok(got.firstAt >= 55, 'nothing before the latency: ' + got.firstAt);
    // 250 kB at 1 MB/s: 250 ms after the 60 ms latency (a loose band for a busy test machine)
    assert.ok(got.ms > 260 && got.ms < 520, 'took ' + got.ms.toFixed(0) + ' ms');
    assert.equal(line.stats.bytes, body.length);
  } finally { server.close(); }
});

test('answers that send at once share the line evenly', async () => {
  const line = createLine({ mbps: 8, latencyMs: 0 });
  const big = randomBytes(300_000), small = randomBytes(100_000);
  const server = await serve(line, { '/big': big, '/small': small });
  try {
    const port = server.address().port;
    const [a, b] = await Promise.all([fetchBody(port, '/big'), fetchBody(port, '/small')]);
    assert.ok(a.body.equals(big) && b.body.equals(small));
    // Shared evenly, the small one ends after 200 kB went by (about 200 ms); the big one after all 400 kB.
    assert.ok(b.ms > 150 && b.ms < 330, 'small took ' + b.ms.toFixed(0) + ' ms');
    assert.ok(a.ms > 340 && a.ms < 620, 'big took ' + a.ms.toFixed(0) + ' ms');
  } finally { server.close(); }
});
