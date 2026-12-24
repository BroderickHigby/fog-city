// LC_ALL=C node --test waterfront/career/rewards.spec-node.mjs
// The career's prizes: which item at which rank, relic set and city step; back pay for an old save; a reload
// grants nothing twice (the real progress store on a fake storage); none is for sale; the words.
import assert from 'node:assert/strict';
import test from 'node:test';
import { PRIZES, prizeAtRank, rankPrizes, nextRankPrize, relicSets, holds, earnedBy, toGrant, prizeName, whereText, whereAll, rankNote, prizeNote, nextPrizeText, prizeRows, nextPrize } from './rewards.mjs';
import { RANKS, MAX_RANK, standing } from './ranks.mjs';
import { RELICS, SETS } from '../relics/relics.mjs';
import { CITY_STEPS } from '../streets-driven/rules.mjs';
import { EARNED, forSale, itemOf } from '../progress/catalog.mjs';
import { HORN_SOUNDS } from '../progress/horns.mjs';
import { createProgressStore } from '../progress/store.mjs';
import { canBuy } from '../progress/shop.mjs';
import { memoryStorage } from '../progress/test-helpers.mjs';

const ids = (list) => list.map((it) => it.id);
const setIds = (set) => RELICS.filter((r) => r.set === set).map((r) => r.id);
const quiet = { warn: () => {} };

test('ten rank prizes, every third rank from 3 to 30: the first in the first session, the best at the top', () => {
  const ranks = PRIZES.filter((it) => it.earn.by === 'rank').map((it) => it.earn.rank);
  assert.deepEqual(ranks, [3, 6, 9, 12, 15, 18, 21, 24, 27, 30]);
  assert.equal(RANKS[3 - 1].xp, 250, 'rank 3 is a few fares away');
  assert.equal(Math.max(...ranks), MAX_RANK);
  assert.equal(prizeAtRank(3).id, 'curb-scrape-silver');
  assert.equal(prizeAtRank(6).id, 'marine-layer-pearl');
  assert.equal(prizeAtRank(30).id, 'medallion-gold');
  assert.equal(prizeAtRank(4), null);
  // (the early ones are paints: a new driver sees the prize on the cab)
  assert.deepEqual([3, 6, 9].map((n) => prizeAtRank(n).kind), ['paint', 'paint', 'paint']);
});

test('one prize for each relic set, of its era, and one for all fifty; the names are the relic sets\' own', () => {
  for (const s of SETS) {
    const mine = PRIZES.filter((it) => it.earn.by === 'relic-set' && it.earn.set === s.id);
    assert.equal(mine.length, 1, s.id);
    assert.equal(mine[0].earn.name, s.name, s.id);
  }
  assert.equal(PRIZES.filter((it) => it.earn.by === 'relic-set').length, SETS.length);
  const all = PRIZES.filter((it) => it.earn.by === 'relic-all');
  assert.equal(all.length, 1);
  assert.equal(all[0].earn.count, RELICS.length);
});

test('the city prizes sit on the streets module\'s own city milestones: 10% and 25%', () => {
  const steps = PRIZES.filter((it) => it.earn.by === 'city').map((it) => it.earn.percent);
  assert.deepEqual(steps, [10, 25]);
  for (const p of steps) assert.ok(CITY_STEPS.includes(p), String(p));
});

test('cosmetic only and never sold: paints and horns, no price, no purchase, every horn synthesized', () => {
  assert.equal(PRIZES.length, EARNED.length);
  const sale = new Set(forSale().map((it) => it.kind + ':' + it.id));
  for (const it of PRIZES) {
    assert.ok(it.kind === 'paint' || it.kind === 'horn', it.id);
    assert.equal(it.price, null, it.id);
    assert.ok(!sale.has(it.kind + ':' + it.id), it.id);
    assert.equal(canBuy(it, 1e9, { paint: [], horn: [], upgrade: [], car: [] }).ok, false, it.id);
    assert.equal(itemOf(it.kind, it.id), it, it.id);
    if (it.kind === 'horn') assert.ok(HORN_SOUNDS[it.id], it.id);
  }
});

test('rankPrizes and nextRankPrize: several ranks at once, the next one to aim for', () => {
  assert.deepEqual(ids(rankPrizes(1, 12)), ['curb-scrape-silver', 'marine-layer-pearl', 'graveyard-navy', 'tip-jar']);
  assert.deepEqual(ids(rankPrizes(2, 3)), ['curb-scrape-silver']);
  assert.deepEqual(rankPrizes(3, 5), []);
  assert.deepEqual(rankPrizes(12, 12), []);
  assert.equal(nextRankPrize(1).rank, 3);
  assert.equal(nextRankPrize(3).rank, 6, 'rank 3 reached: the next prize is at 6');
  assert.equal(nextRankPrize(29).item.id, 'medallion-gold');
  assert.equal(nextRankPrize(30), null);
  assert.equal(nextPrizeText(7), 'Rank 9 prize: Graveyard shift navy paint');
  assert.equal(nextPrizeText(30), null);
});

test('a relic set is done when every relic of it is found; all fifty is the whole collection', () => {
  assert.deepEqual([...relicSets([]).sets], []);
  assert.equal(relicSets([]).all, false);
  const dotcom = setIds('dotcom');
  assert.equal(dotcom.length, 10);
  assert.deepEqual([...relicSets(dotcom).sets], ['dotcom']);
  assert.deepEqual([...relicSets(dotcom.slice(1)).sets], [], 'nine of ten is not the set');
  assert.deepEqual([...relicSets([...dotcom, ...setIds('ai'), 'no-such-relic']).sets].sort(), ['ai', 'dotcom']);
  const every = relicSets(RELICS.map((r) => r.id));
  assert.equal(every.sets.size, SETS.length);
  assert.equal(every.all, true);
  assert.equal(holds(itemOf('paint', 'boom-and-bust'), { relics: RELICS.map((r) => r.id) }), true);
  assert.equal(holds(itemOf('horn', 'dial-up'), { relics: new Set(dotcom) }), true);
});

test('back pay: a save at rank 12 with the Dot-com set and 12% of the city gets exactly what it earned', () => {
  const facts = { rank: 12, relics: setIds('dotcom'), city: 12.4 };
  assert.deepEqual(ids(earnedBy(facts)), ['curb-scrape-silver', 'marine-layer-pearl', 'graveyard-navy', 'tip-jar', 'street-sign-green', 'dial-up']);
  assert.deepEqual(ids(toGrant({ rank: 1 })), []);
  assert.deepEqual(ids(toGrant({ rank: 2, city: null })), [], 'no rank 3 yet, the city not known yet');
  assert.deepEqual(ids(toGrant({ rank: 30, city: 100, relics: RELICS.map((r) => r.id) })), ids(PRIZES), 'everything at the very end');
  // (what the store owns is not granted again)
  assert.deepEqual(ids(toGrant(facts, (kind, id) => id === 'tip-jar' || id === 'dial-up')), ['curb-scrape-silver', 'marine-layer-pearl', 'graveyard-navy', 'street-sign-green']);
  // (an owns() that throws grants rather than loses: the store's own grant is idempotent)
  assert.equal(toGrant({ rank: 3 }, () => { throw new Error('x'); }).length, 1);
});

test('idempotent across reloads: the progress store grants each prize once, and says so', () => {
  const storage = memoryStorage();
  const facts = { rank: 12, relics: setIds('apps'), city: 26 };
  const first = createProgressStore(storage, quiet);
  const want = toGrant(facts, first.owns);
  assert.equal(want.length, 4 + 1 + 2);
  for (const it of want) assert.equal(first.grant(it.kind, it.id, 'career'), true, it.id);
  for (const it of want) assert.equal(first.grant(it.kind, it.id, 'career'), false, it.id + ' twice');
  // (a reload: a new store on the same storage)
  const again = createProgressStore(storage, quiet);
  assert.deepEqual(toGrant(facts, again.owns), []);
  for (const it of want) {
    assert.equal(again.grant(it.kind, it.id, 'career'), false, it.id + ' after a reload');
    assert.equal(again.get().grants[it.kind + ':' + it.id], 'career');
  }
  assert.equal(again.get().owned.paint.filter((id) => id === 'curb-scrape-silver').length, 1);
  // (the next rank prize comes on its own)
  assert.deepEqual(ids(toGrant({ ...facts, rank: 15 }, again.owns)), ['robot-small-talk']);
  // (an earned paint can be chosen like any owned one)
  assert.equal(again.choose('paint', 'marine-layer-pearl'), true);
  assert.equal(createProgressStore(storage, quiet).get().chosen.paint, 'marine-layer-pearl');
});

test('the words: the note names the prize and where it is; short enough for the HUD card', () => {
  const pearl = itemOf('paint', 'marine-layer-pearl'), dial = itemOf('horn', 'dial-up');
  assert.equal(prizeName(pearl), 'Marine layer pearl paint');
  assert.equal(whereText(dial), 'In the garage, Horn');
  // (the rank-up note: the brief's "Rank 6 · Fog Squinter · Fog grey pearl is yours", with the prize as the title)
  const plain = (n) => ({ ...n, label: n.label.replace(/\u00a0/g, ' ') });
  assert.deepEqual(plain(rankNote(6, 'Fog Squinter', [pearl], '+$150')), { label: 'New rank 6 · Fog Squinter', title: 'Marine layer pearl paint is yours', line: 'In the garage, Paint · +$150' });
  assert.deepEqual(plain(rankNote(12, 'Tip Jar Optimist', rankPrizes(1, 12), '')), { label: 'New rank 12 · Tip Jar Optimist', title: '4 prizes are yours', line: 'In the garage, Paint and Horn' });
  // (the label breaks only after the dot)
  assert.deepEqual(rankNote(27, "Algorithm's Nemesis", [pearl]).label.split(' '), ['New\u00a0rank\u00a027', '·', "Algorithm's\u00a0Nemesis"]);
  assert.equal(rankNote(4, 'Hill Starter', [], '+$100'), null);
  assert.equal(whereAll([pearl]), 'In the garage, Paint');
  assert.equal(whereAll([dial, pearl, dial]), 'In the garage, Horn and Paint');
  assert.deepEqual(prizeNote([dial], { by: 'relic-set', name: 'Dot-com' }), { label: 'Dot-com set · prize', title: 'Dial-up horn is yours', line: 'In the garage, Horn' });
  assert.deepEqual(prizeNote([itemOf('paint', 'street-sign-green')], { by: 'city', percent: 10 }), { label: '10% of the city · prize', title: 'Street sign green paint is yours', line: 'In the garage, Paint' });
  assert.equal(prizeNote(rankPrizes(1, 9)).title, '3 prizes are yours');
  assert.equal(prizeNote(rankPrizes(1, 9)).line, 'For what you have done so far · in the garage');
  assert.equal(prizeNote([]), null);
  for (const it of PRIZES) {
    assert.ok(prizeName(it).length <= 28, prizeName(it));
    const n = rankNote(it.earn.rank ?? 30, "Algorithm's Nemesis", [it], '+$500');
    assert.ok(n.label.length <= 34 && n.title.length <= 36 && n.line.length <= 36, JSON.stringify(n));
    assert.ok(prizeNote([it]).title.length <= 36, prizeNote([it]).title);
  }
});

test('the taste rules a list can check: invented names, US spelling, nothing touchy', () => {
  const brands = /\b(uber|lyft|waymo|cruise|tesla|google|apple|iphone|android|muni|bart|aol|netscape|yahoo|bitcoin|ethereum|openai|chatgpt|gpt|nvidia|pets\.com|webvan|twitter|facebook|myspace|flickr|digg|instagram|tinder|captcha|recaptcha|windows|nokia|starbucks)\b/i;
  const british = /\b(colour|grey|kerb|tyre|centre|metre|neighbour|favourite)\b/i;
  const touchy = /\b(poor|poverty|crime|criminal|homeless|evict\w*|gentrif\w*|drugs?|gun|shoot\w*|kill\w*)\b/i;
  for (const it of PRIZES) for (const text of [it.name, it.about]) {
    assert.ok(!brands.test(text), it.id + ': ' + text);
    assert.ok(!british.test(text), it.id + ': ' + text);
    assert.ok(!touchy.test(text), it.id + ': ' + text);
  }
});

test('prizeRows: what the Career page shows, with the garage and without it', () => {
  const s = standing(5_300); // rank 9
  const rows = prizeRows({ rank: s.rank, relics: [], city: 3 }, null);
  assert.equal(rows.length, PRIZES.length);
  assert.deepEqual(rows.filter((r) => r.earned).map((r) => r.item.id), ['curb-scrape-silver', 'marine-layer-pearl', 'graveyard-navy']);
  assert.ok(rows.every((r) => !r.owned && !r.inUse));
  assert.equal(rows.find((r) => r.item.id === 'tip-jar').label, 'Rank 12');
  const data = { owned: { paint: ['taxi-yellow', 'curb-scrape-silver'], horn: ['stock'] }, chosen: { paint: 'curb-scrape-silver', horn: 'stock' } };
  const withGarage = prizeRows({ rank: 3 }, data);
  const silver = withGarage.find((r) => r.item.id === 'curb-scrape-silver');
  assert.deepEqual([silver.earned, silver.owned, silver.inUse], [true, true, true]);
  assert.equal(withGarage.find((r) => r.item.id === 'marine-layer-pearl').earned, false);
  // (how far, for a prize not earned yet: the relics of its set, all fifty, the city's percent; nothing for a rank)
  const dotcom = setIds('dotcom'), some = [...dotcom.slice(0, 3), setIds('ai')[0]];
  const far = prizeRows({ rank: 1, relics: some, city: 4.276 }, null);
  const detail = (id) => far.find((r) => r.item.id === id).detail;
  assert.equal(detail('dial-up'), '3 of 10 found');
  assert.equal(detail('hallucination-pearl'), '1 of 10 found');
  assert.equal(detail('boom-and-bust'), '4 of 50 found');
  assert.equal(detail('street-sign-green'), '4.27% now');
  assert.equal(detail('curb-scrape-silver'), null);
  // (nothing found, nothing driven: nothing to tell yet)
  const none = prizeRows({ rank: 1, relics: [], city: 0 }, null);
  assert.deepEqual(none.filter((r) => r.detail !== null), []);
  // (earned: no detail; the city not known yet: none either)
  const done = prizeRows({ rank: 1, relics: dotcom, city: null }, null);
  assert.equal(done.find((r) => r.item.id === 'dial-up').detail, null);
  assert.equal(done.find((r) => r.item.id === 'dial-up').earned, true);
  assert.equal(done.find((r) => r.item.id === 'street-sign-green').detail, null);
});

test('nextPrize: the next rank prize beside the next rank, with the XP to it', () => {
  const rankXp = (n) => RANKS[n - 1]?.xp;
  assert.deepEqual(nextPrize(standing(0), rankXp), { rank: 3, item: itemOf('paint', 'curb-scrape-silver'), need: 250 });
  assert.equal(nextPrize(standing(1_000), rankXp).need, 800); // rank 5: the rank 6 pearl, 800 XP away
  assert.equal(nextPrize(standing(1_800), rankXp).item.id, 'graveyard-navy'); // rank 6 reached: the next is rank 9
  assert.equal(nextPrize(standing(400_000), rankXp), null);
});
