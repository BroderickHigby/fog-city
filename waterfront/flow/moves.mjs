// Flow, the style moves: what the car just did, read from its state and the traffic near it. Pure: no DOM,
// no three.js, no clock. One call per drawn frame with the sim ticks that passed, so every timer here is in
// sim ticks (60 a second) and a paused or stepped game counts the same.
//
// The detector keeps its state in one object that it changes in place, and hands back the same array of the
// same event objects every call: nothing is allocated on a frame where nothing happens. The fare combo's
// detector (sticky/combo.mjs) makes a new state every frame, counts in seconds and has no tiers, so this
// is a detector of its own with the same idea of what a drift, a jump and a near miss are.
//
// Moves (the points and the labels are in chain.mjs):
//   near     a traffic car passed with under MOVE.clearance between the bodies and no touch (tier 2: a close shave)
//   thread   two near misses on opposite sides in the same moment
//   nearDrift a near miss while a drift that counted is still going: a Drift-by (issue 852; it replaces the near miss)
//   nearAir  a near miss while the car is in the air after air that counted: a Fly-by (issue 852; likewise)
//   drift    a slide held on the ground; tiers by its length
//   air      time off the ground; tiers by its length
//   landing  a soft, straight touchdown after air that counted
//   speed    a held 60, 80 and 100 mph
// And what ends a chain: crash (a hard hit), bump (a person touched), reset (the car was put somewhere
// else), stop (the car stands still). People are never a move: nothing here reads where they are, and nothing
// counts off the street (street.mjs), where they walk: a slide or a flight that leaves the street counts no
// further, and 'offstreet' says so once.

const MPH = 0.44704;

export const MOVE = Object.freeze({
  // The taxi's body (src/sim/car.ts CAR.halfLength, halfWidth), m.
  halfLength: 2.2, halfWidth: 0.95,
  // Near miss: the gap between the bodies (m), own speed and closing speed (m/s), once per vehicle in `nearEvery`
  // ticks, none within `quiet` ticks of a touch. A pass that is still open after `nearOpen` ticks is dropped.
  clearance: 1, shave: 0.35, nearSpeed: 9, nearRel: 5, nearEvery: 240, quiet: 60, nearClear: 2.5, nearOpen: 180,
  // Threading: the second near miss on the other side within this many ticks.
  thread: 45,
  // Drift: sideways speed (m/s) at this speed or more, on the ground. It ends under `slipEnd`. Tiers at these ticks.
  slip: 2.5, slipEnd: 1.2, slipSpeed: 7, drift: Object.freeze([30, 78, 144]),
  // Air: tiers at these ticks off the ground (a kerb hop is a few ticks, a crest at speed 20 to 130).
  air: Object.freeze([20, 50, 100]),
  // A clean landing: this slow onto the ground (m/s), this straight (sideways share of the speed), no touch for `landingQuiet` ticks.
  landing: 4.5, landingSlip: 0.2, landingQuiet: 18,
  // Speed: 60, 80 and 100 mph, each held this many ticks; it counts again after the car has been under `speedRearm`.
  speed: Object.freeze([60 * MPH, 80 * MPH, 100 * MPH]), speedHold: Object.freeze([90, 60, 6]), speedRearm: 50 * MPH,
  // A move in progress holds the chain's clock: in the air, in a slide that counted, and at `hold` m/s or more.
  hold: 60 * MPH,
  // A crash: a counted hit at this closing speed or more (m/s, into what was hit: 6 is about 13 mph). A hit under
  // it is a scrape and costs nothing but the move in progress. The sim counts one hit per contact, so a hard stop
  // while touching is a crash too: `hardStop` m/s lost in a frame more than braking can take (`brake` m/s a tick).
  crash: 6, hardStop: 6, brake: 0.3,
  // The car stands: under this speed (m/s) for this many ticks.
  stopSpeed: 2, stopTicks: 30,
  // The car was put somewhere else: it moved further than it can drive, or it stands where it was fast a tick ago.
  jumpSlack: 25, jumpFactor: 2, resetFrom: 8,
});

const EVENTS = 12;
/** Vehicles remembered as passed before the old ones are forgotten. */
const NEAR_MEMORY = 48;

export function createDetector() {
  return {
    fresh: true, tick: 0,
    x: 0, z: 0, v: 0, hits: 0, people: 0,
    quiet: 9999,
    slide: 0, slideTier: 0, slideDead: false,
    air: 0, airTier: 0, airDead: false, landing: -1,
    fast: [0, 0, 0], speedTier: 0,
    still: 0,
    held: false, street: true,
    near: new Map(), passes: [], lastSide: 0, lastNear: -9999,
    events: [], pool: Array.from({ length: EVENTS }, () => ({ type: '', tier: 0, value: 0 })), used: 0,
  };
}

function push(d, type, tier = 0, value = 0) {
  if (d.used >= EVENTS) return;
  const e = d.pool[d.used++];
  e.type = type; e.tier = tier; e.value = value;
  d.events.push(e);
}

/** Forget what was in progress (after a crash, a reset, or when free roam begins again). */
export function resetDetector(d) {
  d.fresh = true;
  d.slide = 0; d.slideTier = 0; d.slideDead = false;
  d.air = 0; d.airTier = 0; d.airDead = false; d.landing = -1;
  d.fast[0] = d.fast[1] = d.fast[2] = 0; d.speedTier = 0;
  d.still = 0; d.held = false; d.quiet = 9999; d.street = true;
  d.passes.length = 0; d.lastSide = 0; d.lastNear = -9999;
}

function baseline(d, car, v) {
  d.fresh = false;
  d.x = car.x; d.z = car.z; d.v = v;
  d.hits = car.hits ?? 0; d.people = car.personBumps ?? 0;
}

/**
 * The gap between two boxes (m): the largest gap along the four axes of the two bodies, 0 when they overlap.
 * Each box: centre, heading (compass, rad), half length and half width.
 */
export function boxGap(ax, az, ah, al, aw, bx, bz, bh, bl, bw) {
  const dx = bx - ax, dz = bz - az;
  const sa = Math.sin(ah), ca = Math.cos(ah), sb = Math.sin(bh), cb = Math.cos(bh);
  // (forward of a heading h is (sin h, -cos h), right is (cos h, sin h))
  const c = Math.abs(sa * sb + ca * cb), s = Math.abs(sa * cb - ca * sb);
  let gap = Math.abs(dx * sa - dz * ca) - (al + bl * c + bw * s);
  let g = Math.abs(dx * ca + dz * sa) - (aw + bl * s + bw * c);
  if (g > gap) gap = g;
  g = Math.abs(dx * sb - dz * cb) - (bl + al * c + aw * s);
  if (g > gap) gap = g;
  g = Math.abs(dx * cb + dz * sb) - (bw + al * s + aw * c);
  if (g > gap) gap = g;
  return gap > 0 ? gap : 0;
}

/**
 * One frame: `ticks` sim ticks since the last call (0: nothing moved, nothing is read).
 * car: the sim's car { x, z, heading, speed, lateral, grounded, airTicks, landingSpeed, sinceContact, hits, impactSpeed, personBumps };
 * bodies[0 .. count): the traffic near it, { key, x, z, heading, speed, hl, hw }; street: the car is on the street.
 * Returns the events of this frame, { type, tier, value }: the same array and objects every call, so read them now.
 */
export function detect(d, car, bodies = [], count = bodies.length, ticks = 1, street = true) {
  d.events.length = 0; d.used = 0;
  if (!(ticks > 0)) return d.events;
  d.tick += ticks;
  const speed = car.speed ?? 0, lateral = car.lateral ?? 0;
  const v = Math.hypot(speed, lateral);
  if (d.fresh) { baseline(d, car, v); return d.events; }

  const hits = car.hits ?? 0, people = car.personBumps ?? 0;
  const since = car.sinceContact ?? 9999;
  const touched = since < ticks;
  // The car was put somewhere else (a reset to the road, out of the water, a test's placement): it moved further
  // than it can drive, its counters started again, or it stands where it was fast and neither a touch nor the
  // brakes can have stopped it.
  const moved = Math.hypot(car.x - d.x, car.z - d.z);
  if (moved > MOVE.jumpSlack + MOVE.jumpFactor * Math.max(v, d.v) * ticks / 60 || hits < d.hits || people < d.people
    || (v < 0.5 && !touched && d.v - v > MOVE.resetFrom + MOVE.brake * ticks)) {
    resetDetector(d); baseline(d, car, v);
    push(d, 'reset');
    return d.events;
  }

  // What ends a chain.
  let ended = false;
  if (people > d.people) { push(d, 'bump'); ended = true; }
  else if (hits > d.hits && (car.impactSpeed ?? 0) >= MOVE.crash) { push(d, 'crash', 0, car.impactSpeed); ended = true; }
  else if (touched && d.v - v > MOVE.hardStop + MOVE.brake * ticks) { push(d, 'crash', 0, d.v - v); ended = true; }
  else if (hits > d.hits) push(d, 'scrape', 0, car.impactSpeed ?? 0);
  // (what was in progress when the chain ended counts for nothing)
  if (ended) { resetDetector(d); baseline(d, car, v); d.quiet = 0; return d.events; }
  d.quiet = touched ? since : Math.min(9999, d.quiet + ticks);
  baseline(d, car, v);
  if (touched) { d.passes.length = 0; if (d.slide > 0) d.slideDead = true; if (d.air > 0) d.airDead = true; d.landing = -1; }
  // Off the street (a sidewalk, a lawn, a plaza): what is in progress counts no further, and nothing new starts.
  if (!street) {
    if (d.street && ((d.slideTier > 0 && !d.slideDead) || (d.airTier > 0 && !d.airDead) || d.passes.length)) push(d, 'offstreet');
    d.passes.length = 0; if (d.slide > 0) d.slideDead = true; if (d.air > 0) d.airDead = true; d.landing = -1;
    d.fast[0] = d.fast[1] = d.fast[2] = 0;
  }
  d.street = street;

  // The car stands.
  // (once a stand: when the car has stood stopTicks)
  if (v < MOVE.stopSpeed) { const was = d.still; d.still = Math.min(9999, was + ticks); if (was < MOVE.stopTicks && d.still >= MOVE.stopTicks) push(d, 'stop'); } else d.still = 0;

  // Air, and the landing after it.
  const grounded = car.grounded !== false;
  if (!grounded) {
    const air = car.airTicks ?? d.air + ticks;
    // (a count that fell: the car came down and left the ground again between two frames)
    if (air < d.air) { d.airTier = 0; d.airDead = false; }
    if (!street) d.airDead = true;
    d.air = air > 0 ? air : 1;
    while (!d.airDead && d.airTier < MOVE.air.length && d.air >= MOVE.air[d.airTier]) push(d, 'air', ++d.airTier, d.air);
  } else {
    if (d.air > 0) {
      const straight = Math.abs(lateral) <= MOVE.landingSlip * Math.max(v, 1);
      d.landing = d.airTier > 0 && !d.airDead && !touched && (car.landingSpeed ?? 99) <= MOVE.landing && straight ? 0 : -1;
      d.air = 0; d.airTier = 0; d.airDead = false;
    } else if (d.landing >= 0) {
      d.landing += ticks;
      if (d.landing >= MOVE.landingQuiet) { d.landing = -1; push(d, 'landing', 1, car.landingSpeed ?? 0); }
    }
  }

  // Drift: a slide on the ground. A slide that a touch began or broke counts no further.
  const slip = Math.abs(lateral);
  if (slip >= MOVE.slip && v >= MOVE.slipSpeed) {
    if (d.slide === 0 && (d.quiet < MOVE.drift[0] || !street)) d.slideDead = true;
    if (grounded) d.slide += ticks;
    while (!d.slideDead && d.slideTier < MOVE.drift.length && d.slide >= MOVE.drift[d.slideTier]) push(d, 'drift', ++d.slideTier, d.slide);
  } else if (slip < MOVE.slipEnd || v < MOVE.slipSpeed) { d.slide = 0; d.slideTier = 0; d.slideDead = false; }

  // Speed: 60, 80, 100 mph held.
  for (let k = 0; k < 3; k++) d.fast[k] = street && speed >= MOVE.speed[k] ? d.fast[k] + ticks : 0;
  if (speed < MOVE.speedRearm) d.speedTier = 0;
  while (d.speedTier < 3 && d.fast[d.speedTier] >= MOVE.speedHold[d.speedTier]) push(d, 'speed', ++d.speedTier, speed);

  d.held = street && (!grounded || (d.slideTier > 0 && !d.slideDead) || speed >= MOVE.hold);

  // Near misses.
  nearMisses(d, car, v, bodies, count);
  return d.events;
}

function nearMisses(d, car, v, bodies, count) {
  const passes = d.passes;
  if (!d.street || d.quiet < MOVE.quiet || (v < MOVE.nearSpeed && !passes.length)) { passes.length = 0; return; }
  const h = car.heading, fx = Math.sin(h), fz = -Math.cos(h);
  const vx = fx * car.speed - fz * (car.lateral ?? 0), vz = fz * car.speed + fx * (car.lateral ?? 0);
  for (let i = 0; i < passes.length; i++) passes[i].seen = false;
  for (let i = 0; i < count; i++) {
    const b = bodies[i];
    let pass = null;
    for (let k = 0; k < passes.length; k++) if (passes[k].key === b.key) { pass = passes[k]; break; }
    if (!pass && d.tick - (d.near.get(b.key) ?? -9999) < MOVE.nearEvery) continue;
    const dx = b.x - car.x, dz = b.z - car.z;
    const along = dx * fx + dz * fz;
    const hl = b.hl ?? 2.3, hw = b.hw ?? 0.95;
    const reach = MOVE.halfLength + hl;
    if (!pass) {
      // (a pass opens beside the car, not ahead of its nose or behind its tail, at speed and closing)
      if (along > MOVE.halfLength || along < -reach || v < MOVE.nearSpeed) continue;
      const bs = b.speed ?? 0, bh = b.heading ?? 0;
      if (Math.hypot(vx - Math.sin(bh) * bs, vz + Math.cos(bh) * bs) < MOVE.nearRel) continue;
      const gap = boxGap(car.x, car.z, h, MOVE.halfLength, MOVE.halfWidth, b.x, b.z, bh, hl, hw);
      if (gap <= 0 || gap > MOVE.clearance) continue;
      passes.push({ key: b.key, side: dx * -fz + dz * fx < 0 ? -1 : 1, gap, since: d.tick, seen: true, done: false });
      continue;
    }
    pass.seen = true;
    const gap = boxGap(car.x, car.z, h, MOVE.halfLength, MOVE.halfWidth, b.x, b.z, b.heading ?? 0, hl, hw);
    if (gap > 0 && gap < pass.gap) pass.gap = gap;
    if (along < -reach || gap > MOVE.nearClear) pass.done = true;
  }
  for (let k = passes.length - 1; k >= 0; k--) {
    const pass = passes[k];
    if (pass.done) {
      if (d.near.size >= NEAR_MEMORY) for (const [key, at] of d.near) if (d.tick - at >= MOVE.nearEvery) d.near.delete(key);
      d.near.set(pass.key, d.tick);
      // (two moves at once are a move of their own, worth more than both: in the air a Fly-by, in a drift a Drift-by)
      const flying = d.air > 0 && d.airTier > 0 && !d.airDead, drifting = d.slideTier > 0 && !d.slideDead;
      push(d, flying ? 'nearAir' : drifting ? 'nearDrift' : 'near', pass.gap <= MOVE.shave ? 2 : 1, pass.gap);
      if (d.lastSide === -pass.side && d.tick - d.lastNear <= MOVE.thread) push(d, 'thread', 1);
      d.lastSide = pass.side; d.lastNear = d.tick;
      passes.splice(k, 1);
    } else if (!pass.seen || d.tick - pass.since > MOVE.nearOpen) passes.splice(k, 1);
  }
}
