import test from 'node:test';
import assert from 'node:assert/strict';
import { createRightStick, WAYS } from './right-stick.mjs';
import { createCameraInput } from './camera-input.js';
import { createAim } from './robot-uprising/aim.js';

const pad = (x, y) => ({ axes: [0, 0, x, y], buttons: [] });
/** Storage as a browser has it. */
const drawer = (kept = {}) => ({ kept, getItem: (k) => kept[k] ?? null, setItem(k, v) { this.kept[k] = v; } });
const stickOf = (way) => { const stick = createRightStick({ storage: drawer(), doc: null }); stick.choose(way); return stick; };
/** The cameras' and the gun's canvas, without a page. */
const canvas = () => ({ style: {}, addEventListener() {}, ownerDocument: { addEventListener() {}, removeEventListener() {}, pointerLockElement: null } });
const camera = (t, stick) => {
  globalThis.addEventListener = () => {};
  t.after(() => { delete globalThis.addEventListener; });
  return createCameraInput(canvas(), () => true, stick);
};

test('the stick rests inside its dead zone and is whole at its edge', () => {
  const stick = stickOf('standard');
  assert.deepEqual(stick.read(pad(.1, -.16), .16), { x: 0, y: 0 });
  assert.deepEqual(stick.read(pad(1, -1), .16), { x: 1, y: -1 });
  assert.ok(Math.abs(stick.read(pad(.58, 0), .16).x - .5) < 1e-9);
  assert.deepEqual(stick.read(null, .16), { x: 0, y: 0 });
});

test('a push to the right looks right and a push down looks down, without a gun and with one (issue 518)', (t) => {
  const look = camera(t, stickOf('standard')), { aim, step } = createAim(canvas(), { armed: () => true, playing: () => true, stick: stickOf('standard') });
  const over = look.sample(.1, pad(1, 1));
  assert.ok(over.yaw > 0, 'the bearing of the view grows clockwise');
  assert.ok(over.pitch > 0, 'the camera behind the car goes up and looks down');
  step(.1, pad(1, 1));
  assert.ok(aim.yaw > 0 && aim.pitch < 0, 'the sight goes right and down');
});

test('from a walker\'s own eyes a push down looks down too', (t) => {
  assert.ok(camera(t, stickOf('standard')).sample(.1, pad(0, 1), false).pitch < 0);
});

test('each choice of the setting turns around what it names, for the camera and for the gun', (t) => {
  for (const [way, [side, height]] of Object.entries(WAYS)) {
    const seen = camera(t, stickOf(way)).sample(.1, pad(1, 1)), { aim, step } = createAim(canvas(), { armed: () => true, playing: () => true, stick: stickOf(way) });
    step(.1, pad(1, 1));
    assert.deepEqual([Math.sign(seen.yaw), Math.sign(seen.pitch)], [side, height], `${way}: camera`);
    assert.deepEqual([Math.sign(aim.yaw), -Math.sign(aim.pitch)], [side, height], `${way}: gun`);
  }
});

test('the choice stays for the next visit, and a browser without storage plays the standard way', () => {
  const storage = drawer(), stick = createRightStick({ storage, doc: null });
  assert.equal(stick.way, 'standard');
  stick.choose('both');
  assert.equal(createRightStick({ storage, doc: null }).way, 'both');
  stick.choose('toString');
  assert.equal(stick.way, 'both', 'only the four choices count');
  assert.equal(createRightStick({ storage: drawer({ 'fogcity.rightStick': 'constructor' }), doc: null }).way, 'standard');
  const shut = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } }, blocked = createRightStick({ storage: shut, doc: null });
  blocked.choose('sides');
  assert.equal(blocked.way, 'sides', 'good for this visit');
});

test('the menu shows the setting only while a controller is there', (t) => {
  const element = () => ({ children: [], on: {}, hidden: false, append(...c) { this.children.push(...c); }, setAttribute() {}, addEventListener(k, f) { this.on[k] = f; } });
  globalThis.Option = function (text, value, _, selected) { Object.assign(this, { text, value, selected }); };
  t.after(() => { delete globalThis.Option; });
  let field = null;
  const weather = { after(e) { field = e; } }, doc = { getElementById: (id) => (id === 'weather' ? { closest: () => weather } : null), createElement: element };
  const stick = createRightStick({ storage: drawer({ 'fogcity.rightStick': 'heights' }), doc }), select = field.children[1];
  assert.deepEqual(select.children.map((o) => [o.text, o.selected]), [['Standard', false], ['Swap left and right', false], ['Swap up and down', true], ['Swap both', false]]);
  assert.equal(field.hidden, true);
  stick.here(true); assert.equal(field.hidden, false);
  stick.read(null, .14); assert.equal(field.hidden, false, 'a gun that is out reads no stick while the menu is open: the setting stays');
  stick.here(false); assert.equal(field.hidden, true);
  select.value = 'sides'; select.on.change();
  assert.equal(stick.way, 'sides');
});
