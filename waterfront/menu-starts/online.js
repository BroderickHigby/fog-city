import { startupStep } from '../load-time/startup.mjs';
import { startLoadingPhoto } from './loading-photo.mjs';

// A normal web visit can stop at the platform choice. Bundled apps, game
// invitations, direct camera / route links and explicit launches still boot.
export function offerPlatforms(protocol, params, ua = '') {
  if (/AppleWebKit/.test(ua) && /iPhone|iPad|Macintosh/.test(ua) && !/Safari|Chrome|CriOS|FxiOS/.test(ua)) return false;
  if (protocol !== 'https:' && protocol !== 'http:') return false;
  return [...params.keys()].every(k => k.startsWith('utm_') ||
    ['ref', 'fbclid', 'gclid', 'ttclid', 'analytics', 'mp', 'board', 'mute', 'weather', 'quality'].includes(k));
}

/** Can this device use one of our apps? (An Android phone can use neither the Mac's nor the iPhone's.) */
export const appsHelp = (ua = '') => !/Android/.test(ua);

// Zero for direct starts, otherwise the first gesture that requests the 3D city.
// Cancel or Back to grid must not reset the clock while a download is in flight.
export let onlineStartMs = 0;
export const cityLoadMs = (now = performance.now()) => now - onlineStartMs;

export function prepareOnline($, eligible, cancel) {
  const assets = $('play-assets');
  if (!assets) return null; // Unbundled Vite serves main.js directly.
  const intro = $('intro');
  function load() {
    if (!assets.isConnected) return;
    assets.remove();
    startupStep('download');
    if (eligible) onlineStartMs = performance.now();
    // (before the packs: the bar then goes under the picture, load-time/bar.js)
    startLoadingPhoto();
    const graph = document.importNode(assets.content, true);
    graph.querySelector('script').addEventListener('error', () => {
      cancel();
      window.__fcShowFailure();
    });
    window.__fcStartPacks();
    document.head.append(graph);
  }
  // (the page of the App Store edition offers no other platform: app-store/edition.mjs)
  const platforms = $('platforms');
  if (!eligible || !platforms) { load(); return null; }
  $('start-options').addEventListener('click', load, { once: true });
  return {
    mount(box) { box.append(platforms); platforms.hidden = !appsHelp(globalThis.navigator?.userAgent); },
    choose(choosing) {
      intro.classList.toggle('choosing', choosing);
      if (!choosing) load();
    },
    done() { intro.classList.remove('choosing'); },
  };
}
