// The gigs on the city map (waterfront/loops-map): which open gig points to a place, and where. Pure: no DOM.
//
// A gig names something the game has (gigs/templates.mjs). Some of those have a place on the map:
//   a Playground gig ('challenge')   the challenges that count, nearest first: a tag on their pins
//     pg-kind                        every challenge of that kind ("Win a medal in a time trial")
//     pg-district                    every challenge in that Playground district ("Win a medal on Russian Hill")
//     any other                      the nearest challenge with no gold yet (or the nearest, when all have gold)
//   a gig with a city district       new blocks there, or a share of it driven ('street' and 'district' with an arg):
//                                    the district's outline and a tag at its point on a street (gigs/places.mjs)
// Fares, races, postcards, today's shift, flow, relics and blocks anywhere have no one place: no tag.
// A click on a tag sets the waypoint: to the nearest challenge that counts, or to the district's point.

/** A kind or a district gig tags at most this many pins (the nearest). */
export const MAX_TARGETS = 6;

const finite = (v) => Number.isFinite(v);
const away = (p, here) => (here && finite(here.x) && finite(here.z) ? Math.hypot(p.x - here.x, p.z - here.z) : 0);

/**
 * slots: the gigs module's info().slots ([{ id, size, title, cents, done, tpl, type, arg }]);
 * world: { challenges: [{ id, kind, name, district, x, z }], medals: { [challenge id]: 'gold' | ... },
 *          here: { x, z } or null (the player), district(id) -> { id, name, x, z } or null (gigs/places.mjs districtOf) }.
 * Returns [{ gig: { id, size, title, cents }, kind: 'challenge' | 'district', targets: [{ id, name, x, z }],
 *            district: { id, name } | null, x, z (where the tag stands), pick: { id } | { x, z } }].
 */
export function gigPlaces(slots, { challenges = [], medals = {}, here = null, district = () => null } = {}) {
  const out = [];
  const spots = (Array.isArray(challenges) ? challenges : []).filter((c) => c && typeof c.id === 'string' && finite(c.x) && finite(c.z));
  for (const s of Array.isArray(slots) ? slots : []) {
    if (!s || s.done || typeof s.id !== 'string') continue;
    const gig = { id: s.id, size: s.size, title: String(s.title ?? ''), cents: finite(s.cents) ? s.cents : 0 };
    if (s.type === 'challenge') {
      let list = spots;
      if (s.tpl === 'pg-kind') list = list.filter((c) => c.kind === s.arg);
      else if (s.tpl === 'pg-district') list = list.filter((c) => c.district === s.arg);
      if (!list.length) continue;
      // (nearest first, and a challenge that can still give a better medal before one with gold)
      const ranked = list.map((c, i) => ({ c, i, d: away(c, here), gold: medals?.[c.id] === 'gold' }))
        .sort((a, b) => a.gold - b.gold || a.d - b.d || a.i - b.i);
      const one = s.tpl !== 'pg-kind' && s.tpl !== 'pg-district';
      const targets = ranked.slice(0, one ? 1 : MAX_TARGETS).map(({ c }) => ({ id: c.id, name: typeof c.name === 'string' ? c.name : '', x: c.x, z: c.z }));
      out.push({ gig, kind: 'challenge', targets, district: null, x: targets[0].x, z: targets[0].z, pick: { id: targets[0].id } });
    } else if ((s.type === 'street' || s.type === 'district') && typeof s.arg === 'string' && s.arg) {
      const d = district(s.arg);
      if (!d || !finite(d.x) || !finite(d.z)) continue;
      out.push({ gig, kind: 'district', targets: [], district: { id: s.arg, name: String(d.name ?? s.arg) }, x: d.x, z: d.z, pick: { x: d.x, z: d.z } });
    }
  }
  return out;
}

/** A short text that changes when what the map draws of the gigs changes (the ground picture is painted again then). */
export const placesKey = (places) => places.map((p) => p.gig.id + ':' + (p.district?.id ?? p.targets.map((t) => t.id).join(','))).join('|');
