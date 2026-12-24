// The deal flow of the angel stakes: names from the cleared parts and never a banned pair, pitches and headlines that
// pass the content rules, prices in range, the fates' economy (exact by the tables, and over 10,000 seeded stakes),
// the stories, and the districts.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { nameLintReason } from '../../src/content/composer.ts';
import { blockedProseReason } from '../../src/content/blocklist.ts';
import { lintText } from '../../src/content/lint.ts';
import { BUZZ_MAX, FATES, FATE_IDS, LEN, OPEN_DAYS, PARTS, PRICE_RANGE, ROUNDS, ROUND_IDS, STARTUP_DISTRICTS, buzzStep, isBanned, makeDeal, multText,
  nameOf, noAvoid, payout, placesOf, stepsOf, storyOf, xpOf } from './deals.mjs';
import { HEADLINES, PITCHES, fill, possessive } from './words.mjs';

const json = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url), 'utf8'));
const parts = json('../../content/name-parts.json');
const banned = json('../../content/banned-pairs.json');
const city = json('../../public/tiles/sf/districts.json').districts;
const places = placesOf(city);
const HEAD = new Map(parts.pools.startupHead.map((p) => [p.id, p]));
const TAIL = new Map(parts.pools.startupTail.map((p) => [p.id, p]));
const BANNED = new Set(banned.pairs.filter((p) => p.kind === 'startup').map((p) => p.a + '+' + p.b));
const deals = (count, key = 'spec') => Array.from({ length: count }, (_, i) => makeDeal({ key: key + (i % 5), n: i + 1, day: 20_400, places }));
const SAMPLE = deals(2_000);

test('a startup name is a head and a tail of name-parts.json, never a banned pair, and passes the name lint', () => {
  const seen = new Set();
  for (const d of SAMPLE) {
    const h = HEAD.get(d.head), t = TAIL.get(d.tail);
    assert.ok(h && t, d.name);
    assert.equal(d.name, nameOf(h, t));
    assert.equal(d.name, t.glue === 'camel' ? h.text + t.text : h.text + ' ' + t.text);
    assert.ok(!BANNED.has(d.head + '+' + d.tail) && !isBanned(d.head, d.tail), d.name);
    assert.equal(nameLintReason(d.name), null, d.name);
    seen.add(d.name);
  }
  // (the pools are big: two thousand deals have well over a thousand names)
  assert.ok(seen.size > 1_500, 'names: ' + seen.size);
  // (the one hand-banned pair is in the list the module reads)
  assert.ok(isBanned('ferry', 'express'));
  // (two more that are real businesses' names: not in banned-pairs.json yet)
  assert.ok(isBanned('burrito', 'hub-c') && isBanned('kimchi', 'club'));
});

test('the deals around a new one keep it apart: no name, head or pitch twice among the open deals', () => {
  const avoid = noAvoid();
  const open = [];
  for (let n = 1; n <= 10; n++) {
    const d = makeDeal({ key: 'apart', n, day: 1, places, avoid });
    open.push(d);
    avoid.names.add(d.name); avoid.heads.add(d.head); avoid.pitches.add(d.pitch);
  }
  for (const k of ['name', 'head', 'pitch']) assert.equal(new Set(open.map((d) => d[k])).size, open.length, k);
});

test('a deal is the same for the same key and number, and another number is another deal', () => {
  const a = makeDeal({ key: 'abc', n: 7, day: 100, places }), b = makeDeal({ key: 'abc', n: 7, day: 100, places });
  assert.deepEqual(a, b);
  assert.equal(a.id, 'abc-7');
  const c = makeDeal({ key: 'abc', n: 8, day: 100, places });
  assert.notEqual(c.id, a.id);
  assert.notDeepEqual({ ...c, id: 0, n: 0 }, { ...a, id: 0, n: 0 });
});

test('prices: $100 to $2,000 in all, each round in its own range and steps; open 3 or 4 days; stories of 3 to 7 days', () => {
  assert.deepEqual(PRICE_RANGE, [10_000, 200_000]);
  const rounds = new Set();
  for (const d of SAMPLE) {
    const r = ROUNDS[d.round];
    rounds.add(d.round);
    assert.ok(d.price >= r.price[0] && d.price <= r.price[1], d.round + ' ' + d.price);
    assert.equal((d.price - r.price[0]) % r.step, 0);
    assert.ok(d.price >= PRICE_RANGE[0] && d.price <= PRICE_RANGE[1]);
    const open = d.closes - d.opened + 1;
    assert.ok(open >= OPEN_DAYS.min && open <= OPEN_DAYS.max);
    assert.ok(d.len >= LEN.min && d.len <= LEN.max);
    assert.ok(FATES[d.fate]);
    if (d.fate === 'parts') assert.ok(PARTS.includes(d.mult));
    else assert.equal(d.mult, FATES[d.fate].mult);
  }
  assert.deepEqual([...rounds].sort(), [...ROUND_IDS].sort());
  for (const id of ROUND_IDS) {
    const r = ROUNDS[id];
    assert.equal(Object.values(r.fates).reduce((a, b) => a + b, 0), 1000, id);
    assert.deepEqual(Object.keys(r.fates).sort(), [...FATE_IDS].sort(), id);
  }
  assert.equal(ROUND_IDS.reduce((s, id) => s + ROUNDS[id].share, 0), 1000);
});

test('the economy by the tables: back 1.1 to 1.4 times the money with no buzz and with full buzz, at most 1 in 10 a 10x', () => {
  const partsMean = PARTS.reduce((a, b) => a + b, 0) / PARTS.length;
  for (const id of ROUND_IDS) {
    const r = ROUNDS[id];
    let e = 0, pays = 0;
    for (const f of FATE_IDS) {
      const p = r.fates[f] / 1000, m = f === 'parts' ? partsMean : FATES[f].mult;
      e += p * m;
      if (m > 0) pays += p;
    }
    const full = e + pays * BUZZ_MAX * r.buzz;
    assert.ok(e >= 1.1 && e <= 1.4, id + ' no buzz ' + e.toFixed(3));
    assert.ok(full >= 1.1 && full <= 1.4, id + ' full buzz ' + full.toFixed(3));
    assert.ok(r.fates.x10 <= 100, id + ' 10x');
    // (most of what fails returns nothing; the rest is sold for parts at 10 to 30 %)
    assert.ok(r.fates.fold > r.fates.parts, id);
    // (a smaller startup gains more from the player's rides)
  }
  assert.ok(ROUNDS.pre.buzz > ROUNDS.seed.buzz && ROUNDS.seed.buzz > ROUNDS.a.buzz && ROUNDS.a.buzz > ROUNDS.b.buzz);
  assert.ok(ROUNDS.pre.fates.x10 > ROUNDS.b.fates.x10 && ROUNDS.pre.fates.fold > ROUNDS.b.fates.fold);
});

test('the economy over 10,000 seeded stakes: 1.1 to 1.4 times back with no buzz and with full buzz, at most 10 % 10x', () => {
  let put = 0, back0 = 0, back3 = 0, x10 = 0, folds = 0, zero = 0;
  for (const d of deals(10_000, 'econ')) {
    put += d.price;
    const plain = payout({ ...d, buzz: 0 }), full = payout({ ...d, buzz: BUZZ_MAX });
    back0 += plain; back3 += full;
    if (d.fate === 'x10') x10++;
    if (d.fate === 'fold') { folds++; assert.equal(plain, 0); assert.equal(full, 0); }
    if (d.fate === 'parts') assert.ok(plain >= d.price * 0.1 - 100 && plain <= d.price * 0.3 + 100, d.price + ' ' + plain);
    if (plain === 0) zero++;
    assert.equal(plain % 100, 0, 'whole dollars');
  }
  const e0 = back0 / put, e3 = back3 / put;
  assert.ok(e0 >= 1.1 && e0 <= 1.4, 'no buzz ' + e0.toFixed(3));
  assert.ok(e3 >= 1.1 && e3 <= 1.4, 'full buzz ' + e3.toFixed(3));
  assert.ok(x10 / 10_000 <= 0.1, '10x ' + x10);
  assert.ok(folds === zero);
  // (most stakes return nothing or little: a fold or parts is the commonest end)
  assert.ok(folds / 10_000 > 0.3, 'folds ' + folds);
});

test('buzz adds the round\'s step to an exit that pays, and never to a fold', () => {
  const d = { price: 40_000, round: 'pre', fate: 'x2', mult: 2 };
  assert.equal(payout({ ...d, buzz: 0 }), 80_000);
  assert.equal(payout({ ...d, buzz: 1 }), 86_000);
  assert.equal(payout({ ...d, buzz: 3 }), 98_000);
  assert.equal(payout({ ...d, buzz: 9 }), 98_000, 'three at most');
  assert.equal(payout({ ...d, fate: 'fold', mult: 0, buzz: 3 }), 0);
  assert.equal(payout({ price: 100_000, round: 'b', fate: 'flat', mult: 1, buzz: 2 }), 110_000);
  assert.equal(buzzStep('a'), 0.07);
  assert.equal(xpOf('x10'), 250); assert.equal(xpOf('parts'), 25); assert.equal(xpOf('fold'), 0);
  for (const f of FATE_IDS) if (f !== 'fold') assert.ok(xpOf(f) >= 25 && xpOf(f) <= 250, f);
  assert.equal(multText(3), '3x'); assert.equal(multText(2.3), '2.3x'); assert.equal(multText(0.2), '0.2x');
});

test('a story: 2 to 4 headlines, day 1 and the last day always, its ending matches the fate, the same every time', () => {
  for (const d of SAMPLE) {
    const s = storyOf(d);
    assert.equal(s.length, stepsOf(d.len));
    assert.ok(s.length >= 2 && s.length <= 4);
    assert.equal(s[0].day, 1);
    assert.equal(s[s.length - 1].day, d.len);
    for (let i = 1; i < s.length; i++) assert.ok(s[i].day > s[i - 1].day);
    assert.equal(s[s.length - 1].beat, FATES[d.fate].end);
    assert.equal(s[s.length - 1].mark, d.mult);
    for (const x of s.slice(0, -1)) {
      assert.ok(['hype', 'worry', 'flat'].includes(x.beat));
      assert.ok(x.mark >= 0.3 && x.mark <= 6);
    }
    assert.equal(new Set(s.map((x) => x.beat + ':' + x.h)).size, s.length, 'no headline twice in a story');
    for (const x of s) assert.ok(x.title.includes(d.name) || x.line.includes(d.name), x.title);
  }
  assert.deepEqual(storyOf(SAMPLE[3]), storyOf(SAMPLE[3]));
  // (a story keeps clear of what another story tells now)
  const s = storyOf(SAMPLE[5]);
  const avoid = noAvoid();
  for (const x of s) avoid.headlines.add(x.beat + ':' + x.h);
  const again = storyOf(SAMPLE[5], avoid);
  for (const x of again) assert.ok(!s.some((y) => y.beat === x.beat && y.h === x.h), x.title);
});

test('every word passes the content rules: no brand, no person, no punching down; short; US spelling', () => {
  const UK = /\b(colour|favour|flavour|behaviour|neighbour|organis|realis|apologis|centre|theatre|metre|travell|cancell|programme|grey|cheque|kerb|tyre|pyjama|aluminium)/i;
  const check = (s, what) => {
    assert.deepEqual(lintText(s), [], what + ': ' + s);
    assert.equal(blockedProseReason(s), null, what + ': ' + s);
    assert.ok(!UK.test(s), what + ' (US spelling): ' + s);
  };
  assert.ok(PITCHES.length >= 40);
  assert.equal(new Set(PITCHES).size, PITCHES.length);
  for (const p of PITCHES) { check(p, 'pitch'); assert.ok(p.length <= 70 && p.endsWith('.'), p); }
  for (const [beat, list] of Object.entries(HEADLINES)) {
    assert.ok(list.length >= 3, beat);
    for (const h of list) {
      assert.ok(h.t.includes('{name') || h.l.includes('{name}'), h.t);
      assert.ok(h.t.replace(/\{name('s)?\}/, '').length <= 24, 'title: ' + h.t);
      for (const d of STARTUP_DISTRICTS) {
        const t = fill(h.t, 'Spatula Assist', d.short), l = fill(h.l, 'Spatula Assist', d.short);
        check(t, beat); check(l, beat);
        assert.ok(l.length <= 70, l);
        assert.ok(!/\{|\}/.test(t + l), 'a slot left: ' + t + ' ' + l);
      }
    }
  }
  assert.equal(possessive('Kelp Labs'), 'Kelp Labs\'');
  assert.equal(possessive('Fog AI'), 'Fog AI\'s');
});

test('the districts: every startup district is one of the city\'s, the parks and the Tenderloin are not, SoMa leads', () => {
  const ids = new Set(city.map((d) => d.id));
  for (const d of STARTUP_DISTRICTS) assert.ok(ids.has(d.id), d.id);
  for (const no of ['tenderloin', 'golden-gate-park', 'lincoln-park', 'mclaren-park']) assert.ok(!STARTUP_DISTRICTS.some((d) => d.id === no), no);
  assert.equal(places.length, STARTUP_DISTRICTS.length);
  for (const p of places) assert.equal(p.name, city.find((d) => d.id === p.id).name);
  const count = new Map();
  for (const d of SAMPLE) count.set(d.district, (count.get(d.district) ?? 0) + 1);
  const top = [...count.entries()].sort((a, b) => b[1] - a[1])[0][0];
  assert.equal(top, 'south-of-market');
  // (without the city's data the whole list stands in)
  assert.equal(placesOf(null).length, STARTUP_DISTRICTS.length);
  assert.equal(placesOf([{ id: 'nowhere' }]).length, STARTUP_DISTRICTS.length);
});
