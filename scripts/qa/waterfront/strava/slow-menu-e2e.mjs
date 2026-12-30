// During a ride, Menu → Quit → "Connect Strava now" with the Worker answering only after the press: the game stays,
// "Sign in to Strava now" shows and stays after closing and reopening the menu, and its press opens Strava's window.
// Run with `pnpm dev` up: node scripts/qa/waterfront/strava/slow-menu-e2e.mjs
import { chromium } from '@playwright/test';
const BASE = process.env.BASE || 'http://127.0.0.1:5173';
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--mute-audio', '--no-sandbox', '--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } });
await ctx.addInitScript(() => {
  const real = window.fetch.bind(window);
  let open = false; const waiting = [];
  window.__release = () => { open = true; waiting.splice(0).forEach((r) => r()); };
  window.__n = 0;
  window.fetch = async (u, i) => {
    if (String(u).includes('workers.dev')) { window.__n++;
      if (!open) await new Promise((r) => waiting.push(r));
      return new Response(JSON.stringify({ clientId: '4242' }), { headers: { 'content-type': 'application/json' } });
    }
    return real(u, i);
  };
});
await ctx.route('https://www.strava.com/**', (r) => r.fulfill({ body: 'strava' }));
const page = await ctx.newPage(); page.setDefaultTimeout(120_000);
const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
await page.goto(BASE + '/waterfront/strava/');
await page.evaluate(async () => {
  const { newRide, addTick } = await import('/waterfront/trainer/ride-file.mjs');
  const now = Date.now(), r = newRide(now - 240_000, { trainer: 'KICKR CORE 56E1' });
  for (let i = 0; i < 240; i++) addTick(r, { at: now - 240_000 + i * 1000, watts: 180, cadence: 88, speed: 9, dt: 1 });
  localStorage.setItem('fogcity.ride.current', JSON.stringify(r));
});
await page.waitForTimeout(1500);
await page.goto(BASE + '/waterfront/?trainer=sim&perf=1&opening=0');
await page.waitForFunction(() => document.querySelector('#drive') && !document.querySelector('#drive').disabled, null, { timeout: 240_000 });
await page.evaluate(() => document.querySelector('#drive').click());
await page.waitForSelector('#strava', { state: 'attached', timeout: 120_000 });
await page.waitForTimeout(2000);
const url0 = page.url();
await page.keyboard.press('Escape'); await page.waitForTimeout(800);
await page.click('#options .ml-quit-btn'); await page.waitForTimeout(500);
let popups = 0; page.on('popup', () => popups++);
const clicked = page.click('text=Connect Strava now');
await page.waitForFunction(() => window.__n >= 2, null, { timeout: 60_000 });
console.log('press reached the game, still waiting:', await page.textContent('#options .ml-quit-note'));
await page.evaluate(() => window.__release());
await clicked; await page.waitForTimeout(3000);
const btn = page.locator('#options .ml-quit-strava').first();
const late = await btn.textContent(), popsLate = popups;
console.log('after answer:', JSON.stringify(await btn.textContent()), 'note', await page.textContent('#options .ml-quit-note'), 'popups', popups, 'same page', page.url() === url0);
for (let i = 0; i < 4 && await page.isVisible('#options .ml-quit-btn'); i++) { await page.keyboard.press('Escape'); await page.waitForTimeout(800); }
console.log('menu closed', !(await page.isVisible('#options .ml-quit-btn')));
await page.keyboard.press('Escape'); await page.waitForTimeout(800); await page.click('#options .ml-quit-btn'); await page.waitForTimeout(500);
const kept = await btn.textContent();
console.log('after closing and reopening:', JSON.stringify(await btn.textContent()), 'visible', await btn.isVisible());
await btn.click(); await page.waitForTimeout(2500);
const pop = ctx.pages().find((p) => p !== page);
console.log('second press: popups', popups, 'popup url', pop?.url().slice(0, 70), 'note', await page.textContent('#options .ml-quit-note'), 'same page', page.url() === url0);
console.log('errors', errors);
const ok = /Sign in to Strava now/.test(late) && /Sign in to Strava now/.test(kept) && popsLate === 0 && pop && /oauth\/authorize/.test(pop.url()) && page.url() === url0 && !errors.length;
console.log(ok ? 'PASS' : 'FAIL');
process.exitCode = ok ? 0 : 1;
await browser.close();
