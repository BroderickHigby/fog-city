// Pictures of Chinatown from fixed spots, and the frame time at each with and without it (the evals in #838).
// node waterfront/chinatown-street/pictures.mjs http://localhost:5173/waterfront/ OUT_DIR
// Each spot opens the game twice at a still review camera (?perf&reviewCamera): as it is, and with ?chinatown=0
// (the same build without this module). Both get the same fixed settling time before anything is timed: the first
// version waited for the Chinatown build, which never comes on main, so main got 25 s more to settle and the
// comparison was not fair. Frame times are rAF intervals, so they are only good with the window in front.
import { chromium } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

export const VIEWS = [
  // [id, eye x, y, z, target x, y, z, fov]; eyes 1.5 to 2 m over the game's ground (Waverly is 30 m up)
  ['grant-at-clay-north', -1106, 27.2, 168, -1119, 28.6, 96, 62],
  ['grant-at-sacramento-north', -1098, 27.0, 236, -1111, 28.4, 165, 62],
  ['waverly-at-clay-north', -1153, 31.9, 160, -1166, 34.0, 92, 62],
  ['tin-how-temple', -1150, 31.8, 142, -1165.5, 45, 121, 62],
  ['eastern-bakery-sign', -1106, 26.7, 197, -1094.8, 28.4, 190.4, 50],
  ['dragon-gate-north', -1043, 25.5, 600, -1058, 28.0, 500, 58],
];
export const SETTLE_MS = 30000;

const [origin, out] = process.argv.slice(2);
if (!origin || !out) throw Error('Usage: node waterfront/chinatown-street/pictures.mjs GAME_URL OUT_DIR');
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome' });
const report = { origin, settleMs: SETTLE_MS, views: {} };

async function open(page, pose, withChinatown) {
  const url = new URL(origin);
  url.search = new URLSearchParams({ weather: 'clear', perf: '1', buildingId: 'survey', reviewCamera: pose.join(','), ...(withChinatown ? {} : { chinatown: '0' }) });
  await page.goto(url.href);
  await page.waitForFunction(() => window.__waterfront?.info().mode === 'intro', null, { timeout: 150000 });
  await page.addStyleTag({ content: 'body > :not(#world) { visibility:hidden!important }' });
  await page.waitForTimeout(SETTLE_MS); // the same for both
  return page.evaluate(async () => {
    const times = [];
    await new Promise((resolve) => {
      let last;
      const tick = (t) => { if (last !== undefined) times.push(t - last); last = t; if (times.length < 120) requestAnimationFrame(tick); else resolve(); };
      requestAnimationFrame(tick);
    });
    times.sort((a, b) => a - b);
    return { medianMs: +times[60].toFixed(1), p90Ms: +times[108].toFixed(1), chinatown: window.__waterfront.info().chinatown ?? null };
  });
}

try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 2 });
  page.on('pageerror', (e) => console.warn('page error:', e.message));
  for (const [id, ...pose] of VIEWS) {
    const without = await open(page, pose, false);
    const withIt = await open(page, pose, true);
    await page.screenshot({ path: path.join(out, `${id}.png`) });
    report.views[id] = { with: withIt, without };
    console.log(id, 'with', withIt.medianMs, withIt.p90Ms, 'without', without.medianMs, without.p90Ms);
  }
} finally {
  await browser.close();
}
await writeFile(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
