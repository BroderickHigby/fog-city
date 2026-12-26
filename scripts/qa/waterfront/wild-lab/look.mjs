// Pictures of the wild animals without the game, in seconds:
//   node scripts/qa/waterfront/wild-lab/look.mjs OUT shots.mjs      (a dev server on 127.0.0.1:4321 must run)
// shots.mjs exports default async (page, shot) => {}: shot(name) saves what the lab shows.
import { existsSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
const [out, script, w = 1100, h = 620] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const browser = await chromium.launch(existsSync('/opt/pw-browsers/chromium') ? { executablePath: '/opt/pw-browsers/chromium', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] } : {}), page = await browser.newPage({ viewport: { width: +w, height: +h } });
page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) console.log(m.text().slice(0, 600)); });
page.on('pageerror', (e) => console.log('PAGE', e.message));
await page.goto('http://127.0.0.1:4321/scripts/qa/waterfront/wild-lab/page.html');
await page.waitForFunction(() => window.lab);
await (await import(resolve(script))).default(page, (name) => page.screenshot({ path: out + '/' + name + '.jpg', type: 'jpeg', quality: 85 }));
await browser.close();
