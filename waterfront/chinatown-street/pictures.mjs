// Before/after pictures of Chinatown from fixed spots, and the frame time at each (the eval in the PR).
// node waterfront/chinatown-street/pictures.mjs http://localhost:5173/waterfront/ OUT_DIR [label]
// Each view opens the game at a still review camera (?perf&reviewCamera), waits for the city to settle, times
// 72 frames and saves a picture. Run it once against main and once against this branch, from the same spots.
import { chromium } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

export const VIEWS = [
  // [id, eye x, y, z, target x, y, z, fov]
  ['grant-at-clay-north', -1106, 27.2, 168, -1119, 28.6, 96, 62],
  ['grant-at-sacramento-north', -1098, 27.0, 236, -1111, 28.4, 165, 62],
  // (eyes 1.6 to 1.8 m over the game's ground there: Waverly is 30 m up, the first spot here was under it and saw water)
  ['waverly-at-clay-north', -1153, 31.9, 160, -1166, 34.0, 92, 62],
  ['eastern-bakery-sign', -1106, 26.7, 197, -1094.8, 28.4, 190.4, 50],
  ['dragon-gate-north', -1043, 25.5, 600, -1058, 28.0, 500, 58],
];

const [origin, out, label = ''] = process.argv.slice(2);
if (!origin || !out) throw Error('Usage: node waterfront/chinatown-street/pictures.mjs GAME_URL OUT_DIR [label]');
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome' });
const report = { origin, label, views: {} };
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 2 });
  page.on('pageerror', (e) => console.warn('page error:', e.message));
  for (const [id, ...pose] of VIEWS) {
    const url = new URL(origin);
    url.search = new URLSearchParams({ weather: 'clear', perf: '1', buildingId: 'survey', reviewCamera: pose.join(',') });
    await page.goto(url.href);
    await page.waitForFunction(() => window.__waterfront?.info().mode === 'intro', null, { timeout: 150000 });
    await page.addStyleTag({ content: 'body > :not(#world) { visibility:hidden!important }' });
    await page.waitForLoadState('networkidle', { timeout: 60000 }).catch(() => {});
    // the Chinatown build is a late site: give it time to be made (it is null on main)
    await page.waitForFunction(() => window.__waterfront.info().chinatown?.fronts > 0, null, { timeout: 25000 }).catch(() => {});
    await page.waitForTimeout(2500);
    const info = await page.evaluate(async () => {
      const times = [];
      await new Promise((resolve) => {
        let last;
        const tick = (t) => { if (last !== undefined) times.push(t - last); last = t; if (times.length < 72) requestAnimationFrame(tick); else resolve(); };
        requestAnimationFrame(tick);
      });
      times.sort((a, b) => a - b);
      const i = window.__waterfront.info();
      return { medianFrameMs: times[36], p90FrameMs: times[64], chinatown: i.chinatown ?? null, calls: i.renderer?.calls ?? i.drawCalls ?? null, triangles: i.renderer?.triangles ?? null };
    });
    await page.screenshot({ path: path.join(out, `${id}.png`) });
    report.views[id] = info;
    console.log(id, JSON.stringify(info));
  }
} finally {
  await browser.close();
}
await writeFile(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
