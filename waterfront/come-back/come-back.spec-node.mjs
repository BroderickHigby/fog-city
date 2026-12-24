// node --test waterfront/come-back/come-back.spec-node.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { COME_BACK, createKeeper, dropRecord, mayComeBack, placeOf, readRecord, takeRecord, WALK_BACK_M } from './keep.mjs';
import { comeBackStart } from './start.mjs';
import { comeBack, store } from './arrive.js';
import { comeBackLine, comeBackMenu, GO_ON } from './index.js';
import { arrangeMenu } from '../menu-clean/model.mjs';
import { pickStart, startName, startStill } from '../menu-starts/pick.mjs';
import { openingWanted } from '../sticky/opening-course.mjs';
import { streetVehicles, sportsVehicles } from '../street-vehicles.mjs';

const memory = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), size: () => m.size }; };
const MIN = 60_000;
const spot = { x: -4200, y: 2.4, z: -1050, heading: 0.3, lane: false, ride: null, weather: 'dusk', street: 'Marina Blvd', run: null };
/** A game that ran for `minutes` with a beat every five seconds, and was then cut off or left. */
function played(storage, clock, minutes, { place = spot, tries = 0 } = {}) {
  const keeper = createKeeper(storage, { now: () => clock.t, tries });
  for (let s = 0; s <= minutes * 60; s += 5) { keeper.keep(place); clock.t += 5000; }
  return keeper;
}

test('a run that is cut off comes back to its place; one that is left the ordinary way does not', () => {
  const storage = memory(), clock = { t: 1e12 };
  assert.equal(takeRecord(storage, clock.t), null, 'a first visit');
  played(storage, clock, 3); // (the phone ends the page here: nothing runs any more)
  clock.t += 40 * MIN;
  const kept = takeRecord(storage, clock.t);
  assert.deepEqual([kept.x, kept.y, kept.z, kept.street, kept.weather], [-4200, 2.4, -1050, 'Marina Blvd', 'dusk']);
  assert.ok(Math.abs(kept.heading - 0.3) < 1e-9);

  const keeper = played(storage, clock, 1, { tries: kept.tries });
  assert.equal(keeper.leave(), true);
  assert.equal(storage.size(), 0);
  // (browsers fire pagehide first and then turn the page hidden: that last keep must not bring the place back)
  assert.equal(keeper.keep(spot), false);
  assert.equal(takeRecord(storage, clock.t), null);
  keeper.again(); // (the back button shows the same page again)
  assert.equal(keeper.keep(spot), true);
});

test('a page that the game loads again itself keeps the place; so does a menu that was never left', () => {
  const storage = memory(), clock = { t: 1e12 };
  const keeper = played(storage, clock, 1);
  keeper.hold();
  assert.equal(keeper.leave(), false);
  const kept = takeRecord(storage, clock.t);
  assert.equal(kept.street, 'Marina Blvd');
  const menu = createKeeper(storage, { now: () => clock.t, tries: kept.tries });
  assert.equal(menu.leave(), false, 'the player changed the picture quality in the menu');
  assert.ok(takeRecord(storage, clock.t));
});

test('a place that ends the page at once is offered twice, then never again; a minute of play makes it good', () => {
  const storage = memory(), clock = { t: 1e12 };
  played(storage, clock, 5);
  for (const go of [1, 2]) {
    const kept = takeRecord(storage, clock.t);
    assert.equal(kept?.tries, go);
    played(storage, clock, 0.3, { tries: kept.tries });
  }
  assert.equal(takeRecord(storage, clock.t), null);
  assert.equal(storage.size(), 0);
  // (a page that ends while it still loads writes nothing: its try was counted as it opened)
  played(storage, clock, 5);
  assert.ok(takeRecord(storage, clock.t) && takeRecord(storage, clock.t));
  assert.equal(takeRecord(storage, clock.t), null);
  played(storage, clock, 5);
  const kept = takeRecord(storage, clock.t);
  played(storage, clock, 2, { tries: kept.tries });
  assert.equal(takeRecord(storage, clock.t).tries, 1);
});

test('an old, damaged or foreign record is dropped, and a broken store never throws', () => {
  const storage = memory(), clock = { t: 1e12 };
  played(storage, clock, 1);
  assert.equal(takeRecord(storage, clock.t + COME_BACK.forMs + MIN), null, 'a new day is a new visit');
  assert.equal(storage.size(), 0);
  for (const text of ['', '{', 'null', '[]', '{"v":2}', JSON.stringify({ ...spot, v: 1, at: clock.t, x: null }), JSON.stringify({ ...spot, v: 1, at: clock.t, x: 9e9 })]) {
    storage.setItem(COME_BACK.key, text);
    assert.equal(takeRecord(storage, clock.t), null, text);
  }
  const broken = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); }, removeItem() { throw new Error('denied'); } };
  for (const none of [broken, null]) {
    assert.equal(takeRecord(none, clock.t), null);
    const keeper = createKeeper(none);
    assert.equal(keeper.keep(spot), false);
    assert.equal(keeper.leave(), false);
    dropRecord(none);
  }
  assert.equal(readRecord({ ...spot, v: 1, at: clock.t, heading: 7, ride: { id: '  ', tint: -1 }, run: 'x', street: ' ', tries: -3 }, clock.t).ride, null);
  const odd = readRecord({ ...spot, v: 1, at: clock.t, heading: 7, ride: { id: 'a'.repeat(99), tint: 1.5, paint: 'red' }, run: { long: 'x'.repeat(2000) }, extra: 1 }, clock.t);
  assert.ok(Math.abs(odd.heading - (7 - 2 * Math.PI)) < 1e-9);
  assert.deepEqual([odd.ride.id.length, odd.ride.tint, odd.ride.paint, odd.run, 'extra' in odd], [60, 0, null, null, false]);
});

test('only an address that names no start of its own comes back', () => {
  const may = (search) => mayComeBack(new URLSearchParams(search));
  for (const search of ['', 'analytics=off&quality=low', 'view=come-back&weather=night', 'quality=low&graphicsRetry=1', 'perf=1&comeBack=1']) assert.equal(may(search), true, search);
  for (const search of ['comeBack=0', 'view=marina', 'room=AB12', 'sight=pier14', 'perf=1', 'opening=1', 'enter=driver', 'fly=1&lat=1&lon=2']) assert.equal(may(search), false, search);
  assert.equal(openingWanted(new URLSearchParams('view=come-back')), false, 'the page that goes on is not the first race');
  assert.deepEqual(pickStart(new URLSearchParams('view=come-back')), { id: 'come-back', chosen: true });
  assert.equal(startStill('come-back', 'day'), null, 'no picture of another part of the city');
  assert.equal(startName('come-back'), 'Where you left off');
});

test('what is kept: the car, the car they took, or a street near the walker', () => {
  const car = { x: 10, y: 1, z: 20, heading: 1, grounded: true, speed: 9 }, taxi = { x: 500, y: 3, z: 20, heading: 2, grounded: true };
  const ride = { id: 'sedan', tint: 3, paint: 0xff0000 };
  assert.equal(placeOf({ mode: 'intro', driving: true, car }), null, 'the menu');
  assert.equal(placeOf({ mode: 'driver', driving: false, car }), null, 'in the bay');
  assert.equal(placeOf({ mode: 'driver', driving: true, car: { ...car, grounded: false } }), null, 'in the air: the last place stays');
  assert.deepEqual(placeOf({ mode: 'driver', driving: true, car }), { x: 10, y: 1, z: 20, heading: 1, lane: false, ride: null });
  assert.deepEqual(placeOf({ mode: 'driver', driving: true, car, taxi, ride }).ride, ride);
  assert.deepEqual(placeOf({ mode: 'driver', driving: true, car, walker: { x: 12, y: 1, z: 20, heading: 0 } }), { x: 10, y: 1, z: 20, heading: 1, lane: false, ride: null });
  const far = placeOf({ mode: 'driver', driving: true, car, walker: { x: 10 + WALK_BACK_M + 1, y: 1, z: 20, heading: 0.5 } });
  assert.deepEqual([far.x, far.lane], [10 + WALK_BACK_M + 1, true]);
  const tram = placeOf({ mode: 'driver', driving: true, car, taxi, tram: true });
  assert.deepEqual([tram.x, tram.lane, tram.ride], [10, true, null], 'the taxi stands 490 m away: it comes to the streetcar');
  assert.equal(placeOf({ mode: 'driver', driving: true, car, taxi: { ...taxi, x: 30 }, tram: true }).x, 30);
});

test('the start: the same pose, the car they drove with the taxi behind it, or the nearest lane', () => {
  // (one straight street along x, 200 m, on flat ground with nothing in it)
  const roads = { edges: [{ id: 'e', name: 'Test St', kind: 'street', widthM: 12, points: [[0, 0], [200, 0]] }], nodes: [] };
  const world = { cells: new Map(), cellBoxes: new Map(), tiles: [], ground: new Map() };
  const at = { roads, world, ground: () => 1.5 };
  const kept = (more) => readRecord({ ...spot, v: 1, at: 0, x: 90, y: 1.5, z: 1.6, heading: Math.PI / 2, ...more }, 0);
  const same = comeBackStart(kept(), at);
  assert.deepEqual([same.car.x, same.car.y, same.car.z, same.ride], [90, 1.5, 1.6, null]);
  assert.equal(comeBackStart(kept({ ride: { id: 'a-car-of-last-year', tint: 0 } }), at).ride, null);
  for (const model of [sportsVehicles[0], streetVehicles[0]]) {
    const { car, ride } = comeBackStart(kept({ ride: { id: model.id, tint: 2, paint: 0x123456 } }), at);
    assert.deepEqual([ride.model.id, ride.state.x, ride.tint, ride.paint, ride.taken], [model.id, 90, 2, 0x123456, true]);
    assert.ok(Math.hypot(car.x - 90, car.z - 1.6) >= model.dimensions.halfLength + 2, 'the taxi does not stand in it');
    assert.ok(Math.hypot(car.x - 90, car.z - 1.6) < 40);
  }
});

test('the menu: "Go on" first, the usual start under it', () => {
  assert.equal(comeBack, null, 'no page here');
  assert.equal(store, null);
  assert.deepEqual(((p) => [p.primary, p.alt])(arrangeMenu(['drive', 'tour', 'come-back-fresh', 'intro-location'])), ['drive', 'come-back-fresh']);
  assert.ok(!arrangeMenu(['drive', 'come-back-fresh']).more.includes('come-back-fresh'));
  assert.equal(comeBackLine({ street: 'Marina Blvd' }), 'Where you left off · Marina Blvd');
  assert.equal(comeBackLine({ street: null }), 'Where you left off');
  const drive = { textContent: 'Take the wheel', after(node) { this.next = node; } }, line = {};
  const doc = { getElementById: (id) => (id === 'drive' ? drive : null), querySelector: () => line, createElement: () => ({}) };
  comeBackMenu(null, doc);
  assert.equal(drive.textContent, 'Take the wheel', 'a first visit keeps its menu');
  comeBackMenu({ street: 'Marina Blvd' }, doc);
  assert.deepEqual([drive.textContent, line.textContent, drive.next.id], [GO_ON, 'Where you left off · Marina Blvd', 'come-back-fresh']);
});
