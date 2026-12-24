// Does the game's second try for a module that failed (waterfront/load-time/second-try.mjs) work in this browser?
// Also says whether the browser asks again for the same address, which the second try does not need.
//   node scripts/qa/waterfront/import-again.mjs [chromium|chrome|webkit|firefox]
// A small loopback site refuses each file once. Fails when the module itself does not
// arrive on a later try. When a file that it imports was the one refused, only some browsers recover: that is printed.
import http from 'node:http';
import fs from 'node:fs/promises';

const name = process.argv[2] ?? 'chromium';
const helper = await fs.readFile(new URL('../../../waterfront/load-time/second-try.mjs', import.meta.url), 'utf8');
const files = {
  '/': '<!doctype html><link rel="icon" href="data:,">', '/second-try.mjs': helper,
  '/plain.js': 'export const x = 1;', '/part.js': 'export const x = 1;',
  '/outer.js': 'import { x } from "./inner.js"; export { x };', '/inner.js': 'export const x = 1;',
  '/top.js': 'import { x } from "./middle.js"; export { x };', '/middle.js': 'import { x } from "./deep.js"; export { x };', '/deep.js': 'export const x = 1;',
};
const refuse = new Set(['/plain.js', '/part.js', '/inner.js', '/deep.js']);
const asked = {};
const server = http.createServer((request, response) => {
  const path = request.url.split('?')[0];
  asked[path] = (asked[path] ?? 0) + 1;
  response.setHeader('cache-control', 'no-cache');
  response.setHeader('content-type', path === '/' ? 'text/html' : 'text/javascript');
  if (refuse.delete(path)) response.statusCode = 503;
  response.end(response.statusCode === 503 || !files[path] ? '' : files[path]);
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const pw = await import('@playwright/test');
const browser = await pw[name === 'chrome' ? 'chromium' : name].launch({ channel: name === 'chrome' ? 'chrome' : undefined, executablePath: process.env.SMOKE_EXECUTABLE || undefined });
try {
  const page = await browser.newPage();
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  const plain = await page.evaluate(() => import('/plain.js').catch(() => import('/plain.js')).then(() => 'yes', () => 'no'));
  console.log(`${name} ${browser.version()}: asks again for the same address: ${plain}`);
  for (const [entry, refused, what] of [['/part.js', '/part.js', 'the module itself'], ['/outer.js', '/inner.js', 'a file it imports'], ['/top.js', '/deep.js', 'a file two steps in']]) {
    const answer = await page.evaluate(async (entry) => {
      const { importAgain } = await import('/second-try.mjs');
      return importAgain(() => import(entry + (globalThis.__fcAgain || '')), [100, 200, 300]).then((m) => (m.x === 1 ? 'ok' : 'wrong module'), (e) => e.message);
    }, entry);
    console.log(`${name} ${browser.version()}: ${what} refused once: ${answer} (asked ${asked[refused]} times)`);
    if (answer !== 'ok' && entry === refused) process.exitCode = 1;
  }
} finally {
  await browser.close();
  server.closeAllConnections();
  server.close();
}
