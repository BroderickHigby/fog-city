// The door to a room and to who is online: the name a new connection sits in under, and who is turned away.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRoom } from '../room.mjs';
import { seatConnection } from '../seat.mjs';
import { onlineMessage } from '../online.mjs';
import { MP } from '../../../waterfront/multiplayer/protocol.mjs';

/** One connection to a fresh room that says hello; `who` is what the directory says about its session. */
async function arrive(hello, who = null) {
  const room = createRoom({ code: 'DOORS' });
  const conn = { got: [], closed: null, send(text) { conn.got.push(JSON.parse(text)); }, close(code, reason) { conn.closed = { code, reason }; } };
  const seat = seatConnection({ room, conn, verify: async () => who, setTimer: () => 0, clearTimer: () => {} });
  seat.message(JSON.stringify({ t: 'hello', v: MP.version, ...hello }));
  await new Promise((r) => setImmediate(r));
  return { room, conn, seat };
}

test('a visitor without a session sits in under a friendly name, whatever name its hello asks for', async () => {
  // (a clean name of its own, a profane one, none at all)
  for (const asked of ['Karl-the-Fog', 'Sh1tHead', undefined]) {
    const { conn, seat } = await arrive({ name: asked });
    const name = conn.got.find((m) => m.t === 'welcome').players[0].name;
    assert.match(name, /^[A-Za-z]+-\d{4}$/, String(asked));
    assert.notEqual(name, asked);
    assert.equal(seat.player.account, null);
  }
  // (an account keeps the name it chose: reports and bans reach it)
  const { conn } = await arrive({ session: 'token', name: 'Other-Name' }, { account: 'acct-1', name: 'Karl-the-Fog', signedIn: false, pid: 'pid-1' });
  const seated = conn.got.find((m) => m.t === 'welcome').players[0];
  assert.deepEqual([seated.name, seated.pid], ['Karl-the-Fog', 'pid-1']);
});

test('a banned account is told so, closed with 4005 and never seated', async () => {
  const { room, conn, seat } = await arrive({ session: 'token' }, { banned: true });
  assert.deepEqual(conn.got, [{ t: 'err', code: 'banned', message: 'This account can no longer play online.' }]);
  assert.equal(conn.closed.code, 4005);
  assert.equal(room.count, 0);
  assert.equal(seat.player, null);
});

test('who is online: a banned account is closed with 4005 and kept nowhere', async () => {
  const saved = [];
  const hello = (verify) => onlineMessage({ text: JSON.stringify({ t: 'hello', v: MP.version, session: 'token' }), me: null, save: (e) => saved.push(e),
    entries: () => saved, verify, newId: () => saved.length + 1, now: () => 1000 });
  await assert.rejects(hello(async () => ({ banned: true })), { code: 4005, reason: 'banned' });
  assert.deepEqual(saved, []);
  // (an account in good standing is kept, under its own name)
  assert.equal(await hello(async () => ({ name: 'Karl-the-Fog', pid: 'pid-1' })), null);
  assert.deepEqual(saved, [{ id: 1, name: 'Karl-the-Fog', pid: 'pid-1', x: null, z: null, h: 0, at: 1000 }]);
});
