// The drift presets' own driver (owner's review, 2026-12-01: "we should see some drifting ... drift past ...
// Palace of Fine Arts ... one of Coit Tower in the background"). Pure: no DOM, no three.js, no clock.
//
// The race tune's drift (race/drift.mjs) is held by the sim: the drift button, a steer over 0.5 and over 14 m/s
// start it; the steer then sets the line (out 0.7 to in 1.3 of the lateral limit) and the slip (18 to 40 degrees);
// letting the button go ends it with the push. The test driver's handbrake (a short press and a centred stick)
// barely slides. This driver gives each preset its own drift input track:
//   - `keys`: the scripted part, by path metre: where the drift starts (`from`), which side, how long the steer is
//     thrown fully in to break the car loose (`kick` m), where the button is let go (`to`), the speed to hold before,
//     and `hold` m from `from` before which the button is never let go early (a long stunt slide: smoke-2);
//   - the closed-loop part, each sim tick: in a drift the steer holds the car on the drift line (the path),
//     tighter when it runs wide and looser when it cuts in; outside a drift it follows the path at the speed asked.
// The same start and the same ticks give the same inputs (the sim is deterministic), and every tick's input is
// recorded in the take (index.js info().track), so a take can be rendered again.

import { pathAhead, frameOf } from './presets.mjs';

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/** The drift window at path metre `along`, or null. keys: [{ from, to, side, kick }]. */
export function driftKeyAt(keys, along) {
  for (const k of keys ?? []) if (along >= k.from && along < k.to) return k;
  return null;
}

/**
 * One tick of the drift driver. car: { x, z, heading, speed, lateral, yawRate }; line: { path, want (m/s before
 * and between drifts), keys, look?, state? ({ released: Set }: drifts already let go) }. Returns the race input { throttle, steer, brake, drift, boost: false, along }.
 */
export function driftInput(car, line) {
  const v = Math.hypot(car.speed ?? 0, car.lateral ?? 0);
  const here = pathAhead(line.path, car.x, car.z, 0);
  const key = driftKeyAt(line.keys, here.along);
  const look = clamp((line.look ?? 6) + .35 * v, 7, 18);
  const p = pathAhead(line.path, car.x, car.z, look);
  const f = frameOf(car.heading);
  const vx = f.fx * (car.speed ?? 0) + f.rx * (car.lateral ?? 0), vz = f.fz * (car.speed ?? 0) + f.rz * (car.lateral ?? 0);
  const chi = v > 1 ? Math.atan2(vx, -vz) : car.heading; // the way the car is going (not where it points)
  const error = wrap(Math.atan2(p.x - car.x, -(p.z - car.z)) - chi); // + : the line is to the right
  // (the drift's own end: once the car's way of travel has come round to the line, the button is let go, even
  // before `to`: the race drift always curves to its side, so held on it would spin the car. `state` keeps it.)
  const state = line.state ?? null;
  if (key && state?.released?.has(key.from)) return gripInput(car, line, here, v, error);
  if (key && here.along >= key.from + Math.max(key.kick ?? 4, key.hold ?? 0) && error * key.side < -(key.release ?? .06)) {
    state?.released?.add(key.from);
    return gripInput(car, line, here, v, error);
  }
  if (key) {
    // In the drift: thrown fully in for the first `kick` m, then the steer holds the line: `error * side` > 0 means
    // the line bends away into the corner (the car runs wide): steer in; < 0 the car cuts in: steer out.
    const kicking = here.along < key.from + (key.kick ?? 4);
    const want = clamp(.35 + (key.gain ?? 3.2) * error * key.side - .25 * here.across * key.side, -1, 1);
    const steerIn = kicking ? 1 : want;
    return { throttle: key.throttle ?? .85, steer: key.side * steerIn, brake: 0, drift: true, boost: false, along: here.along, key: key.from };
  }
  return gripInput(car, line, here, v, error);
}

/** Grip driving: follow the path and hold the speed (the next window's `entry` speed as it nears). */
function gripInput(car, line, here, v, error) {
  const next = (line.keys ?? []).find((k) => k.from > here.along);
  const want = next && next.from - here.along < (next.brakeFrom ?? 45) ? (next.entry ?? line.want) : line.want;
  const steer = clamp(error * (1.4 + .05 * v) - (car.yawRate ?? 0) * .15, -1, 1);
  const over = v - want;
  return { throttle: over > 0 ? 0 : clamp(-over * .5 + .2, 0, 1), steer, brake: over > 1 ? clamp((over - 1) * .3, 0, .9) : 0, drift: false, boost: false, along: here.along, key: null };
}

/**
 * A gamepad that gives this input back through the race key map (race/input.mjs raceKeys): the stick through
 * raceStick (inner 0.1, outer 0.95, response 1.5), RT gas and LT brake past their 0.05 dead zone, RB the drift button.
 */
export function padForRace(input) {
  const s = clamp(input.steer ?? 0, -1, 1);
  const axis = s === 0 ? 0 : Math.sign(s) * (.1 + .85 * Math.pow(Math.abs(s), 2 / 3));
  const trig = (v) => (v > 0 ? .05 + .95 * clamp(v, 0, 1) : 0);
  return { axes: [axis, 0, 0, 0], buttons: { 4: input.boost ? 1 : 0, 5: input.drift ? 1 : 0, 6: trig(input.brake ?? 0), 7: trig(Math.max(0, input.throttle ?? 0)) } };
}
