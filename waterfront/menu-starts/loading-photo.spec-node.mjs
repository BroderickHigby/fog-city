// The loading photo (loading-photo.mjs): the start's picture alone while the city loads, then a fade into the game.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { FADE_MS, attachLoadingPhoto, coverGame, inLoadingPhoto, opensAtOnce, photoGone, plainStart, startLoadingPhoto } from './loading-photo.mjs';
import { offerPlatforms } from './online.js';
import { OPENING_START, STILL_LOOKS, STILL_PREVIEW, STILL_SIZES, STILL_STARTS, pickStart, startStill, stillFile, stillSize } from './pick.mjs';
import { startingWeatherFor } from '../art/presets.js';
import { CAR_KEY, DEFAULT_CAR, PLAYER_CARS, playerCar } from '../player-car.mjs';

const read = (file) => readFileSync(new URL(file, import.meta.url), 'utf8');
const html = read('../index.html'), css = read('../style.css');
const q = (s) => new URLSearchParams(s);

const UA = {
  iphoneApp: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148',
  ipadApp: 'Mozilla/5.0 (iPad; CPU OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148',
  macApp: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)',
  iphoneSafari: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1',
  chrome: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36',
  firefox: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:140.0) Gecko/20100101 Firefox/140.0',
};

/** A small stand-in for the page: elements with classes, attributes and children. */
function page({ src = './assets/race-grid-day-AAAA.webp', classes = [] } = {}) {
  const byId = new Map();
  const element = (id = '') => {
    const set = new Set(), attributes = new Map();
    const el = {
      id, style: {}, dataset: {}, hidden: false, parentElement: null, children: [],
      classList: { add: (...c) => c.forEach((k) => set.add(k)), remove: (...c) => c.forEach((k) => set.delete(k)), contains: (c) => set.has(c) },
      getAttribute: (k) => attributes.get(k) ?? null,
      setAttribute: (k, v) => attributes.set(k, String(v)),
      removeAttribute: (k) => attributes.delete(k),
      append(child) { child.parentElement = el; el.children.push(child); if (child.id) byId.set(child.id, child); },
      after(next) { el.next = next; if (next.id) byId.set(next.id, next); },
    };
    if (id) byId.set(id, el);
    return el;
  };
  const root = element(), body = element(), view = element('loading-view');
  if (src) view.setAttribute('src', src);
  for (const c of classes) root.classList.add(c);
  const doc = { documentElement: root, body, getElementById: (id) => byId.get(id) ?? null, createElement: () => element() };
  return { doc, root, body, view, element, byId };
}

function attach(p, options = {}) {
  const timers = [];
  const photo = attachLoadingPhoto({ doc: p.doc, view: p.view, later: (fn, ms) => timers.push({ fn, ms }), ...options });
  return { photo, timers };
}

test('the photo is alone from the moment the city is asked for, fades when the game shows, and lets go of its pixels', () => {
  const p = page(), retry = p.element('load-retry'), bar = p.element('load-bar');
  const { photo, timers } = attach(p);
  assert.equal(inLoadingPhoto(p.doc), false, 'the menu waits for the platform choice');
  assert.equal(startLoadingPhoto(), true, 'online.js starts the photo of the page');
  assert.equal(photo.state(), 'on');
  assert.equal(inLoadingPhoto(p.doc), true);
  assert.deepEqual(p.byId.get('load-dock').children, [bar, retry], 'the bar that was there already moves under the photo, with the button to load again');
  assert.equal(photo.start(), false, 'one photo a page');

  photo.finish(true);
  assert.equal(photo.state(), 'out');
  assert.ok(p.root.classList.contains('loading-photo-out') && !p.root.classList.contains('loading-photo'));
  assert.equal(photoGone(p.doc), false, 'a race does not count while the photo still fades');
  assert.equal(p.view.getAttribute('src'), './assets/race-grid-day-AAAA.webp', 'the picture stays for the fade');
  assert.equal(timers.length, 1);
  assert.ok(timers[0].ms >= FADE_MS);
  timers[0].fn();
  assert.equal(photo.state(), 'done');
  assert.ok(p.view.hidden);
  assert.equal(p.view.getAttribute('src'), null, 'the browser can drop the decoded picture');
  assert.ok(!p.root.classList.contains('loading-photo-out'));
  assert.equal(photoGone(p.doc), true);
  photo.finish(true);
  assert.equal(timers.length, 1, 'one fade');
});

test('a race or a jump to another place brings the same picture back until that place is ready', () => {
  const p = page();
  Object.defineProperty(p.view, 'src', { set: (v) => p.view.setAttribute('src', v) });
  const { photo, timers } = attach(p);
  photo.start();
  photo.finish(true);
  timers.shift().fn();
  assert.equal(coverGame(), true);
  assert.equal(coverGame(), false, 'it is in front already');
  assert.equal(p.view.getAttribute('src'), './assets/race-grid-day-AAAA.webp', 'the picture of the start');
  assert.ok(!p.view.hidden && inLoadingPhoto(p.doc) && p.root.classList.contains('loading-photo-again'));
  photo.finish(true);
  assert.equal(photo.state(), 'out');
  // (a race started again within the fade: the end of the first fade must not take the picture away)
  assert.equal(coverGame(), true);
  timers.shift().fn();
  assert.ok(photo.state() === 'on' && !p.view.hidden && p.view.getAttribute('src'));
  photo.finish(true);
  timers.shift().fn();
  assert.ok(photo.state() === 'done' && p.view.hidden && !p.root.classList.contains('loading-photo-again') && !p.root.classList.contains('loading-photo-out'));
  attach(page({ src: null }));
  assert.equal(coverGame(), false, 'a page with no picture');
  attach(page(), { off: true });
  assert.equal(coverGame(), false, '?loadingPhoto=0');
});

test('a start that fails brings the menu back and keeps the picture behind the message', () => {
  const p = page();
  const { photo, timers } = attach(p);
  photo.start();
  photo.finish(false);
  assert.equal(photo.state(), 'done');
  assert.ok(!inLoadingPhoto(p.doc) && !p.root.classList.contains('loading-photo-out'));
  assert.ok(p.view.getAttribute('src') && !p.view.hidden);
  assert.equal(timers.length, 0);
});

test('no photo mode without a picture, with ?loadingPhoto=0, or once the game is there; the picture still goes when the game shows', () => {
  for (const [p, options] of [[page({ src: null, classes: ['loading-photo'] }), {}], [page({ classes: ['loading-photo'] }), { off: true }]]) {
    const { photo } = attach(p, options);
    assert.ok(!inLoadingPhoto(p.doc), 'the class of the page\'s first script goes again');
    assert.equal(photo.start(), false);
    photo.finish(true);
    assert.equal(photo.state(), 'done');
    assert.ok(p.view.hidden);
  }
  const late = page();
  late.body.classList.add('city-shown');
  assert.equal(attach(late).photo.start(), false);
});

test('the photo of the page\'s first script has its place for the bar at once', () => {
  const p = page({ classes: ['loading-photo'] });
  attach(p);
  assert.ok(p.byId.get('load-dock'));
  assert.equal(inLoadingPhoto(p.doc), true);
});

const FIRST_SCRIPT = /<img id="loading-view"[^>]*>\s*<script>([\s\S]*?)<\/script>/.exec(html)?.[1];
const FIRST_STILL = { wide: './wide.webp', phone: './phone.webp', preview: 'data:image/webp;base64,AAAA',
  cars: { taxi: { wide: './taxi.webp', phone: './taxi.phone.webp', preview: 'data:image/webp;base64,BBBB' } } };

/** index.html's first script on a page of its own. */
function firstScript({ search = '', ua = UA.chrome, protocol = 'https:', size: [width, height] = [1440, 900], still = FIRST_STILL, shell = null, storage = { getItem: () => null } } = {}) {
  assert.ok(FIRST_SCRIPT, 'a script right after the picture');
  const p = page({ src: null }), timers = [];
  if (shell) p.root.dataset.fogCityShell = shell;
  Object.defineProperty(p.view, 'src', { set: (v) => p.view.setAttribute('src', v) });
  vm.runInNewContext(FIRST_SCRIPT, { window: { __fcFirstStill: still }, document: p.doc, location: { search, protocol },
    navigator: { userAgent: ua }, screen: { width, height }, URLSearchParams, setTimeout: (fn, ms) => timers.push({ fn, ms }), localStorage: storage });
  return { ...p, timers };
}

test('the raw words of the menu stay out of sight until the menu script has placed them', () => {
  const { root, timers } = firstScript();
  assert.equal(root.classList.contains('menu-coming'), true);
  assert.match(read('../style.css'), /html\.menu-coming #intro \{ visibility: hidden; \}/);
  assert.match(read('./grid.js'), /documentElement\.classList\.remove\('menu-coming'\)/);
  // Without that script the words come by themselves, and an unbundled page never hides them.
  assert.deepEqual(timers.map((t) => t.ms), [4000]);
  timers[0].fn();
  assert.equal(root.classList.contains('menu-coming'), false);
  assert.equal(firstScript({ still: null }).root.classList.contains('menu-coming'), false);
});

test('the sharp picture comes in one piece over the soft one', () => {
  for (const end of ['onload', 'onerror']) {
    const { view } = firstScript();
    assert.equal(view.style.objectPosition, '-200vw 0', 'beside the screen until it is complete');
    view[end]();
    assert.equal(view.style.objectPosition, '');
  }
  assert.equal(firstScript({ search: '?weather=night' }).view.style.objectPosition, undefined, 'the menu script sets the other pictures');
});

test('the first script of index.html picks what the menu script picks', () => {
  const first = FIRST_STILL;
  const run = (search, ua, protocol, size, still = first, shell = null) => {
    const p = firstScript({ search, ua, protocol, size, still, shell });
    return { src: p.view.getAttribute('src'), photo: p.root.classList.contains('loading-photo'), soft: p.view.style.background ?? null };
  };
  const screens = [[402, 874], [874, 402], [430, 932], [744, 1133], [1440, 900], [0, 0]];
  const searches = ['', '?analytics=off', '?analytics=off&quality=low&texMax=256&raceCars=8', '?utm_source=x&ref=y&mute=1', '?weather=night',
    '?view=marina', '?perf=1', '?opening=0', '?sight=coit-tower', '?loadingPhoto=0', '?enter=driver'];
  for (const search of searches) for (const [name, ua] of Object.entries(UA)) for (const protocol of ['https:', 'fogcity-game:']) for (const size of screens) {
    const got = run(search, ua, protocol, size), params = q(search), at = `${search} ${name} ${protocol} ${size}`;
    const plain = plainStart(params);
    assert.equal(got.src, plain ? first[stillSize(Math.min(...size))] : null, at);
    assert.equal(got.soft, plain ? `center / cover url("${first.preview}")` : null, at);
    // The build's picture is the opening grid in the opening's own light: right for every plain start.
    if (plain) assert.deepEqual([pickStart(params).id, startingWeatherFor(params)], [OPENING_START, startingWeatherFor(q(''))], at);
    // Alone at once in an app only: there the page never stops at the platform choice, which the photo would hide.
    assert.equal(got.photo, opensAtOnce(protocol, ua), at);
    if (got.photo) assert.equal(offerPlatforms(protocol, params, ua), false, at);
    assert.equal(got.photo, protocol === 'fogcity-game:' || name.endsWith('App'), at);
  }
  assert.deepEqual(run('', UA.iphoneApp, 'fogcity-game:', [402, 874], null), { src: null, photo: false, soft: null }, 'an unbundled page leaves it to the menu script');
  assert.deepEqual(run('', UA.iphoneApp, 'fogcity-game:', [402, 874], first, 'ios'), { src: first.phone, photo: true, soft: null }, 'the app shows its own sharp copy under the page');
});

test('the first picture has the car the player chose in the garage', () => {
  const src = (storage) => firstScript({ storage }).view.getAttribute('src');
  // What the build writes: the default car's pictures on top, every other car's by its id.
  assert.deepEqual(PLAYER_CARS.filter((car) => car !== DEFAULT_CAR), Object.keys(FIRST_STILL.cars));
  for (const saved of [null, ...PLAYER_CARS, 'batmobile']) {
    const storage = { getItem: (key) => (key === CAR_KEY ? saved : null) }, car = playerCar(q(''), storage);
    assert.equal(src(storage), (FIRST_STILL.cars[car] ?? FIRST_STILL).wide, String(saved));
  }
  const { view } = firstScript({ storage: { getItem: () => 'taxi' }, size: [874, 402] });
  assert.equal(view.getAttribute('src'), './taxi.phone.webp');
  assert.match(view.style.background, /BBBB/, 'the soft first view too');
  // A private window without storage: the game's own car.
  assert.equal(src({ getItem() { throw Error('denied'); } }), FIRST_STILL.wide);
});

test('every start has its picture in every light and size, with every car, wide enough for a phone held sideways', () => {
  const menu = read('./index.js');
  const dir = fileURLToPath(new URL('./stills/', import.meta.url));
  for (const car of PLAYER_CARS) for (const id of STILL_STARTS) for (const look of STILL_LOOKS) for (const [size, [w, h]] of Object.entries(STILL_SIZES)) {
    const file = stillFile(id, look, size, car);
    assert.ok(existsSync(dir + file), file);
    assert.ok(menu.includes(`'${file}': new URL('./stills/${file}', import.meta.url).href`), 'index.js ships ' + file);
    assert.deepEqual(webpSize(readFileSync(dir + file)), [w, h], file);
  }
  assert.equal(startStill(OPENING_START, 'golden', 'phone'), 'race-grid-golden.phone.webp');
  // The opening's soft first view goes into the page itself (build.mjs).
  for (const car of PLAYER_CARS) for (const look of STILL_LOOKS) {
    const preview = readFileSync(dir + stillFile(OPENING_START, look, 'preview', car));
    assert.deepEqual(webpSize(preview), [...STILL_PREVIEW], look);
    assert.ok(preview.length < 600, look + ': ' + preview.length + ' bytes in the page');
  }
  // An iPhone 17 Pro screen is 874 x 402: the picture's sides are cut, never its height.
  for (const [w, h] of Object.values(STILL_SIZES)) assert.ok(w / h >= 874 / 402);
  assert.ok(STILL_SIZES.phone[0] * STILL_SIZES.phone[1] <= 1280 * 720 * 1.02, 'a phone decodes no more than the pictures of 2026-12-13');
});

test('the style sheet fades for as long as the script waits', () => {
  const rule = (selector) => css.slice(css.indexOf(selector), css.indexOf('}', css.indexOf(selector)));
  const fade = /transition: opacity ([\d.]+)s/.exec(rule('html.loading-photo-out #loading-view { opacity: 0'));
  assert.equal(Math.round(Number(fade?.[1]) * 1000), FADE_MS);
  assert.match(rule('html.loading-photo :is(#intro, #vignette)'), /visibility: hidden/);
});

/** [width, height] of a lossy WebP file (VP8, or VP8X with its canvas size). */
function webpSize(bytes) {
  const kind = bytes.toString('latin1', 12, 16);
  if (kind === 'VP8X') return [1 + bytes.readUIntLE(24, 3), 1 + bytes.readUIntLE(27, 3)];
  assert.equal(kind, 'VP8 ');
  return [bytes.readUInt16LE(26) & 0x3fff, bytes.readUInt16LE(28) & 0x3fff];
}
