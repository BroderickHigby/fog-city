// What went wrong, for the failure report (2026-12-05: a visitor saw "The starting block could not load" and
// nobody knew: analytics only started after the start menu, so a load that failed sent nothing at all).
// main.js reports a failed start as `load_failed`, a later fatal error as `game_failed`, and the first few
// uncaught errors as `js_error` (waterfront/analytics.mjs: anonymous, off in automated browsers). The page
// also keeps the last failure on `window.__waterfrontFailure` for the live smoke test
// (scripts/qa/waterfront/smoke.mjs), which reads it in browsers that hide the console (Safari).
// Pure: the error, the load stage and the browser facts are passed in. Nothing about the player.

import { quitAndOpen } from './graphics-check/stopped.mjs';

export const MAX_ERROR_REPORTS = 5;

const clip = (text, n) => String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
/** A URL in an error keeps its path only: no host, query or hash (a query can carry a driver name). */
const plainUrls = (text) => String(text ?? '').replace(/\b(?:https?|blob|file):\/\/[^\s'"]*/g, (url) => {
  const tail = url.match(/[),.;]*$/)[0];
  try { const u = new URL(url.slice(0, url.length - tail.length)); return (u.protocol === 'blob:' ? 'blob' : u.pathname) + tail; } catch { return 'url'; }
});

/** A relative reference keeps no query either (`/assets/x.glb?driver=Sam` -> `/assets/x.glb`). */
const noQueries = (text) => text.replace(/(\/[\w.~%()-]*)\?[^\s'"]*/g, '$1');

/** The error's name, message and first stack frames, short and without hosts or queries. */
export function describeError(error) {
  const e = typeof error === 'object' && error !== null ? error : { message: String(error) };
  const name = clip(e.name || 'Error', 60);
  let fallback;
  try { fallback = String(error); } catch { fallback = 'unprintable error'; }
  const message = clip(noQueries(plainUrls(e.message ?? e.reason ?? e.type ?? fallback)), 300);
  const stack = String(e.stack ?? '').split('\n').map((line) => clip(noQueries(plainUrls(line)), 160))
    .filter((line) => line && !line.includes(message.slice(0, 40) || '\u0000')).slice(0, 6).join(' | ');
  return { error_name: name, error_message: message, error_stack: clip(stack, 900) };
}

/** The browser facts worth having beside a failure. `env` is read from the page by main.js. */
export function failureReport(kind, error, { stage = null, env = {} } = {}) {
  return {
    kind: clip(kind, 30), stage: stage ? clip(stage, 40) : null, ...describeError(error),
    webgl2: env.webgl2 ?? null, gpu: env.gpu ? clip(env.gpu, 120) : null,
    device_memory_gb: Number.isFinite(env.deviceMemory) ? env.deviceMemory : null,
    cores: Number.isFinite(env.cores) ? env.cores : null,
    screen: env.screen ? clip(env.screen, 20) : null,
    seconds: Number.isFinite(env.ms) ? Math.round(env.ms / 1000) : null,
  };
}

// What the player reads, in plain words. (The first sentence of START_FAILED also stands in index.html, for a page whose own
// scripts do not come.)
export const START_FAILED = 'The game could not load. Check your internet connection, then try again.';
export const NO_WEBGL = 'The game can\'t load, because this browser has its 3D graphics turned off. Turn them on in its settings, ' +
  'or open fogcity.fun in another browser.';

/** The browser has 3D graphics, but it has lost them before the game could draw (graphics-check/check.mjs, issue 929). */
export const GRAPHICS_LOST = `The graphics did not start. ${quitAndOpen()}`;

/** What the failure dialog says when the start fails: no WebGL is the one a player can fix themselves. */
export function startFailureMessage(error) {
  if (error?.name === 'NoWebGL' && error.reason === 'lost') return GRAPHICS_LOST;
  const text = String(error?.name ?? '') + ' ' + String(error?.message ?? error ?? '');
  return /webgl/i.test(text) ? NO_WEBGL : START_FAILED;
}
