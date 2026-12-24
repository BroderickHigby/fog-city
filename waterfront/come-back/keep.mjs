// Go on where you left (owner's plan, 2026-12-24: "background/resume", "save/resume"). A phone ends the page of a
// heavy game some minutes after the player switches to another app, or when its memory runs out, and loads it
// again on return. Money, stars and records are stored, but the player stood at the Ferry Building again.
// So the running game keeps a small record of the place: every few seconds, and as the page is hidden. The
// record goes when the page is left the ordinary way (pagehide: a reload, a link, a closed tab), like the run
// record of crash-report.mjs. A record that is still there when the page opens means the last run was cut off:
// the city then loads round that place, and the menu's first button is "Go on".
// Not kept: a fare or a race under way (neither goes on fairly after minutes away).
// Pure: storage and clock are passed in. The page side: ./arrive.js and ./index.js; main.js says what to keep.

export const COME_BACK = Object.freeze({
  key: 'fog-city.come-back.v1',
  /** The `?view=` of a page that starts from the record: every reader of the address then knows it is not the opening race. */
  view: 'come-back',
  /** A record older than this is a new visit: it starts as the first one did. */
  forMs: 12 * 60 * 60_000,
  beatMs: 5000,
  /** A place that ended the page this many times in a row, each within `steadyMs` of play, is not offered again. */
  tries: 2,
  steadyMs: 60_000,
});

/** Addresses that still say nothing about where or how to start. Any other setting is the player's own link, a test or a film. */
const PLAIN = new Set(['analytics', 'board', 'comeBack', 'graphicsRetry', 'mp', 'mute', 'portrait', 'quality', 'weather']);

/** May a page with this address start from the record? `?comeBack=0`: never; `?comeBack=1`: yes, whatever else it says. */
export function mayComeBack(params) {
  const asked = params.get('comeBack');
  if (asked === '0' || asked === '1') return asked === '1';
  return [...params.keys()].every((key) => PLAIN.has(key) || (key === 'view' && params.get(key) === COME_BACK.view));
}

const within = (v, most) => Number.isFinite(v) && Math.abs(v) <= most;
const word = (v, most = 60) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, most) : null);
const whole = (v) => (Number.isInteger(v) && v >= 0 ? v : null);

/** What the ten-minute loop hands over (sticky/index.js keep()): a small plain object, or nothing. */
function smallObject(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  try { const text = JSON.stringify(v); return text.length <= 1000 ? JSON.parse(text) : null; } catch { return null; }
}

/** The record with only the fields and values this version knows, or null for one that is damaged, foreign or too old. */
export function readRecord(v, now, forMs = COME_BACK.forMs) {
  if (!v || typeof v !== 'object' || v.v !== 1 || !Number.isFinite(v.at)) return null;
  const age = now - v.at;
  // (a clock set back by a little is no reason to lose the place)
  if (age > forMs || age < -60_000) return null;
  if (!within(v.x, 30_000) || !within(v.z, 30_000) || !within(v.y, 1000) || !within(v.heading, 1e6)) return null;
  const ride = word(v.ride?.id);
  return {
    v: 1, at: v.at,
    x: v.x, y: v.y, z: v.z, heading: Math.atan2(Math.sin(v.heading), Math.cos(v.heading)),
    // (a point to find the nearest free lane from, not a place where the car stood)
    lane: v.lane === true,
    ride: ride ? { id: ride, tint: whole(v.ride.tint) ?? 0, paint: whole(v.ride.paint) } : null,
    weather: word(v.weather, 20), street: word(v.street),
    run: smallObject(v.run), tries: whole(v.tries) ?? 0,
  };
}

function remove(storage) {
  try { storage?.removeItem?.(COME_BACK.key); } catch { /* storage is optional */ }
}

/**
 * The record of a run that was cut off, for the page that opens now, or null. It stays in the store with one more
 * try counted, so a page that ends again before it is played still finds the place, but not for ever.
 */
export function takeRecord(storage, now) {
  let kept = null;
  try { kept = readRecord(JSON.parse(storage?.getItem?.(COME_BACK.key) ?? 'null'), now); } catch { kept = null; }
  if (!kept || kept.tries >= COME_BACK.tries) { remove(storage); return null; }
  kept.tries++;
  try { storage.setItem(COME_BACK.key, JSON.stringify(kept)); } catch { /* storage is optional */ }
  return kept;
}

/** Forget the place: the player chose another start. */
export const dropRecord = remove;

/** The record of the page that runs now. `tries`: of the record the page started from. */
export function createKeeper(storage, { now = () => Date.now(), tries = 0 } = {}) {
  let playedFrom = null, written = false, held = false, left = false;
  return {
    /** Keep this place (see readRecord for the fields). False when it cannot be kept. */
    keep(place) {
      // (a page that is left turns hidden after pagehide: that must not bring the record back)
      if (left) return false;
      const at = now();
      playedFrom ??= at;
      const kept = readRecord({ ...place, v: 1, at, tries: at - playedFrom >= COME_BACK.steadyMs ? 0 : tries }, at);
      if (!kept) return false;
      try { storage.setItem(COME_BACK.key, JSON.stringify(kept)); } catch { return false; }
      written = true;
      return true;
    },
    /** The game itself is about to load the page again (another picture quality, a stopped game): the place stays. */
    hold() { held = true; },
    /** The page is left. True when its place was forgotten; a page that was not played keeps the record it came with. */
    leave() {
      left = true;
      if (held || !written) return false;
      remove(storage);
      written = false;
      return true;
    },
    /** The browser shows the same page again (its back button). */
    again() { left = false; },
    info: () => ({ written, held, left, tries, steady: playedFrom !== null && now() - playedFrom >= COME_BACK.steadyMs }),
  };
}

/** On foot farther than this from the taxi, or on a streetcar, the taxi comes to the player's nearest street. */
export const WALK_BACK_M = 60;

/**
 * What to keep of the game now, or null to leave the record as it is. `car`: the player's car (the taxi, when they
 * walk); `taxi`: the taxi, when they drive another car or ride a streetcar; `ride`: { id, tint, paint } of that
 * other car, `tram`: they ride a streetcar; `walker`: the player on foot.
 */
export function placeOf({ mode, driving, car, taxi = null, ride = null, tram = false, walker = null }) {
  if (mode === 'intro' || !driving) return null;
  const at = tram ? taxi : car;
  if (!at || at.grounded === false) return null;
  const who = walker ?? (tram ? car : null);
  if (who && Math.hypot(who.x - at.x, who.z - at.z) > WALK_BACK_M) return { x: who.x, y: who.y, z: who.z, heading: who.heading ?? 0, lane: true, ride: null };
  return { x: at.x, y: at.y, z: at.z, heading: at.heading, lane: false, ride: tram || walker ? null : ride };
}
