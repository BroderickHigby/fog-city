// The controls row at the bottom of the screen, in the middle (owner, 2026-12-30, on a ride: "At the bottom of the screen, can you
// have all the controls? Like pull a gun or drift. Or like brake. Just in the bottom, like center of the screen."). Pure: which
// buttons the row shows now, by what the player does and what they hold. The buttons come from the game's one list of buttons
// (controls/bindings.mjs), so the row, the pause menu and CONTROLS.md name the same ones. view.js draws it.
// The gun's own line (robot-uprising/hud.js: "Pull a gun", "Reload", ...) stands at the row's end, so the row never repeats it.
import { PLAIN_WORDS, row } from '../controls/bindings.mjs';

/** The first key or button of a binding: "Space + steer" is Space, "A / LB" is A, "D-pad ↑" stays whole. */
export function firstCap(text) {
  const caps = (text ?? '').split(' ').filter((t) => t && !PLAIN_WORDS.has(t));
  if (!caps.length) return null;
  return caps[0] === 'D-pad' && caps[1] && '↑↓←→'.includes(caps[1]) ? 'D-pad ' + caps[1] : caps[0];
}

/**
 * The row's buttons, each { id, label, pad, keys } (pad: the controller's button, keys: the keyboard's, from the list).
 * label: few words, so the row stays one line beside the map and the trainer's card. pad/keys may be set here where the row names
 * one button of several (drift: RB, the owner's "right bumper drift"; the hints name the same).
 */
const CHIPS = Object.freeze({
  gas: { label: 'Gas' },
  pedal: { label: 'Pedal to go', plain: true },
  // (a car handed over standing, main.js act.hold: the Hawk Hill ride's "Back to the city". It goes when the player steers)
  held: { id: 'steer', label: 'Steer to start driving', pad: () => 'Left stick', keys: () => 'A / D' },
  brake: { label: 'Brake', pad: () => row('brake').hint.pad, keys: () => row('brake').hint.keys },
  drift: { label: 'Drift', pad: () => row('drift').hint.pad, keys: () => row('drift').hint.keys },
  boost: { label: 'Boost' },
  // (the calm ride, issue 911: its screen hides the Cancel pickup button, so the bar keeps the way out, main.js hailButton)
  cancel: { label: 'Cancel', pad: () => 'X', keys: () => 'E' },
  rocket: { label: 'Rocket' },
  door: { label: 'Get out', keys: () => 'F' },
  'gear-up': { label: 'Harder' },
  'gear-down': { label: 'Easier' },
  'gun-shoot-car': { id: 'gun-shoot', label: 'Shoot', pad: () => 'LB', keys: () => 'Click' },
  'gun-shoot-foot': { id: 'gun-shoot', label: 'Shoot', pad: () => 'RT', keys: () => 'Click' },
  'gun-aim': { label: 'Aim', pad: () => 'RT', keys: () => 'Mouse' },
  'gun-reload': { label: 'Reload', pad: () => 'X', keys: () => 'R' },
  'gun-away': { label: 'Put away' },
  walk: { label: 'Walk', pad: () => 'Left stick', keys: () => 'WASD' },
  jump: { label: 'Jump' },
  run: { label: 'Run' },
  'get-in': { id: 'door', label: 'Get in', keys: () => 'F' },
});
/** What the gun's own line says, by the chip it stands for: the row leaves those chips out while it shows. */
const GUN_LINE = Object.freeze({ 'gun-away': /Put it away/, 'gun-reload': /Reload/, 'gun-aim': /Raise/ });
/** The buttons that the list after a race (race-end/) has while it is up, with a controller: it says "A go", and the row beside it "A Boost". */
const LIST_HAS = /^(A|B|D-pad .)$/;
const listTakes = (s, device) => Boolean(s?.list) && device === 'pad';
/** Does the gun's own line wait? "Pull a gun" names the D-pad, and that moves the light of the list now. */
export const gunLineWaits = (s, device) => listTakes(s, device) && /D-pad/.test(s.gunLine ?? '');

function chip(name) {
  const c = CHIPS[name], r = row(c.id ?? name);
  return { id: name, label: c.label, plain: Boolean(c.plain), pad: c.pad?.() ?? firstCap(r.pad), keys: c.keys?.() ?? firstCap(r.keys) };
}

/**
 * The names of the chips for now. s: { show (driving by hand or on foot, no menu or card in front), onFoot, race (a race is under way),
 * race (a race is on or about to start: no Get out), canLeave (the race lets him out now: to take Dax's car), rockets (this race's rockets are armed), gun (a gun is out), reloads (that gun reloads), trainer (a trainer's pedals are the gas), gears (the D-pad is the
 * trainer's gears now), resetShown (the reset prompt shows: D-pad ↑ resets then, so no gears), rolling (on foot while the car he jumped out of
 * still rolls faster than he can hop back in: no Get in), held (the car is held standing until the player steers: that line in
 * place of the gas), cancel (a calm ride is on: E or X cancels it), gunLine (what the gun's own line says, '' when none), list (the list after a race is up) }.
 */
export function barNames(s) {
  if (!s?.show) return [];
  const out = [];
  if (s.onFoot) {
    if (s.gun) out.push('gun-aim', 'gun-shoot-foot', ...(s.reloads ? ['gun-reload'] : []), 'gun-away');
    else out.push('walk', 'jump', 'run');
    if (!s.rolling) out.push('get-in');
  } else {
    out.push(s.held ? 'held' : s.trainer ? 'pedal' : 'gas');
    out.push('brake', 'drift', 'boost');
    if (s.race && s.rockets) out.push('rocket');
    if (s.gun) out.push('gun-shoot-car', ...(s.reloads ? ['gun-reload'] : []), 'gun-away');
    if (s.gears && !s.gun && !s.resetShown) out.push('gear-up', 'gear-down');
    if (!s.race || s.canLeave) out.push('door');
    if (s.cancel) out.push('cancel');
  }
  return out.filter((n) => !(GUN_LINE[n] && GUN_LINE[n].test(s.gunLine ?? '')));
}

/** The chips for now, with the button of what the player holds: [{ id, label, cap, plain }] (plain: words only, "Pedal to go"). device: 'pad', 'keys' or 'touch' (no row). */
export function barChips(s, device) {
  if (device === 'touch') return [];
  return barNames(s).map((n) => { const c = chip(n); return { id: c.id, label: c.label, cap: c.plain ? null : device === 'pad' ? c.pad : c.keys, plain: c.plain }; })
    .filter((c) => (c.cap || c.plain) && !(listTakes(s, device) && LIST_HAS.test(c.cap ?? '')));
}
