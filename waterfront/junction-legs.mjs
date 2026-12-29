// Which junction records of street-markings.json touch a street: one index for all who ask (the paint of the road and of
// the curbs). The game starts with the records of the start area and gets the others when the whole city is in
// (load-time/start-area.mjs), so the index is read again then.
import { runSteps } from './air-perf/steps.mjs';

const NONE = [], indexes = new WeakMap();
/** Records read in one step. */
const STEP = 1000;

function* read(markings) {
  const byEdge = new Map();
  let n = 0;
  for (const raw of markings.junctions ?? []) {
    for (const leg of raw.legs ?? []) {
      const records = byEdge.get(leg[0]);
      if (records) records.push(raw); else byEdge.set(leg[0], [raw]);
    }
    if (++n % STEP === 0) yield;
  }
  return byEdge;
}

/**
 * of(edgeId): the raw records with a leg of that street, in the table's order. The same list until the next refresh.
 * refresh(): reads the table again, in steps (air-perf/steps.mjs); their result is the ids of the streets that have more records now.
 */
export function junctionLegs(markings) {
  if (!markings) return { of: () => NONE };
  if (!indexes.has(markings)) {
    const index = { byEdge: runSteps(read(markings)) };
    indexes.set(markings, {
      of: (id) => index.byEdge.get(id) ?? NONE,
      * refresh() {
        const now = yield* read(markings), grown = new Set();
        for (const [id, records] of now) if (records.length > (index.byEdge.get(id)?.length ?? 0)) grown.add(id);
        index.byEdge = now;
        return grown;
      },
    });
  }
  return indexes.get(markings);
}
