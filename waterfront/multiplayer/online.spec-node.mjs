// Who is online, the parts with no DOM: the places on the wire, the answer each player gets, the maps' store
// and the page's socket.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ONLINE, cleanAt, onlineList } from './protocol.mjs';
import { clearOnline, onlineCount, onlineDrivers, setOnline } from './online-store.mjs';
import { startOnline } from './online.mjs';

test('a place is rounded to the metre, its heading kept in one turn, and nonsense is no place', () => {
  assert.deepEqual(cleanAt({ x: 12.6, z: -40.2, h: -Math.PI / 2 }), { x: 13, z: -40, h: 4.71 });
  assert.equal(cleanAt({ x: 'a', z: 1 }), null);
  assert.equal(cleanAt({ x: 1e6, z: 1 }), null);
  assert.equal(cleanAt(null), null);
});

test('each player hears of the others who are fresh, not of itself, nearest first past the limit', () => {
  const now = 100_000;
  const e = (id, x, at = now) => ({ id, name: 'N' + id, x, z: 0, h: 0, at });
  const answer = onlineList(1, [e(1, 0), e(2, 50), e(3, 80, now - ONLINE.staleMs - 1), { id: 4, name: 'N4', x: null, z: null, h: 0, at: now }], now);
  assert.deepEqual(answer.list, [[2, 'N2', 50, 0, 0]]);
  assert.equal(answer.count, 2);
  const many = [e(1, 0), ...Array.from({ length: ONLINE.max + 20 }, (_, i) => e(i + 2, 10_000 - i * 10))];
  const kept = onlineList(1, many, now).list;
  assert.equal(kept.length, ONLINE.max);
  assert.equal(kept[0][2], 10_000 - (ONLINE.max + 19) * 10, 'the nearest first');
});

test('the maps draw a driver gliding from its last place to its new one over one interval', () => {
  clearOnline();
  setOnline({ list: [[7, 'Ana', 0, 0, 0]], count: 2 }, 1000);
  assert.deepEqual(onlineDrivers(1000), [{ id: 7, name: 'Ana', x: 0, z: 0, heading: 0 }]);
  setOnline({ list: [[7, 'Ana', 30, 0, 0]], count: 2 }, 2000);
  assert.equal(onlineDrivers(2000)[0].x, 0);
  assert.equal(onlineDrivers(2000 + ONLINE.everyMs / 2)[0].x, 15);
  assert.equal(onlineDrivers(2000 + ONLINE.everyMs * 3)[0].x, 30);
  assert.equal(onlineCount(), 2);
  setOnline({ list: [], count: 1 }, 9000);
  assert.deepEqual(onlineDrivers(9000), []);
  clearOnline();
  assert.equal(onlineCount(), 0);
});

test('the page says hello, then where it is every few seconds, and says nothing from a hidden tab', () => {
  clearOnline();
  const timers = [];
  const setTimer = (fn, ms) => { const t = { fn, ms }; timers.push(t); return t; };
  const clearTimer = (t) => { const i = timers.indexOf(t); if (i >= 0) timers.splice(i, 1); };
  const run = () => { const t = timers.shift(); t.fn(); return t.ms; };
  const sockets = [];
  class FakeSocket {
    constructor(url) { this.url = url; this.sent = []; this.on = {}; sockets.push(this); }
    addEventListener(type, fn) { this.on[type] = fn; }
    send(text) { this.sent.push(JSON.parse(text)); }
    close() { this.on.close?.(); }
  }
  const doc = { hidden: false };
  const online = startOnline({ base: 'https://rooms.example', session: () => 'tok', where: () => ({ x: 5, z: 6, heading: 1 }), WebSocketImpl: FakeSocket, now: () => 500, setTimer, clearTimer, doc });
  const ws = sockets[0];
  assert.equal(ws.url, 'wss://rooms.example/mp/online');
  ws.on.open();
  assert.deepEqual(ws.sent[0], { t: 'hello', v: 1, session: 'tok' });
  run();
  assert.deepEqual(ws.sent[1], { t: 'at', x: 5, z: 6, h: 1 });
  assert.equal(timers[0].ms, ONLINE.everyMs);
  doc.hidden = true; run();
  assert.equal(ws.sent.length, 2, 'a hidden tab says nothing');
  ws.on.message({ data: JSON.stringify({ t: 'online', you: 1, list: [[2, 'Ben', 1, 2, 0]], count: 2, now: 1 }) });
  assert.equal(onlineDrivers(500)[0].name, 'Ben');
  ws.on.close();
  assert.deepEqual(onlineDrivers(500), [], 'a closed connection shows nobody');
  assert.ok(timers.some((t) => t.ms >= 2000), 'and tries again later');
  online.stop();
});
