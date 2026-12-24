// Files the start asks for but the first frame does not wait for. On a slow connection the gate
// (./index.js) holds them until the street is on screen, so they do not share the line with the
// files the frame does wait for (the people, the cars, the street's own tiles).
//
// Measured 2026-12-13: each file here was held back in a test load and the first frame came all
// the same. Together they are 2.2 MB of the 6 MB the start asked for between the 'world' mark and
// the first frame. A file must leave this list when the start begins to wait for it; should that be
// missed, the gate lets the held files go as soon as nothing else is on the line (IDLE_RELEASE_MS), or
// nothing on it has moved for a while (STUCK_MS).
export const AFTER_FRAME = Object.freeze([
  'models/crowd/driver.glb', // the driver takes the seat a moment after the street shows
  'models/anim/mixamo-crowd.json', // near walkers: their stand-ins walk until the bodies are in
  'models/anim/mixamo-dodge.json',
  'tiles/sf/storefronts.json', // shop doors, signs and patios
  'tiles/sf/storefront-names.json',
  'tiles/sf/hydrants.json',
  'tiles/sf/muni.json', // tables near the stops (the rails and stations of the start: start-transit.json)
  'models/waterfront-fleet/distance-bodies.glb', // far cars wear their family's distant mesh until then
]);
const KEYS = new Set(AFTER_FRAME);
/** key: a request's path under the asset root (policy.mjs assetKey). */
export const afterFrame = (key) => KEYS.has(key);
/** Held files go when no request has moved for this long: the line is free, or the start waits for one of them after all. */
export const IDLE_RELEASE_MS = 1500;
/**
 * Held files also go when nothing on the line has moved for this long while requests are still open:
 * a request that hangs (a game server that does not answer) must not keep the start waiting on a held file.
 */
export const STUCK_MS = 5000;
/** After the frame the held files have the line to themselves for at most this long; then every other held file joins. */
export const ALONE_MS = 3000;

/**
 * The hold itself, apart from the gate so it can be tested: wait() resolves when the files may go.
 *   busy()  requests in flight now        idleFor()  ms since a request last started or finished
 */
export function createLaterHold({
  busy, idleFor,
  every = (fn, ms) => setInterval(fn, ms), stop = clearInterval, after = (fn, ms) => setTimeout(fn, ms),
}) {
  const waiting = [];
  let timer = null, open = false, alone = 0, next = null;
  const check = () => {
    const idle = idleFor();
    if (!open && waiting.length && idle > IDLE_RELEASE_MS && (busy() === 0 || idle > STUCK_MS)) release(false);
    if ((open || !waiting.length) && timer !== null) { stop(timer); timer = null; }
  };
  function release(first) { for (const go of waiting.splice(0)) go(first); }
  function others() { alone = 0; const go = next; next = null; go?.(); }
  return {
    /**
     * Resolves when the first frame is on screen, when the line has been free for IDLE_RELEASE_MS, or
     * when nothing on it has moved for STUCK_MS.
     * With true, the file goes first after the frame: call arrived() when it is in.
     */
    wait() {
      if (open) return Promise.resolve(false);
      return new Promise((go) => { waiting.push(go); timer ??= every(check, 250); });
    },
    /**
     * The first frame is on screen: let the held files go, now and from here on. `then` runs when
     * those are in or after ALONE_MS (at once when none was held): the gate then lets the rest go.
     */
    open(then) {
      if (open) return;
      open = true;
      next = then ?? null;
      alone = waiting.length;
      release(true);
      check();
      if (alone) after(others, ALONE_MS); else others();
    },
    /** A file that wait() answered with true is in. */
    arrived() { if (alone > 0 && --alone === 0) others(); },
    /** The held files are on the line by themselves: nothing else starts. */
    alone: () => alone > 0,
    held: () => waiting.length,
    check,
  };
}
