// The trainer over Web Bluetooth (Chrome and Edge on a Mac, Windows, ChromeOS or Android; not Safari or Firefox).
// `bluetooth` is navigator.bluetooth; the tests pass a fake one. Readings arrive through `onSample`, changes of state
// through `onStatus`. Nothing here draws.
import { SERVICES, CHARACTERISTICS, parseIndoorBikeData, parsePowerMeasurement, parseCscMeasurement, parseHeartRate,
  parseControlResponse, requestControl, startOrResume, simulation, targetPower, WAHOO_CONTROL, wahooUnlock, wahooSimMode, wahooGrade, wahooErg } from './ftms.mjs';

/** Why Bluetooth is not there, in words for the player, or null when it is. */
export function bluetoothMissing(nav = globalThis.navigator, secure = globalThis.isSecureContext) {
  if (!nav?.bluetooth) {
    const ua = nav?.userAgent ?? '';
    if (/Safari/.test(ua) && !/Chrome|Chromium|Edg/.test(ua)) return 'Safari has no Bluetooth for web pages. Open this page in Chrome to connect a trainer.';
    if (/Firefox/.test(ua)) return 'Firefox has no Bluetooth for web pages. Open this page in Chrome to connect a trainer.';
    return 'This browser has no Bluetooth for web pages. Open this page in Chrome to connect a trainer.';
  }
  if (secure === false) return 'Bluetooth needs a secure page: open the game at https:// or on localhost.';
  return null;
}

const POWER_FRESH_MS = 2500;
const GRADE_EVERY_MS = 1200;

export function createTrainerLink({ bluetooth, now = () => Date.now(), onSample = () => {}, onStatus = () => {}, log = () => {} }) {
  let device = null, server = null, control = null, controlled = false, hrDevice = null, wahoo = false, riderKg = 83;
  let state = 'idle', name = '', error = '', features = { power: false, cadence: false, resistance: false, heartRate: false };
  let crankCp = null, crankCsc = null, ftmsPowerAt = -Infinity, lastGradeAt = -Infinity, lastGrade = null, wantsReconnect = false;
  let commands = Promise.resolve();
  const setState = (next, why = '') => { state = next; error = why; onStatus(info()); };
  const info = () => ({ state, name, error, features: { ...features }, control: wahoo ? 'wahoo' : control ? 'ftms' : null, heartRateName: hrDevice?.name ?? '' });

  function send(bytes) {
    if (!control) return Promise.resolve(false);
    // (one write at a time: a trainer refuses a write while the last one is in flight)
    commands = commands.then(() => (control.writeValueWithResponse ?? control.writeValue).call(control, bytes).then(() => true, (e) => { log('trainer write failed', e); return false; }));
    return commands;
  }
  async function listen(service, uuid, handle) {
    let ch;
    try { ch = await service.getCharacteristic(uuid); } catch { return null; }
    ch.addEventListener('characteristicvaluechanged', (e) => handle(e.target.value));
    await ch.startNotifications();
    return ch;
  }
  async function tryService(uuid) { try { return await server.getPrimaryService(uuid); } catch { return null; } }

  async function attach() {
    setState('connecting');
    server = await device.gatt.connect();
    const ftms = await tryService(SERVICES.fitnessMachine);
    const cp = await tryService(SERVICES.cyclingPower);
    const csc = await tryService(SERVICES.speedCadence);
    if (ftms) {
      await listen(ftms, CHARACTERISTICS.indoorBikeData, (value) => {
        const s = parseIndoorBikeData(value);
        if (s.power !== undefined) { ftmsPowerAt = now(); features.power = true; }
        if (s.cadence !== undefined) features.cadence = true;
        if (s.heartRate !== undefined) features.heartRate = true;
        onSample({ ...s, source: 'ftms', at: now() });
      });
      try {
        control = await ftms.getCharacteristic(CHARACTERISTICS.controlPoint);
        control.addEventListener('characteristicvaluechanged', (e) => {
          const r = parseControlResponse(e.target.value);
          if (r && r.op === 0x00) controlled = r.ok;
          if (r && !r.ok) log('trainer refused command', r);
        });
        await control.startNotifications();
        await send(requestControl());
        await send(startOrResume());
        controlled = true; // (some trainers never answer; a refused grade write is harmless)
        features.resistance = true;
      } catch (e) { control = null; log('no trainer control', e); }
    }
    if (cp) {
      await listen(cp, CHARACTERISTICS.powerMeasurement, (value) => {
        const s = parsePowerMeasurement(value, crankCp);
        if (s.crank) crankCp = s.crank;
        const fresh = now() - ftmsPowerAt < POWER_FRESH_MS;
        features.power = true;
        if (s.cadence !== undefined) features.cadence = true;
        // (FTMS power wins when both come: the same watts, twice)
        onSample({ ...(fresh ? {} : { power: s.power }), ...(s.cadence !== undefined ? { cadence: s.cadence } : {}), source: 'power', at: now() });
      });
    }
    // a Wahoo trainer without the FTMS control point: Wahoo's own control on the Cycling Power service
    if (!control && cp) {
      try {
        control = await cp.getCharacteristic(WAHOO_CONTROL);
        try { await control.startNotifications(); } catch {}
        wahoo = true;
        await send(wahooUnlock());
        await send(wahooSimMode({ weightKg: riderKg }));
        controlled = true;
        features.resistance = true;
      } catch (e) { control = null; wahoo = false; log('no Wahoo control', e); }
    }
    if (csc && !features.cadence) {
      await listen(csc, CHARACTERISTICS.cscMeasurement, (value) => {
        const s = parseCscMeasurement(value, crankCsc);
        if (s.crank) crankCsc = s.crank;
        if (s.cadence !== undefined) { features.cadence = true; onSample({ cadence: s.cadence, source: 'csc', at: now() }); }
      });
    }
    if (!ftms && !cp && !csc) throw new Error('That device sends no power or cadence.');
    lastGrade = null;
    setState('connected');
  }

  async function connect() {
    if (!bluetooth) { setState('error', bluetoothMissing()); return info(); }
    try {
      device = await bluetooth.requestDevice({
        filters: [{ services: [SERVICES.fitnessMachine] }, { services: [SERVICES.cyclingPower] }, { services: [SERVICES.speedCadence] }],
        optionalServices: [SERVICES.fitnessMachine, SERVICES.cyclingPower, SERVICES.speedCadence, SERVICES.heartRate],
      });
    } catch (e) {
      // (the player closed the chooser: not an error worth a red line)
      setState(state === 'connected' ? 'connected' : 'idle', e?.name === 'NotFoundError' ? '' : String(e?.message ?? e));
      return info();
    }
    name = device.name || 'Trainer';
    wantsReconnect = true;
    device.addEventListener('gattserverdisconnected', () => {
      control = null; controlled = false; wahoo = false;
      if (!wantsReconnect) return;
      setState('reconnecting');
      reconnect(1);
    });
    try { await attach(); } catch (e) { setState('error', String(e?.message ?? e)); }
    return info();
  }
  async function reconnect(attempt) {
    if (!wantsReconnect || !device) return;
    try { await attach(); } catch {
      if (attempt >= 6) { setState('error', 'Lost the trainer. Wake it with a pedal stroke and connect again.'); return; }
      setTimeout(() => reconnect(attempt + 1), 1000 * attempt);
    }
  }
  async function connectHeartRate() {
    if (!bluetooth) return info();
    try {
      hrDevice = await bluetooth.requestDevice({ filters: [{ services: [SERVICES.heartRate] }] });
      const hrServer = await hrDevice.gatt.connect();
      const svc = await hrServer.getPrimaryService(SERVICES.heartRate);
      await listen(svc, CHARACTERISTICS.heartRate, (value) => onSample({ ...parseHeartRate(value), source: 'hr', at: now() }));
      features.heartRate = true;
      onStatus(info());
    } catch (e) { log('heart rate', e); hrDevice = null; }
    return info();
  }
  function disconnect() {
    wantsReconnect = false;
    try { device?.gatt?.disconnect(); } catch {}
    try { hrDevice?.gatt?.disconnect(); } catch {}
    device = server = control = hrDevice = null;
    controlled = false; wahoo = false;
    features = { power: false, cadence: false, resistance: false, heartRate: false };
    setState('idle');
  }
  /** The street's grade (fraction) as trainer resistance: sent when it changed, at most every 1.2 s. */
  function setGrade(grade, { force = false } = {}) {
    if (!control || !controlled) return false;
    const t = now(), g = Math.round(grade * 200) / 200; // (half a percent steps)
    if (!force && (t - lastGradeAt < GRADE_EVERY_MS || g === lastGrade)) return false;
    lastGradeAt = t; lastGrade = g;
    send(wahoo ? wahooGrade(g) : simulation({ grade: g }));
    return true;
  }
  /** Rider and bike weight (kg) for a Wahoo trainer's simulation (FTMS trainers take only the grade). */
  function setWeight(kg) { riderKg = kg; if (wahoo && control) send(wahooSimMode({ weightKg: kg })); }
  /** ERG: the trainer holds this power whatever the cadence. */
  function setTargetPower(watts) { if (control) send(wahoo ? wahooErg(watts) : targetPower(watts)); lastGrade = null; }
  return { connect, connectHeartRate, disconnect, setGrade, setTargetPower, setWeight, info };
}
