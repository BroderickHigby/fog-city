// Tag in a room: joining at any time, who is tagged, the time each is free, and leaving.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRoom } from '../room.mjs';
import { TAG, encode } from '../../../waterfront/multiplayer/protocol.mjs';

function setup() {
  let t = 1_000_000;
  const room = createRoom({ code: 'TAGGY', now: () => t });
  const join = (name) => {
    const got = [], p = room.join({ send: (x) => got.push(JSON.parse(x)), close() {} }, { name, account: null, car: 'taxi' });
    const who = { p, got, say: (m) => room.message(p, encode(m)), at: (x, z = 0, y = 0) => who.say({ t: 'p', c: 0, s: [x, y, z, 0, 0, 0, 0, 0, 0], f: 0 }), tag: (a) => who.say({ t: 'tag', a }), get view() { return got.filter((m) => m.t === 'tag').at(-1); } };
    return who;
  };
  return { room, join, pass: (ms) => { t += ms; room.tick(); } };
}

test('the first driver waits, the second starts the game, and the starter is it', () => {
  const { join, pass } = setup(), a = join('Ana'), b = join('Ben');
  a.tag('start');
  assert.deepEqual([b.view.phase, b.view.byName], ['wait', 'Ana']);
  b.tag('join');
  assert.deepEqual([a.view.phase, a.view.it], ['on', 0]);
  const c = join('Cy');
  assert.equal(c.view.phase, 'on', 'a newcomer to the room hears of the game');
  pass(1000);
  c.tag('join'); c.tag('join');
  assert.deepEqual(a.view.in, [[0, 0], [1, 1000], [2, 0]]);
});

test('touching passes it on, after the head start, on the same level, and only within the game', () => {
  const { join, pass } = setup(), a = join('Ana'), b = join('Ben'), c = join('Cy');
  a.tag('start'); b.tag('join');
  a.at(0); c.at(2); b.at(TAG.reach - 1);
  assert.equal(a.view.it, 0, 'the head start');
  pass(TAG.headStartMs);
  b.at(5, 0, 12);
  assert.equal(a.view.it, 0, 'on the bridge above');
  c.at(1);
  assert.equal(a.view.it, 0, 'Cy is not playing');
  b.at(TAG.reach + 1);
  assert.equal(a.view.it, 0);
  b.at(5);
  assert.equal(a.view.it, 1);
  a.at(4);
  assert.equal(a.view.it, 1, 'no tagging straight back');
  pass(TAG.headStartMs);
  a.at(4);
  assert.equal(a.view.it, 0);
});

test('the longest free wins, and the result clears by itself', () => {
  const { join, pass } = setup(), a = join('Ana'), b = join('Ben');
  a.tag('start'); b.tag('join');
  a.at(0); b.at(500);
  // (drivers say where they are all the time; a silent one is dropped from the room)
  for (let k = 0; k < TAG.playMs / 10_000; k++) { a.at(0); b.at(500); pass(10_000); }
  assert.equal(a.view.phase, 'result');
  assert.deepEqual(a.view.rows, [{ i: 1, name: 'Ben', free: TAG.playMs, place: 1 }, { i: 0, name: 'Ana', free: 0, place: 2 }]);
  a.tag('join');
  assert.equal(a.view.phase, 'result', 'over is over');
  b.tag('start');
  assert.deepEqual([a.view.phase, a.view.by], ['wait', 1]);
  for (let k = 0; k < 6; k++) { a.at(0); b.at(500); pass(TAG.aloneMs / 6); }
  assert.equal(a.view.phase, 'idle', 'nobody came');
});

test('it leaves: the one free the longest takes over; one driver left: the game ends', () => {
  const { room, join, pass } = setup(), a = join('Ana'), b = join('Ben'), c = join('Cy');
  a.tag('start'); b.tag('join'); pass(2000); c.tag('join');
  room.leave(a.p);
  assert.deepEqual([b.view.it, b.view.in.map(([i]) => i)], [1, [1, 2]]);
  c.tag('leave');
  assert.deepEqual([b.view.phase, b.view.rows.length], ['result', 2]);
});

test('a race takes its drivers out of tag, and a racer cannot join', () => {
  const { join } = setup(), a = join('Ana'), b = join('Ben'), c = join('Cy');
  for (const p of [a, b, c]) p.tag('start');
  a.say({ t: 'race', a: 'propose', course: 'wharf' });
  b.say({ t: 'race', a: 'out' }); c.say({ t: 'race', a: 'out' });
  assert.deepEqual(b.view.in.map(([i]) => i), [1, 2]);
  a.tag('join');
  assert.equal(b.view.in.length, 2);
  assert.equal(a.got.at(-1).code, 'tag');
});

test('drivers carry their public id, never the account, and a name that was reset replaces the old one', async () => {
  let t = 1_000_000;
  const room = createRoom({ code: 'TAGGY', now: () => t, onReport: () => Promise.resolve({ ok: true, renamed: 'FogRunner-0042' }) });
  const join = (name, id) => { const got = []; return { got, p: room.join({ send: (x) => got.push(JSON.parse(x)), close() {} }, { name, account: 'acct-' + id, pid: 'pid-' + id, car: 'taxi' }) }; };
  const a = join('Rude-Name', 'a'), b = join('Ben', 'b'), last = () => b.got.filter((m) => m.t === 'tag').at(-1);
  room.message(a.p, encode({ t: 'tag', a: 'start' }));
  assert.deepEqual([last().byName, last().byPid], ['Rude-Name', 'pid-a']);
  room.message(b.p, encode({ t: 'report', i: a.p.slot, why: 'name' }));
  await new Promise((r) => setImmediate(r));
  room.message(b.p, encode({ t: 'tag', a: 'join' }));
  assert.equal(last().byName, 'FogRunner-0042');
  t += 1000;
  room.message(b.p, encode({ t: 'tag', a: 'leave' }));
  assert.deepEqual(last().rows.map((r) => [r.name, r.pid]).sort(), [['Ben', 'pid-b'], ['FogRunner-0042', 'pid-a']]);
  assert.equal(JSON.stringify([a.got, b.got]).includes('acct-'), false);
});
