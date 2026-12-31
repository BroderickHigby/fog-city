// After the first frame the near street goes before everything else: the poster stands in front of the game until that street
// is ready to be seen (../menu-starts/curtain.mjs).
//
// Some 40 MB follow the first frame: the detailed bodies of the cars (0.8 to 1.7 MB each), the full Ferry Building
// (5.3 MB), the pictures of walls and roads. They all left at once, and the street tiles that the view still lacked, 60 to
// 90 kB each, stood behind them: on a 12 Mbit/s line those were in 24 s after the first frame, their palms and lamps later
// still. The loading picture waits for the near street, so it has the line to itself until it is in (city.js settledNear) or
// NEAR_ALONE_MS after the first frame. Until then the gate (./index.js) lets through:
//   - what it never holds: the street tiles, the skyline near by, tables;
//   - policy.json "first": what stands along every street, trees and lamps above all, but not what is only drawn farther
//     away or closer by (used-at.mjs: no pine grows near the Ferry Building, and no tree stands close enough for its full model);
//   - a file that is used within FIRST_M of the viewer, unless something stands in for it until it comes (policy.json
//     "standIn": the Ferry Building has a preview of the same shape; used-at.mjs `light`: a full model whose light one is
//     drawn in its place; pictures have their small copies: small-pictures.mjs).
// Those are also the only files that the picture waits for, and of them only what the camera may see: a shop front behind the
// player comes first too, but nobody waits for it (stats().firstLeft, air-perf/governor.js busyNear). Nor for a file that is
// asked for when the near city is built: it is for something farther away. (The piers half a mile up the street want the
// pictures of a stone wall that also stands next to the player. The picture stayed 2 to 4 s longer for them on a slow computer;
// on a phone line they would have come last of all. 2026-12-25)
//
// The rest of the city, 200 files and 40 MB, then goes nearest first, REST_AT_ONCE at a time and never beside a file of the
// near street. A server that sends everything at once (HTTP/2 and 3: fogcity.fun) gave each of the 200 its 200th part of the
// line, also to a bench on the player's sidewalk that was asked for a second later.
//
// The next street comes second (2026-12-25). The player drives out of the near street within ten seconds, so the files that are
// used along the way of the first half minute (air-perf/first-stretch.mjs) go in front of the rest:
//   3  the full models of what the start itself shows: the cars on the grid (policy.json "bodies") and what stands within FULL_M
//      in the picture. The picture waits for them, so that nothing changes its look before the player's eyes (waitsFull): on a
//      line that brings them within FULL_MS. On a slower one a car keeps its light body a little longer, and on a slow one
//      (line-seen.mjs QUICK) they do not even go before the picture has gone (lets);
//   2  what stands along that way: the benches and trees, the full models of its houses;
//   1  what every drive needs soon (policy.json "ahead"): the full bodies of people, 1 MB each.
import { BESIDE_M as WAY_SIDE_M, STEP_M, WAY_M, createWayDistance } from '../air-perf/first-stretch.mjs';
import { CURTAIN } from '../menu-starts/curtain.mjs';
import { QUICK } from './line-seen.mjs';
import { distanceTo } from './policy.mjs';

/** Metres. The picture waits for the full street tiles this near (city.js), so what stands on them is seen. */
export const FIRST_M = 450;
/** On a line that takes longer the rest goes too: the picture is gone by then. */
export const NEAR_ALONE_MS = CURTAIN.mostMs;
/** Files of the rest of the city on the line at once: enough to fill a fast one. */
export const REST_AT_ONCE = 8;
/** The rest does not wait for a near file longer than this after the last one was asked for or came: one that hangs holds nothing up. */
export const NEAR_STUCK_MS = 6000;
/**
 * A large file is no file that hangs. Below 8 Mbit/s LARGE bytes take longer than that: there the rest waits for as long as they take, at most
 * NEAR_STUCK_MOST_MS. (While the loading picture stands, the rest waits on every slow line anyway: lets.)
 */
export const NEAR_STUCK_MOST_MS = 20_000;
const LARGE = 6e6;
/** Metres. What stands this near in the start's picture is there in its full model when the picture goes. */
export const FULL_M = 150;
/** Once everything else is in, the picture waits this long at most for the full models, and after FULL_LOOK_MS only while they
 *  come so quickly that they are in by then. */
export const FULL_MS = 1500, FULL_LOOK_MS = 400;

/** Places are told on a grid of 50 m (scripts/qa/waterfront/load-policy.mjs), and a thing reaches past its place. */
const BESIDE_M = 60;
/** The camera still stands at the same place and looks the same way within these meters and this turn (a cosine). */
const SAME_M = 2, SAME_TURN = .999;

/**
 * May a thing at this spot be in the picture? `v`: { x, z, dx, dz, side }: the camera, its way over the ground (length 1), and
 * how far the picture reaches to each side one meter ahead of it. Somebody who looks straight down has no way: he sees all.
 */
export function inPicture([x, z], { x: x0, z: z0, dx, dz, side }) {
  if (!(side < Infinity)) return true;
  const ahead = (x - x0) * dx + (z - z0) * dz, beside = Math.abs((x - x0) * dz - (z - z0) * dx);
  return ahead > -BESIDE_M && beside < Math.max(0, ahead) * side + BESIDE_M * Math.hypot(1, side);
}

/**
 * Where a start looks from before its camera stands there: the place of its car, and the way it looks (first-stretch.mjs wayOf). The game puts
 * the camera behind the car when the files of the first frame are in. Until then it stands at 0, 0, the Ferry Building's clock: at the nine other
 * starts the line brought 2 MB of the Embarcadero in front of the start's own street (2026-12-30).
 */
export function startView(way) {
  const at = way?.[0];
  return at ? { x: at.x, y: 0, z: at.z, dx: Math.sin(at.heading), dz: -Math.cos(at.heading), side: 1 } : null;
}

/** `rules`: policy.mjs makeClassifier, `viewer()`: where the player looks from (inPicture), `standIn(key)`: is there a small copy? `rate()`: bytes a second that the line brings, 0: nobody knows. */
export function createNearFirst({ policy, rules, viewer, way = () => null, standIn = () => false, rate = () => 0, pictured = () => false, after = (fn, ms) => setTimeout(fn, ms), now = () => performance.now() }) {
  const list = (policy.first ?? []).map((s) => new RegExp(s)), stood = (policy.standIn ?? []).map((s) => new RegExp(s));
  const bodies = (policy.bodies ?? []).map((s) => new RegExp(s)), needed = (policy.ahead ?? []).map((s) => new RegExp(s));
  const toWay = createWayDistance(way), flyingAhead = new Set();
  let open = false, begun = false, next = null, rest = 0, movedAt = 0, built = false, told;
  // The wait for the full models: for which way, since when, how many came, is it over; and what stands in the start's picture.
  let fullWay = null, fullAt = null, fullIn = 0, over = false, from = null, inStart = new WeakMap();
  const flying = new Set(); // the near street's files on the line: { key, late: asked for when the near city was built, from: the camera that `seen` was asked for, seen }
  const opened = new Promise((r) => { told = r; }), behind = []; // (behind: who waits for the loading picture to go)
  const free = opened.then(() => (pictured() && slow() ? new Promise((r) => { behind.push(r); after(r, NEAR_ALONE_MS); }) : null));
  function finish() {
    if (open) return;
    open = true;
    told();
    next?.();
  }
  /** May the player see what this file is for? A file that nobody told the place of may be anywhere. */
  function seenBy(v, key) {
    const place = rules.placesFor(key), uses = place?.uses ?? (place?.p ? [place] : null);
    return !uses || uses.some(({ p, d, reach = Infinity, light, ahead }) => !light && !ahead && (p
      ? p.some((at) => Math.hypot(at[0] - v.x, at[1] - v.z) <= Math.min(FIRST_M, reach) && inPicture(at, v))
      : d <= Math.min(FIRST_M, reach)));
  }
  /** (until somebody knows how quick the line is, it counts as quick) */
  const slow = () => { const bytes = rate(); return bytes > 0 && bytes < QUICK; };
  const stuckMs = () => { const bytes = rate(); return bytes > 0 ? Math.max(NEAR_STUCK_MS, Math.min(NEAR_STUCK_MOST_MS, LARGE / bytes * 1000)) : NEAR_STUCK_MS; };
  const moved = (v, was) => !was || Math.hypot(v.x - was.x, v.z - was.z) > SAME_M || !(v.dx * was.dx + v.dz * was.dz >= SAME_TURN);
  /** A race puts the player somewhere else: its own way, its own start. */
  function lookAtWay() {
    if (way() === fullWay) return;
    fullWay = way(); fullAt = null; over = false; from = null;
  }
  /** Does the start show this at close range? (Asked of a view that stands still; once the picture is gone the answers stay.) */
  function showsFull(use) {
    const v = viewer();
    if (!use.p || use.ahead || !v || v.side === undefined) return false;
    if (moved(v, from) && !over) { from = { x: v.x, z: v.z, dx: v.dx, dz: v.dz }; inStart = new WeakMap(); }
    let yes = inStart.get(use);
    if (yes === undefined) inStart.set(use, yes = !over && use.p.some((at) => Math.hypot(at[0] - v.x, at[1] - v.z) <= Math.min(FULL_M, use.reach ?? Infinity) && inPicture(at, v)));
    return yes;
  }
  function isSeen(file) {
    const v = viewer(), was = file.from;
    if (!v || v.side === undefined) return true;
    if (moved(v, was)) {
      file.from = { x: v.x, z: v.z, dx: v.dx, dz: v.dz };
      file.seen = seenBy(v, file.key);
    }
    return file.seen;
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
    /** Is the city round the player built, at this moment (main.js, once per frame)? After a jump it is not: then every file counts again. */
    set built(is) {
      if (built && !is) for (const file of flying) file.late = false;
      built = is;
    },
    /** Does everything go? And a promise that resolves then. */
    get open() { return open; },
    opened,
    /**
     * Resolves when the line has room for what nobody waits for: when the near street is in, on a slow line when the loading picture has gone too.
     * With 12 Mbit/s the far people's detailed walk and the dogs (0.77 MB) shared it with the last palms that the picture waited for (2026-12-30).
     */
    free,
    /** Is the line so slow that only what the loading picture waits for goes behind it? (Until somebody knows its speed it counts as quick.) */
    get slow() { return slow(); },
    /** May one more file of the rest of the city go now? */
    get room() { return open && rest < REST_AT_ONCE && (flying.size === 0 || now() - movedAt > stuckMs()); },
    /**
     * May a held file go now? `turn`: { first: is it one of the near street's own, next: its turn (aheadOf) }. `behind`: the loading picture stands in
     * front of the game: the full models of the start's view only, on a slow line not even these. `ahead`: the first half minute: all that has a turn.
     */
    lets({ first, next: turn }, { behind = false, ahead = false } = {}) {
      return first || (this.room && !(behind && slow()) && turn >= (ahead ? 1 : behind ? 3 : 0));
    },
    /** Is this file (policy.mjs assetKey) one of the near street's own? */
    is(key) {
      if (!key || standIn(key) || stood.some((r) => r.test(key))) return false;
      const place = rules.placesFor(key);
      if (place?.uses) return place.uses.some((use) => !use.light && !use.ahead && distanceTo(use, viewer()) <= Math.min(FIRST_M, use.reach));
      return list.some((r) => r.test(key)) || (Boolean(place?.p) && distanceTo(place, viewer()) <= FIRST_M);
    },
    /** Which turn has this file in the first half minute: 3, 2, 1 (above), or 0: it is one of the rest. */
    aheadOf(key) {
      if (!key || !way()) return 0;
      if (bodies.some((r) => r.test(key))) return 3;
      if (needed.some((r) => r.test(key))) return 1;
      const place = rules.placesFor(key), uses = place?.uses ?? (place ? [place] : []);
      lookAtWay();
      if (uses.some(showsFull)) return 3;
      return uses.some((use) => (use.p ? toWay(use) <= Math.min(WAY_SIDE_M, (use.reach ?? Infinity) + STEP_M / 2)
        : use.d <= Math.min(WAY_M, use.reach ?? 0))) ? 2 : 0;
    },
    /** How many of these files are not here yet, all of them or those with one turn. `held`: the keys of those that have not gone. */
    leftAhead(held = [], turn = 0) {
      let n = 0;
      const count = (its) => { if (turn ? its === turn : its > 0) n++; };
      for (const key of held) count(this.aheadOf(key));
      for (const file of flyingAhead) count(file.turn);
      return n;
    },
    /** The full models that the picture still waits for; 0 from the moment on that this takes too long. */
    waitsFull(held = []) {
      lookAtWay();
      const left = over || !fullWay || slow() ? 0 : this.leftAhead(held, 3); // (on a slow line they come after the picture: lets)
      if (!left) return 0;
      fullAt ??= now();
      const since = now() - fullAt;
      over = since >= FULL_MS || (since >= FULL_LOOK_MS && fullIn * FULL_MS < (fullIn + left) * since);
      return over ? 0 : left;
    },
    /** The picture has gone. */
    shown() { over = true; for (const go of behind.splice(0)) go(); },
    /** Count a file while it is on the line: `first`, one of the near street, or one of the rest. */
    track(promise, first = true, key = null) {
      const file = { key, late: built, from: null, seen: true };
      if (first) { flying.add(file); movedAt = now(); } else { rest++; if ((file.turn = this.aheadOf(key)) > 0) flyingAhead.add(file); }
      const done = () => { if (first) { flying.delete(file); movedAt = now(); } else { rest--; flyingAhead.delete(file); if (file.turn === 3) fullIn++; } };
      promise.then(done, done);
      return promise;
    },
    /** The near street's files on the line, and how many of them the picture waits for: the camera may see what they are for,
     *  and they were asked for before the near city was built. */
    get flying() { return flying.size; },
    get left() { let n = 0; for (const file of flying) if (!file.late && isSeen(file)) n++; return n; },
    get rest() { return rest; },
  };
}
