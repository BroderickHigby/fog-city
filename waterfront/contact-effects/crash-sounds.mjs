// Recorded crash sounds (owner, 2026-12-04: "when you hit another car, it makes like a weird fake
// clunking sound"). Pure: no Web Audio, no clock. voices.js plays what these plans say;
// street-audio.js loads the clips, like the kerb clips of kerb-sounds.mjs.
//
// The clips (public/audio, cut from real crash recordings by scripts/audio/build-crash-clips.mjs;
// SOURCES.md and the game credits name each recording):
//   crash-bump-1, -2    a low-speed knock: a bumper or panel thud, no crunch
//   crash-crunch-1, -2  a medium hit: sheet metal folding
//   crash-heavy         a hard crash: the full crunch and its debris
//   crash-glass         glass breaking, laid over a hard, fast hit on a car
// Until a clip has loaded (or if its fetch fails) the synthesised recipe of voices.js plays alone.

export const CRASH_CLIPS = Object.freeze(['crash-bump-1', 'crash-bump-2', 'crash-crunch-1', 'crash-crunch-2', 'crash-heavy', 'crash-glass']);

export const CRASH_SOUND = Object.freeze({
  /** Under `crunch` a hit is a bump; from `heavy` it is the full crash. (Event level 0..1.) */
  crunch: 0.32,
  heavy: 0.72,
  /** Glass breaks on a car hit from this level and closing speed (m/s). */
  glassLevel: 0.6,
  glassSpeed: 8,
  /** The clip's loudness: floor + (1 - floor) * level^curve, times the event's own share. */
  floor: 0.34,
  curve: 1.1,
  /** A harder hit plays a little lower; each strike a touch apart. */
  pitch: 0.14,
  jitter: 0.045,
  /** What is struck: the clip's playback rate and the share of the synthesised recipe kept under it. */
  kinds: Object.freeze({
    vehicle: { rate: 1, synth: 0.14 },
    // Masonry does not ring or fold: lower and duller, with the wall's own crack under it.
    wall: { rate: 0.88, synth: 0.3 },
    // 20 t of steel: the deep ring of the synthesised recipe stays.
    streetcar: { rate: 0.8, synth: 0.45 },
    // A pole or a sign: a light, higher knock; the pole's own clank stays.
    post: { rate: 1.22, synth: 0.55 },
  }),
});

const clamp01 = (v) => Math.max(0, Math.min(1, v));

/**
 * The recorded layers for one impact event (impacts.mjs) of kind 'vehicle', 'wall', 'streetcar' or
 * 'post', or null for any other kind. `n` counts the strikes so far (it alternates the variants
 * and gives the small pitch jitter). Returns { layers: [{ clip, gain, rate, delay }], synth }.
 */
export function crashPlan(event, n = 0) {
  const kind = event && CRASH_SOUND.kinds[event.kind];
  if (!kind) return null;
  const level = clamp01(event.level ?? 0);
  const heard = clamp01(event.gain ?? event.level ?? 0);
  if (!(heard > 0)) return null;
  const c = CRASH_SOUND;
  const share = level > 0 ? clamp01(heard / level) : 1;
  const loud = share * (c.floor + (1 - c.floor) * level ** c.curve);
  const jitter = ((((n * 2654435761) >>> 0) % 1000) / 1000 - 0.5) * 2 * c.jitter;
  const rate = kind.rate * (1 + c.pitch * (0.5 - level) + jitter);
  const variant = (n % 2) + 1;
  const layers = [];
  // A pole never folds like a car: it stays a knock however hard it is hit.
  if (level < c.crunch || event.kind === 'post') {
    layers.push({ clip: 'crash-bump-' + variant, gain: loud, rate, delay: 0 });
  } else if (level < c.heavy) {
    layers.push({ clip: 'crash-crunch-' + variant, gain: loud, rate, delay: 0 });
  } else {
    layers.push({ clip: 'crash-heavy', gain: loud, rate, delay: 0 });
    layers.push({ clip: 'crash-crunch-' + variant, gain: loud * 0.5, rate: rate * 0.94, delay: 0.035 });
  }
  if (event.kind === 'vehicle' && level >= c.glassLevel && (event.speed ?? 0) >= c.glassSpeed)
    layers.push({ clip: 'crash-glass', gain: loud * 0.6, rate: 1 + jitter, delay: 0.03 });
  return { layers, synth: kind.synth };
}
