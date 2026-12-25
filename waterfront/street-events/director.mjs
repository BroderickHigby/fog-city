// The director of the street events: when the next one comes, which one, and where on the road ahead. Pure: no DOM, no
// clock, no Math.random (the caller hands in the seconds, a random function, and what the road ahead is like).
//
// Why (owner, 2026-12-24): "it's a little bit boring because it's such a big city ... there needs to be more stimulation".
// On 132 simulated free-roam drives nothing was near the player for 85 seconds of 100. So: one thing to react to after
// another, a surprise every 30 to 60 seconds, always ahead of the player, never two at a time, and room to breathe after each.
//
//   const director = createDirector({ kinds, rand, record });
//   each frame:  const cue = director.step({ dt, state, x, z, speed, fog, place, fit });
//     null                          nothing to do
//     { type: 'begin', kind, at }   build it at `at` now. `at` null: it comes along with the player and needs no spot
//     { type: 'visitor' }           the player stands still: something small may come to the car
//     { type: 'clear' }             a race, a fare, a menu ... has the player: take everything away
//   and tell it:  director.over(how)   'joined'  touched it or took part        'passed'  went by it and did neither
//                                      'left'    saw it and turned off first    'lost'    turned off before it was in sight
//   and at the end of a session:  director.save()   what this player has met and likes: the next session's `record`
//
//   state   the loops' state (waterfront/loops/state.mjs)
//   place(kind, lead, free, late)   a spot on the street straight ahead, from `lead` metres on to RULES.windowM more, or null
//                       (places.mjs spot). It asks free(spot): no event was here lately.
//   fit(kind)           how well the kind suits the street the player is on: 0 (never) to 2 (at home), 1 by default
//   kinds   [{ id, size: 'small' | 'big', family, weight, along (true: needs no spot) }]

export const RULES = Object.freeze({
  // WHERE
  leadS: 8, leadMin: 105, leadMax: 360, // (s of road, as metres: 350 ft at 30 mph, 700 ft at 60, 1,180 ft at 100 and over)
  fogMax: 135, // (m: in marine fog a tenth of a thing is left to see at 215 m)
  windowM: 90, // it may stand up to this much further on
  seeS: 4, // in sight for at least this long before the player is there
  popM: 150, // nearer than this, only where the player cannot see the spot; from here on it may rise in plain sight
  keepOffM: 40, // from a challenge's marker, a waypoint, a rider at the curb
  sameSpotM: 150, sameSpotS: 300, // no second one here for five minutes
  // WHEN: seconds of driving since the last one ended (one at a time)
  firstS: 6, smallGap: [16, 28], bigGap: [28, 40],
  afterOtherS: 20, // after a race, a fare, a challenge, the ten-minute loop: their own end was the peak
  leftS: 8, // after one the player saw but turned off from: they had nothing of it
  retryS: 2, bigTries: 2, // no spot: look again; after this many looks for a big one, a small one will do
  relaxS: 6, // still none after this long: any kind but the last one, and in front of a car of the traffic too
  smallsPerBig: 2,
  // WHICH
  cool: Object.freeze({ small: 240, big: 720 }), // the same kind again after this long
  lastKinds: 3, // and never one of the last three
  newWeight: 3, // a kind this player has never met
  taste: Object.freeze({ joined: 1.25, passed: 0.6, most: 2, least: 0.3 }),
  // IGNORED: three in a row
  misses: 3, easeS: 180, easeGap: 1.5,
  // STANDING STILL, DRIVING IN CIRCLES
  standMps: 1.5, visitorS: 15, visitorGapS: 180, asleepS: 60, movingOffS: 6,
  circleS: 90, circleShare: 0.25,
});

/** What may start now: 'all', 'small' (on the way to a rider or a happening) or 'stop' (nothing starts, and what is there goes).
 *  `busy`: what another part of the loops has the player at (index.js): 'small', 'stop' or null. */
export function gate(s) {
  if (!s || !s.driving || s.hold || s.menu || s.intro || s.onFoot || s.racing || s.run || s.quiet || s.fare === 'drop' || s.busy === 'stop') return 'stop';
  if (s.free && !s.calm && !s.busy) return 'all';
  return s.loose || s.roam ? 'small' : 'stop'; // (neither: the autopilot drives, or the daily shift runs)
}

/** How far ahead a surprise begins at this speed (m/s), in metres. */
export const leadFor = (speed, fog = false, R = RULES) => Math.min(fog ? R.fogMax : R.leadMax, Math.max(R.leadMin, speed * R.leadS));

export function createDirector({ kinds, rand, record = {}, rules = RULES }) {
  const R = rules, between = ([a, b]) => a + (b - a) * rand();
  // { [id]: { at (s on the director's clock; null: in an earlier session), taste } }. (What was saved may be damaged, or from
  // another version: a taste that is no number would keep that kind away for good.)
  const fair = (taste) => (Number.isFinite(taste) ? Math.max(R.taste.least, Math.min(R.taste.most, taste)) : 1);
  const known = Object.fromEntries(Object.entries(record ?? {}).filter(([, h]) => h && typeof h === 'object').map(([id, h]) => [id, { at: null, taste: fair(h.taste) }]));
  let t = 0, due = R.firstS, wait = 0, tries = 0, live = null, stopped = false;
  let smalls = R.smallsPerBig - 1; // (so the first big one is the second thing a session brings)
  let misses = 0, easeTill = -1, stood = 0, visitorAt = -Infinity, lastFamily = null, driven = 0, mark = 0;
  const last = [], spots = [], trail = [];

  const easing = () => t < easeTill;
  /** Going round and round: hardly further on than a minute and a half ago. */
  function circling() {
    if (trail.length < R.circleS / 5) return false;
    const a = trail[0], b = trail.at(-1), way = b.m - a.m;
    return way > 300 && Math.hypot(b.x - a.x, b.z - a.z) < R.circleShare * way;
  }
  /** `ease` 0: every rule; 1: half the cooldown, and a family may follow itself; 2: anything but the last one again. */
  function weight(kind, ease, fit) {
    if (kind.id === last.at(-1) || (!ease && (last.includes(kind.id) || kind.family === lastFamily))) return 0;
    const h = known[kind.id], since = t - (h?.at ?? -Infinity), cool = R.cool[kind.size] * [1, 0.5, 0][ease];
    if (since < cool) return 0;
    return (kind.weight ?? 1) * (fit?.(kind) ?? 1) * (h ? Math.max(0.1, Math.min(1, since / R.cool[kind.size] - 0.5)) * h.taste : R.newWeight);
  }
  /** The kinds that may come now in the order to try them: a weighted draw without putting back. */
  function draw(size, along, fit, late) {
    const all = [];
    for (const lift of late ? [0, 1, 2] : [0, 1]) {
      const list = kinds.filter((k) => k.size === size && Boolean(k.along) === along && !all.includes(k)).map((k) => ({ k, w: weight(k, lift, fit) })).filter((o) => o.w > 0);
      all.push(...list.map((o) => ({ k: o.k, key: rand() ** (1 / o.w) })).sort((a, b) => b.key - a.key).map((o) => o.k));
      // (late: all of them, the fresh ones first. On a flat street the giant balls alone may be fresh, and they need a hill.)
      if (all.length && !late) break;
    }
    return all;
  }
  function begin(kind, at) {
    live = { kind, at, before: known[kind.id] };
    known[kind.id] = { at: t, taste: known[kind.id]?.taste ?? 1 };
    if (at) { spots.push({ x: at.x, z: at.z, t }); if (spots.length > 40) spots.shift(); }
    tries = wait = 0;
    return { type: 'begin', kind, at };
  }

  return {
    step({ dt, state, x, z, speed, fog = false, place, fit = null }) {
      t += dt;
      const may = gate(state), v = Math.abs(speed);
      if (may === 'stop') {
        stopped = true;
        if (!live) return null;
        live = null;
        return { type: 'clear' };
      }
      if (stopped) { stopped = false; due = Math.max(due, R.afterOtherS); }
      if (v < R.standMps) { // (the clock stands while the player stands)
        stood += dt;
        if (live || stood < R.visitorS || stood > R.asleepS || t - visitorAt < R.visitorGapS) return null;
        visitorAt = t;
        return { type: 'visitor' };
      }
      if (stood > R.visitorS) due = Math.min(due, R.movingOffS);
      stood = 0;
      driven += v * dt;
      if (t >= mark) { mark = t + 5; trail.push({ x, z, m: driven }); if (trail.length > R.circleS / 5) trail.shift(); }
      if (live || (due -= dt) > 0 || (wait -= dt) > 0) return null;
      const round = circling(), late = tries * R.retryS >= R.relaxS;
      const sizes = late && may === 'all' ? ['big', 'small'] : may !== 'all' || easing() || smalls < R.smallsPerBig ? ['small'] : tries < R.bigTries ? ['big'] : ['big', 'small'];
      const free = (at) => !spots.some((o) => t - o.t < R.sameSpotS && Math.hypot(o.x - at.x, o.z - at.z) < R.sameSpotM);
      const ahead = () => {
        for (const size of sizes) for (const kind of draw(size, false, fit, late).slice(0, late ? 9 : 3)) {
          const at = place(kind, leadFor(v, fog, R), free, late);
          if (at) return begin(kind, at);
        }
        return null;
      };
      const along = () => { for (const size of sizes) { const [kind] = draw(size, true, fit, late); if (kind) return begin(kind, null); } return null; };
      // (round and round: rather something that comes by and leads away than the same corner again)
      const cue = round ? along() ?? ahead() : ahead() ?? (late ? along() : null);
      if (!cue) { tries++; wait = R.retryS; }
      return cue;
    },
    over(how) {
      if (!live) return;
      const { kind, before, at } = live;
      live = null;
      if (how === 'lost') { // the player turned off before it came in sight: for them it never was
        if (before) known[kind.id] = before; else delete known[kind.id];
        if (at) spots.pop();
        due = R.retryS;
        return;
      }
      const h = known[kind.id];
      h.at = t;
      last.push(kind.id); if (last.length > R.lastKinds) last.shift();
      lastFamily = kind.family;
      if (how === 'left') { due = R.leftS; return; }
      if (how === 'joined') { h.taste = Math.min(R.taste.most, h.taste * R.taste.joined); misses = 0; easeTill = -1; }
      else { h.taste = Math.max(R.taste.least, h.taste * R.taste.passed); if (++misses >= R.misses) easeTill = t + R.easeS; }
      smalls = kind.size === 'big' ? 0 : smalls + 1;
      due = between(kind.size === 'big' ? R.bigGap : R.smallGap) * (easing() ? R.easeGap : 1);
    },
    /** (tests and pictures) This kind runs now, whatever the rules say. */
    force(kind, at) { live = null; begin(kind, at); },
    save: () => Object.fromEntries(Object.entries(known).map(([id, h]) => [id, { at: null, taste: h.taste }])),
    info: () => ({ t, due, live: live?.kind.id ?? null, misses, easing: easing(), circling: circling(), smalls, tries }),
  };
}
