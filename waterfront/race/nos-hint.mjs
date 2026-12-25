// Race Dax: the NOS hint (owner, 2026-11-30: "let them know to grab it and press shift to use it").
// Pure: no DOM, no clock; the storage is passed in. The rule:
//  - In the first race (the hint was never shown on this browser), as the car comes within `ahead` m
//    of the course's first row of NOS bottles: "Grab the NOS · Shift to use it" for `show` seconds
//    (or until the first bottle is taken).
//  - Once in a race, `afterPickup` s after the player's first bottle, if the boost is still unused:
//    "NOS ready · Shift to use it" for `afterShow` seconds.
//  - Never again once the player fires a boost: that is remembered (localStorage, `key`), and the
//    hint on screen goes at once.
// The key named by the device: Shift on a keyboard, "tap Boost" on a touch screen, LB on a gamepad.

export const NOS_HINT = Object.freeze({
  key: 'fogcity.race.nosHint',
  ahead: 140, // m before the first row
  past: 30, // m after it, the approach hint is still allowed to start
  show: 5, // s
  afterPickup: 1.2, // s after the first bottle
  afterShow: 4.5, // s
});

/** The boost's button on each device, shown beside the bottles as well (hud-boost.js); a phone has a Boost button on the screen. */
export const BOOST_KEY = Object.freeze({ keys: 'Shift', pad: 'LB', touch: null });

/** The hint's words for `kind` ('grab' | 'ready') on `device` ('keys' | 'touch' | 'pad'). */
export function hintText(kind, device = 'keys') {
  const head = kind === 'ready' ? 'NOS ready' : 'Grab the NOS';
  const use = device === 'touch' ? 'tap Boost' : (BOOST_KEY[device] ?? BOOST_KEY.keys) + ' to use it';
  return head + ' · ' + use;
}

/** What this browser remembers: { approached (the first-race hint was shown), used (boost was fired) }. */
export function readHint(storage) {
  try {
    const v = JSON.parse(storage?.getItem?.(NOS_HINT.key) ?? 'null');
    return { approached: Boolean(v?.approached), used: Boolean(v?.used) };
  } catch { return { approached: false, used: false }; }
}
export function writeHint(storage, saved) {
  try { storage?.setItem?.(NOS_HINT.key, JSON.stringify({ approached: saved.approached, used: saved.used })); return true; } catch { return false; }
}

export function createHint(saved = { approached: false, used: false }) {
  return { saved: { ...saved }, racing: false, clock: 0, kind: null, until: 0, pickedAt: null, afterDone: false, taken: 0 };
}

/**
 * One drawn frame. s: { racing (the race runs, after Go), at (the player's course metre), first (the
 * metre of the course's first bottle, or null), taken (bottles the player took this race), bursts
 * (boost bursts fired this race, or ever with ?tune), dt }. Returns { hint, show ('grab' | 'ready' |
 * null), save (the record to store, when it changed, else null) }.
 */
export function stepHint(h, { racing = false, at = 0, first = null, taken = 0, bursts = 0, dt = 0 } = {}) {
  let saved = h.saved, save = null;
  const clock = h.clock + dt;
  if (bursts > 0 && !saved.used) { saved = { ...saved, used: true }; save = saved; }
  if (saved.used) return { hint: { ...h, saved, clock, racing, kind: null, until: 0 }, show: null, save };
  let { kind, until, pickedAt, afterDone } = h;
  // (a new race: the once-per-race part starts over)
  if (racing && !h.racing) { pickedAt = null; afterDone = false; kind = null; }
  if (!racing) return { hint: { ...h, saved, clock, racing, kind: null, until: 0, taken: 0 }, show: null, save };
  // The first-race hint, near the first row.
  if (!saved.approached && first !== null && at >= first - NOS_HINT.ahead && at <= first + NOS_HINT.past && taken === 0) {
    saved = { ...saved, approached: true }; save = saved;
    kind = 'grab'; until = clock + NOS_HINT.show;
  }
  // The first bottle: the grab hint is done; the ready hint follows if the boost stays unused.
  if (taken > 0 && h.taken === 0 && pickedAt === null) { pickedAt = clock; if (kind === 'grab') kind = null; }
  if (pickedAt !== null && !afterDone && clock - pickedAt >= NOS_HINT.afterPickup) {
    afterDone = true; kind = 'ready'; until = clock + NOS_HINT.afterShow;
  }
  if (kind && clock >= until) kind = null;
  return { hint: { saved, racing, clock, kind, until, pickedAt, afterDone, taken }, show: kind, save };
}

/** The metre of the first bottle on a course: the least `s` of its cells (null when there are none). */
export function firstCellMetre(cells) {
  let s = null;
  for (const c of cells ?? []) if (c.type === 'boost' && (s === null || c.s < s)) s = c.s;
  return s;
}
