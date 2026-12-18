// Personal bests, kept in this browser (localStorage 'fog-city-playground.v1'). With no storage (a private
// window) the bests live for the session only. Pure apart from the storage object handed in.
import { MEDALS } from './score.mjs';

export const STORE_KEY = 'fog-city-playground.v1';
const rank = (m) => (m ? MEDALS.indexOf(m) + 1 : 0);

export function createBests(storage = null) {
  let data = { bests: {}, runs: 0 };
  try { const raw = storage?.getItem(STORE_KEY); if (raw) data = { bests: {}, runs: 0, ...JSON.parse(raw) }; } catch { /* a broken record starts again */ }
  const save = () => { try { storage?.setItem(STORE_KEY, JSON.stringify(data)); } catch { /* full or blocked: keep it in memory */ } };
  return {
    get: (id) => data.bests[id] ?? null,
    all: () => ({ ...data.bests }),
    runs: () => data.runs,
    /** Count a finished run. Returns { best (the record now), isNew, previous, medalUp }. */
    record(id, { score, medal = null, detail = '' }, at = Date.now()) {
      const previous = data.bests[id] ?? null;
      data.runs++;
      const isNew = !previous || score > previous.score;
      // (the medal kept is the best one ever won, even when the best score came with a lower one)
      const keptMedal = rank(medal) > rank(previous?.medal) ? medal : previous?.medal ?? null;
      const best = isNew ? { score, medal: keptMedal, detail, at, tries: (previous?.tries ?? 0) + 1 }
        : { ...previous, medal: keptMedal, tries: (previous.tries ?? 0) + 1 };
      data.bests[id] = best;
      save();
      return { best, isNew, previous, medalUp: rank(medal) > rank(previous?.medal) };
    },
    /** Medal counts: { bronze, silver, gold, done }. */
    tally() {
      const t = { bronze: 0, silver: 0, gold: 0, done: 0 };
      for (const b of Object.values(data.bests)) { t.done++; if (b.medal) t[b.medal]++; }
      return t;
    },
  };
}
