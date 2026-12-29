// Smart trainer Bluetooth messages, read and written as bytes (no browser APIs here, so node tests run them).
//
// The services a smart trainer such as the Zwift Hub, a Wahoo KICKR or a Tacx Neo offers over Bluetooth LE:
// Fitness Machine (FTMS, 0x1826: power, cadence, speed, and a control point that sets the resistance),
// Cycling Power (0x1818: power and crank revolutions) and Cycling Speed and Cadence (0x1816). A heart rate
// strap is Heart Rate (0x180D). Field layouts follow the Bluetooth SIG GATT specifications.

export const SERVICES = Object.freeze({
  fitnessMachine: 0x1826,
  cyclingPower: 0x1818,
  speedCadence: 0x1816,
  heartRate: 0x180d,
});
export const CHARACTERISTICS = Object.freeze({
  indoorBikeData: 0x2ad2,
  controlPoint: 0x2ad9,
  machineStatus: 0x2ada,
  powerMeasurement: 0x2a63,
  cscMeasurement: 0x2a5b,
  heartRate: 0x2a37,
});

const view = (bytes) => bytes instanceof DataView ? bytes : new DataView(bytes.buffer ?? bytes, bytes.byteOffset ?? 0, bytes.byteLength);

/**
 * FTMS Indoor Bike Data (0x2AD2). Returns { speedKmh, cadence, power, distanceM, heartRate, resistance, kcal } with only the
 * fields the trainer sent. Bit 0 is "more data": when it is 0, the instantaneous speed is present.
 */
export function parseIndoorBikeData(bytes) {
  const d = view(bytes), out = {};
  if (d.byteLength < 2) return out;
  const flags = d.getUint16(0, true);
  let i = 2;
  const has = (bit) => (flags >> bit) & 1;
  const fits = (n) => i + n <= d.byteLength;
  if (!has(0) && fits(2)) { out.speedKmh = d.getUint16(i, true) / 100; i += 2; }
  if (has(1)) i += 2; // average speed
  if (has(2) && fits(2)) { out.cadence = d.getUint16(i, true) / 2; i += 2; }
  if (has(3)) i += 2; // average cadence
  if (has(4) && fits(3)) { out.distanceM = d.getUint16(i, true) + (d.getUint8(i + 2) << 16); i += 3; }
  if (has(5) && fits(2)) { out.resistance = d.getInt16(i, true); i += 2; }
  if (has(6) && fits(2)) { out.power = d.getInt16(i, true); i += 2; }
  if (has(7)) i += 2; // average power
  if (has(8) && fits(5)) { out.kcal = d.getUint16(i, true); i += 5; }
  if (has(9) && fits(1)) { const hr = d.getUint8(i); if (hr) out.heartRate = hr; i += 1; }
  return out;
}

/** Revolutions per minute from two (count, event time) readings of a rolling counter. `tick` is the time unit in s. */
export function revsPerMinute(prev, next, countBits, tick) {
  if (!prev || !next) return null;
  const countSpan = 2 ** countBits;
  const revs = (next.count - prev.count + countSpan) % countSpan;
  const time = ((next.time - prev.time + 65536) % 65536) * tick;
  if (!revs && !time) return null; // no new event: the same reading again
  if (!time) return null;
  return (revs / time) * 60;
}

/**
 * Cycling Power Measurement (0x2A63). `prev` is the crank reading from the last message (or null); returns
 * { power, crank, cadence? } where crank is this message's { count, time } to pass next time.
 */
export function parsePowerMeasurement(bytes, prev = null) {
  const d = view(bytes), out = {};
  if (d.byteLength < 4) return out;
  const flags = d.getUint16(0, true);
  const has = (bit) => (flags >> bit) & 1;
  out.power = d.getInt16(2, true);
  let i = 4;
  if (has(0)) i += 1; // pedal power balance
  if (has(2)) i += 2; // accumulated torque
  if (has(4)) i += 6; // wheel revolutions (uint32) and last wheel event (uint16)
  if (has(5) && i + 4 <= d.byteLength) {
    out.crank = { count: d.getUint16(i, true), time: d.getUint16(i + 2, true) };
    const rpm = revsPerMinute(prev, out.crank, 16, 1 / 1024);
    if (rpm !== null && rpm < 250) out.cadence = rpm;
  }
  return out;
}

/** Cycling Speed and Cadence Measurement (0x2A5B): crank cadence only (the wheel of a trainer is not the road). */
export function parseCscMeasurement(bytes, prev = null) {
  const d = view(bytes), out = {};
  if (d.byteLength < 1) return out;
  const flags = d.getUint8(0);
  let i = 1;
  if (flags & 1) i += 6;
  if (flags & 2 && i + 4 <= d.byteLength) {
    out.crank = { count: d.getUint16(i, true), time: d.getUint16(i + 2, true) };
    const rpm = revsPerMinute(prev, out.crank, 16, 1 / 1024);
    if (rpm !== null && rpm < 250) out.cadence = rpm;
  }
  return out;
}

/** Heart Rate Measurement (0x2A37). */
export function parseHeartRate(bytes) {
  const d = view(bytes);
  if (d.byteLength < 2) return {};
  const wide = d.getUint8(0) & 1;
  const bpm = wide ? d.getUint16(1, true) : d.getUint8(1);
  return bpm ? { heartRate: bpm } : {};
}

// FTMS control point commands (op codes from the FTMS specification).
export const OP = Object.freeze({ requestControl: 0x00, reset: 0x01, targetPower: 0x05, start: 0x07, simulation: 0x11, response: 0x80 });

export const requestControl = () => Uint8Array.of(OP.requestControl);
export const startOrResume = () => Uint8Array.of(OP.start);
export function targetPower(watts) {
  const b = new Uint8Array(3), d = new DataView(b.buffer);
  b[0] = OP.targetPower;
  d.setInt16(1, Math.round(Math.max(0, Math.min(2000, watts))), true);
  return b;
}
/**
 * Indoor Bike Simulation Parameters: the trainer makes the pedals as hard as riding up `grade` (a fraction, 0.05 = 5 %) would.
 * Wind in m/s, rolling resistance coefficient and wind resistance coefficient (kg/m).
 */
export function simulation({ grade = 0, windMs = 0, crr = 0.004, cw = 0.51 } = {}) {
  const b = new Uint8Array(7), d = new DataView(b.buffer);
  b[0] = OP.simulation;
  d.setInt16(1, Math.round(Math.max(-32, Math.min(32, windMs)) * 1000), true);
  d.setInt16(3, Math.round(Math.max(-0.4, Math.min(0.4, grade)) * 10000), true);
  d.setUint8(5, Math.round(Math.max(0, Math.min(0.0255, crr)) * 10000));
  d.setUint8(6, Math.round(Math.max(0, Math.min(2.55, cw)) * 100));
  return b;
}
/** A control point indication: { op, ok } for a response, or null. */
export function parseControlResponse(bytes) {
  const d = view(bytes);
  if (d.byteLength < 3 || d.getUint8(0) !== OP.response) return null;
  return { op: d.getUint8(1), ok: d.getUint8(2) === 1, result: d.getUint8(2) };
}

// Wahoo's own trainer control, on the Cycling Power service: older KICKR, KICKR CORE and SNAP firmware has no FTMS
// control point, and takes these instead. Unlock first; grade is an offset u16 (0x8000 flat, ±100 % at the ends).
export const WAHOO_CONTROL = 'a026e005-0a7d-4ab3-97fa-f1500f9feb8b';
export const wahooUnlock = () => Uint8Array.of(0x20, 0xee, 0xfc);
const u16 = (op, v) => { const b = new Uint8Array(3), d = new DataView(b.buffer); b[0] = op; d.setUint16(1, Math.max(0, Math.min(65535, Math.round(v))), true); return b; };
/** Simulation mode: rider + bike weight (kg), rolling resistance, wind resistance coefficient (kg/m). */
export function wahooSimMode({ weightKg = 83, crr = 0.004, cw = 0.51 } = {}) {
  const b = new Uint8Array(7), d = new DataView(b.buffer);
  b[0] = 0x43;
  d.setUint16(1, Math.round(Math.max(0, Math.min(655, weightKg)) * 100), true);
  d.setUint16(3, Math.round(Math.max(0, Math.min(6.5, crr)) * 10000), true);
  d.setUint16(5, Math.round(Math.max(0, Math.min(65, cw)) * 1000), true);
  return b;
}
/** Simulation grade, a fraction (0.05 = 5 %). */
export const wahooGrade = (grade) => u16(0x46, (Math.max(-1, Math.min(1, grade)) + 1) * 32768);
export const wahooErg = (watts) => u16(0x42, Math.max(0, watts));
