import { chromium } from '@playwright/test';
const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await b.newPage({ viewport: { width: 480, height: 300 } });
page.on('pageerror', e => console.log('ERR', e.message.slice(0,200))); page.on('console', m => /error|warn/.test(m.type()) && console.log(m.text().slice(0, 200))); page.on('requestfailed', r => console.log('FAIL', r.url())); page.on('response', r => r.status() >= 400 && console.log(r.status(), r.url()));
if (process.argv[3]) await page.addInitScript(() => { Object.defineProperty(Navigator.prototype, 'vendor', { get: () => 'Apple Computer, Inc.' }); });
await page.goto(process.argv[2]); await page.waitForTimeout(40000);
console.log(await page.evaluate(() => window.__waterfront?.info().mode)); await b.close();
