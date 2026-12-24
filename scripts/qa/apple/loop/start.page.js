// First of the loop player's page files (player.mjs joins them): the record that the Mac reads, and the address.
// Runs before any script of the game. The record is one small localStorage entry an event, because the app's page
// can reach no server: watch.mjs reads the simulator's storage file. `LT` is what the other files use.
/* global LT_OPTIONS */
const LT = (window.__loopTest = { key: 'fog-city.loop-test.', page: 1, stage: 'loop' });
{
  const store = localStorage, native = { later: window.setTimeout.bind(window), every: window.setInterval.bind(window), frame: window.requestAnimationFrame.bind(window), now: performance.now.bind(performance), date: Date.now };
  let n = 0;
  for (let i = 0; i < store.length; i++) if (store.key(i).startsWith(LT.key + 'e')) n = Math.max(n, Number(store.key(i).slice(LT.key.length + 1)) || 0);
  LT.native = native;
  LT.sleep = (ms) => new Promise((done) => native.later(done, ms));
  /** One event for the Mac: { at (epoch ms), page (how many times the page has opened), type, ... }. */
  LT.log = (type, data = {}) => {
    try { store.setItem(LT.key + 'e' + String(++n).padStart(6, '0'), JSON.stringify({ at: native.date(), page: LT.page, type, ...data })); }
    catch (error) { console.warn('loop test: the record is full', error); }
  };
  const read = () => { try { return JSON.parse(store.getItem(LT.key + 'plan') ?? 'null'); } catch { return null; } };
  LT.plan = (plan) => store.setItem(LT.key + 'plan', JSON.stringify(plan));
  // The plan of this page: the whole loop on a first visit; after the page was ended, going on from the same street.
  const before = read();
  LT.page = (before?.page ?? 0) + 1;
  LT.stage = before ? 'go-on' : 'loop';
  LT.expected = !before || before.kill === true;
  LT.plan({ page: LT.page, kill: false });

  // (the test hooks, the wait for the city that players have, no sound on the Mac's speakers, no server, no board)
  const params = new URLSearchParams(location.search);
  for (const [k, v] of Object.entries({ perf: '1', readyHold: '1', mute: '1', mp: '0', board: '0', analytics: 'off', comeBack: '1', ...LT_OPTIONS.query })) params.set(k, v);
  if (LT.stage === 'loop') params.set('opening', '1'); else params.delete('opening');
  const address = location.pathname + '?' + params + location.hash;
  if (address !== location.pathname + location.search + location.hash) {
    try { history.replaceState(history.state, '', address); }
    catch (error) {
      // (a page that may not change its address opens again with the right one: the same visit, not the next)
      LT.log('address', { error: String(error.message) });
      if (before) store.setItem(LT.key + 'plan', JSON.stringify(before)); else store.removeItem(LT.key + 'plan');
      location.replace(address);
    }
  }

  // Frame times, on the browser's own frames.
  let last = 0, gaps = [];
  const onFrame = (t) => { if (last && !document.hidden) gaps.push(t - last); last = document.hidden ? 0 : t; native.frame(onFrame); };
  native.frame(onFrame);
  /** The frames since the last call: { fps, p95, worst (ms), n }. */
  LT.frames = () => {
    const g = gaps.sort((a, b) => a - b), sum = g.reduce((s, v) => s + v, 0);
    gaps = [];
    return g.length ? { fps: +(1000 * g.length / sum).toFixed(1), p95: Math.round(g[Math.floor(g.length * .95)]), worst: Math.round(g.at(-1)), n: g.length } : { fps: 0, n: 0 };
  };

  LT.log('opened', { stage: LT.stage, expected: LT.expected, address: location.href, coarse: matchMedia('(pointer: coarse)').matches, screen: [innerWidth, innerHeight, devicePixelRatio], ios: navigator.userAgent.match(/OS (\d+[_\d]*)/)?.[1] ?? null });
  addEventListener('error', (e) => LT.log('page-error', { text: String(e.message || (e.target?.src ?? e.target?.href) || 'a file did not load').slice(0, 300) }), true);
  addEventListener('unhandledrejection', (e) => LT.log('page-error', { text: String(e.reason?.message ?? e.reason).slice(0, 300) }));
  document.addEventListener('visibilitychange', () => LT.log(document.hidden ? 'hidden' : 'shown', LT.brief?.() ?? {}));
  addEventListener('pagehide', () => LT.log('pagehide'));
  // (the test hooks show a frame counter over the game: players never see it)
  document.addEventListener('DOMContentLoaded', () => { const s = document.createElement('style'); s.textContent = '#perf{display:none!important}'; document.head.append(s); });
}
