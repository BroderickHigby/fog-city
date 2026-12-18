// Drift visuals (sound side): the tyre squeal's pitch from the slide. Pure. car-sound.mjs passes it to the road
// layers (src/audio/road-layers.ts squealPitch, cents on both squeal resonances).
// A tyre at the edge of grip chirps high and thin; one in a full slide howls lower and rougher.
export const SQUEAL = Object.freeze({ light: 140, full: -220, from: .08, to: .9 });

/** Cents to detune the squeal by, for a tyre slide 0..1 (main.js tireSound). */
export function squealCents(slide) {
  const s = Math.min(1, Math.max(0, Number.isFinite(slide) ? slide : 0));
  if (s <= 0) return 0;
  const t = Math.min(1, Math.max(0, (s - SQUEAL.from) / (SQUEAL.to - SQUEAL.from)));
  return Math.round(SQUEAL.light + (SQUEAL.full - SQUEAL.light) * t * t * (3 - 2 * t));
}
