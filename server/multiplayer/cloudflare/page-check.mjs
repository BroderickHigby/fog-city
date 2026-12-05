// Checks the multiplayer dev site in a real browser: `node page-check.mjs <site url> [screenshot folder]`.
// One game page starts driving and joins a private room; a scripted second driver (bot.mjs) joins
// it. The page must show that driver's car, and a race the page proposes must put the page's car
// on the grid. The browser draws on the CPU here, so the check waits on states, never on frame rate.
import assert from 'node:assert/strict';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { makeRoomCode } from '../../../waterfront/multiplayer/protocol.mjs';
import { startBot } from '../bot.mjs';

const site = (process.argv[2] ?? '').replace(/\/$/, '');
if (!site) throw Error('Pass the site address.');
const shots = process.argv[3] ?? null;
const code = makeRoomCode();
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });
let bot = null;
try {
  const page = await browser.newPage({ viewport: { width: 1100, height: 700 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const said = [];
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') said.push(m.type() + ': ' + m.text().slice(0, 300)); });
  page.on('requestfailed', (r) => said.push('request failed: ' + r.url().slice(0, 200) + ' ' + (r.failure()?.errorText ?? '')));
  page.on('response', (r) => { if (r.status() >= 400) said.push(r.status() + ' ' + r.url().slice(0, 200)); });
  // (when a wait runs out: what the page was doing)
  const state = () => page.evaluate(() => ({ mode: window.__waterfront?.info?.().mode ?? null, multiplayer: globalThis.__fogMultiplayer ? globalThis.__fogMultiplayer.info() : null,
    meta: document.querySelector('meta[name="fog-city-multiplayer"]')?.content ?? null, load: document.querySelector('#load-status')?.textContent ?? null })).catch((error) => ({ error: error.message }));
  const dump = async (error) => {
    console.error('The page when the check stopped: ' + JSON.stringify(await state()));
    console.error('The page said:\n' + [...errors.map((e) => 'page error: ' + e), ...said].slice(-40).join('\n'));
    if (shots) await page.screenshot({ path: path.join(shots, 'stopped.png') }).catch(() => {});
    throw error;
  };
  try {
  await page.goto(site + '/?perf=1&quality=low&mute=1&weather=clear&room=' + code, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.querySelector('#drive') && !document.querySelector('#drive').disabled, null, { timeout: 300_000 });
  assert.ok(await page.locator('#mp-intro').count(), 'the start menu has the multiplayer button');
  await page.evaluate(() => document.querySelector('#drive').click());
  log('driving asked for');
  await page.waitForFunction(() => window.__waterfront?.info?.().mode === 'driver', null, { timeout: 300_000 });
  log('driving');
  await page.waitForFunction(() => globalThis.__fogMultiplayer?.info().room, null, { timeout: 300_000 });
  const mp = () => page.evaluate(() => globalThis.__fogMultiplayer.info());
  const first = await mp();
  assert.equal(first.room.code, code);
  log('the page is in room', code, 'as', first.account?.name);

  const car = await page.evaluate(() => window.__waterfront.info().car);
  bot = await startBot({ base: site, room: code, x: car.x, z: car.z - 30, y: car.y, radius: 7, speed: 5, name: 'Check-Driver', finishAfterMs: 20_000, log: (line) => log('second driver:', line) });
  await page.waitForFunction(() => { const i = globalThis.__fogMultiplayer.info(); return i.room?.players.length === 2 && i.cars.some((c) => c.loaded && c.shown); }, null, { timeout: 240_000 });
  const seen = await mp();
  log('the page shows', seen.cars.map((c) => c.name + ' in a ' + c.car).join(', '), '· round trip', seen.rtt, 'ms');
  if (shots) await page.screenshot({ path: path.join(shots, 'room.png') });

  assert.ok(await page.evaluate(() => globalThis.__fogMultiplayer.propose('wharf')), 'the page proposed a race');
  await page.waitForFunction(() => globalThis.__fogMultiplayer.info().race.mine, null, { timeout: 240_000 });
  const raced = await mp();
  log('the page is on the grid of race', raced.race.mine.raceId, 'in the phase', raced.race.phase);
  await page.waitForFunction(() => globalThis.__fogMultiplayer.info().race.mine?.started, null, { timeout: 240_000 });
  if (shots) await page.screenshot({ path: path.join(shots, 'race.png') });
  await page.waitForFunction(() => globalThis.__fogMultiplayer.info().ui.result, null, { timeout: 300_000 });
  log('result', JSON.stringify((await mp()).ui.result));
  if (shots) await page.screenshot({ path: path.join(shots, 'result.png') });
  assert.deepEqual(errors, [], 'no page errors');
  console.log('The multiplayer dev site at ' + site + ' works in a browser.');
  } catch (error) { await dump(error); }
} finally {
  bot?.close();
  await browser.close();
}
process.exit(0);
