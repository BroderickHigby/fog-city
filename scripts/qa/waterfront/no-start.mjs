// What does the page say when the game cannot start, or stops? Pass or fail, on a built site (issue 485). For each fault: within
// LIMIT_S after the press the page says in plain words that the game cannot load, and offers one button to try again, which
// loads the page anew. (Or the game starts without that file.) The same when the 3D graphics go away during play.
// And when a file gets no answer at all, neither good nor bad (issue 897: a visit stood at the loading photo for 300 s): within
// SILENT_S the photo says that nothing comes, with the button, or the game starts without that file. (So long has a game too that
// starts without a refused file: a start takes a while without a graphics chip.) Where the second request for each file gets its
// answer, the game starts by itself within ONCE_S: the page asks once more only after 20 to 40 s without news, sometimes twice.
//
//   node scripts/qa/waterfront/no-start.mjs <built site, or the address of a running game>
//   ONLY=three-script,no-3d  some of the faults       SHOTS=<folder>  a picture of each message       JOBS=1  browsers side by side (2)
import { chromium, devices } from '@playwright/test';
import { serveDir } from '../../serve-waterfront.mjs';

const LIMIT_S = 20, SILENT_S = 60, ONCE_S = 180, AT_ONCE = Number(process.env.JOBS) || 2;
/** The files that do not come ("refused"), or a browser without 3D graphics. */
const FAULTS = {
  'no-3d': { no3d: true },
  'no-3d-phone': { no3d: true, phone: true },
  'grid-script': { refused: /\/assets\/grid-[^/]*\.js/ },
  'game-script': { refused: /\/assets\/game-[^/]*\.js|\/waterfront\/main\.js/ },
  'three-script': { refused: /\/assets\/three-[^/]*\.js/ },
  'late-script': { refused: /\/assets\/atmosphere-[^/]*\.js/ },
  'street-pack': { refused: /\/assets\/streets-(start|rest)-/ },
  'street-tables': { refused: /\/assets\/street-tables-(start|rest)-|\/city-assets\/tiles\/sf\/[a-z-]+\.json/ },
  models: { refused: /\.glb(\?|$)/ },
  everything: { refused: /\/(assets|city-assets)\//, afterPress: true },
  'silent-street-pack': { silent: /\/assets\/streets-start-/ },
  'silent-street-tables': { silent: /\/assets\/street-tables-start-/ },
  'silent-grades': { silent: /\/assets\/course-grades-/ },
  'silent-rest': { silent: /\/assets\/(streets|street-tables)-rest-/ },
  // (the rest of the city, once: nobody sees the photo any more when it is asked for, and it is asked for once more all the same)
  'silent-rest-once': { silent: /\/assets\/streets-rest-/, times: 1, starts: true, whole: true },
  'silent-script': { silent: /\/assets\/atmosphere-[^/]*\.js/ },
  'silent-models': { silent: /\.glb(\?|$)/ },
  'silent-roads': { silent: /\/city-assets\/tiles\/sf\/[a-z-]+\.json/ },
  // (each file without an answer once: the page asks once more by itself, and the game starts)
  'silent-once': { silent: /\/assets\/((streets|street-tables)-(start|rest)|course-grades|programs)-|\/city-assets\/tiles\/sf\/[a-z-]+\.json/, times: 1, starts: true },
  // (and once 45 s late, after the second ask has its answer)
  'silent-late': { silent: /\/assets\/((streets|street-tables)-(start|rest)|course-grades|programs)-|\/city-assets\/tiles\/sf\/[a-z-]+\.json/, times: 1, late: 45, starts: true },
  'silent-car-once': { silent: /\/foschia-[^/]*\.glb/, times: 1, starts: true },
  // (a model, too, that the page's helper has on the line before its turn: load-time/beforehand.mjs)
  'silent-models-once': { silent: /\.glb(\?|$)/, times: 1, starts: true },
  // (the load began with Options, without the photo, so many seconds before Start race: the words stand in the menu, and then on the photo)
  'silent-after-options': { silent: /\/assets\/streets-start-/, options: 0 },
  'silent-in-options': { silent: /\/assets\/streets-start-/, options: 45 },
  'silent-everything': { silent: /\/(assets|city-assets)\//, afterPress: true },
  // (a start with streets of its own, load-time/start-streets.mjs: without them it reads the whole city first)
  'own-streets': { refused: /\/assets\/(streets|street-tables)-market-/, start: 'market' },
  'silent-own-streets': { silent: /\/assets\/(streets|street-tables)-market-/, start: 'market' },
  'silent-own-streets-once': { silent: /\/assets\/(streets|street-tables)-market-/, times: 1, start: 'market', starts: true },
  'lost-3d': { lost: true, says: /graphics (paused|stopped)/i },
  // (the button A of a controller presses "Try again" too)
  'pad-silent-street-pack': { silent: /\/assets\/streets-start-/, pad: true },
  'pad-lost-3d': { lost: true, pad: true, says: /graphics stopped/i },
};
/** Words a player does not know. */
const JARGON = /web ?gl|gpu|script|module|shader|error|http|json|fetch|console|exception|undefined|null|context|asset|server|status/i;

const [dist] = process.argv.slice(2);
if (!dist) throw Error('node scripts/qa/waterfront/no-start.mjs <built site>');
const selected = (process.env.ONLY || undefined)?.split(',').map((name) => name.trim());
const names = Object.keys(FAULTS).filter((name) => !selected || selected.includes(name));
if (!names.length || selected?.some((name) => !Object.hasOwn(FAULTS, name))) {
  throw Error('Invalid ONLY selection. Choose from ' + Object.keys(FAULTS).join(', '));
}
const server = /^https?:/.test(dist) ? null : await serveDir(dist, 0, { compress: /\.(html|js|mjs|css|json|svg|bin)$/ });
const origin = server ? `http://127.0.0.1:${server.address().port}/` : dist;
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--mute-audio', '--ignore-gpu-blocklist', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });

async function tryStart(name, { no3d, phone, refused, silent, times = Infinity, late, start, starts, options, afterPress, lost, pad, whole, says = silent ? /takes longer/i : /can't load|could not load/i }) {
  const context = await browser.newContext(phone ? { ...devices['Pixel 7 landscape'] } : { viewport: { width: 1280, height: 720 } });
  try {
    const page = await context.newPage(), broken = [];
    let pressed = false, caught = 0;
    if (no3d) await page.addInitScript(() => { const real = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (kind, ...a) { return /webgl/.test(kind) ? null : real.call(this, kind, ...a); }; });
    // (the drawing itself is not the question here)
    else await page.addInitScript(() => { for (const k of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced', 'drawRangeElements']) WebGL2RenderingContext.prototype[k] = () => {}; });
    // (a test browser begins at the Ferry Building, a player's first visit at a random start)
    if (start) await page.addInitScript((start) => { localStorage.setItem('fog-city-starts.v1', JSON.stringify({ last: 'none', left: [start] })); Object.defineProperty(navigator, 'webdriver', { get: () => false }); }, start);
    if (pad) await page.addInitScript(() => {
      const none = { pressed: false, touched: false, value: 0 }, a = { ...none };
      const own = { id: 'Test controller', index: 0, connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, (_, i) => (i ? none : a)) };
      navigator.getGamepads = () => [own, null, null, null];
      window.__pressA = () => { a.pressed = true; setTimeout(() => { a.pressed = false; }, 150); };
    });
    if (refused) await page.route((url) => refused.test(url.pathname) && (pressed || !afterPress), (route) => { caught++; return route.abort('failed'); });
    // (no answer: `times` for each file, then it comes)
    const asked = new Map();
    if (silent) await page.route((url) => silent.test(url.pathname) && (pressed || !afterPress), (route) => {
      const { pathname } = new URL(route.request().url()), n = (asked.get(pathname) ?? 0) + 1;
      asked.set(pathname, n);
      if (n > times) return route.continue();
      caught++;
      if (late) setTimeout(() => route.continue().catch(() => {}), late * 1000); // (the page may be closed by then)
    });
    await page.goto(origin, { waitUntil: 'domcontentloaded' });
    const button = page.locator('#early-race'), dialog = page.locator('#game-recovery');
    await Promise.race([button.waitFor({ timeout: 30000 }), dialog.waitFor({ timeout: 30000 })]);
    if (options !== undefined) {
      const open = page.locator('#start-options');
      await open.click();
      await page.waitForTimeout(options * 1000);
      if (options > SILENT_S / 2 && !(await page.evaluate(() => ['load-slow', 'load-retry'].every((id) => document.getElementById(id)?.checkVisibility({ opacityProperty: true, visibilityProperty: true }))))) broken.push('Options does not show it');
      if (options && process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}-menu.png` });
      await open.click(); // (Back to grid)
    }
    const pressedAt = Date.now();
    pressed = true;
    if (!(await dialog.isVisible())) await button.click();
    const limit = starts ? ONCE_S : silent ? SILENT_S : LIMIT_S;
    const shows = () => page.waitForFunction((starts) => (document.getElementById('game-recovery').open || (!starts && document.getElementById('load-retry')?.checkVisibility({ opacityProperty: true, visibilityProperty: true })) ? 'told' : document.body.classList.contains('city-shown') ? 'started' : null), starts, { timeout: silent ? 1000 * limit + 5000 : LIMIT_S * 4000 })
      .then((h) => h.jsonValue(), () => null);
    let end = await shows(), from = pressedAt;
    if (lost && end === 'started') {
      from = Date.now();
      await page.evaluate(() => { document.body.classList.remove('city-shown'); document.querySelector('#world canvas').getContext('webgl2').getExtension('WEBGL_lose_context').loseContext(); });
      end = await shows();
    }
    const seconds = (Date.now() - from) / 1000;
    if (whole && end === 'started' && !(await page.waitForFunction(() => !window.__fcStartArea.info().pending, null, { timeout: ONCE_S * 1000 }).then(() => true, () => false))) broken.push('the rest of the city never came');
    // (a fault that holds nothing back proves nothing: the file has another name now, or this start does not need it)
    if ((refused || silent) && !caught) broken.push('no file was held back');
    if (end === 'started') return { seconds, text: starts ? `The game asked once more for ${[...asked.values()].filter((n) => n > 1).length} files, and started.` : 'The game started without it.', broken: seconds > Math.max(limit, SILENT_S) ? [...broken, `it took ${seconds.toFixed(0)} s`] : broken };
    if (!end) return { seconds, broken: [...broken, 'no message, last stage: ' + await page.evaluate(() => window.__fcLoad?.info?.().detail?.marks?.at(-1)?.[0])] };
    if (seconds > limit) broken.push(`the message took ${seconds.toFixed(0)} s`);
    await page.waitForTimeout(300);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
    const text = (await ((await dialog.isVisible()) ? dialog : page.locator('#load-dock')).innerText()).replace(/\s+/g, ' ').trim();
    if (!says.test(text)) broken.push('it does not say what happened');
    if (JARGON.test(text)) broken.push(`it says "${JARGON.exec(text)[0]}"`);
    // (the button is seen when nothing stands in front of it)
    const again = page.getByRole('button', { name: 'Try again' }), many = await again.count();
    if (many !== 1) broken.push(`${many} buttons to try again`);
    else {
      // (the new page comes in. Where nothing gets an answer that is asked too much: it is asked for)
      const loaded = (silent ? page.waitForRequest((request) => request.isNavigationRequest(), { timeout: 10000 }) : page.waitForEvent('domcontentloaded', { timeout: 10000 })).then(() => true, () => false);
      // (a message takes a controller's press only once it has stood a moment)
      if (pad) { await page.waitForTimeout(800); await page.evaluate(() => window.__pressA()); }
      else await again.click({ timeout: 3000 }).catch(() => broken.push('the button cannot be pressed'));
      if (!(await loaded)) broken.push('the button does not load the page anew');
    }
    return { seconds, text, broken };
  } finally { await context.close(); }
}

const results = new Map();
const queue = [...names];
await Promise.all(Array.from({ length: AT_ONCE }, async () => {
  for (let name; (name = queue.shift());) results.set(name, await tryStart(name, FAULTS[name]).catch((error) => ({ broken: [String(error.message).split('\n')[0]] })));
}));
await browser.close();
server?.close();
let failed = 0;
for (const name of names) {
  const { seconds, text, broken } = results.get(name);
  failed += Boolean(broken.length);
  console.log(`${broken.length ? 'FAIL' : 'pass'} ${name}${seconds === undefined ? '' : ` (${seconds.toFixed(1)} s)`}${broken.length ? ': ' + broken.join('; ') : ''}${text ? `\n     "${text}"` : ''}`);
}
console.log(failed ? `FAIL: ${failed} of ${names.length}` : `PASS: ${names.length} faults, each with a plain message and one way to try again`);
process.exit(failed ? 1 : 0);
