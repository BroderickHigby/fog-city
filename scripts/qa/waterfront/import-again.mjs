// Does this browser ask the server again for a module that failed? (waterfront/load-time/second-try.mjs relies on it.)
//   node scripts/qa/waterfront/import-again.mjs [chromium|chrome|webkit|firefox]
// A small loopback site refuses each file once. Prints one line per case; fails when a case does not recover.
import http from 'node:http';
import fs from 'node:fs/promises';

const name = process.argv[2] ?? 'chromium';
const helper = await fs.readFile(new URL('../../../waterfront/load-time/second-try.mjs', import.meta.url), 'utf8');
const files = {
  '/': '<!doctype html><link rel="icon" href="data:,">', '/second-try.mjs': helper,
  '/part.js': 'export const x = 1;',
  '/outer.js': 'import { x } from "./inner.js"; export { x };', '/inner.js': 'export const x = 1;',
  '/top.js': 'import { x } from "./middle.js"; export { x };', '/middle.js': 'import { x } from "./deep.js"; export { x };', '/deep.js': 'export const x = 1;',
};
const refuse = new Set(['/part.js', '/inner.js', '/deep.js']);
const asked = {};
const server = http.createServer((request, response) => {
  const path = request.url;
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
  for (const [entry, refused, what] of [['/part.js', '/part.js', 'the module itself'], ['/outer.js', '/inner.js', 'a file it imports'], ['/top.js', '/deep.js', 'a file two steps in']]) {
    const answer = await page.evaluate(async (entry) => {
      const { importAgain } = await import('/second-try.mjs');
      return importAgain(() => import(entry), [100, 200, 300]).then((m) => (m.x === 1 ? 'ok' : 'wrong module'), (e) => e.message);
    }, entry);
    console.log(`${name} ${browser.version()}: ${what} refused once: ${answer} (asked ${asked[refused]} times)`);
    if (answer !== 'ok') process.exitCode = 1;
  }
} finally {
  await browser.close();
  server.closeAllConnections();
  server.close();
}
