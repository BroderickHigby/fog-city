// How far in the past a real page draws another driver, and how often it sends, near and far: issue 832 evals E1-E3, E8.
// `node scripts/qa/waterfront/multiplayer-lag.mjs [ROOM]` (default OPEN1, the lobby; FOGTEST or any five letters: a private room).
// One real page drives; a scripted driver here plays the other page as PR 822 makes it: 30 places a second while near,
// the room's slow rate while far. It counts the page's places on the wire, and reads what the page draws.
// Starts its own game and room servers. The browser draws on the CPU here, so it waits on states, never on frame rate.
import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { startServer } from '../../../server/multiplayer/main.mjs';
import { MP, isOpenRoom, packPose } from '../../../waterfront/multiplayer/protocol.mjs';

const ROOM = process.argv[2] ?? 'OPEN1', open = isOpenRoom(ROOM);
const t0 = Date.now(), log = (...a) => console.log(String(Math.round((Date.now() - t0) / 1000)).padStart(4) + ' s', ...a);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const rooms = await startServer({ port: 0 });
const vite = await createServer({ server: { port: 0, host: '127.0.0.1', hmr: false }, logLevel: 'error' });
await vite.listen();
const site = 'http://127.0.0.1:' + vite.httpServer.address().port + '/waterfront/';
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined, args: ['--enable-unsafe-swiftshader'] });
let failed = null, ws = null, timer = null;
try {
  const page = await browser.newPage({ viewport: { width: 640, height: 400 }, deviceScaleFactor: 1 });
  page.setDefaultTimeout(600_000);
  page.on('pageerror', (e) => log('page error:', e.stack));
  await page.goto(site + '?perf=1&quality=low&mute=1&weather=clear&mp=1&mpUrl=' + rooms.url + '&room=' + ROOM, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.querySelector('#drive') && !document.querySelector('#drive').disabled, null, { timeout: 600_000 });
  await page.evaluate(() => document.querySelector('#drive').click());
  await page.waitForFunction(() => window.__waterfront?.info?.().mode === 'driver', null, { timeout: 600_000 });
  log('page driving');
  const car = () => page.evaluate(() => { const c = window.__waterfront.info().car; return { x: c.x, z: c.z }; });

  // the other driver
  const session = await (await fetch(rooms.url + '/mp/session', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).json();
  ws = new WebSocket(rooms.url.replace(/^http/, 'ws') + '/mp/room/' + ROOM);
  const send = (m) => { if (ws.readyState === 1) ws.send(JSON.stringify(m)); };
  let me = -1, heard = 0;
  ws.addEventListener('open', () => send({ t: 'hello', v: MP.version, session: session.token, car: 'riptide-spider' }));
  ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.t === 'welcome') me = m.you; else if (m.t === 'p' && m.i !== me && m.c > 0) heard++; });
  let at = await car(), hz = MP.nearPoseHz, k = 0;
  const drive = (rate) => {
    clearInterval(timer); hz = rate;
    timer = setInterval(() => { k++; send({ t: 'p', c: Math.round(performance.now()), s: packPose({ x: at.x + 6 + k * 0.01, y: 0, z: at.z + 6, heading: 0, speed: 0.6 * hz, lateral: 0, pitch: 0, roll: 0, grounded: true }, 0), f: 0 }); }, 1000 / rate);
  };
  setInterval(() => send({ t: 'ping', c: Date.now() }), MP.pingMs).unref?.();
  const other = () => page.evaluate(() => { const r = globalThis.__fogMultiplayer?.info().room; return r && { sendHz: r.sendHz, link: globalThis.__fogMultiplayer.info().link, o: r.players.find((p) => p.slot !== r.me) ?? null }; });
  /** The page's places on the wire over `ms`, a second. */
  const rate = async (ms) => { const h = heard; await wait(ms); return Math.round((heard - h) * 1000 / ms * 10) / 10; };
  const stage = async (name, ms, hzWanted) => {
    // (the page looks for near drivers every 30 sim ticks: half a second on a Mac, far longer on a page drawn on the CPU)
    await page.waitForFunction((w) => globalThis.__fogMultiplayer?.info().room?.sendHz === w, hzWanted, { timeout: 600_000, polling: 500 });
    log(name, 'page sends', hzWanted, 'a second');
    const end = Date.now() + ms, seen = [];
    while (Date.now() < end) { const r = await other(); seen.push(r); log(name, JSON.stringify({ sendHz: r?.sendHz, delayMs: r?.o?.delayMs, heardMsAgo: r?.o?.heardMsAgo, link: r?.link })); await wait(2000); }
    const wire = await rate(20_000);
    log(name, 'page places on the wire:', wire, 'a second');
    return { seen, wire };
  };

  // near: beside the page, 30 a second
  drive(MP.nearPoseHz);
  await page.waitForFunction(() => globalThis.__fogMultiplayer?.info().room?.players.length === 2, null, { timeout: 600_000 });
  log('both in', ROOM);
  const near = await stage('near', 20_000, MP.nearPoseHz);
  const nl = near.seen.at(-1);
  assert.equal(nl.sendHz, MP.nearPoseHz, 'E1/E2: the page sends 30 a second near another driver');
  assert.ok(nl.o.delayMs <= 115, `E1/E2: the page draws the other ${nl.o.delayMs} ms behind`);

  // far: 1 km off, at the room's rate
  at = { x: at.x + 1000, z: at.z };
  const slow = open ? MP.lobbyPoseHz : MP.poseHz;
  drive(slow);
  const far = await stage('far', 20_000, slow);
  const fl = far.seen.at(-1);
  assert.equal(fl.sendHz, slow, 'E3: far apart the page goes back to the room rate');
  // (a page drawn on the CPU runs its sim slower than real time, and sends once per so many sim ticks: so the wire is
  // checked as near against far, which holds whatever the page's pace; on a Mac drawing at 60 frames it is 30 and 6)
  assert.ok(near.wire >= far.wire * (MP.nearPoseHz / slow) * 0.6, `E1-E3: ${near.wire} a second near against ${far.wire} far`);
  if (open) assert.ok(fl.o.delayMs >= 330 && fl.o.delayMs <= 380, `E3: far lobby car drawn ${fl.o.delayMs} ms behind`);
  // (the first reading after the switch can follow a stall of the CPU-drawn page itself: its messages wait unread meanwhile)
  assert.ok(far.seen.slice(1).every((r) => r.o.heardMsAgo < 400), 'E3: the other driver was heard from all along');
  assert.ok([...near.seen, ...far.seen].every((r) => r.link === 'open'), 'E8: the link stayed open');
  log('PASS', ROOM, '| near: sends', nl.sendHz, 'a second (wire', near.wire + '), draws the other', nl.o.delayMs, 'ms behind | far: sends', fl.sendHz, '(wire', far.wire + '),', fl.o.delayMs, 'ms');
} catch (e) { failed = e; } finally {
  clearInterval(timer); ws?.close();
  await browser.close();
  await vite.close();
  await rooms.close();
}
// (a pipe on macOS is written later: wait for it before exiting, or the results are cut off)
await new Promise((r) => process.stdout.write('', r));
if (failed) { console.error('FAIL', failed.message); process.exit(1); }
process.exit(0);
