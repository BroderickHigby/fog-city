import test from 'node:test';
import assert from 'node:assert/strict';
import { parseKeypad, toPad, shiftsOf, mergePads, createZwiftPad, BIT, RIDE_ON, ZWIFT } from './zwift-pad.mjs';

const vint = (n) => { const out = []; do { let b = n % 128; n = Math.floor(n / 128); if (n) b |= 0x80; out.push(b); } while (n); return out; };
const keypad = (pressedBits, paddles = []) => {
  let map = 2 ** 32 - 1;
  for (const b of pressedBits) map -= 2 ** b;
  const group = [];
  for (const [loc, v] of paddles) { const inner = [0x08, ...vint(loc), 0x10, ...vint(v < 0 ? -2 * v - 1 : 2 * v)]; group.push(0x0a, inner.length, ...inner); }
  return new Uint8Array([0x23, 0x08, ...vint(map), ...(group.length ? [0x12, group.length, ...group] : [])]);
};

test('the published example: 23 08 fe ff ff ff 0f is the left arrow', () => {
  const k = parseKeypad(new Uint8Array([0x23, 0x08, 0xfe, 0xff, 0xff, 0xff, 0x0f]));
  assert.deepEqual([...k.pressed], ['left']);
});

test('buttons and paddles become a standard pad', () => {
  const k = parseKeypad(keypad([BIT.up, BIT.a, BIT.leftPower], [[1, 80]]));
  const p = toPad(k);
  assert.equal(p.buttons[12].pressed, true); assert.equal(p.buttons[0].pressed, true); assert.equal(p.buttons[8].pressed, true);
  assert.equal(p.buttons[13].pressed, false);
  assert.ok(Math.abs(p.axes[0] - 0.8) < 1e-9);
  assert.ok(Math.abs(toPad(parseKeypad(keypad([], [[0, -60]]))).axes[0] + 0.6) < 1e-9);
});

test('shift buttons are gears, presses only; on a Click v2 its Y and B are', () => {
  const none = new Set();
  assert.equal(shiftsOf(new Set(['rightShiftUp']), none), 1);
  assert.equal(shiftsOf(new Set(['rightShiftUp']), new Set(['rightShiftUp'])), 0);
  assert.equal(shiftsOf(new Set(['leftShiftDown']), none), -1);
  assert.equal(shiftsOf(new Set(['y']), none, { click: true }), 1);
  assert.equal(shiftsOf(new Set(['y']), none), 0);
  assert.equal(toPad({ pressed: new Set(['y']), paddles: { left: 0, right: 0 } }, { click: true }).buttons[3].pressed, false);
});

test('merged with an Xbox pad: either presses, the sticks add', () => {
  const real = { id: 'Xbox', index: 0, connected: true, mapping: 'standard', timestamp: 1, axes: [0.2, 0, 0, 0], buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: i === 7, value: i === 7 ? 0.5 : 0 })) };
  const z = { timestamp: 2, ...toPad({ pressed: new Set(['down']), paddles: { left: 0, right: 0.5 } }) };
  const m = mergePads(real, z);
  assert.equal(m.buttons[7].value, 0.5); assert.equal(m.buttons[13].pressed, true);
  assert.ok(Math.abs(m.axes[0] - 0.7) < 1e-9);
  assert.equal(mergePads(null, z).id, 'Zwift controller');
});

test('connect: says RideOn, reads the keypad, and the game\'s getGamepads gives the Zwift pad', async () => {
  const chars = {}, written = [];
  const mkChar = (uuid) => (chars[uuid] = { listeners: [], addEventListener(_, f) { this.listeners.push(f); }, async startNotifications() {},
    fire(bytes) { for (const f of this.listeners) f({ target: { value: new DataView(bytes.buffer) } }); },
    async writeValueWithResponse(v) { written.push([...v]); if (uuid === ZWIFT.write) queueMicrotask(() => chars[ZWIFT.indicate].fire(new Uint8Array(RIDE_ON))); } });
  const svc = { async getCharacteristic(u) { return chars[u] ?? mkChar(u); } };
  const device = { id: 'r1', name: 'Zwift Ride', addEventListener() {}, gatt: { async connect() { return { async getPrimaryService(s) { if (s === ZWIFT.service) return svc; throw new Error('no'); } }; }, disconnect() {} } };
  class Nav {} Nav.prototype.getGamepads = () => [null, null];
  const shifts = [];
  const z = createZwiftPad({ bluetooth: { requestDevice: async () => device }, proto: Nav.prototype, onShift: (s) => shifts.push(s), wait: async () => {} });
  assert.equal(await z.connect(), true);
  assert.deepEqual(written[0], RIDE_ON);
  chars[ZWIFT.notify].fire(keypad([BIT.right, BIT.rightShiftUp]));
  const pad = new Nav().getGamepads()[0];
  assert.equal(pad.buttons[15].pressed, true);
  assert.deepEqual(shifts, [1]);
});

test('an old Zwift Play that wants the encrypted handshake is let go with advice', async () => {
  const said = [];
  const ch = { addEventListener() {}, async startNotifications() {}, async writeValueWithResponse() {} };
  const device = { name: 'Zwift Play', gatt: { async connect() { return { async getPrimaryService() { return { async getCharacteristic() { return ch; } }; } }; }, disconnect() {} } };
  class Nav {} Nav.prototype.getGamepads = () => [];
  const z = createZwiftPad({ bluetooth: { requestDevice: async () => device }, proto: Nav.prototype, onStatus: (s) => said.push(s), wait: async () => {} });
  assert.equal(await z.connect(), false);
  assert.match(said.at(-1), /Zwift Companion/);
  assert.deepEqual(new Nav().getGamepads(), []);
});
