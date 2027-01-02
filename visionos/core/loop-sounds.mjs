// The loops' sounds and the controller's pulses on the headset: waterfront/loop-sounds, the short cues that tell a
// player of the flow chain without a look at the dashboard (a soft wooden tick for each move, a step higher with each
// multiplier; a lift when the multiplier rises; the bank's keys and sparkle; a lost chain's short fall) and a light
// pulse on a controller when a chain is banked.
//
// Every rule is the game's own module, run as it is: which cue a moment is and the chain's follower
// (loop-sounds/moments.mjs cueOfEvent, createChainMemo, followChain), when each cue plays, waits or goes
// (schedule.mjs createSchedule: the spacing, the cap, one big moment at a time, the waits behind a voice line and
// a hold), the scores' lengths (score.mjs scoreOf) and the pulses and the rule for "the player drives with the pad
// now" (pad.mjs PULSES, createPadWatch, padActive). What is here is loop-sounds/index.js's glue round them, word for
// word where it can be (the event handler, frame, and pad.js frame and pulse), with what a page has and the headset
// has not put as the headset has it:
//   - the game's events: flow's bank (`ctx.emit('flow', r)`, core/flow-session.mjs) and the career's new rank
//     (core/career-session.mjs `ctx.emit('rank', ...)`), handed to on(e) as the drive's bus (game-events.mjs) hands
//     them; the headset has none of the other loops yet (gigs, districts, relics ...), so their cues never come and
//     the relics' radar never shows (band 0: no ping, no cut);
//   - the chain: flow's live chain, the same object every frame, as index.js finds it in flow's chain();
//   - the hold: the loops' state's hold or a race (index.js holdNow: `s.hold || s.racing`), or the drive paused
//     (the game's menu, which is the loops' `menu` and so their hold; the headset's pause stops the drive's ticks,
//     so the state is read as it stood, with the pause as the menu); the page's hidden tab, photo mode and hidden
//     HUD are not the headset's;
//   - a voice line on air: Bay FM's host (the game's #bayfm-line shows while the radio's line callback holds a
//     line, heard or captioned: grid.js openRadio `caption.hidden = !line || heard`, `data-air = heard`, and index.js
//     `shown(el)` = `!el.hidden || el.dataset.air === '1'`); the race's caption stands only in a race, which holds
//     everything, and the headset speaks no other recorded line nor the browser's voice;
//   - silent: the app's sound has not started (index.js: no context or bus, or not running, or muted);
//   - the clock: the audio clock, seconds since the loops began on the display's frames (the app's frames, which
//     run on while the drive is paused, as an audio context's clock does); a cue starts `at` on it, up to the
//     schedule's lookahead ahead, and the app plays it that far after the frame (`delay`);
//   - the pad: pad.js looks at the first connected pad every 20 ticks while the player is at the wheel or on foot, and
//     a key or a touch puts it down; on the headset the pad is the controller the drive reads (its last sample),
//     a key pressed or the headset's look and pinch driving put it down (the controller then lies still: it stays
//     connected, as a pad on a page does), and its clock is the same audio clock in ms.
//     A pulse goes when the pad is the player's, as `actuator.playEffect('dual-rumble', { duration: ms,
//     strongMagnitude: strong, weakMagnitude: weak })` after `at` (pad.mjs PULSES).
// The cues' sounds are the game's own scores rendered by its own cue player (tools/capture-loop-sounds.mjs): the
// app plays the clip `<id>-<p>` at the cue's time.
import { createSchedule } from '../../waterfront/loop-sounds/schedule.mjs';
import { createChainMemo, cueOfEvent, followChain } from '../../waterfront/loop-sounds/moments.mjs';
import { PULSES, createPadWatch, padActive } from '../../waterfront/loop-sounds/pad.mjs';
import { CUE_IDS } from '../../waterfront/loop-sounds/score.mjs';

/** index.js's and pad.js's own numbers: ticks between two looks for a voice line (LINE_EVERY) and at the pad (EVERY). */
export const LOOP_SOUNDS = Object.freeze({ lineEvery: 6, padEvery: 20 });
/** The game's events index.js listens for (those the headset has: flow's bank). */
export const LOOP_EVENTS = Object.freeze(['flow', 'rank', 'gig', 'district', 'relic', 'request', 'happening', 'feat', 'regular', 'lost', 'grip', 'viewer', 'angel', 'coldchain', 'mixer', 'mission']);
/** The cues by number, as the bridge packs them (score.mjs CUE_IDS). */
export const LOOP_CUES = CUE_IDS;

/**
 * `host`: chain() flow's live chain (or null), line() a voice line is on air, pad() the controller's last sample
 * (a Gamepad's shape: { connected, axes, buttons }) or null while none drives.
 */
export function createLoopSounds(host = {}) {
  const schedule = createSchedule();
  const memo = createChainMemo();
  const facts = { hold: true, line: false, silent: true, band: 0, metres: Infinity };
  const pair = ['', 0];
  const watch = createPadWatch();
  let banks = 0, frames = 0, errors = 0, lastError = null, t = 0;
  let lineWait = 0, lineNow = false, lineFrames = 0, heldFrames = 0;
  let connected = false, padWait = 0, pulses = 0, lastPulse = null;
  const log = []; // (the last cues played: for tests and checks, as index.js keeps them)
  const chain = () => { try { return host.chain?.() ?? null; } catch { return null; } };
  const first = () => { try { const p = host.pad?.() ?? null; return p && p.connected !== false ? p : null; } catch { return null; } };

  // ---------------------------------------------------------------- the moments (index.js ctx.on)
  function on(e) {
    try {
      if (!LOOP_EVENTS.includes(e?.type) || e.type === 'relic') return;
      if (!cueOfEvent(e, pair)) return;
      if (e.type === 'flow') banks++;
      schedule.push(pair[0], pair[1]);
    } catch (error) { errors++; lastError = String(error); }
  }

  // ---------------------------------------------------------------- the pad (pad.js frame, pulse)
  /** Once a frame: `playing` the player is at the wheel or on foot. */
  function padFrame(ticks, playing) {
    // (pad.js: a pad that comes says so, `gamepadconnected`: `connected = true; wait = 0;`)
    if (!connected && first()) { connected = true; padWait = 0; }
    if (!connected || !playing || (padWait -= ticks) > 0) return;
    padWait = LOOP_SOUNDS.padEvery;
    const pad = first();
    if (!pad) { connected = false; return; }
    if (padActive(pad)) watch.pad(t * 1000);
  }
  /** The pulses for `id` (PULSES) when the player plays with the pad, into `out`. */
  function pulse(id, out) {
    const list = PULSES[id];
    if (!list || !connected || !watch.driving(t * 1000)) return false;
    for (const p of list) out.push({ at: p.at, ms: p.ms, strong: p.strong, weak: p.weak });
    pulses++; lastPulse = id;
    return true;
  }

  // ---------------------------------------------------------------- one display frame (index.js frame)
  /**
   * `dt` seconds of the display since the last frame, `ticks` the drive's ticks since then, `state` the loops' state
   * (loops/state.mjs loopState; null before the first tick: a hold), `silent` the app's sound has not started,
   * `paused` the drive is paused. Returns { cues: [{ id, p, at, delay }], pulses: [{ at, ms, strong, weak }] }.
   */
  function frame({ dt = 0, ticks = 0, state = null, silent = false, paused = false } = {}) {
    frames++;
    t += Math.max(0, Number(dt) || 0);
    const cues = [], felt = [];
    const s = state ?? { hold: true };
    const c = chain();
    if (c) { const cue = followChain(memo, c, banks); if (cue) schedule.push(cue, memo.p); }
    facts.hold = Boolean(paused || s.hold || s.racing);
    facts.silent = Boolean(silent);
    facts.band = 0;
    facts.metres = Infinity;
    // (a line is looked for only when it matters: a cue waits)
    if (!facts.hold && !facts.silent && (schedule.waiting() > 0 || schedule.pingSoon(LOOP_SOUNDS.lineEvery + ticks, facts.band, facts.metres))) {
      if ((lineWait -= ticks) <= 0) { lineWait = LOOP_SOUNDS.lineEvery; try { lineNow = Boolean(host.line?.()); } catch { lineNow = false; } }
    } else { lineWait = 0; lineNow = false; }
    facts.line = lineNow;
    if (schedule.waiting() > 0) { if (facts.hold) heldFrames++; else if (facts.line && !facts.silent) lineFrames++; }
    padFrame(ticks, Boolean(s.driving || s.onFoot));
    const out = schedule.frame(t, ticks, facts);
    for (let i = 0; i < out.felt; i++) pulse(out.feel[i], felt);
    if (out.n && !facts.silent) {
      for (let i = 0; i < out.n; i++) {
        const e = out.play[i];
        cues.push({ id: e.id, p: e.p, at: e.at, delay: Math.max(0, e.at - t) });
        log.push({ id: e.id, p: e.p, at: +e.at.toFixed(3) });
      }
      if (log.length > 40) log.splice(0, log.length - 40);
    }
    return { cues, pulses: felt };
  }

  return {
    on,
    frame,
    /** A key pressed or the headset's look and pinch drive: the player put the pad down (pad.js keydown, touch). */
    other: () => watch.other(t * 1000),
    info() {
      return {
        facts: { ...facts }, chain: Boolean(chain()), frames, errors, lastError, banks, clock: t,
        behind: { line: lineFrames, hold: heldFrames },
        ...schedule.info(), last: log.slice(-12),
        pad: { connected, driving: watch.driving(t * 1000), pulses, last: lastPulse, ...watch.info(t * 1000) },
      };
    },
    /** Queue cue `id` with its number `p` by hand (tests, checks): true when it waits now. */
    cue: (id, p = 0) => schedule.push(id, p),
  };
}
