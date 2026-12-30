// Live multiplayer, the parts with no three.js and no DOM: the messages, where the room server is,
// another car between its messages, the connection, the account kept on this device, this player's
// part in a race, the names a player hid, the panel's list of drivers online and the invite link.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MP, cleanCar, cleanPose, cleanRoomCode, decode, encode, isOpenRoom, makeRoomCode, ordinal, packPose, raceTime, unpackPose } from './protocol.mjs';
import { streetModel, streetVehicles } from '../street-vehicles.mjs';
import { inviteUrl, multiplayerSetup } from './setup.mjs';
import { CAR_VIEW, tagScale } from './cars.js';
import { SMOOTH, createTrack } from './smooth.mjs';
import { createLink } from './link.mjs';
import { createIdentity } from './identity.mjs';
import { HZ, LIVE, createLiveRace, liveStandings, seenName } from './live-race.mjs';
import { onlineRows } from './ui.js';
import { HIDDEN_NAME, hideDriver, useHiddenStorage } from '../online-safety/hidden.mjs';

// (the hidden list in this page's memory only: each test that hides someone starts with nobody hidden)
const nobodyHidden = () => useHiddenStorage(null);
nobodyHidden();

test('peer joins and car changes preserve EVs outside the ordinary traffic cycle', () => {
  for (const id of ['bay-fastback', 'bay-crossover']) {
    assert.ok(!streetVehicles.some(model => model.id === id));
    for (const t of ['hello', 'me']) {
      const message = decode(encode({ t, car: id }));
      assert.equal(streetModel(cleanCar(message.car))?.id, id);
    }
  }
  for (const model of streetVehicles) assert.equal(streetModel(model.id), model);
  for (const id of ['taxi', 'taxi-sedan', 'riptide-spider', 'unknown']) assert.equal(streetModel(id), undefined);
});

test('a pose survives the wire to the centimetre, and nonsense is not a pose', () => {
  const car = { x: 123.4567, y: 2.345, z: -987.654, heading: 1.23456, speed: 12.345, lateral: -0.51, pitch: 0.0123, roll: -0.2 };
  const back = unpackPose(decode(encode({ t: 'p', s: packPose(car, 0.333) })).s);
  assert.deepEqual(back, { x: 123.46, y: 2.35, z: -987.65, heading: 1.235, speed: 12.3, lateral: -0.5, pitch: 0.012, roll: -0.2, steer: 0.33 });
  assert.equal(cleanPose([1, 2, 3]), null);
  assert.equal(cleanPose([1, 2, 3, 4, 5, 6, 7, 8, NaN]), null);
  assert.equal(cleanPose([1e6, 2, 3, 4, 5, 6, 7, 8, 9]), null);
  assert.equal(cleanPose('x'), null);
  assert.equal(decode('{"no":"type"}'), null);
  assert.equal(decode('x'.repeat(MP.maxBytes + 1)), null);
  assert.equal(decode('[1]'), null);
});

test('room codes: typed loosely, read strictly; made codes are never an open room\'s', () => {
  assert.equal(cleanRoomCode(' qu-ake '), 'QUAKE');
  assert.equal(cleanRoomCode('ab'), null);
  assert.equal(cleanRoomCode(null), null);
  assert.ok(isOpenRoom('OPEN3') && !isOpenRoom('OPENX') && !isOpenRoom('QUAKE'));
  let k = 0;
  const code = makeRoomCode(() => (k++ % 31) / 31);
  assert.match(code, /^[A-Z2-9]{5}$/);
  assert.equal(raceTime(62_456), '1:02.46');
  assert.deepEqual([1, 2, 3, 4, 11, 22].map(ordinal), ['1st', '2nd', '3rd', '4th', '11th', '22nd']);
});

test('where the room server is: a hosted page by its meta tag, this machine only when asked', () => {
  const hosted = { hostname: 'dev.example', origin: 'https://dev.example' }, local = { hostname: '127.0.0.1', origin: 'http://127.0.0.1:5173' };
  assert.deepEqual(multiplayerSetup('', null, hosted), { on: false, base: null, room: null });
  assert.deepEqual(multiplayerSetup('', '', hosted), { on: false, base: null, room: null });
  assert.deepEqual(multiplayerSetup('?room=quake', 'same-origin', hosted), { on: true, base: 'https://dev.example', room: 'QUAKE', local: false });
  assert.deepEqual(multiplayerSetup('', 'https://rooms.example/x', hosted), { on: true, base: 'https://rooms.example', room: null, local: false });
  assert.equal(multiplayerSetup('', 'http://rooms.example', hosted).on, false);
  assert.equal(multiplayerSetup('?mp=0', 'same-origin', hosted).on, false);
  // (a shared link cannot point a hosted page at someone else's server)
  assert.equal(multiplayerSetup('?mpUrl=https://evil.example', 'same-origin', hosted).base, 'https://dev.example');
  assert.equal(multiplayerSetup('', 'same-origin', local).on, false);
  assert.deepEqual(multiplayerSetup('?mp=1', null, local), { on: true, base: 'http://127.0.0.1:8790', room: null, local: true });
  assert.equal(multiplayerSetup('?mp=1&mpUrl=http://127.0.0.1:9000', null, local).base, 'http://127.0.0.1:9000');
  assert.equal(multiplayerSetup('?mp=1&mpUrl=https://rooms.example', null, local).base, 'http://127.0.0.1:8790');
});

test('another car is drawn between its messages, a moment in the past, whatever the two clocks say', () => {
  const track = createTrack();
  const pose = (x, heading = Math.PI / 2) => ({ x, y: 0, z: 0, heading, speed: 15, lateral: 0, pitch: 0, roll: 0, steer: 0 });
  assert.equal(track.sample(0), null);
  // (the sender's clock is 1,000,000 ms off this one; messages take 40 ms, one takes 90)
  const skew = 1_000_000, late = [40, 40, 90, 40, 40];
  for (let i = 0; i < 5; i++) track.push(skew + i * 66, pose(i), 0, i * 66 + late[i]);
  // at local 264 + 40 = 304: drawn at sender time 4*66 - 140 = 124 -> between place 1 (66) and 2 (132)
  const at = track.sample(304);
  assert.ok(Math.abs(at.x - (1 + (124 - 66) / 66)) < 1e-9);
  assert.equal(at.stale, false);
  // past the newest place the car runs on along its heading (east), slowing, then stands
  const ran = (ms) => SMOOTH.runOnFadeMs * (1 - Math.exp(-ms / SMOOTH.runOnFadeMs)) / 1000;
  const on = track.sample(304 + SMOOTH.delayMs + 100);
  assert.ok(Math.abs(on.x - (4 + 15 * ran(100))) < 1e-6 && on.speed === 15);
  const stood = track.sample(304 + 5000);
  assert.ok(Math.abs(stood.x - (4 + 15 * ran(SMOOTH.runOnMs))) < 1e-6 && stood.speed === 0 && stood.stale);
});

test('a heading turns the short way round, a reset is a jump, and the room\'s first word stands still', () => {
  const pose = (x, heading) => ({ x, y: 0, z: 0, heading, speed: 0, lateral: 0, pitch: 0, roll: 0, steer: 0 });
  const track = createTrack();
  track.push(0, pose(50, 1), 2, 10);
  assert.deepEqual([track.sample(5000).x, track.sample(5000).stale, track.sample(5000).f], [50, true, 2]);
  track.push(1000, pose(0, Math.PI - 0.1), 0, 1000);
  track.push(1100, pose(1, -Math.PI + 0.1), 0, 1100);
  const mid = track.sample(1050 + SMOOTH.delayMs);
  assert.ok(Math.abs(Math.abs(mid.heading) - Math.PI) < 1e-9);
  track.push(1200, pose(500, 0), 0, 1200);
  assert.equal(track.sample(1150 + SMOOTH.delayMs).x, 500);
});

test('a car with one stamped place, drawn at a moment before it, stands there (no throw)', () => {
  // (2026-12-05: with one place and the drawn moment before it, sample() read snaps[-1] and threw a TypeError,
  // which stopped the whole game with "could not draw the street" when another driver joined the lobby)
  const pose = (x) => ({ x, y: 0, z: 0, heading: 0, speed: 10, lateral: 0, pitch: 0, roll: 0, steer: 0 });
  const track = createTrack();
  track.push(5000, pose(7), 1, 100);
  const at = track.sample(100);
  assert.equal(at.x, 7);
  assert.equal(at.f, 1);
  // a second place, then a moment before both: the first place
  track.push(5066, pose(8), 1, 166);
  assert.equal(track.sample(100).x, 7);
});

function fakeSockets() {
  const made = [];
  class Socket {
    constructor(url) { this.url = url; this.sent = []; made.push(this); }
    send(text) { this.sent.push(JSON.parse(text)); }
    close(code) { this.closedWith = code; }
    open() { this.onopen?.(); }
    say(m) { this.onmessage?.({ data: JSON.stringify(m) }); }
    drop(code = 1006) { this.onclose?.({ code, reason: '' }); }
  }
  return { Socket, made };
}

test('the connection says hello, keeps the room\'s clock, and comes back after a drop but not after "full"', () => {
  const { Socket, made } = fakeSockets();
  let t = 1000;
  const timers = [], statuses = [], welcomes = [];
  const link = createLink({ url: 'ws://x/mp/room/QUAKE', hello: () => ({ session: 'tok', car: 'taxi' }), WebSocketImpl: Socket, now: () => t,
    setTimer: (fn, ms) => { timers.push({ fn, ms }); return timers.length; }, clearTimer() {}, setRepeat: () => 0, clearRepeat() {},
    on: { status: (s, d) => statuses.push([s, d?.final ?? null]), welcome: (m) => welcomes.push(m) } });
  made[0].open();
  assert.deepEqual(made[0].sent[0], { t: 'hello', v: 1, session: 'tok', car: 'taxi' });
  assert.equal(link.send({ t: 'honk' }), false);
  made[0].say({ t: 'welcome', you: 0, now: 501_000 });
  assert.equal(link.status, 'open');
  assert.equal(link.serverNow(), 501_000);
  // the ping sent at 1000 comes back at 1080: the room's clock read 500,050 at the half-way point
  t = 1080;
  made[0].say({ t: 'pong', c: 1000, now: 500_050 });
  assert.equal(link.serverNow(), 1080 + (500_050 - 1040));
  assert.equal(link.rtt, 80);
  assert.equal(link.send({ t: 'honk' }), true);
  made[0].drop();
  assert.deepEqual(statuses.at(-1), ['closed', false]);
  assert.equal(timers.at(-1).ms, 500);
  timers.at(-1).fn();
  made[1].open();
  made[1].say({ t: 'err', code: 'full', message: 'That room is full.' });
  made[1].drop(4003);
  assert.deepEqual(statuses.at(-1), ['closed', true]);
  assert.equal(made.length, 2);
  assert.equal(welcomes.length, 1);
});

test('an account closed for abuse hears why once and the connection does not come back (close code 4005)', () => {
  const { Socket, made } = fakeSockets();
  const timers = [], statuses = [];
  createLink({ url: 'ws://x/mp/room/OPEN1', hello: () => ({ session: 'tok', car: 'taxi' }), WebSocketImpl: Socket,
    setTimer: (fn, ms) => { timers.push({ fn, ms }); return timers.length; }, clearTimer() {}, setRepeat: () => 0, clearRepeat() {},
    on: { status: (s, d) => statuses.push([s, d]) } });
  made[0].open();
  made[0].say({ t: 'err', code: 'banned', message: 'This account can no longer play online.' });
  made[0].drop(4005);
  const [status, detail] = statuses.at(-1);
  assert.deepEqual([status, detail.code, detail.final, detail.error.message], ['closed', 4005, true, 'This account can no longer play online.']);
  assert.equal(timers.length, 0, 'no try again');
  assert.equal(made.length, 1);
  assert.equal(statuses.filter(([s]) => s === 'closed').length, 1);
});

test('the account on this device: made once, kept, renamed, and turned into a Google account', async () => {
  const calls = [];
  const kept = new Map();
  const storage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) };
  const answers = [
    { token: 't1', guest: { id: 'g', secret: 's' }, account: { id: 'a', name: 'FogRunner-0001', signedIn: false, stats: {} } },
    { token: 't2', account: { id: 'a', name: 'FogRunner-0001', signedIn: false, stats: {} } },
    { account: { id: 'a', name: 'Karl', signedIn: false, stats: {} } },
    { token: 't3', account: { id: 'a', name: 'Karl', signedIn: true, stats: {} } },
    { token: 't4', guest: { id: 'g2', secret: 's2' }, account: { id: 'b', name: 'FogRunner-0002', signedIn: false, stats: {} } },
  ];
  const fetch = async (url, init) => { calls.push({ url, method: init.method, body: init.body ? JSON.parse(init.body) : null, auth: init.headers.authorization ?? null }); return { ok: true, status: 200, json: async () => answers[calls.length - 1] }; };
  const id = createIdentity({ base: 'https://rooms.example', storage, fetch });
  assert.equal(id.account, null);
  assert.equal((await id.start()).account.name, 'FogRunner-0001');
  assert.deepEqual(calls[0].body, {});
  const again = createIdentity({ base: 'https://rooms.example', storage, fetch });
  assert.equal(again.account.id, 'a');
  await again.start();
  assert.deepEqual(calls[1].body, { token: 't1', guest: { id: 'g', secret: 's' } });
  assert.equal((await again.rename('Karl')).account.name, 'Karl');
  assert.deepEqual([calls[2].method, calls[2].auth], ['PATCH', 'Bearer t2']);
  assert.equal((await again.google('google-credential')).account.signedIn, true);
  assert.equal(calls[3].body.google, 'google-credential');
  // (a Google account is not opened by the guest key any more: the device forgets it)
  assert.equal(JSON.parse(kept.get('fogcity.mp.v1')).guest, undefined);
  // (entering another room asks the server nothing: each sign-in counts against the player's address)
  const asked = calls.length;
  assert.equal((await again.start()).account.name, again.account.name);
  assert.equal(calls.length, asked);
  again.signOut();
  await again.start();
  assert.equal(calls.length, asked + 1, 'signed out: this device needs a new guest');
  const down = createIdentity({ base: 'https://rooms.example', storage: null, fetch: async () => { throw Error('offline'); } });
  assert.deepEqual(await down.start(), { offline: true });
});

test('a report of a driver online outside the room goes to /mp/report with the kept session, and each answer reads plainly', async () => {
  const kept = new Map([['fogcity.mp.v1', JSON.stringify({ token: 'tok-1', account: { id: 'a', name: 'Me-0001', signedIn: false, stats: {} } })]]);
  const storage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) };
  const calls = [];
  let answer = { status: 200, body: { reported: true } };
  const fetch = async (url, init) => {
    calls.push({ url, method: init.method, auth: init.headers.authorization ?? null, type: init.headers['content-type'] ?? null, body: JSON.parse(init.body) });
    if (answer === 'down') throw Error('offline');
    return { ok: answer.status < 300, status: answer.status, json: async () => answer.body };
  };
  const id = createIdentity({ base: 'https://rooms.example', storage, fetch });
  const ana = { pid: 'pid-ana', name: 'Ana', why: 'name' };
  assert.deepEqual(await id.report(ana), { ok: true });
  assert.deepEqual(calls[0], { url: 'https://rooms.example/mp/report', method: 'POST', auth: 'Bearer tok-1', type: 'application/json',
    body: { pid: 'pid-ana', name: 'Ana', why: 'name', where: 'map' } });
  for (const [status, body] of [
    [401, { error: 'auth', message: 'Sign in again.' }],
    [404, { error: 'unknown', message: 'No such driver.' }],
    [429, { error: 'rate', message: 'You have sent many reports. Try again later.' }],
  ]) {
    answer = { status, body };
    assert.deepEqual(await id.report(ana), { ok: false, message: body.message }, String(status));
  }
  answer = { status: 503, body: { error: 'server', message: 'Server error.' } };
  assert.deepEqual(await id.report(ana), { offline: true });
  answer = 'down';
  assert.deepEqual(await id.report(ana), { offline: true });
  assert.equal(calls.length, 6);
});

/** A straight course east along z = 0: the line at 100 m, the finish at 1,100 m, one gate at 500 m. */
function straightCourse() {
  const route = {
    at: (s, offset = 0) => ({ x: s, z: offset, heading: Math.PI / 2 }),
    lane: () => 0,
    street: () => ({ width: 14, oneway: false }),
    nearest: (x, z) => ({ s: x, dist: Math.abs(z) }),
  };
  return { id: 'straight', route, start: 100, finish: 1100, gates: [500], closed: false };
}

function raceSetup() {
  const sent = [], placed = [];
  let now = 0, released = 0, built = false;
  const course = straightCourse();
  const live = createLiveRace({ courseOf: (id) => (id === 'straight' ? course : null), send: (m) => { sent.push(m); return true; }, serverNow: () => now,
    place: (pose, c) => { placed.push({ pose, c }); return true; }, release: () => { released++; }, ready: () => built });
  live.setMe(2);
  return { live, sent, placed, course, setNow: (t) => { now = t; }, setBuilt: (b) => { built = b; }, released: () => released };
}

test('a race from this player\'s seat: put on the grid, held to the green light, counted to the line', () => {
  const { live, sent, placed, setNow, setBuilt, released } = raceSetup();
  live.onRace({ phase: 'gather', id: 1, course: 'straight', in: [0], out: [] });
  assert.equal(live.held(), false);
  live.onRace({ phase: 'grid', id: 1, course: 'straight', entrants: [0, 2], grid: { 0: 0, 2: 1 }, ready: [] });
  // (slot 1: the front row's right, 4 m behind the line)
  assert.deepEqual(placed[0].pose, { x: 96, z: 1.8, heading: Math.PI / 2, y: 0 });
  assert.ok(live.held() && live.racing());
  let car = { x: 96, z: 1.8, heading: Math.PI / 2, speed: 0 };
  for (let i = 0; i < LIVE.settle + 5; i++) live.tick(car);
  assert.equal(sent.length, 0); // (the streets are not built yet)
  setBuilt(true);
  live.tick(car);
  assert.deepEqual(sent, [{ t: 'race', a: 'ready' }]);
  live.onRace({ phase: 'countdown', id: 1, course: 'straight', entrants: [0, 2], grid: { 0: 0, 2: 1 }, goAt: 5000, done: [] });
  setNow(2000);
  live.tick(car);
  assert.ok(live.held());
  assert.equal(live.countdown(), 3);
  assert.deepEqual(live.reset(), placed[0].pose);
  setNow(5000);
  live.tick(car);
  assert.equal(live.held(), false);
  // 20 m/s east: over the line 1,004 m on, at 50.2 s
  let ticks = 1;
  while (!sent.some((m) => m.a === 'finish') && ticks < 5000) { car = { ...car, x: car.x + 20 / HZ, speed: 20 }; live.tick(car); ticks++; }
  const finish = sent.find((m) => m.a === 'finish');
  assert.ok(Math.abs(finish.ms - 50_200) <= 40, String(finish.ms));
  assert.equal(live.racing(), false);
  assert.equal(live.clock(), finish.ms / 1000);
  assert.equal(released(), 0);
  live.onRace({ phase: 'result', id: 1, course: 'straight', rows: [] });
  assert.equal(released(), 1);
});

test('a race this player is not in changes nothing; a dropped connection or an unknown course lets the car go', () => {
  const { live, sent, placed, released } = raceSetup();
  live.onRace({ phase: 'grid', id: 1, course: 'straight', entrants: [0, 1], grid: { 0: 0, 1: 1 }, ready: [] });
  assert.equal(placed.length, 0);
  assert.equal(live.held(), false);
  assert.equal(live.reset(), undefined);
  live.onRace({ phase: 'grid', id: 2, course: 'nowhere', entrants: [2], grid: { 2: 0 }, ready: [] });
  assert.deepEqual(sent, [{ t: 'race', a: 'quit' }]);
  live.onRace({ phase: 'grid', id: 3, course: 'straight', entrants: [2], grid: { 2: 0 }, ready: [] });
  assert.ok(live.held());
  live.drop();
  assert.equal(live.held(), false);
  assert.equal(released(), 1);
});

test('R in a race puts the car back on the course behind its last counted metre, rolling', () => {
  const { live, setNow } = raceSetup();
  live.onRace({ phase: 'grid', id: 1, course: 'straight', entrants: [2], grid: { 2: 0 }, ready: [] });
  live.onRace({ phase: 'racing', id: 1, course: 'straight', entrants: [2], grid: { 2: 0 }, goAt: 0, done: [] });
  setNow(10);
  let car = { x: 96, z: -1.8, heading: Math.PI / 2, speed: 30 };
  for (let i = 0; i < 120; i++) { car = { ...car, x: car.x + 0.5 }; live.tick(car); }
  // (off into a side street: the metres stop counting)
  for (let i = 0; i < 60; i++) { car = { ...car, z: car.z - 2 }; live.tick(car); }
  const p = live.reset();
  assert.ok(Math.abs(p.x - (156 - 15)) < 1 && p.z === 0 && p.speed >= 12, JSON.stringify(p));
  assert.equal(live.metre(), 156);
});

test('standings: the cars over the line by time, then the rest by metre', () => {
  const rows = liveStandings([{ i: 0, name: 'Ana', metre: 900 }, { i: 1, name: 'Ben', metre: 1200 }, { i: 2, name: 'Cy', metre: 1500 }, { i: 3, name: 'Di', metre: null }], [{ i: 0, name: 'Ana', ms: 61_000 }]);
  assert.deepEqual(rows.map((r) => [r.place, r.name]), [[1, 'Ana'], [2, 'Cy'], [3, 'Ben'], [4, 'Di']]);
});

test('a driver the player hid has no name once over the line or on the result, still in the room or gone from it', (t) => {
  nobodyHidden();
  t.after(nobodyHidden);
  hideDriver({ pid: 'pid-ana', name: 'Ana' });
  // (slot 0: Ana in the room under a new name, known by her pid; slot 3: a driver who left the room, known by the name the room sent)
  const players = new Map([[0, { name: 'Ana-Again', pid: 'pid-ana' }], [1, { name: 'Ben', pid: 'pid-ben' }], [2, { name: 'Me', pid: 'pid-me' }]]);
  const rows = liveStandings([{ i: 1, name: 'Ben', metre: 900 }, { i: 2, name: 'Me', metre: 800 }], [{ i: 0, name: 'Ana-Again', ms: 61_000 }, { i: 3, name: 'ana', ms: 62_000 }], players);
  assert.deepEqual(rows.map((r) => [r.place, r.name]), [[1, HIDDEN_NAME], [2, HIDDEN_NAME], [3, 'Ben'], [4, 'Me']]);
  // (the result card's rows go through the same rule)
  assert.deepEqual([[0, 'Ana-Again'], [1, 'Ben'], [3, 'Ana'], [5, 'Cy']].map(([slot, name]) => seenName(players, slot, name)), [HIDDEN_NAME, 'Ben', HIDDEN_NAME, 'Cy']);
});

test('a time stays with the driver who set it when they leave and the next driver in takes their slot', (t) => {
  nobodyHidden();
  t.after(nobodyHidden);
  // (Zed finished in slot 0 and left; Yolanda came in and got slot 0)
  const players = new Map([[0, { name: 'Yolanda', pid: 'pid-yol' }], [1, { name: 'Me', pid: 'pid-me' }]]);
  const done = [{ i: 0, name: 'Zed', ms: 61_000, pid: 'pid-zed' }];
  assert.deepEqual(liveStandings([{ i: 1, name: 'Me', metre: 800 }], done, players).map((r) => r.name), ['Zed', 'Me']);
  assert.equal(seenName(players, 0, 'Zed'), 'Zed', 'also from a room server that sends no pid');
  // (and a hidden driver stays hidden by the row's pid, whoever sits in the slot)
  hideDriver({ pid: 'pid-zed', name: 'Zed-Before' });
  assert.deepEqual(liveStandings([{ i: 1, name: 'Me', metre: 800 }], done, players).map((r) => r.name), [HIDDEN_NAME, 'Me']);
  assert.equal(seenName(players, 0, 'Yolanda'), 'Yolanda');
});

test('a full lobby\'s welcome is read by the game, though the server still refuses a long message from a player', async () => {
  const { MP: mp, decode: dec, encode: enc } = await import('./protocol.mjs');
  const players = Array.from({ length: mp.lobbyPlayers }, (_, i) => ({ i, name: 'Driver-Name-' + String(i).padStart(4, '0'), car: 'riptide-spider', member: true }));
  const text = enc({ t: 'welcome', v: mp.version, you: 23, code: 'OPEN1', open: true, players, race: { phase: 'idle' }, now: Date.now() });
  assert.ok(text.length > mp.maxBytes, 'longer than a player may send');
  assert.equal(dec(text), null);
  assert.equal(dec(text, mp.receiveBytes).players.length, mp.lobbyPlayers);
});

test('the panel lists the drivers online outside the room who have an account, by name: as many as the maps show, and how many more', () => {
  const ana = { id: 2, name: 'Ana', pid: 'pid-ana' }, bo = { id: 4, name: 'Bo', pid: 'pid-bo' }, cy = { id: 1, name: 'Cy', pid: 'pid-cy' };
  const list = [cy, ana, { id: 3, name: 'Visitor-0042', pid: null }, bo];
  // (Bo is in the room, and so is this player: the room's list has their Hide and Report)
  const room = { players: new Map([[0, { name: 'Me', pid: 'pid-me' }], [1, { name: 'Bo', pid: 'pid-bo' }], [2, { name: 'Guest', pid: null }]]) };
  assert.deepEqual(onlineRows(list, room), { rows: [ana, cy], more: 0 });
  assert.deepEqual(onlineRows(list, null).rows.map((d) => d.name), ['Ana', 'Bo', 'Cy']);
  assert.deepEqual(onlineRows([], null), { rows: [], more: 0 });
  const many = Array.from({ length: 60 }, (_, k) => ({ id: k, name: 'Driver-' + String(59 - k).padStart(2, '0'), pid: 'pid-' + k }));
  assert.deepEqual([onlineRows(many, null).rows.length, onlineRows(many, null).more], [60, 0], 'every driver the maps can show (ONLINE.max) has a row');
  const cut = onlineRows(many, null, 50);
  assert.deepEqual([cut.rows.length, cut.more, cut.rows[0].name, cut.rows.at(-1).name], [50, 10, 'Driver-00', 'Driver-49']);
});

test('an invite made inside the apps opens the game\'s site; on the web it is this page with the room alone', () => {
  assert.equal(inviteUrl('fogcity-game://local/?analytics=off', 'QUAKE', { app: true }), 'https://fogcity.fun/?room=QUAKE');
  assert.equal(inviteUrl('https://fogcity.fun/?quality=low&room=OLD1', 'QUAKE'), 'https://fogcity.fun/?room=QUAKE');
  assert.equal(inviteUrl('http://127.0.0.1:5173/waterfront/?mp=1&mpUrl=http://127.0.0.1:9000', 'QUAKE', { local: true }), 'http://127.0.0.1:5173/waterfront/?mp=1&room=QUAKE');
});

test('the name above another player\'s car shows beside it too, never larger on the screen than at seven meters, and stays readable far away', () => {
  // (two players who start at the same place: 3.8 m from car to car, 5.5 m from the camera)
  assert.ok(CAR_VIEW.tagFrom < 3.8);
  const onScreen = (d) => tagScale(d) / d;
  for (let d = CAR_VIEW.tagFrom; d < CAR_VIEW.tagTo; d += .5) assert.ok(onScreen(d) <= onScreen(CAR_VIEW.tagNear) + 1e-9, `${d} m`);
  assert.deepEqual([7, 20, 30].map(tagScale), [1, 1, 1]);
  assert.ok(onScreen(200) > .03);
  // (a player across the city still has a readable tag: owner, 2026-12-29 "be able to see other players")
  assert.ok(CAR_VIEW.tagTo >= 5000);
  assert.ok(onScreen(3000) > .03);
});

test('a lobby track draws nearer the present once its sender speeds up, without a jump', () => {
  // 6 a second at 40 m/s (about 90 mph), then 15 a second: the delay falls from 380 ms toward two gaps and a margin.
  const track = createTrack({ delayMs: 380, minDelayMs: SMOOTH.delayMs });
  const pose = (t) => ({ x: 0.04 * t, y: 0, z: 0, heading: 0, speed: 40, lateral: 0, pitch: 0, roll: 0, steer: 0 });
  let t = 1000;
  for (; t < 4000; t += 1000 / 6) track.push(t, pose(t), 0, t + 50);
  track.sample(t + 50);
  assert.equal(track.delayMs, 380);
  let last = null, biggest = 0;
  for (let now = t; now < t + 4000; now += 1000 / 60) {
    if (Math.round(now) % 67 < 17) track.push(now, pose(now), 0, now + 50);
    const at = track.sample(now + 50);
    if (last !== null) biggest = Math.max(biggest, Math.abs(at.x - last));
    last = at.x;
  }
  const want = 2 * 1000 / 15 + SMOOTH.marginMs;
  assert.ok(track.delayMs < want + 15, `delay ${track.delayMs} ms`);
  assert.ok(biggest < 40 * 1.3 / 60 + 0.2, `largest step ${biggest} m in one frame`); // never more than a frame's drive and a little
});

test('a track without a floor keeps its fixed delay', () => {
  const track = createTrack();
  for (let t = 1000; t < 2000; t += 67) track.push(t, { x: t, y: 0, z: 0, heading: 0, speed: 0, lateral: 0, pitch: 0, roll: 0, steer: 0 }, 0, t);
  track.sample(2000);
  assert.equal(track.delayMs, SMOOTH.delayMs);
});

test('a near driver sending 30 a second is drawn about 107 ms in the past, not 140 or 380', () => {
  const track = createTrack({ delayMs: 380, minDelayMs: SMOOTH.nearDelayMs });
  const pose = (t) => ({ x: 0.076 * t, y: 0, z: 0, heading: 0, speed: 76, lateral: 0, pitch: 0, roll: 0, steer: 0 });
  for (let t = 1000; t < 6000; t += 1000 / 30) { track.push(t, pose(t), 0, t + 40); track.sample(t + 40); }
  assert.ok(Math.abs(track.delayMs - (2 * 1000 / 30 + SMOOTH.marginMs)) < 2, `delay ${track.delayMs} ms`);
});

test('a near driver whose page stalls is drawn slowing and catching up: never ahead of where it is, never stepping back', () => {
  // The other page as the game runs it: frames at 60 Hz, a 60 Hz fixed step, each frame's time cut to 0.16 s, the sim
  // clock stamped on each place (set to the wall past 250 ms), 30 places a second, at 67 m/s (150 mph) east. Its main
  // thread stops for 300 ms twice and 200 ms once, as a busy Mac's does (MacBook test, issue 832: the car stepped back).
  const track = createTrack({ delayMs: SMOOTH.delayMs, minDelayMs: SMOOTH.nearDelayMs });
  const DT = 1000 / 60, v = 67, net = 30, stalls = [[3000, 300], [4200, 200], [6000, 300]];
  const truth = [], inbox = [];
  let x = 0, sim = 0, acc = 0, ticks = 0, last = 0;
  for (let w = 0; w < 12_000; w += DT) {
    const s = stalls.find(([at]) => w >= at && w - DT < at);
    if (s) w += s[1];
    acc += Math.min(w - last, 160); last = w;
    while (acc >= DT) {
      acc -= DT; ticks++; sim += DT; x += v * DT / 1000;
      if (ticks % 2 === 0) { if (Math.abs(w - sim) > 250) sim = w; inbox.push({ at: w + net, c: Math.round(sim), x }); }
    }
    truth.push([w, x]);
  }
  const at = (w) => { let i = 0; while (i + 1 < truth.length && truth[i + 1][0] <= w) i++; return truth[i][1]; };
  let prev = null, ahead = 0, back = 0, behind = 0;
  for (let now = 5; now < 12_000; now += DT) {
    while (inbox.length && inbox[0].at <= now) { const m = inbox.shift(); track.push(m.c, { x: m.x, y: 0, z: 0, heading: Math.PI / 2, speed: v, lateral: 0, pitch: 0, roll: 0, steer: 0 }, 0, m.at); }
    const p = track.sample(now);
    if (!p || now < 1000) continue;
    ahead = Math.max(ahead, p.x - at(now));
    if (prev !== null) back = Math.max(back, prev - p.x);
    prev = p.x;
    if (now > 11_000) behind = Math.max(behind, at(now) - p.x);
  }
  assert.ok(back < 0.01, `stepped back ${back.toFixed(2)} m`);
  // (the first stall cannot be seen coming: the car runs on, slowing, at most its speed times runOnFadeMs; the later ones are met by a longer delay)
  assert.ok(ahead < v * SMOOTH.runOnFadeMs / 1000, `drawn ${ahead.toFixed(1)} m ahead of where it was`);
  // (back to two near gaps, the margin and the network's 30 ms behind, give or take a frame's drive)
  const settled = (2 * 1000 / 30 + SMOOTH.marginMs + net) * v / 1000 + v * DT / 1000;
  assert.ok(behind < settled, `still ${behind.toFixed(1)} m behind 5 s after the last stall, against ${settled.toFixed(1)}`);
});
