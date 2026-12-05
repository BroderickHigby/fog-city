// Checks the multiplayer dev site in a real browser: `node page-check.mjs <site url> [screenshot folder]`.
// One game page starts driving and is put in the lobby by itself; a scripted second driver (bot.mjs)
// joins it. The page must show that driver's car, and a race the page proposes must put the page's car
// on the grid. The browser draws on the CPU here, so the check waits on states, never on frame rate.
import assert from 'node:assert/strict';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { isOpenRoom } from '../../../waterfront/multiplayer/protocol.mjs';
import { startBot } from '../bot.mjs';

const site = (process.argv[2] ?? '').replace(/\/$/, '');
if (!site) throw Error('Pass the site address.');
const shots = process.argv[3] ?? null;
let code = null;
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
  await page.goto(site + '/?perf=1&quality=low&mute=1&weather=clear', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.querySelector('#drive') && !document.querySelector('#drive').disabled, null, { timeout: 300_000 });
  assert.ok(await page.locator('#mp-intro').count(), 'the start menu has the multiplayer button');
  await page.evaluate(() => document.querySelector('#drive').click());
  log('driving asked for');
  await page.waitForFunction(() => window.__waterfront?.info?.().mode === 'driver', null, { timeout: 300_000 });
  log('driving');
  await page.waitForFunction(() => globalThis.__fogMultiplayer?.info().room, null, { timeout: 300_000 });
  const mp = () => page.evaluate(() => globalThis.__fogMultiplayer.info());
  const first = await mp();
  code = first.room.code;
  assert.ok(isOpenRoom(code), 'the page joined the lobby by itself, not ' + code);
  log('the page is in the lobby', code, 'as', first.account?.name);

  const car = await page.evaluate(() => window.__waterfront.info().car);

  // who is online: a driver with the game open and no room shows on the page's map, and the page's car on theirs
  const watcher = new WebSocket(site.replace(/^http/, 'ws') + '/mp/online'), heard = [];
  watcher.addEventListener('message', (event) => heard.push(JSON.parse(event.data)));
  await new Promise((resolve, reject) => { watcher.addEventListener('open', resolve, { once: true }); watcher.addEventListener('error', () => reject(Error('online socket refused')), { once: true }); });
  watcher.send(JSON.stringify({ t: 'hello', v: 1 }));
  const beat = setInterval(() => watcher.send(JSON.stringify({ t: 'at', x: car.x + 60, z: car.z - 40, h: 1 })), 3000);
  try {
    await page.waitForFunction(() => globalThis.__fogMultiplayer.info().online.count >= 2, null, { timeout: 120_000 });
    for (let i = 0; i < 60 && !heard.some((m) => m.t === 'online' && m.list.some((e) => Math.hypot(e[2] - car.x, e[3] - car.z) < 80)); i++) await new Promise((r) => setTimeout(r, 1000));
    assert.ok(heard.some((m) => m.t === 'online' && m.list.some((e) => Math.hypot(e[2] - car.x, e[3] - car.z) < 80)), "the page's car is on the others' map");
    log('who is online: the page sees', (await mp()).online.count, 'drivers, and is seen');
    if (shots) {
      await page.keyboard.press('l');
      await page.waitForFunction(() => document.querySelector('#pg-map') && !document.querySelector('#pg-map').hidden, null, { timeout: 60_000 }).catch(() => {});
      await page.waitForTimeout(3000);
      await page.screenshot({ path: path.join(shots, 'online-map.png') });
      await page.keyboard.press('l');
    }
  } finally { clearInterval(beat); watcher.close(); }

  bot = await startBot({ base: site, room: code, x: car.x, z: car.z - 30, y: car.y, radius: 7, speed: 5, name: 'Check-Driver', finishAfterMs: 20_000, log: (line) => log('second driver:', line) });
  await page.waitForFunction(() => { const i = globalThis.__fogMultiplayer.info(); return i.room?.players.length >= 2 && i.cars.some((c) => c.name === 'Check-Driver' && c.loaded && c.shown && c.tag); }, null, { timeout: 240_000 });
  const seen = await mp();
  log('the page shows', seen.cars.map((c) => c.name + ' in a ' + c.car).join(', '), '· round trip', seen.rtt, 'ms');
  if (shots) await page.screenshot({ path: path.join(shots, 'room.png') });

  // (the lobby is shared: another race there has to end before this one can be proposed)
  await page.waitForFunction(() => ['idle', 'result'].includes(globalThis.__fogMultiplayer.info().race.phase ?? 'idle'), null, { timeout: 180_000 })
    .catch(() => { throw Error('another race in the lobby did not end within 3 minutes'); });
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
