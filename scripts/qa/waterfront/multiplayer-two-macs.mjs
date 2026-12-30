// Two drivers on two machines, side by side at speed: issue 832 evals E4 (90 mph), E5 (150 mph), E6 (no steps back), E7 (near race).
// Each Mac runs, from the repo root:
//   node scripts/qa/waterfront/multiplayer-two-macs.mjs --lane=A|B [--server=http://Brodericks-iMac-2.local:8791] [--room=LAGQA]
//        [--cycles=0 (forever)] [--throttle=1 (CPU slow-down)] [--cpu (draw on the CPU, not the GPU)] [--out=file.jsonl]
// One headless page in its own lane drives by the room's clock, so both pages set off together on the same long straight street
// whatever machine they are on. A cycle of 150 s: 60 s at 90 mph with B 60 m ahead (E4), 60 s at 150 mph (E5), 15 s side by
// side at 90 mph with the race idle (E7), 15 s standing 200 m apart (any race left). Each frame of the page: the frame's time,
// where it draws the other car against where the other car's schedule puts it at that moment on the room's clock (behind, m),
// steps back, the delay, and near.close. A summary per phase; PASS or FAIL against the limits in #832.
// A room server that is not this machine is reached through a loopback relay here, as the game takes loopback servers on a local page.
import fs from 'node:fs';
import net from 'node:net';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

const opt = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, v] = a.replace(/^--/, '').split('='); return [k, v ?? '1']; }));
const LANE = opt.lane, ROOM = opt.room ?? 'LAGQA', SERVER = new URL(opt.server ?? 'http://127.0.0.1:8791');
const CYCLES = Number(opt.cycles ?? 0), THROTTLE = Number(opt.throttle ?? 1), OUT = opt.out ?? null;
if (LANE !== 'A' && LANE !== 'B') { console.log('usage: --lane=A|B [--server=URL] [--room=CODE] [--cycles=N] [--throttle=N] [--cpu] [--out=file]'); process.exit(2); }
const t0 = Date.now(), log = (...a) => console.log(String(Math.round((Date.now() - t0) / 1000)).padStart(5) + ' s', LANE, ...a);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// the room server, through a loopback relay when it is another machine
let relay = null, mpUrl = SERVER.origin;
if (!['127.0.0.1', 'localhost', '::1'].includes(SERVER.hostname)) {
  relay = net.createServer((c) => { const s = net.connect(Number(SERVER.port || 80), SERVER.hostname); c.pipe(s).pipe(c); s.on('error', () => c.destroy()); c.on('error', () => s.destroy()); });
  await new Promise((r) => relay.listen(0, '127.0.0.1', r));
  mpUrl = 'http://127.0.0.1:' + relay.address().port;
}
const ok = await fetch(mpUrl + '/mp/session', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }).then((r) => r.ok, () => false);
if (!ok) { console.error('FAIL cannot reach the room server at', SERVER.origin); process.exit(1); }
log('room server', SERVER.origin, 'room', ROOM);

const vite = await createServer({ server: { port: 0, host: '127.0.0.1', hmr: false }, logLevel: 'error' });
await vite.listen();
const site = 'http://127.0.0.1:' + vite.httpServer.address().port + '/waterfront/';
const args = opt.cpu ? ['--enable-unsafe-swiftshader'] : ['--use-angle=metal', '--ignore-gpu-blocklist', '--enable-gpu-rasterization'];
const browser = await chromium.launch({ args });
const out = OUT ? fs.createWriteStream(OUT, { flags: 'a' }) : null;
let failed = null;
const q = (xs, p) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : NaN; };
const r1 = (v) => Math.round(v * 10) / 10;
try {
  const page = await browser.newPage({ viewport: { width: 800, height: 500 }, deviceScaleFactor: 1 });
  page.setDefaultTimeout(600_000);
  page.on('pageerror', (e) => log('page error:', e.message));
  await page.goto(site + '?perf=1&quality=low&mute=1&weather=clear&mp=1&mpUrl=' + mpUrl + '&room=' + ROOM, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.querySelector('#drive') && !document.querySelector('#drive').disabled, null, { timeout: 600_000 });
  await page.evaluate(() => document.querySelector('#drive').click());
  await page.waitForFunction(() => window.__waterfront?.info?.().mode === 'driver', null, { timeout: 600_000 });
  await page.waitForFunction(() => globalThis.__fogMultiplayer?.serverNow?.() != null && globalThis.__fogMultiplayer.info().link === 'open', null, { timeout: 600_000 });
  if (THROTTLE > 1) await (await page.context().newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: THROTTLE });

  // the street: the longest straight run of any street, found the same way on both machines
  const street = await page.evaluate(() => {
    let best = null;
    for (const e of window.__waterfront.roadEdges()) {
      const p = e.points ?? [];
      for (let i = 0; i < p.length - 1; i++) {
        const h0 = Math.atan2(p[i + 1][0] - p[i][0], p[i + 1][1] - p[i][1]);
        let j = i + 1;
        while (j + 1 < p.length) {
          const h = Math.atan2(p[j + 1][0] - p[i][0], p[j + 1][1] - p[i][1]), d = Math.atan2(Math.sin(h - h0), Math.cos(h - h0));
          if (Math.abs(d) > 0.02) break;
          j++;
        }
        const len = Math.hypot(p[j][0] - p[i][0], p[j][1] - p[i][1]);
        if (!best || len > best.len) best = { name: e.name, x: p[i][0], z: p[i][1], ex: p[j][0], ez: p[j][1], len };
      }
    }
    return best;
  });
  if (!street || street.len < 300) throw Error('no straight street of 300 m: ' + JSON.stringify(street));
  log('street', JSON.stringify({ name: street.name, len: Math.round(street.len), from: [Math.round(street.x), Math.round(street.z)] }));

  // each drawn frame: put this car where the room's clock says, and note where the other is drawn
  await page.evaluate(({ street, lane }) => {
    const W = window.__waterfront, M = globalThis.__fogMultiplayer, frame = M.frame;
    const dx = (street.ex - street.x) / street.len, dz = (street.ez - street.z) / street.len, L = Math.min(street.len - 20, 1500);
    const heading = Math.atan2(dx, -dz), MPH = 0.44704;
    const PH = [['E4', 60_000, 90 * MPH, 60], ['E5', 60_000, 150 * MPH, 60], ['E7', 15_000, 90 * MPH, 0], ['rest', 15_000, 0, 200]];
    const CYCLE = PH.reduce((a, p) => a + p[1], 0);
    /** Where a lane's car is at room time T: { x, z, v, phase, cycle, skip (a jump just now) }. */
    const at = (ln, T) => {
      let tc = T % CYCLE, k = 0;
      while (tc >= PH[k][1]) { tc -= PH[k][1]; k++; }
      const [phase, , v, gap] = PH[k], run = v * tc / 1000 + (ln === 'B' ? gap : 0), s = run % L, side = ln === 'B' ? 2 : -2;
      return { x: street.x + dx * s + dz * side, z: street.z + dz * s - dx * side, v, phase, cycle: Math.floor(T / CYCLE), skip: tc < 1500 || (v > 0 && s < v * 1.5 && run >= L) };
    };
    globalThis.__fc = { log: [], said: [], dir: [dx, dz], cycleMs: CYCLE };
    new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) { const t = n.textContent ?? ''; if (/a race starts in a moment|^Racing /.test(t)) globalThis.__fc.said.push({ T: M.serverNow(), text: t.slice(0, 120) }); } })
      .observe(document.body, { childList: true, subtree: true });
    const other = lane === 'A' ? 'B' : 'A';
    let last = null, quitAt = 0;
    M.frame = function (dt, viewer) {
      // (the moment the game draws the cars for: its frame reads the clock first)
      const T = M.serverNow(), now = performance.now();
      frame.call(this, dt, viewer);
      if (T == null) return;
      const me = at(lane, T);
      // (outside E7 no race: one the pages started by themselves is left, so E7 finds the room's race idle)
      const info = M.info(), racing = info.race?.phase;
      if (me.phase !== 'E7' && racing && racing !== 'idle' && T - quitAt > 2000) { quitAt = T; M.quitRace(); }
      const placed = W.placeCar(me.x, me.z, heading, me.v);
      const r = info.room, o = r?.players.find((p) => p.slot !== r.me && p.x !== null), them = at(other, T);
      globalThis.__fc.log.push({ T, dt: last === null ? 0 : now - last, ph: me.phase, cy: me.cycle, skip: me.skip || them.skip, placed,
        ox: o?.x ?? null, oz: o?.z ?? null, tx: them.x, tz: them.z, d: o?.delayMs ?? null, hz: r?.sendHz ?? null,
        close: Boolean(o && info.near?.close?.includes(o.slot)), race: info.race?.phase ?? info.race?.view?.phase ?? null });
      last = now;
    };
  }, { street, lane: LANE });
  log('driving by the room clock; waiting for the other lane in', ROOM);

  const LIMIT = { E4: 8, E5: 12 };
  let buf = [], done = 0, said = [];
  const full = new Set(); // (cycles whose E4 was seen from its start: --cycles counts only these)
  for (;;) {
    await wait(2000);
    const got = await page.evaluate(() => { const f = globalThis.__fc, l = f.log, s = f.said; f.log = []; f.said = []; return { l, s }; });
    buf.push(...got.l); said.push(...got.s);
    // a phase is summed up once the page is past it
    const cur = buf.at(-1); if (!cur) continue;
    const ended = buf.filter((f) => f.ph !== cur.ph || f.cy !== cur.cy);
    if (!ended.length) continue;
    buf = buf.filter((f) => f.ph === cur.ph && f.cy === cur.cy);
    const groups = new Map();
    for (const f of ended) { const k = f.cy + ' ' + f.ph; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(f); }
    const [dx, dz] = await page.evaluate(() => globalThis.__fc.dir);
    for (const [k, fs] of groups) {
      const ph = fs[0].ph, seen = fs.filter((f) => f.ox !== null);
      const res = { lane: LANE, cycle: fs[0].cy, phase: ph, frames: fs.length, fps: r1(fs.length / ((fs.at(-1).T - fs[0].T) / 1000 || 1)),
        frameMs: { p50: Math.round(q(fs.map((f) => f.dt), 0.5)), p95: Math.round(q(fs.map((f) => f.dt), 0.95)), max: Math.round(Math.max(...fs.map((f) => f.dt))) },
        otherSeen: seen.length, placeFailed: fs.filter((f) => !f.placed).length };
      if (ph === 'E4' || ph === 'E5') {
        const use = seen.filter((f) => !f.skip), behind = use.map((f) => (f.tx - f.ox) * dx + (f.tz - f.oz) * dz);
        const side = use.map((f) => Math.abs((f.tx - f.ox) * dz - (f.tz - f.oz) * dx));
        let back = 0, worst = 0, prev = null;
        for (const f of seen) { if (f.skip) { prev = null; continue; } if (prev) { const m = (f.ox - prev.ox) * dx + (f.oz - prev.oz) * dz; if (m < -0.05 && m > -40) { back++; worst = Math.max(worst, -m); } } prev = f; }
        Object.assign(res, { behindM: { mean: r1(behind.reduce((a, b) => a + b, 0) / (behind.length || 1)), p95: r1(q(behind, 0.95)), max: r1(Math.max(...behind)), min: r1(Math.min(...behind)) },
          sideM: r1(q(side, 0.95)), stepsBack: back, worstStepBackM: r1(worst), delayMs: Math.round(q(use.map((f) => f.d), 0.5)), sendHz: q(use.map((f) => f.hz), 0.5) });
        res.verdict = use.length < 100 ? 'NO DATA (other car not drawn)' : res.behindM.p95 <= LIMIT[ph] && back === 0 ? 'PASS' : 'FAIL';
      } else if (ph === 'E7') {
        const ts = said.filter((s) => s.T >= fs[0].T && s.T <= fs.at(-1).T + 2000).map((s) => s.text);
        Object.assign(res, { closeSeen: fs.some((f) => f.close), firstCloseS: (() => { const f = fs.find((x) => x.close); return f ? r1((f.T - fs[0].T) / 1000) : null; })(), toasts: ts, racePhases: [...new Set(fs.map((f) => f.race))] });
        res.verdict = !seen.length ? 'NO DATA (other car not drawn)' : ts.some((t) => /a race starts in a moment/.test(t)) ? 'PASS' : 'FAIL';
      }
      log(JSON.stringify(res));
      out?.write(JSON.stringify(res) + '\n');
      if (ph === 'rest' && full.has(fs[0].cy)) done++;
      if (ph === 'E4' && fs[0].T - (fs[0].T % 150_000) + 3000 > fs[0].T) full.add(fs[0].cy);
    }
    if (CYCLES && done >= CYCLES) break;
  }
} catch (e) { failed = e; } finally {
  await browser.close();
  await vite.close();
  relay?.close();
  out?.end();
}
// (a pipe on macOS is written later: wait for it before exiting, or the results are cut off)
await new Promise((r) => process.stdout.write('', r));
if (failed) { console.error('FAIL', failed.stack); process.exit(1); }
process.exit(0);
