// The relics on the map: a circle never gives a relic's spot away, it shows only for a reason, the radar's memory is
// kept, and every circle of the fifty sends a waypoint to a street (the real road file).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { RELICS, SETS } from '../relics/relics.mjs';
import { BEAM_M } from '../relics/rules.mjs';
import { CIRCLE, WAKE_M, WAKE_TICKS, circleOf, createWaker, hash32, relicMarks } from './relic-circles.mjs';
import { KEY, createMapStore, parse } from './store.mjs';

const memory = (seed = {}) => { const m = new Map(Object.entries(seed)); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, m }; };
const none = () => false;

test('the hash is the same on every machine', () => {
  assert.equal(hash32(''), 0x811c9dc5);
  assert.equal(hash32('a'), 0xe40c292c, 'FNV-1a of "a"');
  assert.notEqual(hash32('tag-cloud'), hash32('tag-clouds'));
});

test('a circle holds its relic, never at its middle, and never moves', () => {
  for (const r of RELICS) {
    const c = circleOf(r), off = Math.hypot(c.x - r.x, c.z - r.z);
    assert.ok(c.r >= CIRCLE.minR && c.r <= CIRCLE.maxR, r.id + ' radius ' + c.r);
    assert.ok(off >= CIRCLE.minOff * c.r - 1 && off <= CIRCLE.maxOff * c.r + 1, r.id + ' centre ' + Math.round(off) + ' m off, radius ' + c.r);
    assert.deepEqual(circleOf({ ...r }), c, 'the same every time');
    // (the offset belongs to the id: a relic moved by the content crew keeps its circle round it)
    const moved = circleOf({ ...r, x: r.x + 100, z: r.z - 50 });
    assert.ok(Math.abs(moved.x - c.x - 100) < 1e-6 && Math.abs(moved.z - c.z + 50) < 1e-6);
  }
  assert.equal(BEAM_M, WAKE_M, 'the map learns of a relic where its light shows');
});

test('the fifty circles point every way: the middle of a circle says nothing about the side its relic is on', () => {
  const sectors = new Array(8).fill(0), shares = [];
  for (const r of RELICS) {
    const c = circleOf(r);
    // (from the circle's middle to the relic, as a compass bearing)
    const deg = ((Math.atan2(r.x - c.x, c.z - r.z) * 180) / Math.PI + 360) % 360;
    sectors[Math.floor(deg / 45)]++;
    shares.push(Math.hypot(c.x - r.x, c.z - r.z) / c.r);
  }
  for (let s = 0; s < 8; s++) assert.ok(sectors[s] >= 2, 'sector ' + s + ' holds ' + sectors[s] + ' of 50: ' + sectors.join(' '));
  shares.sort((a, b) => a - b);
  assert.ok(shares[10] < 0.35 && shares[40] > 0.45, 'the offsets spread over 20-60 %: ' + shares[10].toFixed(2) + ' ' + shares[40].toFixed(2));
});

test('every circle sends its waypoint to a street (the map snaps a point to a road within 250 m)', () => {
  const roads = JSON.parse(readFileSync(new URL('../../public/tiles/sf/roads.json', import.meta.url)));
  const WALK = new Set(['stairs', 'path']);
  const segs = [];
  for (const e of roads.edges) if (!WALK.has(e.kind) && e.points?.length > 1) for (let i = 1; i < e.points.length; i++) segs.push(e.points[i - 1][0], e.points[i - 1][1], e.points[i][0], e.points[i][1]);
  const road = (x, z) => {
    let best = Infinity;
    for (let k = 0; k < segs.length; k += 4) {
      const ax = segs[k], az = segs[k + 1], dx = segs[k + 2] - ax, dz = segs[k + 3] - az;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
      best = Math.min(best, Math.hypot(ax + t * dx - x, az + t * dz - z));
    }
    return best;
  };
  for (const r of RELICS) { const c = circleOf(r), d = road(c.x, c.z); assert.ok(d < 200, r.id + ': the circle\'s middle is ' + Math.round(d) + ' m from a street'); }
});

test('no circle without a reason; a found relic shows its set; the radar shows one more', () => {
  const sets = new Set(SETS.map((s) => s.id));
  let m = relicMarks(RELICS, none, none);
  assert.deepEqual([m.circles.length, m.found.length, m.started.length], [0, 0, 0], 'a new player: nothing');
  const first = RELICS.find((r) => r.set === 'web2');
  const found = new Set([first.id]);
  m = relicMarks(RELICS, (id) => found.has(id), none);
  assert.equal(m.found.length, 1);
  assert.deepEqual({ ...m.found[0] }, { id: first.id, set: 'web2', x: first.x, z: first.z }, 'a found relic is a mark on its own spot');
  assert.deepEqual(m.started, ['web2']);
  assert.equal(m.circles.length, 9, 'the other nine of its set');
  assert.ok(m.circles.every((c) => c.set === 'web2' && c.why === 'set' && c.id !== first.id));
  const other = RELICS.find((r) => r.set === 'ai');
  m = relicMarks(RELICS, (id) => found.has(id), (id) => id === other.id || id === first.id);
  assert.equal(m.circles.length, 10, 'the radar woke for one of another set: one more circle');
  assert.deepEqual(m.circles.filter((c) => c.why === 'radar').map((c) => c.id), [other.id]);
  for (const id of RELICS.map((r) => r.id)) found.add(id);
  m = relicMarks(RELICS, (id) => found.has(id), () => true);
  assert.deepEqual([m.circles.length, m.found.length, m.started.length], [0, 50, sets.size], 'all found: marks only');
});

test('the radar\'s memory: within 300 m, twice a second, never with no player', () => {
  const relics = [{ id: 'a', x: 0, z: 0 }, { id: 'b', x: 1000, z: 0 }, { id: 'c', x: 0, z: 299 }];
  const storage = memory();
  const store = createMapStore(storage);
  const waker = createWaker(relics, { woke: store.woke, wake: store.wake });
  assert.equal(waker.step(1, 0, 0), 2, 'the first step looks at once: a and c are near');
  assert.ok(store.woke('a') && store.woke('c') && !store.woke('b'));
  assert.equal(waker.step(1, 1000, 0), 0, 'the next look waits ' + WAKE_TICKS + ' ticks');
  assert.equal(waker.step(WAKE_TICKS - 2, 1000, 0), 0);
  assert.equal(waker.step(1, 1000, 0), 1, 'b now');
  assert.equal(waker.step(WAKE_TICKS, 0, 0), 0, 'a relic wakes once');
  const quiet = createWaker([{ id: 'd', x: 0, z: 0 }], { woke: store.woke, wake: store.wake });
  assert.equal(quiet.step(1), 0, 'no player (the start screen, a tram, the sky): nothing');
  assert.equal(quiet.step(WAKE_TICKS, NaN, 0), 0);
  assert.equal(quiet.step(WAKE_TICKS, 301, 0), 0, 'just out of reach');
  assert.deepEqual(JSON.parse(storage.m.get(KEY)), { v: 1, woke: ['a', 'c', 'b'] });
  const again = createMapStore(storage);
  assert.deepEqual(again.ids(), ['a', 'c', 'b'], 'kept across a reload');
  const after = createWaker(relics, { woke: again.woke, wake: again.wake });
  assert.equal(after.step(1, 0, 0), 0, 'a reloaded record is not woken again');
});

test('the record: a broken, foreign or missing one starts empty and never throws', () => {
  assert.equal(KEY, 'fog-city-map.v1');
  for (const text of [null, '', '{', 'null', '[]', '{"v":2,"woke":["a"]}', '{"v":1,"woke":"a"}', '{"v":1}']) assert.deepEqual(parse(text), [], String(text));
  assert.deepEqual(parse('{"v":1,"woke":["a",3,"","a","b",null]}'), ['a', 'b'], 'only ids, each once');
  assert.equal(parse(JSON.stringify({ v: 1, woke: Array.from({ length: 500 }, (_, i) => 'r' + i) })).length, 200, 'a record of this size is no record of this game: cut');
  const off = createMapStore(null);
  assert.equal(off.wake('a'), true, 'no storage (a private window): it works for the session');
  assert.equal(off.woke('a'), true);
  assert.deepEqual(off.info(), { woke: 1, saves: 0, stored: false });
  const broken = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('full'); } };
  const b = createMapStore(broken);
  assert.equal(b.wake('a'), true, 'a storage that throws: still remembered for the session');
  assert.equal(b.wake('a'), false);
  assert.equal(b.wake(''), false);
  assert.equal(b.wake(42), false);
});
