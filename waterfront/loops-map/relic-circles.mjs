// The relics on the city map (waterfront/loops-map): which relic gets a search circle, and where the circle lies.
// Pure: no DOM, no clock.
//
// The map never shows where a relic is: that would end the hunt. A relic the player has a reason to look for gets a
// circle of 250 to 400 m that holds it somewhere inside and never at its middle: the circle's centre lies off the
// relic by 20 to 60 % of the radius, in a direction of its own. The radius, the direction and the offset come from a
// hash of the relic's id, so a circle never moves (a circle drawn again somewhere else would give the spot away
// where the two overlap).
//
// The reasons (the rule of this module):
//   set     a relic of its set has been found: the other nine of that set show (the first find turns the hunt
//           for its set into a plan)
//   radar   the radar has woken for it: the player has been within RADAR_M of it (createWaker records that)
// A found relic is a small mark on its own spot: its hunt is over.

/** The circle: radius (m) and how far its centre lies off the relic, as a share of the radius. */
export const CIRCLE = Object.freeze({ minR: 250, maxR: 400, minOff: 0.2, maxOff: 0.6 });
/** The radar wakes this near an unfound relic (m): relics/rules.mjs RADAR_M, and the beam shows from there. */
export const WAKE_M = 300;
/** How often the waker looks (sim ticks: twice a second). */
export const WAKE_TICKS = 30;

/** FNV-1a, 32 bits: the same number for the same text on every machine. */
export function hash32(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}
/** A small seeded generator (mulberry32): numbers in [0, 1). */
function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The search circle of a relic ({ id, x, z }): { x, z, r } in metres, the same for ever. */
export function circleOf(relic) {
  const next = seeded(hash32('loops-map:relic:' + relic.id));
  const r = CIRCLE.minR + (CIRCLE.maxR - CIRCLE.minR) * next();
  const bearing = 2 * Math.PI * next();
  const off = r * (CIRCLE.minOff + (CIRCLE.maxOff - CIRCLE.minOff) * next());
  // (a compass bearing: +x east, north is -z)
  return { x: relic.x + Math.sin(bearing) * off, z: relic.z - Math.cos(bearing) * off, r: Math.round(r) };
}

/**
 * What the map shows of the relics. relics: [{ id, set, x, z }] (relics.mjs RELICS, or the relics module's list());
 * found(id) and woke(id) are true for a relic found and for one the radar has woken for.
 * Returns { circles: [{ id, set, why: 'set' | 'radar', x, z, r }], found: [{ id, set, x, z }], started: [set ids] }.
 */
export function relicMarks(relics, found, woke = () => false) {
  const started = new Set();
  for (const r of relics) if (found(r.id)) started.add(r.set);
  const circles = [], marks = [];
  for (const r of relics) {
    if (found(r.id)) { marks.push({ id: r.id, set: r.set, x: r.x, z: r.z }); continue; }
    const why = started.has(r.set) ? 'set' : woke(r.id) ? 'radar' : null;
    if (why) circles.push({ id: r.id, set: r.set, why, ...circleOf(r) });
  }
  return { circles, found: marks, started: [...started] };
}

/**
 * The radar's memory for the map: every WAKE_TICKS sim ticks, the relics within WAKE_M of the player are marked
 * (wake(id), the map's store). relics: [{ id, x, z }]. step(ticks, x, z) with the player's place, or step(ticks) with
 * none (the start screen, a tram, the sky): returns how many were marked now. Nothing is allocated in a step.
 */
export function createWaker(relics, { woke, wake, reach = WAKE_M, every = WAKE_TICKS }) {
  const n = relics.length, xs = new Float64Array(n), zs = new Float64Array(n), done = new Uint8Array(n);
  for (let i = 0; i < n; i++) { xs[i] = relics[i].x; zs[i] = relics[i].z; done[i] = woke(relics[i].id) ? 1 : 0; }
  let wait = 0;
  const r2 = reach * reach;
  return {
    step(ticks, x, z) {
      if ((wait -= ticks) > 0) return 0;
      wait = every;
      if (!Number.isFinite(x) || !Number.isFinite(z)) return 0;
      let marked = 0;
      for (let i = 0; i < n; i++) {
        if (done[i]) continue;
        const dx = xs[i] - x, dz = zs[i] - z;
        if (dx * dx + dz * dz > r2) continue;
        done[i] = 1;
        if (wake(relics[i].id)) marked++;
      }
      return marked;
    },
  };
}
