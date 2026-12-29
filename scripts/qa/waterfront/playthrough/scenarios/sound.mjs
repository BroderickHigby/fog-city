// Does the game sound as it should? Every other scenario plays with the sound off. This one opens the game with the sound
// on, starts the race with a real click (a browser lets a page make sound only after one) and listens to everything that
// goes to the loudspeaker (../sound.page.js): the song starts and goes on without a hole, "Next track" plays another song,
// the car has a sound of its own when the radio is off, the Menu's sound button makes the game silent and brings the
// sound back, and so does another tab over the game. It plays on the real clock, because sound does. It plays in Chrome and in Safari (../webdriver.mjs).
// It does not judge the sound: whether a song is too loud beside the engine is for scripts/qa/waterfront/sound-mix.mjs.
import { START_RACE, StepFailed } from '../session.mjs';
import { keysOn } from './keys.mjs';

const PAGES = [new URL('../keys.page.js', import.meta.url), new URL('../sound.page.js', import.meta.url)];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Levels in dB below full scale. A song on the radio plays at -30 to -10; under QUIET nobody hears anything. */
export const LOUD = -50, QUIET = -70;

/**
 * What the meter heard: `notes` are [the sound clock's time, level] of a tenth of a second each. `seconds` of sound, its
 * mean `level`, the longest silence in it (`hole`, in seconds), and the share of the time that something played (`heard`).
 */
export function hear(notes) {
  let power = 0, quiet = 0, run = 0, hole = 0;
  for (const [, db] of notes) {
    power += 10 ** (db / 10);
    run = db < QUIET ? run + 1 : 0;
    if (db < QUIET) quiet++;
    hole = Math.max(hole, run);
  }
  const n = notes.length;
  return { seconds: +(n / 10).toFixed(1), level: n ? Math.round(10 * Math.log10(power / n)) : null, hole: +(hole / 10).toFixed(1), heard: n ? +(1 - quiet / n).toFixed(2) : 0 };
}

/** The faults of a stretch in which a song should play without a stop: `a` and `b` are looks at its start and its end. */
export function songFaults(a, b, sound) {
  const real = (b.now - a.now) / 1000, clock = b.time - a.time, song = b.radio.elapsed - a.radio.elapsed, bad = [];
  if (b.state !== 'running') bad.push(`the sound is "${b.state}"`);
  if (clock < real * .9) bad.push(`the sound clock went on for ${clock.toFixed(1)} s in ${real.toFixed(1)} s`);
  if (sound.hole > 2) bad.push(`it was silent for ${sound.hole} s`);
  if (!(sound.level > LOUD)) bad.push(`its level is ${sound.level} dB`);
  // (a song that ends in this stretch: the next one begins at 0)
  if (a.radio.title === b.radio.title && song < real * .8) bad.push(`"${b.radio.title}" went on for ${song.toFixed(1)} s in ${real.toFixed(1)} s`);
  return bad;
}

const look = (s) => s.eval(() => window.__pt.sound.look());
const take = (s) => s.eval(() => window.__pt.sound.take());

/** Look every half second until `done(look, notes)`; `notes` is what the meter heard meanwhile. */
async function listen(s, what, done, seconds) {
  await take(s);
  const notes = [], from = Date.now();
  for (;;) {
    const a = await look(s);
    notes.push(...await take(s));
    if (a.failure) throw new StepFailed(`The meter does not work here: ${a.failure}`, { look: a });
    if (done(a, notes)) return { after: +((Date.now() - from) / 1000).toFixed(1), look: a, notes };
    if (Date.now() - from > seconds * 1000) throw new StepFailed(`${what}: not within ${seconds} s`, { look: a, sound: hear(notes), last: notes.slice(-5) });
    await s.view(); // (the findings and the trace go on)
    await sleep(500);
  }
}
/** Is the end of the notes loud, or silent, for `tenths`? */
const ends = (notes, tenths, ok) => notes.length >= tenths && notes.slice(-tenths).every(([, db]) => ok(db));
const plays = (a, notes) => a.state === 'running' && Boolean(a.radio?.playing) && ends(notes, 3, (db) => db > LOUD);

/** A real click on the middle of a control, as a player's mouse makes it. Fails when something else lies there. */
async function click(s, selector) {
  // (a control in another tab of the Menu, waterfront/menu-layers: the mouse takes that tab first)
  const tab = await s.eval((sel) => document.querySelector(sel)?.closest('.ml-off[data-ml-tab]')?.dataset.mlTab ?? null, selector);
  if (tab) await click(s, `.ml-tabs button[data-tab="${tab}"]`);
  const at = await s.eval((sel) => {
    const all = [...document.querySelectorAll(sel)], el = all.find((e) => e.getBoundingClientRect().width) ?? all[0];
    if (!el) return { why: 'it is not on the page' };
    el.scrollIntoView({ block: 'nearest' });
    const b = el.getBoundingClientRect(), x = b.x + b.width / 2, y = b.y + b.height / 2, top = document.elementFromPoint(x, y);
    if (!b.width) return { why: 'it does not show' };
    if (el.disabled) return { why: 'it is off' };
    return top && (el === top || el.contains(top)) ? { x, y } : { why: `${top ? top.id || top.className || top.tagName : 'nothing'} lies over it` };
  }, selector);
  if (at.why) throw new StepFailed(`No click on ${selector}: ${at.why}`);
  await s.page.mouse.move(at.x, at.y);
  await s.page.mouse.down();
  await s.page.mouse.up();
}
/** With the Menu open: Escape opens and closes it. */
async function inMenu(s, work) {
  const press = async (open) => {
    await s.page.keyboard.press('Escape');
    await s.until(open ? 'the Menu to open' : 'the Menu to close', (v) => Boolean(v.menuOpen) === open, { sim: 10, wall: 30 });
  };
  await press(true);
  try { return await work(); } finally { await press(false); }
}

export const scenario = {
  id: 'sound',
  title: 'With the sound on: a click brings the song, it plays without a hole, next track, the car\'s own sound, sound off and on, silent behind another tab',
  // (the song of the first visit, and the start menu of the first visit)
  query: { opening: '1', mute: null },
  page: PAGES,
  minutes: 20,
  // (a window with room for the whole Menu)
  viewport: { width: 1280, height: 720 },
  async run(s) {
    const start = await s.step('Open the game with the sound on', async () => {
      const v = await s.boot(scenario.query);
      if (v.mode !== 'intro') throw new StepFailed(`The game opened in "${v.mode}", not on its start menu`);
      await s.warp(false);
      const a = await look(s);
      return { bootSeconds: s.bootSeconds, state: a.state, radio: a.radio };
    });
    if (!start.ok) return;

    const song = await s.step('A click on the race button brings the song', async () => {
      await click(s, START_RACE);
      // (and the car goes at the green light, as a player's does: the meter listens meanwhile)
      await keysOn(s);
      await s.goal({ kind: 'race', launch: true });
      const h = await listen(s, 'the song', plays, 45);
      return { after: h.after, title: h.look.radio.title, contexts: h.look.contexts, ...hear(h.notes.slice(-10)) };
    });
    if (!song.ok) return;

    await s.step('The song goes on while the car drives', async () => {
      await s.until('the race to leave the menu', (v) => v.mode === 'driver' && v.race.phase !== 'idle', { sim: 30, wall: 120 });
      const a = await look(s);
      const h = await listen(s, '25 s of driving', (b) => b.now - a.now > 25000, 60);
      const sound = hear(h.notes), bad = songFaults(a, h.look, sound), v = await s.view();
      if (bad.length) throw new StepFailed(bad.join('; '), { a, b: h.look, sound });
      return { title: h.look.radio.title, ...sound, race: v.race.phase, metres: Math.round(v.race.s) };
    });

    await s.step('"Next track" in the Menu plays another song', async () => {
      const before = (await look(s)).radio.title;
      await inMenu(s, () => click(s, '#next-track'));
      const h = await listen(s, 'the next song', (a, notes) => a.radio.title !== before && plays(a, notes), 30);
      return { after: h.after, before, now: h.look.radio.title };
    });

    await s.step('The car has a sound of its own with the radio off', async () => {
      await inMenu(s, () => click(s, '#radio'));
      const off = await look(s);
      if (off.radio.enabled || off.radio.playing) throw new StepFailed('The radio still plays after a click on its button', { off });
      const h = await listen(s, 'the car', (a, notes) => ends(notes, 10, (db) => db > LOUD), 30);
      return { after: h.after, ...hear(h.notes.slice(-10)) };
    });

    await s.step('The radio plays again after a second click', async () => {
      await inMenu(s, () => click(s, '#radio'));
      const h = await listen(s, 'the song', plays, 30);
      return { after: h.after, title: h.look.radio.title };
    });

    await s.step('The sound button: silent, and the sound back', async () => {
      await inMenu(s, () => click(s, '#mute'));
      const off = await listen(s, 'silence', (a, notes) => ends(notes, 10, (db) => db < QUIET), 10);
      if (!/off/i.test(off.look.button)) throw new StepFailed(`The game is silent and its button says "${off.look.button}"`, { look: off.look });
      await inMenu(s, () => click(s, '#mute'));
      const on = await listen(s, 'the sound', plays, 20);
      if (!/on/i.test(on.look.button)) throw new StepFailed(`The game sounds and its button says "${on.look.button}"`, { look: on.look });
      return { silentAfter: off.after, backAfter: on.after };
    });

    // (Safari's window is really hidden, webdriver.mjs; a page in Playwright's Chrome is only told so, and its frames go on)
    await s.step('Behind another tab the game is silent, and the sound comes back with it', async () => {
      const hide = (on) => (s.page.setHidden ? s.page.setHidden(on) : s.eval((v) => window.__pt.tellHidden(v), on));
      let notes;
      await hide(true);
      try { await sleep(1500); await take(s); await sleep(4000); notes = await take(s); } finally { await hide(false); }
      const loud = notes.filter(([, db]) => db >= QUIET);
      if (loud.length) throw new StepFailed(`Behind another tab the game still sounds: ${loud.length} of ${notes.length} tenths of a second`, { sound: hear(notes) });
      const back = await listen(s, 'the sound', plays, 20);
      return { behind: hear(notes), backAfter: back.after };
    });
  },
};
