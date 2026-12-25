// How each kind of car drives (owner, 2026-12-24: a car taken from the street "should have its own
// driving ability"). Fun before realism: every car is quick and turns hard, and the kinds differ
// in pull, top speed, how far the tail comes out and how much the body leans. Pure numbers, no
// three.js or DOM.

// The fields of `quick` are TireContact.quick's (src/sim/reference-driving.ts) and race/tune.mjs QUICK_ROAD's.
const BASE = { pull: 17, full: 38, top: 67, kickdownTop: 67, brake: 6, brakeRise: .32, grip: 3.1, slide: 2.2, turnIn: 1.9, follow: true };
/** pull m/s^2; full: m/s to which it holds; top m/s. lean: [most roll, most pitch] in degrees and how fast the body answers (per s). */
const kind = (quick, lean = null) => Object.freeze({
  quick: Object.freeze({ ...BASE, ...quick, kickdownTop: quick.top }),
  lean: lean && Object.freeze({ roll: lean[0] * Math.PI / 180, pitch: lean[1] * Math.PI / 180, rate: lean[2] }),
});
const VAN = kind({ pull: 11.5, full: 24, top: 44, grip: 1.8, slide: 1.7, turnIn: 1.8 }, [6, 2.4, 5]);
export const HANDLING = Object.freeze({
  // Small and light: the first to turn in, and it hangs on.
  'compact-hatch': kind({ pull: 13.2, full: 28, top: 54, grip: 2.95, slide: 1.9, turnIn: 2.15 }, [3.2, 1.6, 9]),
  sedan: kind({ pull: 14, full: 32, top: 56, grip: 2.62 }, [3.6, 1.8, 7.5]),
  'utility-suv': kind({ pull: 13.5, full: 28, top: 50, grip: 2.24, slide: 1.9, turnIn: 1.85 }, [5, 2.2, 6]),
  // A light bed over the rear wheels: the tail steps out.
  'short-pickup': kind({ pull: 14.5, full: 30, top: 51, grip: 2.48, slide: 2.9 }, [4.4, 2.6, 6.5]),
  'surf-wagon': kind({ pull: 12.5, full: 28, top: 49, grip: 2.32, slide: 2.5, turnIn: 1.85 }, [5.4, 2.3, 5.5]),
  'cargo-van': VAN,
  'cargo-van-rack': VAN,
  'service-van': kind({ ...VAN.quick, pull: 11, top: 43 }, [6.4, 2.6, 4.7]),
  // Electric: the hardest shove away from a stop, gone sooner at speed.
  'bay-fastback': kind({ pull: 16.5, full: 22, top: 59, grip: 2.95, turnIn: 2 }, [2.4, 1.4, 9]),
  'bay-crossover': kind({ pull: 16.3, full: 20, top: 53, grip: 2.55, slide: 2 }, [3.8, 1.9, 7]),
  // The sports cars (their own springs do the leaning).
  'riptide-spider': kind({ pull: 15.9, full: 37, top: 65, grip: 3, turnIn: 2.05 }),
  'longshore-roadster': kind({ pull: 15.6, full: 36, top: 63, grip: 2.95, slide: 2.9, turnIn: 1.85 }),
});
export const handlingOf = (id) => HANDLING[id] ?? HANDLING.sedan;

/**
 * The lean of a soft car over its springs: out of a bend, nose down under the brakes, nose up on
 * the gas, with one small sway after. A picture only: the tires and the simulation do not see it.
 * step(car, dt, steady) returns { roll, pitch } in rad to add to the body's own rotation z and x
 * (roll > 0: over to the left, pitch > 0: nose up). `steady`: in the air or rolling over, so no force leans it.
 */
export function createLean(lean) {
  const out = { roll: 0, pitch: 0 };
  let rollRate = 0, pitchRate = 0, before = null, side = 0, push = 0;
  return {
    step(car, dt, steady = false) {
      if (!lean || !(dt > 0)) return out;
      if (before && Math.hypot(car.x - before.x, car.z - before.z) > 12 + Math.abs(car.speed) * dt * 2) before = null; // (set down elsewhere)
      let a = 0, b = 0;
      if (before && !steady) {
        const turn = Math.atan2(Math.sin(car.heading - before.heading), Math.cos(car.heading - before.heading));
        a = car.speed * turn / dt;
        b = (car.speed - before.speed) / dt;
      }
      before = { x: car.x, z: car.z, heading: car.heading, speed: car.speed };
      // (one frame's difference is noisy: 60 ms of it)
      const ease = -Math.expm1(-dt / .06);
      side += (a - side) * ease;
      push += (b - push) * ease;
      const toRoll = lean.roll * Math.tanh(side / 11), toPitch = lean.pitch * Math.tanh(push / 9);
      const steps = Math.max(1, Math.ceil(dt * 120)), h = dt / steps, k = lean.rate * lean.rate, damp = 1.25 * lean.rate;
      for (let i = 0; i < steps; i++) {
        rollRate += (k * (toRoll - out.roll) - damp * rollRate) * h;
        pitchRate += (k * (toPitch - out.pitch) - damp * pitchRate) * h;
        out.roll += rollRate * h;
        out.pitch += pitchRate * h;
      }
      return out;
    },
  };
}
