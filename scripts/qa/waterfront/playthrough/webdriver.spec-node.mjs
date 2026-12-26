// webdriver.mjs: Safari for the robots. A small WebDriver of the test's own stands in for safaridriver: it runs the scripts it
// gets in a page made of a few plain objects, so that these tests need no browser.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import test from 'node:test';
import vm from 'node:vm';
import { browserName } from './session.mjs';
import { GUARD, WATCH, callScript, keyChar, launchWebDriver, unpack, withScripts } from './webdriver.mjs';

test('the scripts come first in the head, in their order', () => {
  assert.equal(withScripts('<!doctype html><html><head lang="en"><script>1</script></head>', ['/a.js', '/b.js']), '<!doctype html><html><head lang="en"><script src="/a.js"></script><script src="/b.js"></script><script>1</script></head>');
  assert.equal(withScripts('<header></header>', ['/a.js']), '<script src="/a.js"></script><header></header>');
});

test("Playwright's key names become WebDriver's characters", () => {
  assert.equal(keyChar('w'), 'w');
  assert.equal(keyChar('Space'), ' ');
  assert.equal(keyChar('ArrowUp'), '\uE013');
  assert.equal(keyChar('Escape'), '\uE00C');
  assert.throws(() => keyChar('F13'), /No WebDriver key/);
});

test("the report names Safari as webdriver.mjs does, and Chrome as before", () => {
  assert.equal(browserName('Safari 26.2', { PLAYTHROUGH_BROWSER: 'safari' }), 'Safari 26.2');
  assert.equal(browserName('158.0', { PLAYTHROUGH_CHANNEL: 'chrome' }), 'Google Chrome 158.0');
  assert.equal(browserName('158.0', {}), 'Chromium for tests 158.0');
});

/** A page of plain objects: what WATCH and callScript use of a window. */
function standIn(href, storage) {
  const heard = new Map(), on = (type, f) => heard.set(type, [...(heard.get(type) ?? []), f]);
  const page = { addEventListener: on, document: { addEventListener: on, readyState: 'complete' }, sessionStorage: { getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, String(v)) },
    performance: { timeOrigin: Math.random() * 1e6, now: () => 1 }, location: { href }, console: { error() {} }, Object, JSON, Number, String, Promise, Error, Boolean };
  page.window = page;
  page.tell = (type, event) => (heard.get(type) ?? []).forEach((f) => f(event));
  vm.createContext(page);
  return page;
}
/** Runs a call's script as a driver does: a function body whose last argument takes the answer. */
const run = (page, script) => new Promise((done) => { page.__done = done; vm.runInContext(`(function () { ${script} })(__done)`, page); });

test('a call brings the answer, lost numbers, errors of the page and the hosts it was kept from', async () => {
  const page = standIn('http://127.0.0.1:1/?perf=1', new Map());
  vm.runInContext(WATCH, page);
  page.tell('error', { message: 'x is not defined', error: new Error('x is not defined') });
  page.console.error('A shader failed', { at: 3 });
  page.tell('securitypolicyviolation', { blockedURI: 'https://example.com' });
  let got = unpack(await run(page, callScript((a) => ({ twice: a.n * 2, speed: NaN, far: Infinity }), { n: 4 })));
  assert.deepEqual(got.value, { twice: 8, speed: NaN, far: Infinity });
  assert.deepEqual(got.seen, [['pageerror', 'x is not defined'], ['console', 'A shader failed {"at":3}'], ['blocked', 'https://example.com']]);
  assert.equal(got.crashed, false);
  got = unpack(await run(page, callScript(async () => { throw new Error('no car'); })));
  assert.equal(got.error.message, 'no car');
  assert.deepEqual(got.seen, [], 'each one is told once');
});

test('a link to a new tab is told by its address and opens nothing; a link that the game stops is not told', async () => {
  const page = standIn('http://127.0.0.1:1/', new Map());
  vm.runInContext(WATCH, page);
  const click = (link, stopped = false) => { const e = { defaultPrevented: stopped, preventDefault() { this.defaultPrevented = true; }, target: { closest: () => link } }; page.tell('click', e); return e.defaultPrevented; };
  assert.equal(click({ href: 'https://example.com/view' }), true, 'no robot leaves the game');
  click({ href: 'https://example.com/dead' }, true);
  assert.equal(click(null), false, 'a button of the game works as before');
  assert.deepEqual(unpack(await run(page, callScript(() => null))).seen, [['tab', 'https://example.com/view']]);
});

test('a page that comes again after it was left is no crash; one that the old page did not leave is', async () => {
  const storage = new Map(), load = async (leave) => {
    const page = standIn('http://127.0.0.1:1/', storage);
    vm.runInContext(WATCH, page);
    const got = unpack(await run(page, callScript(() => 1)));
    if (leave) page.tell('pagehide', {});
    return got.crashed;
  };
  assert.equal(await load(true), false, 'the first page');
  assert.equal(await load(false), false, 'after a page that was left');
  assert.equal(await load(true), true, 'after a page that was gone at once');
});

/** A WebDriver with one page, and the game's server behind it. */
async function bench() {
  const asked = [], listen = (f) => new Promise((done) => { const s = createServer(f); s.listen(0, '127.0.0.1', () => done(s)); });
  const game = await listen((req, res) => {
    asked.push([req.url, req.headers['accept-encoding'] ?? null, req.headers.range ?? null]);
    if (req.url === '/song.mp3') { res.writeHead(206, { 'content-type': 'audio/mpeg', 'content-range': 'bytes 2-3/9' }); return res.end('ng'); }
    if (req.url === '/gone.js') { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', etag: '"1"' });
    return res.end('<html><head></head><body>Fog City</body></html>');
  });
  const seen = { commands: [], page: null, sessions: 0 }, storage = new Map();
  const driver = await listen((req, res) => {
    let text = '';
    req.on('data', (d) => { text += d; }).on('end', async () => {
      const body = text ? JSON.parse(text) : null, say = (value, status = 200) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify({ value })); };
      const command = req.url.replace(/^\/session\/[^/]+/, '');
      if (req.url === '/status') return say({ ready: true });
      if (req.url === '/session') { seen.sessions++; seen.wanted = body.capabilities.alwaysMatch; return say({ sessionId: 's' + seen.sessions, capabilities: { browserVersion: '26.2' } }); }
      seen.commands.push([req.method, command, body]);
      if (command === '/url') {
        const html = await (await fetch(body.url, { headers: { accept: 'text/html' } })).text();
        seen.html = html; seen.guard = (await fetch(body.url, { headers: { accept: 'text/html' } })).headers.get('content-security-policy');
        seen.page = standIn(body.url, storage);
        for (const [, src] of html.matchAll(/<script src="([^"]+)"/g)) vm.runInContext(await (await fetch(new URL(src, body.url))).text(), seen.page);
        return say(null);
      }
      if (command === '/execute/async') return seen.dead ? say(seen.dead, 500) : say(await run(seen.page, body.script));
      if (command === '/execute/sync' && /__wd/.test(body.script)) return seen.dead?.error === 'invalid session id' ? say(seen.dead, 404) : say(seen.dead ? null : seen.page.__wd.id);
      if (command === '/execute/sync') return say(JSON.stringify([640, 400]));
      if (command === '/screenshot') return say(Buffer.from('PNG').toString('base64'));
      return say(null);
    });
  });
  const start = () => ({ on() {}, kill() { driver.close(); } });
  return { asked, seen, game: `http://127.0.0.1:${game.address().port}/`, close: () => { game.closeAllConnections(); game.close(); driver.closeAllConnections(); driver.close(); },
    launch: (kind = 'safari') => launchWebDriver(kind, { start, port: driver.address().port }) };
}

test('a page opens through the server between, with the scripts, the guard, and the game\'s own address for the runner', async () => {
  const b = await bench();
  try {
    const browser = await b.launch(), context = await browser.newContext({ viewport: { width: 640, height: 400 } }), page = await context.newPage(), told = [];
    assert.equal(browser.version(), 'Safari 26.2');
    page.on('response', (r) => told.push([r.status(), r.url()]));
    await page.addInitScript((n) => { window.mine = n; }, 7);
    await page.goto(b.game + '?perf=1', { timeout: 5000 });
    assert.equal(await page.evaluate(() => window.mine), 7);
    assert.equal(page.url(), b.game + '?perf=1');
    assert.equal(b.seen.guard, GUARD);
    assert.equal(b.asked[0][1], 'identity', 'the page comes as plain text');
    // (a song in parts goes on as it is, and a missing file is told)
    const own = new URL(b.seen.commands.find(([, c]) => c === '/url')[2].url).origin, part = await fetch(own + '/song.mp3', { headers: { range: 'bytes=2-3' } });
    assert.deepEqual([part.status, part.headers.get('content-range'), await part.text()], [206, 'bytes 2-3/9', 'ng']);
    assert.equal(b.asked.at(-1)[2], 'bytes=2-3');
    await (await fetch(own + '/gone.js')).text();
    assert.deepEqual(told, [[404, b.game + 'gone.js']]);
    await page.keyboard.press('Escape');
    assert.deepEqual(b.seen.commands.at(-1)[2].actions[0].actions.map((a) => [a.type, a.value]), [['keyDown', '\uE00C'], ['pause', undefined], ['keyUp', '\uE00C']]);
    await context.close();
    await browser.newContext().then((c) => c.newPage());
    assert.equal(b.seen.sessions, 2, 'the next page is a first visit: a session of its own');
    await browser.close();
  } finally { b.close(); }
});

test('a tab that died is told once as a crash, whatever the driver says of it; a call that failed in a page that lives is not', async () => {
  for (const [dead, crashes] of [[{ error: 'invalid session id', message: 'gone' }, 1], [{ error: 'unknown error', message: 'Could not parse script result' }, 1]]) {
    const b = await bench();
    try {
      const browser = await b.launch(), page = await (await browser.newContext()).newPage();
      let told = 0;
      page.lostStep = 1;
      page.on('crash', () => told++);
      await page.goto(b.game);
      await assert.rejects(page.evaluate(() => { throw new Error('no car'); }), /no car/);
      assert.equal(told, 0);
      b.seen.dead = dead;
      await assert.rejects(page.evaluate(() => 1), new RegExp(dead.error));
      await assert.rejects(page.evaluate(() => 1), new RegExp(dead.error));
      assert.equal(told, crashes, dead.error);
      await browser.close();
    } finally { b.close(); }
  }
});

test("the robots' own window of Safari's engine can be hidden and shown again; Safari itself cannot", async () => {
  const b = await bench(), window = spawn('bash', ['-c', 'trap "echo hidden" USR1; trap "echo shown" USR2; echo up; while :; do sleep .02; done']);
  const says = async () => String((await once(window.stdout, 'data'))[0]).trim();
  try {
    assert.equal(await says(), 'up');
    const browser = await b.launch('webkitgtk'), page = await (await browser.newContext()).newPage();
    const file = b.seen.wanted['webkitgtk:browserOptions'].args.find((a) => a.startsWith('--pid-file=')).slice(11);
    writeFileSync(file, String(window.pid)); // (webkit-window.py does this when it opens)
    for (const [hidden, word] of [[true, 'hidden'], [false, 'shown']]) {
      const said = says();
      page.setHidden(hidden);
      assert.equal(await said, word);
    }
    await browser.close();
    assert.ok(!existsSync(file));
  } finally { window.kill('SIGKILL'); b.close(); }
  const c = await bench();
  try {
    const browser = await c.launch(), page = await (await browser.newContext()).newPage();
    assert.equal(page.setHidden, undefined);
    await browser.close();
  } finally { c.close(); }
});
