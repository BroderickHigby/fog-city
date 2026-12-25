// Getting a 3D context in browsers that are reluctant to give one (2026-12-05: a visitor with graphics
// acceleration off got "The starting block could not load"; Broderick: "this might be something that a lot
// of people end up having"). Chrome and Edge stopped falling back to software WebGL in 2025 (Chromium's
// "Intent to Remove: SwiftShader Fallback"), so with acceleration off there is no WebGL at all and no page
// can draw 3D. What a page can do: ask again with easier settings (a GPU on a blocklist or a laptop on
// battery can refuse "high-performance" or a major-performance-caveat context), and when nothing works,
// say exactly how to turn acceleration on in the browser the visitor is using.
// Pure: the canvas factory and the user agent are passed in.

import { shadowCompareFails } from './shadow-compare.mjs';

/** Renderer settings to try, best first. Each is also what three.js's WebGLRenderer is then given. */
export const CONTEXT_LADDER = Object.freeze([
  Object.freeze({ antialias: true, powerPreference: 'high-performance', stencil: true, failIfMajorPerformanceCaveat: false }),
  Object.freeze({ antialias: false, powerPreference: 'default', stencil: true, failIfMajorPerformanceCaveat: false }),
  Object.freeze({ antialias: false, powerPreference: 'low-power', stencil: true, depth: true, failIfMajorPerformanceCaveat: false }),
]);

/**
 * The first settings that give a WebGL 2 context: { ok: true, attributes, step, manualShadows } (step 0 is the usual), or
 * { ok: false, reason: 'webgl1-only' | 'no-webgl' }. `makeCanvas()` returns a fresh canvas each call.
 * Shadow comparisons draw to the disposable probe. A shadowless phone can
 * give its untouched context directly to the renderer instead.
 */
export function findContext(makeCanvas, ladder = CONTEXT_LADDER, { shadows = true, reuse = false } = {}) {
  for (let step = 0; step < ladder.length; step++) {
    let gl = null;
    const attributes = reuse && !shadows ? { ...ladder[step], antialias: false, alpha: true } : ladder[step];
    try { gl = makeCanvas().getContext('webgl2', attributes); } catch { gl = null; }
    if (gl) {
      if (reuse && !shadows) return { ok: true, attributes, step, manualShadows: false, context: gl };
      const manualShadows = shadows && shadowCompareFails(gl);
      try { gl.getExtension('WEBGL_lose_context')?.loseContext(); } catch { /* released when collected */ }
      return { ok: true, attributes: ladder[step], step, manualShadows };
    }
  }
  let v1 = null;
  try { v1 = makeCanvas().getContext('webgl') ?? makeCanvas().getContext('experimental-webgl'); } catch { v1 = null; }
  return { ok: false, reason: v1 ? 'webgl1-only' : 'no-webgl' };
}

/** Which browser's steps to show. Order matters: Edge, Opera and Brave say "Chrome" too, and Chrome says "Safari". */
export function browserFamily(userAgent = '', brands = []) {
  const ua = String(userAgent);
  const brand = (name) => brands.some((b) => String(b?.brand ?? b).includes(name));
  if (/Edg\//.test(ua) || brand('Microsoft Edge')) return 'edge';
  if (/OPR\//.test(ua) || brand('Opera')) return 'opera';
  if (brand('Brave')) return 'brave';
  if (/Firefox\//.test(ua)) return 'firefox';
  if (/Chrome\//.test(ua) || /Chromium\//.test(ua)) return 'chrome';
  if (/Safari\//.test(ua) && /Version\//.test(ua)) return 'safari';
  return 'other';
}

// Chromium settings open on the switch itself with ?search= (Chrome and Brave highlight the matching row).
const CHROMIUM = (name, address) => ({ browser: name, address, restart: 'Relaunch',
  toggles: ['Use graphics acceleration when available'] });

/**
 * The guided walk-through for this browser: what happened in one plain sentence, then three short steps, one on screen at
 * a time (./screen.js): { title, browser, address, toggles, restart, keys }. Where there is nothing to switch on, and on a
 * phone, whose browsers have no such switch and no keys to press: { title, text }.
 * `mac` picks ⌘ or Ctrl for the key presses.
 */
export function graphicsHelp(family, reason = 'no-webgl', { mac = false, phone = false } = {}) {
  if (reason === 'webgl1-only') {
    return { title: 'The game can\'t load, because this browser is too old.', text: 'Update it to the latest version, or open fogcity.fun in Chrome, Edge, Firefox or Safari.' };
  }
  const title = 'The game can\'t load, because this browser has its 3D graphics turned off.';
  if (phone) return { title, text: 'Update the browser, or open fogcity.fun in another one.' };
  const help = {
    chrome: CHROMIUM('Chrome', 'chrome://settings/?search=graphics'),
    brave: CHROMIUM('Brave', 'brave://settings/?search=graphics'),
    edge: CHROMIUM('Edge', 'edge://settings/system'),
    opera: CHROMIUM('Opera', 'opera://settings/system'),
    firefox: { browser: 'Firefox', address: 'about:preferences#general', restart: 'Restart Firefox',
      toggles: ['Use recommended performance settings', 'Use hardware acceleration when available'], firstOff: true },
  }[family];
  if (!help) {
    return { title, text: family === 'safari'
      ? 'Update macOS, or open fogcity.fun in Chrome or Firefox.'
      : 'Turn on graphics acceleration in this browser\'s settings and restart it, or open fogcity.fun in Chrome, Edge, Firefox or Safari.' };
  }
  const k = mac ? '⌘' : 'Ctrl+';
  return { title, ...help, keys: [k + 'T', k + 'V', 'Enter'] };
}
