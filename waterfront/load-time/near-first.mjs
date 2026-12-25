// After the first frame the near street goes before everything else. (Broderick, 2026-12-24: "if the game's not ready, just
// don't show the load screen. Just show the Fog City loading poster".)
//
// Some 40 MB follow the first frame: the detailed bodies of the cars (0.8 to 1.7 MB each), the full Ferry Building
// (5.3 MB), the pictures of walls and roads. They all left at once, and the street tiles that the view still lacked, 60 to
// 90 kB each, stood behind them: on a 12 Mbit/s line those were in 24 s after the first frame, their palms and lamps later
// still. The loading picture waits for the near street, so it has the line to itself until it is in (city.js settledNear) or
// NEAR_ALONE_MS after the first frame. Until then the gate (./index.js) lets through:
//   - what it never holds: the street tiles, the skyline near by, tables;
//   - policy.json "first": what stands along every street, trees and lamps above all;
//   - a file that is used within FIRST_M of the viewer, unless something stands in for it until it comes (policy.json
//     "standIn": the Ferry Building has a preview of the same shape).
// Those are also the only files that the picture waits for (stats().firstLeft, air-perf/governor.js busyNear).
import { assetKey, distanceTo } from './policy.mjs';

/** Metres. The picture waits for the full street tiles this near (city.js), so what stands on them is seen. */
export const FIRST_M = 450;
/** On a line that takes longer the rest goes too: the player does not wait for it, and the picture has gone by then. */
export const NEAR_ALONE_MS = 8000;

/** `rules`: policy.mjs makeClassifier, `base`: the page's address, `viewer()`: where the player looks from. */
export function createNearFirst({ policy, rules, base, viewer, after = (fn, ms) => setTimeout(fn, ms) }) {
  const list = (policy.first ?? []).map((s) => new RegExp(s)), standIn = (policy.standIn ?? []).map((s) => new RegExp(s));
  let open = false, begun = false, next = null, flying = 0;
  function finish() {
    if (open) return;
    open = true;
    next?.();
  }
  return {
    /** The first frame is on screen: the near street has the line. `then` runs when everything else may go. */
    begin(then) {
      if (begun) return;
      begun = true;
      next = then;
      if (open) then(); else after(finish, NEAR_ALONE_MS);
    },
    /** The near city is in: everything else may go. */
    finish,
    /** Does everything go? */
    get open() { return open; },
    /** Is this file one of the near street's own? */
    is(url) {
      const key = assetKey(url, base);
      if (key === null || standIn.some((r) => r.test(key))) return false;
      if (list.some((r) => r.test(key))) return true;
      const place = rules.placesFor(key);
      return Boolean(place?.p) && distanceTo(place, viewer()) <= FIRST_M;
    },
    /** Count a file of the near street while it is on the line. */
    track(promise) { flying++; const done = () => { flying--; }; promise.then(done, done); return promise; },
    get flying() { return flying; },
  };
}
