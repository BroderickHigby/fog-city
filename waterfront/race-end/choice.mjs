// What comes after a race: one small choice, never a screen that waits (owner, 2026-12-30, on the trainer: "start the game with
// a race, and then once the race ends, have the option to do another race. Or if there's something in the area, have the
// option to do that"). Next race, the same race again, and at most two things to do that are really close. One is lit; the
// controller's D-pad moves the light, A takes it, B drives on. While a trainer rider keeps pedalling the lit one starts by
// itself when the count runs out (race to race, PR 743). Pure: no DOM, no clock.
import { distanceText } from '../units.mjs';

export const END = Object.freeze({
  /** Things to do (missions) no further than this (m, about a third of a mile), and no more of them than this. */
  nearM: 600, nearMax: 2,
  /** A trainer rider who keeps pedalling: the lit row starts after so long (s): time to read the list and move the light. */
  rideS: 10,
  /** A choice that starts nothing by itself goes after so long (s): it is a few buttons, never a wall. */
  lifeS: 14,
  /** The whole list (endList, issue 848) stays until something is picked, it is closed, or the player has driven on so far (m) with
   *  the gas down for so long (s, all in all): then he wants the road. A trainer rider rolls on by himself: for him the count decides.
   *  footOn: from here on the foot is on the gas (0 to 1): a tenth of the pedal holds 30 mph. */
  awayM: 150, awayS: 4, footOn: .05,
  /** The list's missions and challenges, at most; and so many races, the nearest, stand before them (so that both show without scrolling). */
  missions: 4, challenges: 4, racesFirst: 3,
});

/** The list's headings, in order. */
export const GROUPS = Object.freeze({ next: 'Up next', races: 'More races', city: 'Around the city', rest: 'All other races' });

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
    if (!had || meters < had.meters) best.set(s.id, { id: s.id, name: s.row.name ?? s.id, goal: s.row.goal ?? '', meters });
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
 * The whole list after a race (owner, 2026-12-29: "open the menu on the left side that has more races ... to do another race or
 * another activity around the city, so they're not just free roaming"): rows [{ id, group, label, note }]. First what is next (`first`:
 * rows of the caller's own, the getaway; then the next race and this race again), then the nearest races, then what there is to do
 * in the city: missions, then challenges, the nearest of each kind first; then all the other races, nearest first.
 *   races       [{ id, name, level, prize, miles, laps, meters, best }], every race of the list (race/index.js raceRows)
 *   next, now   the id of the next race, and of the one just raced
 *   missions    [{ id, name, goal, meters }] (nearbyThings), challenges [{ id, kind, name, meters }] (playground nearest())
 */
export function endList({ first = [], races = [], next = null, now = null, again = true, missions = [], challenges = [] } = {}) {
  const facts = (r) => [r.level ? 'Level ' + r.level : '', r.prize ? r.prize + ' to win' : '', r.miles ? r.miles + ' mi' + (r.laps > 1 ? ', ' + r.laps + ' laps' : '') : ''].filter(Boolean).join(' · ');
  const out = first.map((c) => ({ note: '', ...c, group: 'next' }));
  const onward = races.find((r) => r.id === next), same = races.find((r) => r.id === now);
  if (onward) out.push({ id: 'next', group: 'next', label: 'Next race · ' + onward.name, note: facts(onward) });
  if (again) out.push({ id: 'again', group: 'next', label: 'Race again', note: same ? same.name + (same.best ? ' · ' + same.best : '') : '' });
  const others = races.filter((it) => it.id !== next && it.id !== now).sort((a, b) => a.meters - b.meters), more = (group) => (r) => out.push({ id: 'race:' + r.id, group, label: r.name, note: facts(r) });
  others.slice(0, END.racesFirst).forEach(more('races'));
  for (const m of missions.slice(0, END.missions)) out.push({ id: 'do:' + m.id, group: 'city', label: m.name, note: [m.goal, distanceText(m.meters) + ' away'].filter(Boolean).join(' · ') });
  const kinds = new Set();
  for (const c of challenges) {
    if (kinds.size >= END.challenges) break;
    if (kinds.has(c.kind)) continue;
    kinds.add(c.kind);
    out.push({ id: 'try:' + c.id, group: 'city', label: c.name, note: [KIND_WORDS[c.kind], distanceText(c.meters) + ' away'].filter(Boolean).join(' · ') });
  }
  others.slice(END.racesFirst).forEach(more('rest'));
  return out;
}
const KIND_WORDS = Object.freeze({ trial: 'Time trial', trap: 'Speed trap', photo: 'Photo hunt', delivery: 'Delivery', drift: 'Drift', jump: 'Jump' });

/**
 * Has the player driven on from the list? `s` is what this returned before (null at first), `meters` how far he has driven since it
 * opened (drivenWay), `gas` how far the gas is down (0 to 1). { away: true } once that is END.awayM and he was on the gas for END.awayS,
 * all in all: in a city the foot comes off the gas every few seconds, and counted without a break the list stood for half a mile
 * (issue 891).
 */
export function drivenOn(s, { meters = 0, gas = 0, dt = 0 } = {}) {
  const held = (s?.held ?? 0) + (gas > END.footOn ? dt : 0);
  return { held, meters, away: meters > END.awayM && held >= END.awayS };
}
/** The way since the list opened (m): `s` as above, `from` his last place, `at` this one. Not how far off he is: round a block he comes back. */
export const drivenWay = (s, from, at) => (s?.meters ?? 0) + Math.hypot(at.x - from.x, at.z - from.z);

/**
 * The choice that is up. open(key, ids, { pick, autoS }): `ids` the buttons' ids, `pick` the lit one (an id; else the first),
 * `autoS` seconds until the lit one starts by itself (null: it never does, the choice goes after END.lifeS; with `stays` it does not go). A key that is up
 * already changes nothing, so it can be asked every frame.
 * step(dt, { hold }) returns the id that starts now, or null; `hold` (a menu is open, a rider stopped pedalling) stops the count.
 */
export function createEndChoice() {
  let key = null, ids = [], at = 0, left = null, life = 0;
  const api = {
    open(k, list, { pick = null, autoS = null, stays = false } = {}) {
      // (a choice needs a key: without one it could never be told apart or closed; a race end that gives none offers nothing)
      if (typeof k !== 'string' || !k || k === key || !list?.length) return false;
      key = k; ids = list.slice(); at = Math.max(0, ids.indexOf(pick)); left = autoS; life = stays ? Infinity : END.lifeS;
      return true;
    },
    close(prefix = '') { if (key !== null && (typeof key !== 'string' || key.startsWith(String(prefix ?? '')))) { key = null; ids = []; left = null; } },
    up: () => key !== null,
    key: () => key,
    lit: () => (key === null ? null : ids[at]),
    /** The D-pad: -1 back, +1 on, round. The count starts again for the new one. */
    move(d, autoS = null) { if (key === null) return; at = (at + d + ids.length) % ids.length; if (left !== null) left = autoS ?? left; },
    /** The count from now on (s), or none (null): the lit one then waits for a press. */
    count(s) { if (key !== null) left = s; },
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
