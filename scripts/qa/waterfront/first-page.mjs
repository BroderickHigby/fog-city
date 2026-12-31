// The whole game loads behind the start menu (menu-starts/online.js, load-time/early-game.mjs), and the photo of the start stands there until the
// city is complete. Nobody may feel that before the press, and the press gets the game that was made. Pass or fail, on a built site (issue 421,
// tests 11, 16, 20, 23, 24 and 26 to 28):
//   a visitor who presses   A on a controller after LOOK_S seconds, and once more while the game loads: the loading photo comes to the front with its
//                           bar within ANSWER_MS, the start is the one in the photo, the race begins by itself, once. The graphics stay, no error; the
//                           game took over most of the programs that were made ahead, and the browser made none a second time that lay there ready.
//                           (three.js itself asks for a few pairs with the same texts: the second one of a pair is made then)
//   a visitor who stays     touches nothing until the game has its first picture, then moves the pointer and tries some keys: the page looks the
//                           same, picture for picture, until the last program is made and the city is complete, and its menu after that,
//                           with Start race in focus from the start. Nothing is heard, no server is asked (the visitor has a name on the
//                           leaderboard). Then Start race begins the race in one step: no photo comes back, and the game is heard
//   a visitor who looks round   opens the Options, where nothing covers the menu, and takes Free drive before the city is complete: the photo stands in
//                           front, and the drive begins when it goes
//   a visitor who saves data    nothing of the game is loaded before the press, and the start works as it did
//   a visitor with two tabs     this page waits on its menu while somebody plays in another tab. It loads again when the visitor comes back to it, and the
//                           drive that begins then goes on with the record of the other tab (menu-starts/other-tab.mjs)
//   a finger in place of a mouse   on a phone, a small phone and a tablet, held upright and sideways: the menu with the game and then the city behind it
//                           is the menu that the page had before the game came: each part has its words and its place. The game has the
//                           picture level of a phone, and the city is complete although the screen was turned while it loaded
//
//   node scripts/qa/waterfront/first-page.mjs <built site> [folder for the two pictures, when they differ]
//   VISITOR=stays      only that visitor (presses, stays, looks round, saves, two tabs, finger)
//   START=divisadero   that start (without it: the one that a test browser gets)      ANSWER_MS=250   for a slow test computer
//
// It draws nothing: how long a start takes only a real graphics chip can tell. A test computer without one gets the low quality and does
// not say when a program is linked, so nothing would be made ahead there: the page is told that the chip is a good one and that all are.
import { writeFileSync } from 'node:fs';
import { chromium, devices } from '@playwright/test';
import { serveDir } from '../../serve-waterfront.mjs';
import { PLAYED } from '../../../waterfront/menu-starts/other-tab.mjs';
import { formatRecord, parseRecord, STORE_KEY as STREETS } from '../../../waterfront/streets-driven/store.mjs';
import { createLostFound, STORE_KEY as LOST } from '../../../waterfront/lost-found/record.mjs';

const LOOK_S = 4, PAIRS = 5, ANSWER_MS = Number(process.env.ANSWER_MS) || 100, LIMIT_S = Number(process.env.LIMIT_S) || 150;

const [dist, out] = process.argv.slice(2);
if (!dist) throw Error('node scripts/qa/waterfront/first-page.mjs <built site>');
const SITE = process.env.SITE; // scratch: against the live site, never merge
const server = SITE ? { close() {} } : await serveDir(dist, 0, { compress: /\.(html|js|mjs|css|json|svg|bin)$/ });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--mute-audio', '--ignore-gpu-blocklist', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });

/** In the page, before all else: every program with its texts, and the moments of the press and of its answer. */
function watch(start) {
  const LINKED = 0x91b1, { prototype: gl } = WebGL2RenderingContext, seen = window.__firstPage = { linked: [], pressed: null, answered: null, lost: 0 };
  for (const name of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced', 'drawRangeElements']) gl[name] = () => {};
  const { getExtension, getSupportedExtensions, getProgramParameter, linkProgram, shaderSource, attachShader } = gl, NAME = 'KHR_parallel_shader_compile';
  gl.getSupportedExtensions = function () { return [...new Set([...getSupportedExtensions.call(this), NAME])]; };
  gl.getExtension = function (name) { return name === NAME ? { COMPLETION_STATUS_KHR: LINKED } : getExtension.call(this, name); };
  gl.getProgramParameter = function (program, what) { return what === LINKED ? program !== seen.held : getProgramParameter.call(this, program, what); };
  // (madeBy: a first visit, although the programs cost nothing here, where nothing is drawn. Else the game takes them for those of an earlier visit, and waits for none)
  const { get, has } = URLSearchParams.prototype;
  URLSearchParams.prototype.get = function (name) { return name === 'gpu' ? 'Apple M5 Max' : get.call(this, name); };
  URLSearchParams.prototype.has = function (name, ...value) { return name === 'madeBy' || has.call(this, name, ...value); };
  const texts = new WeakMap(), parts = new WeakMap();
  gl.shaderSource = function (shader, text) { texts.set(shader, text); return shaderSource.call(this, shader, text); };
  gl.attachShader = function (program, shader) { (parts.get(program) ?? parts.set(program, []).get(program)).push(shader); return attachShader.call(this, program, shader); };
  // (programs that share both texts differ in their switches: waterfront/load-time/joined-pixels.mjs)
  const { getUniformLocation, uniform1iv } = gl, switches = new WeakMap(), places = new WeakMap();
  gl.linkProgram = function (program) { const on = {}; switches.set(program, on); seen.linked.push([parts.get(program).map((shader) => texts.get(shader)).join('\0'), on]); if (seen.linked.length === seen.holds) seen.held = program; return linkProgram.call(this, program); };
  gl.getUniformLocation = function (program, name) { const place = getUniformLocation.call(this, program, name); if (place && name.startsWith('fcOn')) places.set(place, [switches.get(program), name]); return place; };
  gl.uniform1iv = function (place, numbers) { const [on, name] = places.get(place) ?? []; if (on) on[name] = numbers[0]; return uniform1iv.call(this, place, numbers); };
  addEventListener('webglcontextlost', () => { seen.lost++; }, true);
  // What is heard: a sound context that runs and has something at its speaker, or a media element that plays. (A context that the game makes
  // after the visitor's first key runs from its first moment, and it is silent.)
  const contexts = [], wired = new WeakSet(), { AudioContext: Sound } = window, { play } = HTMLMediaElement.prototype, { connect } = AudioNode.prototype;
  AudioNode.prototype.connect = function (to, ...how) { if (to instanceof AudioDestinationNode) wired.add(to.context); return connect.call(this, to, ...how); };
  window.AudioContext = class extends Sound { constructor(...how) { super(...how); contexts.push(this); } };
  HTMLMediaElement.prototype.play = function () { seen.played = (seen.played ?? 0) + 1; return play.call(this); };
  seen.heard = () => contexts.filter((context) => context.state === 'running' && wired.has(context)).length + (seen.played ?? 0);
  addEventListener('click', (event) => {
    if (!event.target?.closest?.('#early-race, #drive')) return;
    seen.pressed = performance.now();
    // (answered: the first picture of the page in which the loading photo stands, or the game without the menu)
    const photo = () => document.documentElement.classList.contains('loading-photo');
    const look = () => requestAnimationFrame(() => { if (photo() || document.getElementById('intro').hidden) seen.answered = performance.now(); else look(); });
    look();
    new MutationObserver(() => { if (photo()) seen.photo = true; }).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    seen.photo = photo();
  }, true);
  localStorage.setItem('fogcity.board.v1', JSON.stringify({ id: 'p', token: 't', name: 'Visitor' })); // (?board=1: a server that nobody runs here)
  if (start) { localStorage.setItem('fog-city-starts.v1', JSON.stringify({ last: 'none', left: [start] })); Object.defineProperty(navigator, 'webdriver', { get: () => false }); }
}

/** How many pixels of two pictures differ, and where: by a page of its own. (SAME: an edge that is smoothed a little differently is the same.) */
async function differ(context, a, b) {
  const page = await context.newPage(), urls = [a, b].map((png) => `data:image/png;base64,${png.toString('base64')}`);
  const found = await page.evaluate(async ([list, SAME]) => {
    const [one, two] = await Promise.all(list.map(async (url) => {
      const image = new Image(); image.src = url; await image.decode();
      const canvas = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height }), at = canvas.getContext('2d');
      at.drawImage(image, 0, 0);
      return at.getImageData(0, 0, image.width, image.height);
    }));
    let n = 0, box = [Infinity, Infinity, -1, -1];
    for (let i = 0; i < one.data.length; i += 4) {
      if (![0, 1, 2].some((c) => Math.abs(one.data[i + c] - two.data[i + c]) > SAME)) continue;
      const x = i / 4 % one.width, y = Math.floor(i / 4 / one.width);
      n++; box = [Math.min(box[0], x), Math.min(box[1], y), Math.max(box[2], x), Math.max(box[3], y)];
    }
    return { n, box };
  }, [urls, 24]);
  await page.close();
  return found;
}

/** A controller, as the page sees it, and a press of its A button. */
const controller = () => {
  const pad = window.__pad = { id: 'a controller', index: 0, connected: true, mapping: 'standard', timestamp: 0, axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })) };
  Object.defineProperty(navigator, 'getGamepads', { value: () => [pad] });
};
async function pressA(page) {
  for (const down of [true, false]) {
    await page.evaluate((on) => { Object.assign(window.__pad.buttons[0], { pressed: on, touched: on, value: Number(on) }); }, down);
    await page.waitForTimeout(150);
  }
}

/** Keys of the game, tried on the first page. (Not the four that press Start race: Enter, Space, W and the up arrow.) */
const KEYS = ['KeyM', 'KeyC', 'KeyF', 'KeyT', 'KeyN', 'KeyH', 'KeyV', 'KeyR', 'KeyP', 'KeyB', 'KeyG', 'KeyE', 'KeyS', 'KeyA', 'Digit1', 'Digit2', 'ShiftLeft', 'Escape'];
/** What somebody sees of the menu: its parts with their words and places. */
const menuOf = (page) => page.evaluate(() => [...document.querySelectorAll('#intro, #intro *')].filter((part) => part.checkVisibility({ visibilityProperty: true })).map((part) => {
  const { x, y, width, height } = part.getBoundingClientRect();
  return `${part.tagName}#${part.id} ${[x, y, width, height].map(Math.round).join(' ')} ${part.childElementCount ? '' : part.textContent.trim()}`;
}));
const marked = (page, name) => page.waitForFunction((mark) => performance.getEntriesByName('fc:' + mark).length > 0, name, { timeout: LIMIT_S * 1000, polling: 100 }).then(() => true, () => false);
const shows = (page) => page.evaluate(() => document.body.classList.contains('city-shown'));

/** (One of the start's programs is not ready before the page has been looked at: the city is not complete until then, however quick the rest is.) */
const holdsOne = () => { window.__firstPage.holds = 60; };
/** The visitor who stays: until the city stands behind the menu. */
async function stays(page, context, broken, said) {
  // (a computer without a graphics chip has work for a minute with the programs that the page asks for: a picture of the page waits for it)
  const asked = [], own = new URL(page.url()).origin, seen = async () => ({ picture: await page.screenshot({ timeout: LIMIT_S * 1000 }), focus: await page.evaluate(() => document.activeElement?.id || document.activeElement?.tagName) });
  page.on('request', (request) => { if (request.method() !== 'GET' || (new URL(request.url()).origin !== own && !/^(data|blob):/.test(request.url()))) asked.push(`${request.method()} ${request.url().slice(0, 80)}`); });
  page.on('websocket', (socket) => asked.push(`a socket to ${socket.url().slice(0, 80)}`));
  const keys = async () => { for (const key of KEYS) await page.keyboard.press(key); };
  const before = await seen(), menu = await menuOf(page);
  if (!await marked(page, 'playable')) broken.push('the game does not load by itself');
  await page.mouse.move(20, 300); await page.mouse.move(24, 304);
  await keys();
  const after = await seen();
  if (await shows(page)) broken.push('the city showed while a program of its street was still being made');
  const { n, box } = await differ(context, before.picture, after.picture);
  if (n) {
    broken.push(`${n} pixels of the first page changed, in ${box.join(' ')}`);
    if (out) { writeFileSync(`${out}/before.png`, before.picture); writeFileSync(`${out}/after.png`, after.picture); }
  }
  if (!await page.evaluate(() => { const { held } = window.__firstPage; window.__firstPage.held = null; return Boolean(held); })) broken.push('no program was held back');
  if (!await page.waitForFunction(() => document.body.classList.contains('city-shown'), null, { timeout: LIMIT_S * 1000, polling: 100 }).then(() => true, () => false)) broken.push('the city was never complete');
  await keys();
  await page.waitForTimeout(1000);
  const now = await menuOf(page), { focus, heard, body, mode, shown, heap } = await page.evaluate(() => ({ focus: document.activeElement?.id || document.activeElement?.tagName, heard: window.__firstPage.heard(), body: document.body.className,
    mode: window.__waterfrontStatus().mode, shown: performance.getEntriesByName('fc:playable')[0]?.startTime, heap: performance.memory?.usedJSHeapSize }));
  said.push(`first picture behind the menu after ${(shown / 1000).toFixed(0)} s, ${(heap / 1e6).toFixed(0)} MB`);
  const other = [...menu.filter((part) => !now.includes(part)).map((part) => '- ' + part), ...now.filter((part) => !menu.includes(part)).map((part) => '+ ' + part)];
  if (other.length) broken.push(`the menu is another one with the city behind it: ${other.slice(0, 6).join('; ')}`);
  if (before.focus !== 'early-race') broken.push(`Start race is not in focus, but ${before.focus}: A on a controller does nothing`);
  if (focus !== before.focus) broken.push(`the focus went from ${before.focus} to ${focus}`);
  if (heard) broken.push(`${heard} sounds run before the press`);
  if (asked.length) broken.push(`the page asked ${asked.length} times: ${asked.slice(0, 3).join(', ')}`);
  if (mode !== 'intro' || /playing/.test(body)) broken.push(`a key began the game: ${mode}, ${body}`);
}

/** The visitor who looks round: Options, then Free drive while the city is not complete. */
async function looksRound(page, broken) {
  await page.locator('#start-options').click();
  if (await page.evaluate(() => document.documentElement.classList.contains('loading-photo'))) broken.push('the photo covers the Options');
  if (!await marked(page, 'playable')) broken.push('the game does not load behind the Options');
  if (await shows(page)) broken.push('the city showed with its first picture, before it was complete');
}

/** The visitor who has the game open twice: this page waits on its menu while somebody drives in another tab. */
const DRIVEN = [2060000, 2061000, 2062000, 2064000, 2065000, 2066000]; // (blocks of 48th Avenue, far from every start: the record of the streets goes on in a race too)
/** The lost and found with something in the cab, as this page reads it first, and after it was kept in the other tab. */
const [IN_CAB, KEPT] = (() => {
  let written = null;
  const lost = createLostFound({ storage: { getItem: () => null, setItem: (_, text) => { written = text; } }, seed: 7 });
  lost.leave({ x: 0, z: 0 }, () => ({ x: 0, z: 900, street: 'Market Street', d: 900 }));
  return [null, 'keep'].map((end) => { if (end) lost[end](); lost.flush(); return written; });
})();
/** The page has read the player's records: they come with the last of the game's code, up to a minute after the city. */
const hasRead = (page) => page.waitForFunction(() => document.body?.classList.contains('city-shown') && window.__fogLoops?.module('feats') && window.__fogLoops.module('lostfound'), null, { timeout: LIMIT_S * 1000, polling: 200 });
const inStore = (page, key) => page.evaluate((k) => localStorage.getItem(k), key);
/** How often the page has begun to load again since now. */
function loadsOf(page) { let n = 0; page.on('request', (request) => { if (request.isNavigationRequest() && request.frame() === page.mainFrame()) n++; }); return () => n; }
/** Somebody plays in another tab: it writes its records, and leaves word. */
async function playsBeside(page, context, records = {}) {
  const other = await context.newPage(), word = String(Date.now());
  await other.goto(new URL('/privacy/', page.url()).href);
  await other.evaluate((all) => { for (const [key, text] of Object.entries(all)) localStorage.setItem(key, text); }, { ...records, [PLAYED]: word });
  await other.close();
  return word;
}
let lastWord = null;
async function playsElsewhere(page, broken, said, context) {
  // (first with the start menu as it is, then with the Options open: nobody has played in this tab either way)
  for (const [where, streets] of [['its start menu', DRIVEN.slice(0, 3)], ['its Options', DRIVEN]]) {
    await hasRead(page);
    if (where === 'its Options') { await page.locator('#start-options').click(); await page.waitForTimeout(500); }
    // (a test browser takes each of its pages for the one in front: this one is told that it lies behind)
    await page.evaluate(() => { document.hasFocus = () => false; });
    const loads = loadsOf(page);
    lastWord = await playsBeside(page, context, { [STREETS]: formatRecord({ nums: streets }), [LOST]: KEPT });
    await page.waitForTimeout(1500);
    if (loads()) broken.push(`the page with ${where} loaded again while the other tab was in front`);
    const again = page.waitForEvent('load', { timeout: 60000 }).then(() => true, () => false);
    await page.evaluate(() => { delete document.hasFocus; });
    // (the visitor comes back: once with a click on Start race, which must not begin a race with the old records)
    if (where === 'its start menu') await page.locator('#early-race').click();
    else await page.evaluate(() => { window.dispatchEvent(new Event('focus')); });
    if (await again) said.push(`the page with ${where} loaded again`); else broken.push(`the page with ${where} did not load again after somebody had played in another tab`);
  }
  await hasRead(page);
  if (!await page.locator('#intro.choosing #early-race').isVisible()) broken.push('the page does not stand on its start menu after it has loaded again');
}
/** ... and drives on here, until the game has written its record. A tab in which somebody plays leaves word, and it stays as it is. */
async function keepsRecord(page, broken, said, context) {
  if (await inStore(page, PLAYED) === lastWord) broken.push('the game was started here and left no word');
  await page.keyboard.down('ArrowUp');
  await page.waitForFunction(() => window.__fogLoops.module('streets').info().saves > 0, null, { timeout: 600000, polling: 200 }).catch(() => broken.push('no street was driven to its end here: the check saw nothing'));
  const ids = parseRecord(await inStore(page, STREETS)).ids, kept = DRIVEN.filter((id) => ids.includes('c' + id)).length;
  said.push(`${kept} of ${DRIVEN.length} streets of the other tab in the record at the end, beside ${ids.length - kept} of this one`);
  if (kept < DRIVEN.length) broken.push('what was driven in the other tab is lost');
  if (JSON.parse(await inStore(page, LOST)).carried) broken.push('what was kept in the other tab lies in the cab again');
  const loads = loadsOf(page);
  await playsBeside(page, context);
  await page.evaluate(() => { window.dispatchEvent(new Event('focus')); });
  await page.waitForTimeout(1500);
  if (loads()) broken.push('the page loaded again in the middle of a drive');
}

async function visit(name, press, extra = null, { search = '', init = null, after = null } = {}) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } }), broken = [], said = [];
  if (SITE) { context.setDefaultTimeout(120000); await context.route((u) => /\/mp\//.test(u.pathname) || (u.protocol.startsWith('http') && u.origin !== new URL(SITE).origin), (r) => r.abort()); }
  try {
    const page = await context.newPage();
    page.on('pageerror', (error) => broken.push('page error: ' + error.message.split('\n')[0]));
    await page.addInitScript(watch, process.env.START ?? null);
    if (init) await page.addInitScript(init);
    await page.goto(SITE ? `${SITE}?analytics=off` : `http://127.0.0.1:${server.address().port}/${search}`, { waitUntil: 'load' });
    await page.locator('#early-race').waitFor({ timeout: 30000 });
    await page.waitForTimeout(LOOK_S * 1000);
    if (extra) await extra(page, broken, said, context);
    const before = await page.evaluate(() => ({ start: window.__fcStart, complete: document.body.classList.contains('city-shown'), begun: window.__firstPage.linked.length }));
    if (press) await page.locator(press).click();
    else { await pressA(page); await page.waitForTimeout(1000); await pressA(page); }
    // (as a player's page has it, without ?perf: the driver sits in the car, and the count or the place in the race stands on the screen)
    const why = await page.waitForFunction((drive) => {
      if (document.getElementById('game-recovery').open) return true;
      if (!document.body.classList.contains('playing') || window.__waterfrontStatus?.().mode !== 'driver') return false;
      return drive || ['race-count', 'race-status'].some((id) => !document.getElementById(id).hidden);
    }, press === '#drive', { timeout: LIMIT_S * 1000, polling: 100 }).then(() => null, (error) => String(error.message).split('\n')[0]);
    const { answer, photo, dock, lost, start, twice, made, linked, failed, heard, waits } = await page.evaluate(() => {
      const { pressed, answered, photo, lost, linked } = window.__firstPage, times = new Map();
      for (const [texts, on] of linked) { const key = texts + JSON.stringify(Object.entries(on).sort()); times.set(key, (times.get(key) ?? 0) + 1); }
      return { answer: answered - pressed, photo: Boolean(photo), dock: Boolean(document.getElementById('load-dock')), lost, start: window.__fcStart, twice: linked.length - times.size, linked: linked.length,
        made: window.__airPerf?.info().shaderGate.made ?? null, failed: document.getElementById('game-recovery').open, heard: window.__firstPage.heard(), waits: window.__fcCurtain?.info().log ?? [] };
    });
    said.push(`${before.complete ? 'the city was complete' : 'not complete yet'} at the press, answer after ${answer.toFixed(0)} ms${photo ? ' with the photo' : ''}, ${before.begun} programs begun before it (${made?.before?.[0] ?? 0} by the first page), ${made?.met ?? 0} of ${made?.listed ?? 0} listed programs taken, ${linked} made in all, ${twice} of them with the texts of another one, ${made?.again ?? 0} of these because the game has a pair`);
    if (why || failed) broken.push('the game did not start' + (why ? ': ' + why : ''));
    if (!(answer <= ANSWER_MS)) broken.push(`the press was answered after ${answer.toFixed(0)} ms`);
    if (photo === before.complete) broken.push(before.complete ? `the photo came back in a complete city: ${waits.map(([what, ms]) => `${what} ${ms} ms`).join(', ')}` : 'no photo stood in front of a city that was not complete');
    if (photo && !dock) broken.push('the photo had no bar');
    if (start !== before.start) broken.push(`the photo shows ${before.start}, the game starts at ${start}`);
    if (lost) broken.push('the graphics were lost');
    if (!heard) broken.push('the game is silent after the press');
    if (extra !== nothingYet && !(made?.before?.[0] > 0)) broken.push('the first page made no program before the game took over');
    if (!made || made.met < made.listed / 2) broken.push('the game does not use what the first page made: are the lists still those of this game (program-list.mjs)?');
    if (twice > (made?.again ?? 0)) broken.push(`${twice - (made?.again ?? 0)} programs were made a second time although one lay ready`);
    if (made?.again > PAIRS) broken.push(`the game has ${made.again} pairs of programs with the same texts`);
    if (after) await after(page, broken, said, context);
  } catch (error) { broken.push(String(error.message).slice(0, 1500)); const q = context.pages()[0]; if (SITE && q) { console.log('STATE', JSON.stringify(await q.evaluate(() => ({ html: document.documentElement.className, body: document.body.className, intro: document.getElementById('intro').hidden, pressed: window.__firstPage.pressed, status: window.__waterfrontStatus?.(), focus: document.hasFocus() })).catch((e) => e.message))); await q.screenshot({ path: (process.env.OUT ?? '/tmp') + '/tabs.png', timeout: 200000 }).catch(() => {}); } } finally { await context.close(); }
  console.log(`${broken.length ? 'FAIL' : 'pass'} ${name}: ${said.join('; ')}${broken.length ? '\n     ' + broken.join('\n     ') : ''}`);
  return broken.length === 0;
}

/** (Data saving on: the browser says so to the page.) */
const savesData = () => Object.defineProperty(navigator, 'connection', { get: () => ({ saveData: true, effectiveType: '4g' }) });
async function nothingYet(page, broken, said) {
  const { begun, files } = await page.evaluate(() => ({ begun: window.__firstPage.linked.length, files: performance.getEntriesByType('resource').filter((file) => /game-[^/]*\.js$|\.bin$|\.glb$/.test(file.name)).map((file) => file.name.split('/').at(-1)) }));
  if (begun || files.length) broken.push(`before the press the page made ${begun} programs and loaded ${files.slice(0, 4).join(', ')}`);
  said.push('nothing loaded before the press');
}

/** (?bgLoad=0: the game waits for the press, so that menu is the page's own.) */
const SCREENS = { 'a phone held sideways': [863, 360], 'a phone': [412, 839], 'a small phone held sideways': [667, 375], 'a small phone': [375, 667], 'a tablet held sideways': [1138, 712], 'a tablet': [712, 1138] };
async function finger(name) {
  const { defaultBrowserType, ...phone } = devices['Pixel 7 landscape'], broken = [];
  const context = await browser.newContext(phone), page = await context.newPage();
  const menus = async () => {
    const all = {};
    for (const [screen, [width, height]] of Object.entries(SCREENS)) { await page.setViewportSize({ width, height }); await page.waitForTimeout(300); all[screen] = await menuOf(page); }
    return all;
  };
  const open = async (search) => { await page.goto(SITE ? `${SITE}?analytics=off` : `http://127.0.0.1:${server.address().port}/${search}`, { waitUntil: 'load' }); await page.locator('#early-race').waitFor({ timeout: 30000 }); await page.waitForTimeout(1000); };
  try {
    page.on('pageerror', (error) => broken.push('page error: ' + error.message.split('\n')[0]));
    await page.addInitScript(watch, null);
    await open('?bgLoad=0');
    const own = await menus();
    await open('');
    const same = async (when) => {
      for (const [screen, now] of Object.entries(await menus())) {
        const other = [...own[screen].filter((part) => !now.includes(part)).map((part) => '- ' + part), ...now.filter((part) => !own[screen].includes(part)).map((part) => '+ ' + part)];
        if (other.length) broken.push(`${screen}, ${when}: ${other.slice(0, 6).join('; ')}`);
      }
    };
    if (!await marked(page, 'playable')) broken.push('the game does not load by itself');
    const level = await page.evaluate(() => new URLSearchParams(location.search).get('quality')); // (load-time/quality.js: the sky and the shadows go by it)
    if (level !== 'low') broken.push(`the picture level is ${level}, not low`);
    await same('the game behind it');
    if (!await page.waitForFunction(() => document.body.classList.contains('city-shown'), null, { timeout: LIMIT_S * 1000, polling: 100 }).then(() => true, () => false)) {
      broken.push(`the city was never complete: ${await page.evaluate(() => { const { waits, log = [] } = window.__fcCurtain?.info() ?? {}; return `it waits for ${waits}, before that ${log.slice(-6).map(([what, ms]) => `${what} ${ms} ms`).join(', ')}`; })}`);
    }
    await page.waitForTimeout(1000);
    await same('the city behind it');
  } catch (error) { broken.push(String(error.message).split('\n')[0]); } finally { await context.close(); }
  console.log(`${broken.length ? 'FAIL' : 'pass'} ${name}: ${Object.keys(SCREENS).length} screens${broken.length ? '\n     ' + broken.join('\n     ') : ''}`);
  return broken.length === 0;
}

const VISITS = [
  ['a visitor who presses', null, null, { init: controller }],
  ['a visitor who stays', '#early-race', (page, broken, said, context) => stays(page, context, broken, said), { search: '?board=1', init: holdsOne }],
  ['a visitor who looks round', '#drive', looksRound],
  ['a visitor who saves data', '#early-race', nothingYet, { init: savesData }],
  ['a visitor with two tabs', '#early-race', playsElsewhere, { init: `localStorage.getItem(${JSON.stringify(LOST)}) ?? localStorage.setItem(${JSON.stringify(LOST)}, ${JSON.stringify(IN_CAB)})`, after: keepsRecord }],
].filter(([name]) => name.includes(process.env.VISITOR ?? ''));
let passed = true;
for (const each of VISITS) passed = await visit(...each) && passed;
const PHONE = 'a finger in place of a mouse';
if (PHONE.includes(process.env.VISITOR ?? '')) passed = await finger(PHONE) && passed;
await browser.close();
server.close();
process.exit(passed ? 0 : 1);
