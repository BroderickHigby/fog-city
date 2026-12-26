// attachStreets (index.js) with a fake game: what reaches the bus, the notes and the wallet as the car drives, what
// does not count, and the record kept across a reload. The page is needed only for a stylesheet: a stand-in here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { along, boxDistricts, gridRoads } from './test-city.mjs';
import { STORE_KEY, parseRecord } from './store.mjs';

const pageListeners = {};
globalThis.document ??= {
  visibilityState: 'visible',
  getElementById: () => null,
  createElement: () => ({ style: {} }),
  head: { append() {} },
  addEventListener: (type, fn) => { pageListeners[type] = fn; },
};
const { attachStreets } = await import('./index.js');

// The grid of tally.spec: "EW 0..2" run west to east, 4 blocks of 100 m; 2,200 m in all; west and east districts.
const roads = gridRoads({ nx: 5, nz: 3 });
const districts = boxDistricts([['west', -50, -50, 225, 250], ['east', 225, -50, 450, 250]]);
const memory = () => { const map = new Map(); return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, String(v)), map }; };

function game({ storage = memory() } = {}) {
  const got = { events: [], notes: [], pay: [] };
  const g = { mode: 'driver', car: { x: 0, z: 0, speed: 0, heading: 0 }, walking: null, autopilot: false, simTick: 0 };
  const ctx = {
    roads, geography: { roads, districts }, storage, touchScreen: { matches: false }, panel: { close() {} },
    emit: (type, detail) => got.events.push({ type, ...detail }),
    notes: { note: (n) => got.notes.push(n) },
    meter: { adjust: async (id, cents) => { got.pay.push({ id, cents }); } },
    get: () => g,
  };
  return { ctx, got, g, storage };
}
const ready = async (m) => { for (let k = 0; k < 400 && !m.info().ready; k++) await new Promise((r) => setTimeout(r, 5)); assert.ok(m.info().ready, 'the lookup is built'); };
/** One sim tick a frame along the line, as the loops call frame(f). */
function drive(m, g, points, { driving = true, speed = 15 } = {}) {
  for (const [x, z] of along(points, speed, 2)) {
    Object.assign(g.car, { x, z, speed });
    g.simTick++;
    m.frame({ dt: 1 / 60, ticks: 1, t: g.simTick / 60, g, state: { driving } });
  }
}
const EW = (j) => [[-30, j * 100], [430, j * 100]];

test('nothing counts and nothing breaks before the lookup is ready', async () => {
  const { ctx, got, g } = game();
  const m = attachStreets(ctx);
  assert.equal(m.info().ready, false);
  drive(m, g, EW(0));
  assert.deepEqual(got.events, []);
  assert.equal(m.isDriven('c1000'), false);
  assert.deepEqual(m.driven(), []);
  assert.equal(m.stats().ready, false);
  assert.equal(m.version(), 0);
  await ready(m);
});

test('a drive tells the bus, the notes and the wallet, and keeps the record', async () => {
  const { ctx, got, g, storage } = game();
  const m = attachStreets(ctx);
  await ready(m);
  drive(m, g, EW(0));
  const streets = got.events.filter((e) => e.type === 'street');
  assert.deepEqual(streets.map((e) => e.id), ['c1000', 'c1001', 'c1002', 'c1003']);
  assert.deepEqual(streets[0], { type: 'street', id: 'c1000', name: 'EW 0', district: 'west', metres: 100, newName: true });
  assert.equal(streets[2].district, 'east');
  // 400 of 2,200 m: the city passed 1, 5 and 10%; each paid once under its own id.
  assert.deepEqual(got.pay.map((p) => p.id), ['streets:city:1', 'streets:city:5', 'streets:city:10']);
  assert.ok(got.notes.some((n) => n.title === '10% of San Francisco driven'));
  assert.equal(got.notes.some((n) => n.title.startsWith('New street')), false, 'the street sign names it');
  assert.equal(m.isDriven('c1003'), true);
  assert.equal(m.info().blocks, 4);
  assert.ok(m.version() > 1);
  assert.deepEqual(m.summary().map((r) => r.id), ['city', 'blocks', 'streets', 'districts']);
  assert.equal(m.summary()[0].value, '18.1%');
  assert.equal(m.sections[0].id, 'streets');
  assert.equal(m.sections[0].badge(), '18.1%');
  // Not written at once (at most every 2 s, in an idle moment); written when the page is hidden.
  assert.equal(storage.map.has(STORE_KEY), false);
  assert.equal(m.info().unsaved, true);
  document.visibilityState = 'hidden';
  pageListeners.visibilitychange?.();
  document.visibilityState = 'visible';
  assert.deepEqual(parseRecord(storage.map.get(STORE_KEY)).ids.sort(), ['c1000', 'c1001', 'c1002', 'c1003']);
  assert.equal(parseRecord(storage.map.get(STORE_KEY)).c, 10);
});

test('the autopilot, the walk and a stop do not count', async () => {
  const { ctx, got, g } = game();
  const m = attachStreets(ctx);
  await ready(m);
  g.autopilot = true;
  drive(m, g, EW(1));
  g.autopilot = false;
  drive(m, g, EW(2), { driving: false });
  assert.deepEqual(got.events, []);
  // (back at the wheel at the end of the street: the step from where the car last was does not count)
  drive(m, g, [[430, 0], [440, 0]]);
  assert.deepEqual(got.events, []);
});

test('a reload brings the record back and tells nothing again', async () => {
  const storage = memory();
  const first = game({ storage });
  const m1 = attachStreets(first.ctx);
  await ready(m1);
  drive(m1, first.g, EW(0));
  m1.save();
  const second = game({ storage });
  const m2 = attachStreets(second.ctx);
  await ready(m2);
  assert.equal(m2.info().blocks, 4);
  assert.equal(m2.isDriven('c1002'), true);
  assert.deepEqual(second.got.events, []);
  drive(m2, second.g, EW(0));
  assert.deepEqual(second.got.events, [], 'driven before');
  assert.deepEqual(second.got.pay, [], 'paid before');
  drive(m2, second.g, EW(1));
  // Only what is new: west 300 of 1,200 m at the first block, the city 600 of 2,200 m at the second, east 300 of 1,000 m at the third.
  assert.deepEqual(second.got.pay.map((p) => p.id), ['streets:district:west:25', 'streets:city:25', 'streets:district:east:25']);
});

test('no storage (a private window): the count goes on for the session', async () => {
  const { ctx, got, g } = game({ storage: null });
  ctx.storage = null;
  const m = attachStreets(ctx);
  await ready(m);
  drive(m, g, EW(0));
  assert.equal(got.events.filter((e) => e.type === 'street').length, 4);
  assert.equal(m.info().persistent, false);
  m.save();
});

test('a city with no roads attaches nothing', () => {
  assert.equal(attachStreets({ roads: { edges: [] }, geography: {} }), null);
});
