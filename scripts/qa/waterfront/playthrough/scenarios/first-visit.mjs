// The first page as a player gets it: the plain address, a new browser profile, no robot in the page. Every other play opens the game
// with ?perf=1, which skips all of this: the start menu stands from the first moment, the city loads behind it (menu-starts/online.js),
// and Start race brings the loading photo as long as that city is not complete (menu-starts/curtain.mjs photoForStart).
// On 2026-12-29 two faults came in that no robot could see: in Chrome at Medium or High the road, the walls of the Ferry Building and
// the player's car stayed invisible for a whole visit (air-perf/open-ready-made.mjs), and a race counted down behind the photo.
import { START_RACE, StepFailed } from '../session.mjs';

/** What the game may be told on the plain address (menu-starts/online.js offerPlatforms): no counts of visitors, no sound. */
const QUIET_VISIT = { analytics: 'off', mute: '1' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** In the page: the loading photo and the race, at every change of either. One frame can take seconds on a software renderer: a look from outside would miss it. */
export function watchStart() {
  const seen = window.__start = { photo: [], counted: null, ran: null, behind: [], pressed: null };
  let photo = null;
  const look = () => {
    const at = Math.round(performance.now()), now = ['loading-photo', 'loading-photo-out'].some((c) => document.documentElement.classList.contains(c));
    if (now !== photo) { photo = now; seen.photo.push([at, now]); }
    const count = document.getElementById('race-count'), clock = document.getElementById('race-clock')?.textContent ?? '';
    const counts = Boolean(count && !count.hidden), runs = /[1-9]/.test(clock.split('·')[0]);
    if (counts) seen.counted ??= at;
    if (runs) seen.ran ??= at;
    if (now && (counts || runs) && seen.behind.length < 5) seen.behind.push([at, counts ? count.textContent : clock]);
  };
  document.addEventListener('DOMContentLoaded', () => {
    const watch = new MutationObserver(look), text = { attributes: true, childList: true, characterData: true, subtree: true };
    watch.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    for (const id of ['race-count', 'race-status']) { const e = document.getElementById(id); if (e) watch.observe(e, text); }
    look();
  });
}

/** In the page: Enter on "Start race" right after the menu's first picture of the city, when that is not complete yet. */
export function pressAtFirstPicture(buttons) {
  document.addEventListener('DOMContentLoaded', () => {
    const wait = new MutationObserver(() => {
      if (!document.body.classList.contains('city-shown')) return;
      wait.disconnect();
      setTimeout(() => {
        const button = [...document.querySelectorAll(buttons)].find((b) => b.checkVisibility()), ready = document.body.classList.contains('city-ready');
        (button ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
        window.__start.pressed = { at: Math.round(performance.now()), button: button?.textContent ?? null, ready, photo: document.documentElement.classList.contains('loading-photo') };
      });
    });
    wait.observe(document.body, { attributes: true, attributeFilter: ['class'] });
  });
}

/**
 * In the page: the browser makes graphics programs beside the game, as Chrome does on a real computer (KHR_parallel_shader_compile, which the
 * browser of the tests does not have). Each is ready `ms` after it was sent, one after the other, and one that was never sent counts as
 * ready, as in Chrome. `__programs` counts what three.js reads or draws before it was sent: such a one draws nothing, for the whole visit.
 */
export function slowPrograms(ms) {
  const P = WebGL2RenderingContext.prototype, DONE = 0x91b1, UNIFORMS = 0x8b86, ATTRIBUTES = 0x8b89, sent = new WeakMap(), blind = new WeakSet();
  const count = window.__programs = { sent: 0, readEarly: 0, blindDraws: 0 };
  let free = 0, used = null;
  const own = Object.fromEntries(['getExtension', 'linkProgram', 'getProgramParameter', 'useProgram'].map((name) => [name, P[name]]));
  P.getExtension = function (name) { return name === 'KHR_parallel_shader_compile' ? { COMPLETION_STATUS_KHR: DONE } : own.getExtension.call(this, name); };
  P.linkProgram = function (p) { free = Math.max(free, performance.now()) + ms; sent.set(p, free); count.sent++; return own.linkProgram.call(this, p); };
  P.getProgramParameter = function (p, what) {
    if (what === DONE) return !sent.has(p) || performance.now() >= sent.get(p);
    if ((what === UNIFORMS || what === ATTRIBUTES) && !sent.has(p)) { blind.add(p); count.readEarly++; }
    return own.getProgramParameter.call(this, p, what);
  };
  P.useProgram = function (p) { used = p; return own.useProgram.call(this, p); };
  for (const name of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) {
    const draw = P[name];
    P[name] = function (...a) { if (used && blind.has(used)) count.blindDraws++; return draw.apply(this, a); };
  }
}

/** What is wrong with a start that was pressed before the city was complete, `seen` as watchStart leaves it. */
export function earlyStartFaults({ pressed, photo, behind, counted, ran }) {
  const bad = [];
  if (!pressed?.button) return ['the menu had no "Start race" at the first picture of the city'];
  if (!pressed.photo && !pressed.ready) bad.push('no loading photo came, although the city was not complete');
  if (behind.length) bad.push(`the race was at "${behind[0][1]}" while the loading photo still stood in front of it`);
  const gone = photo.filter(([, on]) => !on).at(-1)?.[0] ?? 0;
  if (counted === null) bad.push('the race never counted down');
  else if (pressed.photo && counted < gone) bad.push(`the race counted ${Math.round((gone - counted) / 100) / 10} s before the photo was gone`);
  if (ran === null) bad.push('the race never ran');
  return bad;
}

/** What is wrong with the graphics programs of a visit, `programs` as slowPrograms counts them. */
export function programFaults({ sent, readEarly, blindDraws }) {
  const bad = [];
  // (at High the start of the game draws with more than 300)
  if (sent < 100) bad.push(`the game made only ${sent} graphics programs: this visit says nothing about them`);
  if (readEarly) bad.push(`${readEarly} graphics programs were read before they were sent to the browser`);
  if (blindDraws) bad.push(`${blindDraws} times something was drawn with such a program: it stays invisible`);
  return bad;
}

/** The page now, for the waits of this file. */
const look = (s) => s.call(() => ({
  menu: Boolean(document.querySelector('#intro.choosing')), shown: document.body.classList.contains('city-shown'), ready: document.body.classList.contains('city-ready'),
  failed: document.getElementById('game-recovery')?.open ? document.getElementById('recovery-message')?.textContent ?? 'open' : null, start: window.__start ?? null, programs: window.__programs ?? null,
}));
async function waitFor(s, what, done, seconds) {
  for (const end = Date.now() + seconds * 1000; ;) {
    // (one piece of the city's making can hold a slow machine for more than the minute that a call waits: that is not what is tested here)
    const v = await look(s).catch((error) => { if (!error.detail?.hang || s.stopped || Date.now() > end) throw error; s.log('the page was busy for a minute'); return null; });
    if (!v) continue;
    if (v.failed) throw new StepFailed(`The game showed its failure dialog while waiting for: ${what}`, { dialog: v.failed });
    if (done(v)) return v;
    if (Date.now() > end) throw new StepFailed(`${what}: not within ${seconds} s`, v);
    await sleep(300);
  }
}
const ownErrors = (s, from) => s.errors.slice(from).filter((e) => e.kind === 'page-error').map((e) => 'an error in the page: ' + e.text);

export const scenario = {
  id: 'first-visit', title: 'The first page as a player gets it: Start race at once, and Chrome at High', viewport: { width: 1280, height: 720 }, minutes: 20, task: '#421',
  async run(s) {
    await s.step('Start race at the first picture of the city: the loading photo stands until that is complete, and only then the race counts', async () => {
      const from = s.errors.length;
      await s.visit({ ...QUIET_VISIT, quality: 'low' }, { scripts: [[watchStart], [pressAtFirstPicture, START_RACE]] });
      await waitFor(s, 'the start menu', (v) => v.menu || v.start?.pressed, 60);
      await waitFor(s, 'the countdown', (v) => v.start.counted !== null, 260);
      await s.picture('early-start-count');
      const { start } = await waitFor(s, 'the race', (v) => v.start.ran !== null, 120);
      await s.picture('early-start-race');
      const bad = [...earlyStartFaults(start), ...ownErrors(s, from)];
      if (bad.length) throw new StepFailed(bad.join('; '), start);
      return start;
    });
    await s.step('Chrome at High makes its graphics programs beside the game: none is used before it is there, in the menu and in the race', async () => {
      const from = s.errors.length;
      await s.visit({ ...QUIET_VISIT, quality: 'high' }, { scripts: [[slowPrograms, 30], [watchStart]] });
      await waitFor(s, 'the city behind the start menu', (v) => v.ready && v.shown, 300);
      await s.picture('high-menu');
      await s.click(START_RACE);
      await waitFor(s, 'the countdown', (v) => v.start.counted !== null, 260);
      await s.picture('high-count');
      const { programs, start } = await waitFor(s, 'the race', (v) => v.start.ran !== null, 180);
      await s.picture('high-race');
      const bad = [...programFaults(programs), ...(start.behind.length ? [`the race was at "${start.behind[0][1]}" while the loading photo still stood in front of it`] : []), ...ownErrors(s, from)];
      if (bad.length) throw new StepFailed(bad.join('; '), { programs, start });
      return { programs, start };
    });
  },
};
