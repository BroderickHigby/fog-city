// Earshot rules for the cable car sounds (pure). Gain 1 at the source, falling with the
// square of distance to 0 at the earshot; beyond it the sound is silent.
export const EARSHOT = Object.freeze({ hum: 45, bell: 170, clack: 80 });
const NEAR = Object.freeze({ hum: 4, bell: 8, clack: 4 });

/** How far away a bell sounds: the bells of the cable car that the player rides are at hand, those of the streetcars of the
 *  F line (streetcar/index.js events, `streetcar`) stay as far away as they are. */
export const bellDistance = (ev, metres, aboard) => (ev.player || (aboard && !ev.streetcar) ? Math.min(metres, 6) : metres);

export function earshotGain(kind, metres) {
  const far = EARSHOT[kind], near = NEAR[kind];
  if (!(metres < far)) return 0;
  if (metres <= near) return 1;
  const u = 1 - (metres - near) / (far - near);
  return u * u;
}
