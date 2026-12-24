// Plays tag in a real browser, on this machine: `node scripts/qa/waterfront/multiplayer-tag.mjs [picture folder]`.
// A scripted driver (server/multiplayer/bot.mjs) circles far across the city and starts a game. The page gets
// the offer, joins with Y, starts beside that driver, is tagged, tags back, and wins or loses when the driver
// leaves. (The end by time is in server/multiplayer/test/tag.spec-node.mjs.) It starts its own game and room servers.
// PLAYWRIGHT_CHROMIUM_EXECUTABLE: another Chromium than Playwright's own. The browser draws on the CPU here, so the check waits on states, never on frame rate.
import assert from 'node:assert/strict';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { startBot } from '../../../server/multiplayer/bot.mjs';
import { startServer } from '../../../server/multiplayer/main.mjs';

const shots = process.argv[2] ?? null, ROOM = 'TAGGY', AT = { x: -2600, z: -900 }, STREET = 35.7; // (the street's height there: cars tag only at one level)
const t0 = Date.now(), log = (...a) => console.log(String(Math.round((Date.now() - t0) / 1000)).padStart(4) + ' s', ...a);
const rooms = await startServer({ port: 0 });
const vite = await createServer({ server: { port: 0, host: '127.0.0.1', hmr: false }, logLevel: 'error' });
await vite.listen();
const site = 'http://127.0.0.1:' + vite.httpServer.address().port + '/waterfront/';
const driver = await startBot({ base: rooms.url, room: ROOM, ...AT, y: STREET, radius: 12, speed: 4, name: 'Runner', log: (l) => log('driver:', l) });
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined, args: ['--enable-unsafe-swiftshader'] });
let failed = null, page = null;
try {
  page = await browser.newPage({ viewport: { width: 900, height: 560 }, deviceScaleFactor: 1 });
  page.setDefaultTimeout(240_000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const until = (what, fn, arg) => page.waitForFunction(fn, arg, { timeout: 90_000, polling: 100 }).then(() => log(what), () => { throw Error('never happened: ' + what); });
  const shot = async (name) => { if (shots) await page.screenshot({ path: path.join(shots, name + '.png'), timeout: 120_000 }); };
  const button = (text) => page.evaluate((t) => [...document.querySelectorAll('#mp-tag-card button, #mp-panel button')].find((b) => b.textContent === t && !b.hidden).click(), text);

  await page.goto(site + '?perf=1&quality=low&mute=1&weather=clear&mp=1&mpUrl=' + rooms.url, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.querySelector('#drive') && !document.querySelector('#drive').disabled, null, { timeout: 300_000 });
  await page.evaluate(() => document.querySelector('#drive').click());
  await until('driving', () => window.__waterfront?.info?.().mode === 'driver');
  await until('multiplayer is loaded', () => globalThis.__fogMultiplayer?.info().account);
  await page.evaluate((code) => { globalThis.__fogMultiplayer.join(code); }, ROOM);
  await until('in the room', (code) => { const r = globalThis.__fogMultiplayer.info().room; return r?.code === code && r.players.some((p) => p.name === 'Runner' && p.x !== null); }, ROOM);
  assert.ok(await page.evaluate((at) => { const c = window.__waterfront.info().car; return Math.hypot(c.x - at.x, c.z - at.z) > 500; }, AT), 'the page is far from the other driver');

  driver.send({ t: 'tag', a: 'start' });
  await until('the offer', () => globalThis.__fogMultiplayer.info().ui.tag.card === 'Runner is playing tag. Join any time.');
  await page.keyboard.press('y');
  await until('the game is on', () => globalThis.__fogMultiplayer.info().tag.phase === 'on');
  await until('beside the other driver', (at) => { const c = window.__waterfront.info().car; return Math.hypot(c.x - at.x, c.z - at.z) < 80; }, AT);
  // (its circle now goes through the page's car, which stands still)
  const car = await page.evaluate(() => window.__waterfront.info().car);
  driver.place(car.x + 12, car.z);
  await until('tagged', () => { const m = globalThis.__fogMultiplayer.info(); return m.tag.it === m.room.me && m.ui.tag.line?.startsWith('You are it'); });
  await shot('tag-it');
  await until('tagged back', () => { const m = globalThis.__fogMultiplayer.info(); return m.tag.it !== m.room.me && /^Free \d:\d\dGet away from Runner · \d+ m/.test(m.ui.tag.line ?? ''); });
  await shot('tag-free');
  driver.send({ t: 'tag', a: 'leave' });
  await until('the result', () => /^You (win|came)/.test(globalThis.__fogMultiplayer.info().ui.tag.card ?? ''));
  await shot('tag-result');
  assert.equal(driver.tag.rows.length, 2);
  await button('Play again');
  await until('waiting in a new game', () => { const u = globalThis.__fogMultiplayer.info().ui.tag; return u.card?.startsWith('Waiting for another driver.') && u.button === 'Leave tag'; });
  await button('Leave tag');
  await until('out of it', () => { const m = globalThis.__fogMultiplayer.info(); return m.tag.phase === 'idle' && !m.ui.tag.card && !m.ui.tag.line; });
  assert.deepEqual(errors, [], 'no page errors');
  log('Tag works from the offer to the next game.');
} catch (error) {
  failed = error;
  console.error(error);
  console.error('The page when the check stopped: ' + await page?.evaluate(() => JSON.stringify({ mode: window.__waterfront?.info?.().mode, car: window.__waterfront?.info?.().car, mp: globalThis.__fogMultiplayer?.info() })).catch(String));
  if (shots) await page?.screenshot({ path: path.join(shots, 'stopped.png') }).catch(() => {});
} finally {
  driver.close();
  await browser.close();
  await vite.close();
  await rooms.close();
}
process.exit(failed ? 1 : 0);
