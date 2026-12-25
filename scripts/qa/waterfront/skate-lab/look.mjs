// A sheet of the skateboard's rider: node scripts/qa/waterfront/skate-lab/look.mjs [out.jpg]
import { createServer } from 'vite';
import { createRequire } from 'node:module';
import { chromiumOf } from './browser.mjs';

const out = process.argv[2] ?? 'test-results/skate-lab.jpg';
const SHOTS = [['ride', 0, 'side'], ['ride', 0, 'front'], ['ride', 0, 'back'], ['tuck', 0, 'side'], ['tuck', 0, 'back'], ['left', 0, 'back'], ['right', 0, 'back'], ['air', 0, 'side'], ['land', 0, 'side'], ['push', 0, 'side'], ['push2', 0, 'side'],
  ['fall', 0.05, 'side'], ['fall', 0.25, 'side'], ['fall', 0.5, 'side'], ['fall', 0.9, 'side'], ['fall', 3, 'side'], ['fallcar', 0.1, 'side'], ['fallcar', 0.3, 'side'], ['fallcar', 0.6, 'side'], ['fallcar', 3, 'side'], ['rise', 0.3, 'side'], ['rise', 0.6, 'side'], ['rise', 0.85, 'side'], ['rise', 1, 'side']];
const server = await createServer({ server: { port: 5199 }, logLevel: 'error' });
await server.listen();
const browser = await chromiumOf(createRequire(import.meta.url));
try {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1280 } });
  page.on('pageerror', (e) => console.error('page:', e.message));
  await page.goto('http://127.0.0.1:5199/scripts/qa/waterfront/skate-lab/');
  await page.waitForFunction(() => window.lab, null, { timeout: 120000 });
  await page.evaluate((shots) => {
    const sheet = document.createElement('canvas'), c = document.querySelector('canvas'), n = 320;
    sheet.width = 6 * n; sheet.height = Math.ceil(shots.length / 6) * n;
    const g = sheet.getContext('2d'); g.font = '16px sans-serif';
    shots.forEach(([name, t, view], i) => { window.lab.draw(name, t, view); const x = (i % 6) * n, y = Math.floor(i / 6) * n; g.drawImage(c, x, y, n, n); g.fillText(name + ' ' + (t || '') + ' ' + view, x + 8, y + 18); });
    c.remove(); document.body.append(sheet);
  }, SHOTS);
  await page.screenshot({ path: out, type: 'jpeg', quality: 85 });
  console.log(out);
} finally { await browser.close(); await server.close(); }
