#!/usr/bin/env node
// A study: how well does the start menu answer on this computer while the page makes its graphics programs and its map behind it? The page's own notes:
// the gaps between two pictures, the long tasks, and for each key and click how long until the next picture was on the screen (Event Timing).
//   SITE=<folder of a build> (it is served from this computer, in place of the address)
//   ANGLE=d3d11-warp CHANNEL=chrome [LIST=0] [PRESS_S=30] [GPU="ANGLE (Intel, ...)"] node scripts/qa/waterfront/win-menu.mjs [https://fogcity.fun/]
// LIST=0: the list of programs does not arrive, so nothing is made ahead of time: the difference is what that work costs the menu.
import { serveDir } from '../../serve-waterfront.mjs';
import { openBrowser } from './win-browser.mjs';

const { LIST = '1', NAME = 'menu', GPU = '' } = process.env, SITE = process.env.SITE, server = SITE ? await serveDir(SITE, 0) : null,
  url = process.argv[2] ?? (server ? `http://127.0.0.1:${server.address().port}/` : 'https://fogcity.fun/'), PRESS_S = Number(process.env.PRESS_S ?? 30), LIMIT_S = Number(process.env.LIMIT_S ?? 200);
const started = Date.now(), say = (text) => console.log(`${NAME} ${((Date.now() - started) / 1000).toFixed(1)} ${text}`), pause = (ms) => new Promise((done) => setTimeout(done, ms));
const { browser, chip, way } = await openBrowser();
say(`${browser.version()} draws with ${chip} (${way || 'its own way'}); ${LIST === '0' ? 'without' : 'with'} the list of programs, the press ${PRESS_S} s after the menu, ${GPU || 'its own name'}`);
try {
  const page = await (await browser.newContext({ viewport: { width: 960, height: 540 } })).newPage();
  const faults = [];
  page.on('pageerror', (error) => faults.push('page: ' + String(error).slice(0, 160)));
  page.on('console', (line) => { if (line.type() === 'error' || /THREE|WebGL|GL_/.test(line.text())) faults.push(`${line.type()}: ${line.text().slice(0, 160)}`); });
  if (LIST === '0') await page.route(/\/assets\/programs-[\w-]+\.json/, (route) => route.abort());
  await page.addInitScript((gpu) => {
    const m = window.__menu = { gaps: [], tasks: [], inputs: [], making: [], made: 0 };
    let last = null;
    requestAnimationFrame(function frame(now) { if (last !== null) m.gaps.push([Math.round(last), Math.round(now - last)]); last = now; requestAnimationFrame(frame); });
    const see = (type, more, take) => { try { new PerformanceObserver((list) => list.getEntries().forEach(take)).observe({ type, buffered: true, ...more }); } catch { /* not in this browser */ } };
    see('longtask', {}, (e) => m.tasks.push([Math.round(e.startTime), Math.round(e.duration)]));
    see('event', { durationThreshold: 16 }, (e) => m.inputs.push([e.name, Math.round(e.startTime), Math.round(e.processingStart - e.startTime), Math.round(e.duration)]));
    setInterval(() => m.making.push([Math.round(performance.now()), ...(window.__fcMaking?.() ?? [null, null]).map((s) => (s === null ? null : Math.round(s * 10) / 10)), m.made]), 1000);
    const { prototype } = WebGL2RenderingContext, { linkProgram, getParameter } = prototype;
    prototype.linkProgram = function (program) { m.made++; return linkProgram.call(this, program); };
    if (gpu) prototype.getParameter = function (what) { return what === 0x9246 ? gpu : getParameter.call(this, what); };
    addEventListener('click', (e) => {
      if (!e.target?.closest?.('#early-race')) return;
      m.sent = Math.round(e.timeStamp); m.heard = Math.round(performance.now());
      const look = () => requestAnimationFrame(() => { if (document.documentElement.classList.contains('loading-photo') || document.getElementById('intro').hidden) requestAnimationFrame(() => { m.photo = Math.round(performance.now()); }); else look(); });
      look();
    }, true);
  }, GPU);
  await page.goto(url, { waitUntil: 'commit', timeout: 60000 });
  const button = page.locator('#intro.choosing #early-race');
  await button.waitFor({ timeout: 90000 });
  const { x, y, width, height } = await button.boundingBox(), stood = await page.evaluate(() => Math.round(performance.now()));
  say(`the start menu stands, page time ${stood}`);
  const until = Date.now() + PRESS_S * 1000;
  // (the Tab key goes from button to button: a small change of the picture, and nothing else happens)
  while (Date.now() < until - 2500) { await pause(2000); await page.keyboard.press('Tab'); }
  await pause(Math.max(0, until - Date.now()));
  const from = Date.now();
  await page.mouse.click(x + width / 2, y + height / 2);
  say(`the press was given to the browser within ${Date.now() - from} ms`);
  const drives = await page.waitForFunction(() => document.body.classList.contains('city-shown') && window.__waterfrontStatus?.().mode === 'driver' && Math.round(performance.now()), null, { timeout: LIMIT_S * 1000, polling: 200 }).then((h) => h.jsonValue(), (e) => { say('DOES NOT DRIVE: ' + e.message.split('\n')[0]); return null; });
  await pause(500);
  const m = await page.evaluate(() => window.__menu), sum = (list) => list.reduce((a, b) => a + b, 0), pressed = m.sent ?? Infinity;
  const inMenu = m.gaps.filter(([t]) => t >= stood && t < pressed).map(([, gap]) => gap), tasks = m.tasks.filter(([t]) => t >= stood && t < pressed).map(([, ms]) => ms), over = (list, ms) => { const its = list.filter((g) => g > ms); return `${its.length} over ${ms} ms (${(sum(its) / 1000).toFixed(1)} s)`; };
  say(`the menu from ${stood} to ${pressed}: ${inMenu.length} pictures, ${(inMenu.length / (sum(inMenu) / 1000)).toFixed(1)} a second, the longest gap ${Math.max(0, ...inMenu)} ms, ${over(inMenu, 100)}, ${over(inMenu, 500)}`);
  say(`long tasks of the page there: ${tasks.length}, the longest ${Math.max(0, ...tasks)} ms, ${over(tasks, 100)}`);
  say('keys and clicks [what, at, waited for the page ms, until the next picture ms]: ' + JSON.stringify(m.inputs.filter(([name]) => /^(keydown|click|pointerdown|pointerup)$/.test(name)).slice(0, 40)));
  say(`the press: given at ${m.sent}, heard after ${m.heard - m.sent} ms, the photo drawn after ${m.photo - m.sent} ms`);
  say('[page time, seconds of work left for the photo, for all, programs asked for] ' + JSON.stringify(m.making.filter((_, i) => i % 3 === 0).slice(0, 40)));
  say('programs met on the list ' + JSON.stringify(await page.evaluate(() => { const gate = window.__airPerf?.info?.().shaderGate; return gate ? { on: gate.on, made: gate.made, asked: gate.asked, waiting: gate.waiting } : null; }).catch(String)));
  say(`faults ${faults.length} ${JSON.stringify([...new Set(faults)].slice(0, 6))}`);
  say(`END drives ${drives === null ? 'never' : ((drives - pressed) / 1000).toFixed(1) + ' s after the press'}`);
} catch (error) { say('FAULT ' + String(error).slice(0, 400)); process.exitCode = 1; }
await browser.close().catch(() => {});
server?.closeAllConnections?.(); server?.close();
