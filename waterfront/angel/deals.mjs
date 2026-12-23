// The deal flow of the angel stakes (waterfront/angel): who is raising, in which round, where in the city, for how
// much, and the fate each startup is born with. Pure: no DOM, no clock, no Math.random. Every number comes from a hash
// of the record's key and the deal's number, so a deal is the same in every tab and after every reload.
//
// The economy (checked over 10,000 seeded stakes in deals.spec-node.mjs):
//   - a stake is the whole check: the deal's price, $100 to $2,000 (a fare pays about $15 to $40);
//   - each startup's fate is one of six: fold (nothing back), sold for parts (10 to 30 % back), even (1x), 2x, 3x,
//     10x. Earlier rounds are cheaper and riskier: more folds, more 10x. A 10x is 5 % of pre-seed deals at most;
//   - buzz: what the player does in the startup's district (rides, happenings) adds to an exit that pays, more for
//     a small startup than for a big one; a fold stays a fold;
//   - back over many stakes: 1.15 to 1.23 times the money with no buzz, 1.33 to 1.37 with full buzz, in 3 to 7 days.
import partsDoc from '../../content/name-parts.json' with { type: 'json' };
import bannedDoc from '../../content/banned-pairs.json' with { type: 'json' };
import { HEADLINES, PITCHES, fill } from './words.mjs';

// ---------------------------------------------------------------- the generator
/** FNV-1a with a final mix: a 32-bit hash of a string (as daily/daily.mjs hash32). */
export function hash32(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16;
  return h >>> 0;
}
/** mulberry32: a small seeded generator, numbers in [0, 1). */
export function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** The generator of one thing about one deal (`salt`: 'deal', 'story', ...). */
export const randOf = (key, n, salt) => seeded(hash32('fog-city-angel:' + key + ':' + n + ':' + salt));
/** An entry of a { id: per-mille } table, by a number in [0, 1). */
function pickMille(table, u) {
  let at = u * 1000;
  for (const [id, w] of Object.entries(table)) { if (at < w) return id; at -= w; }
  return Object.keys(table).pop();
}

// ---------------------------------------------------------------- rounds and fates
export const FATE_IDS = Object.freeze(['fold', 'parts', 'flat', 'x2', 'x3', 'x10']);
/** What each fate pays back (times the stake; parts: one of PARTS), its words and its XP (career: exits only). */
export const FATES = Object.freeze({
  fold: Object.freeze({ mult: 0, label: 'Folded', xp: 0, end: 'fold' }),
  parts: Object.freeze({ mult: null, label: 'Sold for parts', xp: 25, end: 'parts' }),
  flat: Object.freeze({ mult: 1, label: 'Even', xp: 40, end: 'flatExit' }),
  x2: Object.freeze({ mult: 2, label: '2x', xp: 80, end: 'x2' }),
  x3: Object.freeze({ mult: 3, label: '3x', xp: 120, end: 'x3' }),
  x10: Object.freeze({ mult: 10, label: '10x', xp: 250, end: 'x10' }),
});
export const PARTS = Object.freeze([0.1, 0.2, 0.3]);
export const ROUND_IDS = Object.freeze(['pre', 'seed', 'a', 'b']);
/**
 * The rounds. `share`: per mille of new deals; `price`: the stake's range in cents, in `step`s; `buzz`: what one point
 * of buzz adds to an exit that pays (times the stake); `fates`: per mille.
 */
export const ROUNDS = Object.freeze({
  pre: Object.freeze({ id: 'pre', label: 'Pre-seed', tone: 'violet', share: 300, price: Object.freeze([10_000, 40_000]), step: 2_500, buzz: 0.15,
    fates: Object.freeze({ fold: 520, parts: 120, flat: 100, x2: 100, x3: 110, x10: 50 }) }),
  seed: Object.freeze({ id: 'seed', label: 'Seed', tone: 'mint', share: 320, price: Object.freeze([25_000, 75_000]), step: 5_000, buzz: 0.10,
    fates: Object.freeze({ fold: 420, parts: 140, flat: 140, x2: 160, x3: 100, x10: 40 }) }),
  a: Object.freeze({ id: 'a', label: 'Series A', tone: 'blue', share: 240, price: Object.freeze([60_000, 140_000]), step: 10_000, buzz: 0.07,
    fates: Object.freeze({ fold: 310, parts: 150, flat: 200, x2: 200, x3: 120, x10: 20 }) }),
  b: Object.freeze({ id: 'b', label: 'Series B', tone: 'gold', share: 140, price: Object.freeze([100_000, 200_000]), step: 10_000, buzz: 0.05,
    fates: Object.freeze({ fold: 200, parts: 150, flat: 300, x2: 220, x3: 120, x10: 10 }) }),
});
const ROUND_SHARE = Object.freeze(Object.fromEntries(ROUND_IDS.map((id) => [id, ROUNDS[id].share])));
/** The most points of buzz a stake can have (one a game day). */
export const BUZZ_MAX = 3;
/** A stake's story runs this many game days after the day it is made. */
export const LEN = Object.freeze({ min: 3, max: 7 });
/** A deal can be staked on this many game days, the day it opens included. */
export const OPEN_DAYS = Object.freeze({ min: 3, max: 4 });
/** The cheapest and dearest stake there is (cents). */
export const PRICE_RANGE = Object.freeze([ROUNDS.pre.price[0], ROUNDS.b.price[1]]);

// ---------------------------------------------------------------- the districts
/**
 * Where startups rent desks, and how often (weight). `short` is the name as a sentence says it. Parks, the Tenderloin
 * and the neighborhoods where a startup office would be a joke about the people who live there are left out.
 */
export const STARTUP_DISTRICTS = Object.freeze([
  { id: 'south-of-market', name: 'South of Market', short: 'SoMa', weight: 10 },
  { id: 'mission', name: 'Mission', short: 'the Mission', weight: 6 },
  { id: 'financial-district-south-beach', name: 'Financial District/South Beach', short: 'the Financial District', weight: 6 },
  { id: 'mission-bay', name: 'Mission Bay', short: 'Mission Bay', weight: 5 },
  { id: 'hayes-valley', name: 'Hayes Valley', short: 'Hayes Valley', weight: 3 },
  { id: 'potrero-hill', name: 'Potrero Hill', short: 'Potrero Hill', weight: 3 },
  { id: 'north-beach', name: 'North Beach', short: 'North Beach', weight: 3 },
  { id: 'marina', name: 'Marina', short: 'the Marina', weight: 2 },
  { id: 'presidio', name: 'Presidio', short: 'the Presidio', weight: 2 },
  { id: 'castro-upper-market', name: 'Castro/Upper Market', short: 'the Castro', weight: 2 },
  { id: 'russian-hill', name: 'Russian Hill', short: 'Russian Hill', weight: 1 },
  { id: 'nob-hill', name: 'Nob Hill', short: 'Nob Hill', weight: 1 },
  { id: 'pacific-heights', name: 'Pacific Heights', short: 'Pacific Heights', weight: 1 },
  { id: 'noe-valley', name: 'Noe Valley', short: 'Noe Valley', weight: 1 },
  { id: 'haight-ashbury', name: 'Haight Ashbury', short: 'the Haight', weight: 1 },
  { id: 'western-addition', name: 'Western Addition', short: 'the Western Addition', weight: 1 },
  { id: 'japantown', name: 'Japantown', short: 'Japantown', weight: 1 },
  { id: 'inner-sunset', name: 'Inner Sunset', short: 'the Inner Sunset', weight: 1 },
  { id: 'inner-richmond', name: 'Inner Richmond', short: 'the Inner Richmond', weight: 1 },
  { id: 'outer-richmond', name: 'Outer Richmond', short: 'the Outer Richmond', weight: 1 },
  { id: 'sunset-parkside', name: 'Sunset/Parkside', short: 'the Sunset', weight: 1 },
  { id: 'bernal-heights', name: 'Bernal Heights', short: 'Bernal Heights', weight: 1 },
  { id: 'glen-park', name: 'Glen Park', short: 'Glen Park', weight: 1 },
  { id: 'treasure-island', name: 'Treasure Island', short: 'Treasure Island', weight: 1 },
].map((d) => Object.freeze(d)));

/**
 * The places a deal can be based in, from the game's districts ({ id, name }): the ones in STARTUP_DISTRICTS, with the
 * game's own name. With no districts (a page without the city's data) the whole list stands in.
 */
export function placesOf(districts) {
  const have = new Map((Array.isArray(districts) ? districts : []).filter((d) => typeof d?.id === 'string').map((d) => [d.id, d]));
  const list = have.size ? STARTUP_DISTRICTS.filter((d) => have.has(d.id)).map((d) => ({ ...d, name: typeof have.get(d.id).name === 'string' ? have.get(d.id).name : d.name })) : STARTUP_DISTRICTS.map((d) => ({ ...d }));
  return Object.freeze((list.length ? list : STARTUP_DISTRICTS.map((d) => ({ ...d }))).map((d) => Object.freeze(d)));
}
function pickPlace(places, u) {
  const total = places.reduce((s, p) => s + p.weight, 0);
  let at = u * total;
  for (const p of places) { if (at < p.weight) return p; at -= p.weight; }
  return places[places.length - 1];
}

// ---------------------------------------------------------------- names
const HEADS = Object.freeze(partsDoc.pools.startupHead);
const TAILS = Object.freeze(partsDoc.pools.startupTail);
const BANNED = new Set(bannedDoc.pairs.filter((p) => p.kind === 'startup').map((p) => p.a + '+' + p.b));
/**
 * Pairs that pass the content lint but are the names of real businesses (a web search, 2026-12-23): never shown here.
 * (Asked of the Content track: the same pairs as 'hand' rows in content/banned-pairs.json.)
 */
export const NOT_HERE = Object.freeze(['burrito+hub-c', 'kimchi+club']);
for (const pair of NOT_HERE) BANNED.add(pair);
/** A composed pair that may never be shown (content/banned-pairs.json). */
export const isBanned = (head, tail) => BANNED.has(head + '+' + tail);
/** The name of a head and a tail of name-parts.json: "Kelp Labs" or, for a camel tail, "KelpStack". */
export const nameOf = (head, tail) => (tail.glue === 'camel' ? head.text + tail.text : head.text + ' ' + tail.text);
export const NAME_POOLS = Object.freeze({ heads: HEADS.length, tails: TAILS.length });

/** Things the deals open now already have, so a new one does not look like them: { names, heads, pitches } (Sets). */
export const noAvoid = () => ({ names: new Set(), heads: new Set(), pitches: new Set(), headlines: new Set() });

// ---------------------------------------------------------------- a deal
/**
 * Deal `n` of the record `key`, opening on game day `day` (a day number) in one of `places` (placesOf()).
 * `avoid` ({ names, heads, pitches }: Sets) keeps it unlike the deals around it.
 */
export function makeDeal({ key, n, day, places, avoid = noAvoid() }) {
  const r = randOf(key, n, 'deal');
  const round = ROUNDS[pickMille(ROUND_SHARE, r())];
  // (a head and a tail, never a banned pair; a name or a head the open deals have is tried again a few times)
  let head = null, tail = null;
  for (let i = 0; i < 60; i++) {
    const h = HEADS[Math.floor(r() * HEADS.length)], t = TAILS[Math.floor(r() * TAILS.length)];
    if (isBanned(h.id, t.id)) continue;
    head = h; tail = t;
    if (i < 40 && (avoid.names?.has(nameOf(h, t)) || avoid.heads?.has(h.id))) continue;
    break;
  }
  let p = Math.floor(r() * PITCHES.length);
  for (let i = 0; i < PITCHES.length && avoid.pitches?.has(PITCHES[p]); i++) p = (p + 1) % PITCHES.length;
  const place = pickPlace(places?.length ? places : STARTUP_DISTRICTS, r());
  const [lo, hi] = round.price;
  const price = lo + round.step * Math.floor(r() * ((hi - lo) / round.step + 1));
  const fate = pickMille(round.fates, r());
  const partsAt = Math.floor(r() * PARTS.length);
  const mult = fate === 'parts' ? PARTS[partsAt] : FATES[fate].mult;
  const len = LEN.min + Math.floor(r() * (LEN.max - LEN.min + 1));
  const open = OPEN_DAYS.min + Math.floor(r() * (OPEN_DAYS.max - OPEN_DAYS.min + 1));
  return {
    id: key + '-' + n, n, name: nameOf(head, tail), head: head.id, tail: tail.id, pitch: PITCHES[p], round: round.id,
    district: place.id, place: place.name, short: place.short, price, opened: day, closes: day + open - 1, fate, mult, len,
  };
}

// ---------------------------------------------------------------- a story
/** The beat a story opens with, by fate (per mille), and the beats after it. */
const FIRST = Object.freeze({
  fold: { hype: 600, worry: 300, flat: 100 }, parts: { flat: 400, worry: 300, hype: 300 }, flat: { flat: 400, hype: 300, worry: 300 },
  x2: { hype: 500, flat: 300, worry: 200 }, x3: { hype: 400, worry: 300, flat: 300 }, x10: { worry: 400, flat: 300, hype: 300 },
});
const LATER = Object.freeze({
  fold: { worry: 600, flat: 250, hype: 150 }, parts: { worry: 600, flat: 300, hype: 100 }, flat: { flat: 400, worry: 300, hype: 300 },
  x2: { hype: 450, flat: 350, worry: 200 }, x3: { hype: 550, flat: 250, worry: 200 }, x10: { hype: 700, flat: 200, worry: 100 },
});
/** How a beat moves the paper value (times, from the first number to the second). */
const MOVE = Object.freeze({ hype: [1.3, 1.9], worry: [0.55, 0.85], flat: [0.95, 1.1] });
const MARK = Object.freeze([0.3, 6]);
const round1 = (x) => Math.round(x * 10) / 10;

/** How many headlines a story of `len` days has: the first day and the last always, more in a long one. */
export const stepsOf = (len) => 2 + (len >= 5 ? 1 : 0) + (len >= 7 ? 1 : 0);

/**
 * A staked deal's story: [{ day (1 to len, after the stake), beat, h (headline index), title, line, mark }], the last
 * one its ending. `avoid.headlines` (a Set of 'beat:index') keeps it from telling what another story tells now.
 * The mark is the paper value, times the stake: a story can rise before it folds and dip before it flies.
 */
export function storyOf(deal, avoid = noAvoid()) {
  const r = seeded(hash32('fog-city-angel:' + deal.id + ':story'));
  const len = Math.max(LEN.min, Math.min(LEN.max, Number.isSafeInteger(deal.len) ? deal.len : LEN.min));
  const count = stepsOf(len);
  const middle = [];
  const free = [];
  for (let d = 2; d < len; d++) free.push(d);
  while (middle.length < count - 2 && free.length) middle.push(free.splice(Math.floor(r() * free.length), 1)[0]);
  const days = [1, ...middle.sort((a, b) => a - b), len];
  const fate = FATES[deal.fate] ? deal.fate : 'flat';
  const used = new Set();
  const pick = (beat) => {
    const list = HEADLINES[beat];
    let h = Math.floor(r() * list.length);
    for (let i = 0; i < list.length && (used.has(beat + ':' + h) || avoid.headlines?.has(beat + ':' + h)); i++) h = (h + 1) % list.length;
    used.add(beat + ':' + h);
    return h;
  };
  let mark = 1;
  return days.map((day, i) => {
    const last = i === days.length - 1;
    const beat = last ? FATES[fate].end : pickMille(i === 0 ? FIRST[fate] : LATER[fate], r());
    const h = pick(beat);
    if (!last) {
      const [lo, hi] = MOVE[beat];
      mark = Math.min(MARK[1], Math.max(MARK[0], mark * (lo + r() * (hi - lo))));
    } else mark = Number.isFinite(deal.mult) ? deal.mult : 1;
    return { day, beat, h, ...headline(beat, h, deal), mark: round1(mark) };
  });
}

/** The beats a headline can have (words.mjs HEADLINES). */
export const HEADLINE_BEATS = Object.freeze(Object.keys(HEADLINES));
/** A headline's words for a deal: { title, line }. */
export function headline(beat, h, deal) {
  const list = HEADLINES[beat] ?? HEADLINES.flat;
  const x = list[Math.max(0, Math.min(list.length - 1, h))];
  return { title: fill(x.t, deal.name, deal.short), line: fill(x.l, deal.name, deal.short) };
}

// ---------------------------------------------------------------- pay
/** What one point of buzz adds to an exit of this round (times the stake). */
export const buzzStep = (round) => ROUNDS[round]?.buzz ?? ROUNDS.seed.buzz;
/** The cents an ended stake pays: nothing for a fold; else the stake times its multiple and its buzz, in whole dollars. */
export function payout(stake) {
  if (!stake || stake.fate === 'fold' || !(stake.mult > 0) || !(stake.price > 0)) return 0;
  const buzz = Math.max(0, Math.min(BUZZ_MAX, Number.isSafeInteger(stake.buzz) ? stake.buzz : 0));
  return Math.round((stake.price * (stake.mult + buzz * buzzStep(stake.round))) / 100) * 100;
}
/** The XP an ended stake names for the career (25 to 250; a fold names none). */
export const xpOf = (fate) => FATES[fate]?.xp ?? 0;
/** A multiple as a player reads it: "3x", "2.3x", "0.2x". */
export const multText = (m) => (Math.round(m * 10) / 10).toFixed(1).replace(/\.0$/, '') + 'x';
