// main-thread profile of a Ride along with GL draws stubbed: view quality seconds
import { chromium } from '@playwright/test'; import fs from 'node:fs';
const [view = 'marina', quality = 'medium', secs = '40', port = '4191', extra = ''] = process.argv.slice(2);
const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await b.newPage({ viewport: { width: 480, height: 300 } });
await page.addInitScript(() => { const P = WebGL2RenderingContext.prototype; window.__draws = 0; window.__stub = false;
  for (const k of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced', 'drawRangeElements']) { const o = P[k]; P[k] = function (...a) { window.__draws++; if (!window.__stub) return o.apply(this, a); }; }
  window.__frames = 0; const t = () => { window.__frames++; requestAnimationFrame(t); }; requestAnimationFrame(t); });
await page.goto(`http://127.0.0.1:${port}/?view=${view}&quality=${quality}&perf=1&readyHold=1&weather=clear&${extra}`);
await page.waitForFunction(() => window.__waterfront?.info().mode === 'intro' && !document.getElementById('tour')?.disabled, null, { timeout: 300000 });
await page.waitForFunction(() => { const r = window.__airPerf?.info?.().ready; return !r || r.cityReady; }, null, { timeout: 200000 }).catch(() => {});
await page.evaluate(() => document.getElementById('tour').click());
await page.waitForTimeout(15000); await page.evaluate(() => { window.__stub = true; }); await page.waitForTimeout(10000);
const c = await page.context().newCDPSession(page); await c.send('Profiler.enable'); await c.send('Profiler.setSamplingInterval', { interval: 500 });
const a = await page.evaluate(() => [window.__frames, window.__draws, window.__waterfront.info().car?.s ?? 0]); await c.send('Profiler.start');
await page.waitForTimeout(secs * 1000);
const { profile } = await c.send('Profiler.stop'); const z = await page.evaluate(() => [window.__frames, window.__draws]);
profile.frames = z[0] - a[0]; profile.draws = (z[1] - a[1]) / profile.frames; fs.writeFileSync(`/tmp/w/p-${view}-${quality}.json`, JSON.stringify(profile));
console.log(view, quality, 'frames', profile.frames, 'draws', profile.draws.toFixed(0), 'ms/frame', (secs * 1000 / profile.frames).toFixed(1)); await b.close();
