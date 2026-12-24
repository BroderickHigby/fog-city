// The hunt, driven like the game drives it: the radar warms on the way in, a relic is picked up by car or
// on foot (never in a race or a Playground run), it pays once, it is told once, and a set and the whole
// collection pay their bonus once. The states come from the loops' own loopState.
import assert from 'node:assert/strict';
import test from 'node:test';
import { loopState } from '../loops/state.mjs';
import { FIND_NOTE_MS, createHunt } from './game.mjs';
import { RELICS, SETS } from './relics.mjs';
import { LIVE_MAX } from './rules.mjs';
import { KEY, createRelicStore } from './store.mjs';

function memory(seed = {}) {
  const m = new Map(Object.entries(seed));
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, m };
}

/** A hunt on `storage` with every door recorded. */
function rig(storage = memory(), { showAll = false, hints = { touch: false, panel: true }, pay = null, mayTeach } = {}) {
  const paid = [], events = [], notes = [];
  const store = createRelicStore(storage, { now: () => 1000 + paid.length });
  const hunt = createHunt({
    relics: RELICS, sets: SETS, store, showAll, mayTeach, hints: () => hints,
    pay: pay ?? ((id, cents) => { paid.push([id, cents]); return Promise.resolve(); }),
    emit: (type, detail) => events.push({ type, ...detail }),
    note: (n) => notes.push(n),
  });
  return { hunt, store, paid, events, notes, storage };
}

/** The game with the car at (x, z), and the loops' state for it. */
function atWheel(x, z, { racing = false, run = null, mode = 'driver', riding = null, menuOpen = false } = {}) {
  const g = { mode, car: { x, z, speed: 10 }, walking: null, riding, fare: null, menuOpen, autopilot: false };
  return [g, loopState(g, { racing, run })];
}
function onFoot(x, z) {
  const g = { mode: 'driver', car: { x: x + 40, z, speed: 0 }, walking: { x, z }, riding: null, fare: null, menuOpen: false, autopilot: false };
  return [g, loopState(g)];
}
const byId = (id) => RELICS.findIndex((r) => r.id === id);
/** A relic and a straight road to it from the east (the hunt does not look at roads). */
const R = RELICS[byId('pickaxe')];

test('far away the radar is quiet and nothing is drawn; the pool follows the player in', () => {
  const { hunt, notes } = rig();
  const s = hunt.frame(...atWheel(R.x + 2000, R.z));
  assert.equal(s.band, 0);
  assert.equal(s.player, true);
  assert.ok(s.distance > 300);
  assert.equal(notes.length, 0);
  hunt.frame(...atWheel(R.x + 340, R.z));
  assert.ok([...s.live].includes(byId('pickaxe')), 'in the pool a little before its light shows');
  assert.equal(s.band, 0);
  hunt.frame(...atWheel(R.x + 200, R.z));
  assert.equal(s.band, 0, 'the light in the street shows; the line on the HUD waits until the player is close');
  assert.equal(notes.length, 0);
});

test('closing in, the radar warms step by step, and the first time it wakes it says what it is, once ever', () => {
  const storage = memory();
  const { hunt, notes } = rig(storage);
  const seen = [];
  for (let d = 320; d >= 10; d -= 2) {
    const s = hunt.frame(...atWheel(R.x + d, R.z));
    if (seen.at(-1) !== s.band) seen.push(s.band);
  }
  assert.deepEqual(seen, [0, 1, 2, 3, 4, 5]);
  assert.equal(notes.length, 1);
  assert.equal(notes[0].title, 'Something is out here');
  assert.equal(notes[0].priority, 1);
  // (a reload: the radar wakes again, the explanation does not)
  const again = rig(storage);
  again.hunt.frame(...atWheel(R.x + 60, R.z));
  assert.equal(again.hunt.status.band, 3);
  assert.equal(again.notes.length, 0);
});

test('the car picks a relic up within 5 m: it pays $50 once, is told once, and leaves the pool', () => {
  const { hunt, paid, events, notes } = rig();
  hunt.frame(...atWheel(R.x + 30, R.z));
  let s = hunt.frame(...atWheel(R.x + 5.5, R.z));
  assert.equal(s.picked, -1, '5.5 m is not there yet');
  s = hunt.frame(...atWheel(R.x + 4.5, R.z));
  assert.equal(s.picked, byId('pickaxe'));
  assert.deepEqual(paid, [['relic:pickaxe', 5000]]);
  assert.deepEqual(events, [{ type: 'relic', id: 'pickaxe', name: R.name, found: 1, total: 50 }]);
  const find = notes.find((n) => n.title === R.name);
  assert.ok(find, 'the find note carries the name');
  assert.equal(find.priority, 2);
  assert.equal(find.kind, 'relic');
  assert.equal(find.label, 'Relic · 1 of 50 · +$50');
  assert.equal(find.line, R.line, 'and the museum label');
  assert.equal(find.ms, FIND_NOTE_MS);
  assert.ok(notes.some((n) => n.title === 'One down, 49 to go' && /Career panel \(I\)/.test(n.line)), 'the first find says where the collection is');
  // (standing on it, driving round it, coming back: nothing more)
  for (const d of [0, 2, 4, 30, 1]) s = hunt.frame(...atWheel(R.x + d, R.z));
  assert.equal(paid.length, 1); assert.equal(events.length, 1);
  assert.ok(![...s.live].includes(byId('pickaxe')));
  assert.equal(hunt.count(), 1);
  assert.ok(hunt.found(byId('pickaxe')));
});

test('in a race or a Playground run the relic waits, and is picked up when it is over', () => {
  const { hunt, events } = rig();
  hunt.frame(...atWheel(R.x + 20, R.z, { racing: true }));
  let s = hunt.frame(...atWheel(R.x + 1, R.z, { racing: true }));
  assert.equal(s.picked, -1);
  s = hunt.frame(...atWheel(R.x, R.z, { run: { id: 'jump-1', kind: 'jump' } }));
  assert.equal(s.picked, -1);
  s = hunt.frame(...atWheel(R.x, R.z, { menuOpen: true }));
  assert.equal(s.picked, -1, 'not under a menu');
  assert.equal(events.length, 0);
  s = hunt.frame(...atWheel(R.x + 1, R.z));
  assert.equal(s.picked, byId('pickaxe'));
});

test('on foot the reach is 3 m; on a tram, in the sky or on the start screen nothing is picked up', () => {
  const { hunt } = rig();
  let s = hunt.frame(...onFoot(R.x + 3.5, R.z));
  assert.equal(s.picked, -1);
  assert.equal(s.band, 5);
  s = hunt.frame(...atWheel(R.x, R.z, { riding: 'tram' }));
  assert.equal(s.picked, -1); assert.equal(s.player, false); assert.equal(s.band, 0, 'the radar is off on a tram');
  s = hunt.frame(...atWheel(R.x, R.z, { mode: 'flight' }));
  assert.equal(s.picked, -1);
  s = hunt.frame(...atWheel(R.x, R.z, { mode: 'intro' }));
  assert.equal(s.picked, -1);
  s = hunt.frame(...onFoot(R.x + 2.5, R.z));
  assert.equal(s.picked, byId('pickaxe'));
});

test('a fast car does not skip a relic between frames; a car put down somewhere else does not collect on the way', () => {
  const a = rig();
  // (60 m/s at 5 frames a second: 12 m a frame, passing 2 m to the side)
  for (let x = R.x + 30; x >= R.x - 30; x -= 12) a.hunt.frame(...atWheel(x, R.z + 2));
  assert.equal(a.events.length, 1);
  const b = rig();
  b.hunt.frame(...atWheel(R.x + 300, R.z));
  b.hunt.frame(...atWheel(R.x - 300, R.z));
  assert.equal(b.events.length, 0, 'a jump straight across the relic is not a pass');
  b.hunt.frame(...atWheel(R.x - 2, R.z));
  assert.equal(b.events.length, 1, 'a car put down on top of it picks it up');
});

test('without the start screen frame the pool still follows the camera, so the beams show from the sky', () => {
  const { hunt } = rig();
  const s = hunt.frame(...atWheel(0, 0, { mode: 'flight' }), R.x + 100, R.z);
  assert.equal(s.player, false);
  assert.equal(s.live[0], byId('pickaxe'));
  assert.equal(s.band, 0);
});

test('a reload keeps the finds: no second event, no second pay, the radar skips what is found', () => {
  const storage = memory();
  const first = rig(storage);
  first.hunt.frame(...atWheel(R.x, R.z));
  assert.equal(first.events.length, 1);
  const second = rig(storage);
  assert.equal(second.hunt.count(), 1);
  const s = second.hunt.frame(...atWheel(R.x, R.z));
  assert.equal(s.picked, -1);
  assert.equal(second.events.length + second.paid.length, 0);
  assert.notEqual(s.nearest, byId('pickaxe'));
  assert.deepEqual(Object.keys(JSON.parse(storage.m.get(KEY)).found), ['pickaxe']);
});

test('the tenth of a set pays the set bonus once, the fiftieth the collection bonus once', () => {
  const { hunt, paid, events, notes } = rig();
  let hops = 0;
  for (const r of RELICS) {
    hunt.frame(...atWheel(r.x + 40, r.z)); // (arrive from 40 m: one hop, then onto it)
    hunt.frame(...atWheel(r.x, r.z));
    hops++;
  }
  assert.equal(hops, 50);
  assert.equal(events.length, 50);
  assert.deepEqual(events.map((e) => e.found), Array.from({ length: 50 }, (_, i) => i + 1));
  const ids = paid.map(([id]) => id);
  assert.equal(new Set(ids).size, ids.length, 'every wallet id once');
  assert.deepEqual(ids.filter((id) => id.startsWith('relic:set:')), SETS.map((s) => 'relic:set:' + s.id).sort((a, b) => ids.indexOf(a) - ids.indexOf(b)));
  assert.equal(ids.filter((id) => id === 'relic:all').length, 1);
  assert.equal(paid.reduce((sum, [, c]) => sum + c, 0), 50 * 5000 + 5 * 25000 + 100000);
  assert.equal(notes.filter((n) => n.label?.startsWith('Set complete')).length, 5);
  assert.equal(notes.filter((n) => n.title === 'The whole collection').length, 1);
  assert.equal(hunt.nearest(0, 0), null);
  assert.equal(hunt.frame(...atWheel(0, 0)).band, 0, 'all found: the radar stays quiet');
  assert.equal(hunt.progress().setsDone, 5);
});

test('a wallet that throws or rejects does not stop a find', () => {
  const thrower = rig(memory(), { pay: () => { throw new Error('no meter'); } });
  thrower.hunt.frame(...atWheel(R.x, R.z));
  assert.equal(thrower.events.length, 1);
  const rejecter = rig(memory(), { pay: () => Promise.reject(new Error('offline')) });
  rejecter.hunt.frame(...atWheel(R.x, R.z));
  assert.equal(rejecter.hunt.count(), 1);
});

test('on a touch screen, or without the Career panel, the first find does not mention a key', () => {
  const touch = rig(memory(), { hints: { touch: true, panel: true } });
  touch.hunt.frame(...atWheel(R.x, R.z));
  assert.equal(touch.notes.at(-1).line, 'The rest are hidden all over the city. Your collection is in the Career panel.');
  const none = rig(memory(), { hints: { touch: false, panel: false } });
  none.hunt.frame(...atWheel(R.x, R.z));
  assert.equal(none.notes.at(-1).line, 'The rest are hidden all over the city.');
});

test('?relics=show: the pool is the nearest four at any distance', () => {
  const { hunt } = rig(memory(), { showAll: true });
  const s = hunt.frame(...atWheel(-30000, 30000));
  assert.equal([...s.live].filter((i) => i >= 0).length, LIVE_MAX);
});

test('the list for a map and the nearest relic', () => {
  const { hunt } = rig();
  hunt.frame(...atWheel(R.x, R.z));
  const list = hunt.list();
  assert.equal(list.length, 50);
  assert.deepEqual(Object.keys(list[0]).sort(), ['found', 'id', 'set', 'x', 'z']);
  assert.equal(list.find((r) => r.id === 'pickaxe').found, true);
  const n = hunt.nearest(R.x, R.z);
  assert.notEqual(n.id, 'pickaxe', 'found ones are skipped');
  assert.ok(n.distance >= 150);
});

test('a frame makes no new status object and its pool is a fixed typed array', () => {
  const { hunt } = rig();
  const a = hunt.frame(...atWheel(R.x + 200, R.z));
  const live = a.live;
  const b = hunt.frame(...atWheel(R.x + 100, R.z));
  assert.equal(a, b);
  assert.equal(b.live, live);
  assert.ok(live instanceof Int16Array && live.length === LIVE_MAX);
});

test('the hunt remembers where the player was last seen, for the page', () => {
  const { hunt } = rig();
  assert.equal(hunt.where(), null);
  hunt.frame(...atWheel(R.x + 500, R.z));
  hunt.frame(...atWheel(0, 0, { mode: 'flight' }), 9000, 9000);
  assert.deepEqual(hunt.where(), { x: R.x + 500, z: R.z }, 'not the camera in the sky');
});

test('the explainer waits for a calm moment on the HUD: refused, it is not marked as told and comes at a later wake', () => {
  let calm = false;
  const { hunt, notes } = rig(memory(), { mayTeach: () => calm });
  for (let d = 320; d >= 100; d -= 10) hunt.frame(...atWheel(R.x + d, R.z));
  assert.equal(notes.length, 0);
  for (let d = 100; d <= 400; d += 10) hunt.frame(...atWheel(R.x + d, R.z));
  calm = true;
  for (let d = 400; d >= 150; d -= 10) hunt.frame(...atWheel(R.x + d, R.z));
  assert.equal(notes.length, 1);
  assert.equal(notes[0].title, 'Something is out here');
  assert.equal(notes[0].intro, true);
});

test('the explainer waits while a race has the car, and comes at the next wake in free roam', () => {
  const { hunt, notes } = rig();
  for (let d = 320; d >= 100; d -= 10) hunt.frame(...atWheel(R.x + d, R.z, { racing: true }));
  assert.equal(notes.length, 0, 'nothing said during the race');
  for (let d = 100; d <= 400; d += 10) hunt.frame(...atWheel(R.x + d, R.z));
  for (let d = 400; d >= 150; d -= 10) hunt.frame(...atWheel(R.x + d, R.z));
  assert.equal(notes.filter((n) => n.title === 'Something is out here').length, 1);
});
