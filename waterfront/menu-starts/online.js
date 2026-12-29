import { askForGame, holdKeys, offerGame, whenAsked } from './asked.mjs';
import { startLoadingPhoto } from './loading-photo.mjs';

// A normal web visit can stop at the platform choice. Bundled apps, game
// invitations, direct camera / route links and explicit launches still boot.
export function offerPlatforms(protocol, params, ua = '') {
  if (/AppleWebKit/.test(ua) && /iPhone|iPad|Macintosh/.test(ua) && !/Safari|Chrome|CriOS|FxiOS/.test(ua)) return false;
  if (protocol !== 'https:' && protocol !== 'http:') return false;
  return [...params.keys()].every(k => k.startsWith('utm_') ||
    ['ref', 'fbclid', 'gclid', 'ttclid', 'analytics', 'mp', 'board', 'mute', 'weather', 'quality', 'bgLoad'].includes(k));
}

/** Can this device use one of our apps? (An Android phone can use neither the Mac's nor the iPhone's.) */
export const appsHelp = (ua = '') => !/Android/.test(ua);

// Zero for direct starts, otherwise the moment the 3D city was asked for: in the background as the menu shows, or the
// first gesture where that is off. Cancel or Back to grid must not reset the clock while a download is in flight.
export let onlineStartMs = 0;
export const cityLoadMs = (now = performance.now()) => now - onlineStartMs;

const SIGNS = ['pointermove', 'pointerdown', 'wheel', 'keydown', 'gamepadconnected'], LISTEN = { capture: true, passive: true };
/** begin(), once, at the first thing that somebody does on the page. (A pointer that only lies there tells of a move of nothing.) */
export function atFirstSign(begin, page = window) {
  const sign = (e) => {
    if (e.type === 'pointermove' && !e.movementX && !e.movementY) return;
    for (const name of SIGNS) page.removeEventListener(name, sign, LISTEN);
    begin();
  };
  for (const name of SIGNS) page.addEventListener(name, sign, LISTEN);
}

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

export function prepareOnline($, eligible, cancel, { behind = loadsBehindMenu(new URLSearchParams(globalThis.location?.search ?? '')), later = afterFirstPaint } = {}) {
  const assets = $('play-assets');
  if (!assets) return null; // Unbundled Vite serves main.js directly.
  const intro = $('intro');
  let runs = false;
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
  // `shown`: the player is waiting for it (Start race pressed): the loading photo covers the menu until the city is ready.
  // Behind the menu (or for Options) nothing covers it: the menu stays as it is while the city builds.
  function load({ shown = true } = {}) {
    if (!assets.isConnected) { if (shown) startLoadingPhoto(); return; }
    assets.remove();
    if (eligible) onlineStartMs = performance.now();
    window.dispatchEvent(new Event('fc-play')); // (the visit of the game begins: load-time/quality.js)
    // (before the packs: the bar then goes under the picture, load-time/bar.js)
    if (shown) startLoadingPhoto();
    window.__fcStartPacks();
    run();
    askForGame();
  }
  if (!eligible) { load(); return null; }
  offerGame();
  const platforms = $('platforms');
  $('start-options').addEventListener('click', () => load({ shown: false }), { once: true });
  if (behind) later(() => load({ shown: false }));
  return {
    /** The city loads behind the menu: then the first page has nothing to make ahead (grid.js). */
    behind,
    mount(box) { box.append(platforms); platforms.hidden = !appsHelp(globalThis.navigator?.userAgent); },
    choose(choosing) {
      intro.classList.toggle('choosing', choosing);
      if (!choosing) load();
    },
    /** Nobody has pressed yet, and the game begins (load-time/early-game.mjs). */
    begin() { if (runs || !assets.isConnected) return; holdKeys(); run(); },
    done() { intro.classList.remove('choosing'); },
  };
}
