// The first page begins with the graphics programs of the start while the visitor looks at it (load-time/early-programs.mjs).
// Nobody may feel that, and the game has to go on with them. Pass or fail, on a built site (issue 421, tests 10 and 11):
//   a visitor who only looks   the page has begun with them, and loaded less than LOOK_KB for it; no error
//   a visitor who presses      after LOOK_S seconds: the loading photo answers within ANSWER_MS, the start is the one in the photo, the
//                              graphics stay, no error; the game took over most of the programs that were made ahead, and the browser
//                              made (nearly) none of them twice: three.js itself has a few pairs with the same texts
//
//   node scripts/qa/waterfront/first-page.mjs <built site>
//   START=divisadero   that start (without it: the one that a test browser gets)      ANSWER_MS=250   for a slow test computer
//
// It draws nothing: how long a start takes only a real graphics chip can tell. A test computer without one gets the low quality and does
// not say when a program is linked, so nothing would be made ahead there: the page is told that the chip is a good one and that all are.
import { chromium } from '@playwright/test';
import { serveDir } from '../../serve-waterfront.mjs';

const LOOK_S = 4, LOOK_KB = 300, PAIRS = 5, ANSWER_MS = Number(process.env.ANSWER_MS) || 100, LIMIT_S = 150;

const [dist] = process.argv.slice(2);
if (!dist) throw Error('node scripts/qa/waterfront/first-page.mjs <built site>');
const server = await serveDir(dist, 0, { compress: /\.(html|js|mjs|css|json|svg|bin)$/ });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--mute-audio', '--ignore-gpu-blocklist', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });

/** In the page, before all else: every program with its texts, and the moments of the press and of its answer. */
function watch(start) {
  const LINKED = 0x91b1, { prototype: gl } = WebGL2RenderingContext, seen = window.__firstPage = { linked: [], pressed: null, answered: null, lost: 0 };
  for (const name of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced', 'drawRangeElements']) gl[name] = () => {};
  const { getExtension, getSupportedExtensions, getProgramParameter, linkProgram, shaderSource, attachShader } = gl, NAME = 'KHR_parallel_shader_compile';
  gl.getSupportedExtensions = function () { return [...new Set([...getSupportedExtensions.call(this), NAME])]; };
  gl.getExtension = function (name) { return name === NAME ? { COMPLETION_STATUS_KHR: LINKED } : getExtension.call(this, name); };
  gl.getProgramParameter = function (program, what) { return what === LINKED ? true : getProgramParameter.call(this, program, what); };
  const { get } = URLSearchParams.prototype;
  URLSearchParams.prototype.get = function (name) { return name === 'gpu' ? 'Apple M5 Max' : get.call(this, name); };
  const texts = new WeakMap(), parts = new WeakMap();
  gl.shaderSource = function (shader, text) { texts.set(shader, text); return shaderSource.call(this, shader, text); };
  gl.attachShader = function (program, shader) { (parts.get(program) ?? parts.set(program, []).get(program)).push(shader); return attachShader.call(this, program, shader); };
  gl.linkProgram = function (program) { seen.linked.push(parts.get(program).map((shader) => texts.get(shader)).join('\0')); return linkProgram.call(this, program); };
  addEventListener('webglcontextlost', () => { seen.lost++; }, true);
  addEventListener('click', (event) => {
    if (!event.target?.closest?.('#early-race')) return;
    seen.pressed = performance.now();
    // (answered: the first picture of the page in which the loading photo stands)
    const look = () => requestAnimationFrame(() => { if (document.documentElement.classList.contains('loading-photo')) seen.answered = performance.now(); else look(); });
    look();
  }, true);
  if (start) { localStorage.setItem('fog-city-starts.v1', JSON.stringify({ last: 'none', left: [start] })); Object.defineProperty(navigator, 'webdriver', { get: () => false }); }
}

async function visit(name, presses) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } }), broken = [], said = [];
  try {
    const page = await context.newPage();
    page.on('pageerror', (error) => broken.push('page error: ' + error.message.split('\n')[0]));
    await page.addInitScript(watch, process.env.START ?? null);
    await page.goto(`http://127.0.0.1:${server.address().port}/`, { waitUntil: 'load' });
    await page.locator('#early-race').waitFor({ timeout: 30000 });
    await page.waitForTimeout(LOOK_S * 1000);
    // (what the page itself needs is in when it has loaded)
    const { looked, begun } = await page.evaluate(() => {
      const { loadEventStart } = performance.getEntriesByType('navigation')[0], since = performance.getEntriesByType('resource').filter((file) => file.startTime >= loadEventStart);
      return { looked: since.reduce((sum, file) => sum + file.encodedBodySize, 0) / 1000, begun: window.__firstPage.linked.length };
    });
    said.push(`${begun} programs begun and ${looked.toFixed(0)} kB loaded after ${LOOK_S} s`);
    if (!begun) broken.push('the first page made no program');
    if (looked > LOOK_KB) broken.push(`it loaded ${looked.toFixed(0)} kB for a visitor who only looks`);
    if (presses) {
      const shown = await page.evaluate(() => window.__fcStart);
      await page.locator('#early-race').click();
      const ready = await page.waitForFunction(() => document.body.classList.contains('city-shown') || document.getElementById('game-recovery').open, null, { timeout: LIMIT_S * 1000, polling: 200 }).then(() => true, () => false);
      const { answer, lost, start, twice, made, linked, failed } = await page.evaluate(() => {
        const { pressed, answered, lost, linked } = window.__firstPage, times = new Map();
        for (const text of linked) times.set(text, (times.get(text) ?? 0) + 1);
        return { answer: answered - pressed, lost, start: window.__fcStart, twice: [...times.values()].filter((n) => n > 1).length, linked: linked.length,
          made: window.__airPerf?.info().shaderGate.made ?? null, failed: document.getElementById('game-recovery').open };
      });
      said.push(`answer after ${answer.toFixed(0)} ms, ${made?.met ?? 0} of ${made?.listed ?? 0} listed programs taken, ${linked} made in all, ${twice} of them twice`);
      if (!ready || failed) broken.push('the game did not start');
      if (!(answer <= ANSWER_MS)) broken.push(`the press was answered after ${answer.toFixed(0)} ms`);
      if (start !== shown) broken.push(`the photo shows ${shown}, the game starts at ${start}`);
      if (lost) broken.push('the graphics were lost');
      if (!made || made.met < made.listed / 2) broken.push('the game does not use what the first page made: are the lists still those of this game (program-list.mjs)?');
      if (twice > PAIRS) broken.push(`${twice} programs were made twice`);
    }
  } catch (error) { broken.push(String(error.message).split('\n')[0]); } finally { await context.close(); }
  console.log(`${broken.length ? 'FAIL' : 'pass'} ${name}: ${said.join('; ')}${broken.length ? '\n     ' + broken.join('\n     ') : ''}`);
  return broken.length === 0;
}

const passed = [await visit('a visitor who only looks', false), await visit('a visitor who presses', true)].every(Boolean);
await browser.close();
server.close();
process.exit(passed ? 0 : 1);
