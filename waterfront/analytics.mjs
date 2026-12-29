// Anonymous usage counts for the hosted game (PostHog). Off unless index.html carries a project key
// in <meta name="fog-city-analytics">. The client library is a separate chunk that loads only after
// the start menu is usable and the browser is idle, so it never competes with the city load. Events
// tracked before then wait in a short queue; with analytics off they are dropped at once.
//
// Nothing here identifies a player: no names, no driver name, no leaderboard id. PostHog keeps an
// anonymous random id in localStorage (no cookies) to count unique visitors and sessions.

import { createPlayClock } from './play-clock.mjs';

const MAX_QUEUED = 40;
const IDLE_TIMEOUT_MS = 4000;
const LOAD_DELAY_MS = 1500;
const PLAY_TICK_MS = 5000;
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '0.0.0.0', '']);

let state = 'waiting'; // waiting | off | loading | on
let client = null;
const queue = [];

/**
 * Whether this page should send analytics, and where. Pure, so the rules are tested in Node.
 * Off for a missing key, a page served from this machine, automated browsers (CI probes), visitors
 * who send Do Not Track or Global Privacy Control, and ?analytics=off.
 */
export function analyticsConfig({ key, host, hostname, search = '', webdriver = false, doNotTrack = null, gpc = false }) {
  const params = new URLSearchParams(search);
  if (!key || !/^phc_[A-Za-z0-9]+$/.test(key)) return { on: false, reason: 'no key' };
  if (params.get('analytics') === 'off') return { on: false, reason: 'opted out' };
  if (LOCAL_HOSTS.has(hostname) || hostname.endsWith('.local')) return { on: false, reason: 'local' };
  if (webdriver) return { on: false, reason: 'automated' };
  if (doNotTrack === '1' || doNotTrack === 'yes' || gpc) return { on: false, reason: 'do not track' };
  let api = 'https://us.i.posthog.com';
  try {
    const url = new URL(host || api);
    if (url.protocol === 'https:') api = url.origin;
  } catch { /* keep the default host */ }
  return { on: true, key, host: api };
}

/** The device and build details attached to every event. */
export function deviceProperties({ search = '', userAgent = '', coarse = false, revision = null }) {
  const params = new URLSearchParams(search);
  const app = /AppleWebKit/.test(userAgent) && !/Safari|Chrome|CriOS|FxiOS/.test(userAgent);
  const apple = /iPhone|iPad/.test(userAgent) ? 'ios' : /Macintosh/.test(userAgent) ? 'mac' : null;
  return {
    platform: app && apple ? apple + '-app' : coarse ? 'web-touch' : 'web-desktop',
    quality: params.get('quality') === 'low' ? 'low' : 'high',
    ...(revision ? { revision } : {}),
  };
}

/** The time played (play-clock.mjs), from the first game_start on. */
let playClock = null;
function startPlayClock() {
  if (playClock || typeof document === 'undefined') return;
  const clock = playClock = createPlayClock({
    now: () => performance.now(),
    send: (seconds, leaving) => track('time_played', { seconds }, leaving ? { transport: 'sendBeacon', send_instantly: true } : undefined),
  });
  clock.start(!document.hidden);
  setInterval(clock.tick, PLAY_TICK_MS);
  document.addEventListener('visibilitychange', () => { if (document.hidden) clock.hide(); else clock.show(); });
  addEventListener('pagehide', clock.hide);
  addEventListener('pageshow', () => { if (!document.hidden) clock.show(); }); // (back from the browser's page cache)
}

/** Record one game event. Cheap and safe to call from the frame loop's event paths. */
export function track(event, properties, options) {
  if (state === 'off') return;
  if (event === 'game_start') startPlayClock();
  try {
    if (client) client.capture(event, properties, options);
    else if (queue.length < MAX_QUEUED) queue.push([event, properties]);
  } catch { /* analytics never breaks the game */ }
}

/**
 * Decide once, after the start menu is ready, and load the client lazily if analytics is on.
 * `{ soon: true }` loads it at once: a start that failed has no menu to wait for, and its report must not be lost.
 */
let loadNow = null; // (the pending deferred load, so a failure can hurry it)
export function startAnalytics({ soon = false } = {}) {
  if (soon && state === 'loading' && loadNow) { loadNow(); return; }
  if (state !== 'waiting' || typeof document === 'undefined') return;
  const meta = document.querySelector('meta[name="fog-city-analytics"]');
  const config = analyticsConfig({
    key: meta?.content?.trim(), host: meta?.dataset.host, hostname: location.hostname, search: location.search,
    webdriver: Boolean(navigator.webdriver), doNotTrack: navigator.doNotTrack ?? globalThis.doNotTrack ?? null,
    gpc: Boolean(navigator.globalPrivacyControl),
  });
  if (!config.on) { state = 'off'; queue.length = 0; return; }
  state = 'loading';
  const load = () => import('posthog-js/dist/module.slim.no-external.js').then(({ posthog }) => {
    posthog.init(config.key, {
      api_host: config.host,
      ui_host: 'https://us.posthog.com',
      persistence: 'localStorage',
      person_profiles: 'identified_only',
      capture_pageview: true,
      capture_pageleave: true,
      autocapture: false,
      rageclick: false,
      capture_dead_clicks: false,
      capture_heatmaps: false,
      capture_performance: false,
      capture_exceptions: false,
      disable_session_recording: true,
      disable_surveys: true,
      disable_product_tours: true,
      disable_conversations: true,
      disable_web_experiments: true,
      disable_external_dependency_loading: true,
      advanced_disable_flags: true,
      respect_dnt: true,
      save_referrer: true,
    });
    posthog.register(deviceProperties({
      search: location.search, userAgent: navigator.userAgent,
      coarse: Boolean(globalThis.matchMedia?.('(pointer: coarse)').matches),
      revision: document.querySelector('meta[name="fogcity-revision"]')?.content?.slice(0, 12) || null,
    }));
    client = posthog;
    state = 'on';
    for (const [event, properties] of queue.splice(0)) track(event, properties);
  }).catch(() => { state = 'off'; queue.length = 0; });
  let started = false;
  const once = () => { if (started) return; started = true; loadNow = null; load(); };
  if (soon) { once(); return; }
  loadNow = once;
  setTimeout(() => {
    if (globalThis.requestIdleCallback) requestIdleCallback(once, { timeout: IDLE_TIMEOUT_MS });
    else once();
  }, LOAD_DELAY_MS);
}
