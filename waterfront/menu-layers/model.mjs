// The pause menu in layers (owner, 2026-12-28, on a trainer ride with the Xbox controller: "it's so much scrolling ... We should
// probably just have like layers of like drive, radio, trainer, settings"; "driver name ... should probably be at the top";
// "I literally don't know how to quit the game"; issue 724).
// The menu keeps every button it had: index.js moves whole sections into four tabs, puts the driver name and a Quit button in a
// header above them, and shows one tab at a time. This file is the plan: no DOM, so the specs run in node.

/** The tabs, in order. Drive opens first. */
export const TABS = Object.freeze([['drive', 'Drive'], ['radio', 'Radio'], ['trainer', 'Trainer'], ['settings', 'Settings']]);
export const TAB_IDS = Object.freeze(TABS.map(([id]) => id));

/**
 * The tab of one part of the menu. part: { id, labelledBy, classes } of a top-level child of #options. A part this file does not
 * know (a later build's section: multiplayer, a new mode) goes to Settings, so nothing is lost and the Drive tab stays short.
 */
export function tabFor({ id = '', labelledBy = '', classes = [] } = {}) {
  const has = (c) => classes.includes(c);
  if (labelledBy === 'opt-drive' || labelledBy === 'opt-explore' || has('mc-pause-more') || has('mc-time')) return 'drive';
  if (labelledBy === 'opt-radio' || has('mc-pause-host')) return 'radio';
  if (labelledBy === 'opt-trainer' || id === 'trainer-menu') return 'trainer';
  return 'settings';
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
  return device === 'pad' ? 'Quit · X' : device === 'keys' ? 'Quit · Q' : 'Quit';
}

/**
 * What the quit step says, before the player says yes. ride: { recording, connected, athlete } from the trainer (null when no
 * trainer rides). Returns { title, line, go, stay }: the two buttons' labels with the buttons that press them.
 */
export function quitPlan(ride, device) {
  const pad = device === 'pad', keys = device === 'keys';
  const go = pad ? 'Quit · A' : 'Quit', stay = pad ? 'Keep driving · B' : keys ? 'Keep driving · Esc' : 'Keep driving';
  if (ride?.recording && ride.connected) {
    return { title: 'End your ride?', line: `Your ride goes to Strava${ride.athlete ? ' (' + ride.athlete + ')' : ''}, then the game goes back to the start screen.`, go: pad ? 'Save ride and quit · A' : 'Save ride and quit', stay };
  }
  if (ride?.recording) {
    return { title: 'End your ride?', line: 'Your ride is kept on this computer and goes to Strava once you connect it (Trainer → Strava). Then the game goes back to the start screen.', go: pad ? 'Save ride and quit · A' : 'Save ride and quit', stay };
  }
  return { title: 'Quit this drive?', line: 'The game goes back to the start screen. Your money, cars and best times stay.', go, stay };
}

/** The line after the ride was sent, from the trainer's saveRide() answer ({ connected, sent, waiting }). */
export function savedLine(r) {
  if (!r) return 'Going back to the start screen…';
  if (r.sent) return 'Saved to Strava. Going back to the start screen…';
  if (r.connected) return 'Strava did not answer: the ride waits on this computer and goes next time. Going back to the start screen…';
  if (r.ride || r.waiting) return 'Your ride is kept on this computer. Connect Strava in Trainer to send it. Going back to the start screen…';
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
