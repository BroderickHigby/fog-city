// Writes waterfront/load-time/programs.json: which graphics programs each opening race draws (load-time/program-list.mjs says what for).
//
//   node scripts/qa/waterfront/program-list.mjs <built site> [--starts ferry,market-low] [--ride 40] [--jobs 2] [--into-site]
//
// It plays each start of the built game as a visitor on a fast Mac does, and once more as one on a laptop at the lowest picture
// level (<start>-low: its programs are others), lets the race's test driver go for `ride` seconds, and
// notes every program that is drawn, with the state of the chip (program-list.page.js). The next build takes the file along.
// About a minute and a half for each start, and 4 GB of memory for each of the --jobs. Without --starts all of them are played. With it, the others stay in the file as they are.
// --into-site: also puts the lists into this site, for a test without a new build.
//
// When: after a change of many shaders. A program whose text the list does not have is made when the scene asks for it, as if
// there were no list. window.__airPerf.info().shaderGate.made says how many were on it (met) and how many were not (other).
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { AT_LOW, PROGRAMS_PLACE, joinStarts, listOf, playsOf, writeLists } from '../../../waterfront/load-time/program-files.mjs';
import { DRAWN_STARTS, FERRY_START } from '../../../waterfront/sticky/opening-starts.mjs';
import { slowClock } from './slow-clock.mjs';

const HOME = fileURLToPath(new URL('../../../waterfront/load-time/programs.json', import.meta.url));
/** A chip whose player gets the full quality (waterfront/load-time/quality.js), and one that gets the lowest: most laptops with Windows have such a one. */
const GPU = 'Apple M5 Max', LOW_GPU = 'ANGLE (Intel, Intel(R) UHD Graphics 620 (0x00005917) Direct3D11 vs_5_0 ps_5_0, D3D11)';
/** All plays, in the order in which the file has them. */
const STARTS = [FERRY_START, ...DRAWN_STARTS.filter((id) => id !== FERRY_START)], PLAYS = [...STARTS, ...STARTS.map((id) => id + AT_LOW)];
/** Until the photo goes, the page's clock runs so many times slower (slow-clock.mjs): on a fast computer a landmark's light version
 *  stands there first, and its programs belong to the list. This computer would have built the street after the full version came. */
const SLOW = 3.5;
/** The photo may stand this long (s), and the whole play takes so long at most. */
const PHOTO_S = 200, WHOLE_MS = 420000;

/** One start in an empty browser: what its page noted. */
async function play(browser, address, name, rideS) {
  const low = name.endsWith(AT_LOW), start = low ? name.slice(0, -AT_LOW.length) : name;
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } }), page = await context.newPage();
  await page.addInitScript(slowClock, SLOW);
  await page.addInitScript((to) => { window.__programsToScreen = to; }, low);
  await page.addInitScript({ path: fileURLToPath(new URL('program-list.page.js', import.meta.url)) });
  // (options in the address would switch the early start off: the game gets them from here. perf: the race's test driver, and opening: the race all the same;
  // airWatch: this slow computer must not lower the quality of the picture; madeBy: the photo waits for all of the first stretch)
  await page.addInitScript(({ gpu, start, photoS }) => {
    const { get, has } = URLSearchParams.prototype, said = { gpu, photoLimit: String(photoS), madeBy: String(photoS), programList: '0', airWatch: '0' };
    let pressed = false;
    addEventListener('click', (e) => { pressed ||= Boolean(e.target?.closest?.('#early-race')); }, true);
    URLSearchParams.prototype.get = function (key) { return key in said ? said[key] : key === 'readyHold' ? 'player' : (key === 'perf' || key === 'opening') && pressed ? '1' : get.call(this, key); };
    URLSearchParams.prototype.has = function (key) { return key in said || (key === 'perf' && pressed) || has.call(this, key); };
    // (a test browser opens at the Ferry Building by itself; the draw of a visitor never gives that one first: sticky/opening-starts.mjs)
    if (start) {
      localStorage.setItem('fog-city-starts.v1', JSON.stringify({ last: 'none', left: [start] }));
      Object.defineProperty(navigator, 'webdriver', { get: () => false });
    }
  }, { gpu: low ? LOW_GPU : GPU, start: start === FERRY_START ? null : start, photoS: PHOTO_S });
  await page.goto(address, { waitUntil: 'commit' });
  await page.locator('#early-race').click({ timeout: 120000 });
  await page.waitForFunction(() => document.body?.classList.contains('city-shown') && window.__waterfront, null, { timeout: WHOLE_MS });
  const shownAt = await page.evaluate(() => {
    const game = window.__waterfront;
    let last = null;
    window.__clockSpeed(1);
    game.raceTest({ autopilot: { race: true, seed: 'field:2' } });
    window.__rode = 0;
    setInterval(() => { const { x, z } = game.info().car; window.__rode += last ? Math.hypot(x - last.x, z - last.z) : 0; last = { x, z }; }, 500);
    return performance.now();
  });
  await page.waitForTimeout(rideS * 1000);
  const rode = await page.evaluate(() => (globalThis.__fcAirPhase?.way ? window.__rode : 0));
  if (!rode) throw Error('no race began');
  // (each text once: they are 25 MB together)
  const { texts, rows, played } = await page.evaluate(() => {
    const texts = [], ids = new Map(), id = (text) => { let n = ids.get(text); if (n === undefined) { ids.set(text, n = texts.length); texts.push(text); } return n; };
    return { played: window.__fcStart, rows: window.__programsSeen().map((p) => ({ ...p, vertex: id(p.vertex), pixel: id(p.pixel) })), texts };
  });
  await context.close();
  if (played !== start) throw Error(`the page played ${played} instead of ${start}`);
  // (only what three.js makes, which writes the kind of each program into its text: nobody asks for the game's own small ones, the test of the chip
  // (graphics-check/shadow-compare.mjs) and the boxes of race/grid-cost.js, and they would be made a second time)
  const seen = rows.map((p) => ({ ...p, vertex: texts[p.vertex], pixel: texts[p.pixel] })).filter((p) => p.pixel.includes('#define SHADER_TYPE '));
  return { shownAt, rode, seen };
}

async function main() {
  const { values, positionals: [dist] } = parseArgs({ allowPositionals: true, options: { ride: { type: 'string', default: '40' }, starts: { type: 'string' }, jobs: { type: 'string', default: '2' }, 'into-site': { type: 'boolean', default: false } } });
  if (!dist) throw Error('node scripts/qa/waterfront/program-list.mjs <built site>');
  const { chromium } = await import('@playwright/test'), { serveDir } = await import('../../serve-waterfront.mjs');
  const server = await serveDir(dist, 0, { gzip: false }), address = `http://127.0.0.1:${server.address().port}/`;
  const left = values.starts?.split(',') ?? PLAYS.slice();
  // (each play is written down as soon as it is over)
  const plays = values.starts ? await readFile(HOME, 'utf8').then((text) => playsOf(JSON.parse(text)), () => ({})) : {};
  const inOrder = () => Object.fromEntries([...new Set([...PLAYS, ...Object.keys(plays)])].flatMap((id) => (plays[id] ? [[id, plays[id]]] : [])));
  let all = null, lost = 0;
  try {
    await Promise.all(Array.from({ length: Number(values.jobs) }, async () => {
      for (let start = left.shift(); start; start = left.shift()) {
        const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--mute-audio', '--ignore-gpu-blocklist', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
        try {
          const began = Date.now(), { shownAt, rode, seen } = plays[start] = await play(browser, address, start, Number(values.ride)), drawn = seen.filter((p) => p.at !== null);
          console.log(`${start}: ${seen.length} programs, ${drawn.length} drawn, ${drawn.filter((p) => p.at < shownAt).length} of them behind the photo; the car drove ${rode.toFixed(0)} m; ${((Date.now() - began) / 1000).toFixed(0)} s`);
          all = joinStarts(inOrder());
          await writeFile(HOME, JSON.stringify(all) + '\n');
        } catch (error) { lost++; console.error(`${start}: ${error.message.split('\n')[0]}`); } finally { await browser.close(); }
      }
    }));
  } finally { server.close(); }
  if (!all) throw Error('no start could be played');
  if (lost) process.exitCode = 1;
  const kB = (text) => Math.round(text.length / 1000), packed = (text) => Math.round(gzipSync(text).length / 1000), text = JSON.stringify(all);
  console.log(`${path.relative(process.cwd(), HOME)}: ${Object.keys(all.starts).length} starts, ${all.programs.length} programs, ${all.texts.length} texts, ${all.states.length} states; ${kB(text)} kB, ${packed(text)} kB compressed`);
  for (const id of Object.keys(all.starts)) console.log(`  ${id}: ${all.starts[id].length - 1} programs, the photo waits for ${all.starts[id][0]}; ${packed(JSON.stringify(listOf(all, id)))} kB compressed`);
  if (!values['into-site']) return;
  const home = path.join(dist, 'index.html'), html = await readFile(home, 'utf8'), from = html.indexOf(PROGRAMS_PLACE) + PROGRAMS_PLACE.length, to = html.indexOf(';', from);
  if (from < PROGRAMS_PLACE.length || !/^(null|\{.*\})$/s.test(html.slice(from, to))) throw Error('index.html has no place for the lists of programs');
  await writeFile(home, html.slice(0, from) + JSON.stringify(await writeLists(all, dist)) + html.slice(to));
}
if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
