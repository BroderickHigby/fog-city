import { chromium } from '@playwright/test';
const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await b.newPage({ viewport: { width: 640, height: 400 } }); const bad = []; page.on('pageerror', e => bad.push(e.message)); page.on('console', m => m.type() === 'error' && bad.push(m.text()));
await page.goto('http://127.0.0.1:4191/?perf=1&opening=1&quality=low&start=' + (process.argv[2] ?? 'golden-gate-park'));
await page.waitForFunction(() => window.__waterfront?.info().mode === 'intro', null, { timeout: 250000 });
await page.waitForTimeout(15000); await page.evaluate(() => document.getElementById('tour').click());
await page.waitForFunction(() => window.__waterfront.info().mode !== 'intro', null, { timeout: 250000 });
await page.keyboard.down('ArrowUp'); await page.waitForTimeout(90000); await page.screenshot({ path: '/tmp/w/ggp.png', timeout: 200000 });
const i = await page.evaluate(() => { const i = window.__waterfront.info(); return { mode: i.mode, car: i.car && { x: i.car.x, z: i.car.z, speed: i.car.speed } }; }); console.log(JSON.stringify(i), JSON.stringify(bad.slice(0, 5))); await b.close();
