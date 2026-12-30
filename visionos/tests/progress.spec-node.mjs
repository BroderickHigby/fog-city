// The game's garage and shop on the drive (core/progress-session.mjs), held to the game's own page
// glue, waterfront/progress/index.js startProgress, run untouched on a stand-in page
// (game-progress.mjs) beside the drive core tick by tick: the garage marker at the Pier 39 entrance,
// the race's upgraded tune, the rivals' stories at the line and the result card's rows; and the shop's
// purchase as one booking in the taxi's one wallet, shared with the shift and the race as the page's
// one localStorage is.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createDriveCore } from '../core/drive-core.mjs';
import { createProgressSession, GARAGE_MARKER, GARAGE_WORDS, paintTexel, linearOf, paintLook } from '../core/progress-session.mjs';
import { createTaximeter } from '../../waterfront/taximeter.mjs';
import { activeTune } from '../../waterfront/race/tune.mjs';
import { BOOST } from '../../waterfront/race/boost.mjs';
import { actionFor } from '../../waterfront/progress/shop-view.js';
import { itemOf, PAINTS } from '../../waterfront/progress/catalog.mjs';
import { KEY as PROGRESS_KEY } from '../../waterfront/progress/store.mjs';
import { WALLET_KEY, bookingId } from '../../waterfront/progress/shop.mjs';
import { sliceText } from './traffic-city.mjs';
import { gameProgress } from './game-progress.mjs';

const MS = 1000 / 60;
const settle = () => new Promise((resolve) => setImmediate(resolve));

test('the garage at the Pier 39 entrance opens as the game\'s page opens it: a cab standing in its ring, again only once it has left', async () => {
  const core = createDriveCore(sliceText);
  const page = await gameProgress({ car: () => core.car, busy: () => false, ground: () => 0 });
  const route = core.ways.find((w) => w.id === 'course').route;
  const at = route.nearest(GARAGE_MARKER.x, GARAGE_MARKER.z);
  assert.ok(at.dist < GARAGE_MARKER.r, `the course passes over the marker (${at.dist.toFixed(1)} m off at metre ${at.s.toFixed(0)})`);
  const heading = route.at(at.s).heading;
  let tick = 0;
  // (index.js counts an opening on its frame and then loads the screen, `await import('./garage-view.js')`:
  // the stand-in screen is shown once that has loaded)
  const both = () => ({ core: core.garage().info().marker.opens, game: page.api.info().marker.opens, open: core.garage().isOpen() });
  const run = (n, raw = { brake: 1 }) => {
    const seen = [];
    for (let i = 0; i < n; i++) {
      core.step(raw);
      tick++;
      page.frame(tick * MS);
      const b = both();
      assert.equal(b.core, b.game, `opens at tick ${tick}`);
      seen.push(b);
    }
    return seen;
  };
  const loaded = async () => { for (let i = 0; i < 50 && page.garage.opens < page.api.info().marker.opens; i++) await new Promise((r) => setTimeout(r, 20)); };
  // (the cab put down in the ring, standing: the page's `still` over `wait`, both on the same tick)
  core.placeCar({ x: GARAGE_MARKER.x, z: GARAGE_MARKER.z, heading });
  const first = run(90);
  const openAt = first.findIndex((b) => b.open);
  assert.ok(openAt >= Math.floor(GARAGE_MARKER.wait * 60) - 1 && openAt < 60, `opened ${openAt} ticks after the cab stood in the ring`);
  await loaded();
  assert.equal(page.garage.opens, 1);
  assert.equal(page.garage.shown, true);
  assert.equal(core.frame().garage, 1);
  // (closed, the cab still in the ring: it does not open again until the cab has been away)
  core.closeGarage(); page.garage.close();
  assert.ok(run(120).every((b) => !b.open));
  // (driven off past `leave`, put back: it opens again)
  const away = route.at(at.s - 30);
  core.placeCar({ x: away.x, z: away.z, heading });
  run(10);
  core.placeCar({ x: GARAGE_MARKER.x, z: GARAGE_MARKER.z, heading });
  const again = run(90);
  assert.ok(again.some((b) => b.open));
  await loaded();
  assert.equal(page.garage.opens, 2);
  assert.equal(core.garage().info().marker.opens, 2);
  // (while the garage is open the drive hears no keys: "the game does not see keys or the gamepad while the garage is open")
  const before = { x: core.car.x, z: core.car.z };
  for (let i = 0; i < 60; i++) core.step({ throttle: 1 });
  assert.ok(Math.hypot(core.car.x - before.x, core.car.z - before.z) < 0.5, 'held while open');
  core.closeGarage();
  for (let i = 0; i < 60; i++) core.step({ throttle: 1 });
  assert.ok(Math.hypot(core.car.x - before.x, core.car.z - before.z) > 1, 'driven once closed');
  assert.deepEqual(page.warnings, []);
});

test('a race on keeps the garage shut, as the page\'s `busy` does', async () => {
  const kept = {};
  const storage = { getItem: (k) => kept[k] ?? null, setItem: (k, v) => { kept[k] = v; } };
  const session = createProgressSession({ storage, meter: createTaximeter(storage) });
  const car = { x: GARAGE_MARKER.x, z: GARAGE_MARKER.z, speed: 0, lateral: 0 };
  let busy = true;
  const page = await gameProgress({ car: () => car, busy: () => busy, ground: () => 0 });
  for (let t = 1; t <= 120; t++) { session.frame(car, busy); page.frame(t * MS); }
  assert.equal(session.isOpen(), false);
  assert.equal(page.garage.opens, 0);
  busy = false;
  for (let t = 121; t <= 240; t++) { session.frame(car, busy); page.frame(t * MS); }
  assert.equal(session.isOpen(), true);
  assert.equal(page.api.info().marker.opens, 1);
  assert.equal(session.info().marker.opens, 1);
});

test('a race at its line tells the rivals\' stories as the game\'s page does, and the upgraded taxi races the game\'s upgraded tune', async () => {
  const core = createDriveCore(sliceText);
  const page = await gameProgress({ car: () => core.car, busy: () => false, ground: () => 0 });
  const g = core.garage();
  for (const id of ['nitro-tank', 'brakes', 'drift-refill']) { assert.equal(g.grant('upgrade', id, 'test'), true); page.api.grant('upgrade', id, 'test'); }
  // (each tune the race asks the garage for, and the race the line reports)
  const tunes = [], races = [];
  const tuneOf = g.raceTune, finished = g.raceFinished;
  g.raceTune = (t) => { const out = tuneOf(t); tunes.push([t, out]); return out; };
  g.raceFinished = (r) => { races.push(r); return finished(r); };
  core.startRace({ rivals: 7, seed: 1 });
  const info = core.raceInfo();
  // (today's meter holds eight bottles, race/boost.mjs; the larger tank one more: catalog.mjs "nine in place of eight")
  assert.equal(BOOST.pips, 8);
  assert.equal(info.boost.pips, 9, 'the larger tank: nine bottles');
  assert.equal(info.boost.max, BOOST.max + BOOST.pip);
  let f, t = 0;
  do { f = core.stepRaceDriver(); t++; } while (!races.length && t < 60 * 260);
  assert.equal(races.length, 1, 'the line reported once');
  assert.ok(tunes.length > 1000);
  const base = activeTune(null, true, 'taxi');
  assert.deepEqual(tuneOf(base), page.hook.raceTune(base));
  for (const [input, out] of tunes.filter((_, i) => i % 97 === 0)) assert.deepEqual(out, page.hook.raceTune(input));
  assert.equal(tunes.at(-1)[1].boostCap, BOOST.max + BOOST.pip);
  assert.ok(Math.abs(tunes.at(-1)[1].brake / tunes.at(-1)[0].brake - 1 / 0.95) < 1e-12);
  // (the same race into the page's hook: the same stories kept, the same rows on the card)
  const race = races[0];
  assert.match(race.id, /^vision-\d+:/);
  assert.deepEqual(race.order.slice().sort(), ['player', ...info.rivals.map((r) => r.key)].sort());
  page.hook.raceFinished(race);
  assert.deepEqual(g.store().rivals, page.api.info().store.rivals);
  assert.deepEqual(g.store().races, page.api.info().store.races);
  assert.deepEqual(g.cardRows(), page.hook.cardRows());
  assert.ok(g.cardRows().length > 0, 'the card has its rows');
  // (two more races with the same rivals behind: the third beat asks for the rematch, on the rival's home course)
  for (const n of [2, 3]) {
    const next = { ...race, id: race.id + ':' + n };
    g.raceFinished(next);
    page.hook.raceFinished(next);
    assert.deepEqual(g.cardRows(), page.hook.cardRows());
  }
  const rows = g.cardRows();
  assert.ok(rows.some(([k, v]) => k === GARAGE_WORDS.rowRematch && / asks · /.test(v)), JSON.stringify(rows));
  assert.deepEqual(g.store().rivals, page.api.info().store.rivals);
  // (the Rivals tab: the offer told, its course named; the drive has no grid for it, so the button only says where)
  g.open('rivals');
  const cards = core.garageText().rivals;
  const offered = cards.filter((c) => c.offer);
  assert.ok(offered.length > 0);
  for (const c of offered) assert.match(c.rematch, /^Rematch ready · /);
  assert.ok(!g.info().focusable.some((id) => id.startsWith('rematch')));
  assert.deepEqual(page.warnings, []);
  await settle();
});

test('a purchase is the game\'s shop: one booking in the taxi\'s one wallet, which the shift on the street has at once and keeps', async () => {
  const core = createDriveCore(sliceText, { traffic: true });
  const wallet = JSON.stringify({ cents: 50000, rides: 4, recent: {} });
  core.startShift({ kept: { [WALLET_KEY]: wallet } });
  assert.equal(core.shiftInfo().wallet.cents, 50000);
  assert.equal(core.openGarage(), true);
  const stores = [];
  const take = () => { for (const e of core.takeEvents()) if (e.type === 'store') stores.push(e.key); };
  take();
  // (the screen's words are the game's: each tile's button as shop-view.js actionFor gives it)
  const text = core.garageText();
  const data = { owned: { paint: ['taxi-yellow'], horn: ['stock'], upgrade: [], car: ['taxi'] }, settings: { closedInDebt: 'all', upgradesOnBoard: false } };
  for (const tile of text.items) assert.deepEqual(tile.action, actionFor(itemOf('paint', tile.id), data, 50000, 'taxi-yellow'));
  assert.equal(text.balanceText, '$500.00');
  assert.equal(text.next, 'You can buy Foghorn now for $100.');
  // (picked: the paint on view on the cab; bought: the booking, the paint owned and chosen, the toast)
  assert.equal(core.garagePress('item:cable-car-red'), true);
  assert.equal(core.garageLoadout().paint.id, 'cable-car-red', 'previewed on the cab');
  assert.equal(core.garageText().label.line, 'Cable car red · preview');
  assert.equal(core.garagePress('main'), true);
  await settle();
  core.step({});
  take();
  const kept = core.shift.kept();
  assert.equal(JSON.parse(kept[WALLET_KEY]).cents, 50000 - itemOf('paint', 'cable-car-red').price);
  assert.equal(JSON.parse(kept[WALLET_KEY]).recent[bookingId(itemOf('paint', 'cable-car-red'))], -itemOf('paint', 'cable-car-red').price);
  assert.equal(core.shiftInfo().wallet.cents, 32000, 'the shift\'s wallet has the purchase in it at once');
  assert.deepEqual(JSON.parse(kept[PROGRESS_KEY]).chosen, { car: 'taxi', paint: 'cable-car-red', horn: 'stock' });
  assert.ok(stores.includes(WALLET_KEY) && stores.includes(PROGRESS_KEY));
  assert.equal(core.garageText().toast, 'Cable car red' + GARAGE_WORDS.isYours);
  // (a booking of the shift's own after it keeps the purchase: one store, as the page's one localStorage)
  core.shift.adjust('tip:test', 500);
  assert.equal(JSON.parse(core.shift.kept()[WALLET_KEY]).cents, 32500);
  // (the same item again: owned, so its button is Use or In use, and no second booking)
  assert.equal(core.garageText().items.find((i) => i.id === 'cable-car-red').action.label, 'In use');
  // (the toast goes after its 2.2 s)
  for (let i = 0; i < Math.ceil(2.2 * 60) + 1; i++) core.step({});
  assert.equal(core.garageText().toast, null);
  core.closeGarage();
  assert.equal(core.garageLoadout().paint.id, 'cable-car-red');
});

test('the garage\'s keys walk its buttons in the page\'s order, the tabs cycle and B goes back', () => {
  const core = createDriveCore(sliceText);
  core.keep({ [WALLET_KEY]: JSON.stringify({ cents: 1000000, rides: 0, recent: {} }) });
  core.openGarage();
  const g = core.garage();
  assert.equal(core.garageText().focus, 'tab:paint');
  assert.deepEqual(g.info().focusable.slice(0, 6), ['back', 'car:taxi', 'tab:paint', 'tab:horn', 'tab:upgrade', 'tab:rivals']);
  assert.deepEqual(g.info().focusable.slice(6), PAINTS.map((p) => 'item:' + p.id));
  core.garageKey('down'); core.garageKey('down'); core.garageKey('down'); core.garageKey('down');
  assert.equal(core.garageText().focus, 'item:taxi-yellow');
  core.garageKey('right');
  core.garageKey('press');
  assert.equal(core.garageText().detail.title, 'Harbor blue');
  assert.ok(g.info().focusable.includes('main'));
  core.garageKey('next');
  assert.equal(core.garageText().tab, 'horn');
  core.garagePress('item:foghorn');
  assert.ok(g.info().focusable.includes('play'));
  core.takeEvents();
  core.garagePress('play');
  assert.deepEqual(core.takeEvents().filter((e) => e.type === 'garage').map((e) => [e.what, e.id]), [['horn', 'foghorn']]);
  core.garageKey('prev'); core.garageKey('prev');
  assert.equal(core.garageText().tab, 'rivals');
  core.garageKey('back');
  assert.equal(core.frame().garage, 0);
});

test('the paint on the livery is apply-loadout.js\'s: the yellow takes the paint at its own shade, the letters and checks keep theirs', () => {
  const stock = linearOf('#f2b51d');
  const blue = linearOf(itemOf('paint', 'harbor-blue').colour);
  // the livery's own yellow: all of the paint, at the yellow's own brightness
  const y = paintTexel(stock, blue, stock);
  for (let i = 0; i < 3; i++) assert.ok(Math.abs(y[i] - blue[i]) < 1e-6);
  // a darker yellow (in the livery's shading): the paint at that shade
  const half = stock.map((v) => v * 0.5), h = paintTexel(half, blue, stock);
  for (let i = 0; i < 3; i++) assert.ok(Math.abs(h[i] - blue[i] * 0.5) < 1e-6);
  // black letters, white checks and a grey (no hue) keep theirs
  for (const c of [[0.01, 0.01, 0.01], [0.9, 0.9, 0.9], [0.2, 0.2, 0.2]]) assert.deepEqual(paintTexel(c, blue, stock), c);
  // a red far from the yellow's hue keeps its own
  assert.deepEqual(paintTexel([0.6, 0.02, 0.02], blue, stock), [0.6, 0.02, 0.02]);
  // the paints as the app lays them: the stock yellow off, a two-tone's top, a pearl's clearcoat
  assert.equal(paintLook('taxi-yellow').on, false);
  assert.equal(paintLook('taxi-yellow').clearcoat, 1);
  assert.deepEqual([paintLook('muni-two-tone').twoTone, paintLook('muni-two-tone').top], [true, '#efe4c8']);
  assert.equal(paintLook('pearl-white').clearcoat, 1);
  assert.equal(paintLook('harbor-blue').clearcoat, null);
  assert.equal(paintLook('nope').id, 'taxi-yellow');
});
