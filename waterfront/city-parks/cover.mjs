// What stands on the ground a plan draws (ground.js): low ground cover in the beds and mown grass on the lawns the
// survey left out, as tufts of the shared blade field (landscape/blades.js). Pure, so Node can check it.
import { groundNoise } from '../landscape/park-noise.mjs';
import { mownTone } from '../landscape/mown-lawn.mjs';

const smooth = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

/**
 * The tufts' rule for one park: `rgba` its plan picture (`width` pixels wide). Returns the test for a square of
 * the field, as park-turf.mjs has it: null where the plan grows nothing.
 */
export function planCover(plan, rgba, width, cell = 0.5) {
  const height = rgba.length / 4 / width, color = [0, 0, 0];
  // One number a pixel: 0 nothing (a path, a court, an infield), 1 bed, 2 lawn.
  const kind = Uint8Array.from({ length: width * height }, (_, i) => (rgba[i * 4] > 112 || rgba[i * 4 + 2] > 120 ? 0 : rgba[i * 4 + 1] > 160 ? 1 : rgba[i * 4 + 2] > 60 ? 2 : 0));
  return (box) => {
    if (box[2] < plan.x0 || box[0] > plan.x1 || box[3] < plan.z0 || box[1] > plan.z1) return null;
    return (x, z) => {
      const i = Math.floor((x - plan.x0) / cell), k = Math.floor((z - plan.z0) / cell);
      const what = i < 0 || k < 0 || i >= width || k >= height ? 0 : kind[k * width + i];
      if (!what) return null;
      const patchy = groundNoise(x * 0.17 + 5, z * 0.17 + 5);
      if (what === 2) {
        mownTone(x, z, color);
        const t = 0.84 + 0.32 * patchy;
        return { share: 0.82 + 0.18 * patchy, low: 0.035, high: 0.075 + 0.05 * patchy, lift: 0, color: color.map((c) => c * t) };
      }
      const thick = smooth(0.25, 0.7, groundNoise(x * 0.42 + 5, z * 0.42 + 5)), dry = groundNoise(x * 0.9 + 21, z * 0.9);
      return { share: 0.3 + 0.6 * thick, low: 0.05, high: 0.12 + 0.16 * thick, lift: 0.02, color: [0.036 + 0.034 * dry, 0.074 + 0.03 * dry, 0.022 + 0.008 * dry] };
    };
  };
}
