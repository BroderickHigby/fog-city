// The pause menu in layers (owner, 2026-12-28, on a trainer ride with the Xbox controller: "it's so much scrolling ... We should
// probably just have like layers of like drive, radio, trainer, settings"; "driver name ... should probably be at the top";
// "I literally don't know how to quit the game"; issue 724).
// The menu keeps every button it had: index.js moves whole sections into four tabs, puts the driver name and a Quit button in a
// header above them, and shows one tab at a time. This file is the plan: no DOM, so the specs run in node.

import { row } from '../controls/bindings.mjs';

/** The tabs, in order. Drive opens first. */
export const TABS = Object.freeze([['drive', 'Drive'], ['radio', 'Radio'], ['trainer', 'Trainer'], ['settings', 'Settings']]);
export const TAB_IDS = Object.freeze(TABS.map(([id]) => id));

/**
 * The tab of one part of the menu. part: { id, labelledBy, classes } of a top-level child of #options. A part this file does not
 * know (a later build's section: multiplayer, a new mode) goes to Settings, so nothing is lost and the Drive tab stays short.
 */
export function tabFor({ id = '', labelledBy = '', classes = [] } = {}) {
  const has = (c) => classes.includes(c);
  if (labelledBy === 'opt-drive' || labelledBy === 'opt-explore' || has('mc-pause-more')) return 'drive';
  if (labelledBy === 'opt-radio' || has('mc-pause-host')) return 'radio';
  if (labelledBy === 'opt-trainer' || id === 'trainer-menu') return 'trainer';
  return 'settings';
}

/**
 * The Drive tab's front (UI review, 2026-12-29: "a AAA pause menu opens on Resume and the three or four things you would do
 * right now"; owner: "too much scrolling", "hard to read what to do"). In a race: leave it, or find the way. Driving free: a
 * race, the story, a sight, the garage, a fare. At most five; every other button the Drive section has moves under More,
 * in its own order, and a button that cannot be pressed now (Get out in a race) is not shown at all.
 */
export const DRIVE_FRONT = Object.freeze({ race: Object.freeze(['fare', 'where-to']), free: Object.freeze(['menu-race', 'menu-story', 'where-to', 'progress-garage', 'fare']) });
export const DRIVE_MAX = 5;

/**
 * Where each Drive button goes now. buttons: [{ id, shown, disabled }] in the section's order; racing: a race is on.
 * Returns { front: ids in DRIVE_FRONT's order, more: ids in the section's order, off: ids not shown at all }.
 */
export function driveFront(buttons, { racing = false } = {}) {
  const usable = buttons.filter((b) => b.shown && !b.disabled);
  const ids = new Set(usable.map((b) => b.id));
  const front = (racing ? DRIVE_FRONT.race : DRIVE_FRONT.free).filter((id) => ids.has(id)).slice(0, DRIVE_MAX);
  const more = usable.map((b) => b.id).filter((id) => !front.includes(id));
  const off = buttons.filter((b) => b.shown && b.disabled).map((b) => b.id);
  return { front, more, off };
}

/** The driver name in the menu's header: a plain label, the editing is in Settings (owner: the name "at the top"). */
export function nameLabel(name) {
  const n = typeof name === 'string' ? name.trim() : '';
  return n ? n : 'Driver';
}

/** Resume's label: the button that closes the menu (Esc at a keyboard, B with a controller). */
export function resumeLabel(device) {
  return withButton('Resume', 'menu-close', device);
}

/**
 * A menu button's label with the key or controller button that presses it, read from the shared list (controls/bindings.mjs):
 * "Resume · B" with a controller, "Resume · Esc" at a keyboard, "Resume" on touch.
 */
export function withButton(label, id, device) {
  const r = row(id);
  const name = device === 'pad' ? r?.pad : device === 'keys' ? r?.keys : null;
  return name ? `${label} · ${name}` : label;
}

/** A label from withButton split into its words and its button: "Quit · X" → ['Quit', 'X'], "Quit" → ['Quit', '']. */
export function labelParts(text) {
  const i = String(text).lastIndexOf(' · ');
  return i < 0 ? [String(text), ''] : [text.slice(0, i), text.slice(i + 3)];
}

/** The next tab for LB (-1) and RB (+1), wrapping. */
export function stepTab(at, direction, tabs = TAB_IDS) {
  const i = Math.max(0, tabs.indexOf(at));
  return tabs[(i + direction + tabs.length) % tabs.length];
}

/**
 * The controller's button for each key the menu names (key-names.mjs PAD, with the menu's own: LB and RB change tab, X quits).
 * A key with no button here is not shown while a controller is in hand: nobody presses B on a keyboard for "Bay FM".
 */
export const MENU_PAD = Object.freeze({ E: 'X', F: 'Y', T: 'View', R: 'D-pad ↑', Space: 'A', G: 'LB', Esc: 'Start' });

/** The name a key span shows: the key at a keyboard, the controller's button with a controller (or nothing), nothing on touch. */
export function keyLabel(key, device) {
  if (device === 'touch') return '';
  if (device === 'pad') return MENU_PAD[key] ?? '';
  return key;
}

/** The Quit button's own label: "Quit · X" with a controller, "Quit · Q" at a keyboard, "Quit" on touch. */
export function quitLabel(device) {
  return withButton('Quit', 'menu-quit', device);
}

/**
 * What the quit step says, before the player says yes. ride: { recording, connected, athlete } from the trainer (null when no
 * trainer rides). Returns { title, line, go, stay }: the two buttons' labels with the buttons that press them.
 */
export function quitPlan(ride, device) {
  const pad = device === 'pad';
  const choose = (label) => (pad ? withButton(label, 'menu-choose', device) : label);
  const go = choose('Quit'), stay = withButton('Keep driving', 'menu-close', device);
  if (ride?.recording && ride.connected) {
    return { title: 'End your ride?', line: `Your ride goes to Strava${ride.athlete ? ' (' + ride.athlete + ')' : ''}, then the game goes back to the start screen.`, go: choose('Save ride and quit'), stay };
  }
  if (ride?.recording) {
    return { title: 'End your ride?', line: 'Your ride is kept on this computer and goes to Strava by itself once you connect it. Connect now, or save it as a file for strava.com/upload. Then the game goes back to the start screen.', go: choose('Save ride and quit'), stay };
  }
  return { title: 'Quit this drive?', line: 'The game goes back to the start screen. Your money, cars and best times stay.', go, stay };
}

/** The line after the ride was sent, from the trainer's saveRide() answer ({ connected, sent, waiting }). */
export function savedLine(r) {
  if (!r) return 'Going back to the start screen…';
  if (r.sent) return 'Saved to Strava. Going back to the start screen…';
  if (r.connected) return 'Strava did not answer: the ride waits on this computer and goes next time. Going back to the start screen…';
  if (r.ride || r.waiting) return 'Your ride is kept on this computer and goes to Strava once you connect it (Connect your Strava on the start screen). Going back to the start screen…';
  return 'Going back to the start screen…';
}

/**
 * The menu's controller presses, this frame (edges): { lb, rb, x, a, b }. Returns what they do: { step: -1 | 1 } (tab) | { quit: 'open' }
 * | { quit: 'go' } | { quit: 'stay' } | null. confirming: the quit step is up.
 */
export function padAction(e, { confirming }) {
  if (confirming) {
    if (e.b) return { quit: 'stay' };
    return null; // (A presses the focused button: index.js leaves it to the menu's own A)
  }
  if (e.lb || e.rb) return { step: e.rb ? 1 : -1 };
  if (e.x) return { quit: 'open' };
  return null;
}

/**
 * A setting's name for its switch row: the button's text without its state ("Sound on" → "Sound", "Captions off" →
 * "Captions"). The switch itself shows on or off (review, 2026-12-29: settings drawn as buttons that read "on").
 */
export function switchLabel(text) {
  const t = String(text ?? '').replace(/[\s\u00a0]+/g, ' ').trim();
  // (a module that writes its key into the text, "Sound off · 0": the key goes too, the row is named by its setting)
  return t.replace(/\s*·\s*\S+$/, '').replace(/\s+(on|off)$/i, '').trim() || t;
}

/** A picker that is only On and Off (Speed blur) is a switch: its option values for on and off, or null. */
export function onOffPicker(options) {
  if (!Array.isArray(options) || options.length !== 2) return null;
  const on = options.find(([, label]) => /^on$/i.test(String(label).trim())), off = options.find(([, label]) => /^off$/i.test(String(label).trim()));
  return on && off ? { on: on[0], off: off[0] } : null;
}
