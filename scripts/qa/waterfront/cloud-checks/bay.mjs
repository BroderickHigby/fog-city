import { chromium } from '@playwright/test'; import fs from 'node:fs';
const [port, out] = process.argv.slice(2);
const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await b.newPage({ viewport: { width: 480, height: 300 } });
await page.addInitScript(() => { const P = WebGL2RenderingContext.prototype; for (const k of ['drawElements','drawArrays','drawElementsInstanced','drawArraysInstanced','drawRangeElements']) P[k] = function () {}; window.__frames = 0; const t = () => { window.__frames++; requestAnimationFrame(t); }; requestAnimationFrame(t); });
await page.goto(`http://127.0.0.1:${port}/?view=ferry&perf=1&weather=clear&quality=high&dynamic=0`);
await page.waitForFunction(() => window.__waterfront?.info().mode === 'intro' && !document.getElementById('tour')?.disabled, null, { timeout: 300000 });
await page.evaluate(() => document.getElementById('tour').click()); await page.waitForTimeout(45000);
const c = await page.context().newCDPSession(page); await c.send('Profiler.enable'); await c.send('Profiler.setSamplingInterval', { interval: 500 });
await c.send('Profiler.start'); const f0 = await page.evaluate(() => window.__frames);
// Along Bay Street from the Embarcadero to Van Ness, at the same places and times on both versions.
for (let i = 0; i < 16; i++) { await page.evaluate(([x, z]) => { const w = window.__waterfront; for (const k of Object.keys(w)) if (w[k]?.placeCar) { w[k].placeCar(x, z, -1.7, 15); return; } w.placeCar?.(x, z, -1.7, 15); }, [-1000 - i * 90, -1080 + i * -4]); await page.waitForTimeout(3000); }
const { profile } = await c.send('Profiler.stop'); profile.frames = await page.evaluate(() => window.__frames) - f0;
fs.writeFileSync(out, JSON.stringify(profile)); console.log(out, 'frames', profile.frames); await b.close();
