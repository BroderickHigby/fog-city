// The shapes that restyle.mjs gives the original fleet; tail-lamps.mjs puts the original lenses through the same ones.
import * as T from 'three';

/** The last release with the original bodies. */
export const original = 'c39fc2ba1ef0e5f5932f218b4c66f411f478c95b';

// Heights of the belt, lens centre and tail lamp in the source mesh. The remaining
// dimensions set the new shoulder height, windscreen rake and rear roof sweep, in metres.
export const profiles = {
  sedan: { belt: 0.9, head: 0.646, tail: 0.91, width: 0.81, rise: 0.064, rake: 0.13, sweep: 0.18 },
  'compact-hatch': { belt: 0.86, head: 0.626, tail: 0.86, width: 0.78, rise: 0.082, rake: 0.13, sweep: -0.15 },
  'utility-suv': { belt: 1.05, head: 0.815, tail: 1.04, width: 0.84, rise: 0.105, rake: 0.095, sweep: -0.12 },
  'short-pickup': { belt: 1.08, head: 0.84, tail: 0.94, width: 0.84, rise: 0.08, rake: 0.075, sweep: 0.08 },
  'cargo-van': { belt: 1.1, head: 0.76, tail: 0.96, width: 0.85, rise: 0.04, rake: 0.08, sweep: 0 },
};
export const electric = {
  'bay-fastback': { base: 'sedan', rake: 0.2, sweep: 0.27, rise: 0.023 },
  'bay-crossover': { base: 'utility-suv', rake: 0.15, sweep: -0.23, rise: 0.026 },
};
export const smooth = T.MathUtils.smoothstep;
export const vector = (x, y, z) => new T.Vector3(x, y, z);

export function form({ belt, rise, rake, sweep, base }, height) {
  return (x, y, z) => {
    const upper = smooth(y, belt - 0.1, height);
    const shoulder = smooth(y, 0.46, belt) * (1 - upper);
    const nose = 1 - smooth(z, -1.9, -0.6);
    const aboveWheels = smooth(y, 0.73, 0.92);
    // Swept greenhouse, rising belt, wider rear haunches and a shallow scallop below the doors.
    const side = smooth(Math.abs(x), 0.51, 0.81) * (1 - smooth(Math.abs(x), 0.87, 0.94));
    const hip = 0.026 * shoulder * aboveWheels * (0.65 + 0.35 * smooth(z, 0.55, 1.1));
    const hollow = 0.021 * smooth(y, 0.2, 0.4) * (1 - smooth(y, 0.4, 0.77)) * (1 - smooth(Math.abs(z), 0.54, 0.94));
    const hood = smooth(y, 0.26, belt - 0.18) * nose;
    // Pull the electric models' rear glass forward and arc the roof down to the tail.
    // The high point over the front passengers and the wheel centres stay put.
    const crossover = base === 'utility-suv';
    const drop = base
      ? upper *
        (crossover
          ? 0.247 * smooth(z, 0.17, 2.05) + 0.07 * smooth(-z, 0.04, 1.1) - 0.043
          : 0.095 * smooth(z, 0.2, 1.85) + 0.045 * smooth(-z, 0.07, 0.97))
      : 0;
    return vector(
      x + Math.sign(x) * side * (hip - hollow - 0.024 * upper),
      y - drop + rise * (shoulder * aboveWheels * (0.64 + 0.36 * smooth(z, -0.8, 1.1)) + hood * 0.7),
      z + upper * (1 - smooth(z, 1.35, 2.0)) * T.MathUtils.lerp(rake, sweep, smooth(z, -0.45, 0.52)),
    );
  };
}
