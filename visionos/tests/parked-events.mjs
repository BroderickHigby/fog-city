// A slice's parked fleet and the game's whole fleet count their cars differently (the game's has
// the whole city's, and its lots), and a core's 'parkedView' and 'parked' events count a car by its
// place in that core's own list. To hold a drive on the slice to the same drive on the game's whole
// city, both cores' events are rewritten here to name each car by its id.

/**
 * `(events) => events` for one core: parked events name cars by id. `only` (a Set of ids): the cars
 * to keep; a view event that then says nothing is dropped. Every other event passes through.
 */
export function namedParked(core, only = null) {
  const ids = core.parkedInfo()?.cars.map((c) => c.id) ?? [];
  const keep = (id) => !only || only.has(id);
  return (events) => events.flatMap((e) => {
    if (e.type === 'parked') {
      if (!keep(e.id)) return [];
      const { index, ...rest } = e;
      return [rest];
    }
    if (e.type !== 'parkedView') return [e];
    const show = [];
    for (let k = 0; k < e.show.length; k += 2) if (keep(ids[e.show[k]])) show.push(ids[e.show[k]] + ' ' + e.show[k + 1]);
    const hide = e.hide.map((i) => ids[i]).filter(keep);
    return e.reset || show.length || hide.length ? [{ type: e.type, reset: e.reset, show: show.sort(), hide: hide.sort() }] : [];
  });
}

/** The ids of a core's parked cars. */
export const parkedIds = (core) => new Set(core.parkedInfo()?.cars.map((c) => c.id) ?? []);
