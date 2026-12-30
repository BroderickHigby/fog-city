// Who Dax is (issue 717, owner 2026-12-28: "when the guy Dax talks, it's not immediately clear ... what his deal is").
// A new player meets him with a short line under his name on his caption: who he is, and what he wants or what to do about
// him. After MEET of his lines only the name shows again (few words, 2026-12-25). And once, at Go of the first opening race,
// he says who he is and what is at stake. Pure: no DOM, no clock; `store` is localStorage or null.

import { LINES } from './state.mjs';

/** His lines with the role line under the name; then the name alone. */
export const MEET = 5;
export const ROLE = 'Robot-car billionaire';
export const ROLE_LINES = Object.freeze({
  race: ROLE + ' · beat him to the line',
  street: ROLE + ' · wants robots driving every car',
});
/** What he says at Go of the first opening race: with the $1,000 while the finish still pays it, else without. */
export const INTRO_LINES = Object.freeze({ paid: LINES.intro[0], free: LINES.intro[1] });
const KEY = 'fogcity.daxMet.v1';

/** The phases of a race in which Dax drives beside the player (state.mjs). */
const RACING = new Set(['grid', 'countdown', 'racing']);

export function createDaxIntro(store = null) {
  let kept = { met: 0, intro: false };
  try {
    const read = JSON.parse(store?.getItem(KEY) ?? 'null');
    if (read && typeof read === 'object') kept = { met: Number.isInteger(read.met) && read.met > 0 ? read.met : 0, intro: read.intro === true };
  } catch { /* damaged or private: he is met again */ }
  const write = () => { try { store?.setItem(KEY, JSON.stringify(kept)); } catch { /* this visit only */ } };
  let lastKey = null, lastRole = '';
  return {
    /**
     * The line under his name for a caption of Dax, or ''. `key`: the caption's own key (who + text + when), so one caption
     * counts once and keeps its line while it stands; `phase`: the race's phase (state.mjs).
     */
    role(key, phase = 'idle') {
      if (key === lastKey) return lastRole;
      lastKey = key;
      lastRole = kept.met < MEET ? (RACING.has(phase) ? ROLE_LINES.race : ROLE_LINES.street) : '';
      if (lastRole) { kept.met++; write(); }
      return lastRole;
    },
    /** At Go of an opening race: his introduction the first time (`pays`: the finish still pays $1,000), else null. */
    intro(pays = true) {
      if (kept.intro) return null;
      kept.intro = true; write();
      return pays ? INTRO_LINES.paid : INTRO_LINES.free;
    },
    info: () => ({ ...kept }),
  };
}
