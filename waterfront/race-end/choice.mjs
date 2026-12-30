// What comes after a race: one small choice, never a screen that waits (owner, 2026-12-30, on the trainer: "start the game with
// a race, and then once the race ends, have the option to do another race. Or if there's something in the area, have the
// option to do that"). Next race, the same race again, and at most two things to do that are really close. One is lit; the
// controller's D-pad moves the light, A takes it, B drives on. While a trainer rider keeps pedalling the lit one starts by
// itself when the count runs out (race to race, PR 743). Pure: no DOM, no clock.
import { distanceText } from '../units.mjs';

export const END = Object.freeze({
  /** Things to do (missions) no further than this (m, about a third of a mile), and no more of them than this. */
  nearM: 600, nearMax: 2,
  /** A trainer rider who keeps pedalling: the lit choice starts after so long (s). */
  rideS: 7,
  /** A choice that starts nothing by itself goes after so long (s): it is a few buttons, never a wall. */
  lifeS: 14,
});

/**
 * The things to do near `at` ({ x, z }): the missions' open starts (missions/index.js spots(): { id, x, z, row }), the nearest
 * start of each, nearest first, no further than `within`, at most `max`. Not the story's last race or Robot night (their rows
 * carry `race` or `night`: they are not a quick thing here), and not the ids in `not`.
 */
export function nearbyThings(spots, at, { within = END.nearM, max = END.nearMax, not = [] } = {}) {
  if (!at || max <= 0) return [];
  const best = new Map();
  for (const s of spots ?? []) {
    if (!s?.row || s.row.race || s.row.night || not.includes(s.id)) continue;
    const meters = Math.hypot(s.x - at.x, s.z - at.z);
    if (!(meters <= within)) continue;
    const had = best.get(s.id);
    if (!had || meters < had.meters) best.set(s.id, { id: s.id, name: s.row.name ?? s.id, meters });
  }
  return [...best.values()].sort((a, b) => a.meters - b.meters).slice(0, max);
}

/**
 * The buttons, in order: [{ id, label }]. `next`: the next race ({ name, level }) or null; `again`: the same race can be raced
 * again; `here`: things to do, nearest first ([{ id, name, meters, label? }]); a thing's id becomes 'do:<id>'.
 */
export function endChoices({ next = null, again = true, here = [] } = {}) {
  const out = [];
  if (next) out.push({ id: 'next', label: 'Next race · ' + (next.level ? 'Level ' + next.level + ' · ' : '') + next.name });
  if (again) out.push({ id: 'again', label: 'Race again' });
  for (const t of here) out.push({ id: 'do:' + t.id, label: t.label ?? t.name + ' · ' + distanceText(t.meters) });
  return out;
}

/**
 * The choice that is up. open(key, ids, { pick, autoS }): `ids` the buttons' ids, `pick` the lit one (an id; else the first),
 * `autoS` seconds until the lit one starts by itself (null: it never does, the choice goes after END.lifeS). A key that is up
 * already changes nothing, so it can be asked every frame.
 * step(dt, { hold }) returns the id that starts now, or null; `hold` (a menu is open, a rider stopped pedalling) stops the count.
 */
export function createEndChoice() {
  let key = null, ids = [], at = 0, left = null, life = 0;
  const api = {
    open(k, list, { pick = null, autoS = null } = {}) {
      // (a choice needs a key: without one it could never be told apart or closed; a race end that gives none offers nothing)
      if (typeof k !== 'string' || !k || k === key || !list?.length) return false;
      key = k; ids = list.slice(); at = Math.max(0, ids.indexOf(pick)); left = autoS; life = END.lifeS;
      return true;
    },
    close(prefix = '') { if (key !== null && (typeof key !== 'string' || key.startsWith(String(prefix ?? '')))) { key = null; ids = []; left = null; } },
    up: () => key !== null,
    key: () => key,
    lit: () => (key === null ? null : ids[at]),
    /** The D-pad: -1 back, +1 on, round. The count starts again for the new one. */
    move(d, autoS = null) { if (key === null) return; at = (at + d + ids.length) % ids.length; if (left !== null) left = autoS ?? left; },
    /** Take one now: the lit one, or `id`. Returns its id; the choice is gone. */
    take(id = null) { const out = id ?? api.lit(); api.close(); return out; },
    step(dt, { hold = false } = {}) {
      if (key === null) return null;
      if (left === null) { if ((life -= dt) <= 0) api.close(); return null; }
      if (hold) return null;
      if ((left -= dt) <= 0) return api.take();
      return null;
    },
    /** Seconds until the lit one starts by itself, or null. */
    left: () => (key === null ? null : left),
  };
  return api;
}
