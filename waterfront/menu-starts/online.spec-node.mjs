import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { deferRenderer } from './defer.mjs';
import { isAsked } from './asked.mjs';
import { appsHelp, offerPlatforms, prepareOnline, cityLoadMs, loadsBehindMenu, pressedMs, waitedMs } from './online.js';

test('a normal browser or shared campaign link gets a choice, a deep link or app still opens directly', () => {
  const here = (q, ua, scheme = 'https:') => offerPlatforms(scheme, new URLSearchParams(q), ua);
  assert.ok(here(''));
  assert.ok(here('analytics=off&mp=0&board=0&mute=1&quality=high', '', 'http:'));
  assert.ok(here('utm_source=friend&fbclid=1', 'iPhone AppleWebKit Mobile Safari'));
  assert.ok(here('ref=launch', 'Macintosh AppleWebKit Chrome Safari'));
  assert.ok(here('bgLoad=0'), 'the menu waits for a press there, as for somebody who saves data');
  assert.ok(here('joinedPrograms=1'), 'a pair of first visits on a Mac compares the two kinds of graphics programs behind the same menu');
  for (const q of ['sight=sutro-baths', 'view=marina', 'photo=1', 'room=1', 'opening=1',
    'enter=car', 'perf=1', 'reviewCamera=1', 'trailer=1', 'fly=1']) assert.equal(here(q), false, q);
  assert.equal(here('analytics=off', '', 'fogcity-game:'), false);
  for (const ua of ['iPhone AppleWebKit Mobile', 'iPad AppleWebKit', 'Macintosh AppleWebKit']) {
    assert.equal(here('', ua), false);
  }
});

test('an Android phone is offered neither the Mac app nor the iPhone app', () => {
  assert.equal(appsHelp('Mozilla/5.0 (Linux; Android 16; Pixel 9) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36'), false);
  for (const ua of ['Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit Safari', 'Mozilla/5.0 (Macintosh) Safari', 'Mozilla/5.0 (Windows NT 10.0) Chrome', '']) assert.ok(appsHelp(ua), ua);
  const page = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(page, /getElementById\('recovery-mac'\)\.hidden = .*\/Android\/\.test\(navigator\.userAgent\)/);
});

test('the public build holds the game and every module preload in one template', () => {
  const grid = '<script type="module" crossorigin src="./assets/grid-a1.js"></script>';
  const game = '<script type="module" crossorigin src="./assets/game-b_2.js"></script>';
  const preload = '<link rel="modulepreload" crossorigin href="./assets/three.core-c3.js">';
  const css = '<link rel="stylesheet" href="./assets/game-c3.css">';
  const html = '<head>' + grid + game + preload + css + '</head>';
  const result = deferRenderer(html);
  const [first, template] = result.split('<template id="play-assets">');
  assert.equal(first, '<head>' + grid + css);
  assert.equal(template.trim(), game + '\n' + preload + '\n</template>\n</head>');
  for (const broken of [html.replace(grid, ''), html.replace(game, ''), html.replace(game, game + game)]) {
    assert.throws(() => deferRenderer(broken));
  }
});

test('with the background load off (?bgLoad=0), Start race and Options start one download, exclude chooser time and silence audio after failure', t => {
  const script = new EventTarget(), options = new EventTarget();
  const assets = { isConnected: true, remove() { this.isConnected = false; } };
  const classes = new Set(), events = [];
  const elements = {
    'start-options': options, 'play-assets': assets, platforms: {},
    intro: { classList: {
      toggle(name, on) { if (on) classes.add(name); else classes.delete(name); },
      remove(name) { classes.delete(name); },
    } },
  };
  globalThis.document = {
    importNode: () => ({ querySelector: () => script }),
    head: { append() { events.push('modules'); } },
  };
  globalThis.window = {
    dispatchEvent(e) { events.push(e.type); },
    __fcStartPacks() { events.push('streets'); },
    __fcShowFailure() { events.push('reload'); },
  };
  t.after(() => { delete globalThis.document; delete globalThis.window; });
  const now = t.mock.method(performance, 'now', () => 30_000);
  const online = prepareOnline(id => elements[id], true, () => events.push('cancel'), { behind: false });
  assert.equal(cityLoadMs(), 30_000, 'no offset for immediate starts');
  online.choose(true);
  assert.deepEqual(events, []);
  assert.ok(classes.has('choosing'));
  online.choose(false);
  assert.equal(cityLoadMs(), 0);
  assert.equal(classes.has('choosing'), false);
  now.mock.mockImplementation(() => 32_000);
  online.choose(true);
  options.dispatchEvent(new Event('click'));
  online.choose(false);
  assert.equal(cityLoadMs(), 2000, 'a second gesture cannot reset the warm-up budget');
  script.dispatchEvent(new Event('error'));
  assert.deepEqual(events, ['fc-play', 'streets', 'modules', 'cancel', 'reload'], 'the visit begins with the press, and only once');
});

/** The start menu of a web visit, whose clock says `at`. */
function aMenu(t, options) {
  const script = new EventTarget(), start = new EventTarget(), events = [], page = { at: 1_500, events, start };
  const assets = { isConnected: true, content: 'the game', remove() { this.isConnected = false; } };
  const elements = { 'start-options': start, 'play-assets': assets, platforms: {}, intro: { classList: { toggle() {}, remove() {} } } };
  globalThis.document = { importNode: () => ({ querySelector: () => script }), head: { append() { events.push('modules'); } } };
  globalThis.window = Object.assign(new EventTarget(), { __fcStartPacks() { events.push('streets'); }, __fcAskPacks() { events.push('packs'); }, __fcShowFailure() { events.push('message'); } });
  window.addEventListener('fc-play', () => events.push('visit'));
  t.after(() => { delete globalThis.document; delete globalThis.window; });
  t.mock.method(performance, 'now', () => page.at);
  page.online = prepareOnline(id => elements[id], true, () => {}, { behind: true, later: fn => { page.painted = fn; }, ...options });
  page.fails = () => script.dispatchEvent(new Event('error'));
  return page;
}

// Issue 744 (owner, 2026-12-29): the game loads behind the menu. Start race then only shows the loading picture over what is still missing: one download either way.
test('the game loads behind the menu, and Start race then starts no second download', t => {
  let begin = null;
  const page = aMenu(t, { ahead: run => { begin = run; } }), { events, online } = page;
  assert.deepEqual([events, window.__fcVisit], [[], undefined], 'nothing before the menu has painted');
  page.painted();
  assert.deepEqual(events, ['visit'], 'the visit begins with the load (load-time/quality.js), and the first page works ahead');
  assert.equal(window.__fcVisit, true, 'a part of the page that comes after this word knows it too: the picture level is fixed then');
  assert.equal(cityLoadMs(2_500), 1_000, 'the load clock starts with the background load');
  begin();
  assert.deepEqual(events, ['visit', 'packs', 'modules'], 'then the game itself');
  assert.deepEqual([isAsked(), waitedMs(9_000)], [false, 0], 'and nobody waits for it');
  page.at = 9_000;
  online.choose(false);
  assert.deepEqual([isAsked(), pressedMs, waitedMs(9_300)], [true, 9_000, 300]);
  page.at = 11_000;
  page.start.dispatchEvent(new Event('click'));
  online.ask();
  begin();
  assert.deepEqual(events, ['visit', 'packs', 'modules', 'streets'], 'Start race, Options and another start add no download');
  assert.equal(pressedMs, 9_000, 'the wait counts from the first press');
});

test('what goes wrong behind the menu is said after the press', async t => {
  const page = aMenu(t), task = () => new Promise((go) => { setTimeout(go, 0); });
  page.painted();
  page.fails();
  await task();
  assert.equal(page.events.includes('message'), false);
  page.online.choose(false);
  await task(); await task();
  assert.deepEqual(page.events.slice(-1), ['message']);
});

test('a press before the first page is through with what it makes ahead runs the game at once, and once', t => {
  for (const press of ['choose', 'ask']) {
    let begin = null;
    const page = aMenu(t, { ahead: run => { begin = run; } });
    page.painted();
    page.online[press](false);
    begin();
    assert.deepEqual(page.events, ['visit', 'streets', 'modules'], press);
    t.mock.restoreAll();
  }
  // (and before the menu's first idle moment)
  const page = aMenu(t);
  page.online.choose(false);
  page.painted();
  assert.deepEqual(page.events, ['visit', 'streets', 'modules']);
});

// (On a line of 12 Mbit/s a press right after the menu's first paint left the graphics chip idle for 4.8 s, until the game's code was in.)
test('what goes on beside the page begins once, with the load or with a press that comes sooner', t => {
  const orders = { 'the page is complete first': page => { page.painted(); page.online.choose(false); }, 'the press comes first': page => { page.online.choose(false); page.painted(); } };
  for (const [name, order] of Object.entries(orders)) {
    const before = [], page = aMenu(t, { beside: () => before.push([...page.events]) });
    order(page);
    assert.equal(before.length, 1, name);
    assert.ok(before[0].includes('visit') && !before[0].includes('modules'), name + ': the picture level is fixed, and the game goes on with what it finds');
    t.mock.restoreAll();
  }
  let begun = 0;
  aMenu(t, { behind: false, beside: () => { begun++; } }).online.choose(false);
  assert.equal(begun, 0, '?bgLoad=0, or a visitor who saves data');
});

test('a page that cannot work ahead runs the game behind the menu all the same', t => {
  const page = aMenu(t);
  page.painted();
  assert.deepEqual(page.events, ['visit', 'packs', 'modules']);
});

test('the background load is on unless the address or the browser asks to save it', () => {
  assert.equal(loadsBehindMenu(new URLSearchParams(''), {}), true);
  assert.equal(loadsBehindMenu(new URLSearchParams('bgLoad=0'), {}), false);
  assert.equal(loadsBehindMenu(new URLSearchParams(''), { connection: { saveData: true } }), false);
});

// The iPhone app in TestFlight is still the full city, which asks a phone for more memory than it has. The link comes back
// when the small race (waterfront/phone-race) is there.
test('the website does not send a phone to the old test app, and the start menu has all its parts', () => {
  const read = (file) => readFileSync(new URL(file, import.meta.url), 'utf8');
  const page = read('../index.html');
  for (const [name, html] of [['index.html', page], ['mac/index.html', read('../mac/index.html')]]) assert.doesNotMatch(html, /testflight/i, name);
  const parts = [...read('online.js').matchAll(/\$\('([\w-]+)'\)/g)].map(([, id]) => id).filter((id) => id !== 'play-assets'); // (deferRenderer writes that one)
  assert(parts.includes('platforms') && parts.includes('start-options'));
  for (const id of parts) assert.match(page, new RegExp(`id="${id}"`), id);
  assert.match(page, /id="download-mac"/, 'a computer is still offered the Mac app');
});
