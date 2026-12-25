// The levels of the game's sound, in one place (owner, 2026-12-24: "the music should be a little bit more
// dominant than the engine sound"). Measured with scripts/qa/waterfront/sound-mix.mjs, in LUFS at the output:
// music about -23, the engine at full gas 4 to 6 LU under it, NOS and voices a little over it. Before, the
// engine was 11 LU over the music.

/** The bus all sounds of the game share (the mute key turns it to 0). */
export const BUS_LEVEL = 0.48;
/** Bay FM: its level, and its level under the host's voice. */
export const MUSIC_LEVEL = 1.3;
export const MUSIC_DUCKED = 0.36;
/** The host's voice after its radio tone, which takes about 9 dB (it was 0.63: 9 LU under the engine at full gas, so nobody could follow him). */
export const HOST_LEVEL = 1.25;
/** The player's car: engine and road, behind the music. */
export const ENGINE_LEVEL = 0.55;
/** The electric cars: their motor is quieter than an engine by itself. */
export const ELECTRIC_LEVEL = 0.78;
/** With the radio off, or a song that does not come, the engine has the room for itself. */
export const ENGINE_ALONE = 1.5;
/** How far a voice pushes the engine back. */
export const ENGINE_DUCKED = 0.6;
/** How far a line from Dax or the street pushes the music back (Bay FM's own host has MUSIC_DUCKED). */
export const LINE_DUCK = 0.34;

/**
 * A limiter for the end of a chain: { input, output }. Web Audio's compressor adds a gain of its own
 * ("makeup", 0.6 of what full scale loses); a gain after it takes that out, so quiet sound passes unchanged.
 */
export function createLimiter(ctx, { threshold = -4, ratio = 20, attack = 0.002, release = 0.16 } = {}) {
  const squash = ctx.createDynamicsCompressor(), after = ctx.createGain();
  squash.threshold.value = threshold; squash.knee.value = 0; squash.ratio.value = ratio;
  squash.attack.value = attack; squash.release.value = release;
  after.gain.value = 10 ** ((0.6 * threshold * (1 - 1 / ratio)) / 20);
  squash.connect(after);
  return { input: squash, output: after };
}
