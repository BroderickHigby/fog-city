// The career's prizes (waterfront/career): paints and horns that can only be earned, never bought, so the next
// rank, the next relic set and the far side of the city each have a prize the player sees on the cab and hears
// in the horn. Pure: no DOM, no storage of its own. The progress store is the record: its grant() gives an item
// once, for ever, and says whether it was new (progress/store.mjs), so a reload grants nothing twice.
//
//   rank        every third rank, 3 to 30 (ranks.mjs): a paint or a horn named in the voice of its title
//   relic set   each of the five sets done (every relic of the set found), and all fifty: a paint or horn of its era
//   city        10% and 25% of the city's streets driven (the streets module's city milestones)
// The items are the catalog's earned ones (progress/catalog.mjs EARNED: `price: null` and an `earn` rule).
// earnedBy(facts) is what the facts have earned; toGrant(facts, owns) is what to grant now.
import { EARNED, earnText } from '../progress/catalog.mjs';
import { RELICS, SETS } from '../relics/relics.mjs';
import { cityPercentText } from '../streets-driven/rules.mjs';

/** The order a driver meets the prizes in: the ranks, then the city, then the relic sets by era, then all. */
const RULE_ORDER = Object.freeze({ rank: 0, city: 1, 'relic-set': 2, 'relic-all': 3 });
const SET_ORDER = new Map(SETS.map((s, i) => [s.id, i]));
const step = (it) => (it.earn.by === 'rank' ? it.earn.rank : it.earn.by === 'city' ? it.earn.percent : it.earn.by === 'relic-set' ? SET_ORDER.get(it.earn.set) ?? 99 : 0);

/** Every prize, in the order a driver meets them. */
export const PRIZES = Object.freeze([...EARNED].sort((a, b) => RULE_ORDER[a.earn.by] - RULE_ORDER[b.earn.by] || step(a) - step(b)));

/** The prize at rank `n`, or null. */
export const prizeAtRank = (n) => PRIZES.find((it) => it.earn.by === 'rank' && it.earn.rank === n) ?? null;

/** The rank prizes after rank `from`, up to and with rank `to` (several ranks at once, as back pay brings them). */
export const rankPrizes = (from, to) => PRIZES.filter((it) => it.earn.by === 'rank' && it.earn.rank > from && it.earn.rank <= to);

/** The next rank prize above rank `rank`: { rank, item }, or null once every rank prize is reached. */
export function nextRankPrize(rank) {
  const it = PRIZES.find((p) => p.earn.by === 'rank' && p.earn.rank > rank);
  return it ? { rank: it.earn.rank, item: it } : null;
}

/** The relic sets done for the relics found (`found`: any iterable of relic ids): { sets: Set of set ids, all }. */
export function relicSets(found) {
  const have = found instanceof Set ? found : new Set(found ?? []);
  const sets = new Set();
  let all = RELICS.length > 0;
  for (const s of SETS) {
    let done = false;
    for (const r of RELICS) {
      if (r.set !== s.id) continue;
      if (!have.has(r.id)) { done = false; break; }
      done = true;
    }
    if (done) sets.add(s.id);
  }
  for (const r of RELICS) if (!have.has(r.id)) { all = false; break; }
  return { sets, all };
}

/**
 * Whether the rule of prize `it` holds for `facts`: { rank (the highest rank settled), relics ({ sets, all } from
 * relicSets, or the found ids), city (the percent of the city's streets driven, or null when not known) }.
 */
export function holds(it, facts = {}) {
  const e = it?.earn;
  if (!e) return false;
  const relics = facts.relics && typeof facts.relics === 'object' && 'sets' in facts.relics ? facts.relics : relicSets(facts.relics ?? []);
  switch (e.by) {
    case 'rank': return Number.isFinite(facts.rank) && facts.rank >= e.rank;
    case 'relic-set': return relics.sets.has(e.set);
    case 'relic-all': return relics.all;
    case 'city': return Number.isFinite(facts.city) && facts.city >= e.percent;
    default: return false;
  }
}

/** The prizes the facts have earned (see holds), in the order of PRIZES. */
export function earnedBy(facts = {}) {
  const f = { ...facts, relics: facts.relics && typeof facts.relics === 'object' && 'sets' in facts.relics ? facts.relics : relicSets(facts.relics ?? []) };
  return PRIZES.filter((it) => holds(it, f));
}

/** What to grant now: the prizes earned and not owned yet. `owns(kind, id)` asks the progress store. */
export function toGrant(facts, owns = () => false) {
  return earnedBy(facts).filter((it) => {
    try { return !owns(it.kind, it.id); } catch { return true; }
  });
}

// ---------------------------------------------------------------- the words

/** "Marine layer pearl paint", "Dial-up horn". */
export const prizeName = (it) => it.name + ' ' + it.kind;
/** Where a prize is: the garage, on its tab. */
export const whereText = (it) => 'In the garage, ' + (it.kind === 'paint' ? 'Paint' : 'Horn');

const nb = (text) => String(text).replace(/ /g, '\u00a0');

/** Where several prizes are: "In the garage, Paint", "In the garage, Paint and Horn". */
export function whereAll(items) {
  const kinds = [...new Set(items.map((it) => (it.kind === 'paint' ? 'Paint' : 'Horn')))];
  return 'In the garage, ' + kinds.join(' and ');
}

/**
 * The rank-up note when the new rank brings prizes, in the order a player reads it: "New rank 6 · Fog Squinter",
 * "Marine layer pearl paint is yours", "In the garage, Paint · +$150" (`cash`: the rank's cash as text, or '').
 * The prize is the title, so a phone that shows no line still names it. Null with no prize: the rank's own note.
 */
export function rankNote(rank, title, items, cash = '') {
  if (!items?.length) return null;
  const one = items.length === 1 ? items[0] : null;
  return {
    // (no break inside "New rank 6" or the title: a narrow card wraps after the dot, "New rank 6 ·" over "Fog Squinter")
    label: nb('New rank ' + rank) + ' · ' + nb(title),
    title: one ? prizeName(one) + ' is yours' : items.length + ' prizes are yours',
    line: whereAll(items) + (cash ? ' · ' + cash : ''),
  };
}

/**
 * The note for prizes from a relic set, the city or the catch-up at the start: { label, title, line }.
 * `why`: { by: 'relic-set', name } | { by: 'relic-all' } | { by: 'city', percent } | { by: 'catch-up' }.
 */
export function prizeNote(items, why = { by: 'catch-up' }) {
  if (!items.length) return null;
  const one = items.length === 1 ? items[0] : null;
  const label = why.by === 'relic-set' ? why.name + ' set · prize'
    : why.by === 'relic-all' ? 'Every relic · prize'
      : why.by === 'city' ? why.percent + '% of the city · prize'
        : 'Career · ' + (one ? 'a prize' : 'prizes');
  const title = one ? prizeName(one) + ' is yours' : items.length + ' prizes are yours';
  const line = one ? whereText(one) : why.by === 'catch-up' ? 'For what you have done so far · in the garage' : 'In the garage';
  return { label, title, line };
}

/** The Career page's line for the next rank prize: "Rank 9 prize: Graveyard shift navy paint", or null. */
export function nextPrizeText(rank) {
  const next = nextRankPrize(rank);
  return next ? 'Rank ' + next.rank + ' prize: ' + prizeName(next.item) : null;
}

/**
 * Each prize as the Career page shows it: { item, label (what earns it: "Rank 9"), detail (how far, for a prize not
 * earned yet: "3 of 10 found", "4.27% now"; null while that is still nothing), earned (its rule holds), owned, inUse }.
 * `facts`: { rank, relics (the relic ids found), city (percent or null) }. `data` is the progress store's data
 * ({ owned, chosen }) or null when the garage is not there.
 */
export function prizeRows(facts = {}, data = null) {
  const given = facts?.relics && typeof facts.relics === 'object' && 'sets' in facts.relics ? facts.relics : null;
  const ids = given ? null : new Set(facts?.relics ?? []);
  const f = { ...facts, relics: given ?? relicSets(ids) };
  // (how many of each set are found: only from the ids)
  const inSet = new Map();
  let foundAll = 0;
  if (ids) {
    for (const r of RELICS) {
      const c = inSet.get(r.set) ?? { found: 0, total: 0 };
      c.total++;
      if (ids.has(r.id)) { c.found++; foundAll++; }
      inSet.set(r.set, c);
    }
  }
  return PRIZES.map((it) => {
    const e = it.earn, owned = Boolean(data?.owned?.[it.kind]?.includes(it.id)), earned = owned || holds(it, f);
    let detail = null;
    if (!earned && e.by === 'relic-set' && inSet.get(e.set)?.found) detail = inSet.get(e.set).found + ' of ' + inSet.get(e.set).total + ' found';
    else if (!earned && e.by === 'relic-all' && foundAll) detail = foundAll + ' of ' + RELICS.length + ' found';
    else if (!earned && e.by === 'city' && f.city >= 0.01) detail = cityPercentText(f.city) + ' now';
    return { item: it, label: earnText(e), detail, earned, owned, inUse: owned && data?.chosen?.[it.kind] === it.id };
  });
}

/**
 * The next rank's prize for the Career page's top, beside the next rank: { rank, item, need (XP to that rank) },
 * or null once every rank prize is reached. `s` is ranks.mjs standing(xp); `rankXp(n)` the XP rank n starts at.
 */
export function nextPrize(s, rankXp) {
  const next = nextRankPrize(s?.rank ?? 1);
  if (!next) return null;
  const at = rankXp(next.rank);
  return { rank: next.rank, item: next.item, need: Number.isFinite(at) ? Math.max(0, at - (s?.xp ?? 0)) : null };
}
