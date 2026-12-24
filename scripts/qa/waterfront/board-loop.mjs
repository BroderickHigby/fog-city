// Plays the online board's part of the Presidio run in a real browser, on this machine:
// `node scripts/qa/waterfront/board-loop.mjs [picture folder]`.
// A board in memory holds two other drivers' times. The page ends a run between them: the results card must
// show rank 2 of 3 and the list must agree. Then the player hides one driver and reports the other, and the
// owner's moderation tool (scripts/moderation/reports.mjs) lists the report, resets the name and closes it.
// PLAYWRIGHT_CHROMIUM_EXECUTABLE: another Chromium than Playwright's own. It waits on states, never on frame rate.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import path from 'node:path';
import { promisify } from 'node:util';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { readConfig } from '../../../server/leaderboard/config.mjs';
import { startServer } from '../../../server/leaderboard/main.mjs';
import { openSqliteStore } from '../../../server/leaderboard/store/sqlite.mjs';
import { RUN } from '../../../waterfront/sticky/presidio-run.mjs';

const shots = process.argv[2] ?? null, ADMIN = 'board-check-admin-token-0001';
const t0 = Date.now(), log = (...a) => console.log(String(Math.round((Date.now() - t0) / 1000)).padStart(4) + ' s', ...a);
const vite = await createServer({ server: { port: 0, host: '127.0.0.1', hmr: false }, logLevel: 'error' });
await vite.listen();
const origin = 'http://127.0.0.1:' + vite.httpServer.address().port;
// (clockSlackMs: a chosen time is accepted without waiting it out; the server's own tests cover that rule)
const board = await startServer({ config: { ...readConfig({}), port: 0, origins: [origin], adminToken: ADMIN, clockSlackMs: 60 * 60_000 }, store: openSqliteStore(':memory:') });
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined, args: ['--enable-unsafe-swiftshader'] });

async function api(route, { method = 'POST', body, token } = {}) {
  const res = await fetch(board.url + route, { method, headers: { ...(body && { 'content-type': 'application/json' }), ...(token && { authorization: 'Bearer ' + token }) }, body: body && JSON.stringify(body) });
  const data = await res.json();
  assert.ok(res.ok, route + ' ' + res.status + ' ' + JSON.stringify(data));
  return data;
}
async function rival(timeMs) {
  const me = await api('/players'), token = me.token ?? me.secret;
  const { runToken } = await api('/runs', { token, body: { courseId: RUN.id } });
  await api('/runs/finish', { token, body: { runToken, courseId: RUN.id, timeMs } });
  return me.name;
}
const moderation = async (...args) => JSON.parse((await promisify(execFile)(process.execPath, ['scripts/moderation/reports.mjs', ...args, '--json'],
  { env: { PATH: process.env.PATH, BOARD_URL: board.url, BOARD_ADMIN_TOKEN: ADMIN } })).stdout);
let failed = null, page = null;
try {
  const fast = await rival(300_000), slow = await rival(700_000);
  page = await browser.newPage({ viewport: { width: 900, height: 700 }, deviceScaleFactor: 1 });
  page.setDefaultTimeout(240_000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  // (drawing on the CPU keeps the page too busy to read the board's answers in time: once driving, leave room between frames)
  await page.addInitScript(() => {
    const draw = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (f) => (window.__calm ? setTimeout(() => draw(f), 1500) : draw(f));
  });
  const until = (what, fn, arg) => page.waitForFunction(fn, arg, { timeout: 240_000, polling: 250 }).then(() => log(what), () => { throw Error('never happened: ' + what); });
  const shot = async (name) => { if (shots) await page.screenshot({ path: path.join(shots, name + '.png'), timeout: 120_000 }); };
  const rows = () => page.evaluate(() => [...document.querySelectorAll('.board-panel ol li')].map((li) => [...li.querySelectorAll(':scope > span:not(.acts)')].map((s) => s.textContent)));
  /** Press a button of one driver's row (or of the question under the list). */
  const press = (who, label) => page.evaluate(([who, label]) => {
    const scope = who ? [...document.querySelectorAll('.board-panel ol li')].find((li) => li.textContent.includes(who)) : document.querySelector('.board-panel .fc-ask');
    const b = [...(scope?.querySelectorAll('button') ?? [])].find((x) => x.textContent === label);
    if (!b) throw Error('no button ' + label);
    b.click();
  }, [who, label]);

  await page.goto(origin + '/waterfront/?perf=1&quality=low&mute=1&weather=clear&mp=0&board=1&boardUrl=' + board.url, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.querySelector('#drive') && !document.querySelector('#drive').disabled, null, { timeout: 300_000 });
  await page.evaluate(() => document.querySelector('#drive').click());
  await until('driving', () => window.__waterfront?.info?.().mode === 'driver' && globalThis.__sticky?.finishRunForTest);
  await page.evaluate(() => { window.__calm = true; globalThis.__sticky.startRunForTest(); });
  await page.evaluate(() => globalThis.__sticky.finishRunForTest({ place: 3, of: 8, raceSeconds: 210, seconds: 500 }));
  await until('the results card has the board\'s answer', () => document.body.textContent.includes('New best on the board'));
  const card = await page.evaluate(() => document.body.innerText);
  assert.match(card, /#2 of 3/, 'the card shows rank 2 of 3');
  await shot('loop-card');

  await page.evaluate(() => { document.querySelector('.board-panel').open = true; });
  await until('the list has three times', () => document.querySelectorAll('.board-panel ol li .acts').length === 2);
  const list = await rows();
  assert.deepEqual([list[0][1], list[2][1]], [fast, slow]);
  assert.deepEqual(list.map((r) => r[0]), ['#1', '#2', '#3']);
  assert.equal(await page.evaluate(() => document.querySelector('.board-panel select').value), RUN.id, 'the list opens on the run');
  await press(slow, 'Hide');
  assert.ok(!(await rows()).flat().includes(slow), 'a hidden name is gone from the list');
  await press(fast, 'Report');
  const reason = await page.evaluate(() => document.querySelector('.board-panel .fc-ask button').textContent);
  await press(null, reason);
  await until('the report is sent', () => /Thanks\. We aim to review/.test(document.querySelector('.board-panel .note').textContent));
  assert.ok(!(await rows()).flat().includes(fast), 'a reported name is hidden too');
  await shot('loop-list');

  const found = JSON.stringify(await moderation('board'));
  assert.ok(found.includes(fast), 'the moderation tool lists the report');
  log('the moderation tool lists the report');
  await promisify(execFile)(process.execPath, ['scripts/moderation/reports.mjs', 'board', 'reset-name', '--name', fast], { env: { PATH: process.env.PATH, BOARD_URL: board.url, BOARD_ADMIN_TOKEN: ADMIN } });
  const top = await api('/courses/' + RUN.id + '/top', { method: 'GET' });
  assert.equal(top.entries.length, 3);
  assert.ok(!top.entries.some((e) => e.name === fast), 'the reported name is gone from the board');
  log('the moderation tool reset the name');
  assert.deepEqual(errors, []);
  log('The run\'s online board works from the drop-off to the review of a report.');
} catch (error) {
  failed = error;
  if (page && shots) await page.screenshot({ path: path.join(shots, 'loop-stopped.png'), timeout: 120_000 }).catch(() => {});
}
await browser.close();
await vite.close();
await board.close();
if (failed) { console.error(failed); process.exit(1); }
process.exit(0);
