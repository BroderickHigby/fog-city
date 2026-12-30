// The rows of the list after a race with what each one does (choice.mjs endList has the order and the words). Used by main.js (the
// result card) and sticky/index.js (after the opening race), so that both open the same list.
import { END, endList, nearbyThings } from './choice.mjs';

/** So far that a mission anywhere in the city counts (m): in the list every one is one press away. */
const WHOLE_CITY = 1e6;

/**
 * race: race/index.js. missions, playground: globalThis.__fogMissions, __fogPlayground (or null). car: the player's.
 * now: the id of the race just raced, next: of the next one. first: rows of the caller's own ({ id, label, note, run }).
 * not: mission ids that stay out. leave(): what is up ends before something else begins. again(): this race once more.
 */
export function endOffer({ race, missions = null, playground = null, car, now = null, next = null, first = [], not = [], leave = () => {}, again }) {
  const races = race.raceRows(car);
  const rows = endList({
    first, races, now, next, again: Boolean(again),
    missions: nearbyThings(missions?.spots?.() ?? [], car, { within: WHOLE_CITY, max: END.missions, not }),
    challenges: (playground?.nearest?.(car.x, car.z, 40) ?? []).map((c) => ({ id: c.id, kind: c.kind, name: c.name, meters: c.d })),
  });
  const own = new Map(first.map((c) => [c.id, c.run]));
  return rows.map((c) => {
    const at = c.id.indexOf(':'), id = c.id.slice(at + 1);
    const run = own.get(c.id)
      ?? (c.id === 'next' ? () => race.goRace(next, car) : c.id === 'again' ? again
        : c.id.startsWith('race:') ? () => race.goRace(id, car)
          : c.id.startsWith('do:') ? () => { race.stop(car); missions?.play?.(id); }
            : () => { race.stop(car); playground?.startFromMap?.(id); });
    return { ...c, run: own.has(c.id) ? run : () => { leave(c.id); run(); } };
  });
}
