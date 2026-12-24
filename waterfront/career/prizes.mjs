// The career's prizes in the game (waterfront/career): who asks for what, and when. Pure: no DOM; the game's doors
// are handed in, so a Node spec drives a whole session (prizes.spec-node.mjs). The rules are in rewards.mjs.
//
//   attach       catchUp(): what a save already earned and the garage does not have yet: the rank prizes up to
//                the rank whose cash is paid (a newer rank's prizes come with its own note), the relic sets, and
//                the city once the streets module has counted (a note when anything was new)
//   a new rank   forRanks(from, to): the prizes of those ranks, granted now; the rank-up note names them
//   a relic      relicFound(): the check waits for the next frame, so the relics' own notes ("Set complete")
//                are queued first and the prize's note follows them
//   a street     streetDriven(): the same, for the city's 10% and 25% (at most every half second)
// Every grant goes through the one door, fogCityProgress.grant(kind, id, 'career'), which gives an item once and
// says whether it was new: only a new item gets a note. Without the door (no garage on this page) nothing is
// granted and nothing is said; the catch-up is tried again later.
import { PRIZES, rankPrizes, relicSets, holds, prizeNote } from './rewards.mjs';

/** Ticks between two looks at the city after a new street, and between two looks while the count is not ready. */
const CITY_EVERY = 30, CITY_POLL = 120;
/** Ticks between two tries of the catch-up while the garage's door is missing; it stops trying after this many. */
const RETRY_EVERY = 300, RETRIES = 40;
/** How long a prize's note stays (ms): long enough to read its name and where it is. */
export const PRIZE_NOTE_MS = 5600;

/**
 * door()        the progress hook (globalThis.fogCityProgress) or null
 * rank()        the highest rank whose cash is paid (the career record's `paid`)
 * relicIds()    the relic ids found (the career record's and the relics' own record)
 * city()        the percent of the city's streets driven, or null while it is not known
 * note(n)       a HUD note (ctx.notes.note)
 * sets          the relic sets (relics.mjs SETS), for the words and the tone of a set's note
 */
export function createPrizes({ door = () => null, rank = () => 1, relicIds = () => [], city = () => null, note = () => {}, sets = [] }) {
  const done = new Set(); // (the prizes known to be owned: granted now, or owned already)
  const granted = [];     // (this session's new grants, for info())
  let relicDirty = false, streetDirty = false, cityKnown = false, cityDone = false, cityWait = 0, waiting = false, retryWait = 0, retries = 0;
  const CITY = PRIZES.filter((it) => it.earn.by === 'city');
  const setOf = new Map(sets.map((s) => [s.id, s]));

  /** Grant each of `items` through the door: the ones that were new. Without a door nothing, and the catch-up waits. */
  function grant(items) {
    const out = [];
    for (const it of items) {
      if (done.has(it.id)) continue;
      const d = door();
      if (!d?.grant) { waiting = true; break; }
      let added = false;
      try { added = d.grant(it.kind, it.id, 'career') === true; } catch { waiting = true; break; }
      done.add(it.id);
      if (added) { out.push(it); granted.push(it.id); }
    }
    return out;
  }

  const cityNow = () => { try { const c = city(); return Number.isFinite(c) ? c : null; } catch { return null; } };
  const relicsNow = () => { try { return relicSets(relicIds() ?? []); } catch { return relicSets([]); } };

  function say(items, why, tone) {
    const words = prizeNote(items, why);
    if (!words) return;
    try {
      note({ kind: 'rank', key: 'prize:' + items.map((it) => it.id).join('+'), ...words, glyph: '★', tone, priority: why.by === 'city' && why.percent < 25 ? 1 : 2, ms: PRIZE_NOTE_MS });
    } catch { /* (no notes: the prize is still granted) */ }
  }

  /** What a save already earned (see the header). Returns the new grants. */
  function catchUp() {
    waiting = false;
    const c = cityNow();
    if (c !== null) cityKnown = true;
    const facts = { rank: rank(), relics: relicsNow(), city: c };
    const fresh = grant(PRIZES.filter((it) => !done.has(it.id) && holds(it, facts)));
    say(fresh, { by: 'catch-up' }, 'gold');
    cityDone = CITY.every((it) => done.has(it.id));
    return fresh;
  }

  /** The prizes of ranks after `from` up to `to`, granted now: the new ones, for the rank-up note. */
  const forRanks = (from, to) => grant(rankPrizes(from, to));

  function checkRelics() {
    const facts = { relics: relicsNow() };
    for (const it of PRIZES) {
      if (done.has(it.id) || (it.earn.by !== 'relic-set' && it.earn.by !== 'relic-all') || !holds(it, facts)) continue;
      const fresh = grant([it]);
      if (!fresh.length) continue;
      const set = setOf.get(it.earn.set);
      say(fresh, it.earn.by === 'relic-set' ? { by: 'relic-set', name: it.earn.name } : { by: 'relic-all' }, set?.tone ?? 'gold');
    }
  }

  function checkCity() {
    const c = cityNow();
    if (c === null) return false;
    cityKnown = true;
    for (const it of CITY) {
      if (done.has(it.id) || !holds(it, { city: c })) continue;
      const fresh = grant([it]);
      if (fresh.length) say(fresh, { by: 'city', percent: it.earn.percent }, 'mint');
    }
    // (both city prizes owned: the streets' numbers are not asked for again)
    cityDone = CITY.every((it) => done.has(it.id));
    return true;
  }

  /** Once a frame with the sim ticks since the last one. Cheap when nothing happened: a few flags. */
  function frame(ticks = 0) {
    if (relicDirty) { relicDirty = false; checkRelics(); }
    // (the city: after a new street, and until the streets module has its count, now and then; never once both are won)
    if (!cityDone && (streetDirty || !cityKnown)) {
      cityWait += ticks;
      if (cityWait >= (streetDirty && cityKnown ? CITY_EVERY : CITY_POLL)) {
        cityWait = 0;
        if (checkCity()) streetDirty = false;
      }
    }
    // (the garage's door was missing: try the whole catch-up again, a few times)
    if (waiting && retries < RETRIES) {
      retryWait += ticks;
      if (retryWait >= RETRY_EVERY) { retryWait = 0; retries++; if (door()?.grant) catchUp(); }
    }
  }

  return {
    catchUp, forRanks, frame,
    relicFound() { relicDirty = true; },
    streetDriven() { streetDirty = true; },
    /** For tests and pictures. */
    info: () => ({ granted: [...granted], owned: [...done], cityKnown, cityDone, waiting, retries }),
  };
}

/**
 * The relic ids found, from the relics' own record in storage ('fog-city-relics.v1': { v: 1, found: { id: time } }),
 * read only when asked (a relic found, the catch-up). Anything unreadable gives none.
 */
export function storedRelicIds(storage) {
  try {
    const raw = JSON.parse(storage?.getItem('fog-city-relics.v1') ?? 'null');
    return raw && raw.v === 1 && raw.found && typeof raw.found === 'object' && !Array.isArray(raw.found) ? Object.keys(raw.found) : [];
  } catch { return []; }
}
