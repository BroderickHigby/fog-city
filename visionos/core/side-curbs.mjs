// The side streets' kerbs, as the web game streams them round the cab (waterfront/neighborhood-curbs.mjs
// createNeighborhoodCurbs, made by waterfront/roadside.js createCurbView over presidio-frontages'
// curbRoads(roads) and the corrected street markings; main.js updates it at the start of every
// tick with the cab, and puts it back round the car wherever the car is put down). Its strips are
// the game's own records, and its tyres touch them with the route's kerbs (`stream.contactWith`).
//
// A strip's ends are trimmed by every street that meets its own at a corner (how many streets meet
// there, how wide the widest is, and that corner's junction legs), so the stream needs, beyond the
// slice's own streets, the streets that meet them and those corners' junction records: the slice
// carries them as `kerbs` (visionos/tools/export-slice.mjs sideCurbRecord), each street with its
// place among the city's streets, which the stream's own ranking of strips reads. With them every
// chunk of strips within reach of the course is the whole city's to the bit; the exporter checks
// it and visionos/tests/side-curbs.spec-node.mjs holds it.
// Pure data and the game's modules: no three.js, no DOM.
import { createNeighborhoodCurbs, CHUNK_M } from '../../waterfront/neighborhood-curbs.mjs';
import { curbRoads } from '../../waterfront/presidio-frontages/site.mjs';

export { CHUNK_M };

/** A chunk's place as one whole number, for the app's events: its key "cx,cz" in the game's own grid. */
export const chunkCode = (chunk) => (chunk.cx + 1024) * 2048 + (chunk.cz + 1024);
/** The game's key of a chunk from its code (chunkCode). */
export const chunkKeyOf = (code) => `${Math.floor(code / 2048) - 1024},${(code % 2048) - 1024}`;

/**
 * The streets the stream reads: the slice's own, with the streets that meet them at their corners
 * in among them where the city has them (each carried street's `at`: how many of the slice's
 * streets come before it in the city's list).
 */
export function sideCurbStreets(slice) {
  const own = slice.roads.edges, extra = slice.kerbs?.edges ?? [];
  const edges = [];
  let k = 0;
  for (const { at, edge } of extra) {
    while (k < at) edges.push(own[k++]);
    edges.push(edge);
  }
  while (k < own.length) edges.push(own[k++]);
  return { ...slice.roads, edges };
}

/** The junction records the stream reads: the slice's own and those at the carried corners. */
export const sideCurbMarkings = (slice) => ({ junctions: [...(slice.markings?.junctions ?? []), ...(slice.kerbs?.junctions ?? [])] });

/** The game's stream of side-street kerbs over the slice, or null for a slice that does not carry them. */
export function makeSideCurbs(slice, world, route) {
  if (!slice.kerbs) return null;
  return createNeighborhoodCurbs(curbRoads(sideCurbStreets(slice)), world, { route, markings: sideCurbMarkings(slice) });
}
