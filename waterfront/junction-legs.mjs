// Which junction records of street-markings.json touch a street: one index for all who ask (the paint of the road and of
// the curbs). The game starts with the records of the start area and gets the others when the whole city is in
// (load-time/start-area.mjs), so the index is read again then. The index is numbers.
import { eachLegStreet } from '../src/render/junction-rows.ts';
import { runSteps } from './air-perf/steps.mjs';

const NONE = [], indexes = new WeakMap();
/** Records read in one step. */
const STEP = 1000;

/** The records of street n (its place in the city's list) are rows[items[k]], k from starts[n] to starts[n + 1]. */
function* read(markings, streets) {
  // (the table fills its own list again when the whole city is in, so the index holds the rows it was made of)
  const rows = [...markings.junctions ?? NONE], starts = new Uint32Array(streets.edges.length + 2);
  function* each(visit) {
    for (let r = 0; r < rows.length; r++) {
      eachLegStreet(rows[r], (id) => { const n = streets.number(id); if (n !== undefined) visit(n, r); });
      if (r % STEP === STEP - 1) yield;
    }
  }
  // (counted two places on, then summed: starts[n + 1] is where street n begins, and it moves on to its end while the rows are written)
  yield* each((n) => starts[n + 2]++);
  for (let n = 1; n < starts.length; n++) starts[n] += starts[n - 1];
  const items = rows.length > 65536 ? new Uint32Array(starts.at(-1)) : new Uint16Array(starts.at(-1));
  yield* each((n, r) => { items[starts[n + 1]++] = r; });
  return { rows, starts, items };
}

/**
 * `streets`: streetsById() of the city's streets; only the first one who asks for a table has to give them.
 * of(edgeId): the raw records with a leg of that street, in the table's order.
 * now(): the index itself, another object after each refresh.
 * refresh(): reads the table again, in steps (air-perf/steps.mjs); their result is the ids of the streets that have more records now.
 */
export function junctionLegs(markings, streets) {
  if (!markings) return { of: () => NONE, now: () => NONE };
  if (!indexes.has(markings)) {
    const held = { index: runSteps(read(markings, streets)) }, count = (i, n) => i.starts[n + 1] - i.starts[n];
    indexes.set(markings, {
      of(id) {
        const n = streets.number(id), { rows, starts, items } = held.index, out = [];
        if (n !== undefined) for (let k = starts[n]; k < starts[n + 1]; k++) out.push(rows[items[k]]);
        return out;
      },
      now: () => held.index,
      * refresh() {
        const before = held.index, after = yield* read(markings, streets), grown = new Set();
        streets.edges.forEach((e, n) => { if (count(after, n) > count(before, n)) grown.add(e.id); });
        held.index = after;
        return grown;
      },
    });
  }
  return indexes.get(markings);
}
