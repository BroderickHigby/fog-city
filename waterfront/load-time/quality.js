// Quality levels Low, Medium and High: the URL flag ?quality=low|medium|high and a menu setting
// (start menu and drive menu, kept in localStorage; a change reloads the page, because the
// renderer is made once at start). No flag and no saved choice: the level this machine's GPU class
// gets (air-perf, 2026-12-01: gpuClassLevel below; a MacBook Air's Apple M-chip gets Medium, a
// Pro/Max/Ultra or a desktop GPU High), lowered by the frame-rate watch (waterfront/air-perf/governor.js)
// when a visit stays slow. The way back up from Low: quality-tries.mjs.
//
// (A phone or tablet with no flag and no saved choice starts at Low: device-profile.mjs.)
//                      High                  Medium                 Low (main.js, ?quality=low)
//   pixel ratio        up to 1.5             up to 1.5              1.0
//   anti-aliasing      MSAA                  2x (look picture)      off
//   ambient occlusion  12 taps               8 taps                 off
//   sun shadow map     3072 px (look)        3072 px (look)         no shadows
//   large textures     full size             full size              half size (air-perf/texture-gate.js)
//   sky and water      full atmosphere       full atmosphere        light sky (low-sky.js)
//   wet road mirror    on (auto)             on (auto)              off
//   pedestrians        all                   all                    all (fewer detailed bodies)
//   draw distance      14 km, whole skyline  same                   same
//   tree density       all trees             same                   same
// Play Online also caps the automatic 3D buffer in air-perf/browser-frame.js.
// Medium is High with the first rows lowered: main.js reads only "low", so Medium runs the
// High path and this module lowers anti-aliasing at context creation; the look's own Medium row
// (look/settings.js) lowers the picture's MSAA and ambient occlusion. Pixel ratio, shadow map and
// texture size are High's (2026-12-03: the lowered ones made cars and shadows visibly soft).
// Explicit High and Cinematic (?quality=cinema) keep their full resolution.
import { browserHandheld } from '../device-profile.mjs';
import { createTries } from './quality-tries.mjs';

export const LEVELS = Object.freeze(['low', 'medium', 'high']);
const KEY = 'fogcity.quality';
/** The frame-rate watch's lowered level for a machine with no saved choice (air-perf/governor.js). */
const AUTO_KEY = 'fogcity.quality.auto';
const LABELS = { auto: 'Auto', low: 'Low', medium: 'Medium', high: 'High', cinema: 'Cinematic' };
// Cinematic (?quality=cinema) is the trailer finish of the shared look (waterfront/look/cinema.js): High here,
// plus bloom, motion blur, depth of field and a film grade there. It is offered in the menu but never saved,
// so the next plain visit is back on the saved level.
const MENU = ['auto', ...LEVELS, 'cinema'];

function stored() {
  if (typeof window === 'undefined') return null;
  try { return localStorage.getItem(KEY); } catch { return null; }
}

function storedAuto() {
  if (typeof window === 'undefined') return null;
  try { return localStorage.getItem(AUTO_KEY); } catch { return null; }
}

/**
 * The level a GPU gets with no flag and no saved choice, from WebGL's renderer string:
 *   Apple M1..M9 (no Pro, Max or Ultra: a MacBook Air, a base MacBook Pro or iMac)  -> medium
 *   "Apple GPU" (Safari hides the chip) with 8 cores or fewer                       -> medium
 *   Intel, Mali, Adreno, PowerVR, software renderers                                -> low
 *   anything else (Pro/Max/Ultra, desktop GPUs) or unknown                          -> high
 */
export function gpuClassLevel(gpu, cores = 0) {
  const g = String(gpu ?? '');
  if (!g) return 'high';
  if (/swiftshader|llvmpipe|software|intel|mali|adreno|powervr/i.test(g)) return 'low';
  if (/apple m\d+(?!\s*(pro|max|ultra))\b/i.test(g)) return 'medium';
  if (/apple gpu/i.test(g)) return cores && cores <= 8 ? 'medium' : 'high';
  return 'high';
}

/** WebGL's unmasked renderer string (one throwaway context; '' when there is none). ?gpu= overrides (tests). */
export function gpuName(search = typeof location === 'undefined' ? '' : location.search) {
  const forced = new URLSearchParams(search).get('gpu');
  if (forced) return forced;
  if (typeof document === 'undefined') return '';
  try {
    const gl = document.createElement('canvas').getContext('webgl2') ?? document.createElement('canvas').getContext('webgl');
    if (!gl) return '';
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    const name = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return name;
  } catch { return ''; }
}

/** How the page's level was chosen: 'flag' | 'saved' | 'auto'. */
export function qualitySource(search = typeof location === 'undefined' ? '' : location.search) {
  const flag = new URLSearchParams(search).get('quality');
  // A reload of our own automatic URL should keep the browser pixel budget.
  // Opening the same URL in a new tab is an explicit choice.
  if (LEVELS.includes(flag) && globalThis.history?.state?.fcAutoQuality === flag && !LEVELS.includes(stored())) return 'auto';
  if (LEVELS.includes(flag) || flag === 'cinema') return 'flag';
  return LEVELS.includes(stored()) ? 'saved' : 'auto';
}

/** The level for this page: the URL flag, else the saved menu choice, else Low on a phone or tablet, else the GPU class's level
 * (lowered by the frame-rate watch's saved step); High when nothing is known (node, tests). */
export function qualityLevel(search = typeof location === 'undefined' ? '' : location.search, gpu = null, handheld = browserHandheld()) {
  const flag = new URLSearchParams(search).get('quality');
  if (LEVELS.includes(flag)) return flag;
  if (flag === 'cinema') return 'high';
  const saved = stored();
  if (LEVELS.includes(saved)) return saved;
  // A phone or tablet starts Low: iOS Safari stops a tab that uses too much memory (device-profile.mjs).
  if (handheld) return 'low';
  const byGpu = gpuClassLevel(gpu ?? (typeof window === 'undefined' ? '' : gpuName(search)), typeof navigator === 'undefined' ? 0 : navigator.hardwareConcurrency);
  const auto = storedAuto();
  // (the watch's saved level: a lower one after slow frames, or High for a Medium machine whose frames were healthy)
  return LEVELS.includes(auto) && (LEVELS.indexOf(auto) < LEVELS.indexOf(byGpu) || (auto === 'high' && byGpu === 'medium')) ? auto : byGpu;
}

/** This computer's way back from Low (the watch reports to it: air-perf/governor.js). */
export const qualityTries = createTries({ getItem: (key) => localStorage.getItem(key), setItem: (key, value) => localStorage.setItem(key, value), removeItem: (key) => localStorage.removeItem(key) }, AUTO_KEY);

/** Before this page's level is chosen. A page that loads again still has our own flag in its address: it goes out, so that the
 *  level is chosen anew. (A page that the system stopped comes back this way, and must not start at the same level.) */
function beginVisit() {
  const params = new URLSearchParams(location.search), own = globalThis.history?.state?.fcAutoQuality;
  if (qualitySource() !== 'auto' || browserHandheld()) return;
  if (own && params.get('quality') === own) {
    const state = { ...history.state };
    delete state.fcAutoQuality;
    params.delete('quality');
    const search = params.toString();
    history.replaceState(state, '', `${location.pathname}${search ? `?${search}` : ''}${location.hash}`);
  }
  qualityTries.begin();
  globalThis.addEventListener?.('pagehide', () => qualityTries.end());
  const seen = () => { if (document.hidden) qualityTries.end(); else qualityTries.again(); };
  globalThis.document?.addEventListener?.('visibilitychange', seen);
  if (globalThis.document?.hidden) seen(); // (it opened behind another window)
}
if (typeof window !== 'undefined') beginVisit();

const source = typeof window === 'undefined' ? 'flag' : qualitySource();
const level = typeof window === 'undefined' ? 'high' : qualityLevel();
const cinemaFlag = typeof location !== 'undefined' && new URLSearchParams(location.search).get('quality') === 'cinema';
/** This page's level and how it was chosen (air-perf/governor.js). handheld: a phone or tablet at Low
 * (no near car meshes, far districts only on approach: device-profile.mjs). */
export const pageQuality = Object.freeze({ level, source, cinema: cinemaFlag, handheld: level === 'low' && browserHandheld() });

if (typeof window !== 'undefined') {
  // A saved choice with no flag: write the flag before main.js reads its parameters (main.js
  // evaluates after its imports), so ?quality=low takes main.js's Low path.
  const params = new URLSearchParams(location.search);
  if (!params.has('quality') && level !== 'high') {
    params.set('quality', level);
    const state = source === 'auto' ? { ...history.state, fcAutoQuality: level } : history.state;
    history.replaceState(state, '', `${location.pathname}?${params}${location.hash}`);
  }
  if (level === 'medium') {
    const getContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type, attributes) {
      if ((type === 'webgl2' || type === 'webgl') && attributes?.antialias) attributes = { ...attributes, antialias: false };
      return getContext.call(this, type, attributes);
    };
  }
}

/**
 * Medium's settings on the running game (called once from trackLoads). Nothing since 2026-12-03: Medium keeps
 * High's pixel ratio (up to 1.5) and its 3072 px sun shadow (look/settings.js). At pixel ratio 1 and 1024 px
 * every edge and every shadow was soft on a Retina screen, and Safari runs every Mac at Medium (it hides the
 * chip). A slow machine still drops to pixel ratio 1 through the frame-rate watch (air-perf/governor.js).
 */
export function applyQuality() {}

function chooseQuality(choice) {
  try {
    if (choice === 'auto') localStorage.removeItem(KEY);
    else if (choice !== 'cinema') localStorage.setItem(KEY, choice);
  } catch {} // The URL also works when storage is blocked.
  const params = new URLSearchParams(location.search);
  if (choice === 'auto') params.delete('quality');
  else params.set('quality', choice);
  const search = params.toString();
  if (search !== location.search.slice(1)) {
    location.search = search;
    return;
  }
  // Auto may already have written the chosen level into this URL. Remove
  // that marker before reloading, including when we couldn't save the choice.
  if (history.state?.fcAutoQuality) {
    const state = { ...history.state };
    delete state.fcAutoQuality;
    history.replaceState(state, '');
  }
  location.reload();
}

/** A Quality select in the start menu and the drive menu; a change saves it and reloads. */
export function installQualityMenu() {
  if (typeof document === 'undefined') return;
  const place = () => {
    // menu-clean still groups the start field by its original ID.
    for (const [anchorId, selectId, cls] of [
      ['intro-location', 'intro-weather-quality', ''],
      ['weather', 'weather-quality', 'opt-field'],
    ]) {
      const anchor = document.getElementById(anchorId)?.closest('label');
      if (!anchor || document.getElementById(selectId)) continue;
      const label = document.createElement('label');
      if (cls) label.className = cls;
      const select = document.createElement('select');
      select.id = selectId;
      select.setAttribute('aria-label', 'Graphics quality');
      select.title = 'Graphics quality (the page reloads)';
      const shown = source === 'auto' ? 'auto' : cinemaFlag ? 'cinema' : level;
      for (const l of MENU) select.append(new Option(LABELS[l], l, false, l === shown));
      select.addEventListener('change', () => chooseQuality(select.value));
      if (cls) { const span = document.createElement('span'); span.textContent = 'Quality'; label.append(span, select); }
      else label.append('Quality', select);
      anchor.after(label);
    }
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', place, { once: true });
  else place();
}
