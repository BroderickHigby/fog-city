#!/usr/bin/env node
// Timed first visits of Chrome to built sites on this Mac, on its own graphics chip: seconds from the press of "Start race" until the city shows
// and the car drives, and how evenly the pictures come after it (issue 421, test 21; a hosted Mac stands in for a real one).
//   node scripts/qa/waterfront/chrome-visits.mjs <rounds> "before=/path/to/site" "now=/path/to/site?joinedPrograms=1" ...
import { chromium } from '@playwright/test';
import { serveDir } from '../../serve-waterfront.mjs';

const [rounds, ...texts] = process.argv.slice(2), PORT = 4176, WAIT_MS = Number(process.env.WAIT_MS ?? 1000), DRIVE_MS = 20000;
const visits = texts.map((text) => { const [, name, dir, query] = /^([^=]+)=([^?]+)(\?.*)?$/.exec(text); return { name, dir, query: query ?? '', times: [], frames: [] }; });
const middle = (list) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];
for (let round = 0; round <= Number(rounds); round++) for (const visit of visits) {
  if (!round && visit !== visits[0]) continue; // (one visit first that does not count: it fills the system's own store of programs)
  const server = await serveDir(visit.dir, PORT);
  const browser = await chromium.launch({ ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : { channel: 'chrome', headless: false }), args: ['--mute-audio', '--window-size=1300,900', ...(process.env.CHROME_ARGS?.split(' ') ?? [])] });
  try {
    const page = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage(), said = [];
    page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) said.push(m.text().slice(0, 140)); });
    page.on('pageerror', (e) => said.push('page error: ' + e.message.slice(0, 140)));
    await page.goto(`http://127.0.0.1:${PORT}/${visit.query}`, { waitUntil: 'commit' });
    const button = page.locator('#intro.choosing #early-race');
    await button.waitFor({ timeout: 60000 });
    await page.waitForTimeout(WAIT_MS);
    const from = Date.now();
    await button.click();
    const drives = await page.waitForFunction(() => document.getElementById('game-recovery').open ? 'fault: ' + document.getElementById('recovery-message').textContent
      : document.body.classList.contains('city-shown') && window.__waterfrontStatus?.().mode === 'driver' ? 'drives' : false, null, { timeout: 180000, polling: 50 }).then((h) => h.jsonValue(), (e) => 'fault: ' + e.message.slice(0, 80));
    const seconds = (Date.now() - from) / 1000;
    const frames = await page.evaluate((ms) => new Promise((done) => {
      const gaps = []; let last = performance.now(); const end = last + ms;
      requestAnimationFrame(function frame(now) { gaps.push(now - last); last = now; if (now < end) requestAnimationFrame(frame); else done({ n: gaps.length, over50: gaps.filter((g) => g > 50).length, over100: gaps.filter((g) => g > 100).length, longest: Math.round(Math.max(...gaps)) }); });
    }), DRIVE_MS);
    const facts = await page.evaluate(() => { const gl = document.createElement('canvas').getContext('webgl2'), known = gl?.getExtension('WEBGL_debug_renderer_info'); const load = (() => { try { return window.__fcLoad.info().detail; } catch { return null; } })();
      return { chip: known ? gl.getParameter(known.UNMASKED_RENDERER_WEBGL) : null, side: Boolean(gl?.getExtension('KHR_parallel_shader_compile')), marks: load?.marks?.map(([n, t]) => `${n} ${(t / 1000).toFixed(1)}`).join(', '), level: (() => { try { return window.__airPerf.info().level; } catch { return null; } })() }; });
    if (!round) console.log(`${browser.version()}, ${facts.chip}, programs side by side: ${facts.side}, level ${facts.level}`);
    else if (drives === 'drives') { visit.times.push(seconds); visit.frames.push(frames); }
    console.log(`${round ? `round ${round}` : 'first, not counted'}: ${visit.name}${visit.query} ${drives === 'drives' ? seconds.toFixed(1) + ' s' : drives}; then ${frames.n} pictures in ${DRIVE_MS / 1000} s, ${frames.over50} gaps over 50 ms, ${frames.over100} over 100, longest ${frames.longest} ms`);
    console.log(`  ${facts.marks}`);
    if (said.length) console.log('  said: ' + [...new Set(said)].slice(0, 6).join(' // '));
  } catch (error) { console.log(`round ${round}: ${visit.name}${visit.query} fault ${String(error).slice(0, 300)}`); }
  await browser.close().catch(() => {});
  server.close?.(); server.closeAllConnections?.();
}
console.log('\n==== seconds from the press to the drive, the middle of ' + rounds);
for (const { name, query, times, frames } of visits) console.log(`${name}${query}: ${times.length ? middle(times).toFixed(1) : '-'} (${times.map((t) => t.toFixed(1)).join(', ')}); gaps over 50 ms: ${frames.map((f) => f.over50).join(', ')}; longest ${frames.map((f) => f.longest).join(', ')} ms`);
