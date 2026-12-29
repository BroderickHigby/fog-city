// The one list of buttons (bindings.mjs) against the game's own code, both ways (issue 760): a key or a button that changes in the
// code and not in the list fails here, and so does a row of the list that the code does not do.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MODES, ROWS, KEY_SECTIONS, PAD_ORDER, PLAIN_WORDS, guideSections, forMode, row } from './bindings.mjs';
import { controlsMarkdown, CONTROLS_MD } from './controls-md.mjs';
import { padBoost, padDrift, padDriftBrake, padHorn, padPedals, padUp, padY, PAD } from '../pad-buttons.mjs';
import { RESET_HINT } from '../reset-hint/reset-hint.mjs';
import { KEY_PAD } from '../key-names.mjs';
import { MENU_PAD, padAction } from '../menu-layers/model.mjs';
import { HINT_TEXT } from '../control-hints/hints.mjs';
import { GUNS } from '../robot-uprising/guns.mjs';
import { PAD_UP, PAD_DOWN, ERG } from '../trainer/resistance.mjs';

const BUTTONS = new Set(['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'View', 'Start', 'L3', 'R3', 'D-pad', '↑', '↓', '←', '→', 'Left', 'Right', 'stick']);
const MOUSE = new Set(['Click', 'Drag', 'Mouse', 'wheel']);
/** The caps of a binding, as the guide draws them: "B / RB + steer" is ['B', 'RB']. */
const caps = (text) => (text ?? '').split(' ').filter((t) => t && !PLAIN_WORDS.has(t));
/** The controller's buttons of a binding: "D-pad ← / →" is ['D-pad ←', 'D-pad →'], "Hold L3" is ['L3']. */
const buttons = (text) => {
  const out = [];
  let pad = false;
  for (const t of caps(text)) { if (t === 'D-pad') { pad = true; out.push('D-pad'); } else if (pad && '↑↓←→'.includes(t)) { pad = false; out.pop(); out.push('D-pad ' + t); } else { pad = false; out.push(t); } }
  // (a side of the D-pad after a slash keeps its "D-pad": "D-pad ← / →")
  return out.map((b) => ('↑↓←→'.includes(b) ? 'D-pad ' + b : b));
};
const fake = (...names) => {
  const buttons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }));
  for (const n of names) { const i = { A: PAD.a, B: PAD.b, X: PAD.x, Y: PAD.y, LB: PAD.lb, RB: PAD.rb, LT: PAD.lt, RT: PAD.rt, R3: PAD.r3, L3: PAD.l3 }[n]; buttons[i] = { pressed: true, value: 1 }; }
  return { buttons, axes: [0, 0, 0, 0] };
};

test('CONTROLS.md is made from the list, and making it again changes nothing', () => {
  assert.equal(readFileSync(CONTROLS_MD, 'utf8'), controlsMarkdown(), 'run node waterfront/controls/controls-md.mjs');
  assert.equal(controlsMarkdown(), controlsMarkdown());
});

test('every row is whole: one id, known modes and headings, and only buttons that a controller has', () => {
  const modes = new Set(MODES.map(([m]) => m)), ids = new Set();
  for (const r of ROWS) {
    assert.ok(!ids.has(r.id), r.id); ids.add(r.id);
    assert.ok(r.modes.length && r.modes.every((m) => modes.has(m)), r.id);
    assert.ok(r.section === null || KEY_SECTIONS.includes(r.section), r.id);
    assert.ok(r.keys || r.pad || r.id === 'pedal', `${r.id} names neither a key nor a button`);
    for (const text of [r.pad, ...(r.tunePad ?? []), ...Object.values(r.modePad ?? {})]) for (const t of caps(text)) assert.ok(BUTTONS.has(t), `${r.id}: "${t}" is no button of a controller`);
  }
  for (const id of PAD_ORDER) assert.ok(row(id)?.pad, `the controller guide lists ${id}, which has no button`);
  for (const r of ROWS) if (r.pad && r.padSection === undefined) assert.ok(PAD_ORDER.includes(r.id), `${r.id} has a button but no place in the controller guide`);
});

test('Robot night: the pause menu names the ray gun\'s pull and fire, at the keys and on the controller', () => {
  const sections = new Map(guideSections({ guns: true, pad: true }));
  const keys = new Map(sections.get('Guns')), pad = new Map(sections.get('Controller'));
  assert.equal(keys.get('Robot night: pull the ray gun'), '3');
  assert.equal(keys.get('Robot night: fire'), 'Click');
  assert.equal(pad.get('Robot night: pull the ray gun'), 'X');
  assert.equal(pad.get('Robot night: fire'), 'LB in the car / RT on foot');
  // (3 is the ray gun's own key: robot-uprising/guns.mjs)
  assert.equal(String(GUNS.find((g) => g.name === 'Ray gun').key), '3');
  // (without guns, nothing about them)
  const plain = guideSections({ guns: false, pad: true }).flatMap(([, rows]) => rows.map(([a]) => a));
  assert.ok(!plain.some((a) => /Robot night|gun|Shoot|Reload|^Aim$/.test(a)), plain.join(', '));
  assert.ok(forMode('robot-night').length >= 2);
});

test('the controller\'s buttons in the list are the ones that the game\'s pad code reads', () => {
  const pad = (id, mode) => buttons(forMode(mode).find((r) => r.id === id).pad);
  // boost: A, and LB in a race (race/input.mjs passes race: true)
  assert.deepEqual(pad('boost', 'drive'), ['A']); assert.deepEqual(pad('boost', 'race'), ['A', 'LB']);
  assert.ok(padBoost(fake('A'))); assert.ok(!padBoost(fake('LB'))); assert.ok(padBoost(fake('LB'), { race: true }));
  // drift: B or RB; B off the gas also brakes
  assert.deepEqual(pad('drift', 'drive'), ['B', 'RB']);
  assert.ok(padDrift(fake('B')) > .5 && padDrift(fake('RB')) > .5 && padDrift(fake('A')) === 0);
  assert.ok(padDriftBrake(fake('B'), { gas: 0, speed: 10 }) > 0 && row('drift').note.includes('brakes'));
  // gas RT, brake and reverse LT
  assert.deepEqual(pad('gas', 'drive'), ['RT']); assert.deepEqual(pad('brake', 'drive'), ['LT']);
  assert.ok(padPedals(fake('RT')) > 0 && padPedals(fake('LT')) < 0);
  // horn R3, not on foot (there R3 runs)
  assert.deepEqual(pad('horn', 'drive'), ['R3']); assert.deepEqual(pad('run', 'foot'), ['R3']);
  assert.ok(padHorn(fake('R3')) && !padHorn(fake('R3'), { onFoot: true }));
  // D-pad ↑ on foot is key R: back to the wheel (reset-hint.mjs reads the button there as well)
  assert.deepEqual(pad('back-to-wheel', 'foot'), ['D-pad ↑']); assert.equal(row('back-to-wheel').keys, row('reset').keys); assert.equal(RESET_HINT.padButton, PAD.up);
  // D-pad ↑: back to the route, or the next shot with the ray gun
  assert.deepEqual(pad('reset', 'drive'), ['D-pad ↑']); assert.equal(padUp(), 'reset');
  assert.ok(row('gun-kind').pad.startsWith('D-pad ↑')); assert.equal(padUp({ kinds: true }), 'shot');
  // a trainer rides: the D-pad's up and down are gears (trainer/resistance.mjs), not the route
  assert.deepEqual(pad('gear-up', 'trainer'), ['D-pad ↑']); assert.deepEqual(pad('gear-down', 'trainer'), ['D-pad ↓']);
  assert.equal(PAD_UP, PAD.up); assert.equal(PAD_DOWN, PAD.down); assert.equal(padUp({ gears: true }), 'gear');
  assert.ok(row('gear-up').action.includes(`${ERG.step} W`) && row('reset').note.includes('trainer'));
  // Y: the door; in a race with rockets Y and X fire
  assert.deepEqual(pad('door', 'drive'), ['Y']); assert.equal(padY(), 'door');
  assert.deepEqual(pad('rocket', 'race'), ['X', 'Y']); assert.equal(padY({ locked: true, rockets: true, speed: 20 }), 'rocket');
});

test('the names that prompts give a key on the controller (key-names.mjs, the menu\'s) are the list\'s', () => {
  const holds = (key, button) => ROWS.some((r) => caps(r.keys).includes(key) && buttons(r.pad).includes(button));
  for (const [key, button] of Object.entries(KEY_PAD)) {
    if (key.includes(' ')) continue; // ('R now': the same R, said sooner)
    assert.ok(holds(key, button), `key-names.mjs says ${key} is ${button} on a controller; no row of the list has both`);
  }
  for (const [key, button] of Object.entries(MENU_PAD)) assert.ok(holds(key, button), `the menu says ${key} is ${button}; no row of the list has both`);
  // the menu's own: LB and RB change tab, X quits, B leaves the quit step
  assert.deepEqual(buttons(row('menu-tab').pad), ['LB', 'RB']);
  assert.deepEqual(padAction({ lb: true }, { confirming: false }), { step: -1 });
  assert.deepEqual(padAction({ rb: true }, { confirming: false }), { step: 1 });
  assert.deepEqual(buttons(row('menu-quit').pad), ['X']); assert.deepEqual(padAction({ x: true }, { confirming: false }), { quit: 'open' });
});

test('the hints at the bottom of the screen name the list\'s buttons', () => {
  for (const [kind, id] of [['drift', 'drift'], ['drift-how', 'drift'], ['reverse', 'brake']]) {
    assert.ok(buttons(row(id).pad).includes(HINT_TEXT[kind].pad), `${kind}: ${HINT_TEXT[kind].pad} is not in "${row(id).pad}"`);
    assert.ok(caps(row(id).keys).includes(HINT_TEXT[kind].keys), `${kind}: ${HINT_TEXT[kind].keys} is not in "${row(id).keys}"`);
  }
});

// ---- the keys: every key that the game's key handlers read is in the list, and every key of the list is read by one
const HANDLERS = ['../main.js', '../robot-uprising/index.js', '../career/panel.js', '../playground/index.js', '../menu-layers/index.js'];
/** Keys that move in a list or let go of the keys, and name no action: the career panel's list, Cmd (it lets go of every key), Shift+= (the same key as =). */
const NOT_ACTIONS = new Set(['meta', 'tab', 'home', 'end', 'pageup', 'pagedown', '+']);
const NAMES = { '↑': 'arrowup', '↓': 'arrowdown', '←': 'arrowleft', '→': 'arrowright', Esc: 'escape', Space: ' ', Shift: 'shift', Enter: 'enter' };
const keyOf = (cap) => NAMES[cap] ?? cap.toLowerCase();
function keysInCode() {
  const found = new Set(GUNS.map((g) => String(g.key)));
  for (const file of HANDLERS) {
    const src = readFileSync(new URL(file, import.meta.url), 'utf8');
    for (const m of src.matchAll(/\b(?:k|key|e\.key|event\.key)\s*===\s*'([^']+)'/g)) found.add(m[1].toLowerCase());
    for (const m of src.matchAll(/\bfoot\('([^']+)'(?:\s*,\s*'([^']+)')?\)/g)) { found.add(m[1]); if (m[2]) found.add(m[2]); }
  }
  return found;
}
const keysInList = () => new Set(ROWS.flatMap((r) => [r.keys, ...(r.tune ?? [])]).flatMap(caps).filter((c) => !MOUSE.has(c)).map(keyOf));

test('every key that the game reads does something in the list', () => {
  const list = keysInList();
  for (const k of keysInCode()) if (!NOT_ACTIONS.has(k)) assert.ok(list.has(k), `the game reads the key "${k}", and the list of buttons does not name it`);
});

test('every key of the list is read by the game', () => {
  const code = keysInCode();
  for (const k of keysInList()) assert.ok(code.has(k), `the list names the key "${k}", and no key handler of the game reads it`);
});
