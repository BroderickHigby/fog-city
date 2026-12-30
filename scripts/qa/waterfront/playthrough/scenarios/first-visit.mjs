// The first page as a player gets it: the plain address, a new browser profile, no robot in the page. Every other play opens the game
// with ?perf=1, which skips all of this: the start menu stands from the first moment, the city loads behind it (menu-starts/online.js),
// and Start race brings the loading photo as long as that city is not complete (menu-starts/curtain.mjs photoForStart).
// On 2026-12-29 two faults came in that no robot could see: in Chrome at Medium or High the road, the walls of the Ferry Building and
// the player's car stayed invisible for a whole visit (air-perf/open-ready-made.mjs), and a race counted down behind the photo.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { START_RACE, StepFailed, launchBrowser } from '../session.mjs';

/** What the game may be told on the plain address (menu-starts/online.js offerPlatforms): no counts of visitors, no sound. */
const QUIET_VISIT = { analytics: 'off', mute: '1' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** In the page: the loading photo and the race, at every change of either. One frame can take seconds on a software renderer: a look from outside would miss it.
 *  `__complete()`: is the city round the start complete, as the game itself decides about the photo (menu-starts/curtain.mjs photoForStart)? null: the page does
 *  not say. (body.city-ready comes with the first picture already, long before.) `lifted`: how long the photo stood, ms, and whether the city was complete when
 *  the game took it away. */
export function watchStart() {
  const seen = window.__start = { photo: [], counted: null, ran: null, behind: [], pressed: null, lifted: null };
  window.__complete = () => {
    let r = null;
    try { r = window.__airPerf?.info?.()?.ready; } catch { /* the game's own parts are not made yet */ }
    return r ? Boolean(r.cityReady || r.waitingFor === null) : null;
  };
  let photo = null, since = null;
  const look = () => {
    const at = Math.round(performance.now()), root = document.documentElement.classList, now = ['loading-photo', 'loading-photo-out'].some((c) => root.contains(c));
    if (now !== photo) { photo = now; seen.photo.push([at, now]); }
    // (asked in the moment in which it begins to fade: right after it the rest of the city joins piece by piece, and is "not complete" again each time)
    if (root.contains('loading-photo')) since ??= at;
    else if (since !== null) { seen.lifted ??= { after: at - since, complete: window.__complete() }; since = null; }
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

/** In the page: "Start race" after the menu's first picture of the city. Enter right then, when that is not complete yet. Or, with `whole`, a click in the
 *  first moment in which it is, and after so many seconds in any case. The question and the press are one call: while the rest of the city joins piece by piece
 *  it is "not complete" again for a moment, and a press in that moment rightly brings the photo. */
export function pressStart({ buttons, whole = 0 }) {
  document.addEventListener('DOMContentLoaded', () => {
    const wait = new MutationObserver(() => {
      if (!document.body.classList.contains('city-shown')) return;
      wait.disconnect();
      const from = performance.now(), press = () => {
        const complete = window.__complete();
        if (!complete && performance.now() - from < whole * 1000) { setTimeout(press, 100); return; }
        const button = [...document.querySelectorAll(buttons)].find((b) => b.checkVisibility()), box = button?.getBoundingClientRect();
        // (would a finger or a mouse reach it?)
        const covered = box ? !button.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)) : null;
        if (whole) button?.click();
        else (button ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
        window.__start.pressed = { at: Math.round(performance.now()), button: button?.textContent ?? null, covered, complete, photo: document.documentElement.classList.contains('loading-photo') };
      };
      setTimeout(press);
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

/** What is the same in every visit when the race counts: the sky, the towers, the palms and the Ferry Building, above the cars and the people. In cells of a picture
 *  of `columns` x `rows`, without the big number. */
const SCENERY = { columns: 64, rows: 36, top: 4, bottom: 16, number: { left: 26, right: 37, top: 8 } };
/** Two good visits are 0 to 1 percent apart. With the fault of 2026-12-29 (no walls, no palms) it was 28 to 41 percent. */
const APART = 5;

/** Two pictures of the countdown (JPEG files): so much of the scenery is not the same, in percent. */
export async function sceneryApart(first, second, open = launchBrowser) {
  const browser = await open();
  try {
    const page = await browser.newPage();
    return await page.evaluate(async ({ pictures, columns, rows, top, bottom, number }) => {
      const cells = [];
      for (const src of pictures) {
        const image = new Image(), c = document.createElement('canvas'), g = c.getContext('2d', { willReadFrequently: true });
        image.src = src; await image.decode();
        c.width = image.width; c.height = image.height; g.drawImage(image, 0, 0);
        const w = c.width / columns, h = c.height / rows, colors = [];
        for (let y = top; y < bottom; y++) for (let x = 0; x < columns; x++) {
          if (x >= number.left && x <= number.right && y >= number.top) continue;
          const d = g.getImageData(Math.round(x * w), Math.round(y * h), Math.round(w), Math.round(h)).data, sum = [0, 0, 0];
          for (let k = 0; k < d.length; k += 4) for (let i = 0; i < 3; i++) sum[i] += d[k + i];
          colors.push(sum.map((v) => v / (d.length / 4)));
        }
        cells.push(colors);
      }
      const other = cells[0].filter((color, n) => color.some((v, i) => Math.abs(v - cells[1][n][i]) > 30));
      return Math.round(1000 * other.length / cells[0].length) / 10;
    }, { ...SCENERY, pictures: [first, second].map((file) => `data:image/jpeg;base64,${readFileSync(file).toString('base64')}`) });
  } finally { await browser.close(); }
}

/** From here on the photo may go by the clock, complete or not (menu-starts/curtain.mjs CURTAIN.mostMs): a slow machine or a slow line. */
export const BY_CLOCK_MS = 40_000;

/** What is wrong with the press itself. */
function pressFaults(pressed) {
  if (!pressed?.button) return ['the menu had no "Start race" to press'];
  return [...(pressed.covered ? ['something lay over "Start race"'] : []),
    ...(typeof pressed.complete !== 'boolean' ? ['the page did not say whether the city was complete: nothing is known about the photo'] : [])];
}

/** What is wrong with a start that was pressed before the city was complete, `seen` as watchStart leaves it. */
export function earlyStartFaults({ pressed, photo, behind, counted, ran, lifted }) {
  const bad = pressFaults(pressed);
  if (!pressed?.button) return bad;
  if (!pressed.photo && pressed.complete === false) bad.push('no loading photo came, although the city was not complete');
  if (behind.length) bad.push(`the race was at "${behind[0][1]}" while the loading photo still stood in front of it`);
  const gone = photo.filter(([, on]) => !on).at(-1)?.[0] ?? 0;
  if (lifted?.complete === false && lifted.after < BY_CLOCK_MS) bad.push(`the loading photo went after ${(lifted.after / 1000).toFixed(1)} s, before the city was complete`);
  if (counted === null) bad.push('the race never counted down');
  else if (pressed.photo && counted < gone) bad.push(`the race counted ${Math.round((gone - counted) / 100) / 10} s before the photo was gone`);
  if (ran === null) bad.push('the race never ran');
  return bad;
}

/** What is wrong with a start that was pressed when the city was complete. (`pressed.complete` false: the machine was too slow for that, and the photo may come.) */
export function lateStartFaults({ pressed, photo, behind }) {
  return [...pressFaults(pressed), ...(pressed?.complete && photo.some(([, on]) => on) ? ['the loading photo came although the city was complete'] : []),
    ...(behind.length ? [`the race was at "${behind[0][1]}" while the loading photo still stood in front of it`] : [])];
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

/** What is wrong with the picture of the countdown, or of the finished city (`kind`: samePictures), `apart` as sceneryApart compares it with the one of a good visit; not a number: there was nothing to compare. */
export function pictureFaults(apart, visit = '', kind = 'count') {
  if (typeof apart !== 'number') return [`a picture of the ${kind === 'count' ? 'countdown' : 'finished city'} is missing${visit && ` (${visit})`}: nobody knows whether all of it was drawn`];
  return apart > APART ? [`${apart} percent of the towers, trees and walls look different from the first visit when ${kind === 'count' ? 'the race counts' : 'the city is finished'}: something is not drawn`] : [];
}

/**
 * Which pictures of two starts show the same city: 'count', those of the countdown, or 'finished', those of the finished city after it. On a machine
 * without a graphics chip the photo goes by its clock and shows an unfinished city, another one in each visit (12.9 percent apart, 2026-12-30).
 */
export const samePictures = (...starts) => (starts.some((start) => start?.lifted?.complete === false) ? 'finished' : 'count');

/** The page now, for the waits of this file. */
const look = (s) => s.call(() => ({
  menu: Boolean(document.querySelector('#intro.choosing')), shown: document.body.classList.contains('city-shown'), complete: window.__complete?.() ?? null,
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

/** A visit that presses Start race at the menu's first picture of the city, until the race runs. { start, programs, count: the file with the picture of the countdown,
 *  given to `keep` at once too } */
async function pressedAtOnce(s, scripts, name, keep = () => {}) {
  await s.visit({ ...QUIET_VISIT, quality: 'high' }, { scripts: [...scripts, [watchStart], [pressStart, { buttons: START_RACE }]] });
  await waitFor(s, 'the start menu', (v) => v.menu || v.start?.pressed, 60);
  await waitFor(s, 'the countdown', (v) => v.start.counted !== null, 400);
  const count = await s.picture(`${name}-count`);
  keep({ count });
  // (a machine without a graphics chip draws each picture for seconds: one needed 290 s from the first light to the green one, 2026-12-29)
  const { start, programs } = await waitFor(s, 'the race', (v) => v.start.ran !== null, 400);
  await s.picture(`${name}-race`);
  await waitFor(s, 'the finished city', (v) => v.complete, 300);
  const finished = await s.picture(`${name}-finished`);
  keep({ start, count, finished });
  return { start, programs, count, finished };
}

export const scenario = {
  id: 'first-visit', title: 'The first page as a player gets it: Start race at once, the same in Chrome at High, and Start race when the city is complete', viewport: { width: 1280, height: 720 }, minutes: 36, pictureWait: 240_000, task: '#421', // (a machine without a graphics chip needed more than 90 s for one picture, 2026-12-30)
  async run(s) {
    let whole = null; // the pictures of a browser that makes each graphics program when it is asked for: nothing can be missing in them
    await s.step('Start race at the first picture of the city: the loading photo stands until that is complete, and only then the race counts', async () => {
      const from = s.errors.length, { start } = await pressedAtOnce(s, [], 'early-start', (pictures) => { whole = pictures; });
      const bad = [...earlyStartFaults(start), ...ownErrors(s, from)];
      if (bad.length) throw new StepFailed(bad.join('; '), start);
      return start;
    });
    // (the press must come early here too: once the whole city stands behind the menu its programs are all there, also in a game with the fault)
    await s.step('The same in Chrome at High, which makes its graphics programs beside the game: none is used before it is there, and nothing is missing when the race counts', async () => {
      const from = s.errors.length, { start, programs, ...pictures } = await pressedAtOnce(s, [[slowPrograms, 30]], 'high');
      const kind = samePictures(whole?.start, start), first = whole?.[kind], second = pictures[kind];
      const apart = first && second ? await sceneryApart(path.join(s.o.out, first), path.join(s.o.out, second)) : null;
      const bad = [...programFaults(programs), ...pictureFaults(apart, [!first && 'the first visit', !second && 'this visit'].filter(Boolean).join(' and '), kind), ...earlyStartFaults(start), ...ownErrors(s, from)];
      if (bad.length) throw new StepFailed(bad.join('; '), { programs, apart, kind, start });
      return { programs, apart, kind, start };
    });
    // (at the lowest picture quality, where the city is complete soonest)
    await s.step('A player who looks at the menu until the city is complete: Start race brings no loading photo, and the race counts', async () => {
      const from = s.errors.length;
      // (a machine that needs more than five minutes for the city is not waited for: then this visit says nothing about the photo)
      await s.visit({ ...QUIET_VISIT, quality: 'low' }, { scripts: [[watchStart], [pressStart, { buttons: START_RACE, whole: 300 }]] });
      await waitFor(s, 'the first picture behind the start menu', (v) => v.shown, 300);
      await waitFor(s, 'the press when the city is complete', (v) => v.start.pressed, 360);
      await waitFor(s, 'the countdown', (v) => v.start.counted !== null, 260);
      const { start } = await waitFor(s, 'the race', (v) => v.start.ran !== null, 180);
      await s.picture('complete-race');
      const bad = [...lateStartFaults(start), ...ownErrors(s, from)];
      if (bad.length) throw new StepFailed(bad.join('; '), start);
      return start;
    });
  },
};
