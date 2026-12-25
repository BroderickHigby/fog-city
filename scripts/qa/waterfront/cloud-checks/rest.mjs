import { chromium } from '@playwright/test';
const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await b.newPage({ viewport: { width: 160, height: 100 } }); const bad = []; page.on('pageerror', e => bad.push(e.message));
await page.addInitScript(() => { window.__f = true; document.hasFocus = () => window.__f; const C = WebGL2RenderingContext.prototype, c = C.clear; window.__n = 0; C.clear = function (...a) { window.__n++; return c.apply(this, a); }; });
await page.goto('http://127.0.0.1:4191/?quality=low'); await page.waitForFunction(() => document.body.classList.contains('city-ready'), null, { timeout: 400000 });
await page.evaluate(() => { window.__f = false; dispatchEvent(new Event('blur')); });
for (let i = 0; i < 12; i++) { const n = await page.evaluate(() => { const n = window.__n; window.__n = 0; return [n, window.__airPerf.info().busy, window.__fcAirPhase.resting()]; }); console.log(JSON.stringify(n)); await page.waitForTimeout(10000); if (n[2] && i > 3) break; }
await page.evaluate(() => { window.__f = true; dispatchEvent(new Event('focus')); }); console.log(await page.evaluate(() => window.__fcAirPhase.resting()), bad); await b.close();
