// A Zwift controller (Zwift Ride's handlebar buttons, a Zwift Click v2, a Zwift Play on current firmware) as a game pad,
// over Web Bluetooth (Chrome and Edge). Riders without an Xbox controller steer, race and shoot from the handlebars.
//
// The protocol (makinolo.com "Zwift Ride protocol", OpenBikeClick's Click v2 notes): service 0xFC82 (older firmware: the
// 128-bit 00000001-19ca-4651-86e5-fa29dcdd09d1), write "RideOn" to ...0003 and the controller says "RideOn" back on
// ...0004; then each button change comes on ...0002 as 0x23 + a protobuf: field 1 a 32-bit bitmap where 0 is pressed,
// field 2 the paddles (location, value −100..100). Old Zwift Play firmware answers only an encrypted handshake: then
// connect() says to update it in the Zwift Companion app.
//
// The buttons become a standard pad (the Xbox controller's layout) that the game already reads: navigator.getGamepads()
// gives the Zwift pad merged into the real one, or alone when there is none. The shift buttons go to the trainer's
// gears straight (onShift), not through the D-pad.

export const ZWIFT = Object.freeze({
  service: 0xfc82,
  legacyService: '00000001-19ca-4651-86e5-fa29dcdd09d1',
  notify: '00000002-19ca-4651-86e5-fa29dcdd09d1',
  write: '00000003-19ca-4651-86e5-fa29dcdd09d1',
  indicate: '00000004-19ca-4651-86e5-fa29dcdd09d1',
  keypad: 0x23,
});
export const RIDE_ON = [0x52, 0x69, 0x64, 0x65, 0x4f, 0x6e]; // "RideOn"

// the bitmap's bits (makinolo's RideKeyPadStatus enum)
export const BIT = Object.freeze({ left: 0, up: 1, right: 2, down: 3, a: 4, b: 5, y: 6, z: 8,
  leftShiftUp: 9, leftShiftDown: 10, leftPower: 11, leftOnOff: 12, rightShiftUp: 13, rightShiftDown: 14, rightPower: 16, rightOnOff: 17 });

// standard-pad buttons (pad-buttons.mjs): A 0, B 1, X 2, Y 3, LB 4, RB 5, LT 6, RT 7, View 8, Menu 9, D-pad 12–15
const TO_PAD = Object.freeze({ a: 0, b: 1, z: 2, y: 3, leftPower: 8, rightPower: 5, rightOnOff: 9, up: 12, down: 13, left: 14, right: 15 });

function varint(bytes, i) {
  let v = 0, shift = 0, b;
  do { b = bytes[i++]; v += (b & 0x7f) * 2 ** shift; shift += 7; } while (b & 0x80 && i < bytes.length && shift < 64);
  return [v, i];
}
const unzig = (n) => (n % 2 ? -(n + 1) / 2 : n / 2);

/** One protobuf message's fields: [{ field, value | bytes }]. */
function fields(bytes) {
  const out = [];
  for (let i = 0; i < bytes.length;) {
    let key; [key, i] = varint(bytes, i);
    const field = Math.floor(key / 8), wire = key & 7;
    if (wire === 0) { let v; [v, i] = varint(bytes, i); out.push({ field, value: v }); }
    else if (wire === 2) { let n; [n, i] = varint(bytes, i); out.push({ field, bytes: bytes.subarray(i, i + n) }); i += n; }
    else if (wire === 5) i += 4; else if (wire === 1) i += 8; else break;
  }
  return out;
}

/** A keypad message (DataView or bytes, 0x23 first) → { pressed: Set of BIT names, paddles: { left, right } (−1..1) }, or null. */
export function parseKeypad(data) {
  const all = data instanceof Uint8Array ? data : new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  if (all[0] !== ZWIFT.keypad) return null;
  const pressed = new Set(), paddles = { left: 0, right: 0 };
  for (const f of fields(all.subarray(1))) {
    if (f.field === 1 && f.value !== undefined) {
      const map = f.value % 2 ** 32;
      for (const [name, bit] of Object.entries(BIT)) if (Math.floor(map / 2 ** bit) % 2 === 0) pressed.add(name);
    } else if (f.field === 2 && f.bytes) {
      // (a group of analog presses: each field 1 is { 1: location, 2: value as sint32 })
      for (const press of fields(f.bytes)) {
        if (press.field !== 1 || !press.bytes) continue;
        let location = 0, value = 0;
        for (const p of fields(press.bytes)) { if (p.field === 1) location = p.value; else if (p.field === 2) value = unzig(p.value); }
        if (location === 0) paddles.left = value / 100; else if (location === 1) paddles.right = value / 100;
      }
    }
  }
  return { pressed, paddles };
}

/** The Zwift buttons as a standard pad's buttons and axes. A Click v2 has only two buttons: its Y and B are shifts. */
export function toPad({ pressed, paddles }, { click = false } = {}) {
  const buttons = Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 }));
  for (const name of pressed) {
    if (click && (name === 'y' || name === 'b')) continue;
    const i = TO_PAD[name];
    if (i !== undefined) buttons[i] = { pressed: true, touched: true, value: 1 };
  }
  // (the paddles steer: the left one left, the right one right)
  const steer = Math.max(-1, Math.min(1, Math.abs(paddles.right) - Math.abs(paddles.left)));
  return { buttons, axes: [steer, 0, 0, 0] };
}

/** Shifts in a keypad message, new presses only: +1 harder, −1 easier. */
export function shiftsOf(pressed, was, { click = false } = {}) {
  const now = (n) => pressed.has(n) && !was.has(n);
  let step = 0;
  if (now('leftShiftUp') || now('rightShiftUp') || (click && now('y'))) step += 1;
  if (now('leftShiftDown') || now('rightShiftDown') || (click && now('b'))) step -= 1;
  return step;
}

/** A real pad and the Zwift pad, as one: a button is pressed on either; the sticks add. */
export function mergePads(real, zwift) {
  if (!zwift) return real;
  if (!real) return { id: 'Zwift controller', index: 0, connected: true, mapping: 'standard', timestamp: zwift.timestamp, buttons: zwift.buttons, axes: zwift.axes };
  const buttons = Array.from({ length: Math.max(real.buttons.length, zwift.buttons.length) }, (_, i) => {
    const r = real.buttons[i], z = zwift.buttons[i];
    return z?.pressed ? z : r ?? z;
  });
  const axes = Array.from(real.axes, (a, i) => Math.max(-1, Math.min(1, a + (zwift.axes[i] ?? 0))));
  return { id: real.id, index: real.index, connected: true, mapping: real.mapping, timestamp: Math.max(real.timestamp, zwift.timestamp), buttons, axes, vibrationActuator: real.vibrationActuator };
}

/**
 * Connects a Zwift controller. `onShift(step)`: a shift button. `onStatus(text)`: what to tell the rider.
 * Installs the merged getGamepads once a controller answers. Returns { connect, disconnect, info }.
 */
export function createZwiftPad({ bluetooth, nav = globalThis.navigator, proto = globalThis.Navigator?.prototype, onShift = () => {}, onStatus = () => {}, now = () => performance.now(), wait = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  const devices = new Map(); // (a Play is two controllers, left and right: each its own device)
  let installed = false;
  const live = () => {
    let out = null;
    for (const d of devices.values()) if (d.pad) out = out ? mergePads(out, d.pad) : { ...d.pad, id: 'Zwift controller', index: 0, connected: true, mapping: 'standard' };
    return out;
  };
  function install() {
    if (installed || !proto?.getGamepads) return;
    installed = true;
    const real = proto.getGamepads;
    // (on the prototype: pad-hold.mjs hides pads with an own property on navigator and deletes it after)
    proto.getGamepads = function getGamepads() {
      const pads = Array.from(real.call(this) ?? []);
      const z = live();
      if (!z) return pads;
      const i = pads.findIndex((p) => p?.connected);
      if (i < 0) return [z, ...pads.slice(1)];
      pads[i] = mergePads(pads[i], z);
      return pads;
    };
  }
  async function connect() {
    if (!bluetooth) return false;
    let device;
    try {
      device = await bluetooth.requestDevice({ filters: [{ services: [ZWIFT.service] }, { namePrefix: 'Zwift' }], optionalServices: [ZWIFT.service, ZWIFT.legacyService] });
    } catch { return false; }
    onStatus('Connecting ' + (device.name || 'the Zwift controller') + '…');
    try {
      const server = await device.gatt.connect();
      let svc = null;
      for (const s of [ZWIFT.service, ZWIFT.legacyService]) { try { svc = await server.getPrimaryService(s); break; } catch {} }
      if (!svc) throw new Error('no Zwift service');
      const click = /click/i.test(device.name ?? '');
      const entry = { device, pad: null, was: new Set(), click };
      let saidRideOn = false;
      const indicate = await svc.getCharacteristic(ZWIFT.indicate);
      indicate.addEventListener('characteristicvaluechanged', (e) => {
        const v = new Uint8Array(e.target.value.buffer, e.target.value.byteOffset, e.target.value.byteLength);
        if (RIDE_ON.every((b, i) => v[i] === b)) saidRideOn = true;
      });
      await indicate.startNotifications();
      const notify = await svc.getCharacteristic(ZWIFT.notify);
      notify.addEventListener('characteristicvaluechanged', (e) => {
        const k = parseKeypad(e.target.value);
        if (!k) return;
        saidRideOn = true;
        const step = shiftsOf(k.pressed, entry.was, { click });
        entry.was = k.pressed;
        entry.pad = { ...toPad(k, { click }), timestamp: now() };
        if (step) onShift(step);
      });
      await notify.startNotifications();
      const write = await svc.getCharacteristic(ZWIFT.write);
      await (write.writeValueWithResponse ?? write.writeValue).call(write, new Uint8Array(RIDE_ON));
      for (let i = 0; i < 20 && !saidRideOn; i++) await wait(100);
      if (!saidRideOn) {
        try { device.gatt.disconnect(); } catch {}
        onStatus((device.name || 'This controller') + ' did not answer. Update it in the Zwift Companion app, then try again.');
        return false;
      }
      devices.set(device.id ?? device, entry);
      device.addEventListener?.('gattserverdisconnected', () => { devices.delete(device.id ?? device); onStatus((device.name || 'Zwift controller') + ' disconnected.'); });
      install();
      onStatus((device.name || 'Zwift controller') + ' connected: arrows and buttons work like an Xbox controller' + (click ? '; + and − change gear.' : '; the shift buttons change gear.'));
      return true;
    } catch (e) {
      try { device.gatt?.disconnect(); } catch {}
      onStatus('The Zwift controller did not connect. Wake it with a press and try again.');
      return false;
    }
  }
  return {
    connect,
    disconnect() { for (const d of devices.values()) { try { d.device.gatt.disconnect(); } catch {} } devices.clear(); },
    info: () => ({ connected: devices.size, names: [...devices.values()].map((d) => d.device.name || 'Zwift controller') }),
    /** Tests: the merged pad now. */
    pad: live,
  };
}
