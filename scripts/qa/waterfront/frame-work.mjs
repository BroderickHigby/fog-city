#!/usr/bin/env node
// What a frame costs, on a change and on main (issue 525).
//
// GitHub's machines have no graphics chip, so a frame rate measured there says nothing. This counts the work instead:
// draw calls, triangles, shader programs, texture memory and script time a frame, at fixed places of the drive, on both
// builds, on the same machine. It fails when one of them grew by more than 5 percent, when a program is compiled after a
// place has settled, or when the page reports an error that main does not have.
//
// The one way past a grown count is a reason in the pull request's text, under "## Slower on purpose".
//
//   node scripts/qa/waterfront/frame-work.mjs --main <built site> --change <built site> [--body text.md] [--json out.json]
//   node scripts/qa/waterfront/frame-work.mjs --drawn <commit> [--body text.md]   (has anything drawn changed since then?)
import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { names, reasonsUnder } from '../../../.github/scripts/reasons.mjs';

export const HEADING = 'Slower on purpose';
export const LIMIT = 0.05;
/** The frame rate itself comes from a Mac: this heading, with the numbers before and after. */
export const MAC_HEADING = 'Frame rate on the Mac';
export const showsMac = (body) => (reasonsUnder(MAC_HEADING, body).join(' ').match(/\d+(\.\d+)?/g) ?? []).length >= 2;

/** Where the car stands: x and z in meters, and the heading. Day places of the ten-minute drive, and three away from it. */
export const PLACES = [
  { id: 'Ferry Building', x: -98, z: -40, heading: 5.6 },
  { id: 'Pier 39', x: -1420, z: -1370, heading: 4.9 },
  { id: 'Marina Boulevard', x: -3900, z: -1190, heading: 4.6 },
  { id: 'Market Street', x: -900, z: 700, heading: 0.8 },
  { id: 'Golden Gate Park', x: -5857, z: 2640, heading: 4.6 },
  { id: 'Race start', course: 'Ferry Building to Marina Boulevard' },
];
const FRAMES = 60;

const middle = (list) => { const a = [...list].sort((x, y) => x - y); return a.length % 2 ? a[a.length >> 1] : (a[a.length / 2 - 1] + a[a.length / 2]) / 2; };
/** The quick quarter of the frames: what else the machine does makes a frame slower, never faster. */
const quick = (list) => { const a = [...list].sort((x, y) => x - y); return middle(a.slice(0, Math.max(1, a.length >> 2))); };

export const COUNTS = [
  { key: 'draws', name: 'draw calls', show: (n) => Math.round(n).toLocaleString('en-US') },
  { key: 'triangles', name: 'triangles', show: (n) => Math.round(n).toLocaleString('en-US') },
  { key: 'programs', name: 'shader programs', show: (n) => Math.round(n).toLocaleString('en-US') },
  { key: 'textureMB', name: 'texture memory', show: (n) => `${Math.round(n)} MB` },
  { key: 'ms', name: 'script time', show: (n) => `${n.toFixed(1)} ms` },
];

/** Opens one built site and measures every place; returns { places: { id: counts }, late: [...], errors: [...] }. */
export async function measure(browser, base, { places = PLACES, log = () => {} } = {}) {
  const page = await browser.newPage({ viewport: { width: 640, height: 400 } });
  const result = { places: {}, late: [], errors: [] };
  page.on('pageerror', (e) => result.errors.push(e.message.split('\n')[0]));
  const here = (name) => fileURLToPath(new URL(name, import.meta.url));
  await page.addInitScript({ path: here('clock-hold.js') });
  await page.addInitScript({ path: here('frame-work.page.js') });
  try {
    await page.goto(`${base}?perf=1&view=ferry&holdClock=1&weather=clear&time=15:00`);
    await page.waitForFunction(() => window.__waterfront?.info().mode === 'intro' && !document.getElementById('drive').disabled, null, { timeout: 240_000 });
    // The game's own clock stands still from here on, and moves only when play() says so: people and traffic then stand
    // at the same spots on both builds, however long a place takes to load.
    await page.evaluate(() => { window.__waterfront.film({ clock: true }); document.getElementById('drive').click(); });
    await page.waitForFunction(() => window.__waterfront.info().mode === 'driver', null, { timeout: 120_000 });
    // (The street around the start is complete before the car leaves it. Else the shops behind the car are drawn once on one build
    // and never on the other, whichever came a moment sooner, and their fifteen programs count as grown at every place.)
    await settle(page);
    for (const place of places) {
      const from = Date.now();
      await go(page, place);
      // (twice: when the game runs on, the first look at new things still makes a program or two, such as a race's countdown)
      await settle(page);
      await play(page, 30);
      const settled = await settle(page);
      const got = await sample(page);
      got.settled = settled;
      result.places[place.id] = got;
      result.late.push(...got.late.map((name) => `${place.id}: ${name}`));
      log(`${place.id.padEnd(18)} ${COUNTS.map((c) => c.show(got[c.key]).padStart(10)).join(' ')}  ${((Date.now() - from) / 1000).toFixed(0)} s${settled ? '' : ' (not settled)'}`);
    }
  } finally { await page.close().catch(() => {}); }
  return result;
}

/** Lets the game run for `frames` frames of a 60th of a second. */
const play = (page, frames) => page.evaluate((n) => new Promise((done) => {
  const next = () => { if (n-- <= 0) return done(); window.__waterfront.tick(1 / 60); requestAnimationFrame(next); };
  next();
}), frames);

async function go(page, place) {
  // (what the game draws by lot, such as the cars of a race's field, comes out the same on both builds)
  await page.evaluate(() => { let s = 614239; Math.random = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296); });
  if (!place.course) {
    if (!await page.evaluate((p) => window.__waterfront.placeCar(p.x, p.z, p.heading), place)) throw Error(`${place.id}: the car cannot stand at ${place.x}, ${place.z}`);
    return play(page, 120);
  }
  // (step by step in the page, so that the race starts at the same moment of the game's clock on both builds, on the grid:
  // the field stands around the player and the lights have not gone out yet)
  await page.evaluate(() => window.__waterfront.raceTest({ autopilot: { race: true, seed: 'field:2' } })); // (the same cars in the same rows)
  const started = await page.evaluate((name) => new Promise((done) => {
    let left = 1200, picked = false;
    const next = () => {
      if (picked && window.__waterfront.info().race.phase === 'grid') return done(true);
      if (left-- <= 0) return done(false);
      const start = document.getElementById('race-start');
      if (!picked && !start.hidden && !start.disabled) {
        start.click();
        const row = [...document.querySelectorAll('#race-courses button')].find((b) => b.textContent.includes(name));
        row?.click();
        picked = Boolean(row);
      }
      window.__waterfront.tick(1 / 60);
      requestAnimationFrame(next);
    };
    next();
  }), place.course);
  if (!started) throw Error(`${place.id}: the race did not start`);
  return play(page, 30);
}

/** Until the city stands and nothing has been compiled or uploaded for 40 frames. */
async function settle(page, { quiet = 40, timeout = 90_000 } = {}) {
  return page.waitForFunction((quiet) => {
    const w = window.__frameWork, info = window.__waterfront.info(), frame = window.__clockHold.frames;
    let busy = null; try { busy = window.__airPerf.info().busy; } catch { /* an older build */ }
    const now = `${w.programs}:${w.textureBytes}:${info.cityLoad.drawn.length}`;
    if (busy || !info.cityLoad.settled || w.seen !== now) { w.seen = now; w.since = frame; return false; }
    return frame - w.since >= quiet;
  }, quiet, { timeout, polling: 200 }).then(() => true, () => false);
}

async function sample(page) {
  await page.evaluate(() => { window.__frameWork.late = []; window.__frameWork.start(); });
  await play(page, FRAMES);
  const { frames, late, programs, textureBytes } = await page.evaluate(() => { const w = window.__frameWork; w.stop(); return { frames: w.frames, late: w.late, programs: w.programs, textureBytes: w.textureBytes }; });
  return { draws: middle(frames.map((f) => f.draws)), triangles: middle(frames.map((f) => f.triangles)), ms: quick(frames.map((f) => f.ms)), programs, textureMB: textureBytes / 1e6, late };
}

const rise = (from, to) => (to - from) / Math.max(from, 1e-9);

/** What grew too much, what was compiled in play and which errors are new. */
export function compare(main, change) {
  const found = [];
  const grown = (place, count, from, to) => {
    if (rise(from, to) > LIMIT) found.push({ kind: 'grown', place, count: count.name, text: `${count.name}: ${count.show(from)} on main, ${count.show(to)} here (+${(100 * rise(from, to)).toFixed(1)} %)` });
  };
  const ids = Object.keys(main.places).filter((id) => change.places[id]);
  for (const id of ids) for (const count of COUNTS) if (count.key !== 'ms') grown(id, count, main.places[id][count.key], change.places[id][count.key]);
  // One place's script time differs by a tenth between two runs of the same build; all places together by a few percent.
  const time = COUNTS.find((c) => c.key === 'ms'), sum = (run) => ids.reduce((n, id) => n + run.places[id].ms, 0) / ids.length;
  if (ids.length) grown('all places', time, sum(main), sum(change));
  const rest = [...main.late];
  for (const late of change.late) {
    const i = rest.indexOf(late);
    if (i >= 0) rest.splice(i, 1);
    else found.push({ kind: 'compiled in play', place: late.split(': ')[0], count: 'shader programs', text: `a shader program is compiled after the place has settled: ${late.split(': ').slice(1).join(': ')}` });
  }
  for (const error of new Set(change.errors)) if (!main.errors.includes(error)) found.push({ kind: 'page error', place: 'the page', count: 'page error', text: error });
  return found;
}

/** Findings that a second measurement shows again: people and streaming can still move a count once. */
export const both = (first, second) => first.filter((a) => second.some((b) => a.kind === b.kind && a.place === b.place && (a.kind === 'grown' ? a.count === b.count : a.text === b.text)));

/** A grown count may pass with a reason that names it; an error or a compile in play may not. */
export const uncovered = (found, reasons) => found.filter((f) => f.kind !== 'grown' || !reasons.some((r) => names(r, f.count)));

/** Files that a player's frame can depend on. Tests and texts are no part of the picture. */
export const drawn = (path) => /^(waterfront|public|src|content)\//.test(path) && !/\.(spec-node\.mjs|md)$/.test(path)
  || /^(package\.json|pnpm-lock\.yaml|scripts\/build-waterfront\.mjs|scripts\/qa\/waterfront\/frame-work(\.page\.js|\.mjs))$/.test(path);

/** The table for the reader: every place, main and the change. */
export function table(main, change) {
  const lines = [`| Place | ${COUNTS.map((c) => c.name).join(' | ')} |`, `|---|${COUNTS.map(() => '---').join('|')}|`];
  for (const id of Object.keys(change.places)) {
    lines.push(`| ${id} | ${COUNTS.map((c) => {
      const from = main.places[id]?.[c.key], to = change.places[id][c.key];
      return from === undefined ? c.show(to) : `${c.show(from)} → ${c.show(to)} (${rise(from, to) >= 0 ? '+' : ''}${(100 * rise(from, to)).toFixed(1)} %)`;
    }).join(' | ')} |`);
  }
  return lines.join('\n');
}

async function main(argv) {
  const option = (name) => { const i = argv.indexOf(name); return i < 0 ? undefined : argv[i + 1]; };
  const say = (text) => { console.log(text); if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${text}\n`); };
  const body = option('--body') ? readFileSync(option('--body'), 'utf8') : '';
  if (option('--drawn')) {
    const changed = execFileSync('git', ['diff', '--name-only', option('--drawn'), 'HEAD'], { encoding: 'utf8' }).split('\n').some(drawn);
    console.log(changed ? 'something drawn has changed' : 'nothing drawn has changed');
    return 0;
  }
  const { chromium } = await import('@playwright/test');
  const { serveDir } = await import('../../serve-waterfront.mjs');
  const local = '/opt/pw-browsers/chromium';
  const sides = {};
  for (const [i, side] of ['main', 'change'].entries()) {
    if (!option(`--${side}`)) throw Error(`give --${side} <a built site>`);
    await serveDir(option(`--${side}`), 5161 + i, { gzip: false });
    sides[side] = `http://127.0.0.1:${5161 + i}/`;
  }
  const run = async (side) => {
    // (a browser of its own for each side: neither finds the other's shader programs or memory)
    const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH ?? (existsSync(local) ? local : undefined),
      args: ['--mute-audio', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
    console.log(`${side}: ${COUNTS.map((c) => c.name).join(', ')}`);
    try { return await measure(browser, sides[side], { log: (l) => console.log(`  ${l}`) }); } finally { await browser.close().catch(() => {}); }
  };
  const was = await run('main'), is = await run('change');
  let found = compare(was, is);
  if (found.length) {
    console.log(`${found.length} to look at, so both are measured once more:\n${found.map((f) => `  ${f.place}: ${f.text}`).join('\n')}`);
    const again = await run('change');
    found = both(found, compare(await run('main'), again));
  }
  if (option('--json')) writeFileSync(option('--json'), JSON.stringify({ main: was, change: is, found }, null, 1));
  const reasons = reasonsUnder(HEADING, body);
  const open = uncovered(found, reasons), passed = found.filter((f) => !open.includes(f));
  say(`## The work of a frame, main and this change\n\n${table(was, is)}\n`);
  for (const f of open) { say(`- STOPPED, ${f.place}: ${f.text}`); if (process.env.GITHUB_ACTIONS) console.log(`::error title=The work of a frame::${f.place}: ${f.text}`); }
  for (const f of passed) say(`- with a written reason, ${f.place}: ${f.text}`);
  if (passed.length) say(`\nThe reason given:\n${reasons.map((r) => `> ${r}`).join('\n')}`);
  if (open.some((f) => f.kind === 'grown')) say(`\nMake it cheaper. If the cost is meant, write in the pull request's text, under "## ${HEADING}", one line for each count with its name (${COUNTS.map((c) => c.name).join(', ')}) and the reason. Then start this job again.`);
  if (!found.length) say('Nothing costs more than 5 percent more than on main.');
  if (!showsMac(body)) {
    const text = `The pull request's text does not show the frame rate yet: write the numbers of a Mac, before and after, under "## ${MAC_HEADING}".`;
    say(`\n${text}`);
    if (process.env.GITHUB_ACTIONS) console.log(`::warning title=The work of a frame::${text}`);
  }
  return open.length ? 1 : 0;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv.slice(2)).then((code) => process.exit(code), (e) => { console.error(e); process.exit(2); });
