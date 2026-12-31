#!/usr/bin/env node
// The live smoke test: open the game the way a visitor does and fail on anything they would see go wrong.
//   node scripts/qa/waterfront/smoke.mjs <site url> <out dir> [chromium|chrome|brave|webkit|firefox|safari]
// chrome is the installed Google Chrome (Playwright's chrome channel); brave is Brave Browser (BRAVE_PATH,
// else its usual macOS or Linux place). Both are driven as Chromium.
// (2026-12-05: a friend opened fogcity.fun on a computer and got "The starting block could not load". The
// release probe, live.mjs, opens ?perf=1&view=ferry&quality=low, a start no visitor gets, and only once
// after each release. This opens the bare address in a fresh browser, as a first visit, on a schedule.)
//
// Fails when the recovery dialog opens ("could not load", "could not draw"), on an uncaught page error, on a
// failed or 4xx/5xx request from the site itself, or when the start menu or the drive does not come in time.
// It presses "Play Online" (or "Take the wheel" on an older build) and checks that the taxi is driven and nothing fails for a few seconds.
// The start menu must come first and be usable, and the city must then load behind it with no press (menu-first.mjs, #744).
// While the game loads, the start's picture must stand on the screen, and it must be gone once the game shows (menu-starts/loading-photo.mjs).
// SMOKE_PLAYERS=2 (the default for Playwright browsers) opens two visitors at once, each in its own browser, so
// they meet in the online lobby: the "Take the wheel" crash of 2026-12-05 came only when a second driver joined.
// `safari` drives real Safari through safaridriver (macOS: `sudo safaridriver --enable` once). Never run that
// on a machine somebody is using: it opens a Safari window.
import assert from 'node:assert/strict';
import { appendFileSync } from 'node:fs';
import fs from 'node:fs/promises';
import { loadsBehindMenu, menuFault } from './menu-first.mjs';
import { onlyLate, slowOrStuck, watchMemory } from './late-rest.mjs';
import { restTiming, visibleCity } from './rest-timing.mjs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createFailedFiles, GRACE_MS, openRequests } from './failed-files.mjs';

const [site, out, browserName = 'chromium'] = process.argv.slice(2);
if (!site || !out) { console.error('usage: smoke.mjs <site url> <out dir> [chromium|chrome|brave|webkit|firefox|safari]'); process.exit(2); }
const url = new URL(site);
await fs.mkdir(out, { recursive: true });
const software = process.env.WATERFRONT_PROFILE === 'ci-swiftshader';
const MENU_MS = Number(process.env.SMOKE_MENU_MS ?? (software ? 300000 : 180000));
const BEHIND_MS = 15000;
const DRIVE_MS = 60000, WATCH_MS = Number(process.env.SMOKE_WATCH_MS ?? 20000);
const REST_MS = Number(process.env.SMOKE_REST_MS || (software ? 240000 : 120000));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// A step that never answers (a page.evaluate on a page whose main thread is stuck, a browser that will not
// close) fails after `ms` with its name, so the run reports where it stopped. (2026-12-14: every WebKit run
// since Dec 6 hung silently until the job's 25 min limit.)
const STEP_MS = Number(process.env.SMOKE_STEP_MS ?? 60000);
function within(ms, what, promise) {
  let timer;
  const late = new Promise((_, reject) => { timer = setTimeout(() => reject(Error(`${what} did not answer within ${Math.round(ms / 1000)} s`)), ms); });
  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
}
const t0 = Date.now();
const log = (n, text) => console.log(`[${String(Math.round((Date.now() - t0) / 1000)).padStart(4)} s] ${browserName} visitor ${n}: ${text}`);
const players = browserName === 'safari' ? 1 : Math.max(1, Number(process.env.SMOKE_PLAYERS ?? 2));
// SMOKE_VIEWPORT=960x600: a smaller window, for a browser that draws without a graphics chip.
const [viewWidth, viewHeight] = (process.env.SMOKE_VIEWPORT || '1280x800').split('x').map(Number);
const reports = [];
let firstTry = null; // the first try's reports, when it was made again (see below)
const save = () => fs.writeFile(path.join(out, `smoke-${browserName}.json`), JSON.stringify({ site, browser: browserName, at: new Date().toISOString(), firstTry, players: reports }, null, 2));

// The page's state, read the same way in every browser. A failure the game showed is on window.__waterfrontFailure.
const STATE = String.raw`(() => {
  const started = performance.now();
  const GAME_FILE = /\/assets\/(game-[^/]+\.js|three\.|streets-|street-tables-)|\.(glb|mp3)$/;
  const dialog = document.getElementById('game-recovery');
  // (a build before 2026-12-05 has no __waterfrontStatus: then body.city-ready stands for the start menu and
  // body.playing for driving, which main.js sets as the mode leaves the intro)
  const body = document.body.classList;
  const info = (() => { try { return window.__waterfrontStatus?.() ??
    (body.contains('playing') ? { mode: 'driver' } : body.contains('city-ready') ? { mode: 'intro' } : null); } catch (e) { return { infoError: String(e) }; } })();
  const online = Boolean(document.querySelector('#intro.choosing #early-race'));
  return { failed: Boolean(dialog?.open), message: dialog?.open ? document.getElementById('recovery-message')?.textContent : null,
    failure: window.__waterfrontFailure ?? null, mode: info?.mode ?? null,
    online, elapsedMs: Math.round(performance.now()),
    eagerGame: online && (Boolean(document.querySelector('#world canvas')) ||
      performance.getEntriesByType('resource').some(r => GAME_FILE.test(r.name))),
    ...(() => {
      const button = document.querySelector('#intro.choosing #early-race'), box = button?.getBoundingClientRect();
      const top = box && box.width > 0 && document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
      const asked = performance.getEntriesByType('resource').filter(r => GAME_FILE.test(r.name)).map(r => r.startTime);
      return { menuUsable: Boolean(top && button.contains(top) && !button.disabled), gameAskedMs: asked.length ? Math.min(...asked) : null,
        pageLoadedMs: performance.getEntriesByType('navigation')[0]?.loadEventStart ?? 0 };
    })(),
    // (a staged start, load-time/start-area.mjs: true until the rest of the city is in the running game)
    restPending: (() => { try { return Boolean(window.__fcStartArea?.info().pending); } catch { return false; } })(),
    // (how far the rest has come: tries > 0 means its download failed and is being asked for again)
    rest: (() => { try { const i = window.__fcStartArea?.info(); return i ? { tries: i.tries,
      marks: (window.__fcLoad?.info().detail.marks ?? []).filter(([n]) => /^(rest-asked|rest-in|rest-tables-in|full-world|full-world-done)$/.test(n)) } : null; } catch (e) { return String(e); } })(),
    // (the loading photo: null on a build without it)
    photo: (() => {
      if (!window.__fcPoster) return null;
      const view = document.getElementById('loading-view');
      const root = document.documentElement.classList;
      const loading = root.contains('loading-photo');
      let curtain = null;
      try {
        const info = window.__fcCurtain?.info();
        if (info) curtain = { phase: info.phase, waits: info.waits };
      } catch { /* keep the original visibility check even on an older page */ }
      return { on: loading && Boolean(view?.complete && view.naturalWidth), gone: !view || view.hidden,
        loading, fading: root.contains('loading-photo-out'), shown: body.contains('city-shown'), curtain };
    })(),
    driveReady: Boolean(document.getElementById('drive') && !document.getElementById('drive').disabled),
    revision: document.querySelector('meta[name="fogcity-revision"]')?.content ?? null,
    stateMs: Math.round(performance.now() - started) };
})()`;
/** What a start that does not end was waiting for: the picture's reason, and the last steps that ended. */
const START = `(() => { const ask = (f) => { try { return f() ?? null; } catch (e) { return String(e); } };
  return { document: document.readyState, curtain: ask(() => window.__fcCurtain?.info()), marks: ask(() => window.__fcLoad?.info()?.detail?.marks?.slice(-12)) }; })()`;
const PLAY = `document.getElementById('early-race').click()`;
const DRIVE = `(() => { const b = document.getElementById('drive'); b.scrollIntoView({ block: 'center' }); b.click(); return true; })()`;

function fail(state, what) {
  const detail = state?.failure ? ` (${state.failure.error_name}: ${state.failure.error_message} at stage ${state.failure.stage})` : '';
  return Error(`${what}: ${state?.message ?? 'no dialog'}${detail}`);
}

/** Waits for `done(state)`, failing at once on the recovery dialog or a page error. */
async function until(report, read, done, ms, what, measure = (fn) => fn()) {
  const deadline = Date.now() + ms;
  let state = null, last = '';
  while (Date.now() < deadline) {
    const started = performance.now();
    let answer;
    try { state = await measure(() => within(STEP_MS, `Reading the page (${what})`, answer = read())); } catch (error) {
      // (the visit has failed; this only finds out if the page was slow or is stuck for good)
      if (/did not answer within/.test(error.message)) log(report.player, report.slowOrStuck = await slowOrStuck(answer, STEP_MS, undefined, { report, started }));
      throw error;
    }
    report.state = state;
    const now = `mode ${state?.mode} driveReady ${state?.driveReady}${state?.online ? " online menu" : ""}${state?.restPending ? ` rest of city pending ${JSON.stringify(state.rest)}` : ""}`;
    if (now !== last) { log(report.player, now); last = now; }
    if (state?.failed) throw fail(state, 'The game showed its failure dialog');
    assert.deepEqual([...report.errors, ...(report.files?.failed() ?? [])], [], 'Errors on the page');
    if (done(state)) return state;
    await sleep(1000);
  }
  throw Object.assign(Error(`${what} did not happen within ${Math.round(ms / 1000)} s (last state ${JSON.stringify(state)})`), { late: what, waitedMs: ms });
}

/** Somebody opens the page and presses nothing: the menu stands, and the city begins to load by itself (#744, test 2: within 3 s on a
 *  player's computer; a machine of GitHub gets more). A page of its own: the visit after it presses at once, as before. */
async function untouched(report, browser, viewport) {
  const context = await browser.newContext({ viewport });
  try {
    const page = await context.newPage();
    await page.goto(url.href, { waitUntil: 'domcontentloaded', timeout: 90000 });
    const read = () => page.evaluate(STATE);
    const menu = await until(report, read, (s) => s?.online || (s?.mode === 'intro' && s.driveReady), MENU_MS, 'The start menu');
    if (!menu.online) return;
    assert.equal(menuFault(menu, true), null);
    const loading = await until(report, read, (s) => s?.eagerGame, BEHIND_MS, 'The city behind the start menu');
    assert.equal(menuFault(loading, true), null);
    log(report.player, `with no press, the city was asked for ${Math.round(loading.gameAskedMs)} ms after the page opened`);
  } finally { await within(30000, 'Closing the first page', context.close()).catch((error) => log(report.player, error.message)); }
}

async function playwright(report, n) {
  const pw = await import('@playwright/test');
  const chromiumFamily = ['chromium', 'chrome', 'brave'].includes(browserName);
  const brave = process.env.BRAVE_PATH || (process.platform === 'darwin' ? '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser' : '/usr/bin/brave-browser');
  // SMOKE_HEADED=1 opens a window (CI: under xvfb-run). Headless Firefox on a Linux runner has no WebGL at all;
  // headed under Xvfb it draws with Mesa's software GL.
  const browser = await within(STEP_MS * 2, 'Starting the browser', pw[chromiumFamily ? 'chromium' : browserName].launch({
    headless: process.env.SMOKE_HEADED !== '1',
    channel: browserName === 'chrome' ? 'chrome' : undefined,
    executablePath: browserName === 'brave' ? brave : process.env.SMOKE_EXECUTABLE || undefined,
    args: chromiumFamily ? ['--mute-audio', '--no-sandbox', '--enable-unsafe-swiftshader', ...(software ? ['--use-angle=swiftshader'] : [])] : [],
    // (Firefox turns WebGL off on a GPU it does not know, which is every CI runner; a visitor's Firefox has it on)
    firefoxUserPrefs: browserName === 'firefox' ? { 'webgl.force-enabled': true, 'webgl.disabled': false } : undefined,
  }));
  log(n, `browser started (${browser.version()})`);
  const viewport = { width: viewWidth, height: viewHeight };
  if (n === 1 && loadsBehindMenu(url.href)) await untouched(report, browser, viewport);
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  // A browser that stops by itself says only "has been closed" at the next question. Say which part stopped,
  // and how much memory the machine had left.
  let closing = false;
  const died = (what) => {
    if (closing || report.died) return;
    report.died = `${what} stopped by itself; the machine had ${Math.round(os.freemem() / 1e6)} MB of ${Math.round(os.totalmem() / 1e6)} MB memory free just after`;
    log(n, report.died);
  };
  browser.on('disconnected', () => died('The browser'));
  page.on('crash', () => died('The page'));
  // (a file the site refused for a moment and the game then got on a later try is a warning)
  const files = report.files = createFailedFiles();
  page.on('pageerror', (error) => report.errors.push('page error: ' + error.message));
  page.on('console', (message) => { if (message.type() === 'error' && message.text().startsWith('[waterfront]')) report.errors.push(message.text().slice(0, 600)); });
  // (warnings are not failures, but say why a step is slow, e.g. "The rest of the city could not load")
  page.on('console', (message) => { if (message.type() === 'warning' || message.type() === 'warn') log(n, 'page warning: ' + message.text().slice(0, 300)); });
  page.on('requestfailed', (request) => {
    const failure = request.failure()?.errorText ?? 'failed';
    const address = new URL(request.url());
    if (address.origin !== url.origin || /ERR_ABORTED|cancelled|NS_BINDING_ABORTED/i.test(failure)) return;
    const final = files.lost(failure, address.pathname);
    if (final) report.errors.push(final);
  });
  page.on('response', (response) => {
    const address = new URL(response.url());
    const failure = address.origin === url.origin && files.see(response.status(), address.pathname);
    if (failure) report.errors.push(failure);
  });
  // (requests without an answer or an error yet: they are in no list of missing files, issue 897)
  const open = new Map();
  page.on('request', (request) => open.set(request, Date.now()));
  for (const end of ['requestfinished', 'requestfailed']) page.on(end, (request) => open.delete(request));
  try {
    const response = await page.goto(url.href, { waitUntil: 'domcontentloaded', timeout: 90000 });
    assert.equal(response?.status(), 200, 'The page did not load');
    log(n, 'page loaded');
    return await play(report, () => page.evaluate(STATE), () => page.evaluate(DRIVE), () => page.locator('#early-race').click());
  } catch (error) {
    await sleep(1000); // (the news that the browser stopped can come after the failed question)
    log(n, 'open requests: ' + (openRequests(open, Date.now()).join(', ') || 'none'));
    log(n, 'the start: ' + await within(10000, 'The page', page.evaluate(START)).then(JSON.stringify, (e) => e.message.slice(0, 200)));
    throw error;
  } finally {
    closing = true;
    await within(20000, 'The screenshot', page.screenshot({ path: path.join(out, `smoke-${browserName}-${n}.png`), timeout: 15000 })).catch(() => {});
    await within(30000, 'Closing the browser', browser.close()).catch((error) => log(n, error.message));
  }
}

async function safari(report) {
  if (process.platform !== 'darwin') throw Error('Safari runs on macOS only.');
  const port = 4726;
  const driver = spawn('safaridriver', ['-p', String(port)], { stdio: 'inherit' });
  const wd = async (method, route, body) => {
    const r = await fetch(`http://127.0.0.1:${port}${route}`, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw Error(`${method} ${route}: ${r.status} ${JSON.stringify(j).slice(0, 300)}`);
    return j.value;
  };
  let session = null;
  try {
    for (let i = 0; ; i++) { try { await wd('GET', '/status'); break; } catch (e) { if (i > 40) throw e; await sleep(250); } }
    session = (await wd('POST', '/session', { capabilities: { alwaysMatch: { browserName: 'safari' } } })).sessionId;
    await wd('POST', `/session/${session}/window/rect`, { width: 1280, height: 860 }).catch(() => {});
    await wd('POST', `/session/${session}/url`, { url: url.href });
    const run = (js) => wd('POST', `/session/${session}/execute/sync`, { script: `return ${js};`, args: [] });
    return await play(report, () => run(STATE), () => run(DRIVE), () => run(PLAY));
  } finally {
    if (session) {
      const png = await wd('GET', `/session/${session}/screenshot`).catch(() => null);
      if (png) await fs.writeFile(path.join(out, 'smoke-safari.png'), Buffer.from(png, 'base64'));
      await wd('DELETE', `/session/${session}`).catch(() => {});
    }
    driver.kill();
  }
}

const REST = 'The rest of the city after the start area';
async function play(report, read, drive, online) {
  const menu = await until(report, read, (s) => s?.online || (s?.mode === 'intro' && s.driveReady), MENU_MS, 'The start menu');
  const behind = loadsBehindMenu(url.href);
  assert.equal(menuFault(menu, behind), null);
  report.menuSeconds = menu.elapsedMs / 1000;
  report.revision = menu.revision;
  log(report.player, `start menu in ${report.menuSeconds} s; ${menu.online ? 'choosing Play Online' : 'taking the wheel'}`);
  if (menu.online) await within(STEP_MS, 'Choosing Play Online', online());
  else await within(STEP_MS, 'Pressing Take the wheel', drive());
  let photo = null; // [first, last] time the loading photo was seen, ms
  const driving = await until(report, read, (s) => {
    if (s?.photo?.on) photo = [photo?.[0] ?? s.elapsedMs, s.elapsedMs];
    return s?.mode === 'driver';
  }, menu.online ? MENU_MS : DRIVE_MS, 'Taking the wheel');
  report.driverSeconds = driving.elapsedMs / 1000;
  if (menu.online && menu.photo) {
    // (a city that was complete behind the menu before the press needs no photo)
    assert.ok(photo || menu.photo.shown, 'The loading photo did not show while the game loaded');
    report.photoSeconds = photo?.map((ms) => ms / 1000) ?? null;
    log(report.player, `${photo ? `the loading photo stood from ${report.photoSeconds[0]} to at least ${report.photoSeconds[1]} s` : 'the city was complete before the press'}, driving at ${report.driverSeconds} s`);
  }
  const watchEnd = Date.now() + WATCH_MS;
  await until(report, read, () => Date.now() >= watchEnd, WATCH_MS + 30000, 'Driving for a few seconds');
  // The start shows the Ferry Building area first: the visit passes only when the rest of the city
  // has been taken into the running game (a failed upgrade retries, and would otherwise pass unseen).
  report.restTiming = {};
  // One existing deadline for both conditions. Preserve the first settlement time separately.
  const whole = await until(report, read, (s) => {
    if (s?.restPending === false && report.restSeconds == null) {
      report.restSeconds = s.elapsedMs / 1000;
      if (s.photo && !s.photo.gone) log(report.player, 'Poster at settlement ' + JSON.stringify(s.photo));
    }
    return visibleCity(s, Boolean(menu.photo || photo));
  }, REST_MS, REST, restTiming(report.restTiming));
  report.visibleCitySeconds = whole.elapsedMs / 1000;
  if (report.files?.waiting()) await until(report, read, () => !report.files.waiting(), GRACE_MS + 15000, 'A later try for a refused file');
  if (whole.photo) assert.ok(whole.photo.gone, 'The loading photo is still there over the game');
  report.ok = true;
}

async function visit(n) {
  const report = { player: n, errors: [] };
  reports.push(report);
  const memory = browserName === 'webkit' && process.platform === 'linux' ? watchMemory() : null;
  try {
    if (browserName === 'safari') await safari(report);
    else await playwright(report, n);
    if (report.files?.recovered.length) console.log(`::warning title=${browserName}: the site refused a file, and a later try got it::${report.files.recovered.join(', ')}`);
    console.log(`OK ${browserName} visitor ${n}: menu in ${report.menuSeconds} s, revision ${report.revision}`);
  } catch (error) {
    report.ok = false;
    report.failure = error.message;
    console.error(`FAILED ${browserName} visitor ${n}: ${error.message}`);
    if (report.errors.length) console.error(report.errors.join('\n'));
    report.peakMB = memory?.stop() ?? null;
    report.onlyLate = onlyLate({ browser: browserName, late: error.late === REST, waitedMs: error.waitedMs, state: report.state, errors: report.errors, missing: report.files?.failed(), peakMB: report.peakMB });
    if (report.slowOrStuck) console.error(`::error title=${browserName}: the page stopped answering::${report.slowOrStuck}`);
    if (report.onlyLate) {
      console.error(`::error title=${browserName}: only the wait for the rest of the city::${report.onlyLate}`);
      if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${report.onlyLate}\n\n`);
    }
  } finally {
    if (memory) log(n, `highest memory of the page ${report.peakMB = memory.stop()} MB`);
    if (report.restTiming) log(n, 'Rest timing ' + JSON.stringify(report.restTiming));
  }
}
// The whole check gives up before the job's own time limit, so the report and screenshots still get saved.
const TOTAL_MS = Number(process.env.SMOKE_TOTAL_MS ?? 18 * 60000);
setTimeout(async () => {
  process.exitCode = 1;
  console.error(`FAILED ${browserName}: the check did not finish within ${Math.round(TOTAL_MS / 60000)} min`);
  for (const r of reports) if (r.ok === undefined) { r.ok = false; r.failure = `still running at ${Math.round(TOTAL_MS / 60000)} min (last state ${JSON.stringify(r.state ?? null)})`; console.error(`  visitor ${r.player}: ${r.failure}`); }
  await save().catch(() => {});
  process.exit(1);
}, TOTAL_MS).unref();
// The commit the site serves now (null when the site has no release.json, as a local build may).
const liveRevision = () => fetch(new URL(`release.json?smoke=${Date.now()}`, url), { signal: AbortSignal.timeout(20000) })
  .then((r) => (r.ok ? r.json() : null)).then((j) => j?.revision ?? null).catch(() => null);
// (the second visitor arrives a few seconds after the first, as a friend joining would)
const visitAll = () => Promise.all(Array.from({ length: players }, (_, i) => sleep(i * 5000).then(() => visit(i + 1))));
try {
  const before = await liveRevision();
  await visitAll();
  // A release that goes live during a visit removes the old build's files, so the open page gets 404s for the
  // parts it has not loaded yet (2026-12-24: 11 of them, 76 s after a release). That is a real fault for a
  // player with the page open, so it is a warning on the run page; but it says nothing about the new build.
  // Visit the new build once: that result decides.
  if (reports.some((r) => !r.ok)) {
    const after = await liveRevision();
    if (before && after && before !== after) {
      const missing = [...new Set(reports.flatMap((r) => r.errors).filter((e) => e.startsWith('404 ')))];
      console.log(`::warning title=A release went live during the ${browserName} visit::${before.slice(0, 8)} was replaced by ${after.slice(0, 8)}. A player with the page open got ${missing.length} missing files. Visiting the new build once more.`);
      firstTry = reports.splice(0);
      await visitAll();
    }
  }
  if (reports.some((r) => !r.ok)) process.exitCode = 1;
} finally {
  await save();
}
// The result is known here. A browser that would not close keeps this process open: without this exit, a
// check that passed would wait for TOTAL_MS and then report a failure.
process.exit();
