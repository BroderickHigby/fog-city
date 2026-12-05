// Getting a 3D context in browsers that are reluctant to give one (2026-12-05: a visitor with graphics
// acceleration off got "The starting block could not load"; Broderick: "this might be something that a lot
// of people end up having"). Chrome and Edge stopped falling back to software WebGL in 2025 (Chromium's
// "Intent to Remove: SwiftShader Fallback"), so with acceleration off there is no WebGL at all and no page
// can draw 3D. What a page can do: ask again with easier settings (a GPU on a blocklist or a laptop on
// battery can refuse "high-performance" or a major-performance-caveat context), and when nothing works,
// say exactly how to turn acceleration on in the browser the visitor is using.
// Pure: the canvas factory and the user agent are passed in.

/** Renderer settings to try, best first. Each is also what three.js's WebGLRenderer is then given. */
export const CONTEXT_LADDER = Object.freeze([
  Object.freeze({ antialias: true, powerPreference: 'high-performance', stencil: true, failIfMajorPerformanceCaveat: false }),
  Object.freeze({ antialias: false, powerPreference: 'default', stencil: true, failIfMajorPerformanceCaveat: false }),
  Object.freeze({ antialias: false, powerPreference: 'low-power', stencil: true, depth: true, failIfMajorPerformanceCaveat: false }),
]);

/**
 * The first settings that give a WebGL 2 context: { ok: true, attributes, step } (step 0 is the usual), or
 * { ok: false, reason: 'webgl1-only' | 'no-webgl' }. `makeCanvas()` returns a fresh canvas each call.
 * Each context made here is released at once (WEBGL_lose_context), so the renderer can make its own.
 */
export function findContext(makeCanvas, ladder = CONTEXT_LADDER) {
  for (let step = 0; step < ladder.length; step++) {
    let gl = null;
    try { gl = makeCanvas().getContext('webgl2', ladder[step]); } catch { gl = null; }
    if (gl) {
      try { gl.getExtension('WEBGL_lose_context')?.loseContext(); } catch { /* released when collected */ }
      return { ok: true, attributes: ladder[step], step };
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

const CHROMIUM = (name, settings) => ({
  browser: name,
  steps: [`Copy this address and paste it into a new ${name} tab:`,
    'Switch on "Use graphics acceleration when available".',
    'Press Relaunch. Your tabs come back, and Fog City starts.'],
  address: settings, toggle: 'Use graphics acceleration when available',
});

/** What the no-graphics screen says for this browser and reason. */
export function graphicsHelp(family, reason = 'no-webgl') {
  if (reason === 'webgl1-only') {
    return { title: 'This browser is too old for Fog City', browser: null, address: null,
      steps: ['Update your browser to its latest version (or use a current Chrome, Edge, Firefox or Safari), then come back to fogcity.fun.'] };
  }
  const title = 'One quick switch and you\'re driving';
  const help = {
    chrome: CHROMIUM('Chrome', 'chrome://settings/system'),
    edge: CHROMIUM('Edge', 'edge://settings/system'),
    brave: CHROMIUM('Brave', 'brave://settings/system'),
    opera: { ...CHROMIUM('Opera', 'opera://settings'), steps: ['Copy this address, paste it into a new Opera tab and search for "acceleration":',
      'Switch on "Use graphics acceleration when available".', 'Press Relaunch. Your tabs come back, and Fog City starts.'] },
    firefox: { browser: 'Firefox', address: 'about:preferences', toggle: 'Use hardware acceleration when available',
      steps: ['Copy this address and paste it into a new Firefox tab:',
        'Under Performance, untick "Use recommended performance settings", then tick "Use hardware acceleration when available".',
        'Restart Firefox. Fog City starts when it reopens.'] },
    safari: { browser: 'Safari', address: null, steps: ['Safari always has 3D graphics on, so something is blocking them: update macOS and Safari, then come back to fogcity.fun.',
      'Or try Chrome or Firefox on this Mac.'] },
    other: { browser: null, address: null, steps: ['Turn on hardware or graphics acceleration in your browser\'s settings and restart it,',
      'or open fogcity.fun in a current Chrome, Edge, Firefox or Safari.'] },
  }[family] ?? null;
  const steps = help ? help.steps : [];
  // (acceleration on and still no 3D: the computer's graphics driver is blocked by the browser, or it is a virtual machine)
  return { title, browser: help?.browser ?? null, address: help?.address ?? null, toggle: help?.toggle ?? null,
    intro: `Fog City is a 3D game, and ${help?.browser ?? 'this browser'} has its 3D graphics switched off. It takes about 20 seconds to turn on:`,
    steps, note: 'Already on? Then the graphics driver is out of date or blocked: update it, or try another browser or computer.' };
}
