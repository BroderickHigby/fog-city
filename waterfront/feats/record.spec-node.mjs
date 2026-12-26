// The save record: a broken or foreign one starts fresh, a feat is marked once (also across a reload), writes are
// seldom, and the session goes on without storage.
import test from 'node:test';
import assert from 'node:assert/strict';
import { KEY, createFeatStore, freshRecord, parse } from './record.mjs';

const memory = (seed = {}) => {
  const data = { ...seed }; let writes = 0;
  return { getItem: (k) => data[k] ?? null, setItem: (k, v) => { writes++; data[k] = v; }, data, writes: () => writes };
};

test('a broken, foreign or empty record starts fresh and never throws', () => {
  for (const text of [null, '', '{', 'null', '[]', '{"v":2,"done":{"air-1s":5}}', '{"v":1,"done":[1,2]}', '{"v":1,"n":"x"}']) {
    const rec = parse(text);
    assert.deepEqual(rec, freshRecord(), String(text));
  }
  const bad = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('full'); } };
  const store = createFeatStore(bad);
  assert.equal(store.mark('air-1s'), true);
  assert.equal(store.has('air-1s'), true);
});

test('a record is read back as it was written, unknown ids kept, odd values cleaned', () => {
  const text = JSON.stringify({ v: 1, done: { 'air-1s': 1765000000000, 'from-the-future': 1765000000001, '': 3 }, hills: { nob: 1, telegraph: 0 }, districts: { marina: 1 }, n: { fares: 12.7, jumps: -3, metres: 1234.5, requests: 'x' } });
  const rec = parse(text);
  assert.deepEqual(Object.keys(rec.done).sort(), ['air-1s', 'from-the-future']);
  assert.deepEqual(rec.hills, { nob: 1 });
  assert.equal(rec.n.fares, 12); assert.equal(rec.n.jumps, 0); assert.equal(rec.n.metres, 1235); assert.equal(rec.n.requests, 0);
});

test('a feat is marked once, written at once, and stays done after a reload', () => {
  const storage = memory();
  let t = 1000;
  const a = createFeatStore(storage, { now: () => t });
  assert.equal(a.mark('hill-twin'), true);
  assert.equal(a.mark('hill-twin'), false);
  assert.equal(storage.writes(), 1);
  t = 5000;
  const b = createFeatStore(storage, { now: () => t });
  assert.equal(b.has('hill-twin'), true);
  assert.equal(b.at('hill-twin'), 1000);
  assert.equal(b.mark('hill-twin'), false, 'a reload does not tell it again');
  assert.ok(JSON.parse(storage.data[KEY]).v === 1);
});

test('counts are written within a second, the metres alone within 30 s, everything on pagehide', () => {
  const storage = memory();
  const s = createFeatStore(storage);
  s.data.n.fares = 3; s.touch();
  assert.equal(s.tick(0), true);
  s.data.n.fares = 4; s.touch();
  assert.equal(s.tick(500), false, 'not twice in a second');
  assert.equal(s.tick(1000), true);
  s.data.n.metres = 900; s.soft();
  assert.equal(s.tick(2000), false);
  assert.equal(s.tick(30000), false);
  assert.equal(s.tick(31000), true);
  s.data.n.metres = 1900; s.soft();
  s.flush();
  assert.equal(JSON.parse(storage.data[KEY]).n.metres, 1900);
  const writes = storage.writes();
  s.flush();
  assert.equal(storage.writes(), writes, 'nothing waits: nothing written');
});

test('with no storage the record lives for the session', () => {
  const s = createFeatStore(null);
  assert.equal(s.mark('air-1s'), true);
  s.data.n.fares = 2; s.touch(); s.tick(5000); s.flush();
  assert.equal(s.has('air-1s'), true);
  assert.equal(s.info().stored, false);
});
