import { chromium } from '@playwright/test';
const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await b.newPage({ viewport: { width: 800, height: 500 } }); const bad = [];
page.on('pageerror', e => bad.push(e.message)); page.on('console', m => m.type() === 'error' && bad.push(m.text()));
await page.addInitScript(() => { const P = WebGL2RenderingContext.prototype, at = new WeakMap(), ge = P.getExtension, gp = P.getProgramParameter, lp = P.linkProgram;
  P.getExtension = function (n) { return n === 'KHR_parallel_shader_compile' ? { COMPLETION_STATUS_KHR: 0x91B1 } : ge.call(this, n); };
  P.getProgramParameter = function (p, k) { return k === 0x91B1 ? performance.now() - (at.get(p) ?? 0) > 120 : gp.call(this, p, k); };
  P.linkProgram = function (p) { at.set(p, performance.now()); return lp.call(this, p); }; });
await page.goto('http://127.0.0.1:4191/?view=ferry&perf=1&weather=clear&quality=medium' + (process.argv[2] ?? '') + '');
await page.waitForFunction(() => window.__waterfront?.info().mode === 'intro', null, { timeout: 300000 });
await page.evaluate(() => { window.__n = 0; const f = () => { window.__n++; requestAnimationFrame(f); }; f(); });
for (let i = 0; i < 12; i++) { await page.waitForTimeout(5000); console.log(i, JSON.stringify(await page.evaluate(() => { const g = window.__airPerf.info().shaderGate, r = window.__fcFrameTest?.renderer; return [window.__n, g.menuDraws, g.menuLeft, g.pace, g.late, g.primed, r?.info.render.calls, g.skipped, g.timedOut, window.__airPerf.info().ready?.waitingFor, g.asked]; }))); }
await b.close();