// Plays the invite of a friend in a real browser, on this machine: `node scripts/qa/waterfront/multiplayer-friend.mjs [picture folder]`.
// A scripted friend (server/multiplayer/bot.mjs) waits in a private room far across the city. The page opens
// the invite link and drives: it must start beside the friend, hear and say preset lines, race, race again
// from the result card, and go to the friend again from the panel. It starts its own game and room servers.
// PLAYWRIGHT_CHROMIUM_EXECUTABLE: another Chromium than Playwright's own. The browser draws on the CPU here, so the check waits on states, never on frame rate.
import assert from 'node:assert/strict';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { startBot } from '../../../server/multiplayer/bot.mjs';
import { startServer } from '../../../server/multiplayer/main.mjs';

const shots = process.argv[2] ?? null, ROOM = 'FRNDS', AT = { x: -2600, z: -900 };
const t0 = Date.now(), log = (...a) => console.log(String(Math.round((Date.now() - t0) / 1000)).padStart(4) + ' s', ...a);
const rooms = await startServer({ port: 0 });
const vite = await createServer({ server: { port: 0, host: '127.0.0.1', hmr: false }, logLevel: 'error' });
await vite.listen();
const site = 'http://127.0.0.1:' + vite.httpServer.address().port + '/waterfront/';
const friend = await startBot({ base: rooms.url, room: ROOM, ...AT, radius: 9, speed: 4, name: 'Friend', finishAfterMs: 18_000, log: (l) => log('friend:', l) });
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined, args: ['--enable-unsafe-swiftshader'] });
let failed = null, page = null;
try {
  page = await browser.newPage({ viewport: { width: 900, height: 560 }, deviceScaleFactor: 1 });
  page.setDefaultTimeout(240_000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const info = () => page.evaluate(() => globalThis.__fogMultiplayer.info());
  const until = (what, fn, arg) => page.waitForFunction(fn, arg, { timeout: 240_000, polling: 250 }).then(() => log(what), () => { throw Error('never happened: ' + what); });
  const away = () => page.evaluate((at) => { const c = window.__waterfront.info().car; return Math.round(Math.hypot(c.x - at.x, c.z - at.z)); }, AT);
  const shot = async (name) => { if (shots) await page.screenshot({ path: path.join(shots, name + '.png'), timeout: 120_000 }); };

  await page.goto(site + '?perf=1&quality=low&mute=1&weather=clear&mp=1&mpUrl=' + rooms.url + '&room=' + ROOM, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.querySelector('#drive') && !document.querySelector('#drive').disabled, null, { timeout: 300_000 });
  log('ready to drive,', await away(), 'm from the friend');
  assert.ok(await away() > 500, 'the start is far from the friend');
  await page.evaluate(() => document.querySelector('#drive').click());
  await until('driving', () => window.__waterfront?.info?.().mode === 'driver');
  await until('in the friend\'s room', () => globalThis.__fogMultiplayer?.info().room?.players.length === 2);
  await until('beside the friend', (at) => { const c = window.__waterfront.info().car; return Math.hypot(c.x - at.x, c.z - at.z) < 80; }, AT);
  await until('the friend\'s car is drawn', () => globalThis.__fogMultiplayer.info().cars.some((c) => c.name === 'Friend' && c.loaded && c.shown));

  friend.send({ t: 'say', k: 'follow' });
  await until('the friend\'s line is shown', () => [...document.querySelectorAll('#mp-toasts div')].some((d) => d.textContent === 'Friend: Follow me!'));
  // (both keys in one go: the strip closes after a few seconds, and a frame can take that long here)
  await page.evaluate(() => { for (const key of ['u', '5']) window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true })); });
  for (let i = 0; i < 80 && !friend.said.length; i++) await new Promise((r) => setTimeout(r, 250));
  assert.deepEqual(friend.said.map((m) => m.k), ['nice'], 'U then 5 says the fifth line');
  log('the friend heard the page');
  await page.evaluate(() => { document.querySelector('#mp-say').hidden = false; });
  await shot('say');
  await page.evaluate(() => { document.querySelector('#mp-say').hidden = true; });

  assert.ok(await page.evaluate(() => globalThis.__fogMultiplayer.propose('wharf')));
  await until('on the grid', () => globalThis.__fogMultiplayer.info().race.mine);
  const first = (await info()).race.id;
  await until('two computer drivers stand on the grid', () => { const m = globalThis.__fogMultiplayer.info(); return m.fill.length === 2 && m.fill.every((f) => m.cars.some((c) => c.slot === f.slot && c.loaded && c.shown)); });
  await until('racing', () => globalThis.__fogMultiplayer.info().race.mine?.started);
  await until('the computer drivers are on their way', () => { const m = globalThis.__fogMultiplayer.info(); return m.fill.every((f) => f.metre > 15) && m.ui.standings?.length === 4; });
  await shot('race');
  await until('the result', () => globalThis.__fogMultiplayer.info().ui.result);
  assert.equal((await info()).ui.result.filter((row) => row.includes('(computer)')).length, 2, 'the result has the computer drivers too');
  await shot('result');
  await page.evaluate(() => [...document.querySelectorAll('#mp-result button')].find((b) => b.textContent === 'Race again').click());
  await until('racing the same course again', (id) => { const r = globalThis.__fogMultiplayer.info().race; return r.id > id && r.course === 'wharf' && r.mine; }, first);
  await page.evaluate(() => { const r = globalThis.__fogMultiplayer; r.answer('quit'); });
  await until('out of the race, and its computer drivers are gone', () => { const m = globalThis.__fogMultiplayer.info(); return !m.race.mine && !m.fill.length; });
  assert.ok(await away() > 500, 'the race took the car away from the friend');
  // (the friend drives that race to its end: nobody can be put beside a driver in a race)
  await until('the friend is out of the race', () => ['idle', 'result'].includes(globalThis.__fogMultiplayer.info().race.phase));
  await page.keyboard.press('o');
  await until('the panel lists the friend', () => [...document.querySelectorAll('#mp-panel li button')].some((b) => b.textContent === 'Go to'));
  await shot('panel');
  await page.evaluate(() => [...document.querySelectorAll('#mp-panel li button')].find((b) => b.textContent === 'Go to').click());
  await until('beside the friend again', (at) => { const c = window.__waterfront.info().car; return Math.hypot(c.x - at.x, c.z - at.z) < 80; }, AT);
  assert.deepEqual(errors, [], 'no page errors');
  log('An invite works from link to second race.');
} catch (error) {
  failed = error;
  console.error(error);
  console.error('The page when the check stopped: ' + await page?.evaluate(() => JSON.stringify({ mode: window.__waterfront?.info?.().mode, car: window.__waterfront?.info?.().car, mp: globalThis.__fogMultiplayer?.info() })).catch(String));
  if (shots) await page?.screenshot({ path: path.join(shots, 'stopped.png') }).catch(() => {});
} finally {
  friend.close();
  await browser.close();
  await vite.close();
  await rooms.close();
}
process.exit(failed ? 1 : 0);
