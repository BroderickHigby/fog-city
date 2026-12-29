// Run: node --test waterfront/key-names.spec-node.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { deviceInHand, inHand, nameOf, usedKeys, withKey, withName } from './key-names.mjs';

test('a label names its key at a keyboard, never on a touch screen', () => {
  assert.equal(withKey('Sound on', '0', false), 'Sound on · 0');
  assert.equal(withKey('Sound on', '0', true), 'Sound on');
  assert.equal(withKey('Sound on', '0'), 'Sound on · 0'); // (no screen here: a keyboard)
});

const pad = (pressed = -1, x = 0) => ({ connected: true, axes: [x, 0, 0, 0], buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: i === pressed, value: 0 })) });
const holding = (p) => ({ navigator: { getGamepads: () => [p] } });

test('the game names what the player used last: the controller or the keys (issue 561)', () => {
  const later = performance.now() + 1000;
  assert.equal(deviceInHand({}, later), 'keys');
  assert.equal(deviceInHand(holding(pad()), later), 'pad', 'a page starts with the controller that is plugged in');
  usedKeys(later + 100);
  assert.equal(deviceInHand(holding(pad()), later + 200), 'keys', 'a key was pressed');
  assert.equal(deviceInHand(holding(pad(-1, 0.1)), later + 300), 'keys', 'a stick that rests a little off its middle says nothing');
  assert.equal(deviceInHand(holding(pad(2)), later + 400), 'pad', 'and a button');
  assert.equal(deviceInHand({}, later + 500), 'keys', 'the controller is unplugged');
});

test('with a controller each prompt names its button, or none', () => {
  assert.equal(withKey('Find a fare', 'E', false, true), 'Find a fare · X');
  assert.equal(withKey('Get out', 'F', false, true), 'Get out · Y');
  assert.equal(withKey('Sound on', '0', false, true), 'Sound on', 'no button does that');
  assert.equal(withKey('Get out', 'F', true, true), 'Get out');
  assert.equal(inHand('F · Get in', true), 'Y · Get in');
  assert.equal(inHand('F · Get in', false), 'F · Get in');
  assert.equal(inHand('C · First-person view', true), 'First-person view');
  assert.equal(inHand('Space · Jump on   G · Grab', true), 'A · Jump on   LB · Grab');
});

test('a thing with a button of its own says that one on a controller', () => {
  assert.equal(withName('Go', 'Y', 'A', 'keys'), 'Go · Y');
  assert.equal(withName('Go', 'Y', 'A', 'pad'), 'Go · A');
  assert.equal(withName('Go', 'Y', 'A', 'touch'), 'Go');
  assert.equal(nameOf('X', 'X', 'touch'), '');
  assert.equal(nameOf('E', undefined, 'pad'), 'X', 'the button that goes with the key everywhere else');
  assert.equal(nameOf('E', null, 'pad'), '', 'no button does that here');
  assert.equal(withName('Go', 'Y', 'A'), 'Go · Y'); // (no screen here: a keyboard)
});

test('with a controller the door is named by its button, and by its key again without one', () => {
  assert.equal(inHand('F · Get out', false), 'F · Get out');
  assert.equal(inHand('F · Get out', true), 'Y · Get out');
  assert.equal(withName('Get out', 'E', 'Y', 'pad'), 'Get out · Y', 'of a car that the keys leave with E');
  assert.equal(withName('Get out', 'E', 'Y', 'keys'), 'Get out · E');
  assert.equal(withKey('Get back in', 'F', false, true), 'Get back in · Y');
  assert.equal(withKey('Join', 'Y', false, true), 'Join', 'not a letter that is another button: Y gets the player out of the car');
});

const HERE = fileURLToPath(new URL('.', import.meta.url));
const KEY = '(?:[A-Z0]|Esc|Space|Shift|Enter|Tab)';
/** A text that ends in the name of a key: 'Join · Y', "Sound on · 0", `… · R now`. Also "press P" in a sentence. */
const ENDS = new RegExp(` · ${KEY}(?: now| or Menu)?(?=['"\`<])`), PRESS = new RegExp(`\\b[Pp]ress ${KEY}\\b`);
/** Places that ask for the device themselves, with what they show on a touch screen. */
const ASKS = Object.freeze({
  'race/index.js': 'the Race button: "Race again" and "Race" (startHint.device(), the touch branch beside it)',
  'race/field-game.js': 'the course list: its keys line is for a keyboard (hidden on touch)',
  'index.html': 'the Race button before the game has started: hidden until race/index.js writes it',
  'menu-layers/model.mjs': 'the pause menu\'s Quit and its step: each label takes the device (keyLabel, quitLabel, quitPlan), and on touch names no key',
  'loops/sandbox.js': 'a test page', 'qa-ride/index.js': 'the owner\'s test ride, at a computer',
});
/** Its line already asks what the player holds, or the key stands in a <kbd> of its own (their styles hide those on touch). */
const BESIDE = /touch|coarse|withKey|kbd/i;

test('every label that ends in the name of a key goes through withKey() or asks for the device', () => {
  const found = [];
  for (const file of readdirSync(HERE, { recursive: true })) {
    const path = String(file).replaceAll('\\', '/');
    if (!/\.(js|mjs|html)$/.test(path) || /spec-node|sandbox|node_modules|\/dist\//.test(path) || ASKS[path]) continue;
    readFileSync(HERE + path, 'utf8').split('\n').forEach((line, n) => {
      if (/^\s*(\/\/|\*|\/\*)/.test(line) || BESIDE.test(line)) return;
      if (ENDS.test(line) || PRESS.test(line)) found.push(`${path}:${n + 1} ${line.trim().slice(0, 140)}`);
    });
  }
  assert.deepEqual(found, [], 'a touch screen has no keys: write these with withKey() (key-names.mjs)');
});

test('the page as it loads hides its key names on a touch screen', () => {
  const page = readFileSync(HERE + 'index.html', 'utf8'), css = readFileSync(HERE + 'style.css', 'utf8');
  assert.equal(page.match(/<span class="key-name">/g)?.length, 6);
  assert.match(css, /@media \(pointer:coarse\) \{[^\n]*\.key-name \{ display: none; \}/);
});
