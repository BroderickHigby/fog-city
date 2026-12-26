// Safari for the robots. Playwright cannot drive Safari, so this file gives session.mjs the few parts of a Playwright browser
// that it uses, over plain WebDriver (W3C, https://www.w3.org/TR/webdriver2/): the same scenarios play in
//   PLAYTHROUGH_BROWSER=safari      real Safari through safaridriver, on a Mac after `sudo safaridriver --enable`. It opens a
//                                   window: never on a machine that somebody is using.
//   PLAYTHROUGH_BROWSER=webkitgtk   WebKitGTK through WebKitWebDriver, on Linux. It is Safari's engine (page, scripts, WebGL and
//                                   Web Audio rules) with other drawing and sound underneath: right for faults, not for frame rates.
//                                   apt-get install webkit2gtk-driver xvfb gstreamer1.0-plugins-good gstreamer1.0-plugins-bad
//                                   gstreamer1.0-libav gir1.2-webkit2-4.1 gir1.2-gtk-3.0 python3-gi, then
//                                   `xvfb-run -a -s "-screen 0 1600x1200x24" node …/run.mjs …`. The window is webkit-window.py.
// What WebDriver has no command for, this file does itself:
//   - scripts before the game's own: the page comes through a small server of this file (one a page), which sends the game's
//     files on as they are and puts the scripts at the top of the HTML page's head;
//   - the page's errors and the hosts it asked for: the first of those scripts keeps them, and every call brings them along;
//   - the browser's guard (session.mjs hostGuard): the HTML page comes with a Content-Security-Policy that lets it reach its own
//     server and nothing else;
//   - a tab that crashed: Safari loads such a page again by itself, so a new page that the old one did not leave is a crash.
//   - a link that opens a new tab: it is told (the context's 'page', with the address) and not opened.
// Not here: touches and the DevTools protocol (the touch and the long scenarios play in Chrome).
import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, request as http } from 'node:http';
import { request as https } from 'node:https';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const OWN = '/__playthrough/';

const OWN_WINDOW = fileURLToPath(new URL('webkit-window.py', import.meta.url));

/** The drivers: the program, the capabilities of a session, the browser's name in a report. */
export const DRIVERS = Object.freeze({
  safari: { command: 'safaridriver', args: (port) => ['-p', String(port)], capabilities: { browserName: 'safari' }, name: 'Safari' },
  webkitgtk: { command: 'WebKitWebDriver', args: (port) => ['--port=' + port], capabilities: { browserName: 'MiniBrowser', 'webkitgtk:browserOptions': {
    binary: process.env.PLAYTHROUGH_WEBKIT ?? OWN_WINDOW, args: [] } }, name: 'WebKitGTK (the engine of Safari)' },
});

/** The keys Playwright names, as WebDriver's characters (https://www.w3.org/TR/webdriver2/#keyboard-actions). A letter is itself. */
const KEYS = { Space: ' ', Enter: '\uE006', Escape: '\uE00C', Tab: '\uE004', Backspace: '\uE003', Delete: '\uE017', Home: '\uE011', End: '\uE010', PageUp: '\uE00E', PageDown: '\uE00F',
  ArrowLeft: '\uE012', ArrowUp: '\uE013', ArrowRight: '\uE014', ArrowDown: '\uE015', Shift: '\uE008', Control: '\uE009', Alt: '\uE00A', Meta: '\uE03D' };
export function keyChar(key) {
  if (KEYS[key]) return KEYS[key];
  if ([...key].length !== 1) throw new Error(`No WebDriver key for "${key}" (webdriver.mjs KEYS)`);
  return key;
}

/** `html` with script files as the first things of its head, so that they run before every script of the page. */
export function withScripts(html, addresses) {
  const tags = addresses.map((a) => `<script src="${a}"></script>`).join('');
  const head = /<head(\s[^>]*)?>/i.exec(html);
  if (!head) return tags + html;
  const at = head.index + head[0].length;
  return html.slice(0, at) + tags + html.slice(at);
}

/** Only its own server, and what the page makes itself (blobs, data): the guard of a bot, see session.mjs launchBrowser. */
export const GUARD = "default-src 'self' blob: data: 'unsafe-inline' 'unsafe-eval'";

/** Numbers JSON has no word for (a car that lost a number must reach the checks as NaN, not as null). */
const PACK = "(k, v) => (typeof v === 'number' && !Number.isFinite(v) ? { $number: String(v) } : v)";
export const unpack = (text) => JSON.parse(text, (k, v) => (v && typeof v === 'object' && typeof v.$number === 'string' ? Number(v.$number) : v));

/**
 * The first script of every page: its errors, the hosts it was kept from, the links it opens in a new tab, and an id. A page
 * that goes leaves its id behind; a new page that finds another id there came after a crash.
 */
export const WATCH = `(() => {
  if (window.__wd) return;
  const list = [], put = (kind, text) => { if (list.length < 300) list.push([kind, String(text).slice(0, 600)]); };
  const words = (v) => { try { return typeof v === 'string' ? v : v instanceof Error ? v.message : JSON.stringify(v) ?? String(v); } catch { return String(v); } };
  addEventListener('error', (e) => { if (e.message) put('pageerror', e.error?.message ?? e.message); });
  addEventListener('unhandledrejection', (e) => put('pageerror', e.reason?.message ?? words(e.reason)));
  document.addEventListener('securitypolicyviolation', (e) => put('blocked', e.blockedURI));
  const error = console.error;
  console.error = function (...all) { put('console', all.map(words).join(' ')); return error.apply(console, all); };
  // (a link to a new tab ends here: the tab is told by its address, and no robot reaches another site)
  addEventListener('click', (e) => {
    const link = e.defaultPrevented ? null : e.target?.closest?.('a[href][target="_blank"]');
    if (link) { e.preventDefault(); put('tab', link.href); }
  });
  const id = performance.timeOrigin + '-' + performance.now();
  let crashed = false;
  try {
    const last = sessionStorage.getItem('wd-page');
    crashed = Boolean(last) && sessionStorage.getItem('wd-left') !== last;
    sessionStorage.setItem('wd-page', id);
    addEventListener('pagehide', () => { try { sessionStorage.setItem('wd-left', id); } catch { /* no storage */ } });
  } catch { /* no storage: no word on a crash */ }
  Object.defineProperty(window, '__wd', { value: { id, crashed, take: () => list.splice(0) } });
})();`;

/** The script of one call: `fn(arg)` in the page, its answer as text, with what the page kept since the last call. */
export function callScript(fn, arg) {
  return `const done = arguments[arguments.length - 1], wd = window.__wd;
const say = (o) => done(JSON.stringify({ id: wd ? wd.id : null, crashed: wd ? wd.crashed : false, href: location.href, state: document.readyState, seen: wd ? wd.take() : [], ...o }, ${PACK}));
const no = (e) => say({ error: { message: String(e && e.message || e), stack: String(e && e.stack || '').slice(0, 1200) } });
try { Promise.resolve((${typeof fn === 'function' ? String(fn) : `() => (${fn})`})(${arg === undefined ? 'undefined' : JSON.stringify(arg)})).then((value) => say({ value }), no); } catch (e) { no(e); }`;
}

/** The server between a page and the game: the game's files as they come, the HTML page with the scripts and the guard. */
function between(game, page) {
  const ask = game.protocol === 'https:' ? https : http;
  const server = createServer((req, res) => {
    if (req.url.startsWith(OWN)) {
      const script = page.scripts[Number(req.url.slice(OWN.length).replace(/\D.*$/, ''))];
      res.writeHead(script === undefined ? 404 : 200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-store' });
      return res.end(script);
    }
    const headers = { ...req.headers, host: game.host }, html = /text\/html/.test(req.headers.accept ?? '');
    // (the page itself must come whole and as plain text; a script or a model keeps its packing and its ranges)
    if (html) { headers['accept-encoding'] = 'identity'; for (const h of ['if-none-match', 'if-modified-since', 'range']) delete headers[h]; }
    for (const h of ['origin', 'referer']) if (headers[h]) headers[h] = headers[h].replace(page.origin, game.origin);
    const up = ask({ protocol: game.protocol, hostname: game.hostname, port: game.port || undefined, method: req.method, path: req.url, headers }, (from) => {
      if (from.statusCode >= 400) page.emit('response', { url: () => game.origin + req.url, status: () => from.statusCode });
      if (!html || !/^text\/html/.test(from.headers['content-type'] ?? '')) { res.writeHead(from.statusCode, from.headers); return from.pipe(res); }
      const parts = [];
      from.on('data', (d) => parts.push(d)).on('end', () => {
        const body = Buffer.from(withScripts(Buffer.concat(parts).toString('utf8'), page.scripts.map((_, i) => `${OWN}${i}.js?${page.scripts.length}`)));
        const { 'content-length': _length, 'transfer-encoding': _chunks, etag: _etag, ...rest } = from.headers;
        res.writeHead(from.statusCode, { ...rest, 'content-length': body.length, 'cache-control': 'no-store', 'content-security-policy': GUARD });
        res.end(body);
      });
    });
    up.on('error', (e) => {
      if (res.destroyed) return; // (the page went away and dropped it)
      page.emit('requestfailed', { url: () => game.origin + req.url, failure: () => ({ errorText: e.message }) });
      if (!res.headersSent) res.writeHead(502);
      res.end();
    });
    res.on('close', () => { if (!res.writableEnded) up.destroy(); });
    return req.pipe(up);
  });
  return new Promise((done, no) => { server.on('error', no); server.listen(0, '127.0.0.1', () => done(server)); });
}

class Page extends EventEmitter {
  /** `wd(method, path, body)`: a command of this page's session. */
  constructor(wd, context) {
    super();
    Object.assign(this, { wd, owner: context, scripts: [WATCH], server: null, origin: null, game: null, id: null, at: 'about:blank', state: null, dead: false });
    this.pictureType = 'png'; // (WebDriver gives no JPEG: session.picture names its file by this)
    /** The page goes behind, as another tab or window over it does (document.hidden, no frame), or comes back. Undefined where it cannot. */
    this.setHidden = context?.browser?.setHidden ?? undefined;
    const held = [], act = (id, type, more, actions) => this.wd('POST', '/actions', { actions: [{ type, id, ...more, actions }] });
    const key = (type, name) => act('keys', 'key', {}, [{ type, value: keyChar(name) }]);
    this.keyboard = {
      down: async (name) => { held.push(name); await key('keyDown', name); },
      up: async (name) => { held.splice(held.indexOf(name), 1); await key('keyUp', name); },
      press: (name, { delay = 0 } = {}) => act('keys', 'key', {}, [{ type: 'keyDown', value: keyChar(name) }, { type: 'pause', duration: delay }, { type: 'keyUp', value: keyChar(name) }]),
      type: async (text, { delay = 0 } = {}) => { for (const c of text) await this.keyboard.press(c, { delay }); },
    };
    let from = { x: 0, y: 0 };
    const mouse = (actions) => act('mouse', 'pointer', { parameters: { pointerType: 'mouse' } }, actions);
    const to = (x, y) => ({ type: 'pointerMove', duration: 0, origin: 'viewport', x: Math.round(x), y: Math.round(y) });
    this.mouse = {
      move: async (x, y, { steps = 1 } = {}) => {
        const was = from; from = { x, y };
        await mouse(Array.from({ length: steps }, (_, i) => to(was.x + (x - was.x) * (i + 1) / steps, was.y + (y - was.y) * (i + 1) / steps)));
      },
      down: () => mouse([{ type: 'pointerDown', button: 0 }]),
      up: () => mouse([{ type: 'pointerUp', button: 0 }]),
      click: async (x, y) => { from = { x, y }; await mouse([to(x, y), { type: 'pointerDown', button: 0 }, { type: 'pointerUp', button: 0 }]); },
    };
  }

  context() { return this.owner; }
  /** The page's address as the runner knows it (the game's own server, not the one between). */
  url() { return this.at; }
  async addInitScript(script, arg) {
    this.scripts.push(typeof script === 'function' ? `(${script})(${arg === undefined ? '' : JSON.stringify(arg)});` : String(script));
  }

  async goto(address, { timeout = 120000 } = {}) {
    const url = new URL(address);
    if (this.game && this.game.origin !== url.origin) throw new Error(`One page plays one game: ${this.game.origin}, not ${url.origin}`);
    if (!this.server) {
      this.game = url;
      this.server = await between(url, this);
      this.origin = `http://127.0.0.1:${this.server.address().port}`;
    }
    this.id = null; // (the next page is asked for: no crash)
    this.moving = true;
    await this.wd('POST', '/timeouts', { pageLoad: timeout, script: 600000 });
    await this.wd('POST', '/url', { url: address.replace(url.origin, this.origin) });
    await this.evaluate(() => null);
    this.moving = false;
  }

  /** `fn(arg)` in the page: its answer, or the error it threw. What the page kept since the last call is given to the listeners. */
  async evaluate(fn, arg) {
    let got;
    try { got = unpack(await this.wd('POST', '/execute/async', { script: callScript(fn, arg), args: [] })); }
    catch (e) {
      if (!this.dead && !/^(javascript error|script timeout)/.test(e.message) && await this.lost()) { this.dead = true; this.emit('crash'); }
      throw e;
    }
    const known = this.id;
    Object.assign(this, { id: got.id, state: got.state, at: this.game ? got.href.replace(this.origin, this.game.origin) : got.href });
    for (const [kind, text] of got.seen) {
      if (kind === 'pageerror') this.emit('pageerror', new Error(text));
      else if (kind === 'blocked') this.emit('request', { url: () => (/^\w+:/.test(text) ? text : `https://${text}`) });
      else if (kind === 'tab') this.owner.emit('page', { url: () => text, close: async () => {} });
      else this.emit('console', { type: () => 'error', text: () => text });
    }
    if (known !== got.id && got.crashed && !this.moving) this.emit('crash');
    if (got.error) { const e = new Error(got.error.message); e.stack = `${e.message}\n${got.error.stack}`; throw e; }
    return got.value;
  }

  /**
   * Is the page gone for good? Asked when the driver could not answer a call: the engine's process ended (a machine without
   * memory), and what stands in the window now is no page of the game. Between two pages of the game that lasts a moment.
   */
  async lost() {
    for (let i = 0; i < 20; i++) {
      const id = await this.wd('POST', '/execute/sync', { script: 'return window.__wd ? window.__wd.id : null;', args: [] }).catch((e) => (/^(invalid session id|no such window)/.test(e.message) ? undefined : null));
      if (id) return false;
      if (id === undefined) return true;
      await sleep(this.lostStep ?? 500);
    }
    return true;
  }

  /** The next page is there (the game loads itself again after a change of the graphics quality). */
  async waitForEvent(name, { timeout = 30000 } = {}) {
    if (name !== 'domcontentloaded') throw new Error(`webdriver.mjs waits for no "${name}"`);
    const was = this.id, end = Date.now() + timeout;
    for (;;) {
      await this.evaluate(() => null).catch(() => {}); // (between two pages no call is answered)
      if (this.id && this.id !== was && this.state !== 'loading') return;
      if (Date.now() > end) throw new Error(`Timeout ${timeout}ms: no new page`);
      await sleep(200);
    }
  }

  /** The window so large that the page has this size. */
  async setViewportSize({ width, height }) {
    let w = width, h = height;
    for (let i = 0; i < 3; i++) {
      await this.wd('POST', '/window/rect', { x: 0, y: 0, width: w, height: h });
      await sleep(250);
      const [iw, ih] = JSON.parse(await this.wd('POST', '/execute/sync', { script: 'return JSON.stringify([innerWidth, innerHeight]);', args: [] }));
      if (iw === width && ih === height) return;
      w += width - iw; h += height - ih;
    }
  }

  async screenshot({ path = null, timeout = 30000 } = {}) {
    let timer;
    const late = new Promise((_, no) => { timer = setTimeout(() => no(new Error(`Timeout ${timeout}ms: no picture`)), timeout); });
    try {
      const png = Buffer.from(await Promise.race([this.wd('GET', '/screenshot'), late]), 'base64');
      if (path) writeFileSync(path, png);
      return png;
    } finally { clearTimeout(timer); }
  }

  async exposeBinding() { throw new Error('Safari has no touches here: a touch scenario plays in Chrome'); }
}

/** One window of the browser. 'page': a link that opens a tab was chosen (the tab itself stays closed, see WATCH). */
class Context extends EventEmitter {
  constructor(browser, options) { super(); this.browser = browser; this.options = options; this.page = null; }
  async newPage() {
    if (this.page) throw new Error('One page a context');
    const id = await this.browser.takeSession();
    this.page = new Page((method, path, body) => this.browser.wd(method, `/session/${id}${path}`, body), this);
    this.session = id;
    if (this.options.viewport) await this.page.setViewportSize(this.options.viewport);
    return this.page;
  }
  async newCDPSession() { throw new Error('Safari has no DevTools protocol: this scenario plays in Chrome'); }
  async close() {
    if (!this.session) return;
    const id = this.session;
    this.session = null;
    this.page.server?.closeAllConnections?.();
    this.page.server?.close();
    await this.browser.wd('DELETE', `/session/${id}`).catch(() => {});
    if (!this.page.dead) this.page.emit('close');
  }
}

/** Start the driver and one session of its browser. Each session is a first visit: an empty profile. (`start` and `port`: a test's own driver.) */
export async function launchWebDriver(kind, { env = process.env, start = spawn, port = null } = {}) {
  const driver = DRIVERS[kind];
  if (!driver) throw new Error(`PLAYTHROUGH_BROWSER is ${Object.keys(DRIVERS).join(' or ')}, not "${kind}"`);
  port ??= await freePort();
  // (our own window writes who it is into a file, so that it can be hidden: Page setHidden)
  const options = driver.capabilities['webkitgtk:browserOptions'], place = options?.binary === OWN_WINDOW ? mkdtempSync(path.join(tmpdir(), 'fogcity-window-')) : null;
  const pidFile = place && path.join(place, 'pid');
  const capabilities = place ? { ...driver.capabilities, 'webkitgtk:browserOptions': { ...options, args: [...options.args, '--pid-file=' + pidFile] } } : driver.capabilities;
  let failed = null;
  const child = start(driver.command, driver.args(port), { stdio: ['ignore', 'ignore', 'inherit'], env });
  child.on('error', (e) => { failed = new Error(`${driver.command} did not start: ${e.message}`); });
  const wd = async (method, path, body) => {
    const r = await fetch(`http://127.0.0.1:${port}${path}`, { method, headers: { 'content-type': 'application/json' }, body: method === 'POST' ? JSON.stringify(body ?? {}) : undefined });
    const answer = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`${answer.value?.error ?? r.status}: ${String(answer.value?.message ?? '').slice(0, 400)} (${method} ${path.replace(/^\/session\/[^/]+/, '')})`);
    return answer.value;
  };
  for (let i = 0; ; i++) {
    if (failed) throw failed;
    try { await wd('GET', '/status'); break; } catch (e) { if (i > 80) { child.kill(); throw e; } await sleep(250); }
  }
  let waiting = null, version = '';
  const session = async () => {
    const made = await wd('POST', '/session', { capabilities: { alwaysMatch: capabilities } });
    version = made.capabilities?.browserVersion ?? '';
    return made.sessionId;
  };
  try { waiting = await session(); } catch (e) { child.kill(); throw e; }
  const contexts = new Set();
  const browser = {
    wd,
    version: () => `${driver.name} ${version}`.trim(),
    /** Hides the browser's window, or shows it again. Null where it cannot be done. */
    setHidden: place ? (on) => process.kill(Number(readFileSync(pidFile, 'utf8')), on ? 'SIGUSR1' : 'SIGUSR2') : null,
    async takeSession() { const id = waiting ?? await session(); waiting = null; return id; },
    async newContext(options = {}) { const c = new Context(browser, options); contexts.add(c); return c; },
    async close() {
      for (const c of contexts) await c.close();
      if (waiting) await wd('DELETE', `/session/${waiting}`).catch(() => {});
      child.kill();
      if (place) rmSync(place, { recursive: true, force: true });
    },
  };
  return browser;
}

function freePort() {
  return new Promise((done, no) => {
    const s = createServer();
    s.on('error', no);
    s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => done(port)); });
  });
}
