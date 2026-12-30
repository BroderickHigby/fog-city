// One player joins the online lobby of a site as everybody does (they press the wheel, and the game does the rest):
// `node scripts/qa/waterfront/lobby.mjs <site-url> <output-directory> [git-sha]`.
// Checks: the page belongs to the release, the game gets a seat in an open room, the car stands on a street that is drawn, the
// seat is still there 20 s later, and no page error or missing file came. It does NOT wait for the whole city: the lobby can put
// a player beside another driver, streets away, where the city starts to load anew (live.mjs plays alone and waits for all of it).
// With another free driver there it says how near the two are; that is no reason to fail, a real player may be in a race.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { createFailedFiles, GRACE_MS } from './failed-files.mjs';

const [site, directory, expectedRevision] = process.argv.slice(2);
if (!site || !directory) throw Error('Usage: node scripts/qa/waterfront/lobby.mjs <site-url> <output-directory> [git-sha]');
const url = new URL(site), t0 = Date.now(), sleep = (ms) => new Promise((done) => setTimeout(done, ms));
for (const [key, value] of [['perf', '1'], ['view', 'ferry'], ['quality', 'low']]) url.searchParams.set(key, value);
await fs.mkdir(directory, { recursive: true });
const report = { site, expectedRevision, stage: 'start', errors: [] }, files = createFailedFiles();
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined,
  args: ['--mute-audio', '--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
// (a drawing that stands still also stops the page's own clocks: this limit runs here)
const within = (ms, what, task) => { let timer; return Promise.race([task, new Promise((_, no) => { timer = setTimeout(() => no(Error(`${what} did not answer within ${ms / 1000} s`)), ms); })]).finally(() => clearTimeout(timer)); };

/** What the page says of the player and the room. */
const STATE = () => {
  const info = window.__waterfront?.info?.();
  if (!info) return null;
  const m = info.multiplayer, car = info.car, others = (m?.room?.players ?? []).filter((p) => p.slot !== m.room.me && p.x !== null);
  return { mode: info.mode, failure: String(window.__waterfrontFailure ?? ''), link: m?.link ?? null, room: m?.room?.code ?? null, open: m?.room?.open ?? false, seat: m?.room?.me ?? null,
    drivers: m?.room?.players.length ?? 0, race: m?.race?.phase ?? null, x: car?.x, z: car?.z, heading: car?.heading,
    nearestM: others.length ? Math.round(Math.min(...others.map((p) => Math.hypot(p.x - car.x, p.z - car.z)))) : null };
};
/** Is something drawn at the height of the street, 6 m ahead of the car and 6 m behind it? */
const STANDS = () => {
  const { x, z, heading } = window.__waterfront.info().car, dx = Math.sin(heading) * 6, dz = -Math.cos(heading) * 6;
  return [x, z].every(Number.isFinite) && window.__waterfront.drawnHeight([[x + dx, z + dz], [x - dx, z - dz]]).every((hits) => hits.length > 0);
};
try {
  const page = await browser.newPage({ viewport: { width: 480, height: 320 }, deviceScaleFactor: 1 });
  page.on('pageerror', (error) => report.errors.push('page error: ' + error.message));
  page.on('requestfailed', (request) => {
    const failure = request.failure()?.errorText ?? 'failed', address = new URL(request.url());
    if (address.origin !== url.origin || failure.includes('ERR_ABORTED')) return;
    const final = files.lost(failure, address.pathname);
    if (final) report.errors.push(final);
  });
  page.on('response', (response) => {
    const address = new URL(response.url()), failure = address.origin === url.origin && files.see(response.status(), address.pathname);
    if (failure) report.errors.push(failure);
  });
  const ask = (what) => within(60_000, 'The page', page.evaluate(what));
  const until = async (stage, ms, good) => {
    report.stage = stage;
    for (const end = Date.now() + ms; ;) {
      const now = report.state = await ask(STATE);
      if (await good(now)) { console.log(`[${Math.round((Date.now() - t0) / 1000)} s] ${stage}: ${JSON.stringify(now)}`); return now; }
      assert.equal(now?.failure ?? '', '', 'The game reports a failure');
      if (Date.now() > end) throw Error(`${stage}: not within ${ms / 1000} s`);
      await sleep(1000);
    }
  };
  report.stage = 'open the page';
  const response = await page.goto(url.href, { waitUntil: 'domcontentloaded', timeout: 90_000 });
  assert.equal(response?.status(), 200);
  if (expectedRevision) assert.equal(await page.evaluate(() => document.querySelector('meta[name="fogcity-revision"]')?.content ?? null), expectedRevision, 'The page is not of this release');
  report.stage = 'the wheel can be pressed';
  await page.waitForFunction(() => window.__waterfront?.info().mode === 'intro' && !document.getElementById('drive').disabled, null, { timeout: 180_000, polling: 250 });
  await ask(() => document.getElementById('drive').click());
  await until('driving', 60_000, (s) => s?.mode === 'driver');
  const seated = (s) => s?.link === 'open' && s.open && Number.isInteger(s.seat);
  const first = await until('a seat in the lobby', 120_000, seated);
  await until('the car stands on a drawn street', 180_000, () => ask(STANDS));
  await sleep(20_000); // (a driver who is there is met in this time, and the room hears from this player)
  const last = await until('still in the lobby', 60_000, async (s) => seated(s) && s.mode === 'driver' && ask(STANDS));
  report.moved = Math.round(Math.hypot(last.x - first.x, last.z - first.z));
  report.stage = 'no errors';
  for (const end = Date.now() + GRACE_MS; files.waiting() && Date.now() < end;) await sleep(500);
  assert.deepEqual([...report.errors, ...files.failed(true)], [], 'Game errors');
  if (files.recovered.length) console.log('::warning title=The site refused a file, and a later try got it::' + files.recovered.join(', '));
  report.stage = 'complete';
  console.log('OK the online lobby: ' + JSON.stringify({ ...last, moved: report.moved }));
  await within(15_000, 'The picture', page.screenshot({ path: path.join(directory, 'lobby.jpg'), type: 'jpeg', quality: 78, timeout: 14_000 })).catch((error) => console.log('No picture: ' + error.message));
} catch (error) {
  report.failure = error.message;
  console.log('Lobby check failed: ' + JSON.stringify({ ...report, refused: files.failed(true), recovered: files.recovered }));
  process.exitCode = 1;
} finally {
  await fs.writeFile(path.join(directory, 'lobby.json'), JSON.stringify(report, null, 2));
  await within(30_000, 'Closing the browser', browser.close()).catch((error) => console.log('::warning title=Slow to close::' + error.message));
}
process.exit(); // (a browser that is still closing ends with this process)
