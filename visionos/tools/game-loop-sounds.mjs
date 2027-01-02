// The web game's own loops' sounds (waterfront/loop-sounds/index.js attachLoopSounds) in Node, for the specs that run
// it beside the headset's core/loop-sounds.mjs: its page, audio, loops and pad are stand-ins that the spec moves
// frame by frame. The page: the HUD shown, Bay FM's line (#bayfm-line) shown while `line` is on (as grid.js shows
// it while the radio holds a line), no race caption. The audio: the specs' own stand-in AudioContext
// (loop-sounds/test-audio.mjs), running, its clock moved to `t` each frame, audible unless `audible` is off. The
// loops: flow's live chain, as the spec hands it. The pad: the game's own pad.js createPad on a stand-in navigator
// whose one pad the spec moves, and a window that can send a key press; each pulse the pad plays is kept, a later part
// of one (pad.js `setTimeout(go, p.at * 1000)`, the rank's second beat) played at once and kept with its `at`.
import { attachLoopSounds } from '../../waterfront/loop-sounds/index.js';
import { createPad } from '../../waterfront/loop-sounds/pad.js';
import { fakeAudio } from '../../waterfront/loop-sounds/test-audio.mjs';

/** `chain()` flow's live chain. Returns the module and its stand-ins. */
export function gameLoopSounds({ chain, padConnected = true }) {
  const listeners = [];
  const page = { line: false, audible: true, t: 0 };
  const context = fakeAudio();
  const bus = context.createGain();
  const el = (id, extra = {}) => ({ id, isConnected: true, hidden: false, dataset: {}, ...extra });
  const hud = el('hud');
  const caption = el('race-caption', { hidden: true });
  const bayfm = el('bayfm-line');
  // (grid.js openRadio: `caption.dataset.air = heard ? '1' : ''; caption.hidden = !line || heard;`, a heard line here)
  Object.defineProperty(bayfm, 'hidden', { get: () => true });
  Object.defineProperty(bayfm.dataset, 'air', { get: () => (page.line ? '1' : ''), enumerable: true });
  const elements = { hud, 'race-caption': caption, 'bayfm-line': bayfm };
  const doc = { hidden: false, body: { classList: { contains: () => false } }, getElementById: (id) => elements[id] ?? null };
  const pulses = [];
  let later = 0;
  const gamepad = {
    connected: padConnected, axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })),
    vibrationActuator: { effects: ['dual-rumble'], playEffect: (type, o) => { pulses.push({ type, ms: o.duration, strong: o.strongMagnitude, weak: o.weakMagnitude, delay: o.startDelay, at: later }); return Promise.resolve('complete'); } },
  };
  const win = { listeners: {}, addEventListener(type, fn) { (this.listeners[type] ??= []).push(fn); } };
  const now = () => page.t * 1000;
  const pad = createPad({ nav: { getGamepads: () => [gamepad] }, target: win, now });
  const ctx = {
    on: (fn, types) => listeners.push({ fn, types }),
    audio: () => ({ context, output: bus, audible: () => page.audible }),
    $: (id) => elements[id] ?? null,
  };
  const api = { module: (id) => (id === 'flow' ? { chain } : null) };
  const sounds = attachLoopSounds(ctx, { now, loops: () => api, doc, pad });
  const played = () => Object.values(sounds.info().played).reduce((a, b) => a + b, 0);
  return {
    sounds, page, gamepad, pulses, context,
    /** A game event on the page's bus ({ ...detail, type, at }), to the listeners of its type. */
    emit(type, detail) {
      const e = Object.freeze({ ...detail, type, at: now() });
      for (const l of listeners) if (!l.types || l.types.includes(type)) l.fn(e);
    },
    /** A pad connected (pad.js's `gamepadconnected`). */
    connect() { gamepad.connected = true; for (const fn of win.listeners.gamepadconnected ?? []) fn({ type: 'gamepadconnected', gamepad }); },
    /** A key pressed on the page (pad.js: the pad is put down). */
    key() { for (const fn of win.listeners.keydown ?? []) fn({ type: 'keydown' }); },
    /** One drawn frame at `t` s: { dt, ticks, t, state }. Returns the cues it played ({ id, p, at } as index.js logs them). */
    frame(f) {
      page.t = f.t;
      context.run(f.t);
      const before = played();
      // (pad.js's timer for a pulse's later part, the frame's only one: run at once, the part marked with its time)
      const timer = globalThis.setTimeout;
      globalThis.setTimeout = (fn, ms) => { later = ms / 1000; try { fn(); } finally { later = 0; } return 0; };
      try { sounds.frame(f); } finally { globalThis.setTimeout = timer; }
      const n = played() - before;
      return n ? sounds.info().last.slice(-n) : [];
    },
  };
}
