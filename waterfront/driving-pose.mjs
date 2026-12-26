import { gradeAtRest } from './vehicle-ground.mjs';
import { between } from './rollover.mjs';
import { restingSuspension, wheelOffsets } from './suspension.mjs';

// The sim stands the car on one plane, fitted to four points between the wheels. Where the road bends or twists under the
// car the wheels themselves are a few inches off that plane: this is the rest, wheel by wheel, m.
const LEFT_MOST = .3;
function roadLeft(car, { ground, deckAt }) {
  if (!ground || deckAt?.(car.x, car.z) != null || Math.abs(ground(car.x, car.z) - car.y) > LEFT_MOST) return null;
  const s = Math.sin(car.heading), c = Math.cos(car.heading), up = Math.tan(car.pitch), side = Math.tan(-car.roll);
  return wheelOffsets.map(([right, rear]) => {
    const left = ground(car.x + c * right - s * rear, car.z + s * right + c * rear) - (car.y - rear * up + right * side);
    return Math.max(-LEFT_MOST, Math.min(LEFT_MOST, left));
  });
}

// The chassis, tires and chase camera share one render time between physics ticks.
export function drivingPose(before, after, previousSprings, springs, alpha, surface) {
  // Seed the body filter with the actual grade, avoiding a one-frame kick
  // when the first physics tick supplies the previously missing pitch/roll.
  if (surface && !springs.tumble && !previousSprings.tumble) {
    before = gradeAtRest(before, surface);
    after = gradeAtRest(after, surface);
  }
  const mix = (a, b) => a + (b - a) * alpha;
  const car = { ...after };
  for (const key of ['x', 'y', 'z', 'speed', 'lateral', 'steer', 'pitch', 'roll'])
    car[key] = mix(before[key], after[key]);
  const turn = after.heading - before.heading;
  car.heading = before.heading + Math.atan2(Math.sin(turn), Math.cos(turn)) * alpha;
  // (a body rolling over in a crash, suspension.mjs tumble, crosses +-pi: it turns the short way)
  const turnMix = (a, b) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * alpha;
  const under = surface && !springs.tumble && after.grounded !== false ? roadLeft(car, surface) : null;
  return {
    car,
    suspension: {
      offset: mix(previousSprings.offset, springs.offset),
      pitch: turnMix(previousSprings.pitch, springs.pitch),
      roll: turnMix(previousSprings.roll, springs.roll),
      wheels: springs.wheels.map((height, i) => mix(previousSprings.wheels[i], height) + (under?.[i] ?? 0)),
      ...(springs.tumble ? { tumble: true } : {}),
      ...(springs.turn ? { turn: previousSprings.turn ? { q: between(previousSprings.turn.q, springs.turn.q, alpha), high: mix(previousSprings.turn.high, springs.turn.high) } : springs.turn } : {}),
    },
  };
}

// Isolate the sprung body from short road seams while the wheels keep their sampled contact.
// The drawn body is a weight on a spring and a damper over the simulated one. On a steady grade it has no lag, so
// it keeps its height over the wheels. Before, a plain low-pass held the body up to 10 cm low on every climb and
// high on every descent, and it knocked against that 10 cm limit where the grade changed or on a curb.
export const BODY_FILTER = Object.freeze({
  spring: 120, damper: 18, // per s^2 and per s
  firm: .06, // m: the spring doubles its rate at this distance, so a big step does not leave the wheels behind
  firmest: 4, // and past this many times that distance it gets no firmer: at two big steps in a row (a car put down in a building, and
  // pushed out of it) the spring threw the body past its place, further each time, until its height was no number and the game stopped
  // Dive, squat and roll (per s, driving and under 1 m/s): the body leans as the driver brakes or turns, not after.
  tilt: 16, crawl: 16,
  leave: 8, // per s: how fast a flying body gives up what the road had pressed into its springs
});
// A body on the road never leaves its wheels: past the travel the arches allow (wheelTravel) they would be drawn in the
// asphalt or over it. Before, the body's own lag on a sharp crest or at a landing put them up to 3 ft under the road.
const TRAVEL = Object.freeze({ low: .1, high: .11 });
/** The share (0 to 1) of the body's own motion, away from the plane its wheels stand on, that the travel allows. */
export function within(wheels, rest, pose, slack = 0) {
  let share = 1;
  for (let i = 0; i < 4; i++) {
    const [right, rear] = wheelOffsets[i], at = (p) => p.offset + right * p.roll - rear * p.pitch;
    const flat = at(rest) - wheels[i], off = at(pose) - at(rest);
    if (off < 0 && flat + off < -TRAVEL.low - slack) share = Math.min(share, Math.max(0, (flat + TRAVEL.low + slack) / -off));
    if (off > 0 && flat + off > TRAVEL.high + slack) share = Math.min(share, Math.max(0, (TRAVEL.high + slack - flat) / off));
  }
  return share;
}
export function createBodyFilter() {
  let height, rise, last, pitch, bank, gap = 0, noseGap = 0, bankGap = 0; // (the gaps: the drawn body over the car's own place)
  const toward = (from, to) => Math.atan2(Math.sin(to - from), Math.cos(to - from));
  return {
    reset() { height = undefined; },
    apply(car, suspension, dt) {
      const y = car.y + suspension.offset;
      const p = car.pitch + suspension.pitch;
      const b = suspension.roll - car.roll;
      // (a crash's roll is the body itself, not a road seam: shown as it is, and the filter starts from it after)
      if (car.grounded === false && height !== undefined && Math.abs(y - height) <= 1.5 && !suspension.tumble) {
        // In the air the body flies on from where it stood over its wheels, and they drop away under it. (It took the height of
        // the unloaded springs at once: a hop of 4 to 5 inches in one frame at every edge.)
        const gone = Math.exp(-BODY_FILTER.leave * dt);
        gap *= gone; height = car.y + gap; last = y; rise = car.vy ?? 0;
        pitch = car.pitch + (noseGap *= gone); bank = -car.roll + (bankGap *= gone);
        return { ...suspension, offset: gap, pitch: noseGap, roll: bankGap };
      }
      if (!(Math.abs(y - height) <= 1.5) || car.grounded === false || suspension.tumble) {
        height = last = y; rise = car.vy ?? 0; pitch = p; bank = b;
      }
      const steps = Math.max(1, Math.ceil(dt * 120)), h = dt / steps, target = dt > 0 ? (y - last) / dt : 0;
      for (let i = 1; i <= steps; i++) {
        const behind = last + target * h * (i - 1) - height, stiff = 1 + Math.min(BODY_FILTER.firmest, Math.abs(behind) / BODY_FILTER.firm) ** 2;
        rise += (BODY_FILTER.spring * stiff * behind + BODY_FILTER.damper * (target - rise)) * h;
        height += rise * h;
      }
      last = y;
      const tilt = -Math.expm1(-dt * (Math.abs(car.speed) < 1 ? BODY_FILTER.crawl : BODY_FILTER.tilt));
      pitch += toward(pitch, p) * tilt;
      bank += toward(bank, b) * tilt;
      const drawn = { offset: height - car.y, pitch: toward(car.pitch, pitch), roll: toward(-car.roll, bank) };
      if (car.grounded !== false && !suspension.tumble && suspension.wheels) {
        const rest = restingSuspension(suspension.wheels), share = within(suspension.wheels, rest, drawn);
        if (share < 1) {
          for (const k of ['offset', 'pitch', 'roll']) drawn[k] = rest[k] + (drawn[k] - rest[k]) * share;
          height = car.y + drawn.offset; pitch = car.pitch + drawn.pitch; bank = drawn.roll - car.roll;
          // (on its stops it moves with the road)
          rise = target + (rise - target) * share;
        }
      }
      gap = drawn.offset; noseGap = drawn.pitch; bankGap = drawn.roll;
      return { ...suspension, ...drawn };
    },
  };
}

// Wheel travel measured along the sprung body's up axis. The visual bump stops keep a
// hub in its arch even when a coarse curb or landing reports a large support change.
export function wheelTravel(hubHeight, archHeight, bodyUpY) {
  return Math.max(-0.115, Math.min(0.11, (hubHeight - archHeight) / Math.max(0.5, bodyUpY)));
}
