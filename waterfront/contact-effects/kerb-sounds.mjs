// Recorded kerb sounds (owner, 2026-11-30: "find a realistic noise for it to make when it lands").
// Pure: no Web Audio, no clock. voices.js plays what these plans say; street-audio.js loads the clips.
//
// The clips (public/audio, built by ai-output/.../work/race-start-sound/build-clips.py from Freesound
// recordings: SOURCES.md and the game credits name each one):
//   kerb-tap          a tyre tapping a low edge (no body clunk)
//   kerb-climb-1, -2  a tyre striking a kerb face, the suspension clunking a beat later
//   kerb-drop         a tyre dropping off a kerb and the body settling on its springs
//   kerb-clunk        the suspension bottoming out (high kerbs at speed, hard landings)
//   underbody-scrape  the floor sliding on stone, a seamless 2.7 s loop
// A tyre strike's level comes from impacts.mjs: clamp(rise / 3.2), where rise is the hub's vertical
// velocity change (m/s); a strike sounds only from rise 0.6 (level 0.19).

export const KERB_CLIPS = Object.freeze(['kerb-tap', 'kerb-climb-1', 'kerb-climb-2', 'kerb-drop', 'kerb-clunk', 'underbody-scrape']);

export const KERB_SOUND = Object.freeze({
  /** A climb under this level is a tap; at or over `clunk` the suspension also bottoms out. */
  tap: 0.35,
  clunk: 0.7,
  /** A landing (after a jump or a drop off a high step) at or over this level also clunks. */
  landingClunk: 0.6,
  /** The recorded clip's loudness: floor + (1 - floor) * level^curve, times the event's own gain. */
  floor: 0.3,
  curve: 1.2,
  /** A harder strike plays a little lower: rate = 1 + pitch * (0.5 - level), +- jitter. */
  pitch: 0.16,
  jitter: 0.03,
  /** The synthesised thump stays under the recording at this share (body weight, no click). */
  synth: 0.35,
  /** The floor scrape: from this slide speed (m/s; impacts.mjs offers it from 0.6). */
  scrapeMin: 0.6,
});

const clamp01 = (v) => Math.max(0, Math.min(1, v));

/** The end of a real jump (event.jump): the whole car's weight on the road, the curb's thud an octave and more down. */
export function jumpThud(event, loud = clamp01(event.gain ?? event.level ?? 0)) {
  if (!event.jump) return [];
  const level = clamp01(event.level ?? 0);
  return [{ clip: 'kerb-drop', gain: loud * 0.95, rate: 0.62 - 0.14 * level, delay: 0.004 }, { clip: 'kerb-clunk', gain: loud * 0.6, rate: 0.6 - 0.1 * level, delay: 0.02 }];
}

/**
 * The recorded layers for one impact event (impacts.mjs) of kind 'curb' or 'landing', or null for any
 * other kind. `n` counts the strikes so far (it picks the climb variant and the small pitch jitter).
 * Returns { layers: [{ clip, gain, rate, delay }], synth } where synth is the share of the
 * synthesised recipe still played under the recording.
 */
export function kerbPlan(event, n = 0) {
  if (!event || (event.kind !== 'curb' && event.kind !== 'landing')) return null;
  const level = clamp01(event.level ?? 0);
  const heard = clamp01(event.gain ?? event.level ?? 0);
  if (!(heard > 0)) return null;
  const k = KERB_SOUND;
  // (event.gain is the level after distance and repeats: keep that share, shape the level itself)
  const share = level > 0 ? clamp01(heard / level) : 1;
  const loud = share * (k.floor + (1 - k.floor) * level ** k.curve);
  const jitter = ((((n * 2654435761) >>> 0) % 1000) / 1000 - 0.5) * 2 * k.jitter;
  const rate = 1 + k.pitch * (0.5 - level) + jitter;
  const layers = [];
  if (event.kind === 'landing') {
    layers.push({ clip: 'kerb-drop', gain: loud, rate: rate - 0.06, delay: 0 });
    if (level >= k.landingClunk) layers.push({ clip: 'kerb-clunk', gain: loud * 0.7, rate: rate - 0.04, delay: 0.012 });
    layers.push(...jumpThud(event, loud));
  } else if (event.sub === 'drop') {
    layers.push({ clip: 'kerb-drop', gain: loud, rate, delay: 0 });
    if (level >= k.clunk) layers.push({ clip: 'kerb-clunk', gain: loud * 0.55, rate, delay: 0.01 });
  } else if (level < k.tap) {
    layers.push({ clip: 'kerb-tap', gain: loud, rate: rate + 0.04, delay: 0 });
  } else {
    layers.push({ clip: n % 2 ? 'kerb-climb-2' : 'kerb-climb-1', gain: loud, rate, delay: 0 });
    if (level >= k.clunk) layers.push({ clip: 'kerb-clunk', gain: loud * 0.6, rate, delay: 0.015 });
  }
  return { layers, synth: k.synth };
}

/**
 * The recorded underbody loop for a scrape state (impacts.mjs): only the floor or a bumper on a kerb
 * (key 'floor'), from KERB_SOUND.scrapeMin m/s. Returns { gain, rate } or null (the synthesised
 * scrape then sounds, as for walls and cars).
 */
export function underbodyLoop(state) {
  if (!state || state.key !== 'floor' || !(state.speed >= KERB_SOUND.scrapeMin)) return null;
  const speed = state.speed, pressure = clamp01(state.pressure ?? 0.25);
  return {
    gain: clamp01(state.gain ?? 1) * 0.62 * clamp01(0.25 + speed / 10) * (0.5 + 0.5 * pressure),
    rate: 0.82 + Math.min(0.45, speed / 14),
  };
}
