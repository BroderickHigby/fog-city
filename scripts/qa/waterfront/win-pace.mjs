#!/usr/bin/env node
// A study: how soon does the car drive on this computer, and does the start menu stand still meanwhile? The PAGE presses Start race itself, a given time after its
// menu stands, and notes all times: nothing depends on how soon the automation gets its turn on a computer that is busy with other things.
//   SITE=<folder of a build> [PRESS_S=2] [GPU="ANGLE (Intel, ...)"] [NAME=live] ANGLE=d3d11-warp CHANNEL=chrome node scripts/qa/waterfront/win-pace.mjs [address]
import { serveDir } from '../../serve-waterfront.mjs';
import { openBrowser } from './win-browser.mjs';

const { NAME = 'visit', GPU = '', SITE } = process.env, PRESS_S = Number(process.env.PRESS_S ?? 2), LIMIT_S = Number(process.env.LIMIT_S ?? 180);
const server = SITE ? await serveDir(SITE, 0) : null, url = process.argv[2] ?? (server ? `http://127.0.0.1:${server.address().port}/` : 'https://fogcity.fun/');
const say = (text) => console.log(`${NAME} ${text}`), { browser, chip, way } = await openBrowser();
try {
  const page = await (await browser.newContext({ viewport: { width: 960, height: 540 } })).newPage(), faults = [];
  page.on('pageerror', (error) => faults.push('page: ' + String(error).slice(0, 160)));
  page.on('console', (line) => { if (line.type() === 'error' || /THREE|WebGL|GL_/.test(line.text())) faults.push(`${line.type()}: ${line.text().slice(0, 160)}`); });
  await page.addInitScript(({ gpu, pressMs }) => {
    const m = window.__visit = { gaps: [], made: 0, menu: null, sent: null, photo: null, drives: null, ready: [] }, t = () => Math.round(performance.now());
    let last = null;
    const press = () => { m.sent = t(); document.getElementById('early-race').click(); };
    requestAnimationFrame(function frame(at) {
      if (last !== null) m.gaps.push([Math.round(last), Math.round(at - last)]);
      last = at;
      const root = document.documentElement, intro = document.getElementById('intro');
      if (m.menu === null && intro?.matches('.choosing') && !root.matches('.menu-coming') && document.getElementById('early-race')) { m.menu = t(); setTimeout(press, pressMs); }
      if (m.sent !== null && m.photo === null && (root.matches('.loading-photo') || intro.hidden)) { m.photo = -1; requestAnimationFrame(() => { m.photo = t(); }); }
      requestAnimationFrame(frame);
    });
    setInterval(() => { if (m.drives === null && document.body?.matches('.city-shown') && window.__waterfrontStatus?.().mode === 'driver') m.drives = t(); }, 50);
    setInterval(() => m.ready.push([t(), ...(window.__fcMaking?.() ?? []).map((s) => Math.round(s * 10) / 10), m.made]), 2000);
    const { prototype } = WebGL2RenderingContext, { linkProgram, getParameter } = prototype;
    prototype.linkProgram = function (program) { m.made++; return linkProgram.call(this, program); };
    if (gpu) prototype.getParameter = function (what) { return what === 0x9246 ? gpu : getParameter.call(this, what); };
  }, { gpu: GPU, pressMs: PRESS_S * 1000 });
  await page.goto(url, { waitUntil: 'commit', timeout: 60000 });
  await page.waitForFunction(() => window.__visit.drives, null, { timeout: LIMIT_S * 1000, polling: 500 }).catch((e) => faults.push('does not drive: ' + e.message.split('\n')[0]));
  const m = await page.evaluate(() => window.__visit), sum = (list) => list.reduce((a, b) => a + b, 0), s = (ms) => (ms === null ? '-' : (ms / 1000).toFixed(1));
  const seen = m.gaps.filter(([at]) => at >= (m.menu ?? 0) && at < (m.sent ?? Infinity)), gaps = seen.map(([, gap]) => gap), over = (ms) => { const its = gaps.filter((g) => g > ms); return `${its.length} over ${ms} ms (${s(sum(its))} s)`; };
  say(`draws with ${chip} (${way || 'its own way'}) as ${GPU.slice(0, 40) || 'its own name'}`);
  say(`the menu's pictures until the press: ${gaps.length}, ${(gaps.length / (sum(gaps) / 1000 || 1)).toFixed(1)} a second, the longest gap ${Math.max(0, ...gaps)} ms, ${over(100)}, ${over(500)}; the long ones ${JSON.stringify(seen.filter(([, gap]) => gap > 400).slice(0, 14))}`);
  say(`[page time ms, seconds left for the photo, for all, programs asked for] ${JSON.stringify(m.ready.slice(0, 24))}`);
  const gate = await page.evaluate(() => { const g = window.__airPerf?.info?.().shaderGate?.made; return g ? { listed: g.listed, photo: g.photo, met: g.met, again: g.again, other: g.other, photoLinked: g.photoLinked, photoDrawn: g.photoDrawn } : null; }).catch(String);
  say(`programs ${JSON.stringify(gate)}; faults ${faults.length} ${JSON.stringify([...new Set(faults)].slice(0, 4))}`);
  say(`END menu ${s(m.menu)} press ${s(m.sent)} photo +${m.sent === null ? '-' : s(m.photo - m.sent)} drives +${m.drives === null ? 'never' : s(m.drives - m.sent)} at ${s(m.drives)}`);
} catch (error) { say('FAULT ' + String(error).slice(0, 300)); }
await browser.close().catch(() => {});
server?.closeAllConnections?.(); server?.close();
