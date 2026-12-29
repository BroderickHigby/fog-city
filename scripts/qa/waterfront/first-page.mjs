// The first page begins with the graphics programs of the start while the visitor looks at it (load-time/early-programs.mjs), and from the
// first sign of life on with the map of the city and the game itself (load-time/early-game.mjs).
// Nobody may feel that, and the game has to go on with them. Pass or fail, on a built site (issue 421, tests 10, 11 and 20):
//   a visitor who only looks   the page has begun with them, and loaded less than LOOK_KB for it; no error
//   a visitor who presses      after LOOK_S seconds: the loading photo answers within ANSWER_MS, the start is the one in the photo, the
//                              graphics stay, no error; the game took over most of the programs that were made ahead, and the browser
//                              made (nearly) none of them twice: three.js itself has a few pairs with the same texts
//   a visitor who stays        moves the pointer and tries some keys: the game is built up to its first picture. The page looks the same
//                              picture for picture, before and after, keys and all; nothing is heard, no server is asked (the visitor has a
//                              name on the leaderboard), no loop works on it; then the press, as above
//
//   node scripts/qa/waterfront/first-page.mjs <built site> [folder for the two pictures, when they differ]
//   VISITOR=stays      only that visitor (looks, presses, stays)
//   START=divisadero   that start (without it: the one that a test browser gets)      ANSWER_MS=250   for a slow test computer
//
// It draws nothing: how long a start takes only a real graphics chip can tell. A test computer without one gets the low quality and does
// not say when a program is linked, so nothing would be made ahead there: the page is told that the chip is a good one and that all are.
import { writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { serveDir } from '../../serve-waterfront.mjs';

const LOOK_S = 4, LOOK_KB = 300, PAIRS = 5, LOOPS_MS = 1, ANSWER_MS = Number(process.env.ANSWER_MS) || 100, LIMIT_S = 150;

const [dist, out] = process.argv.slice(2);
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
  // (programs that share both texts differ in their switches: waterfront/load-time/joined-pixels.mjs)
  const { getUniformLocation, uniform1iv } = gl, switches = new WeakMap(), places = new WeakMap();
  gl.linkProgram = function (program) { const on = {}; switches.set(program, on); seen.linked.push([parts.get(program).map((shader) => texts.get(shader)).join('\0'), on]); return linkProgram.call(this, program); };
  gl.getUniformLocation = function (program, name) { const place = getUniformLocation.call(this, program, name); if (place && name.startsWith('fcOn')) places.set(place, [switches.get(program), name]); return place; };
  gl.uniform1iv = function (place, numbers) { const [on, name] = places.get(place) ?? []; if (on) on[name] = numbers[0]; return uniform1iv.call(this, place, numbers); };
  addEventListener('webglcontextlost', () => { seen.lost++; }, true);
  // What is heard: a sound context that runs, or a media element that plays. What the page's own loops cost: their time in a frame (ms).
  const contexts = [], { AudioContext: Sound } = window, { play } = HTMLMediaElement.prototype, nextFrame = window.requestAnimationFrame;
  window.AudioContext = class extends Sound { constructor(...how) { super(...how); contexts.push(this); } };
  HTMLMediaElement.prototype.play = function () { seen.played = (seen.played ?? 0) + 1; return play.call(this); };
  seen.heard = () => contexts.filter((context) => context.state === 'running').length + (seen.played ?? 0);
  let spent = 0;
  window.requestAnimationFrame = (draw) => nextFrame.call(window, (t) => { const from = performance.now(); try { draw(t); } finally { spent += performance.now() - from; } });
  seen.loops = (frames = 60) => new Promise((resolve) => { const from = spent; let n = 0; nextFrame.call(window, function next() { if (++n < frames) nextFrame.call(window, next); else resolve((spent - from) / frames); }); });
  addEventListener('click', (event) => {
    if (!event.target?.closest?.('#early-race')) return;
    seen.pressed = performance.now();
    // (answered: the first picture of the page in which the loading photo stands)
    const look = () => requestAnimationFrame(() => { if (document.documentElement.classList.contains('loading-photo')) seen.answered = performance.now(); else look(); });
    look();
  }, true);
  localStorage.setItem('fogcity.board.v1', JSON.stringify({ id: 'p', token: 't', name: 'Visitor' })); // (?board=1: a server that nobody runs here)
  if (start) { localStorage.setItem('fog-city-starts.v1', JSON.stringify({ last: 'none', left: [start] })); Object.defineProperty(navigator, 'webdriver', { get: () => false }); }
}

/** How many pixels of two pictures differ, and where: by a page of its own. */
async function differ(context, a, b) {
  const page = await context.newPage(), urls = [a, b].map((png) => `data:image/png;base64,${png.toString('base64')}`);
  const found = await page.evaluate(async (list) => {
    const [one, two] = await Promise.all(list.map(async (url) => {
      const image = new Image(); image.src = url; await image.decode();
      const canvas = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height }), at = canvas.getContext('2d');
      at.drawImage(image, 0, 0);
      return at.getImageData(0, 0, image.width, image.height);
    }));
    let n = 0, box = [Infinity, Infinity, -1, -1];
    for (let i = 0; i < one.data.length; i += 4) {
      if (one.data[i] === two.data[i] && one.data[i + 1] === two.data[i + 1] && one.data[i + 2] === two.data[i + 2]) continue;
      const x = i / 4 % one.width, y = Math.floor(i / 4 / one.width);
      n++; box = [Math.min(box[0], x), Math.min(box[1], y), Math.max(box[2], x), Math.max(box[3], y)];
    }
    return { n, box };
  }, urls);
  await page.close();
  return found;
}

/** Keys of the game, tried on the first page. (Not the four that press "Play Online": Enter, Space, W and the up arrow.) */
const KEYS = ['KeyM', 'KeyC', 'KeyF', 'KeyT', 'KeyN', 'KeyH', 'KeyV', 'KeyR', 'KeyP', 'KeyB', 'KeyG', 'KeyE', 'KeyS', 'KeyA', 'Digit1', 'Digit2', 'ShiftLeft', 'Escape'];
/** The visitor who stays: until the game waits behind the first page for the press. */
async function stays(page, context, broken, said) {
  const asked = [], own = new URL(page.url()).origin, seen = async () => ({ picture: await page.screenshot(), focus: await page.evaluate(() => document.activeElement?.id || document.activeElement?.tagName) });
  page.on('request', (request) => { if (request.method() !== 'GET' || (new URL(request.url()).origin !== own && !/^(data|blob):/.test(request.url()))) asked.push(`${request.method()} ${request.url().slice(0, 80)}`); });
  page.on('websocket', (socket) => asked.push(`a socket to ${socket.url().slice(0, 80)}`));
  const keys = async () => { for (const key of KEYS) await page.keyboard.press(key); await page.waitForTimeout(500); };
  const cost = await page.evaluate(() => window.__firstPage.loops());
  await page.mouse.move(20, 300); await page.mouse.move(24, 304);
  await keys();
  const before = await seen(), from = Date.now();
  if (!await page.waitForFunction(() => performance.getEntriesByName('fc:built').length, null, { timeout: LIMIT_S * 1000, polling: 250 }).then(() => true, () => false)) broken.push('the first page did not begin the game');
  const took = (Date.now() - from) / 1000;
  await keys();
  const after = await seen(), { heard, loops, shown, heap } = await page.evaluate(async () => ({ heard: window.__firstPage.heard(), loops: await window.__firstPage.loops(),
    shown: document.body.className, heap: performance.memory?.usedJSHeapSize }));
  const { n, box } = await differ(context, before.picture, after.picture);
  said.push(`the game stood behind it after ${took.toFixed(0)} s (${(heap / 1e6).toFixed(0)} MB), and its loops take ${loops.toFixed(1)} ms of a frame (${cost.toFixed(1)} before)`);
  if (n) {
    broken.push(`${n} pixels of the first page changed, in ${box.join(' ')}`);
    if (out) { writeFileSync(`${out}/before.png`, before.picture); writeFileSync(`${out}/after.png`, after.picture); }
  }
  if (after.focus !== before.focus) broken.push(`the focus went from ${before.focus} to ${after.focus}`);
  if (heard) broken.push(`${heard} sounds run before the press`);
  if (asked.length) broken.push(`the page asked ${asked.length} times: ${asked.slice(0, 3).join(', ')}`);
  if (loops > cost + LOOPS_MS) broken.push(`the page's loops take ${loops.toFixed(1)} ms of a frame (${cost.toFixed(1)} before)`);
  if (/city-ready|city-shown|playing/.test(shown)) broken.push(`the game shows itself: ${shown}`);
}

async function visit(name, presses, long = false) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } }), broken = [], said = [];
  try {
    const page = await context.newPage();
    page.on('pageerror', (error) => broken.push('page error: ' + error.message.split('\n')[0]));
    await page.addInitScript(watch, process.env.START ?? null);
    await page.goto(`http://127.0.0.1:${server.address().port}/${long ? '?board=1' : ''}`, { waitUntil: 'load' });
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
    if (long) await stays(page, context, broken, said);
    if (presses) {
      const shown = await page.evaluate(() => window.__fcStart);
      await page.locator('#early-race').click();
      const ready = await page.waitForFunction(() => document.body.classList.contains('city-shown') || document.getElementById('game-recovery').open, null, { timeout: LIMIT_S * 1000, polling: 200 }).then(() => true, () => false);
      const { answer, lost, start, twice, made, linked, failed } = await page.evaluate(() => {
        const { pressed, answered, lost, linked } = window.__firstPage, times = new Map();
        for (const [texts, on] of linked) { const key = texts + JSON.stringify(Object.entries(on).sort()); times.set(key, (times.get(key) ?? 0) + 1); }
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

const VISITS = [['a visitor who only looks', false], ['a visitor who presses', true], ['a visitor who stays', true, true]].filter(([name]) => name.includes(process.env.VISITOR ?? ''));
let passed = true;
for (const each of VISITS) passed = await visit(...each) && passed;
await browser.close();
server.close();
process.exit(passed ? 0 : 1);
