// Which junction records of street-markings.json touch a street. The game starts with the records of the start area and
// gets the others when the whole city is in (load-time/start-area.mjs), so a list made from them has to be read again.
const NONE = [];

function read(markings) {
  const byEdge = new Map();
  for (const raw of markings?.junctions ?? []) for (const [id] of raw.legs ?? []) {
    if (!byEdge.has(id)) byEdge.set(id, []);
    byEdge.get(id).push(raw);
  }
  return byEdge;
}

/**
 * of(edgeId): the raw records with a leg of that street, in the table's order.
 * refresh(): reads the table again, and returns the ids of the streets that have more records now.
 */
export function junctionLegs(markings) {
  let byEdge = read(markings);
  return {
    of: (id) => byEdge.get(id) ?? NONE,
    refresh() {
      const before = byEdge, grown = new Set();
      byEdge = read(markings);
      for (const [id, records] of byEdge) if (records.length > (before.get(id)?.length ?? 0)) grown.add(id);
      return grown;
    },
  };
}
