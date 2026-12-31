// node --test waterfront/trainer/trainer.spec-node.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseIndoorBikeData, parsePowerMeasurement, parseCscMeasurement, parseHeartRate, simulation, targetPower,
  parseControlResponse, revsPerMinute } from './ftms.mjs';
import { steadySpeed, stepSpeed, chase, legsDrive, stopTarget, easedStopBrake, legsThrottle, riderBrakes, driftSteer, easeBrake, holdBack, emptyLog, logRide, kcal, miles, zone, averageWatts } from './ride.mjs';
import { createTrainerLink, bluetoothMissing } from './bluetooth.mjs';
import { createSimTrainer } from './sim-trainer.mjs';
import { raceStick } from '../race/input.mjs';

const bytes = (...b) => new DataView(Uint8Array.from(b).buffer);

test('FTMS indoor bike data: speed, cadence and power as a Zwift Hub sends them', () => {
  // flags 0x0044: speed present (bit 0 clear), cadence (bit 2), power (bit 6)
  const s = parseIndoorBikeData(bytes(0x44, 0x00, 0xc4, 0x09, 0xb4, 0x00, 0xfa, 0x00));
  assert.equal(s.speedKmh, 25);
  assert.equal(s.cadence, 90);
  assert.equal(s.power, 250);
});
test('FTMS indoor bike data skips the fields it is not asked for, and reads distance and heart rate', () => {
  // flags: avg speed (1), cadence (2), distance (4), power (6), heart rate (9) => 0x0256
  const s = parseIndoorBikeData(bytes(0x56, 0x02, 0x10, 0x27, 0x10, 0x27, 0xa0, 0x00, 0x39, 0x30, 0x00, 0x2c, 0x01, 0x8c));
  assert.equal(s.speedKmh, 100);
  assert.equal(s.cadence, 80);
  assert.equal(s.distanceM, 12345);
  assert.equal(s.power, 300);
  assert.equal(s.heartRate, 140);
});
test('a short message is not read past its end', () => {
  assert.deepEqual(parseIndoorBikeData(bytes(0x40, 0x00)), {});
  assert.deepEqual(parseIndoorBikeData(bytes(0x01)), {});
});
test('cycling power: watts, and cadence from crank revolutions across the counter wrap', () => {
  const a = parsePowerMeasurement(bytes(0x20, 0x00, 0xc8, 0x00, 0xff, 0xff, 0x00, 0xfc));
  assert.equal(a.power, 200);
  assert.equal(a.cadence, undefined);
  // one more revolution 2/3 s later (683 ticks of 1/1024 s): 90 rpm
  const time = (0xfc00 + 683) & 0xffff;
  const b = parsePowerMeasurement(bytes(0x20, 0x00, 0xd2, 0x00, 0x00, 0x00, time & 0xff, time >> 8), a.crank);
  assert.equal(b.power, 210);
  assert.ok(Math.abs(b.cadence - 90) < 0.2, String(b.cadence));
  assert.equal(revsPerMinute({ count: 5, time: 100 }, { count: 5, time: 100 }, 16, 1 / 1024), null);
});
test('speed and cadence sensor cadence; heart rate in 8 and 16 bits', () => {
  const a = parseCscMeasurement(bytes(0x02, 10, 0, 0, 0));
  const b = parseCscMeasurement(bytes(0x02, 11, 0, 0x00, 0x03), a.crank); // 1 rev in 768/1024 s = 80 rpm
  assert.equal(b.cadence, 80);
  assert.deepEqual(parseHeartRate(bytes(0x00, 150)), { heartRate: 150 });
  assert.deepEqual(parseHeartRate(bytes(0x01, 0x2c, 0x01)), { heartRate: 300 });
});
test('control point: grade 5 % and ERG 220 W are written as the FTMS specification says', () => {
  assert.deepEqual([...simulation({ grade: 0.05 })], [0x11, 0, 0, 0xf4, 0x01, 40, 51]);
  assert.deepEqual([...simulation({ grade: -0.03 })].slice(3, 5), [0xd4, 0xfe]);
  assert.deepEqual([...simulation({ grade: 0.9 })].slice(3, 5), [0xa0, 0x0f]); // (capped at 40 %)
  assert.deepEqual([...targetPower(220)], [0x05, 220, 0]);
  assert.deepEqual(parseControlResponse(bytes(0x80, 0x11, 0x01)), { op: 0x11, ok: true, result: 1 });
  assert.equal(parseControlResponse(bytes(0x11, 0, 0)), null);
});

test('the bike goes as fast for its watts as a real road bike does', () => {
  const kmh = (w, g = 0) => steadySpeed(w, g) * 3.6;
  assert.ok(kmh(200) > 32 && kmh(200) < 37, String(kmh(200)));     // ~34 km/h at 200 W on the flat
  assert.ok(kmh(400) > 42 && kmh(400) < 47, String(kmh(400)));
  assert.ok(kmh(250, 0.08) > 10 && kmh(250, 0.08) < 15, String(kmh(250, 0.08))); // a steep SF block
  assert.equal(steadySpeed(0, 0), 0);
  // stepping the bike settles at the steady speed
  let v = 0;
  for (let i = 0; i < 60 * 120; i++) v = stepSpeed(v, 250, 0, 1 / 60);
  assert.ok(Math.abs(v - steadySpeed(250)) < 0.05);
  // coasting slows it, and it never rolls back on a trainer
  for (let i = 0; i < 60 * 600; i++) v = stepSpeed(v, 0, 0.05, 1 / 60);
  assert.equal(v, 0);
});
test('the car chases the speed it is given: gas below it, a soft brake above it', () => {
  let held = 0, r = chase(0, 20, 1 / 60, held);
  assert.ok(r.throttle > 0.9 && r.brake === 0);
  r = chase(30, 10, 1 / 60, 0);
  assert.equal(r.throttle, 0);
  assert.ok(r.brake > 0);
  r = chase(10.5, 10, 1 / 60, 0.1);
  assert.equal(r.brake, 0); // (a little over: it coasts)
  r = chase(0.2, 0, 1 / 60, 0);
  assert.equal(r.throttle, 0);
});
test('at 0 W the legs give the car no gas at all, and it slows clearly to a stop and stays there', () => {
  // (owner, 2026-12-30, at 0 W on the trainer: "the car should just like not have any gas at all ... it shouldn't just go forward")
  for (const [speed, target] of [[40, 38], [40, 45], [20, 20], [5, 30], [40, 10]]) {
    const r = legsDrive(speed, target, 0, 1 / 60, 0.4);
    assert.equal(r.throttle, 0, `${speed} m/s toward ${target}: gas ${r.throttle}`);
  }
  assert.equal(legsDrive(20, 20, 0, 1 / 60).brake, 0); // (at the speed asked for: no brake)
  assert.ok(legsDrive(40, 10, 0, 1 / 60).brake > 0); // (far over the speed asked for: the soft brake)
  assert.ok(legsDrive(0.2, 0, 0, 1 / 60).brake > 0); // (standing still, held still)
  // the speed asked for falls from the car's own, never above it, to 0 in about 4 s from 100 mph and under 3 s from 60 mph
  let t = Infinity, s = 44.7, secs = 0;
  while (t > 0 && secs < 30) { t = stopTarget(t, s, 1 / 60); s = Math.min(s, t + 0.5); secs += 1 / 60; }
  assert.ok(secs > 3 && secs < 5, `100 mph to a stop in ${secs.toFixed(1)} s`);
  t = Infinity; s = 26.8; secs = 0;
  while (t > 0 && secs < 30) { t = stopTarget(t, s, 1 / 60); s = Math.min(s, t + 0.5); secs += 1 / 60; }
  assert.ok(secs < 2.6, `60 mph to a stop in ${secs.toFixed(1)} s after the 0.6 s wait`);
  assert.equal(stopTarget(50, 20, 1 / 60) < 20, true);
  // already slowing harder than the stop asks (a climb): no brake on top; a standing car keeps its hold
  assert.equal(easedStopBrake(0.8, 25, 20), 0);
  assert.equal(easedStopBrake(0.8, 10, 20), 0.8);
  assert.equal(easedStopBrake(0.6, 25, 0.3), 0.6);
  // pedalling, the legs still chase the speed asked for
  assert.ok(legsDrive(20, 30, 200, 1 / 60).throttle > 0);
  assert.deepEqual(legsDrive(20, 30, 200, 1 / 60, 0.1), chase(20, 30, 1 / 60, 0.1));
});
test('in a race or a drift the legs never brake the car, and the rider\'s own brake is heard in a race', () => {
  // (owner, 2026-12-30: "when I turn in a race, it should be a lot easier to turn. When I drift in a race, I should just be
  //  able to drift and go": a drift's push put the car over the legs' speed and the legs braked it away)
  const over = chase(40, 30, 1 / 60, 0); // (10 m/s over the legs' speed: the chase brakes)
  assert.ok(over.brake > 0);
  assert.ok(legsThrottle(over, { carSpeed: 40 }) < 0, 'free driving: the legs still ease the car down');
  assert.equal(legsThrottle(over, { carSpeed: 40, race: true }), 0, 'a race: no brake from the legs');
  assert.equal(legsThrottle(over, { carSpeed: 40, drifting: true }), 0, 'a drift: no brake from the legs');
  assert.equal(legsThrottle(over, { carSpeed: 40, race: true, gas: 0.7 }), 0.7, 'the controller\'s gas still adds');
  const under = chase(20, 30, 1 / 60, 0);
  assert.equal(legsThrottle(under, { carSpeed: 20, race: true }), under.throttle);
  // the race's brake is its own channel (LT, S, B with throttle 0): it counts as the rider braking
  assert.equal(riderBrakes({ throttle: 0, brake: 1 }), true);
  assert.equal(riderBrakes({ throttle: -0.5 }), true);
  assert.equal(riderBrakes({ throttle: 0.4, brake: 0 }), false);
});
test('a bike pinned against a wall stops, and rides no miles there; a standing start is not held back', () => {
  // (2026-12-28: ridden into a building at 220 W, the ride card kept 9 mph and the miles kept counting)
  const dt = 1 / 60;
  for (const gear of [1, 2]) {
    let v = 4, blocked = 0, ridden = 0, log = emptyLog();
    for (let i = 0; i < 5 * 60; i++) {
      v = stepSpeed(v, 220, 0, dt);
      ({ bikeSpeed: v, blocked, ridden } = holdBack(v, 0, { gear, dt, blocked }));
      log = logRide(log, { watts: 220, speed: ridden, grade: 0, dt });
    }
    assert.equal(ridden, 0, `gear ${gear}: the ride card still shows ${ridden.toFixed(2)} m/s against the wall`);
    assert.ok(v * gear <= 1.2 + 1e-9, `gear ${gear}: the car is asked for ${(v * gear).toFixed(2)} m/s against the wall`);
    // steering away frees it: the car rolls, and the bike picks up again from the creep
    const free = holdBack(stepSpeed(v, 220, 0, dt), 1.0, { gear, dt, blocked });
    assert.equal(free.blocked, 0);
    assert.ok(free.ridden > 0.5 / gear);
    assert.ok(log.meters < 6, `gear ${gear}: ${log.meters.toFixed(1)} m counted against the wall`);
  }
  // from rest the car rolls a moment after the legs push: the bike is not held back meanwhile
  let v = 0, car = 0, blocked = 0;
  for (let i = 0; i < 4 * 60; i++) {
    v = stepSpeed(v, 250, 0, dt);
    if (i > 20) car += Math.max(0, Math.min(3 * dt, v * 2 - car)); // (the car answers after a third of a second)
    ({ bikeSpeed: v, blocked } = holdBack(v, car, { gear: 2, dt, blocked }));
    assert.ok(blocked <= 1, `the standing start counted as blocked`);
  }
  assert.ok(v > 3, `the start was held back: ${v.toFixed(2)} m/s`);
  // braking still holds the bike to the car at once
  assert.equal(holdBack(8, 6, { gear: 2, braking: true, dt }).bikeSpeed, 3);
});
test('the ride log counts miles, food energy and best powers', () => {
  let log = emptyLog();
  for (let i = 0; i < 600; i++) log = logRide(log, { watts: i < 60 ? 400 : 200, speed: 10, grade: 0, dt: 0.5 });
  assert.ok(Math.abs(miles(log.meters) - 3000 / 1609.344) < 1e-9);
  assert.equal(log.seconds, 300);
  assert.equal(log.best.s60, 300);  // the first 30 s at 400 and the next at 200
  assert.equal(log.best.s5, 400);
  assert.ok(log.best.s300 > 219 && log.best.s300 < 221);
  // at the game's 60 steps a second the five-minute best still lands, and the window stays small
  let frames = emptyLog();
  for (let i = 0; i < 310 * 60; i++) frames = logRide(frames, { watts: 200, speed: 10, grade: 0, dt: 1 / 60 });
  assert.ok(Math.abs(frames.best.s300 - 200) < 0.01);
  assert.ok(frames.window.length < 310);
  assert.ok(Math.abs(averageWatts(log) - 220) < 1e-6);
  assert.ok(kcal(log) > 60 && kcal(log) < 70);
  assert.ok(log.window.length <= 601);
  assert.equal(zone(150, 250), 2);
  assert.equal(zone(260, 250), 4);
  assert.equal(zone(900, 250), 7);
});

test('a browser without Bluetooth is told to use Chrome', () => {
  const safari = { userAgent: 'Mozilla/5.0 (Macintosh) AppleWebKit Version/18 Safari/605' };
  assert.match(bluetoothMissing(safari, true), /Safari .* Chrome/);
  assert.equal(bluetoothMissing({ bluetooth: {} }, true), null);
  assert.match(bluetoothMissing({ bluetooth: {} }, false), /secure/);
});

/** A fake trainer: FTMS + Cycling Power, as a Zwift Hub offers them. Its control point answers each command
 *  (`answer(op)` gives the result code: 1 yes, 5 refused); `fail(bytes)` makes a write itself fail. */
function fakeBluetooth(layout = { 0x1826: [0x2ad2, 0x2ad9], 0x1818: [0x2a63] }, name = 'Zwift Hub', { answer = () => 1, fail = () => false } = {}) {
  const written = [], devices = [];
  // (each device has its own characteristics and listeners: an old trainer can still send after it was replaced)
  const makeDevice = (n) => {
    const handlers = new Map(), listeners = [];
    const emit = (uuid, data) => handlers.get(uuid)?.({ target: { value: data } });
    const characteristic = (uuid) => ({
      uuid,
      addEventListener: (_, fn) => handlers.set(uuid, fn),
      startNotifications: async () => {},
      writeValueWithResponse: async (b) => {
        if (fail([...b])) throw new Error('write failed');
        written.push([...b]);
        if (uuid === 0x2ad9) setTimeout(() => emit(0x2ad9, bytes(0x80, b[0], answer(b[0]))), 0);
      },
    });
    const service = (uuids) => ({ getCharacteristic: async (u) => { if (!uuids.includes(u)) throw new Error('none'); return characteristic(u); } });
    const services = Object.fromEntries(Object.entries(layout).map(([k, v]) => [k, service(v)]));
    let release = () => {}, refuse = () => {};
    const d = { name: n, held: holdNext ? new Promise((r, no) => { release = r; refuse = no; }) : null, release: () => release(), refuse: () => refuse(new Error('GATT went away')), addEventListener: (_, fn) => listeners.push(fn), disconnected: 0, emit,
      gatt: { connect: async () => { await d.held; return { getPrimaryService: async (u) => { if (!services[u]) throw new Error('none'); return services[u]; } }; }, disconnect() { d.disconnected++; } },
      drop: () => listeners.forEach((fn) => fn()) };
    devices.push(d);
    return d;
  };
  let next = name, holdNext = false;
  return {
    bt: { requestDevice: async () => makeDevice(next) },
    choose: (n) => { next = n; },
    // (the next device chosen waits on `release()` before its connection opens)
    hold: (on = true) => { holdNext = on; },
    // (a reading from the newest device; `devices[i].emit` sends from an older one)
    emit: (uuid, data) => devices.at(-1)?.emit(uuid, data),
    written, devices,
  };
}
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
test('the link reads a Hub-like trainer and asks it for hills, no more than every 1.2 s', async () => {
  const fake = fakeBluetooth();
  let t = 0;
  const samples = [];
  const link = createTrainerLink({ bluetooth: fake.bt, now: () => t, onSample: (s) => samples.push(s) });
  const info = await link.connect();
  assert.equal(info.state, 'connected');
  assert.equal(info.name, 'Zwift Hub');
  assert.equal(info.features.resistance, true);
  fake.emit(0x2ad2, bytes(0x44, 0x00, 0xc4, 0x09, 0xb4, 0x00, 0xfa, 0x00));
  fake.emit(0x2a63, bytes(0x00, 0x00, 0xf0, 0x00)); // (the same watts again over Cycling Power: not counted twice)
  assert.equal(samples[0].power, 250);
  assert.equal(samples[1].power, undefined);
  t = 5000;
  fake.emit(0x2a63, bytes(0x00, 0x00, 0xf0, 0x00)); // (FTMS went quiet: Cycling Power counts)
  assert.equal(samples[2].power, 240);
  assert.equal(link.setGrade(0.04), true);
  t += 500;
  assert.equal(link.setGrade(0.08), false);
  t += 1000;
  assert.equal(link.setGrade(0.08), true);
  await tick(5);
  assert.deepEqual(fake.written[0], [0x00]); // request control first
  assert.deepEqual(fake.written[1], [0x07]); // then start, once control was granted
  assert.ok(fake.written.some((w) => w[0] === 0x11 && w[3] === 0x90 && w[4] === 0x01)); // 4 %
});

test('the simulated trainer pedals the watts it is set to', () => {
  const samples = [];
  const sim = createSimTrainer({ onSample: (s) => samples.push(s), now: () => 0 });
  sim.set({ watts: 300, cadence: 95 });
  sim.tick(1);
  assert.ok(Math.abs(samples.at(-1).power - 300) < 25);
  assert.ok(Math.abs(samples.at(-1).cadence - 95) < 5);
  sim.set({ watts: 0 });
  sim.tick(1);
  assert.equal(samples.at(-1).cadence, 0);
});

test('a Wahoo KICKR without the FTMS control point gets hills through Wahoo\'s own control', async () => {
  const fake = fakeBluetooth({ 0x1818: [0x2a63, 'a026e005-0a7d-4ab3-97fa-f1500f9feb8b'] }, 'KICKR CORE 1234');
  let t = 0;
  const samples = [];
  const link = createTrainerLink({ bluetooth: fake.bt, now: () => t, onSample: (s) => samples.push(s) });
  link.setWeight(80);
  const info = await link.connect();
  assert.equal(info.state, 'connected');
  assert.equal(info.control, 'wahoo');
  assert.equal(info.features.resistance, true);
  fake.emit(0x2a63, bytes(0x00, 0x00, 0x2c, 0x01));
  assert.equal(samples[0].power, 300);
  assert.equal(link.setGrade(0.05), true);
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(fake.written[0], [0x20, 0xee, 0xfc]); // unlock
  assert.deepEqual(fake.written[1], [0x43, 0x40, 0x1f, 40, 0, 0xfe, 0x01]); // 80 kg, crr 0.004, cw 0.51
  assert.deepEqual(fake.written[2], [0x46, 0x66, 0x86]); // 5 %: (0.05 + 1) * 32768 = 34406
});
test('Wahoo grade ends: flat is 0x8000', async () => {
  const { wahooGrade } = await import('./ftms.mjs');
  assert.deepEqual([...wahooGrade(0)], [0x46, 0x00, 0x80]);
  assert.deepEqual([...wahooGrade(-1)], [0x46, 0x00, 0x00]);
  assert.deepEqual([...wahooGrade(2)], [0x46, 0xff, 0xff]);
});

test('a trainer that refuses control gets no hills, and says so', async () => {
  const fake = fakeBluetooth(undefined, 'Hub', { answer: (op) => (op === 0x00 ? 5 : 1) });
  const link = createTrainerLink({ bluetooth: fake.bt, now: () => 0 });
  const info = await link.connect();
  assert.equal(info.state, 'connected');
  assert.equal(info.features.resistance, false);
  assert.equal(info.control, null);
  assert.equal(link.setGrade(0.05), false);
});

test('a Wahoo that will not unlock gets no hills', async () => {
  const fake = fakeBluetooth({ 0x1818: [0x2a63, 'a026e005-0a7d-4ab3-97fa-f1500f9feb8b'] }, 'KICKR', { fail: (b) => b[0] === 0x20 });
  const link = createTrainerLink({ bluetooth: fake.bt, now: () => 0 });
  const info = await link.connect();
  assert.equal(info.features.resistance, false);
  assert.equal(info.control, null);
});

test('a grade that failed to arrive is sent again; a dropped trainer does not jam the queue', async () => {
  let failing = true, t = 0;
  const fake = fakeBluetooth({ 0x1818: [0x2a63, 'a026e005-0a7d-4ab3-97fa-f1500f9feb8b'] }, 'KICKR', { fail: (b) => failing && b[0] === 0x46 });
  const link = createTrainerLink({ bluetooth: fake.bt, now: () => t });
  await link.connect();
  assert.equal(link.setGrade(0.05), true);
  await tick(5);
  failing = false;
  t += 2000;
  assert.equal(link.setGrade(0.05), true); // (the same grade again: the first never got there)
  await tick(5);
  assert.ok(fake.written.some((w) => w[0] === 0x46));
  // grades queued, then the trainer drops and comes back
  t += 2000; link.setGrade(0.08);
  fake.devices[0].drop();
  await tick(20);
  assert.equal(link.info().state, 'connected');
  assert.equal(link.info().control, 'wahoo');
  t += 2000;
  assert.equal(link.setGrade(0.02), true);
  await tick(5);
  assert.deepEqual(fake.written.at(-1), [0x46, 0x8f, 0x82]);
});

test('choosing another trainer lets the first go, and its readings stop', async () => {
  const fake = fakeBluetooth();
  const samples = [];
  const link = createTrainerLink({ bluetooth: fake.bt, now: () => 0, onSample: (s) => samples.push(s) });
  await link.connect();
  fake.choose('Second');
  const info = await link.connect();
  assert.equal(info.name, 'Second');
  assert.equal(fake.devices[0].disconnected, 1);
  fake.devices[0].drop(); // (the old one's goodbye must not start a reconnect)
  assert.equal(link.info().state, 'connected');
  const before = samples.length;
  fake.devices[0].emit(0x2ad2, bytes(0x44, 0x00, 0x00, 0x00, 0x00, 0x00, 0xdc, 0x00));
  assert.equal(samples.length, before, 'the old trainer\'s reading is dropped');
  fake.devices[1].emit(0x2ad2, bytes(0x44, 0x00, 0x00, 0x00, 0x00, 0x00, 0xdc, 0x00));
  assert.equal(samples.length, before + 1);
});

test('a trainer replaced while it was still connecting stops there, and leaves the new one alone', async () => {
  const fake = fakeBluetooth();
  const link = createTrainerLink({ bluetooth: fake.bt, now: () => 0 });
  fake.hold();
  const first = link.connect();
  await tick();
  fake.hold(false);
  fake.choose('Second');
  await link.connect();
  const before = fake.written.length;
  fake.devices[0].release();
  await first;
  await tick(5);
  assert.equal(fake.written.length, before, 'the old attach wrote nothing more');
  assert.deepEqual(fake.written.map((b) => b[0]), [0x00, 0x07]);
  assert.equal(link.info().name, 'Second');
  assert.equal(link.info().state, 'connected');
  assert.equal(link.info().control, 'ftms');
});

test('choosing another trainer says "connecting" before its first reading (the game clears the old readings then)', async () => {
  const fake = fakeBluetooth();
  const seen = [];
  const link = createTrainerLink({ bluetooth: fake.bt, now: () => 0, onStatus: (s) => seen.push(s.state), onSample: () => seen.push('sample') });
  await link.connect();
  fake.choose('Second');
  seen.length = 0;
  await link.connect();
  fake.emit(0x2ad2, bytes(0x44, 0x00, 0x00, 0x00, 0x00, 0x00, 0xdc, 0x00));
  assert.equal(seen[0], 'connecting');
  assert.ok(seen.indexOf('sample') > seen.indexOf('connecting'));
});

test('a replaced trainer whose connection then fails says nothing over the new one', async () => {
  const fake = fakeBluetooth();
  const states = [];
  const link = createTrainerLink({ bluetooth: fake.bt, now: () => 0, onStatus: (s) => states.push(s.state) });
  fake.hold();
  const first = link.connect();
  await tick();
  fake.hold(false);
  fake.choose('Second');
  await link.connect();
  states.length = 0;
  fake.devices[0].refuse();
  await first;
  await tick(5);
  assert.deepEqual(states, []);
  assert.equal(link.info().state, 'connected');
  assert.equal(link.info().name, 'Second');
});

test('the 5-second best is exact across a change of watts', () => {
  let log = emptyLog();
  log = logRide(log, { watts: 0, speed: 0, dt: 0.5 });
  for (let i = 0; i < 10; i++) log = logRide(log, { watts: 400, speed: 10, dt: 0.5 });
  assert.equal(log.best.s5, 400);
});

test('a trainer that stops sending cadence lets the cadence pod fill in', async () => {
  let t = 0;
  const fake = fakeBluetooth({ 0x1818: [0x2a63], 0x1816: [0x2a5b] }, 'CP+CSC');
  const samples = [];
  const link = createTrainerLink({ bluetooth: fake.bt, now: () => t, onSample: (s) => samples.push(s) });
  await link.connect();
  // power with crank data (flags 0x20): 200 W, revs 10 at 1024
  fake.emit(0x2a63, bytes(0x20, 0x00, 0xc8, 0x00, 10, 0, 0x00, 0x04));
  fake.emit(0x2a63, bytes(0x20, 0x00, 0xc8, 0x00, 11, 0, 0x00, 0x08));
  const csc = (revs, time) => bytes(0x02, revs, 0, time & 0xff, time >> 8);
  fake.emit(0x2a5b, csc(5, 1024));
  fake.emit(0x2a5b, csc(6, 2048));
  assert.ok(!samples.some((s) => s.source === 'csc'), 'the trainer\'s own cadence wins while fresh');
  t = 10_000;
  fake.emit(0x2a5b, csc(7, 3072));
  assert.ok(samples.some((s) => s.source === 'csc' && s.cadence > 0), 'the pod fills in once the trainer\'s cadence is stale');
});

test('a strap without a heart-rate measurement is not shown as connected', async () => {
  const fake = fakeBluetooth({ 0x180d: [] }, 'Odd strap');
  const link = createTrainerLink({ bluetooth: fake.bt, now: () => 0 });
  const info = await link.connectHeartRate();
  assert.equal(info.heartRateName, '');
  assert.equal(info.features.heartRate, false);
});

test('a strap stays when only the trainer is let go (the simulator keeps its heart rate); an unnamed strap still shows', async () => {
  const fake = fakeBluetooth({ 0x1826: [0x2ad2, 0x2ad9], 0x180d: [0x2a37] }, 'Hub');
  const samples = [];
  const link = createTrainerLink({ bluetooth: fake.bt, now: () => 0, onSample: (s) => samples.push(s) });
  await link.connect();
  fake.choose('');
  await link.connectHeartRate();
  assert.equal(link.info().heartRateName, 'Heart rate strap');
  link.disconnectTrainer();
  assert.equal(link.info().state, 'idle');
  assert.equal(link.info().heartRateName, 'Heart rate strap');
  assert.equal(fake.devices[1].disconnected, 0);
  fake.devices[1].emit(0x2a37, bytes(0x00, 140));
  assert.equal(samples.at(-1).heartRate, 140);
  link.disconnect();
  assert.equal(link.info().heartRateName, '');
  assert.equal(fake.devices[1].disconnected, 1);
});

test('a strap chosen after Disconnect was pressed is dropped', async () => {
  const fake = fakeBluetooth({ 0x180d: [0x2a37] }, 'Strap');
  let pick;
  const bt = { requestDevice: () => new Promise((r) => { pick = () => r(fake.bt.requestDevice()); }) };
  const link = createTrainerLink({ bluetooth: bt, now: () => 0 });
  const asking = link.connectHeartRate();
  link.disconnect();
  pick();
  await asking;
  assert.equal(link.info().heartRateName, '');
  assert.equal(fake.devices[0].disconnected, 1);
});

test('a trainer rider\'s held drift starts with a small push and keeps its speed at full lock', async () => {
  // (owner, 2026-12-30: "When I drift in a race, I should just be able to drift and go". In the game a held drift at full
  //  lock lost 72 -> 24 mph, the race's deep-slip scrub; on the MacBook a 0.55 stick started no drift. Issue 861 E1-E3.)
  assert.deepEqual(driftSteer(0.02, 0), { steer: 0.02, side: 0 }, 'a twitch near the centre starts nothing');
  const start = driftSteer(raceStick(-0.2), 0); // (a fifth of the controller's stick, after the race's stick curve)
  assert.ok(start.steer < -0.5 && start.side === -1, 'a fifth of the stick, through raceStick, starts the drift (drift.mjs needs over 0.5)');
  assert.ok(Math.abs(driftSteer(1, 1).steer - 0.3) < 1e-9 && Math.abs(driftSteer(-1, -1).steer + 0.3) < 1e-9, 'full lock in holds 0.3');
  assert.equal(driftSteer(-1, 1).steer, -1, 'steering out still widens the line fully');
  assert.equal(driftSteer(0, 1).steer, 0, 'stick centred: the centred drift');
  const drift = await import('../race/drift.mjs');
  const { RACE_DRIFT } = await import('../../src/sim/race-driving.ts');
  const scrub = (slip) => RACE_DRIFT.deepScrub * Math.max(0, slip - RACE_DRIFT.centred);
  const deep = scrub(drift.driftHold(1).slip), held = scrub(drift.driftHold(driftSteer(1, 1).steer).slip);
  assert.ok(held < deep * 0.35, `scrub at full lock ${held.toFixed(2)} vs ${deep.toFixed(2)} m/s^2`);
  assert.ok(drift.driftHold(driftSteer(1, 1).steer).line > drift.driftHold(0).line, 'steering in still tightens the line');
});

test('the legs\' gentle brake: only well over the watts\' speed, and never hard', () => {
  // (MacBook test 2026-12-30: after 400 -> 120 W the car coasted 146 -> 84 mph over 8 s. Issue 861 E4.)
  assert.equal(easeBrake(0), 0);
  assert.equal(easeBrake(2), 0, 'a drift kick or a small overshoot is not braked');
  assert.ok(easeBrake(5) > 0.15 && easeBrake(5) < 0.3);
  assert.equal(easeBrake(60), 0.5, 'capped: a firm ease, not a stop');
});

test('a car held still under the effort setting (gear 0) never rides NaN miles (Hawk Hill "Back to the city")', () => {
  let v = 1.2, blocked = 13, log = emptyLog(); // (blocked: the bike stood still at the top before the handover)
  for (let k = 0; k < 120; k++) {
    let ridden;
    ({ bikeSpeed: v, blocked, ridden } = holdBack(stepSpeed(v, 250, 0, 1 / 60), 0, { gear: 0, dt: 1 / 60, blocked }));
    assert.ok(Number.isFinite(ridden), `ridden ${ridden} at tick ${k}`);
    log = logRide(log, { watts: 250, speed: ridden, grade: 0, dt: 1 / 60 });
  }
  assert.ok(Number.isFinite(log.meters));
});
