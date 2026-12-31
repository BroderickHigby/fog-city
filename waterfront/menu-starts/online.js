import { askForGame, holdKeys, isAsked, offerGame, whenAsked } from './asked.mjs';
import { startLoadingPhoto } from './loading-photo.mjs';

// A normal web visit can stop at the platform choice. Bundled apps, game
// invitations, direct camera / route links and explicit launches still boot.
export function offerPlatforms(protocol, params, ua = '') {
  if (/AppleWebKit/.test(ua) && /iPhone|iPad|Macintosh/.test(ua) && !/Safari|Chrome|CriOS|FxiOS/.test(ua)) return false;
  if (protocol !== 'https:' && protocol !== 'http:') return false;
  return [...params.keys()].every(k => k.startsWith('utm_') ||
    ['ref', 'fbclid', 'gclid', 'ttclid', 'analytics', 'mp', 'board', 'mute', 'weather', 'quality', 'bgLoad', 'joinedPrograms'].includes(k));
}

/** Can this device use one of our apps? (An Android phone can use neither the Mac's nor the iPhone's.) */
export const appsHelp = (ua = '') => !/Android/.test(ua);

// Zero for direct starts, otherwise the moment the 3D city was asked for: in the background as the menu shows, or the
// first gesture where that is off. Cancel or Back to grid must not reset the clock while a download is in flight.
export let onlineStartMs = 0;
export const cityLoadMs = (now = performance.now()) => now - onlineStartMs;
/** Zero for direct starts, otherwise the moment the player wanted the game: Start race, or the Options. From here on somebody waits for it. */
export let pressedMs = 0;
/** How long somebody has waited for the game by now. Nobody does while it loads behind the menu. */
export const waitedMs = (now = performance.now()) => (isAsked() ? now - pressedMs : 0);

/**
 * Does this visit load the city behind the menu? Yes, unless the visitor asked their browser to save data or the
 * address says ?bgLoad=0 (the old wait for Play, for measuring). Owner, 2026-12-29: "It should be loading in the
 * background while they have the menu going, so you shouldn't have to press start race to then start loading."
 */
export function loadsBehindMenu(params = new URLSearchParams(), nav = globalThis.navigator) {
  return params.get('bgLoad') !== '0' && !nav?.connection?.saveData;
}

/** After the menu's first paint and the page's own load, when the browser has a moment. */
function afterFirstPaint(fn) {
  const idle = () => (globalThis.requestIdleCallback ? requestIdleCallback(fn, { timeout: 800 }) : setTimeout(fn, 50));
  if (document.readyState === 'complete') idle();
  else window.addEventListener('load', idle, { once: true });
}

/**
 * `ahead(begin)`: how the game begins behind the menu while nobody has pressed. begin() lets its code run; the first page makes some of what
 * it needs before that (grid.js), so that the menu stays quick.
 * `beside()`: what goes on beside the page in any case, once: a visitor may press before the page has its last picture, and on a slow line the
 * game's code then takes seconds to come.
 */
export function prepareOnline($, eligible, cancel, { behind = loadsBehindMenu(new URLSearchParams(globalThis.location?.search ?? '')), later = afterFirstPaint, ahead = (begin) => begin(), beside = () => {} } = {}) {
  const assets = $('play-assets');
  if (!assets) return null; // Unbundled Vite serves main.js directly.
  const intro = $('intro');
  let visits = false, runs = false, helped = !behind || !eligible;
  const help = () => { if (!helped) { helped = true; beside(); } };
  /** The visit of the game begins: its picture level is fixed now (load-time/quality.js). */
  function visit() {
    if (visits) return;
    visits = true;
    if (eligible) onlineStartMs = performance.now();
    window.__fcVisit = true; // (for a part of the page that comes later than this word: the offer stays in the page until the press)
    window.dispatchEvent(new Event('fc-play'));
  }
  /** The game's code comes into the page and runs. */
  function run() {
    if (runs) return;
    runs = true;
    const graph = document.importNode(assets.content, true);
    graph.querySelector('script').addEventListener('error', () => whenAsked(() => {
      cancel();
      window.__fcShowFailure();
    }));
    document.head.append(graph);
  }
  /** The player wants the game. `shown`: and waits for it (Start race): the loading photo stands in front of the menu until the city is ready.
   *  For the Options nothing covers it: the menu stays as it is while the city builds. */
  function load({ shown = true } = {}) {
    if (!assets.isConnected) { if (shown) startLoadingPhoto(); return; }
    assets.remove();
    visit();
    if (eligible) pressedMs = performance.now();
    // (before the packs: the bar then goes under the picture, load-time/bar.js)
    if (shown) startLoadingPhoto();
    window.__fcStartPacks();
    help();
    run();
    askForGame();
  }
  /** Nobody has pressed yet, and the game begins: nobody sees it, hears it or steers it before the press (asked.mjs). */
  function begin() {
    if (runs || !assets.isConnected) return;
    window.__fcAskPacks?.(); // (where the first page made no map of the city, nobody has asked for the streets yet)
    holdKeys();
    run();
  }
  if (!eligible) { load(); return null; }
  offerGame();
  const platforms = $('platforms');
  $('start-options').addEventListener('click', () => load({ shown: false }), { once: true });
  if (behind) later(() => { if (assets.isConnected) { visit(); help(); ahead(begin); } });
  return {
    mount(box) { box.append(platforms); platforms.hidden = !appsHelp(globalThis.navigator?.userAgent); },
    choose(choosing) {
      intro.classList.toggle('choosing', choosing);
      if (!choosing) load();
    },
    /** The player starts in another way than with Start race (main.js: Free drive, the pedals of a trainer). */
    ask() { load(); },
    done() { intro.classList.remove('choosing'); },
  };
}
