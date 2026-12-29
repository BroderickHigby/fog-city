// The room: who is in it, what it passes on, and the race from "who is in?" to the result.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRoom } from '../room.mjs';
import { MP, RACE, encode } from '../../../waterfront/multiplayer/protocol.mjs';
import { createLink } from '../../../waterfront/multiplayer/link.mjs';
import { seatConnection } from '../seat.mjs';

function setup(code = 'TEST2') {
  let t = 1_000_000;
  const results = [], counts = [];
  const room = createRoom({ code, now: () => t, onChange: (n) => counts.push(n), onResult: (r) => results.push(r) });
  const conn = () => { const c = { got: [], closed: null, send(text) { c.got.push(JSON.parse(text)); }, close(code, reason) { c.closed = { code, reason }; } }; return c; };
  const all = [];
  const join = (name, more = {}) => { const c = conn(); const p = room.join(c, { name, account: 'acct-' + name, signedIn: false, car: 'taxi', ...more }); const who = { c, p, last: (type) => c.got.filter((m) => m.t === type).at(-1) }; all.push(who); return who; };
  const say = (who, message) => room.message(who.p, encode(message));
  /** Time passes; every driver still connected keeps pinging (pass `quiet` to let them go silent). */
  function advance(ms, quiet = false) {
    for (let left = ms; left > 0; left -= 5000) {
      t += Math.min(5000, left);
      if (!quiet) for (const who of all) if (who.p && !who.c.closed) say(who, { t: 'ping', c: 0 });
      room.tick();
    }
  }
  const pose = (x = 0, z = 0) => [x, 0, z, 0, 10, 0, 0, 0, 0];
  return { room, join, say, pose, results, counts, advance, now: () => t };
}

test('a newcomer is welcomed with everyone in the room, and the others are told', () => {
  const { join, say, pose } = setup();
  const a = join('Ana');
  say(a, { t: 'p', c: 5, s: pose(10, 20), f: 1 });
  const b = join('Ben');
  const welcome = b.last('welcome');
  assert.equal(welcome.you, 1);
  assert.deepEqual(welcome.players.map((p) => p.name), ['Ana', 'Ben']);
  assert.equal(welcome.race.phase, 'idle');
  assert.deepEqual(a.last('join').p, { i: 1, name: 'Ben', car: 'taxi', member: false });
  // (Ana's car is there for Ben at once)
  assert.deepEqual(b.last('p').s, pose(10, 20));
});

test('a pose goes to everyone else, with the sender\'s slot, and never back to the sender', () => {
  const { join, say, pose } = setup();
  const a = join('Ana'), b = join('Ben'), c = join('Cy');
  say(b, { t: 'p', c: 77, s: pose(3, 4), f: 2 });
  for (const other of [a, c]) assert.deepEqual(other.last('p'), { t: 'p', i: 1, c: 77, s: pose(3, 4), f: 2 });
  assert.equal(b.last('p'), undefined);
  // (not a pose: dropped, nothing passed on)
  const before = a.c.got.length;
  say(b, { t: 'p', c: 78, s: [1, 2, 'x'], f: 0 });
  say(b, { t: 'p', c: 79, s: [1e9, 0, 0, 0, 0, 0, 0, 0, 0], f: 0 });
  assert.equal(a.c.got.length, before);
});

test('two drivers with one name: the second gets a number', () => {
  const { join } = setup();
  join('FogRunner-1');
  assert.equal(join('fogrunner_1').p.name, 'fogrunner_1-2');
});

test('the ninth driver is told the room is full', () => {
  const { join, room } = setup();
  for (let i = 0; i < MP.maxPlayers; i++) join('Driver' + i);
  const late = join('Late');
  assert.equal(late.p, null);
  assert.equal(late.last('err').code, 'full');
  assert.equal(late.c.closed.code, 4003);
  assert.equal(room.count, MP.maxPlayers);
});

test('a driver who goes quiet is dropped, and one who floods is closed', () => {
  const { join, say, advance, room } = setup();
  const a = join('Ana'), b = join('Ben');
  advance(MP.idleMs - 1000, true);
  say(a, { t: 'ping', c: 1 });
  advance(2000, true);
  assert.equal(room.count, 1);
  assert.equal(b.c.closed.code, 4000);
  assert.equal(a.last('leave').i, 1);
  for (let i = 0; i < MP.burst + 5; i++) say(a, { t: 'ping', c: i });
  assert.equal(a.c.closed.code, 4008);
  assert.equal(room.count, 0);
});

test('a line that is dead for 20 seconds: what piled up on it does not throw the driver out', async () => {
  // (the game's own end of the connection and the room, with a line between them that can hold everything back)
  let t = 1_000_000, dead = false, page = null, ping = null;
  const room = createRoom({ code: 'TEST2', now: () => t }), held = [], heard = [], closed = [];
  const carry = (f) => { if (dead) held.push(f); else f(); };
  const ben = room.join({ send: (text) => heard.push(JSON.parse(text)), close() {} }, { name: 'Ben', account: 'b', car: 'taxi' });
  const conn = { send: (text) => carry(() => page.onmessage({ data: text })), close: (code) => closed.push(code) };
  const seat = seatConnection({ room, conn, verify: async () => ({ name: 'Ana', account: 'a' }), setTimer() {}, clearTimer() {} });
  class Socket {
    constructor() { page = this; }
    send(text) { carry(() => seat.message(text)); }
  }
  const link = createLink({ url: 'ws://x/mp/room/TEST2', hello: () => ({}), WebSocketImpl: Socket, now: () => t, setTimer() {}, clearTimer() {}, clearRepeat() {}, setRepeat: (f) => { ping = f; }, on: {} });
  page.onopen();
  await new Promise((r) => setImmediate(r));
  /** Ana drives for so many seconds, and sends her place as often as the game does; how many of them went out. */
  const drive = (seconds) => {
    let sent = 0;
    for (let n = 1; n <= seconds * MP.poseHz; n++) {
      t += 1000 / MP.poseHz;
      if (link.send({ t: 'p', c: Math.round(t), s: [Math.round(t / 100) - 10_000, 0, 0, 0, 10, 0, 0, 0, 0], f: 0 })) sent++;
      if (n % (MP.poseHz * MP.pingMs / 1000) === 0) { ping(); room.message(ben, encode({ t: 'ping', c: 0 })); }
      room.tick();
    }
    return sent;
  };
  assert.equal(drive(20), 20 * MP.poseHz, 'on a line that works every place goes out');
  dead = true;
  drive(20);
  dead = false;
  for (const f of held.splice(0)) f();
  assert.deepEqual(closed, []);
  assert.equal(room.count, 2);
  assert.equal(link.status, 'open');
  heard.length = 0;
  assert.equal(drive(1), MP.poseHz);
  assert.equal(heard.filter((m) => m.t === 'p').at(-1).s[0], Math.round(t / 100) - 10_000, 'Ben sees where she is now');
});

test('a page that reconnects takes its old place', () => {
  const { join, room } = setup();
  const a = join('Ana', { tab: 'tab-1' });
  const again = join('Ana', { tab: 'tab-1' });
  assert.equal(a.c.closed.code, 4001);
  assert.equal(room.count, 1);
  assert.equal(again.p.name, 'Ana');
});

test('a race: proposed, joined, gridded, counted down, run and placed', () => {
  const { join, say, pose, advance, results, now } = setup();
  const a = join('Ana'), b = join('Ben'), c = join('Cy');
  say(a, { t: 'race', a: 'propose', course: 'wharf' });
  assert.equal(b.last('race').phase, 'gather');
  assert.equal(b.last('race').byName, 'Ana');
  say(b, { t: 'race', a: 'in' });
  assert.equal(c.last('race').phase, 'gather');
  say(c, { t: 'race', a: 'out' });
  // (everyone has answered: the grid at once, Cy not on it)
  const grid = a.last('race');
  assert.equal(grid.phase, 'grid');
  assert.deepEqual(grid.entrants.sort(), [0, 1]);
  assert.deepEqual(Object.keys(grid.grid).sort(), ['0', '1']);
  say(a, { t: 'race', a: 'ready' });
  assert.equal(a.last('race').phase, 'grid');
  say(b, { t: 'race', a: 'ready' });
  const count = a.last('race');
  assert.equal(count.phase, 'countdown');
  assert.equal(count.goAt, now() + RACE.countdownMs);
  advance(RACE.countdownMs);
  assert.equal(a.last('race').phase, 'racing');
  // (the metre rides on the pose while the race runs)
  say(a, { t: 'p', c: 1, s: pose(), f: 0, m: 812.34 });
  assert.equal(b.last('p').m, 812.3);
  // (a finish before any course could be driven is not one)
  say(b, { t: 'race', a: 'finish', ms: 3000 });
  assert.equal(a.last('race').done.length, 0);
  advance(61_000);
  say(b, { t: 'race', a: 'finish', ms: 60_870 });
  assert.deepEqual(a.last('race').done.map((d) => [d.i, d.ms]), [[1, 60_870]]);
  advance(9_000);
  // (a time that does not agree with the room's clock: the room's clock counts)
  say(a, { t: 'race', a: 'finish', ms: 20_000 });
  const result = c.last('race');
  assert.equal(result.phase, 'result');
  assert.deepEqual(result.rows.map((r) => [r.place, r.name, r.ms]), [[1, 'Ben', 60_870], [2, 'Ana', 70_000]]);
  assert.deepEqual(results[0], { course: 'wharf', id: 1, field: 2, rows: [{ account: 'acct-Ben', place: 1, ms: 60_870 }, { account: 'acct-Ana', place: 2, ms: 70_000 }] });
  advance(RACE.resultMs);
  assert.equal(a.last('race').phase, 'idle');
});

test('a car not in a minute after the winner is placed by its metre; a driver who left is last', () => {
  const { join, say, pose, advance } = setup();
  const a = join('Ana'), b = join('Ben'), c = join('Cy'), d = join('Di');
  say(a, { t: 'race', a: 'propose', course: 'north' });
  for (const p of [b, c, d]) say(p, { t: 'race', a: 'in' });
  for (const p of [a, b, c, d]) say(p, { t: 'race', a: 'ready' });
  advance(RACE.countdownMs);
  advance(30_000);
  say(b, { t: 'p', c: 1, s: pose(), f: 0, m: 900 });
  say(c, { t: 'p', c: 1, s: pose(), f: 0, m: 1500 });
  say(d, { t: 'race', a: 'quit' });
  say(a, { t: 'race', a: 'finish', ms: 30_000 });
  advance(RACE.dnfMs);
  const result = a.last('race');
  assert.equal(result.phase, 'result');
  assert.deepEqual(result.rows.map((r) => [r.place, r.name, r.ms]), [[1, 'Ana', 30_000], [2, 'Cy', null], [3, 'Ben', null], [4, 'Di', null]]);
});

test('a driver alone can race the clock; the proposer leaving calls a gathering race off', () => {
  const { join, say, advance, room } = setup();
  const a = join('Ana');
  say(a, { t: 'race', a: 'propose', course: 'hills' });
  assert.equal(a.last('race').phase, 'grid');
  // (nobody says ready: the countdown starts anyway when the grid's time is up)
  advance(RACE.gridMs);
  assert.equal(a.last('race').phase, 'countdown');
  say(a, { t: 'race', a: 'quit' });
  assert.equal(a.last('race').phase, 'idle');
  const b = join('Ben');
  say(a, { t: 'race', a: 'propose', course: 'hills' });
  assert.equal(b.last('race').phase, 'gather');
  say(b, { t: 'race', a: 'propose', course: 'ggp' });
  assert.equal(b.last('err').code, 'busy');
  room.leave(a.p);
  assert.equal(b.last('race').phase, 'idle');
});

test('nobody answers: the race goes on with the proposer when the time is up', () => {
  const { join, say, advance } = setup();
  const a = join('Ana'), b = join('Ben');
  say(a, { t: 'race', a: 'propose', course: 'north' });
  advance(RACE.gatherMs);
  assert.equal(b.last('race').phase, 'grid');
  assert.deepEqual(b.last('race').entrants, [0]);
});

test('the lobby holds everyone up to its size, and a race in it takes the first eight who say "in"', () => {
  const { join, say } = setup('OPEN1');
  const drivers = Array.from({ length: MP.lobbyPlayers }, (_, i) => join('D' + i));
  assert.ok(drivers.every((d) => d.p), 'all ' + MP.lobbyPlayers + ' are in');
  const late = join('Late');
  assert.equal(late.last('err').code, 'full');
  say(drivers[0], { t: 'race', a: 'propose', course: 'wharf' });
  for (const d of drivers.slice(1, RACE.most + 2)) say(d, { t: 'race', a: 'in' });
  assert.equal(drivers[RACE.most].last('err').code, 'race-full');
  const view = drivers[0].last('race');
  assert.equal(view.phase, 'grid', 'eight in: the race goes to the grid');
  assert.equal(view.entrants.length, RACE.most);
});

test('a preset line reaches everyone else; free text, unknown ids and a flood do not', () => {
  const { join, say, advance } = setup();
  const a = join('Ana'), b = join('Ben');
  const lines = () => b.c.got.filter((m) => m.t === 'say');
  say(a, { t: 'say', k: 'follow' });
  assert.deepEqual(lines(), [{ t: 'say', i: 0, k: 'follow' }]);
  assert.equal(a.last('say'), undefined);
  say(a, { t: 'say', k: 'hi' });
  assert.equal(lines().length, 1, 'too soon');
  advance(2000);
  for (const k of ['you are bad', 'toString', '__proto__', 7, null, { k: 'hi' }]) say(a, { t: 'say', k });
  assert.equal(lines().length, 1);
  say(a, { t: 'say', k: 'hi' });
  assert.equal(lines().length, 2);
  assert.equal(a.c.closed, null);
});

test('two drivers press "Race again" at once: one race, both in it', () => {
  const { join, say } = setup();
  const a = join('Ana'), b = join('Ben');
  join('Cy');
  say(a, { t: 'race', a: 'propose', course: 'hills' });
  say(b, { t: 'race', a: 'propose', course: 'hills' });
  assert.deepEqual([a.last('race').phase, a.last('race').by, a.last('race').in], ['gather', 0, [0, 1]]);
  assert.equal(b.last('err'), undefined);
  // (another course while one is being gathered is still refused)
  say(b, { t: 'race', a: 'propose', course: 'wharf' });
  assert.equal(b.last('err').code, 'busy');
});

test('reports: the room passes a report on, tells the reporter, and shows a reset name to everyone', async () => {
  let t = 1_000_000;
  const reports = [];
  let answer = { ok: true, renamed: null };
  const room = createRoom({ code: 'OPEN3', now: () => t, onReport: (r) => { reports.push(r); return Promise.resolve(answer); } });
  const conn = () => { const c = { got: [], send(text) { c.got.push(JSON.parse(text)); }, close() {} }; return c; };
  const ca = conn(), cb = conn(), cc = conn(), cd = conn();
  const a = room.join(ca, { name: 'Ana', account: 'acct-a', pid: 'pid-a', car: 'taxi' });
  const b = room.join(cb, { name: 'Rude-Name', account: 'acct-b', pid: 'pid-b', car: 'taxi' });
  const visitor = room.join(cc, { name: 'Visitor', account: null, car: 'taxi' });
  const cy = room.join(cd, { name: 'Cy', account: 'acct-c', pid: 'pid-c', car: 'taxi' });
  // (the public id goes with each driver; a driver without an account has none)
  assert.deepEqual(cc.got.find((m) => m.t === 'welcome').players.map((p) => p.pid ?? null), ['pid-a', 'pid-b', null]);
  assert.equal(ca.got.filter((m) => m.t === 'join').at(-1).p.pid, 'pid-c');
  room.message(a, encode({ t: 'report', i: b.slot, why: 'name' }));
  assert.deepEqual(ca.got.at(-1), { t: 'reported', i: b.slot });
  assert.deepEqual(reports, [{ by: 'acct-a', target: 'acct-b', name: 'Rude-Name', why: 'name', where: 'room', code: 'OPEN3' }]);
  // (the same driver again, or oneself: nothing more is passed on)
  room.message(a, encode({ t: 'report', i: b.slot, why: 'name' }));
  room.message(a, encode({ t: 'report', i: a.slot, why: 'name' }));
  assert.equal(reports.length, 1);
  // (a visitor without an account is told reports need one)
  room.message(visitor, encode({ t: 'report', i: b.slot, why: 'name' }));
  assert.equal(cc.got.at(-1).code, 'report');
  // (the directory resets the name: the room shows the new one to everyone, the driver too)
  answer = { ok: true, renamed: 'FogRunner-0042' };
  room.message(cy, encode({ t: 'report', i: b.slot, why: 'name' }));
  await new Promise((r) => setImmediate(r));
  assert.equal(reports.length, 2);
  for (const c of [ca, cb, cc, cd]) assert.deepEqual(c.got.filter((m) => m.t === 'name').at(-1), { t: 'name', i: b.slot, name: 'FogRunner-0042' });
  assert.equal(room.info().players.find((p) => p.slot === b.slot).name, 'FogRunner-0042');
});

test('no message any driver gets during a race carries an account id: the others only ever get the public id', () => {
  const { join, say, advance } = setup();
  const a = join('Ana', { pid: 'pid-ana' }), b = join('Ben', { pid: 'pid-ben' }), c = join('Cy');
  say(a, { t: 'race', a: 'propose', course: 'wharf' });
  for (const p of [b, c]) say(p, { t: 'race', a: 'in' });
  for (const p of [a, b, c]) say(p, { t: 'race', a: 'ready' });
  assert.equal(a.last('race').phase, 'countdown');
  advance(RACE.countdownMs);
  advance(61_000);
  say(b, { t: 'race', a: 'finish', ms: 61_000 });
  assert.equal(a.last('race').done.length, 1);
  // (a row names its driver by the public id, so the time stays theirs when the slot goes to the next driver in)
  assert.equal(a.last('race').done[0].pid, 'pid-ben');
  // (a driver who comes in while the race runs is welcomed with the race as it stands)
  const late = join('Di');
  assert.equal(late.last('welcome').race.done.length, 1);
  advance(2_000);
  say(a, { t: 'race', a: 'finish', ms: 63_000 });
  say(c, { t: 'race', a: 'quit' });
  assert.equal(a.last('race').phase, 'result');
  assert.deepEqual(a.last('race').rows.map((r) => r.pid ?? null), ['pid-ben', 'pid-ana', null], 'the result rows too; Cy has no account');
  for (const who of [a, b, c, late]) assert.equal(JSON.stringify(who.c.got).includes('acct-'), false, JSON.stringify(who.c.got.filter((m) => m.t === 'race').at(-2)));
});

test('a near race: two drivers who met race at once, nobody else waited for; alone it is called off', () => {
  const { join, say, advance } = setup();
  const a = join('Ana'), b = join('Ben'), c = join('Cy');
  say(a, { t: 'race', a: 'propose', course: 'wharf', near: [1, 1, 9, 0, 'x'] });
  const gather = c.last('race');
  assert.equal(gather.phase, 'gather');
  assert.deepEqual(gather.near, [1]);
  say(b, { t: 'race', a: 'in' });
  // (Cy, far off, never answered: the grid goes anyway)
  const grid = a.last('race');
  assert.equal(grid.phase, 'grid');
  assert.deepEqual(grid.entrants.sort(), [0, 1]);
  advance(RACE.gridMs + RACE.countdownMs);
  for (const p of [a, b]) say(p, { t: 'race', a: 'quit' });
  assert.equal(a.last('race').phase, 'idle');
  // (the driver who was near drove off without joining: no race with the proposer alone)
  say(a, { t: 'race', a: 'propose', course: 'wharf', near: [1] });
  advance(RACE.gatherMs);
  assert.equal(a.last('race').phase, 'idle');
  // (a near driver says no, with nobody else in: called off at once)
  say(a, { t: 'race', a: 'propose', course: 'wharf', near: [1] });
  say(b, { t: 'race', a: 'out' });
  say(c, { t: 'race', a: 'out' });
  assert.equal(a.last('race').phase, 'idle');
});
