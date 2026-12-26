// Pictures of the silly things without the city (a second each): node scripts/qa/waterfront/silly-lab/look.mjs OUT 'kind=tower&t=2' ...
//   (a dev server must run: node scripts/qa/waterfront/wild-lab/serve.mjs 4323 ; PORT=4323)
import { existsSync, mkdirSync } from 'node:fs';
import { chromium } from '@playwright/test';
const [out, ...views] = process.argv.slice(2), own = '/opt/pw-browsers/chromium';
mkdirSync(out, { recursive: true });
const b = await chromium.launch({ ...(existsSync(own) ? { executablePath: own } : {}), args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 720, height: 540 } });
p.on('pageerror', (e) => console.log('PAGE', String(e).slice(0, 300)));
for (const [n, v] of views.entries()) { await p.goto('http://127.0.0.1:' + (process.env.PORT ?? 4323) + '/scripts/qa/waterfront/silly-lab/page.html?' + v); await p.waitForFunction(() => window.done, null, { timeout: 60_000 }); await p.screenshot({ path: out + '/' + n + '.png' }); }
await b.close();
