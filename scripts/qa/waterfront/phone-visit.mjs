#!/usr/bin/env node
// A phone's visit to the small race at race/ (waterfront/build.mjs --small-race):
//   node scripts/qa/waterfront/phone-visit.mjs <site url> <out dir> [chromium|chrome|webkit] [--starts N]
// --starts N: N visits one after another, each only until the car drives, for a fault that comes once in fifty starts. It goes on after
// a bad one, says for each what the page was doing, and fails at the end when one was bad.
// It opens race/ as an iPhone held sideways, taps Race, holds Gas and drives, and fails on anything that a visitor would notice: no loading
// picture, the failure screen, a page error, a missing file, a car that does not move, a race without a song. The race is a test
// page for now: search engines must be told to leave it out, and the site's bare address must keep a phone in the city.
// (Firefox cannot pretend to be a phone.)
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const STATE = String.raw`(() => {
  const body = document.body, cover = document.getElementById('cover');
  return { path: location.pathname, screen: body?.dataset.screen ?? null, city: Boolean(document.getElementById('world')), elapsedMs: Math.round(performance.now()),
    picture: Boolean(cover?.complete && cover.naturalWidth && getComputedStyle(cover).opacity === '1'),
    bar: Number(/scaleX\(([\d.]+)/.exec(document.getElementById('bar')?.style.transform ?? '')?.[1] ?? 0),
    count: document.getElementById('count')?.textContent ?? '', broke: window.__broke ?? [], waits: Boolean(body?.classList.contains('waits')), mph: Number(document.getElementById('speed')?.textContent ?? 0) };
})()`;

/** Runs before the page's own code and remembers its players, what broke off in one, how many frames the browser asked for, and when the page was hidden. */
const LISTEN = () => {
  const { play } = HTMLMediaElement.prototype, seen = window.__seen = { frames: 0, last: 0, hidden: [] };
  window.__players = new Set(); window.__broke = [];
  const frame = () => { seen.frames++; seen.last = performance.now(); requestAnimationFrame(frame); }; requestAnimationFrame(frame);
  document.addEventListener('visibilitychange', () => seen.hidden.push(`${document.visibilityState} ${(performance.now() / 1000).toFixed(1)} s`));
  HTMLMediaElement.prototype.play = function () {
    if (!window.__players.has(this)) this.addEventListener('error', () => window.__broke.push(`${this.error?.message || this.error?.code} (${(performance.now() / 1000).toFixed(1)} s)`));
    window.__players.add(this); return play.call(this);
  };
};
/** How far the player that plays now has come, seconds. */
const SONG = () => Math.max(0, ...[...window.__players].map((it) => (it.paused ? 0 : it.currentTime)));
/** What the players say about themselves, for the report of a song that stands still. */
const PLAYERS = () => JSON.stringify([...window.__players].map((it) => ({ at: +it.currentTime.toFixed(2), paused: it.paused, ready: it.readyState, network: it.networkState, held: it.buffered.length ? +it.buffered.end(it.buffered.length - 1).toFixed(1) : 0, error: it.error?.message ?? null })));

/**
 * What a page that stands still says about itself: does the browser still ask for frames (it stopped now and then on Linux), is the
 * page hidden or in its pause, which files are still on their way, and the last lines of the game's own record (trace.js).
 */
const WHY = String.raw`(async () => {
  const seen = window.__seen, before = seen.frames, now = performance.now(), quiet = Math.round(now - seen.last);
  await new Promise((done) => setTimeout(done, 2000));
  let lines = null; try { lines = JSON.parse(localStorage.getItem('fogcity.phone.trace')).slice(-3); } catch { /* no record */ }
  return JSON.stringify({ framesInTwoSeconds: seen.frames - before, lastFrameMsAgo: quiet, pause: document.body.classList.contains('held'), visibility: document.visibilityState, was: seen.hidden, focus: document.hasFocus(),
    rest: window.__ahead ? { part: window.__ahead.later(), unread: window.__ahead.names().map((it) => it.split('/').pop()) } : null, lines });
})()`;

/** The middle of Gas, or null where the car gives gas by itself (a visit to the live site may still find the version before the pedals). */
const GAS = () => { const it = document.querySelector('#hands circle[data-pedal="gas"]')?.getBoundingClientRect(); return it?.width ? { x: it.x + it.width / 2, y: it.y + it.height / 2 } : null; };

/** An answer of the page within a minute. (A page whose process hangs never gives one, and the visit would wait until the job ends.) */
class NoAnswer extends Error {}
async function answer(asked, ms = 60000) {
  let timer = 0; const late = new Promise((_, no) => { timer = setTimeout(() => no(new NoAnswer(`The page gave no answer for ${ms / 1000} s: its process hangs`)), ms); });
  try { return await Promise.race([asked, late]); } finally { clearTimeout(timer); }
}

/** devices: Playwright's. Returns { titleSeconds, raceSeconds, songSeconds, revision }; throws with the reason. */
export async function phoneVisit({ site, browser, devices, shot = null, log = () => {}, startMs = 120000, raceMs = 180000, startOnly = false }) {
  const url = new URL(site), race = new URL('race/', url), errors = [], phone = await browser.newContext({ ...devices['iPhone 15 landscape'], deviceScaleFactor: 1 }), page = await phone.newPage();
  page.on('pageerror', (error) => errors.push('page error: ' + error.message));
  // three.js only writes a shader fault to the console and then leaves the thing out: a street without houses is no page error.
  page.on('console', (m) => { if (/Shader Error/i.test(m.text())) errors.push('shader fault: ' + m.text().replace(/\s+/g, ' ').slice(0, 400)); });
  page.on('response', (r) => { if (new URL(r.url()).origin === url.origin && r.status() >= 400) errors.push(`${r.status()} ${new URL(r.url()).pathname}`); });
  page.on('requestfailed', (r) => { const why = r.failure()?.errorText ?? 'failed'; if (new URL(r.url()).origin === url.origin && !/ERR_ABORTED|cancelled/i.test(why)) errors.push(`${why} ${r.url()}`); });
  await page.addInitScript(LISTEN);
  const read = (at = page) => answer(at.evaluate(STATE)).catch((error) => { if (error instanceof NoAnswer) throw error; return null; }); // (null while the page goes on to another one)
  async function until(what, ms, done, look = () => {}) {
    let state = null;
    for (const end = Date.now() + ms; Date.now() < end; await new Promise((next) => setTimeout(next, 250))) {
      state = await read(); if (!state) continue;
      look(state);
      assert.deepEqual(errors, [], 'Errors on the page');
      assert.deepEqual(state.broke, [], 'The song broke off');
      assert.notEqual(state.screen, 'fail', 'The small race showed its failure screen');
      if (done(state)) return state;
    }
    const why = await answer(page.evaluate(WHY), 10000).catch((error) => error.message);
    if (shot) await page.screenshot({ path: shot, timeout: 15000 }).catch(() => {}); // (as it stands)
    throw Error(`${what}: not within ${Math.round(ms / 1000)} s (${JSON.stringify(state)}) ${why}`);
  }
  try {
    await page.goto(race.href, { waitUntil: 'commit', timeout: 90000 });
    const bars = []; let picture = false;
    const title = await until('The title of the small race', startMs, (s) => s.screen === 'title', (s) => { if (s.screen === 'load') { picture ||= s.picture; bars.push(s.bar); } });
    assert.ok(picture, 'No loading picture while the small race loads');
    assert.ok(bars.every((it, i) => !i || it >= bars[i - 1]) && bars.at(-1) > 0, `The loading bar did not grow: ${bars.join(' ')}`);
    log(`title after ${title.elapsedMs / 1000} s; taps Race`);
    await page.locator('#go').tap();
    await until('The start line', raceMs, (s) => s.screen === 'race');
    const gas = await answer(page.evaluate(GAS)); if (gas) { await page.mouse.move(gas.x, gas.y); await page.mouse.down(); } // (a thumb that stays there; tap() lifts it at once)
    const drives = await until('The race', raceMs, (s) => s.screen === 'race' && s.mph >= 20);
    log(`drives at ${drives.mph} mph after ${drives.elapsedMs / 1000} s`);
    if (startOnly) return { titleSeconds: title.elapsedMs / 1000, raceSeconds: drives.elapsedMs / 1000 };
    const from = await answer(page.evaluate(SONG)); let at = from;
    for (let i = 0; i < 60 && !(at > from + .5); i++) { await new Promise((next) => setTimeout(next, 250)); at = await answer(page.evaluate(SONG)); }
    if (!(at > from + .5)) throw Error(`No song plays in the race: ${await answer(page.evaluate(PLAYERS))}`);
    if (shot) await page.screenshot({ path: shot });
    const [revision, robots] = await page.evaluate(() => ['fogcity-revision', 'robots'].map((name) => document.querySelector(`meta[name="${name}"]`)?.content ?? null));
    assert.equal(robots, 'noindex', 'Search engines must leave the test page out');
    await page.close();

    const city = await phone.newPage();
    await city.goto(url.href, { waitUntil: 'commit', timeout: 90000 });
    let state = null; for (let i = 0; i < 60 && !state?.city; i++) { await new Promise((next) => setTimeout(next, 250)); state = await read(city); }
    assert.ok(state?.city && state.path === url.pathname, `The bare address must open the city on a phone: ${JSON.stringify(state)}`);
    return { titleSeconds: title.elapsedMs / 1000, raceSeconds: drives.elapsedMs / 1000, songSeconds: +at.toFixed(1), revision };
  } finally {
    if (shot && !page.isClosed()) await page.screenshot({ path: shot, timeout: 15000 }).catch(() => {});
    await phone.close().catch(() => {});
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { positionals: [site, out, name = 'chromium'], values } = parseArgs({ allowPositionals: true, options: { starts: { type: 'string' } } }), starts = Number(values.starts ?? 0);
  if (!site || !out || !(starts >= 0)) { console.error('usage: phone-visit.mjs <site url> <out dir> [chromium|chrome|webkit] [--starts N]'); process.exit(2); }
  await fs.mkdir(out, { recursive: true });
  const pw = await import('@playwright/test'), webkit = name === 'webkit', open = () => pw[webkit ? 'webkit' : 'chromium'].launch({
    headless: process.env.SMOKE_HEADED !== '1', channel: name === 'chrome' ? 'chrome' : undefined, executablePath: process.env.SMOKE_EXECUTABLE || undefined,
    args: webkit ? [] : ['--mute-audio', '--no-sandbox', '--enable-unsafe-swiftshader', ...(process.env.WATERFRONT_PROFILE === 'ci-swiftshader' ? ['--use-angle=swiftshader'] : [])],
  });
  for (let i = 1; i <= Math.max(1, starts); i++) {
    const browser = await open(), shot = path.join(out, `phone-${name}${starts ? `-${i}` : ''}.png`);
    try { console.log(starts ? `OK ${i}` : 'OK', JSON.stringify(await phoneVisit({ site, browser, devices: pw.devices, shot, log: starts ? undefined : console.log, startOnly: starts > 0, ...(starts ? { raceMs: 75000 } : {}) }))); if (starts) await fs.rm(shot, { force: true }); }
    catch (error) { console.error(`FAILED${starts ? ` ${i}` : ''}: ${error.message}`); process.exitCode = 1; }
    finally { await browser.close(); }
  }
}
