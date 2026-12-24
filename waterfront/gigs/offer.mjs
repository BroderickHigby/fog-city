// What the game has on offer for a gig to name (waterfront/gigs), read from the game's hooks each time a gig
// is dealt. Pure: the hooks are handed in (index.js passes the page's globals), so a spec drives it with fakes
// shaped like the real ones. Every hook is optional and may be broken: a part that cannot be read is simply not
// on offer, and nothing here throws.
//
//   loops       __fogLoops          modules(): the loops attached (flow, streets and relics gigs need theirs)
//   playground  __fogPlayground     list(): the challenges ({ id, kind, name, district, start: { x, z } });
//                                   state().bests: { [id]: { medal } } the best medal of each
//   album       __album             info(): { found: [ids] (a count in older builds), total }
//   daily       __daily             info(): { day, shift (null until today's shift is loaded), record: { days: { [day]: … } } }
//   progress    fogCityProgress     info().store.rivals: { [id]: { step, rematch } }: step 2 and not won is an open rematch
//   car         the cab ({ x, z }): what "near" is measured from
//   totals      { blocks, names }: the road graph's drivable blocks and street names (0 while not counted)
import { emptyOffer } from './rules.mjs';

const call = (fn) => { try { return fn(); } catch { return null; } };
const finite = (v) => Number.isFinite(v);

/** The offer (rules.mjs emptyOffer, filled in). */
export function readOffer({ loops = null, playground = null, album = null, daily = null, progress = null, car = null, totals = null } = {}) {
  const o = emptyOffer();
  const mods = call(() => loops?.modules?.());
  if (Array.isArray(mods)) { o.flow = mods.includes('flow'); o.streets = mods.includes('streets'); o.relics = mods.includes('relics'); }

  const list = call(() => playground?.list?.());
  if (Array.isArray(list)) {
    const bests = call(() => playground.state?.().bests) ?? {};
    for (const c of list) {
      if (!c || typeof c.id !== 'string' || !c.id || typeof c.kind !== 'string' || !c.kind) continue;
      const x = c.start?.x ?? c.x, z = c.start?.z ?? c.z;
      o.challenges.push({ id: c.id, kind: c.kind, district: typeof c.district === 'string' ? c.district : null, name: typeof c.name === 'string' ? c.name : null, x: finite(x) ? x : null, z: finite(z) ? z : null });
      const medal = bests && typeof bests === 'object' ? bests[c.id]?.medal : null;
      if (typeof medal === 'string' && medal) o.medals[c.id] = medal;
    }
  }

  const book = call(() => album?.info?.());
  if (book && finite(book.total)) {
    const found = Array.isArray(book.found) ? book.found.length : Number(book.found) || 0;
    o.postcardsLeft = Math.max(0, book.total - found);
  }

  // (today's shift is loaded and not finished yet today: a gig sends the player to it once a day at most)
  const shift = call(() => daily?.info?.());
  o.daily = Boolean(shift?.shift) && typeof shift.day === 'string' && !shift.record?.days?.[shift.day];

  const rivals = call(() => progress?.info?.().store?.rivals);
  if (rivals && typeof rivals === 'object') for (const id in rivals) if (rivals[id]?.step === 2 && rivals[id].rematch !== 'won') o.rematch = true;

  if (car && finite(car.x) && finite(car.z)) o.here = { x: car.x, z: car.z };
  o.blocks = finite(totals?.blocks) ? totals.blocks : 0;
  o.names = finite(totals?.names) ? totals.names : 0;
  return o;
}

const WALK = new Set(['stairs', 'path']);
/** The road graph's drivable blocks and street names (the walk-only edges do not count). */
export function roadTotals(roads) {
  const names = new Set();
  let blocks = 0;
  for (const e of roads?.edges ?? []) {
    if (!e || WALK.has(e.kind)) continue;
    blocks++;
    if (typeof e.name === 'string' && e.name) names.add(e.name);
  }
  return { blocks, names: names.size };
}
