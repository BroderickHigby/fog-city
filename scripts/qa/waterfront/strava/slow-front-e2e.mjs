// Start menu, Strava's Worker answering only after the press: no window and no page change; the button turns into
// "Open Strava sign-in", and that press opens Strava in its own window. Run with `pnpm dev` up: node scripts/qa/waterfront/strava/slow-front-e2e.mjs
import { chromium } from '@playwright/test';
const BASE = process.env.BASE || 'http://127.0.0.1:5173';
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--mute-audio', '--no-sandbox', '--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } });
await ctx.addInitScript(() => {
  if (!navigator.bluetooth) Object.defineProperty(navigator, 'bluetooth', { value: { getAvailability: async () => true, requestDevice: async () => { throw new Error('x'); } } });
  const real = window.fetch.bind(window); let open = false; const waiting = [];
  window.__release = () => { open = true; waiting.splice(0).forEach((r) => r()); };
  window.fetch = async (u, i) => {
    if (String(u).includes('workers.dev')) { if (!open) await new Promise((r) => waiting.push(r)); return new Response(JSON.stringify({ clientId: '4242' }), { headers: { 'content-type': 'application/json' } }); }
    return real(u, i);
  };
});
await ctx.route('https://www.strava.com/**', (r) => r.fulfill({ body: 'strava' }));
const page = await ctx.newPage(); page.setDefaultTimeout(120_000); const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
let popups = 0; page.on('popup', () => popups++);
await page.goto(BASE + '/waterfront/?bgLoad=0');
await page.waitForSelector('#strava-front-connect', { timeout: 60_000 });
const url0 = page.url();
await page.click('#strava-front-connect');
await page.waitForFunction(() => document.getElementById('strava-front-status')?.textContent.startsWith('Checking'), null, { timeout: 60_000 });
await page.evaluate(() => window.__release());
await page.waitForTimeout(3000);
const late = await page.textContent('#strava-front-connect');
console.log('after late answer:', JSON.stringify(await page.textContent('#strava-front-connect')), '|', await page.textContent('#strava-front-status'), '| popups', popups, '| same page', page.url() === url0, '| focus', await page.evaluate(() => document.activeElement?.id));
await page.waitForTimeout(2500);
console.log('after 2.5 s more (refresh timer):', JSON.stringify(await page.textContent('#strava-front-connect')));
await page.locator('#strava-front-connect').screenshot({ path: '/tmp/start-menu-late-answer.png' }).catch(() => {});
await page.click('#strava-front-connect'); await page.waitForTimeout(2500);
const pop = ctx.pages().find((p) => p !== page);
console.log('second press: popups', popups, '| popup', pop?.url().slice(0, 60), '| same page', page.url() === url0, '| label', JSON.stringify(await page.textContent('#strava-front-connect')));
console.log('errors', errors);
const ok = /Open Strava sign-in/.test(late) && pop && /oauth\/authorize/.test(pop.url()) && page.url() === url0 && popups === 1 && !errors.length;
console.log(ok ? 'PASS' : 'FAIL');
process.exitCode = ok ? 0 : 1;
await browser.close();
