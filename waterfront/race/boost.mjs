// Race Dax, milestone M3: the boost meter (race plan 2.4 "Boost", 2.1 "Launch", target 24).
// Pure: no three.js, no DOM, no clock. One step per sim tick (60 Hz).
//
// The meter holds eight pips (bottles) of 25 units: every bottle taken counts (owner, 2026-12-24: "if I have 8 bottles,
// shouldn't I be able to use all 8"; it held four). The HUD shows a rack of four and the number of the rest. One fresh press of the boost button fires one burst: 25
// units over 2.0 s (owner, 2026-12-25: "boost needs to last longer"; it was 1.0 s). A press during a burst queues one
// more. The brake stops a burst at once and leaves the rest of the bottle in the meter. A held button does not chain
// bursts, so a player who holds Shift spends one pip, not the meter. With an empty meter the
// button does nothing (owner, 2026-12-24): Shift is no gas pedal, and the HUD's bottles flash red.
// The first 0.3 s hits hardest. Race-car raises the drive limit with road speed so a burst can
// still overtake at 102 mph. Thrust fades in the last 2 m/s and lateral grip drops 8% while firing.
// Gains: boost cell +25, gold cell +100, drift +10 per s, slipstream +5 per s (within
// 25 m behind another car and 2 m sideways), a near miss +5, a good launch +25.

export const BOOST = Object.freeze({
  pip: 25, pips: 8, max: 200, rack: 4,
  burstSeconds: 2, rivalSeconds: 1.4, thrust: 16, punch: 38, punchSeconds: .3, lateralScale: .92,
  fullDriveSpeed: 36, // m/s. Ease into the extra drive off the line.
  gains: Object.freeze({ cell: 25, gold: 100, driftPerS: 10, slipPerS: 5, nearMiss: 5, launch: 25 }),
  // m/s, all within CAR.quickCap. The taxi reaches 170 mph, the Spider 174.
  ceiling: Object.freeze({ taxi: 76, longshore: 77, riptide: 78 }),
});

// The comeback (issue 853): a blue cell is worth more to the player the further he trails the leader on the course. One bottle
// (+25) within `from` m of the leader or ahead, rising evenly to `most` (two bottles) at `full` m or more behind, in steps of
// `step`. Nothing slows the leader, and the HUD says why: "NOS +40 · catch-up". Gold cells and the rivals are unchanged.
export const CATCH_UP = Object.freeze({ from: 60, full: 300, most: 50, step: 5 });
/** The units of a blue cell for a player `behindM` metres behind the leader (0 or less: level or ahead). */
export function catchUpUnits(behindM) {
  const base = BOOST.gains.cell, b = Number.isFinite(behindM) ? behindM : 0;
  const k = Math.min(1, Math.max(0, (b - CATCH_UP.from) / (CATCH_UP.full - CATCH_UP.from)));
  return base + Math.round(k * (CATCH_UP.most - base) / CATCH_UP.step) * CATCH_UP.step;
}
/** The HUD line for a blue cell of `units`. */
export const cellLine = (units) => (units > BOOST.gains.cell ? 'NOS +' + units + ' · catch-up' : 'NOS +' + units);

export function createBoost(units = 0) {
  return { units: Math.min(BOOST.max, Math.max(0, units)), t: -1, reserve: 0, queued: false, fresh: false, held: false,
    bursts: 0, spent: 0, gained: Object.freeze({}) };
}
export const firing = (b) => b.t >= 0;
/** Whole pips ready to fire. */
export const pipsReady = (b) => Math.floor((b.units - b.reserve + 1e-9) / BOOST.pip);

/** Units into the meter from a source ('cell', 'gold', 'drift', 'slip', 'nearMiss', 'launch'). */
export function gainBoost(b, units, source = 'other') {
  if (!(units > 0)) return b;
  // (`cap`: a larger meter, set by an upgraded tune in race-car.mjs; BOOST.max without one)
  const room = (b.cap ?? BOOST.max) - b.units, add = Math.min(room, units);
  return { ...b, units: b.units + add, gained: Object.freeze({ ...b.gained, [source]: (b.gained[source] ?? 0) + add }) };
}

function start(b, fresh) {
  return { ...b, t: 0, reserve: BOOST.pip, fresh, bursts: b.bursts + 1 };
}

/**
 * One tick. `pressed`: the boost button is down this tick (Shift, gamepad A or LB, touch Boost).
 * `stop`: the brake is down: no burst starts, and one that burns ends with the rest of its bottle unspent. A button
 * pressed on the brake and still down when the brake comes up fires then (the way out of a corner).
 * Returns { boost, thrust (m/s^2), lateralScale, events }.
 */
export function stepBoost(b, pressed, dt, { stop = false, seconds = BOOST.burstSeconds } = {}) {
  const events = [];
  if (stop) {
    if (firing(b)) events.push({ type: 'done' });
    return { boost: { ...b, held: b.held && Boolean(pressed), t: -1, reserve: 0, queued: false, fresh: false }, thrust: 0, lateralScale: 1, events };
  }
  let s = { ...b, held: Boolean(pressed) };
  const rising = Boolean(pressed) && !b.held;
  if (rising) {
    if (firing(s)) {
      if (!s.queued && s.units - s.reserve >= BOOST.pip - 1e-9) { s.queued = true; events.push({ type: 'queue' }); }
    } else if (s.units >= BOOST.pip - 1e-9) { s = start(s, true); events.push({ type: 'fire', fresh: true }); }
    else events.push({ type: 'empty' });
  }
  let thrust = 0, lateralScale = 1;
  if (firing(s)) {
    thrust = s.fresh && s.t < BOOST.punchSeconds - 1e-9 ? BOOST.punch : BOOST.thrust;
    lateralScale = BOOST.lateralScale;
    const drain = Math.min(s.reserve, BOOST.pip / seconds * dt);
    s.units = Math.max(0, s.units - drain); s.reserve -= drain; s.spent += drain;
    s.t += dt;
    if (s.t >= seconds - 1e-9) {
      // (a burst always spends its whole pip)
      s.units = Math.max(0, s.units - s.reserve); s.spent += s.reserve; s.reserve = 0;
      if (s.queued && s.units >= BOOST.pip - 1e-9) { s = { ...start(s, false), queued: false }; events.push({ type: 'fire', fresh: false }); }
      else { s = { ...s, t: -1, queued: false, fresh: false }; events.push({ type: 'done' }); }
    }
  }
  return { boost: s, thrust, lateralScale, events };
}

// ------------------------------------------------------------------ the launch (race plan 2.1)

/**
 * The launch: a throttle press in the window from 0.25 s before "Go" to 0.15 s after it gives one
 * pip (+25). Full throttle held for more than 1.0 s before "Go" gives 0.5 s of wheelspin (power
 * x0.5) and no pip. The touch panel's automatic gas never counts as held: a touch player launches by
 * letting go of Brake in the window.
 */
export const LAUNCH = Object.freeze({ before: 15, after: 9, holdTicks: 60, spin: .5, spinPower: .5, on: .5 });
export function createLaunch() {
  return { down: false, downAt: null, done: false, spinLeft: 0, bonus: false, spun: false };
}
/** One tick. `rel`: ticks from the "Go" tick (negative before it). Returns { launch, events, powerScale }. */
export function stepLaunch(l, { rel, throttle = 0, touch = false }, dt = 1 / 60) {
  const events = [];
  let s = { ...l };
  const down = throttle >= LAUNCH.on;
  if (down && !s.down) s.downAt = rel;
  if (!down) s.downAt = null;
  s.down = down;
  if (!s.done) {
    if (rel === 0 && down && !touch && s.downAt !== null && s.downAt <= -LAUNCH.holdTicks) {
      s = { ...s, done: true, spinLeft: LAUNCH.spin, spun: true };
      events.push({ type: 'spin' });
    } else if (down && s.downAt !== null && s.downAt >= -LAUNCH.before && s.downAt <= LAUNCH.after && rel >= 0) {
      s = { ...s, done: true, bonus: true };
      events.push({ type: 'bonus' });
    } else if (rel > LAUNCH.after) s = { ...s, done: true };
  }
  let powerScale = 1;
  if (s.spinLeft > 1e-9) { powerScale = LAUNCH.spinPower; s.spinLeft = Math.max(0, s.spinLeft - dt); }
  return { launch: s, events, powerScale };
}

// ------------------------------------------------------------------ slipstream and near misses

/** In another car's draft: 0 to 25 m behind it along the route and within 2 m sideways. */
export function inSlipstream(follower, leader) {
  if (!follower || !leader) return false;
  const behind = leader.s - follower.s;
  return behind > 0 && behind <= 25 && Math.abs(leader.d - follower.d) <= 2;
}

export const NEAR_MISS = Object.freeze({ clearance: .9, minSpeed: 15, relSpeed: 8, every: 4 * 60, contactQuiet: 60 });
/**
 * Near misses this tick: a vehicle body (traffic, a parked car, a streetcar, Dax) that the car passes
 * with under 0.9 m between the bodies, no contact, at 15 m/s or more and 8 m/s or more faster than it.
 * Each vehicle counts once in 4 s. `car` is { x, z, heading, speed, lateral, sinceContact } with its
 * half length and width; `bodies` are { key, x, z, heading, hl, hw, vx, vz }. `memory` maps a key to
 * the tick it last counted. Returns { memory, keys }.
 */
export function nearMisses(car, bodies, memory, tick, hl = 2.36, hw = .95) {
  const keys = [];
  if (car.speed < NEAR_MISS.minSpeed || (car.sinceContact ?? 99) < NEAR_MISS.contactQuiet) return { memory, keys };
  let next = memory;
  const fx = Math.sin(car.heading), fz = -Math.cos(car.heading);
  const vx = fx * car.speed + Math.cos(car.heading) * (car.lateral ?? 0), vz = fz * car.speed + Math.sin(car.heading) * (car.lateral ?? 0);
  for (const b of bodies) {
    if (!b?.key || (next.get?.(b.key) ?? -Infinity) > tick - NEAR_MISS.every) continue;
    const rel = Math.hypot(vx - (b.vx ?? 0), vz - (b.vz ?? 0));
    if (rel < NEAR_MISS.relSpeed) continue;
    const gap = boxGap(car.x, car.z, car.heading, hl, hw, b.x, b.z, b.heading ?? 0, b.hl ?? 2.3, b.hw ?? .95);
    if (gap > 0 && gap <= NEAR_MISS.clearance) {
      // (only once the car is alongside or past: the other body is not still ahead of the nose)
      const ahead = (b.x - car.x) * fx + (b.z - car.z) * fz;
      if (ahead > hl) continue;
      if (next === memory) next = new Map(memory);
      next.set(b.key, tick);
      keys.push(b.key);
    }
  }
  return { memory: next, keys };
}
/** The gap between two boxes (separating axis, approximate: the larger axis gap, 0 if they overlap). */
export function boxGap(ax, az, ah, ahl, ahw, bx, bz, bh, bhl, bhw) {
  let worst = -Infinity;
  for (const h of [ah, ah + Math.PI / 2, bh, bh + Math.PI / 2]) {
    const ux = Math.sin(h), uz = -Math.cos(h);
    const proj = (cx, cz, hh, l, w) => {
      const c = cx * ux + cz * uz;
      const r = l * Math.abs(Math.sin(hh) * ux - Math.cos(hh) * uz) + w * Math.abs(Math.cos(hh) * ux + Math.sin(hh) * uz);
      return [c - r, c + r];
    };
    const [a0, a1] = proj(ax, az, ah, ahl, ahw), [b0, b1] = proj(bx, bz, bh, bhl, bhw);
    worst = Math.max(worst, Math.max(b0 - a1, a0 - b1));
  }
  return Math.max(0, worst);
}
