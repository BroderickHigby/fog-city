// Every button of the game in one place (issue 760): what each key and each controller button does, and in which mode.
// The pause menu's and the start screen's controls list (start-menu.js fillControlGuide), the drift and back-up hints
// (control-hints/hints.mjs) and waterfront/CONTROLS.md (made by scripts/controls-md.mjs) all read this list.
// bindings.spec-node.mjs fails when a key or a button of the game changes and this list does not: it presses the real
// handlers (pad-buttons.mjs, key-names.mjs, menu-layers/model.mjs) and reads the keys main.js and the gun handle.
// Pure: no DOM.

/** The modes, in the order CONTROLS.md lists them. */
export const MODES = Object.freeze([
  ['drive', 'Driving'],
  ['race', 'In a race'],
  ['robot-night', 'Robot night'],
  ['gun', 'With a gun out'],
  ['foot', 'On foot'],
  ['trainer', 'On a smart trainer'],
  ['challenge', 'In a street challenge'],
  ['look', 'Camera and sound'],
  ['menu', 'In the menu'],
]);

/**
 * The rows. id: stable name. modes: where the row holds. keys: the keyboard's keys, as the guide draws them (words like "Hold"
 * and "/" are not keys). pad: the controller's buttons, Xbox names. section: the keyboard guide's heading; padSection: the
 * controller guide's (null: not in it). padAction: the controller guide's own wording. guns: only where guns are allowed.
 * tune: the keyboard part with the race tune on and off. pad null: no controller button does it; keys null: no key does.
 * padSection null with a pad: the button works, but the controller guide leaves the row out (its robot, scripts/qa/waterfront/
 * playthrough/scenarios/pad-bindings.mjs, presses every row of that guide, and has no check for these yet).
 */
export const ROWS = Object.freeze([
  // driving
  { id: 'gas', modes: ['drive', 'race'], action: 'Accelerate', keys: 'W / ↑', pad: 'RT', padAction: 'Gas', section: 'Driving' },
  { id: 'steer-left', modes: ['drive', 'race'], action: 'Steer left', keys: 'A / ←', pad: null, section: 'Driving' },
  { id: 'steer-right', modes: ['drive', 'race'], action: 'Steer right', keys: 'D / →', pad: null, section: 'Driving' },
  { id: 'steer', modes: ['drive', 'race', 'trainer'], action: 'Steer', keys: null, pad: 'Left stick', section: null },
  { id: 'brake', modes: ['drive', 'race'], action: 'Brake, then reverse', keys: 'S / ↓', tune: ['S / ↓', 'Hold S / ↓'], pad: 'LT', section: 'Driving',
    hint: Object.freeze({ pad: 'LT', keys: 'S' }) },
  // (LB boosts only in a race: race/input.mjs; in the street the car's LB does nothing, and on foot it grabs)
  { id: 'boost', modes: ['drive', 'race'], action: 'Boost', keys: 'Shift', pad: 'A', tunePad: ['A / LB', 'A'], modePad: { drive: 'A', race: 'A / LB' }, section: 'Driving' },
  // (the hint at the bottom of the screen names RB: owner, 2026-12-29, "right bumper drift")
  { id: 'drift', modes: ['drive', 'race'], action: 'Drift', keys: 'Space + steer', pad: 'B / RB + steer', section: 'Driving', note: 'B off the gas also brakes',
    hint: Object.freeze({ pad: 'RB', keys: 'Space' }) },
  { id: 'horn', modes: ['drive', 'race'], action: 'Sound horn', keys: 'H', pad: 'R3', section: 'Driving' },
  { id: 'reset', modes: ['drive', 'race'], action: 'Return to route', keys: 'R', pad: 'D-pad ↑', section: 'Driving', note: 'D-pad ↑ is a gear while a trainer rides, unless the reset prompt shows' },
  // fares and races
  { id: 'race-start', modes: ['drive'], action: 'Start a race', keys: 'T', pad: 'View', section: 'Fares & races' },
  { id: 'fare', modes: ['drive'], action: 'Find a fare, or let the rider out', keys: 'E', pad: 'X', padAction: 'Find a fare', section: 'Fares & races' },
  { id: 'rocket', modes: ['race'], action: 'Fire a rocket in a race', keys: 'X', pad: 'X / Y', section: 'Fares & races' },
  { id: 'leave-race', modes: ['race'], action: 'Leave the race', keys: 'Hold E', pad: null, section: 'Fares & races', note: 'on a controller: from the menu' },
  { id: 'dax', modes: ['drive'], action: 'Challenge Dax', keys: 'H twice when Dax calls', pad: 'R3 twice when Dax calls', padSection: null, section: 'Fares & races' },
  { id: 'career', modes: ['drive'], action: 'Career, gigs and relics', keys: 'I', pad: null, section: 'Fares & races' },
  { id: 'next', modes: ['drive'], action: 'Next chapter', keys: null, pad: 'D-pad ↓', section: null },
  { id: 'door', modes: ['drive', 'foot'], action: 'Get out', keys: 'F / tap S', pad: 'Y', padAction: 'Get out, or in', section: 'On foot' },
  // on foot
  { id: 'walk', modes: ['foot'], action: 'Walk', keys: 'W A S D / arrows', pad: null, section: 'On foot' },
  { id: 'run', modes: ['foot'], action: 'Run', keys: 'Shift', pad: 'R3', padAction: 'Run on foot', section: 'On foot' },
  { id: 'jump', modes: ['foot'], action: 'Jump or vault', keys: 'Space / J', pad: 'A', padAction: 'Jump on foot', section: 'On foot' },
  { id: 'grab', modes: ['foot'], action: 'Grab or release', keys: 'G', pad: 'LB', padSection: null, section: 'On foot' },
  { id: 'get-in', modes: ['foot'], action: 'Get in a car', keys: 'F', pad: null, section: 'On foot' },
  { id: 'take-car', modes: ['foot'], action: 'Drive a nearby car', keys: 'E', pad: null, section: 'On foot' },
  // (small-talk/: beside a person who stands; an offer on the screen, a gun that is out and Robot night have the button first)
  { id: 'talk', modes: ['foot'], action: 'Talk to somebody near', keys: 'E', pad: 'X', padSection: null, section: 'On foot' },
  // (the same press as 'reset' in the car, main.js recover: the player sits at the wheel again. With a gun out R reloads, and with the ray gun D-pad ↑ changes the shot)
  { id: 'back-to-wheel', modes: ['foot'], action: 'Back to the wheel', keys: 'R', pad: 'D-pad ↑', padSection: null, section: null },
  // Robot night: the ray gun (owner, 2026-12-28: "press X to pull out a gun and left bumper to shoot")
  { id: 'night-pull', modes: ['robot-night'], action: 'Robot night: pull the ray gun', keys: '3', pad: 'X', guns: true, section: 'Guns' },
  { id: 'night-fire', modes: ['robot-night'], action: 'Robot night: fire', keys: 'Click', pad: 'LB in the car / RT on foot', guns: true, section: 'Guns' },
  // a gun out
  { id: 'gun-pull', modes: ['gun'], action: 'Pull a gun', keys: '1 / 2 / 3', pad: 'D-pad ← / →', padAction: 'Pull or change a gun', guns: true, section: 'Guns' },
  { id: 'gun-aim', modes: ['gun'], action: 'Aim', keys: 'Mouse', pad: 'RT half way', guns: true, section: 'Guns' },
  { id: 'gun-shoot', modes: ['gun'], action: 'Shoot', keys: 'Click / X', pad: 'RT on foot / LB in the car', guns: true, section: 'Guns' },
  { id: 'gun-kind', modes: ['gun'], action: 'Change the shot', keys: 'Z / wheel', pad: 'D-pad ↑ with the ray gun', guns: true, section: 'Guns' },
  { id: 'gun-reload', modes: ['gun'], action: 'Reload', keys: 'R', pad: 'X with a gun out', padAction: 'Reload', guns: true, section: 'Guns' },
  { id: 'gun-away', modes: ['gun'], action: 'Put it away', keys: 'Same number', pad: 'D-pad ↓', guns: true, section: 'Guns' },
  // a smart trainer (trainer/): the pedals are the gas; in a race with no controller the game steers
  { id: 'pedal', modes: ['trainer'], action: 'Pedal to go: the trainer is the gas', keys: null, pad: null, section: null },
  // (PR 683: while a trainer rides, the D-pad's up and down are gears, not the route or the next chapter: trainer/resistance.mjs)
  { id: 'gear-up', modes: ['trainer'], action: 'Harder: one gear up, or 10 W more in ERG', keys: null, pad: 'D-pad ↑', padSection: null, section: null },
  { id: 'gear-down', modes: ['trainer'], action: 'Easier: one gear down, or 10 W less in ERG', keys: null, pad: 'D-pad ↓', padSection: null, section: null },
  { id: 'bike', modes: ['trainer'], action: 'Ride the bike', keys: 'K', pad: null, section: 'Driving' },
  // street challenges (playground/): speed traps, time trials, drift zones, photo runs
  { id: 'challenge-take', modes: ['challenge'], action: 'Take the challenge, or try again', keys: 'Y', pad: 'A', padSection: null, section: 'Fares & races' },
  { id: 'challenge-close', modes: ['challenge'], action: 'Not now, or close the result', keys: 'X', pad: 'B', padSection: null, section: 'Fares & races' },
  { id: 'challenge-snap', modes: ['challenge'], action: 'Take the photo in a photo run', keys: 'K', pad: null, section: 'Fares & races' },
  // the card at the end of a mission (missions/hud.js): A or Enter is its big button
  { id: 'card-other', modes: ['drive'], action: 'The other button of a mission\'s result', keys: null, pad: 'Y', padSection: null, section: null },
  // camera and sound
  { id: 'look', modes: ['look'], action: 'Look around', keys: 'Drag', pad: 'Right stick', section: 'Camera & sound' },
  { id: 'look-back', modes: ['drive', 'race', 'look'], action: 'Look back', keys: 'Hold Q', pad: 'Hold L3', section: 'Camera & sound' },
  { id: 'camera', modes: ['look'], action: 'Change camera', keys: 'C', pad: null, section: 'Camera & sound' },
  { id: 'map', modes: ['look'], action: 'City map', keys: 'M / L', pad: null, section: 'Camera & sound' },
  { id: 'map-zoom', modes: ['look'], action: 'Zoom the city map', keys: '= / -', pad: null, section: 'Camera & sound' },
  { id: 'radio', modes: ['look'], action: 'Bay FM', keys: 'B', pad: null, section: 'Camera & sound' },
  { id: 'weather', modes: ['look'], action: 'Weather', keys: 'V', pad: null, section: 'Camera & sound' },
  { id: 'sound', modes: ['look'], action: 'Sound', keys: '0', pad: null, section: 'Camera & sound' },
  { id: 'menu', modes: ['look', 'menu'], action: 'Menu', keys: 'Esc', pad: 'Start', padAction: 'Open menu', padSection: 'Controller menu', section: 'Camera & sound' },
  // the menu
  { id: 'menu-move', modes: ['menu'], action: 'Move focus', keys: '↑ / ↓', pad: 'D-pad', padSection: 'Controller menu', section: null },
  { id: 'menu-choose', modes: ['menu'], action: 'Choose', keys: 'Enter', pad: 'A', padSection: 'Controller menu', section: null },
  { id: 'menu-close', modes: ['menu'], action: 'Close', keys: 'Esc', pad: 'B', padSection: 'Controller menu', section: null },
  { id: 'menu-tab', modes: ['menu'], action: 'Change tab', keys: '← / → on the tabs', pad: 'LB / RB', padSection: 'Controller menu', section: null },
  { id: 'menu-quit', modes: ['menu'], action: 'Quit', keys: 'Q', pad: 'X', padSection: 'Controller menu', section: null },
]);

/** The keyboard guide's headings, in order, and the controller guide's. */
export const KEY_SECTIONS = Object.freeze(['Driving', 'Fares & races', 'On foot', 'Guns', 'Camera & sound']);
export const PAD_SECTIONS = Object.freeze(['Controller', 'Controller menu']);
/** The controller guide's rows, in its order (the owner's of 2026-12-25 first). */
export const PAD_ORDER = Object.freeze(['steer', 'gas', 'brake', 'boost', 'drift', 'door', 'fare', 'horn', 'reset', 'race-start', 'next', 'rocket', 'jump', 'run', 'look', 'look-back',
  'night-pull', 'night-fire', 'gun-pull', 'gun-away', 'gun-aim', 'gun-shoot', 'gun-kind', 'gun-reload', 'menu', 'menu-move', 'menu-choose', 'menu-close', 'menu-tab', 'menu-quit']);

const byId = new Map(ROWS.map((r) => [r.id, r]));
/** One row by its id. */
export const row = (id) => byId.get(id);

/** A row's keys and button as the guide shows them now. raceTune: the race tune is on. */
export function shown(r, raceTune = true) {
  return { keys: r.tune ? r.tune[raceTune ? 0 : 1] : r.keys, pad: r.tunePad ? r.tunePad[raceTune ? 0 : 1] : r.pad };
}

/**
 * The guide's sections: [[title, [[action, binding], ...]], ...]. Keyboard sections first, then the controller's when one is
 * plugged in. guns: gun rows are shown; pad: a controller is plugged in; touch: a touch screen (it has its own buttons).
 */
export function guideSections({ raceTune = true, guns = false, pad = false, touch = false } = {}) {
  const out = [];
  const allowed = (r) => guns || !r.guns;
  if (!touch) for (const title of KEY_SECTIONS) {
    const rows = ROWS.filter((r) => r.section === title && allowed(r) && shown(r, raceTune).keys).map((r) => [r.action, shown(r, raceTune).keys]);
    if (rows.length) out.push([title, rows]);
  }
  if (pad) for (const title of PAD_SECTIONS) {
    const rows = PAD_ORDER.map(row).filter((r) => (r.padSection === undefined ? 'Controller' : r.padSection) === title && allowed(r) && shown(r, raceTune).pad)
      .map((r) => [r.padAction ?? r.action, shown(r, raceTune).pad]);
    if (rows.length) out.push([title, rows]);
  }
  return out;
}

/** The rows of one mode: [{ action, keys, pad, note }] (CONTROLS.md, and helpers that ask "what does X do now?"). */
export function forMode(mode, { raceTune = true } = {}) {
  return ROWS.filter((r) => r.modes.includes(mode)).map((r) => {
    const now = shown(r, raceTune);
    return { id: r.id, action: r.action, keys: now.keys, pad: r.modePad?.[mode] ?? now.pad, note: r.note ?? null };
  });
}

/** Words in a binding that are not keys or buttons (the guide draws them plain, not as caps). */
export const PLAIN_WORDS = Object.freeze(new Set(['/', '+', 'Hold', 'tap', 'twice', 'steer', 'arrows', 'when', 'Dax', 'calls', 'on', 'foot', 'in', 'the', 'car',
  'Same', 'number', 'half', 'way', 'with', 'a', 'gun', 'out', 'ray', 'tabs']));
