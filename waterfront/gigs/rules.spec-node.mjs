// The gig rules: an event moves a gig, the deal, the swap, the pay, and the record in storage.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DISTRICTS } from './places.mjs';
import { RECENT, RETRY_TICKS, SHOW_TICKS, STORE_KEY, SWAP_TICKS, createGigs, emptyOffer, fold, freshRecord, learn, onOffer, pick, placeFor, readRecord, roll } from './rules.mjs';
import { FIRST_SET, PAY, SIZES, TEMPLATE, TEMPLATES, TYPES, titleOf } from './templates.mjs';

// ---------------------------------------------------------------- helpers
function memory(seed = {}) {
  const data = new Map(Object.entries(seed));
  let writes = 0;
  return { getItem: (k) => (data.has(k) ? data.get(k) : null), setItem(k, v) { writes++; data.set(k, String(v)); }, removeItem: (k) => data.delete(k), writes: () => writes, data };
}
const challenges = [
  { id: 'j1', kind: 'jump', district: 'russian', name: 'Lombard leap', x: -2200, z: -700 },
  { id: 't1', kind: 'trial', district: 'marina', name: 'Marina dash', x: -4800, z: -800 },
  { id: 'd1', kind: 'drift', district: 'soma', name: 'Ballpark ring', x: 380, z: 1870 },
  { id: 'p1', kind: 'photo', district: 'nob', name: 'Cathedral hunt', x: -1740, z: 400 },
  { id: 's1', kind: 'trap', district: 'embarcadero', name: 'Pier trap', x: 0, z: 10 },
  { id: 'v1', kind: 'delivery', district: 'wharf', name: 'Crab run', x: -1400, z: -1460 },
];
/** The whole game, seen from Marina Green. */
const full = () => ({ ...emptyOffer(), flow: true, streets: true, relics: true, challenges, medals: {}, postcardsLeft: 12, daily: true, rematch: true, here: { x: -4700, z: -900 }, blocks: 15000, names: 2400 });
/** The game before this wave: no flow, no streets-driven, no relics. */
const base = () => ({ ...full(), flow: false, streets: false, relics: false });
const gig = (tpl, more = {}) => ({ n: 1, tpl, arg: null, goal: null, need: TEMPLATE[tpl].need, cents: TEMPLATE[tpl].cents, have: 0, seen: [], done: false, show: 0, ...more });
const fare = (more = {}) => ({ type: 'fare', mode: 'drive', cents: 2450, quote: 2450, metres: 900, tripId: 't', ...more });
const race = (more = {}) => ({ type: 'race', course: 'marina', rematch: null, won: false, how: 'line', position: 4, field: 8, seconds: 71, opening: false, ...more });
const medalRun = (more = {}) => ({ type: 'challenge', id: 'j1', kind: 'jump', district: 'russian', score: 800, medal: 'bronze', previousMedal: null, medalUp: true, isNew: true, ...more });
const banked = (more = {}) => ({ type: 'flow', points: 640, cents: 420, moves: 4, chain: 2, top: 'Near miss', counts: { near: 2, drift: 1, air: 1 }, ...more });
const street = (more = {}) => ({ type: 'street', id: 'c100', name: 'Chestnut St', district: 'marina', metres: 120, newName: false, ...more });

/** One event that counts for a gig (a different thing each time `i` goes up). */
function eventFor(g, i) {
  const t = TEMPLATE[g.tpl];
  if (t.type === 'fare') return fare({ cents: 3000, metres: 1200, tripId: 't' + i });
  if (t.type === 'race') return race({ won: true, position: 1, rematch: g.tpl.includes('rematch') ? 'kit' : null });
  if (t.type === 'challenge') return medalRun({ id: 'c' + i, kind: g.tpl === 'pg-kind' ? g.arg : ['jump', 'trial', 'drift', 'photo'][i % 4], district: g.tpl === 'pg-district' ? g.arg : ['russian', 'marina', 'soma', 'nob'][i % 4], medal: 'gold' });
  if (t.type === 'postcard') return { type: 'postcard', id: 'view' + i, page: 'bay', pageDone: false, found: i, total: 40 };
  if (t.type === 'daily') return { type: 'daily', day: '2026-12-13', total: 9000, streak: 1, position: 1 };
  if (t.type === 'flow') return banked({ points: 90000, cents: 1500, moves: 12, chain: 4, counts: { near: 6, drift: 5, air: 4 } });
  if (t.type === 'street') return street({ id: 'c' + i, name: 'Street ' + i, district: g.arg ?? 'mission', newName: true });
  if (t.type === 'district') return { type: 'district', district: g.arg ?? 'mission', percent: g.goal ?? 25 };
  return { type: 'relic', id: 'r' + i, name: 'Relic ' + i, found: i, total: 50 };
}
let made = 0;
/** Play a slot's gig to its end. Returns the events' results. */
function finish(gigs, size) {
  const out = [];
  for (let k = 0; k < 400 && !gigs.slot(size).done; k++) out.push(...gigs.event(eventFor(gigs.slot(size), ++made)));
  assert.ok(gigs.slot(size).done, size + ' can be finished: ' + gigs.slot(size).tpl);
  return out;
}
/** The pay was read: the next deal may fill the slot. */
const shown = (gigs) => gigs.step(SHOW_TICKS, true);
const types = (gigs) => SIZES.map((s) => (gigs.slot(s) ? TEMPLATE[gigs.slot(s).tpl].type : null));
const lcg = (seed) => { let s = seed >>> 0; return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296); };

// ---------------------------------------------------------------- fold
test('fold counts the events that fit, up to what the gig needs', () => {
  let g = gig('fare-4');
  g = fold(g, fare());
  assert.equal(g.have, 1);
  assert.equal(g.done, false);
  g = fold(fold(fold(g, fare()), fare()), fare());
  assert.deepEqual([g.have, g.done], [4, true]);
  // (a finished gig is not moved again)
  assert.equal(fold(g, fare()), g);
});

test('fold leaves the gig as it is, the same object, when an event does not count', () => {
  const g = Object.freeze(gig('fare-4', { have: 2, seen: Object.freeze([]) }));
  assert.equal(fold(g, fare({ mode: 'ride_along' })), g, 'a ride along is not driven');
  assert.equal(fold(g, race()), g, 'another kind of event');
  assert.equal(fold(g, null), g);
  assert.equal(fold(g, {}), g);
  assert.equal(fold(null, fare()), null);
  const odd = { n: 1, tpl: 'no-such-gig', need: 2, cents: 5000, have: 0, seen: [], done: false };
  assert.equal(fold(odd, fare()), odd);
  // (the input is never changed: a frozen gig folds without a throw)
  assert.equal(fold(g, fare()).have, 3);
  assert.equal(g.have, 2);
});

test('fold adds up cash and metres', () => {
  let g = gig('fare-cash-s');
  g = fold(g, fare({ cents: 2450 }));
  assert.deepEqual([g.have, g.done], [2450, false]);
  g = fold(g, fare({ cents: 2450 }));
  assert.deepEqual([g.have, g.done], [3000, true], 'never more than the whole');
  let far = gig('fare-far');
  far = fold(far, fare({ metres: 1500.4 }));
  assert.equal(far.have, 1500);
  // (a fare that paid nothing, or a broken number, adds nothing)
  const same = gig('fare-cash-m', { have: 100 });
  assert.equal(fold(same, fare({ cents: 0 })), same);
  assert.equal(fold(same, fare({ cents: NaN })), same);
  assert.equal(fold(same, fare({ cents: -500 })), same);
});

test('fold keeps the best of one event for a chain gig', () => {
  let g = gig('flow-moves-m');
  g = fold(g, banked({ moves: 4 }));
  assert.equal(g.have, 4);
  assert.equal(fold(g, banked({ moves: 3 })), g, 'a shorter chain changes nothing');
  g = fold(g, banked({ moves: 9 }));
  assert.deepEqual([g.have, g.done], [6, true]);
  let x = gig('flow-x3');
  x = fold(x, banked({ chain: 2.46 }));
  assert.equal(x.have, 2.5);
  x = fold(x, banked({ chain: 3 }));
  assert.equal(x.done, true);
});

test('fold reads the flow\'s moves by type', () => {
  let g = gig('flow-near-m');
  g = fold(g, banked({ counts: { near: 4, drift: 9 } }));
  assert.equal(g.have, 4);
  assert.equal(fold(g, banked({ counts: { drift: 2 } })), g);
  assert.equal(fold(g, banked({ counts: null })), g);
  g = fold(g, banked({ counts: { nearMiss: 20 } }));
  assert.deepEqual([g.have, g.done], [15, true]);
  assert.equal(fold(gig('flow-drift-s'), banked({ counts: { drift: 3, near: 5 } })).have, 3);
  assert.equal(fold(gig('flow-air-s'), banked({ counts: { air: 1, bigAir: 1 } })).have, 2);
});

test('fold counts different things once each', () => {
  let g = gig('pg-kinds-3');
  g = fold(g, medalRun({ kind: 'jump' }));
  assert.equal(fold(g, medalRun({ kind: 'jump', id: 'j2' })), g, 'the same kind again');
  assert.equal(fold(g, medalRun({ kind: 'drift', medal: null })), g, 'no medal');
  g = fold(g, medalRun({ kind: 'drift' }));
  assert.deepEqual([g.have, g.seen], [2, ['jump', 'drift']]);
  g = fold(g, medalRun({ kind: 'photo' }));
  assert.equal(g.done, true);
  let d = gig('pg-districts-3');
  assert.equal(fold(d, medalRun({ district: null })), d, 'a challenge with no district');
  d = fold(fold(d, medalRun({ district: 'russian' })), medalRun({ district: 'russian' }));
  assert.equal(d.have, 1);
  let five = gig('pg-medals-5');
  for (const id of ['a', 'b', 'a', 'c', 'b']) five = fold(five, medalRun({ id }));
  assert.equal(five.have, 3);
});

test('fold: what counts for each kind of gig', () => {
  const moves = (tpl, e, more) => fold(gig(tpl, more), e).have > 0;
  // fares
  assert.equal(moves('fare-long', fare({ metres: 400 })), false);
  assert.equal(moves('fare-long', fare({ metres: 403 })), true, 'a quarter mile');
  assert.equal(moves('fare-long', fare({ metres: 1400, mode: 'ride_along' })), false);
  // races
  assert.equal(moves('race-finish', race({ how: 'line' })), true);
  assert.equal(moves('race-finish', race({ how: 'forfeit' })), false);
  assert.equal(moves('race-finish', race({ how: 'time' })), false);
  assert.equal(moves('race-top3', race({ position: 3 })), true);
  assert.equal(moves('race-top3', race({ position: 4 })), false);
  assert.equal(moves('race-top3', race({ position: 1, rematch: 'kit' })), false, 'a rematch has a field of two');
  assert.equal(moves('race-win', race({ won: true, position: 1 })), true);
  assert.equal(moves('race-win', race({ won: true, how: 'forfeit' })), false);
  assert.equal(moves('race-win', race({ won: false, position: 2 })), false);
  assert.equal(moves('race-rematch', race({ rematch: 'kit' })), true);
  assert.equal(moves('race-rematch', race({ rematch: null })), false);
  assert.equal(moves('race-rematch-win', race({ rematch: 'kit', won: false })), false);
  assert.equal(moves('race-rematch-win', race({ rematch: 'kit', won: true })), true);
  // the Playground
  assert.equal(moves('pg-try', medalRun({ medal: null, isNew: false })), true, 'any finished run');
  assert.equal(moves('pg-best', medalRun({ isNew: false })), false);
  assert.equal(moves('pg-best', medalRun({ isNew: true, medal: null })), true);
  assert.equal(moves('pg-medal', medalRun({ medal: null })), false);
  assert.equal(moves('pg-medal', medalRun({ medal: 'bronze', previousMedal: 'gold' })), true, 'a medal run on an old challenge');
  assert.equal(moves('pg-new-medal', medalRun({ medal: 'silver', previousMedal: 'silver' })), false);
  assert.equal(moves('pg-new-medal', medalRun({ medal: 'silver', previousMedal: 'bronze' })), true);
  assert.equal(moves('pg-new-medal', medalRun({ medal: 'bronze', previousMedal: null })), true);
  assert.equal(moves('pg-gold', medalRun({ medal: 'silver' })), false);
  assert.equal(moves('pg-gold', medalRun({ medal: 'gold' })), true);
  assert.equal(moves('pg-kind', medalRun({ kind: 'drift' }), { arg: 'drift' }), true);
  assert.equal(moves('pg-kind', medalRun({ kind: 'jump' }), { arg: 'drift' }), false);
  assert.equal(moves('pg-district', medalRun({ district: 'soma' }), { arg: 'soma' }), true);
  assert.equal(moves('pg-district', medalRun({ district: 'nob' }), { arg: 'soma' }), false);
  assert.equal(moves('first-medal', medalRun()), true);
  // postcards, today's shift
  assert.equal(moves('postcard-1', { type: 'postcard', id: 'v', page: 'bay', pageDone: false }), true);
  assert.equal(moves('daily-finish', { type: 'daily', day: 'd', total: 1, streak: 1, position: 8 }), true);
  assert.equal(moves('daily-top3', { type: 'daily', day: 'd', total: 1, streak: 1, position: 4 }), false);
  assert.equal(moves('daily-top3', { type: 'daily', day: 'd', total: 1, streak: 1, position: null }), false);
  assert.equal(moves('daily-top3', { type: 'daily', day: 'd', total: 1, streak: 1, position: 2 }), true);
  // streets
  assert.equal(moves('street-blocks-s', street()), true);
  assert.equal(moves('street-names-s', street({ newName: false })), false);
  assert.equal(moves('street-names-s', street({ newName: true })), true);
  assert.equal(moves('street-district-m', street({ district: 'marina' }), { arg: 'marina' }), true);
  assert.equal(moves('street-district-m', street({ district: 'mission' }), { arg: 'marina' }), false);
  assert.equal(moves('street-district-m', street({ district: null }), { arg: 'marina' }), false);
  // districts
  assert.equal(moves('district-any', { type: 'district', district: 'marina', percent: 25 }), true);
  assert.equal(moves('district-quick', { type: 'district', district: 'japantown', percent: 25 }, { arg: 'japantown', goal: 25 }), true);
  assert.equal(moves('district-quick', { type: 'district', district: 'japantown', percent: 25 }, { arg: 'japantown', goal: 50 }), false);
  assert.equal(moves('district-quick', { type: 'district', district: 'chinatown', percent: 100 }, { arg: 'japantown', goal: 25 }), false);
  // relics
  assert.equal(moves('relic-1', { type: 'relic', id: 'r', name: 'Pager', found: 1, total: 50 }), true);
});

// ---------------------------------------------------------------- the generator and the record
test('the generator: the same state gives the same numbers, all in [0, 1)', () => {
  const a = { rng: 12345 }, b = { rng: 12345 }, c = { rng: 12346 };
  const run = (r) => Array.from({ length: 50 }, () => roll(r));
  const xs = run(a);
  assert.deepEqual(xs, run(b));
  assert.notDeepEqual(xs, run(c));
  for (const x of xs) assert.ok(x >= 0 && x < 1);
  assert.ok(new Set(xs).size > 45);
  assert.ok(Number.isInteger(a.rng) && a.rng >= 0 && a.rng <= 0xffffffff);
});

test('a new record: three empty slots, the first set still to deal, the swap free', () => {
  const rec = freshRecord(77);
  assert.deepEqual(rec.slots, { S: null, M: null, L: null });
  assert.equal(rec.first, true);
  assert.equal(rec.key, (77).toString(36));
  assert.deepEqual([rec.done, rec.paidCents, rec.swapAt, rec.serial], [0, 0, 0, 0]);
  // (no seed, a broken seed: still a record)
  for (const seed of [undefined, 0, -5, NaN, 2 ** 40, 'x']) assert.match(freshRecord(seed).key, /^[0-9a-z]+$/);
});

test('a broken record starts fresh and never throws', () => {
  for (const raw of [null, '', 'not json', '{', 'null', '[]', '42', '"gigs"', '{}', '{"v":2,"key":"abc"}', '{"v":1}', '{"v":1,"key":"NO SPACES"}', '{"v":1,"key":5}']) {
    const rec = readRecord(raw, 9);
    assert.deepEqual(rec, freshRecord(9), String(raw));
  }
});

test('a record with bad fields keeps what is good', () => {
  const good = { n: 4, tpl: 'fare-4', arg: null, goal: null, need: 4, cents: 15000, have: 2, seen: [], done: false, show: 0 };
  const raw = JSON.stringify({
    v: 1, key: 'abc', rng: 99, serial: 2, ticks: 1000.7, swapAt: 9e12, swaps: 'many', first: true, taught: 'yes', done: -3, paidCents: 4000.9,
    slots: { S: { n: 5, tpl: 'no-such-gig', need: 3, cents: 5000, have: 1 }, M: good, L: { n: 6, tpl: 'fare-1', need: 1, cents: 5000, have: 0 } },
    recent: { S: ['fare-1', 7, 'no-such-gig', 'fare-2'], M: 'x' }, last: { S: 'fare', M: 'weather' }, sizes: { S: 2, M: -1 },
    log: [{ n: 9, title: 'Finish a fare', size: 'S', cents: 5000 }, { n: 'x' }, null], owed: [{ id: 'gig:abc:9', cents: 5000 }, { id: 'fare:1', cents: 5 }, { id: 'gig:abc:8', cents: -1 }],
    seen: { blocks: 12.9, names: 'x', flows: 3, points: 640, keys: ['near', 5], relics: { found: 2 }, districts: { marina: 25, mission: 'x', nowhere: 400 } },
  });
  const rec = readRecord(raw, 1);
  assert.equal(rec.key, 'abc');
  assert.equal(rec.rng, 99);
  assert.equal(rec.ticks, 1000);
  assert.deepEqual(rec.slots, { S: null, M: good, L: null }, 'an unknown gig and a gig of the wrong size go; the good one stays');
  assert.equal(rec.serial, 9, 'the highest number the record has seen');
  assert.equal(rec.first, false);
  assert.equal(rec.taught, false);
  assert.equal(rec.swapAt, 1000 + SWAP_TICKS, 'the swap is never locked for longer than its rule');
  assert.deepEqual([rec.done, rec.paidCents, rec.swaps], [0, 4000, 0]);
  assert.deepEqual(rec.recent, { S: ['fare-1', 'fare-2'], M: [], L: [] });
  assert.deepEqual(rec.last, { S: 'fare', M: null, L: null });
  assert.deepEqual(rec.sizes, { S: 2, M: 0, L: 0 });
  assert.deepEqual(rec.log, [{ n: 9, title: 'Finish a fare', size: 'S', cents: 5000 }]);
  assert.deepEqual(rec.owed, [{ id: 'gig:abc:9', cents: 5000 }]);
  assert.deepEqual(rec.seen, { blocks: 12, names: 0, flows: 3, points: 640, keys: ['near'], relics: { found: 2, total: 0 }, districts: { marina: 25, nowhere: 100 } });
});

test('a gig that could never finish is not kept', () => {
  const slot = (g) => readRecord(JSON.stringify({ v: 1, key: 'k', slots: { M: { n: 1, tpl: 'fare-4', need: 4, cents: 15000, have: 0, ...g } } }), 1).slots.M;
  assert.ok(slot({}));
  assert.equal(slot({ have: 4 }), null, 'full and not done');
  assert.equal(slot({ have: -1 }), null);
  assert.equal(slot({ have: 'x' }), null);
  assert.equal(slot({ need: 0 }), null);
  assert.equal(slot({ need: Infinity }), null);
  assert.equal(slot({ cents: 0 }), null);
  assert.equal(slot({ cents: 12.5 }), null);
  assert.equal(slot({ n: 0 }), null);
  // (a finished gig was paid: its slot is filled again by the next deal)
  assert.equal(slot({ have: 4, done: true }), null);
});

test('learn: what the events tell for later deals', () => {
  const rec = freshRecord(1);
  assert.equal(learn(rec, fare()), false);
  assert.equal(learn(rec, street({ newName: true })), true);
  learn(rec, street());
  assert.deepEqual([rec.seen.blocks, rec.seen.names], [2, 1]);
  learn(rec, banked({ points: 640, counts: { near: 2, drift: 0, air: 1 } }));
  learn(rec, banked({ points: 300, counts: { near: 1, slide: 1 } }));
  assert.deepEqual([rec.seen.flows, rec.seen.points, rec.seen.keys], [2, 640, ['near', 'air', 'slide']]);
  for (let i = 0; i < 40; i++) learn(rec, banked({ counts: { ['move' + i]: 1 } }));
  assert.equal(rec.seen.keys.length, 16, 'a short list, whatever the flow sends');
  learn(rec, { type: 'relic', id: 'r', name: 'Pager', found: 7, total: 50 });
  assert.deepEqual(rec.seen.relics, { found: 7, total: 50 });
  learn(rec, { type: 'district', district: 'marina', percent: 50 });
  learn(rec, { type: 'district', district: 'marina', percent: 25 });
  assert.equal(rec.seen.districts.marina, 50, 'a milestone is never taken back');
  assert.equal(learn(rec, { type: 'district', district: null, percent: 25 }), false);
});

// ---------------------------------------------------------------- the deal
test('the first set is dealt by hand: two fares, a few new blocks, a Playground medal', () => {
  const gigs = createGigs({ storage: memory(), seed: 5 });
  assert.equal(gigs.step(0), true, 'a new player wants gigs');
  assert.deepEqual(gigs.deal(full()), ['M', 'S', 'L']);
  assert.deepEqual(SIZES.map((s) => gigs.slot(s).tpl), [FIRST_SET.S, FIRST_SET.M, FIRST_SET.L]);
  assert.deepEqual(gigs.info().slots.map((s) => s.title), ['Drive 8 new blocks', 'Finish 2 fares', 'Win a medal in a challenge']);
  assert.deepEqual(gigs.info().slots.map((s) => s.cents), [4000, 12000, 40000]);
  assert.deepEqual(types(gigs), ['street', 'fare', 'challenge']);
  assert.equal(gigs.step(60), false, 'nothing to deal now');
  // (only once: the next S is from the rotation)
  finish(gigs, 'S'); shown(gigs); gigs.deal(full());
  assert.notEqual(gigs.slot('S').tpl, FIRST_SET.S);
  assert.ok(TEMPLATE[gigs.slot('S').tpl].w > 0);
});

test('the first set without this wave\'s other modules: still three gigs of three types', () => {
  for (let seed = 1; seed <= 60; seed++) {
    const gigs = createGigs({ seed });
    gigs.deal(base());
    assert.equal(gigs.slot('M').tpl, 'first-fares');
    assert.equal(new Set(types(gigs)).size, 3, 'seed ' + seed + ': ' + types(gigs));
    assert.ok(!types(gigs).includes(null));
  }
});

test('the same record and the same game give the same deal', () => {
  const play = (seed, reloadAt = -1) => {
    const storage = memory();
    let gigs = createGigs({ storage, seed });
    const seenTitles = [];
    gigs.deal(full());
    const next = lcg(99);
    made = 1000;
    for (let i = 0; i < 40; i++) {
      // (a reload in the middle: the record is read again from storage)
      if (i === reloadAt) { gigs.flush(); gigs = createGigs({ storage, seed: 424242 }); }
      const size = SIZES[Math.floor(next() * 3)];
      if (!gigs.slot(size) || gigs.slot(size).done) { shown(gigs); gigs.deal(full()); }
      finish(gigs, size); shown(gigs); gigs.deal(full());
      seenTitles.push(SIZES.map((s) => gigs.slot(s).tpl + ':' + (gigs.slot(s).arg ?? '')).join(' '));
    }
    return seenTitles;
  };
  const a = play(31);
  assert.deepEqual(play(31), a, 'played twice');
  assert.deepEqual(play(31, 17), a, 'with a reload on the way');
  assert.notDeepEqual(play(32), a, 'another seed, another run of gigs');
  assert.ok(new Set(a.join(' ').split(' ')).size > 25, 'a varied run');
});

test('the three open gigs are always of three types, and a template rests after it leaves its slot', () => {
  for (const [name, offer] of [['the whole game', full], ['the game before this wave', base]]) {
    for (let seed = 1; seed <= 12; seed++) {
      const gigs = createGigs({ seed: seed * 7919 });
      gigs.deal(offer());
      const next = lcg(seed);
      const left = { S: [], M: [], L: [] };
      for (let i = 0; i < 120; i++) {
        const size = SIZES[Math.floor(next() * 3)];
        const old = gigs.slot(size).tpl;
        const moved = finish(gigs, size);
        assert.ok(moved.every((m) => m.size === size), 'an event moves one gig only: the three are of different types');
        shown(gigs);
        assert.deepEqual(gigs.deal(offer()), [size]);
        const g = gigs.slot(size);
        assert.equal(new Set(types(gigs)).size, 3, `${name}, seed ${seed}, deal ${i}: ${types(gigs)}`);
        assert.ok(g.need > 0 && g.have === 0 && !g.done);
        assert.ok(g.cents >= PAY[size][0] && g.cents <= PAY[size][1]);
        assert.ok(titleOf(g).length > 0);
        // (with the whole game on offer there is always another template: none comes back within RECENT deals of its slot)
        left[size].push(old);
        assert.notEqual(g.tpl, old);
        if (name === 'the whole game') assert.ok(!left[size].slice(-RECENT).includes(g.tpl), `${g.tpl} came back at once (${left[size].slice(-RECENT)})`);
      }
    }
  }
});

test('with the whole game on offer a slot changes its type from one gig to the next', () => {
  const gigs = createGigs({ seed: 2024 });
  gigs.deal(full());
  const next = lcg(5);
  let same = 0;
  for (let i = 0; i < 150; i++) {
    const size = SIZES[Math.floor(next() * 3)];
    const before = TEMPLATE[gigs.slot(size).tpl].type;
    finish(gigs, size); shown(gigs); gigs.deal(full());
    if (TEMPLATE[gigs.slot(size).tpl].type === before) same++;
  }
  assert.equal(same, 0);
});

test('every template of the rotation is dealt sooner or later, and every type', () => {
  const seenTpl = new Set(), seenType = new Set();
  for (let seed = 1; seed <= 6; seed++) {
    const gigs = createGigs({ seed: seed * 104729 });
    // (the flow's moves were seen, so the gigs about one move are on offer)
    gigs.event(banked({ points: 900 })); gigs.event(banked()); gigs.event(banked());
    gigs.deal(full());
    const next = lcg(seed + 50);
    for (let i = 0; i < 500; i++) {
      const size = SIZES[Math.floor(next() * 3)];
      finish(gigs, size); shown(gigs); gigs.deal(full());
      for (const s of SIZES) { seenTpl.add(gigs.slot(s).tpl); seenType.add(TEMPLATE[gigs.slot(s).tpl].type); }
    }
  }
  const never = TEMPLATES.filter((t) => t.w > 0 && !seenTpl.has(t.id)).map((t) => t.id);
  assert.deepEqual(never, []);
  assert.deepEqual([...seenType].sort(), [...TYPES].sort());
});

test('nothing is dealt that the game cannot give', () => {
  // (no Playground medal left to better, the album full, no rematch open, today's shift not loaded, relics all found, the city driven)
  const offer = { ...full(), medals: Object.fromEntries(challenges.map((c) => [c.id, 'gold'])), postcardsLeft: 0, rematch: false, daily: false };
  const gigs = createGigs({ seed: 8 });
  gigs.event({ type: 'relic', id: 'r50', name: 'Last one', found: 50, total: 50 });
  for (const d of DISTRICTS) gigs.event({ type: 'district', district: d.id, percent: 100 });
  gigs.deal(offer);
  const next = lcg(3);
  const dealt = new Set();
  for (let i = 0; i < 300; i++) {
    const size = SIZES[Math.floor(next() * 3)];
    finish(gigs, size); shown(gigs); gigs.deal(offer);
    for (const s of SIZES) dealt.add(gigs.slot(s).tpl);
  }
  for (const id of dealt) {
    const t = TEMPLATE[id];
    assert.ok(!['postcard', 'daily', 'relic', 'street', 'district'].includes(t.type), id);
    assert.ok(!['pg-new-medal', 'race-rematch', 'race-rematch-win'].includes(id), id);
  }
  assert.ok(dealt.size > 12);
});

test('a slot is never left empty while anything is on offer, even with fares and races alone', () => {
  const gigs = createGigs({ seed: 3 });
  gigs.deal(emptyOffer());
  const next = lcg(11);
  for (let i = 0; i < 60; i++) {
    assert.ok(SIZES.every((s) => gigs.slot(s)), 'deal ' + i);
    const size = SIZES[Math.floor(next() * 3)];
    finish(gigs, size); shown(gigs); gigs.deal(emptyOffer());
  }
});

test('pick: the rules give way in order when the game has little on offer', () => {
  const rec = freshRecord(4);
  rec.first = false;
  // (the other two slots hold a fare and a challenge; with the game before this wave a small gig has those two types only)
  rec.slots.M = gig('fare-4');
  rec.slots.L = gig('pg-gold', { n: 2 });
  const g = pick(rec, 'S', base());
  assert.ok(g, 'a gig of a type already open is better than an empty slot');
  assert.ok(['fare', 'challenge'].includes(TEMPLATE[g.tpl].type));
  // (so a medium gig is never a challenge while the large one is a fare: the small slot keeps a type of its own)
  for (let seed = 1; seed <= 40; seed++) {
    const r = freshRecord(seed);
    r.first = false;
    r.slots.S = gig('pg-try');
    r.slots.L = gig('fare-12', { n: 2 });
    assert.notEqual(TEMPLATE[pick(r, 'M', base()).tpl].type, 'challenge', 'seed ' + seed);
    assert.notEqual(TEMPLATE[pick(r, 'M', base()).tpl].type, 'fare', 'seed ' + seed);
  }
  // (onOffer leaves out what is dealt by hand)
  assert.ok(!onOffer('S', full(), rec.seen).some((c) => c.t.w === 0));
  assert.equal(pick(rec, 'S', { ...emptyOffer(), get challenges() { throw new Error('a broken hook'); } }) !== null, true, 'an offer that throws costs only the gigs that asked');
});

// ---------------------------------------------------------------- done and paid
test('a finished gig is paid in the record at once, shows its pay, then the next gig takes its slot', () => {
  const storage = memory();
  const gigs = createGigs({ storage, seed: 12 });
  gigs.deal(full());
  const writes = storage.writes();
  assert.deepEqual(gigs.event(fare()), [{ size: 'M', gig: gigs.slot('M'), done: false }]);
  assert.equal(gigs.slot('M').have, 1);
  assert.equal(storage.writes(), writes, 'a step of progress waits for the next write');
  assert.equal(gigs.dirty(), true);
  const [end] = gigs.event(fare());
  assert.deepEqual([end.size, end.done, end.gig.done], ['M', true, true]);
  assert.equal(storage.writes(), writes + 1, 'a finished gig is written at once');
  const saved = JSON.parse(storage.getItem(STORE_KEY));
  assert.deepEqual([saved.done, saved.paidCents, saved.sizes.M], [1, 12000, 1]);
  assert.deepEqual(gigs.totals(), { done: 1, paidCents: 12000, sizes: { S: 0, M: 1, L: 0 }, swaps: 0 });
  assert.deepEqual(gigs.log(), [{ n: 1, title: 'Finish 2 fares', size: 'M', cents: 12000 }]);
  const id = gigs.payId(end.gig);
  assert.match(id, /^gig:[0-9a-z]+:1$/);
  assert.deepEqual(gigs.owed(), [{ id, cents: 12000 }]);
  assert.deepEqual(gigs.info().slots.find((s) => s.size === 'M'), { id, size: 'M', title: 'Finish 2 fares', have: 2, need: 2, cents: 12000, done: true, tpl: 'first-fares', type: 'fare', arg: null });
  // (another fare does not move a finished gig)
  assert.deepEqual(gigs.event(fare()), []);
  // (the pay shows for five seconds of play on the HUD; while the HUD is held it waits)
  assert.equal(gigs.step(SHOW_TICKS - 1, true), false);
  assert.deepEqual(gigs.deal(full()), []);
  assert.equal(gigs.step(600, false), false, 'held: the pay is not read');
  assert.equal(gigs.step(1, true), true);
  assert.deepEqual(gigs.deal(full()), ['M']);
  const next = gigs.slot('M');
  assert.deepEqual([next.n, next.have, next.done], [4, 0, false]);
  assert.notEqual(TEMPLATE[next.tpl].type, 'fare');
  assert.equal(gigs.step(10, true), false);
  // (the wallet booked it)
  assert.equal(gigs.settled(id), true);
  assert.equal(gigs.settled(id), false);
  assert.deepEqual(gigs.owed(), []);
});

test('every pay line has its own id, for ever', () => {
  const storage = memory();
  let gigs = createGigs({ storage, seed: 77 });
  gigs.deal(full());
  const ids = new Set();
  const next = lcg(8);
  for (let i = 0; i < 200; i++) {
    if (i % 40 === 39) { gigs.flush(); gigs = createGigs({ storage, seed: 1 }); gigs.deal(full()); }
    const size = SIZES[Math.floor(next() * 3)];
    const [end] = finish(gigs, size).filter((m) => m.done);
    const id = gigs.payId(end.gig);
    assert.ok(!ids.has(id), id + ' twice');
    ids.add(id);
    shown(gigs); gigs.deal(full());
  }
  assert.equal(ids.size, 200);
  assert.equal(gigs.totals().done, 200);
  // (another player's record: other ids)
  const other = createGigs({ seed: 78 });
  other.deal(full());
  assert.notEqual(other.payId(other.slot('M')).split(':')[1], gigs.payId(gigs.slot('M')).split(':')[1]);
  // (the list of pay to book stays short even when the wallet never answers)
  assert.ok(gigs.owed().length <= 12);
});

test('an event moves the record\'s knowledge even when no gig counts it', () => {
  const gigs = createGigs({ seed: 2 });
  gigs.deal(base());
  assert.deepEqual(gigs.event(street({ newName: true })), []);
  assert.equal(gigs.record().seen.blocks, 1);
  assert.equal(gigs.dirty(), true);
  assert.deepEqual(gigs.event(null), []);
  assert.deepEqual(gigs.event({}), []);
  assert.deepEqual(gigs.event({ type: 'rank', rank: 2, title: 'Fog Pilot', xp: 500 }), []);
});

// ---------------------------------------------------------------- the swap
test('one swap for every ten minutes of play, the first at once', () => {
  const gigs = createGigs({ storage: memory(), seed: 21 });
  gigs.deal(full());
  assert.equal(gigs.swapIn(), 0);
  gigs.event(fare());
  const old = gigs.slot('M');
  const done = gigs.swap('M', full());
  assert.equal(done.ok, true);
  assert.equal(gigs.slot('M'), done.gig);
  assert.notEqual(done.gig.tpl, old.tpl);
  assert.notEqual(TEMPLATE[done.gig.tpl].type, 'fare', 'another kind of thing to do');
  assert.deepEqual([done.gig.have, done.gig.n], [0, 4]);
  assert.equal(new Set(types(gigs)).size, 3);
  assert.equal(gigs.swapIn(), SWAP_TICKS);
  assert.equal(gigs.info().swapIn, SWAP_TICKS);
  assert.deepEqual(gigs.totals(), { done: 0, paidCents: 0, sizes: { S: 0, M: 0, L: 0 }, swaps: 1 }, 'a swap pays nothing');
  assert.deepEqual(gigs.swap('S', full()), { ok: false, why: 'wait' });
  gigs.step(SWAP_TICKS - 1);
  assert.equal(gigs.swapIn(), 1);
  assert.equal(gigs.swap('S', full()).ok, false);
  gigs.step(1);
  assert.equal(gigs.swapIn(), 0);
  assert.equal(gigs.swap('S', full()).ok, true);
  // (the swapped template rests like a finished one)
  assert.ok(gigs.record().recent.M.includes(old.tpl));
});

test('a swap needs an open gig, and never hands the same gig back', () => {
  const gigs = createGigs({ seed: 5 });
  assert.deepEqual(gigs.swap('M', full()), { ok: false, why: 'gone' }, 'an empty slot');
  gigs.deal(full());
  finish(gigs, 'M');
  assert.deepEqual(gigs.swap('M', full()), { ok: false, why: 'gone' }, 'a finished gig');
  assert.equal(gigs.swapIn(), 0, 'a refused swap is not used up');
  // (fares and races alone: a small gig is a fare, and a swap gives another fare gig)
  for (let seed = 1; seed <= 30; seed++) {
    const few = createGigs({ seed });
    few.deal(emptyOffer());
    const before = few.slot('S');
    const out = few.swap('S', emptyOffer());
    assert.equal(out.ok, true);
    assert.notEqual(out.gig.tpl, before.tpl);
  }
});

// ---------------------------------------------------------------- storage
test('progress survives a reload', () => {
  const storage = memory();
  const gigs = createGigs({ storage, seed: 40 });
  gigs.deal(full());
  gigs.event(fare());
  for (let i = 0; i < 3; i++) gigs.event(street({ id: 'c' + i }));
  gigs.step(5000);
  gigs.swap('L', full());
  gigs.teach();
  gigs.flush();
  const again = createGigs({ storage, seed: 999 });
  assert.deepEqual(again.record(), gigs.record());
  assert.deepEqual(again.info(), gigs.info());
  assert.deepEqual([again.slot('M').have, again.slot('S').have], [1, 3]);
  assert.equal(again.swapIn(), SWAP_TICKS);
  assert.equal(again.taught(), true);
  assert.equal(again.step(0), false, 'three open gigs: nothing to deal');
  assert.equal(again.dirty(), false);
});

test('a gig finished just before a reload is paid once and its slot is filled again', () => {
  const storage = memory();
  const gigs = createGigs({ storage, seed: 41 });
  gigs.deal(full());
  gigs.event(fare()); gigs.event(fare());
  const [owed] = gigs.owed();
  const again = createGigs({ storage, seed: 1 });
  assert.equal(again.slot('M'), null);
  assert.deepEqual(again.totals().done, 1);
  assert.deepEqual(again.owed(), [owed], 'the pay line is still to be booked, under the same id');
  assert.equal(again.step(0), true);
  assert.deepEqual(again.deal(full()), ['M']);
  assert.equal(again.slot('M').n, 4);
  assert.notEqual(again.slot('M').tpl, 'first-fares');
  assert.deepEqual(again.event(fare({ tripId: 'late' })).filter((m) => m.done), []);
});

test('no storage, or a storage that refuses: the gigs work for the session', () => {
  const none = createGigs({ storage: null, seed: 6 });
  none.deal(full());
  none.event(fare()); none.event(fare());
  assert.equal(none.totals().done, 1);
  assert.equal(none.flush(), false);
  const broken = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('full'); } };
  const gigs = createGigs({ storage: broken, seed: 6 });
  assert.deepEqual(gigs.deal(full()), ['M', 'S', 'L']);
  gigs.event(fare()); gigs.event(fare());
  assert.equal(gigs.totals().paidCents, 12000);
  assert.equal(gigs.flush(), false);
  assert.equal(gigs.swap('S', full()).ok, true);
});

test('a gig whose template is gone in a later build leaves its slot, and the next deal fills it', () => {
  const storage = memory();
  const gigs = createGigs({ storage, seed: 9 });
  gigs.deal(full());
  gigs.event(fare());
  gigs.flush();
  const rec = JSON.parse(storage.getItem(STORE_KEY));
  rec.slots.S.tpl = 'gone-in-a-later-build';
  storage.setItem(STORE_KEY, JSON.stringify(rec));
  const again = createGigs({ storage, seed: 1 });
  assert.equal(again.slot('S'), null);
  assert.equal(again.slot('M').have, 1, 'the others keep their progress');
  assert.equal(again.step(1), true);
  assert.deepEqual(again.deal(full()), ['S']);
  assert.equal(new Set(types(again)).size, 3);
  assert.equal(again.step(RETRY_TICKS + 1), false, 'full slots do not ask');
  // (a game whose hooks all throw still has fares to offer: no slot stays empty)
  const nothing = new Proxy({}, { get() { throw new Error('nothing here'); } });
  assert.equal(createGigs({ seed: 9 }).deal(nothing).length, 3);
});

test('info is what the tests and the panel read', () => {
  const gigs = createGigs({ seed: 15 });
  assert.deepEqual(gigs.info(), { slots: [], done: 0, paidCents: 0, swapIn: 0 });
  gigs.deal(full());
  const info = gigs.info();
  assert.deepEqual(info.slots.map((s) => s.size), ['S', 'M', 'L']);
  for (const s of info.slots) {
    for (const key of ['id', 'size', 'title', 'have', 'need', 'cents', 'done']) assert.ok(key in s, key);
    assert.match(s.id, /^gig:[0-9a-z]+:\d+$/);
  }
  assert.equal(gigs.version() > 0, true);
  const v = gigs.version();
  gigs.event(fare());
  assert.equal(gigs.version(), v + 1, 'a view draws again when a gig moved');
  gigs.event(race());
  assert.equal(gigs.version(), v + 1);
});

// ---------------------------------------------------------------- where a gig is
test('placeFor: the nearest challenge that can still count, or the district\'s own street', () => {
  const offer = { ...full(), medals: { t1: 'gold' } };
  // (Marina Green: the Marina's trial is nearest, and it is gold already)
  assert.deepEqual(placeFor(gig('pg-medal'), offer), { id: 'j1', name: 'Lombard leap' });
  assert.deepEqual(placeFor(gig('pg-medal'), full()), { id: 't1', name: 'Marina dash' });
  assert.deepEqual(placeFor(gig('pg-kind', { arg: 'drift' }), offer), { id: 'd1', name: 'Ballpark ring' });
  assert.deepEqual(placeFor(gig('pg-district', { arg: 'marina' }), offer), { id: 't1', name: 'Marina dash' }, 'the only one there, gold or not');
  assert.equal(placeFor(gig('pg-kind', { arg: 'hover' }), offer), null);
  // (three kinds: a kind that was counted does not come again)
  assert.deepEqual(placeFor(gig('pg-kinds-3', { seen: ['trial', 'jump'] }), full()), { id: 'p1', name: 'Cathedral hunt' });
  assert.deepEqual(placeFor(gig('street-district-m', { arg: 'japantown' }), full()), { x: -3577, z: 1166, name: 'Japantown' });
  assert.deepEqual(placeFor(gig('district-named', { arg: 'haight-ashbury', goal: 25 }), full()), { x: -4511, z: 3013, name: 'Haight Ashbury' });
  for (const tpl of ['fare-4', 'race-win', 'flow-x3', 'street-blocks-m', 'district-any', 'relic-1', 'postcard-1', 'daily-finish']) assert.equal(placeFor(gig(tpl), full()), null, tpl);
  assert.equal(placeFor(gig('pg-medal', { done: true }), full()), null);
  assert.equal(placeFor(gig('pg-medal'), emptyOffer()), null);
  assert.equal(placeFor(null, full()), null);
});
