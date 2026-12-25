// Films of the driver getting out of a moving car, from outside: node scripts/qa/waterfront/bail-lab/look.mjs [folder] [name ...]
// One folder of pictures (a picture each tick) and one sheet for each run.
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createServer } from 'vite';
import { chromiumOf } from '../skate-lab/browser.mjs';

const [out = 'test-results/bail-lab', ...only] = process.argv.slice(2), every = Number(process.env.EVERY ?? 4);
const TAXI = process.env.TAXI ?? 'waterfront/assets/cab/cab.glb';
const RUNS = { mph15: { mph: 15 }, mph30: { mph: 30 }, mph60: { mph: 60 }, taxi30: { mph: 30, vehicle: 'taxi' }, leap: { mph: 55, how: 'leap', y: 1.2, vy: 3 }, throw: { mph: 70, how: 'throw' } };
const server = await createServer({ server: { port: 5198 }, logLevel: 'error' });
await server.listen();
const browser = await chromiumOf(createRequire(import.meta.url));
try {
  const page = await browser.newPage({ viewport: { width: 640, height: 480 } });
  page.on('pageerror', (e) => console.error('page:', e.message));
  await page.goto('http://127.0.0.1:5198/scripts/qa/waterfront/bail-lab/?taxi=' + TAXI);
  await page.waitForFunction(() => window.lab, null, { timeout: 120000 });
  const from = process.env.FROM ? JSON.parse(process.env.FROM) : [-5.2, 1.3, -1.2];
  for (const [name, run] of Object.entries(RUNS)) {
    if (only.length && !only.includes(name)) continue;
    mkdirSync(out + '/' + name, { recursive: true });
    await page.evaluate((o) => window.lab.start(o), run);
    let i = 0;
    for (let n = 0, end = 0; n < 330 && end < 6; n++) {
      if (n % every === 0) writeFileSync(`${out}/${name}/${String(i++).padStart(4, '0')}.jpg`, Buffer.from((await page.evaluate((v) => window.lab.draw({ from: v }), from)).split(',')[1], 'base64'));
      if (await page.evaluate(() => window.lab.tick()) === 'done') end++;
    }
    console.log(name, i, 'pictures');
  }
} finally { await browser.close(); await server.close(); }
