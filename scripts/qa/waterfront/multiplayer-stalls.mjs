// Is the lag a page sees of another driver, and the car stepping backward, the code or a page stalling? (issue 832, E5/E6)
// `node scripts/qa/waterfront/multiplayer-stalls.mjs [ROOM]` (default STALL, a private room; OPEN1 for the lobby).
// One real page watches; a scripted sender here runs the game's own loop for the other driver: a 60 Hz fixed step, each
// frame's time cut to 0.16 s, the sim clock stamped on each place and set back to the wall past 250 ms (index.js, main.js),
// driving straight at 150 mph and sending 30 places a second. Three runs: clean; the sender stalling as a busy page does
// (a frame of 120-400 ms every second or two); the watching page slowed four times (CPU throttle).
// Each frame of the page: the wall time, the frame's time, where it draws the sender and how far in the past.
// Behind (m) = the sender's own place at that wall time less the drawn one. Steps back: the drawn car moving backward.
import fs from 'node:fs';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { startServer } from '../../../server/multiplayer/main.mjs';
import { MP, packPose } from '../../../waterfront/multiplayer/protocol.mjs';

const ROOM = process.argv[2] ?? 'STALL', RUN_MS = Number(process.env.RUN_MS ?? 20_000), ONLY = process.env.ONLY;
const SPEED = 67; // m/s, 150 mph
const t0 = Date.now(), log = (...a) => console.log(String(Math.round((Date.now() - t0) / 1000)).padStart(4) + ' s', ...a);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const wall = () => performance.timeOrigin + performance.now();
const rooms = await startServer({ port: 0 });
const vite = await createServer({ server: { port: 0, host: '127.0.0.1', hmr: false }, logLevel: 'error' });
await vite.listen();
const site = 'http://127.0.0.1:' + vite.httpServer.address().port + '/waterfront/';
const gpu = process.env.GPU === '1' ? ['--use-angle=metal', '--ignore-gpu-blocklist', '--enable-gpu-rasterization'] : ['--enable-unsafe-swiftshader'];
const browser = await chromium.launch({ args: gpu });
let failed = null, ws = null;
const q = (xs, p) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : NaN; };
const r1 = (v) => Math.round(v * 10) / 10;
try {
  const page = await browser.newPage({ viewport: { width: 640, height: 400 }, deviceScaleFactor: 1 });
  page.setDefaultTimeout(600_000);
  page.on('pageerror', (e) => log('page error:', e.stack));
  await page.goto(site + '?perf=1&quality=low&mute=1&weather=clear&mp=1&mpUrl=' + rooms.url + '&room=' + ROOM, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.querySelector('#drive') && !document.querySelector('#drive').disabled, null, { timeout: 600_000 });
  await page.evaluate(() => document.querySelector('#drive').click());
  await page.waitForFunction(() => window.__waterfront?.info?.().mode === 'driver', null, { timeout: 600_000 });
  const home = await page.evaluate(() => { const c = window.__waterfront.info().car; return { x: c.x, z: c.z }; });
  log('page driving at', JSON.stringify(home));
  const cdp = await page.context().newCDPSession(page);

  const session = await (await fetch(rooms.url + '/mp/session', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).json();
  ws = new WebSocket(rooms.url.replace(/^http/, 'ws') + '/mp/room/' + ROOM);
  const send = (m) => { if (ws.readyState === 1) ws.send(JSON.stringify(m)); };
  await new Promise((r) => ws.addEventListener('open', r));
  send({ t: 'hello', v: MP.version, session: session.token, car: 'riptide-spider' });
  const pinger = setInterval(() => send({ t: 'ping', c: Date.now() }), MP.pingMs);
  const hello = setInterval(() => send({ t: 'p', c: Math.round(performance.now()), s: packPose({ x: home.x + 6, y: 0, z: home.z + 6, heading: Math.PI / 2, speed: 0, lateral: 0, pitch: 0, roll: 0, grounded: true }, 0), f: 0 }), 200);
  await page.waitForFunction(() => globalThis.__fogMultiplayer?.info().room?.players.length === 2 && globalThis.__fogMultiplayer.info().room.players.some((p) => p.x !== null && p.slot !== globalThis.__fogMultiplayer.info().room.me), null, { timeout: 600_000 });
  log('both in', ROOM);
  clearInterval(hello);
  // each drawn frame of the page, straight after the game draws the other cars
  await page.evaluate(() => {
    const h = globalThis.__fogMultiplayer, frame = h.frame;
    globalThis.__fcLog = []; let last = null;
    h.frame = function (dt, viewer) {
      const now = performance.now(); // (the moment the game draws the cars for: its frame reads the clock first)
      frame.call(this, dt, viewer);
      const r = h.info().room, o = r?.players.find((p) => p.slot !== r.me && p.x !== null);
      if (o) globalThis.__fcLog.push({ T: performance.timeOrigin + now, dt: last === null ? 0 : now - last, x: o.x, d: o.delayMs });
      last = now;
    };
  });


  /** The other page's loop: frames at 60 Hz, with stalls when asked. Returns its own place at each wall time. */
  async function sender(ms, stalls, frameMs = 1000 / 60, jitter = false) {
    const DT = 1000 / 60, every = 60 / MP.nearPoseHz, hist = [];
    let x = home.x + 6, acc = 0, ticks = 0, simClock = performance.now(), lastFrame = performance.now(), nextStall = performance.now() + 1500;
    const end = performance.now() + ms;
    // (home Wi-Fi: most messages a few ms late, some 30-60, a few 120; in order, as one connection keeps them)
    let due = 0;
    const out = (m) => {
      if (!jitter) return send(m);
      const r = Math.random(), late = r < 0.03 ? 120 : r < 0.2 ? 30 + Math.random() * 30 : Math.random() * 8;
      due = Math.max(due, performance.now() + late); setTimeout(() => send(m), due - performance.now());
    };
    while (performance.now() < end) {
      let now = performance.now();
      if (stalls && now >= nextStall) {
        const s = 120 + Math.random() * 280; // (a busy page: a garbage collection, a shader, the tab behind another)
        const until = now + s; while (performance.now() < until) { /* the page's main thread is busy */ }
        nextStall = performance.now() + 1000 + Math.random() * 1000; now = performance.now();
      }
      acc += Math.min(now - lastFrame, 160); lastFrame = now;
      while (acc >= DT) {
        acc -= DT; ticks++; simClock += DT; x += SPEED * DT / 1000;
        if (ticks % every === 0) {
          const w = performance.now();
          if (Math.abs(w - simClock) > 250) simClock = w;
          out({ t: 'p', c: Math.round(simClock), s: packPose({ x, y: 0, z: home.z + 6, heading: Math.PI / 2, speed: SPEED, lateral: 0, pitch: 0, roll: 0, grounded: true }, 0), f: 0 });
        }
      }
      hist.push({ T: wall(), x });
      await wait(Math.max(0, frameMs - (performance.now() - now)));
    }
    return hist;
  }

  const runs = [
    { name: 'clean', stalls: false, throttle: 1 },
    // (the MacBook test: the iMac's page drew 13-17 frames a second, so its places went out in batches of four or five)
    { name: 'sender at 14 fps', stalls: false, throttle: 1, frameMs: 70 },
    { name: 'wifi jitter', stalls: false, throttle: 1, jitter: true },
    { name: 'sender stalls', stalls: true, throttle: 1 },
    { name: 'watcher slowed 2x', stalls: false, throttle: 2 },
    { name: 'watcher slowed 3x', stalls: false, throttle: 3 },
    { name: 'watcher slowed 4x', stalls: false, throttle: 4 },
  ].filter((r) => !ONLY || r.name.startsWith(ONLY));
  const results = [];
  for (const run of runs) {
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: run.throttle });
    // (back to the start: a jump the page puts the car at, not slides it to; the first 3 s are left out)
    await sender(3000, false);
    await page.evaluate(() => { globalThis.__fcLog = []; });
    const hist = await sender(RUN_MS, run.stalls, run.frameMs, run.jitter);
    const frames = await page.evaluate(() => globalThis.__fcLog);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    const at = (T) => { let lo = 0, hi = hist.length - 1; if (T < hist[0].T) return null; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (hist[m].T <= T) lo = m; else hi = m - 1; } return hist[lo].x; };
    const behind = [], dts = [], delays = [], backs = [];
    let prev = null;
    for (const f of frames) {
      // (the first second follows the jump back to the start)
      if (f.T < hist[0].T + 1000) continue;
      const own = at(f.T); if (own === null) continue;
      behind.push(own - f.x); dts.push(f.dt); delays.push(f.d);
      if (prev !== null && f.x < prev - 0.05) backs.push(r1(prev - f.x));
      prev = f.x;
    }
    const res = {
      run: run.name, frames: frames.length, fps: r1(frames.length / (RUN_MS / 1000)),
      frameMs: { p50: Math.round(q(dts, 0.5)), p95: Math.round(q(dts, 0.95)), max: Math.round(Math.max(...dts)) },
      behindM: { mean: r1(behind.reduce((a, b) => a + b, 0) / behind.length), p95: r1(q(behind, 0.95)), max: r1(Math.max(...behind)), min: r1(Math.min(...behind)) },
      delayMs: { p50: Math.round(q(delays, 0.5)), max: Math.round(Math.max(...delays)) },
      stepsBack: backs.length, worstStepBackM: backs.length ? Math.max(...backs) : 0,
    };
    // (the worst frames, beside their frame time: a long frame and a far-behind car together point at the page)
    const worst = frames.filter((f) => f.T >= hist[0].T + 1000).map((f, i) => ({ i, dt: Math.round(f.dt), behind: r1((at(f.T) ?? f.x) - f.x), d: f.d })).sort((a, b) => b.behind - a.behind).slice(0, 5);
    log(run.name, JSON.stringify(res));
    log(run.name, 'worst frames', JSON.stringify(worst));
    results.push(res);
  }
  clearInterval(pinger);
  console.log(JSON.stringify(results));
  if (process.env.OUT) fs.writeFileSync(process.env.OUT, JSON.stringify(results, null, 1));
} catch (e) { failed = e; } finally {
  ws?.close();
  await browser.close();
  await vite.close();
  await rooms.close();
}
// (a pipe on macOS is written later: wait for it before exiting, or the results are cut off)
await new Promise((r) => process.stdout.write('', r));
if (failed) { console.error('FAIL', failed.stack); process.exit(1); }
process.exit(0);
