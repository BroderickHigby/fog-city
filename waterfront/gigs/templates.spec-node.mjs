// The gig templates: every one is a well-formed, plainly worded order in the agreed pay scale, and each
// knows when the game can offer it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_EVENTS } from '../game-events.mjs';
import { count as uiCount, money } from '../loops/ui.js';
import { DISTRICTS, PLAYGROUND_DISTRICTS, PLAYGROUND_KINDS } from './places.mjs';
import { emptyOffer, variantsOf } from './rules.mjs';
import { AIR, DRIFT, FIRST_SET, NEAR, PAY, SIZES, TEMPLATE, TEMPLATES, TYPES, TYPE_WEIGHT, count, dollars, howOf, keySum, leadOf, progressText, progressWords, roundNice, share, titleOf } from './templates.mjs';

const rotation = TEMPLATES.filter((t) => t.w > 0);
const challenges = [
  { id: 'j1', kind: 'jump', district: 'russian', name: 'Lombard leap', x: -2200, z: -700 },
  { id: 't1', kind: 'trial', district: 'marina', name: 'Marina dash', x: -4800, z: -800 },
  { id: 'd1', kind: 'drift', district: 'soma', name: 'Ballpark ring', x: 380, z: 1870 },
  { id: 'p1', kind: 'photo', district: 'nob', name: 'Cathedral hunt', x: -1740, z: 400 },
  { id: 's1', kind: 'trap', district: 'embarcadero', name: 'Pier trap', x: 0, z: 10 },
];
/** A game with everything in it, seen from Marina Green. */
const full = () => ({ ...emptyOffer(), flow: true, streets: true, relics: true, challenges, medals: {}, postcardsLeft: 12, daily: true, rematch: true, here: { x: -4700, z: -900 }, blocks: 15000, names: 2400 });
const seenAll = () => ({ blocks: 0, names: 0, flows: 5, points: 800, keys: ['near', 'drift', 'air'], relics: { found: 0, total: 50 }, districts: {} });
const on = (id, offer, seen = seenAll()) => variantsOf(TEMPLATE[id], offer, seen);
/** Every gig a template can make with this offer: one per thing it may name. */
const gigsOf = (t, offer = full(), seen = seenAll()) => variantsOf({ ...t, near: 0 }, offer, seen).map((v) => ({ tpl: t.id, arg: v.arg ?? null, goal: v.goal ?? null, need: v.need ?? t.need, have: 0 }));

test('at least 36 templates, over every event a gig can count and every size', () => {
  assert.ok(rotation.length >= 36, rotation.length + ' in the rotation');
  assert.deepEqual([...new Set(rotation.map((t) => t.type))].sort(), [...TYPES].sort());
  for (const type of TYPES) assert.ok(GAME_EVENTS.includes(type), type + ' is an event of the game');
  for (const size of SIZES) assert.ok(rotation.filter((t) => t.size === size).length >= 8, size);
  assert.equal(new Set(TEMPLATES.map((t) => t.id)).size, TEMPLATES.length, 'ids are unique');
});

test('each template is whole: size, type, pay in the scale, a rule that can count', () => {
  for (const t of TEMPLATES) {
    assert.ok(SIZES.includes(t.size) && TYPES.includes(t.type), t.id);
    const [low, high] = PAY[t.size];
    assert.ok(t.cents >= low && t.cents <= high && t.cents % 1000 === 0, `${t.id} pays ${dollars(t.cents)}`);
    assert.ok(Number.isInteger(t.need) && t.need >= 0, t.id);
    assert.ok(['count', 'sum', 'best', 'keys', 'distinct'].includes(t.rule), t.id);
    if (t.rule === 'sum' || t.rule === 'best' || t.rule === 'distinct') assert.equal(typeof t.field, 'string', t.id + ' counts a field');
    if (t.rule === 'keys') assert.ok(t.keys instanceof RegExp, t.id);
    assert.ok(['count', 'cents', 'metres', 'times'].includes(t.unit), t.id);
    assert.ok(t.w >= 0 && typeof t.when === 'function' && typeof t.on === 'function', t.id);
    assert.equal(TEMPLATE[t.id], t);
  }
});

test('a larger gig of a kind asks more and pays more', () => {
  const ladder = (ids) => ids.map((id) => TEMPLATE[id]);
  for (const ids of [['fare-1', 'fare-4', 'fare-12'], ['fare-cash-s', 'fare-cash-m', 'fare-cash-l'], ['flow-moves-s', 'flow-moves-m', 'flow-moves-l'], ['flow-tips-s', 'flow-tips-m', 'flow-tips-l'],
    ['street-blocks-s', 'street-blocks-m', 'street-blocks-l'], ['street-names-s', 'street-names-m', 'street-names-l'], ['street-district-s', 'street-district-m', 'street-district-l']]) {
    const [s, m, l] = ladder(ids);
    assert.ok(s.need < m.need && m.need < l.need && s.cents < m.cents && m.cents < l.cents, ids.join(' < '));
    assert.deepEqual([s.size, m.size, l.size], ['S', 'M', 'L']);
  }
});

test('the weights name exactly the types each size has templates for', () => {
  for (const size of SIZES) {
    const have = [...new Set(rotation.filter((t) => t.size === size).map((t) => t.type))].sort();
    assert.deepEqual(Object.keys(TYPE_WEIGHT[size]).sort(), have, size);
    for (const w of Object.values(TYPE_WEIGHT[size])) assert.ok(w > 0);
  }
});

test('the first set is dealt by hand only: a fare, a few streets, a Playground medal', () => {
  const first = SIZES.map((size) => TEMPLATE[FIRST_SET[size]]);
  assert.deepEqual(first.map((t) => t.size), [...SIZES]);
  assert.deepEqual(first.map((t) => t.type), ['street', 'fare', 'challenge']);
  for (const t of first) assert.equal(t.w, 0, t.id);
  // (easy: each asks less than the smallest gig of its kind in the rotation, or pays the least of its size)
  assert.ok(TEMPLATE['first-blocks'].need < TEMPLATE['street-blocks-s'].need);
  assert.ok(TEMPLATE['first-fares'].need < TEMPLATE['fare-4'].need);
  assert.equal(TEMPLATE['first-medal'].cents, PAY.L[0]);
});

test('every title is a plain order, short, with nothing missing', () => {
  const order = /^(Finish|Earn|Drive|Win|Race|Take|Bank|Set|Find|Reach) /;
  let titles = 0;
  for (const t of TEMPLATES) {
    const gigs = gigsOf(t);
    assert.ok(gigs.length >= 1, t.id + ' is on offer in a full game');
    for (const g of gigs) {
      const title = titleOf(g);
      titles++;
      assert.match(title, order, t.id);
      assert.ok(title.length <= 46, `${t.id}: "${title}" is ${title.length} long`);
      assert.doesNotMatch(title, /collect|objective|quest/i, t.id);
      assert.doesNotMatch(title, /undefined|null|NaN|\bXP\b|  /, t.id);
      const how = howOf(g);
      assert.ok(how === null || (how.length > 10 && how.length <= 110 && !/undefined|null|NaN/.test(how)), `${t.id}: "${how}"`);
    }
  }
  assert.ok(titles > 150, titles + ' titles read');
  assert.equal(titleOf({ tpl: 'no-such-gig' }), '');
  assert.equal(titleOf(null), '');
  assert.equal(howOf({ tpl: 'no-such-gig' }), null);
});

test('a gig that names a place says it as the map does', () => {
  assert.equal(titleOf({ tpl: 'street-district-m', arg: 'mission', need: 20 }), 'Drive 20 new blocks in the Mission');
  assert.equal(titleOf({ tpl: 'street-district-l', arg: 'nob-hill', need: 80 }), 'Drive 80 new blocks on Nob Hill');
  assert.equal(titleOf({ tpl: 'street-district-s', arg: 'south-of-market', need: 8 }), 'Drive 8 new blocks South of Market');
  assert.equal(titleOf({ tpl: 'district-quick', arg: 'japantown', goal: 25, need: 1 }), 'Drive 25% of Japantown');
  assert.equal(titleOf({ tpl: 'district-named', arg: 'haight-ashbury', goal: 100, need: 1 }), 'Drive all of Haight Ashbury');
  assert.equal(titleOf({ tpl: 'pg-district', arg: 'russian', need: 1 }), 'Win a medal on Russian Hill');
  assert.equal(titleOf({ tpl: 'pg-district', arg: 'wharf', need: 1 }), 'Win a medal at Fisherman\'s Wharf');
  assert.equal(titleOf({ tpl: 'pg-kind', arg: 'drift', need: 1 }), 'Win a medal in a drift zone');
  assert.equal(titleOf({ tpl: 'pg-kind', arg: 'photo', need: 1 }), 'Win a medal on a photo hunt');
  assert.equal(titleOf({ tpl: 'fare-cash-m', need: 10000 }), 'Earn $100 in fares');
  assert.equal(titleOf({ tpl: 'fare-far', need: 4024 }), 'Drive riders 2.5 miles in all');
  assert.equal(titleOf({ tpl: 'flow-points', need: 1500 }), 'Bank 1,500 points in one chain');
  // (a place the tables do not know still makes a sentence)
  assert.equal(titleOf({ tpl: 'pg-kind', arg: 'hover', need: 1 }), 'Win a medal in the Playground');
  assert.equal(titleOf({ tpl: 'street-district-m', arg: 'atlantis', need: 20 }), 'Drive 20 new blocks in that district');
  assert.equal(Object.keys(PLAYGROUND_DISTRICTS).length, 11);
  assert.equal(Object.keys(PLAYGROUND_KINDS).length, 6);
});

test('money and counts read as the panel writes them', () => {
  for (const cents of [0, 5, 99, 100, 1250, 4000, 12345, 100000, 1234567, -250, -100000]) assert.equal(dollars(cents), money(cents), String(cents));
  for (const n of [0, 7, 999, 1000, 15671, 1234567]) assert.equal(count(n), uiCount(n), String(n));
  assert.equal(dollars(NaN), '$0');
});

test('progress as the HUD writes it', () => {
  assert.equal(progressText({ tpl: 'street-names-m', need: 20, have: 4 }), '4/20');
  assert.equal(progressText({ tpl: 'street-blocks-l', need: 200, have: 0 }), '0/200');
  assert.equal(progressText({ tpl: 'fare-cash-m', need: 10000, have: 4275 }), '$42/$100');
  assert.equal(progressText({ tpl: 'fare-far', need: 4024, have: 1349 }), '0.8/2.5 mi');
  assert.equal(progressText({ tpl: 'fare-far', need: 4024, have: 4000 }), '2.4/2.5 mi', 'not done until it is driven');
  assert.equal(progressText({ tpl: 'fare-far', need: 4024, have: 4024 }), '2.5/2.5 mi');
  assert.equal(progressText({ tpl: 'flow-x3', need: 3, have: 2 }), '×2/×3');
  assert.equal(progressText({ tpl: 'flow-x3', need: 3, have: 0 }), '×1/×3');
  assert.equal(progressText({ tpl: 'flow-x3', need: 3, have: 2.5 }), '×2.5/×3');
  assert.equal(progressText({ tpl: 'flow-points', need: 1500, have: 900 }), '900/1,500');
  // (one step: no count to show)
  assert.equal(progressText({ tpl: 'fare-1', need: 1, have: 0 }), '');
  assert.equal(progressText({ tpl: 'pg-gold', need: 1, have: 1 }), '');
  // (never more than the whole, never less than nothing)
  assert.equal(progressText({ tpl: 'fare-4', need: 4, have: 9 }), '4/4');
  assert.equal(progressText({ tpl: 'fare-4', need: 4, have: -2 }), '0/4');
  assert.equal(progressText({ tpl: 'no-such-gig', need: 4, have: 1 }), '');
  assert.equal(progressWords({ tpl: 'street-names-m', need: 20, have: 4 }), '4 of 20');
  assert.equal(progressWords({ tpl: 'fare-cash-m', need: 10000, have: 4275 }), '$42 of $100');
  assert.equal(share({ need: 20, have: 5 }), 0.25);
  assert.equal(share({ need: 20, have: 50 }), 1);
  assert.equal(share({ need: 0, have: 1 }), 0);
  assert.equal(share(null), 0);
});

test('helpers: a round target, and the flow\'s moves read by what their key says', () => {
  assert.equal(roundNice(37), 35);
  assert.equal(roundNice(612), 600);
  assert.equal(roundNice(1487), 1500);
  assert.equal(roundNice(18200), 18000);
  assert.equal(roundNice(1), 5);
  assert.equal(keySum({ near: 3, drift: 2, air: 1 }, /near|miss|close/i), 3);
  assert.equal(keySum({ nearMiss: 2, closeCall: 1, bigAir: 4 }, /near|miss|close/i), 3);
  assert.equal(keySum({ near: -3, drift: 'x' }, /near|drift/i), 0);
  assert.equal(keySum(null, /near/), 0);
  // (the words of a key, whatever its spelling; a word inside another word is not the move)
  assert.equal(keySum({ near: 1, nearMiss: 2, near_miss: 3, 'close-shave': 4, thread: 9 }, NEAR), 10);
  assert.equal(keySum({ drift: 1, drift2: 2, longDrift: 3, powerslide: 9 }, DRIFT), 6);
  assert.equal(keySum({ air: 1, bigAir: 2, big_air: 3, AIR: 4, jumps: 5, hairpin: 9, airtime: 6, landing: 9, flair: 9 }, AIR), 21);
});

test('a small Playground gig needs a challenge it can measure: one with no place is not close by', () => {
  const noPlace = { ...full(), challenges: [{ id: 'x1', kind: 'jump', district: 'russian', name: 'Somewhere', x: null, z: null }], here: { x: 0, z: 0 } };
  assert.equal(on('pg-try', noPlace).length, 0, 'a challenge with no place is not at the Ferry Building');
  assert.equal(on('pg-medal', noPlace).length, 1, 'a medal anywhere is still on offer');
});

// ---------------------------------------------------------------- never offer what cannot be done
test('with nothing but the cab, only fares and races are on offer', () => {
  const offered = TEMPLATES.filter((t) => variantsOf(t, emptyOffer(), seenAll()).length).map((t) => t.type);
  assert.deepEqual([...new Set(offered)].sort(), ['fare', 'race']);
  assert.equal(on('race-rematch', emptyOffer()).length, 0);
  assert.equal(on('race-rematch-win', emptyOffer()).length, 0);
  assert.equal(on('race-rematch', { ...emptyOffer(), rematch: true }).length, 1);
});

test('Playground gigs: only with challenges, a small one only with a challenge close by, a new medal only while one is left', () => {
  const none = { ...full(), challenges: [] };
  for (const t of TEMPLATES.filter((x) => x.type === 'challenge')) assert.equal(variantsOf(t, none, seenAll()).length, 0, t.id);
  // (Marina Green: the Marina's trial is 140 m away)
  assert.equal(on('pg-try', full()).length, 1);
  assert.equal(on('pg-best', full()).length, 1);
  // (out in the Sunset the nearest challenge is kilometres away: no two-minute gig there)
  const far = { ...full(), here: { x: -8700, z: 5300 } };
  assert.equal(on('pg-try', far).length, 0);
  assert.equal(on('pg-best', far).length, 0);
  assert.equal(on('pg-medal', far).length, 1);
  assert.equal(on('pg-try', { ...full(), here: null }).length, 1);
  const allGold = { ...full(), medals: Object.fromEntries(challenges.map((c) => [c.id, 'gold'])) };
  assert.equal(on('pg-new-medal', allGold).length, 0);
  assert.equal(on('pg-new-medal', { ...allGold, medals: { ...allGold.medals, d1: 'silver' } }).length, 1);
  // (a gold run on a gold challenge still counts for "Win a gold medal")
  assert.equal(on('pg-gold', allGold).length, 1);
  // (three kinds, five challenges, three districts: only when the Playground has that many)
  const two = { ...full(), challenges: challenges.slice(0, 2) };
  assert.equal(on('pg-kinds-3', two).length, 0);
  assert.equal(on('pg-districts-3', two).length, 0);
  assert.equal(on('pg-medals-5', two).length, 0);
  assert.equal(on('pg-medals-5', full()).length, 1);
});

test('a Playground gig names the kinds and districts that are there, the nearest districts first', () => {
  assert.deepEqual(on('pg-kind', full()).map((v) => v.arg).sort(), ['drift', 'jump', 'photo', 'trap', 'trial']);
  // (a kind the table has no words for is not named)
  assert.deepEqual(on('pg-kind', { ...full(), challenges: [{ id: 'h1', kind: 'hover', district: 'marina', x: 0, z: 0 }] }), []);
  assert.deepEqual(variantsOf({ ...TEMPLATE['pg-district'], near: 0 }, full(), seenAll()).map((v) => v.arg), ['marina', 'russian', 'nob', 'embarcadero', 'soma']);
  assert.deepEqual(variantsOf({ ...TEMPLATE['pg-district'], near: 2 }, full(), seenAll()).map((v) => v.arg), ['marina', 'russian']);
  assert.deepEqual(on('pg-district', { ...full(), challenges: [{ id: 'm1', kind: 'jump', district: 'moon', x: 0, z: 0 }] }), []);
});

test('postcards, today\'s shift and relics: only while there is one to get', () => {
  assert.equal(on('postcard-1', { ...full(), postcardsLeft: 0 }).length, 0);
  assert.equal(on('postcard-1', { ...full(), postcardsLeft: 1 }).length, 1);
  assert.equal(on('postcard-3', { ...full(), postcardsLeft: 2 }).length, 0);
  assert.equal(on('postcard-3', { ...full(), postcardsLeft: 3 }).length, 1);
  assert.equal(on('daily-finish', { ...full(), daily: false }).length, 0);
  assert.equal(on('daily-top3', { ...full(), daily: false }).length, 0);
  assert.equal(on('relic-1', { ...full(), relics: false }).length, 0);
  assert.equal(on('relic-1', full(), { ...seenAll(), relics: { found: 49, total: 50 } }).length, 1);
  assert.equal(on('relic-2', full(), { ...seenAll(), relics: { found: 49, total: 50 } }).length, 0);
  assert.equal(on('relic-1', full(), { ...seenAll(), relics: { found: 50, total: 50 } }).length, 0);
  // (no relic found yet: the module is there, so there are relics)
  assert.equal(on('relic-2', full(), { ...seenAll(), relics: { found: 0, total: 0 } }).length, 1);
});

test('flow gigs: only with the flow, a gig about one move only after that move was banked once', () => {
  for (const t of TEMPLATES.filter((x) => x.type === 'flow')) assert.equal(variantsOf(t, { ...full(), flow: false }, seenAll()).length, 0, t.id);
  const fresh = { ...seenAll(), flows: 0, points: 0, keys: [] };
  assert.deepEqual(TEMPLATES.filter((t) => t.type === 'flow' && variantsOf(t, full(), fresh).length).map((t) => t.id),
    ['flow-moves-s', 'flow-x2', 'flow-tips-s', 'flow-moves-m', 'flow-x3', 'flow-tips-m', 'flow-tips-l', 'flow-moves-l']);
  assert.equal(on('flow-near-s', full(), { ...fresh, keys: ['nearMiss'] }).length, 1);
  assert.equal(on('flow-drift-s', full(), { ...fresh, keys: ['nearMiss'] }).length, 0);
  assert.equal(on('flow-drift-s', full(), { ...fresh, keys: ['drift'] }).length, 1);
  assert.equal(on('flow-air-s', full(), { ...fresh, keys: ['bigAir'] }).length, 1);
  // (the points of a chain are the flow's own scale: the target is three quarters of the player's best, after three chains)
  assert.equal(on('flow-points', full(), { ...fresh, flows: 2, points: 900 }).length, 0);
  assert.deepEqual(on('flow-points', full(), { ...fresh, flows: 3, points: 900 }), [{ need: 700 }]);
  assert.equal(on('flow-points', full(), { ...fresh, flows: 9, points: 10 }).length, 0);
});

test('street gigs: only with streets-driven, and only while enough blocks are surely left', () => {
  for (const t of TEMPLATES.filter((x) => x.type === 'street' || x.type === 'district')) assert.equal(variantsOf(t, { ...full(), streets: false }, seenAll()).length, 0, t.id);
  assert.equal(on('street-blocks-l', full()).length, 1);
  assert.equal(on('street-blocks-l', full(), { ...seenAll(), blocks: 14500 }).length, 0);
  assert.equal(on('street-blocks-s', full(), { ...seenAll(), blocks: 14500 }).length, 1);
  assert.equal(on('street-names-l', full(), { ...seenAll(), names: 2300 }).length, 0);
  const done = Object.fromEntries(DISTRICTS.map((d) => [d.id, 100]));
  for (const id of ['street-blocks-s', 'street-names-s', 'street-district-s', 'street-district-m', 'street-district-l', 'district-any', 'district-quick', 'district-named']) {
    assert.equal(on(id, full(), { ...seenAll(), districts: done }).length, 0, id + ' with the whole city driven');
  }
});

test('a gig names a district a car can reach, with twice the blocks it asks for surely left, the nearest first', () => {
  const all = (id, seen = seenAll(), offer = full()) => variantsOf({ ...TEMPLATE[id], near: 0 }, offer, seen).map((v) => v.arg);
  for (const id of ['street-district-s', 'street-district-m', 'street-district-l', 'district-quick', 'district-named']) assert.ok(!all(id).includes('treasure-island'), id);
  // (Marina Green: the Marina first)
  assert.equal(all('street-district-m')[0], 'marina');
  assert.deepEqual(on('street-district-s', full()).map((v) => v.arg).length, 2);
  // (Japantown has 55 blocks: 8 new ones are surely there, 80 never)
  assert.ok(all('street-district-s').includes('japantown'));
  assert.ok(!all('street-district-l').includes('japantown'));
  // (the Marina passed 75 %: of its 410 blocks none is surely left)
  assert.ok(!all('street-district-m', { ...seenAll(), districts: { marina: 75 } }).includes('marina'));
  assert.ok(all('street-district-m', { ...seenAll(), districts: { marina: 25 } }).includes('marina'));
  for (const id of all('street-district-l')) assert.ok(DISTRICTS.find((d) => d.id === id).blocks * 0.75 >= 160, id);
});

test('a district gig asks for the next milestone of a district of the right size', () => {
  const steps = (id, seen = seenAll()) => variantsOf({ ...TEMPLATE[id], near: 0 }, full(), seen);
  // (a quarter of a small district is a drive of minutes: up to 4 km)
  assert.deepEqual(steps('district-quick').map((v) => v.arg).sort(), ['chinatown', 'japantown', 'lincoln-park', 'mclaren-park', 'seacliff']);
  for (const v of steps('district-quick')) assert.equal(v.goal, 25);
  for (const v of steps('district-named')) {
    const d = DISTRICTS.find((x) => x.id === v.arg);
    assert.ok(d.km / 4 > 4 && d.km / 4 <= 10, v.arg);
  }
  assert.ok(steps('district-named').length >= 15);
  const seen = { ...seenAll(), districts: { japantown: 50, chinatown: 100 } };
  assert.equal(steps('district-quick', seen).find((v) => v.arg === 'japantown').goal, 75);
  assert.ok(!steps('district-quick', seen).some((v) => v.arg === 'chinatown'));
});

test('the HUD shows one gig: a finished one, else the one that moved last, else the one nearest to done', () => {
  const g = (have, need, done = false) => ({ have, need, done });
  assert.equal(leadOf([null, null, null]), -1);
  assert.equal(leadOf([g(0, 3), g(0, 5), g(0, 20)]), 0, 'level: the small one');
  assert.equal(leadOf([g(1, 4), g(4, 5), g(0, 20)]), 1, 'the nearest to done');
  assert.equal(leadOf([g(1, 4), g(4, 5), g(1, 20)], 2), 2, 'the one that moved last');
  assert.equal(leadOf([g(1, 4), g(4, 5), null], 2), 1, 'the one that moved last is gone');
  assert.equal(leadOf([g(1, 4), g(5, 5, true), g(1, 20)], 0), 1, 'a finished one shows its pay');
  assert.equal(leadOf([null, g(0, 5), g(0, 20)]), 1, 'an empty slot is passed over');
});
