// San Francisco's painted curbs: red where nobody may stop, back from each crosswalk, and yellow loading
// zones by the shops of the busy streets. Drawn by the sidewalk material (city/street-age.mjs) from one
// attribute per curb vertex, so there is no extra mesh or draw.
import { decodeJunction } from '../src/render/street-markings.ts';
import { junctionLegs } from './junction-legs.mjs';
import { streetsById } from './street-pieces.mjs';

/** Red runs this far back from the crosswalk (the 20 ft of the daylighting law), meters. */
export const RED_M = 6.1;
/** A loading zone: from here to there, meters back from the crosswalk. */
export const YELLOW_M = [11, 23];
/** "No painted zone near this point." */
export const NO_ZONE = 999;
const REACH_M = 60;

const hash = (text) => {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
};

/** zone(edgeId, x, z, side) -> [meters back from the nearest crosswalk, 1 where a loading zone may lie]. */
export function createCurbPaint(roads, markings) {
  const edges = streetsById(roads.edges), records = junctionLegs(markings, edges), decoded = new Map();
  let index = records.now();
  const legsOf = (id) => {
    // (another index once the whole city is in)
    if (index !== records.now()) { index = records.now(); decoded.clear(); }
    if (!decoded.has(id)) decoded.set(id, records.of(id).flatMap((raw) => {
      const j = decodeJunction(raw);
      return (j?.legs ?? []).filter((leg) => leg.edge === id && leg.to > leg.from)
        .map((leg) => ({ x: j.x + leg.ox, z: j.z + leg.oz, ux: leg.ux, uz: leg.uz, to: leg.to, key: `${j.id}:${id}` }));
    }));
    return decoded.get(id);
  };
  return (edgeId, x, z, side = 0) => {
    const edge = edges.get(edgeId);
    if (!edge) return [NO_ZONE, 0];
    let best = NO_ZONE, yellow = 0;
    for (const l of legsOf(edgeId)) {
      const back = (x - l.x) * l.ux + (z - l.z) * l.uz - l.to;
      if (back < -30 || back > REACH_M || back >= best) continue;
      const busy = edge.kind === 'arterial' || edge.kind === 'collector', pick = hash(l.key + side);
      // Quiet streets keep some corners bare.
      if (!busy && pick > 0.55) continue;
      best = back;
      yellow = busy && pick < 0.3 ? 1 : 0;
    }
    return [best, yellow];
  };
}
