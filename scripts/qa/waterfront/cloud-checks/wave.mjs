// Drives off at the Ferry Building, runs a console script (a file) in the page, prints its answer and page errors.
import { chromium } from '@playwright/test';
import { readFileSync } from 'node:fs';
const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await b.newPage({ viewport: { width: 480, height: 300 } }); const bad = []; page.on('pageerror', e => bad.push(e.stack.slice(0, 400)));
await page.goto('http://127.0.0.1:4191/?view=ferry&perf=1&weather=clear&quality=low&opening=0');
await page.waitForFunction(() => window.__waterfront?.info().mode === 'intro', null, { timeout: 200000 });
await page.waitForTimeout(5000); await page.evaluate(() => (document.getElementById('drive') ?? document.getElementById('tour')).click());
await page.waitForFunction(() => window.__waterfront.info().mode !== 'intro', null, { timeout: 200000 });
await page.waitForTimeout(8000);
const answer = await Promise.race([page.evaluate(readFileSync(process.argv[2], 'utf8')), new Promise(r => setTimeout(() => r('no answer in 150 s'), 150000))]);
console.log(JSON.stringify(answer), JSON.stringify(await page.evaluate(() => window.__waterfront.guns.info())).slice(0, 500));
await page.screenshot({ path: '/tmp/w/wave.png', timeout: 100000 }); console.log(JSON.stringify(bad.slice(0, 5))); await b.close();
