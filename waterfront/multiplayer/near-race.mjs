// Live multiplayer: two real drivers who meet in the street race each other (owner, 2026-12-29: "if we're next
// to each other, it should start us in a race together"). Each page watches the drivers round its own car; when
// another driver stays close for a few seconds, the page of the lower slot asks the room for a race on the course
// nearest them, naming who is near. The near drivers' pages say "in" by themselves (wantsIn), so nobody presses a key.
// After a race the same two must part before they are matched again, or the finish line would start the next one.
// Pure: no DOM, no three.js, no clock of its own.

export const NEAR_RACE = Object.freeze({
  /** Closer than this two drivers are next to each other (m). */
  metres: 30,
  /** They stay that close this long before the race is asked for (ms); the first part of it warns. */
  holdMs: 4_000,
  /** After a race, or a near race that did not start, two drivers are matched again only once this far apart (m)… */
  apartMetres: 120,
  /** …or this long later, whichever comes first (ms). */
  restMs: 3 * 60_000,
  /** A proposer farther than this is not "near" on this page: the race is offered as usual, with Y or N (m). */
  trust: 90,
});

const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

/**
 * step({ now, me, mySlot, others, free }) once or twice a second.
 * me: { x, z } or null (no car). others: [{ slot, name, x, z }] — drivers who could race (shown, not in a race).
 * free: this player can race now (nothing blocks it, the room's race is idle).
 * Returns null, { warn: [names] } (close: a race is coming) or { propose: [slots] } (this page asks the room).
 * done(slots, now): a race with them began, or the ask came to nothing: rest before matching them again.
 */
export function createNearRace() {
  const since = new Map(); // slot -> ms since close
  const rest = new Map(); // slot -> ms until which it is not matched (or until apart)
  let warned = false;
  return {
    step({ now, me, mySlot, others, free }) {
      if (!me) { since.clear(); warned = false; return null; }
      const close = [];
      for (const o of others) {
        const d = dist(o, me);
        if (rest.has(o.slot) && (d >= NEAR_RACE.apartMetres || now >= rest.get(o.slot))) rest.delete(o.slot);
        if (d > NEAR_RACE.metres || rest.has(o.slot)) { since.delete(o.slot); continue; }
        if (!since.has(o.slot)) since.set(o.slot, now);
        close.push(o);
      }
      for (const slot of since.keys()) if (!close.some((o) => o.slot === slot)) since.delete(slot);
      if (!free || !close.length) { if (!close.length) warned = false; return null; }
      const ready = close.filter((o) => now - since.get(o.slot) >= NEAR_RACE.holdMs);
      // (one page asks: the lowest slot among the drivers who are near. The others say "in" when the ask arrives)
      if (ready.length && ready.every((o) => o.slot > mySlot)) { warned = false; return { propose: ready.map((o) => o.slot).sort((a, b) => a - b) }; }
      if (!warned) { warned = true; return { warn: close.map((o) => o.name) }; }
      return null;
    },
    done(slots, now) { for (const s of slots) { rest.set(s, now + NEAR_RACE.restMs); since.delete(s); } warned = false; },
    info: () => ({ close: [...since.keys()], resting: [...rest.keys()] }),
  };
}

/**
 * Should this page say "in" by itself to the room's race? view: the room's race ({ phase, near, by, in, out }),
 * me: this player's slot, by: the proposer's place { x, z } or null, here: this player's { x, z } or null.
 */
export function wantsIn(view, me, by, here) {
  if (view?.phase !== 'gather' || !Array.isArray(view.near) || !view.near.includes(me)) return false;
  if (view.in?.includes(me) || view.out?.includes(me)) return false;
  return Boolean(by && here && dist(by, here) <= NEAR_RACE.trust);
}

/** The course nearest a point from the list the room offers: built [{ id, startPose: { x, z } }] -> id or null. */
export function nearestCourse(built, point) {
  let best = null, bestD = Infinity;
  for (const c of built) {
    if (!c?.startPose) continue;
    const d = Math.hypot(c.startPose.x - point.x, c.startPose.z - point.z);
    if (d < bestD) { best = c.id; bestD = d; }
  }
  return best;
}
