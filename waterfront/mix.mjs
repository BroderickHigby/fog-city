// The levels of the game's sound, in one place. The mix is the owner's (2026-12-24, pull request 408): the music a
// little over the engine at every speed. Measured with scripts/qa/waterfront/sound-mix.mjs, in LUFS at the output:
// music about -29, the engine at full gas 1 to 4 LU under it, in the quiet bars of a song too, the bang of NOS 2 to 4 LU over it.

/** The bus all sounds of the game share (the mute key turns it to 0). */
export const BUS_LEVEL = 0.48;
/** Its level now: nothing with the sound off, in the view from the air, and in a hidden tab, where no frame runs that could end a band's tune or the engine. */
export const busLevel = ({ muted = false, air = false, hidden = false } = {}) => (muted || air || hidden ? 0 : BUS_LEVEL);
/** Bay FM: its level, and its level under the host's voice. */
export const MUSIC_LEVEL = 0.55;
export const MUSIC_DUCKED = 0.16;
/** The host's voice after its radio tone. */
export const HOST_LEVEL = 0.63;
/** The player's car while the radio plays (with the radio off it has its full level): engine and road, and the quieter electric motor. */
export const ENGINE_LEVEL = 0.24;
export const ELECTRIC_LEVEL = 0.78;
/** How far a voice pushes the engine back. */
export const ENGINE_DUCKED = 0.6;
/** How far a line from Dax or the street pushes the music back (Bay FM's own host has MUSIC_DUCKED). */
export const LINE_DUCK = 0.34;
/** The live music of the street acts (street-music/) at its closest: about as loud as Bay FM is alone (its share then: MIX.radioLeft in bands.mjs). */
export const STREET_MUSIC_LEVEL = 1.15;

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
