// The loading photo (loading-photo.mjs): the poster alone while the city loads, then a fade into the game.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { FADE_MS, attachLoadingPhoto, coverGame, inLoadingPhoto, opensAtOnce, photoGone, photoHides, startLoadingPhoto } from './loading-photo.mjs';
import { offerPlatforms } from './online.js';
import { POSTER, posterSize } from './pick.mjs';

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
function page({ src = './assets/poster-AAAA.webp', classes = [] } = {}) {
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
  assert.equal(p.view.getAttribute('src'), './assets/poster-AAAA.webp', 'the picture stays for the fade');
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

test('words that came while the start menu stood in front go to the photo with the bar and the button', () => {
  // (a visitor who looks into Options begins the load without the photo: the button stood on it alone, without its sentence)
  const p = page(), [retry, slow, bar] = ['load-retry', 'load-slow', 'load-bar'].map((id) => p.element(id));
  attach(p);
  startLoadingPhoto();
  assert.deepEqual(p.byId.get('load-dock').children, [bar, slow, retry]);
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
  assert.equal(p.view.getAttribute('src'), './assets/poster-AAAA.webp', 'the poster of the start');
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

test('the city loads behind the start menu: the photo stands there until the city is complete, and the game fades in over it', () => {
  const p = page(), { photo, timers } = attach(p);
  assert.deepEqual([photoHides(), inLoadingPhoto(p.doc), p.byId.has('load-dock')], [true, false, false], 'nobody sees the game, and the menu stands in front with no bar');
  p.body.classList.add('city-shown');
  photo.finish(true);
  assert.deepEqual([photoHides(), photoGone(p.doc), p.root.classList.contains('photo-behind-out')], [false, true, true], 'a race that is asked for now does not wait for the fade');
  assert.equal(startLoadingPhoto(), false, 'and no photo comes in front of it');
  assert.ok(p.view.getAttribute('src') && !p.view.hidden, 'the picture lies under the game until that is there');
  assert.ok(timers[0].ms >= FADE_MS);
  timers.shift().fn();
  assert.ok(photo.state() === 'done' && p.view.hidden && p.view.getAttribute('src') === null && !p.root.classList.contains('photo-behind-out'));
});

test('Start race before the city is complete: the photo from behind the menu comes to the front with its bar', () => {
  const p = page(), { photo, timers } = attach(p);
  assert.equal(startLoadingPhoto(), true);
  assert.deepEqual([photoHides(), inLoadingPhoto(p.doc), p.byId.has('load-dock')], [true, true, true]);
  p.body.classList.add('city-shown');
  photo.finish(true);
  assert.ok(p.root.classList.contains('loading-photo-out') && !p.root.classList.contains('photo-behind-out'));
  assert.deepEqual([photoHides(), photoGone(p.doc)], [false, false]);
  timers.shift().fn();
  assert.equal(photoGone(p.doc), true);
});

test('where no photo stands, nothing hides the game', () => {
  attach(page({ src: null }));
  assert.equal(photoHides(), false);
  attach(page(), { off: true });
  assert.equal(photoHides(), false, '?loadingPhoto=0');
  const failed = page(), { photo } = attach(failed);
  photo.finish(false);
  assert.equal(photoHides(), false, 'a start that failed');
});

test('a slow computer shows an unfinished city behind the menu after its limit: the photo that comes at Start race has its line with the light that runs', () => {
  const p = page();
  Object.defineProperty(p.view, 'src', { set: (v) => p.view.setAttribute('src', v) });
  const { photo } = attach(p);
  photo.finish(true); // (behind the menu: the photo was never in front)
  assert.equal(p.byId.has('load-dock'), false);
  assert.equal(coverGame(), true);
  assert.ok(p.byId.has('load-dock'), 'a picture on which nothing moves looks like a game that hangs');
  assert.match(css, /html\.loading-photo-again #load-dock::after \{[^}]*animation: load-run/);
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
const FIRST_POSTER = { wide: './wide.webp', phone: './phone.webp', preview: 'data:image/webp;base64,AAAA' };

/** index.html's first script on a page of its own. */
function firstScript({ search = '', ua = UA.chrome, protocol = 'https:', size: [width, height] = [1440, 900], poster = FIRST_POSTER, shell = null } = {}) {
  assert.ok(FIRST_SCRIPT, 'a script right after the picture');
  const p = page({ src: null }), timers = [];
  if (shell) p.root.dataset.fogCityShell = shell;
  Object.defineProperty(p.view, 'src', { set: (v) => p.view.setAttribute('src', v) });
  vm.runInNewContext(FIRST_SCRIPT, { window: { __fcPoster: poster }, document: p.doc, location: { search, protocol },
    navigator: { userAgent: ua }, screen: { width, height }, setTimeout: (fn, ms) => timers.push({ fn, ms }) });
  return { ...p, timers };
}

test('the raw words of the menu stay out of sight until the menu script has placed them', () => {
  const { root, timers } = firstScript();
  assert.equal(root.classList.contains('menu-coming'), true);
  assert.match(read('../style.css'), /html\.menu-coming #intro \{ visibility: hidden; \}/);
  // It lets them out before Start race asks for the focus: a hidden button takes none, and A on a controller would do nothing.
  const grid = read('./grid.js'), out = grid.indexOf("documentElement.classList.remove('menu-coming')"), focus = grid.indexOf('? earlyRace({');
  assert.ok(out > grid.indexOf('attachMenuClean({ $ })') && out < focus, `placed, let out, in focus: ${out}, ${focus}`);
  // Without that script the words come by themselves, and an unbundled page never hides them.
  assert.deepEqual(timers.map((t) => t.ms), [4000]);
  timers[0].fn();
  assert.equal(root.classList.contains('menu-coming'), false);
  assert.equal(firstScript({ poster: null }).root.classList.contains('menu-coming'), false);
});

test('the sharp picture comes in one piece over the soft one', () => {
  for (const end of ['onload', 'onerror']) {
    const { view } = firstScript();
    assert.equal(view.style.objectPosition, '-200vw 0', 'beside the screen until it is complete');
    view[end]();
    assert.equal(view.style.objectPosition, '');
  }
});

test('the first script of index.html sets the poster on every start, in the size that the menu script picks', () => {
  const run = (search, ua, protocol, size, poster = FIRST_POSTER, shell = null) => {
    const p = firstScript({ search, ua, protocol, size, poster, shell });
    return { src: p.view.getAttribute('src'), photo: p.root.classList.contains('loading-photo'), soft: p.view.style.background ?? null };
  };
  const screens = [[402, 874], [874, 402], [430, 932], [744, 1133], [1440, 900], [0, 0]];
  for (const search of ['', '?analytics=off&quality=low', '?weather=night', '?view=castro', '?opening=0', '?sight=coit-tower', '?enter=driver']) {
    for (const [name, ua] of Object.entries(UA)) for (const protocol of ['https:', 'fogcity-game:']) for (const size of screens) {
      const got = run(search, ua, protocol, size), at = `${search} ${name} ${protocol} ${size}`;
      assert.equal(got.src, FIRST_POSTER[posterSize(Math.min(...size))], at);
      assert.equal(got.soft, `center / cover url("${FIRST_POSTER.preview}")`, at);
      // Alone at once in an app only: there the page never stops at the platform choice, which the photo would hide.
      assert.equal(got.photo, opensAtOnce(protocol, ua), at);
      if (got.photo) assert.equal(offerPlatforms(protocol, q(search), ua), false, at);
      assert.equal(got.photo, protocol === 'fogcity-game:' || name.endsWith('App'), at);
    }
  }
  assert.deepEqual(run('', UA.iphoneApp, 'fogcity-game:', [402, 874], null), { src: null, photo: false, soft: null }, 'an unbundled page leaves it to the menu script');
  assert.deepEqual(run('', UA.iphoneApp, 'fogcity-game:', [402, 874], FIRST_POSTER, 'ios'), { src: FIRST_POSTER.phone, photo: true, soft: null }, 'the app shows its own sharp copy under the page');
});

test('the poster has its three sizes, wide enough for a phone held sideways', () => {
  const menu = read('./index.js'), file = (name) => readFileSync(new URL(name, import.meta.url));
  for (const [size, name] of [['wide', './poster.webp'], ['phone', './poster.phone.webp'], ['preview', './poster.preview.webp']]) {
    assert.deepEqual(webpSize(file(name)), [...POSTER[size]], name);
    // An iPhone 17 Pro screen is 874 x 402: the poster's sides are cut, never its height.
    assert.ok(POSTER[size][0] / POSTER[size][1] >= 874 / 402);
    if (size !== 'preview') assert.ok(menu.includes(`${size}: new URL('${name}', import.meta.url).href`), 'index.js ships ' + name);
  }
  assert.ok(file('./poster.preview.webp').length < 600, 'it goes into the page itself (build.mjs)');
  assert.ok(POSTER.phone[0] * POSTER.phone[1] <= 1280 * 720 * 1.02, 'what a phone decodes');
});

test('the style sheet fades for as long as the script waits', () => {
  const rule = (selector) => css.slice(css.indexOf(selector), css.indexOf('}', css.indexOf(selector)));
  const fade = /transition: opacity ([\d.]+)s/.exec(rule('html.loading-photo-out #loading-view { opacity: 0'));
  assert.equal(Math.round(Number(fade?.[1]) * 1000), FADE_MS);
  assert.equal(Math.round(Number(/animation: photo-in ([\d.]+)s/.exec(rule('html.photo-behind-out #world canvas'))?.[1]) * 1000), FADE_MS, 'behind the menu the game fades in over it');
  assert.match(rule('html.loading-photo :is(#intro, #vignette)'), /visibility: hidden/);
});

/** [width, height] of a lossy WebP file (VP8, or VP8X with its canvas size). */
function webpSize(bytes) {
  const kind = bytes.toString('latin1', 12, 16);
  if (kind === 'VP8X') return [1 + bytes.readUIntLE(24, 3), 1 + bytes.readUIntLE(27, 3)];
  assert.equal(kind, 'VP8 ');
  return [bytes.readUInt16LE(26) & 0x3fff, bytes.readUInt16LE(28) & 0x3fff];
}
