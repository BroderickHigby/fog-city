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

/** What Chrome's chooser lists for a trainer. The start screen (front.js) asks with it too, before the game has loaded. */
export const TRAINER_REQUEST = Object.freeze({
  filters: [{ services: [SERVICES.fitnessMachine] }, { services: [SERVICES.cyclingPower] }, { services: [SERVICES.speedCadence] }],
  optionalServices: [SERVICES.fitnessMachine, SERVICES.cyclingPower, SERVICES.speedCadence, SERVICES.heartRate],
});

const POWER_FRESH_MS = 2500;
const GRADE_EVERY_MS = 1200;

export function createTrainerLink({ bluetooth, now = () => Date.now(), onSample = () => {}, onStatus = () => {}, log = () => {}, replyMs = 1500, wait = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  let device = null, server = null, control = null, controlled = false, hrDevice = null, wahoo = false, riderKg = 83;
  let state = 'idle', name = '', error = '', features = { power: false, cadence: false, resistance: false, heartRate: false };
  let crankCp = null, crankCsc = null, ftmsPowerAt = -Infinity, lastGradeAt = -Infinity, lastGrade = null, wantsReconnect = false;
  // Each connection gets a number: readings, replies and queued writes from an older connection are dropped.
  let session = 0, hrSession = 0, pendingReply = null, trainerCadenceAt = -Infinity;
  let commands = Promise.resolve(true);
  const setState = (next, why = '') => { state = next; error = why; onStatus(info()); };
  const info = () => ({ state, name, error, features: { ...features }, control: wahoo ? 'wahoo' : control ? 'ftms' : null, heartRateName: hrDevice ? hrDevice.name || 'Heart rate strap' : '' });

  /** Write one command, after the last one is done. Resolves true when written (and, with `reply`, when the trainer
   *  answered yes or not at all), false when the write failed, the trainer said no, or the connection changed. */
  function send(bytes, { reply = null } = {}) {
    const ch = control, mine = session;
    if (!ch) return Promise.resolve(false);
    const run = async () => {
      if (mine !== session || control !== ch) return false;
      let answered = null;
      const answer = reply === null ? null : new Promise((resolve) => { pendingReply = { op: reply, resolve }; });
      try { await (ch.writeValueWithResponse ?? ch.writeValue).call(ch, bytes); }
      catch (e) { log('trainer write failed', e); pendingReply = null; return false; }
      // (FTMS: the procedure is open until the control point answers; another command before then is refused)
      if (answer) answered = await Promise.race([answer, wait(replyMs).then(() => null)]);
      pendingReply = null;
      if (answered === false) { log('trainer refused command', bytes[0]); return false; }
      return true;
    };
    // (one at a time, and a failure never jams the queue)
    commands = commands.then(run, run).catch((e) => { log('trainer command', e); return false; });
    return commands;
  }
  async function listen(service, uuid, handle, mine = () => true) {
    let ch;
    try { ch = await service.getCharacteristic(uuid); } catch { return null; }
    ch.addEventListener('characteristicvaluechanged', (e) => { if (mine()) handle(e.target.value); });
    await ch.startNotifications();
    return ch;
  }
  async function tryService(uuid) { try { return await server.getPrimaryService(uuid); } catch { return null; } }

  // (thrown when a newer connection took over while an attach was waiting: it stops without touching shared state)
  const SUPERSEDED = new Error('superseded');
  async function attach() {
    setState('connecting');
    const mine = ++session, current = () => mine === session, dev = device;
    let ftmsControl = false;
    // every wait goes through here: an attach that lost its connection meanwhile stops at its next step
    const step = async (p) => {
      let v;
      try { v = await p; } catch (e) { throw current() ? e : SUPERSEDED; }
      if (!current()) throw SUPERSEDED;
      return v;
    };
    control = null; controlled = false; wahoo = false; crankCp = crankCsc = null; ftmsPowerAt = -Infinity; trainerCadenceAt = -Infinity;
    features = { power: false, cadence: false, resistance: false, heartRate: !!hrDevice };
    const link = await step(dev.gatt.connect());
    server = link;
    const ftms = await step(tryService(SERVICES.fitnessMachine));
    const cp = await step(tryService(SERVICES.cyclingPower));
    const csc = await step(tryService(SERVICES.speedCadence));
    if (ftms) {
      await step(listen(ftms, CHARACTERISTICS.indoorBikeData, (value) => {
        const s = parseIndoorBikeData(value);
        if (s.power !== undefined) { ftmsPowerAt = now(); features.power = true; }
        if (s.cadence !== undefined) { features.cadence = true; trainerCadenceAt = now(); }
        if (s.heartRate !== undefined) features.heartRate = true;
        onSample({ ...s, source: 'ftms', at: now() });
      }, current));
      let ch = null;
      try {
        ch = await step(ftms.getCharacteristic(CHARACTERISTICS.controlPoint));
        ch.addEventListener('characteristicvaluechanged', (e) => {
          if (!current()) return;
          const r = parseControlResponse(e.target.value);
          if (r && pendingReply && r.op === pendingReply.op) pendingReply.resolve(r.ok);
        });
        await step(ch.startNotifications());
      } catch (e) { if (e === SUPERSEDED) throw e; ch = null; log('no trainer control', e); }
      if (ch) {
        ftmsControl = true;
        control = ch;
        // (a trainer that never answers is taken at its word; one that says no gets no hills)
        const asked = await step(send(requestControl(), { reply: 0x00 })) || await step(send(requestControl(), { reply: 0x00 }));
        if (asked && await step(send(startOrResume(), { reply: 0x07 }))) { controlled = true; features.resistance = true; }
        else { control = null; log('the trainer would not hand over control'); }
      }
    }
    if (cp) {
      await step(listen(cp, CHARACTERISTICS.powerMeasurement, (value) => {
        const s = parsePowerMeasurement(value, crankCp);
        if (s.crank) crankCp = s.crank;
        const fresh = now() - ftmsPowerAt < POWER_FRESH_MS;
        features.power = true;
        if (s.cadence !== undefined) { features.cadence = true; trainerCadenceAt = now(); }
        // (FTMS power wins when both come: the same watts, twice)
        onSample({ ...(fresh ? {} : { power: s.power }), ...(s.cadence !== undefined ? { cadence: s.cadence } : {}), source: 'power', at: now() });
      }, current));
    }
    // a Wahoo trainer without the FTMS control point: Wahoo's own control on the Cycling Power service (one whose FTMS
    // control said no is not asked again another way)
    if (!control && !ftmsControl && cp) {
      let ch = null;
      try { ch = await step(cp.getCharacteristic(WAHOO_CONTROL)); } catch (e) { if (e === SUPERSEDED) throw e; log('no Wahoo control', e); }
      if (ch) {
        try { await ch.startNotifications(); } catch {}
        if (!current()) throw SUPERSEDED;
        control = ch; wahoo = true;
        const unlocked = await step(send(wahooUnlock())) || await step(send(wahooUnlock()));
        if (unlocked && await step(send(wahooSimMode({ weightKg: riderKg })))) { controlled = true; features.resistance = true; }
        else { control = null; wahoo = false; log('the Wahoo trainer would not unlock'); }
      }
    }
    if (csc) {
      await step(listen(csc, CHARACTERISTICS.cscMeasurement, (value) => {
        const s = parseCscMeasurement(value, crankCsc);
        if (s.crank) crankCsc = s.crank;
        // (a trainer's own cadence wins while it keeps coming; the pod fills in when the trainer has none or stops sending it)
        if (s.cadence !== undefined && now() - trainerCadenceAt >= POWER_FRESH_MS) { features.cadence = true; onSample({ cadence: s.cadence, source: 'csc', at: now() }); }
      }, current));
    }
    if (!current()) throw SUPERSEDED;
    if (!ftms && !cp && !csc) throw new Error('That device sends no power or cadence.');
    lastGrade = null;
    setState('connected');
  }

  let asks = 0;
  /** `chosen`: a trainer the player already picked in the chooser (the start screen's, front.js): no chooser then. */
  async function connect(chosen = null) {
    if (!bluetooth && !chosen) { setState('error', bluetoothMissing()); return info(); }
    const ask = ++asks;
    let next;
    try {
      next = chosen ?? await bluetooth.requestDevice(TRAINER_REQUEST);
    } catch (e) {
      // (the player closed the chooser: not an error worth a red line)
      setState(state === 'connected' ? 'connected' : 'idle', e?.name === 'NotFoundError' ? '' : String(e?.message ?? e));
      return info();
    }
    // (Disconnect pressed while the chooser was open: the choice is dropped)
    if (ask !== asks) { try { next.gatt?.disconnect?.(); } catch {} return info(); }
    // (another trainer chosen: let the old one go first, so its readings and its reconnects stop)
    const old = device;
    device = next;
    session++;
    if (old && old !== next) { try { old.gatt?.disconnect(); } catch {} }
    name = next.name || 'Trainer';
    wantsReconnect = true;
    next.addEventListener('gattserverdisconnected', () => {
      if (next !== device) return;
      session++; control = null; controlled = false; wahoo = false;
      if (!wantsReconnect) return;
      setState('reconnecting');
      reconnect(next, 1);
    });
    try { await attach(); } catch (e) { if (e !== SUPERSEDED) setState('error', String(e?.message ?? e)); }
    return info();
  }
  /** Retries belong to the trainer that dropped: one chosen since then is never attached by them. */
  async function reconnect(which, attempt) {
    if (!wantsReconnect || !which || which !== device) return;
    try { await attach(); } catch (e) {
      if (e === SUPERSEDED || which !== device) return;
      if (attempt >= 6) { setState('error', 'Lost the trainer. Wake it with a pedal stroke and connect again.'); return; }
      setTimeout(() => reconnect(which, attempt + 1), 1000 * attempt);
    }
  }
  async function connectHeartRate() {
    if (!bluetooth) return info();
    const asked = hrSession;
    let next;
    try { next = await bluetooth.requestDevice({ filters: [{ services: [SERVICES.heartRate] }] }); }
    catch (e) { log('heart rate', e); return info(); }
    // (Disconnect pressed while the chooser was open: the choice is dropped)
    if (asked !== hrSession) { try { next.gatt?.disconnect?.(); } catch {} return info(); }
    const old = hrDevice, mine = ++hrSession;
    if (old && old !== next) { try { old.gatt?.disconnect(); } catch {} }
    hrDevice = next;
    try {
      const hrServer = await next.gatt.connect();
      const svc = await hrServer.getPrimaryService(SERVICES.heartRate);
      const hrCh = await listen(svc, CHARACTERISTICS.heartRate, (value) => onSample({ ...parseHeartRate(value), source: 'hr', at: now() }), () => mine === hrSession);
      if (!hrCh) throw new Error('This strap sends no heart-rate measurements.');
      features.heartRate = true;
      onStatus(info());
    } catch (e) {
      log('heart rate', e);
      // (a strap that half-connected is let go, unless it is the trainer itself)
      if (mine === hrSession) { if (next !== device) { try { next.gatt?.disconnect(); } catch {} } hrDevice = null; onStatus(info()); }
    }
    return info();
  }
  /** Lets the trainer go; a heart rate strap stays (the simulator keeps using it). */
  function disconnectTrainer() {
    wantsReconnect = false;
    asks++;
    session++;
    try { if (device !== hrDevice) device?.gatt?.disconnect(); } catch {}
    device = server = control = null;
    controlled = false; wahoo = false;
    features = { power: false, cadence: false, resistance: false, heartRate: !!hrDevice };
    setState('idle');
  }
  function disconnect() {
    hrSession++;
    try { hrDevice?.gatt?.disconnect(); } catch {}
    hrDevice = null;
    disconnectTrainer();
  }
  /** The street's grade (fraction) as trainer resistance: sent when it changed, at most every 1.2 s. */
  function setGrade(grade, { force = false } = {}) {
    if (!control || !controlled) return false;
    const t = now(), g = Math.round(grade * 200) / 200; // (half a percent steps)
    if (!force && (t - lastGradeAt < GRADE_EVERY_MS || g === lastGrade)) return false;
    lastGradeAt = t; lastGrade = g;
    // (a grade that did not arrive is forgotten, so the next frame sends it again)
    send(wahoo ? wahooGrade(g) : simulation({ grade: g }), wahoo ? {} : { reply: 0x11 }).then((ok) => { if (!ok && lastGrade === g) lastGrade = null; });
    return true;
  }
  /** Rider and bike weight (kg) for a Wahoo trainer's simulation (FTMS trainers take only the grade). */
  function setWeight(kg) { riderKg = kg; if (wahoo && control) send(wahooSimMode({ weightKg: kg })); }
  /** ERG: the trainer holds this power whatever the cadence. */
  function setTargetPower(watts) { if (control) send(wahoo ? wahooErg(watts) : targetPower(watts), wahoo ? {} : { reply: 0x05 }); lastGrade = null; }
  return { connect, connectHeartRate, disconnect, disconnectTrainer, setGrade, setTargetPower, setWeight, info };
}
