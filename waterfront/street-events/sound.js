// The street events' sounds, played on the game's own sound bus (loop-sounds/voices.js), quieter the further away they
// happen. Silent while the game is muted or its sound has not started (a page has none before the first touch).
import { createVoices } from '../loop-sounds/voices.js';

/** At most so many of these cues at once: a row of robots in one tick is a chord, not a wall of noise. */
const MOST = 10;
/** How much of a cue is left `d` metres away. These call to the driver from down the road (a robot's "uh-oh" 120 ft ahead): they carry
 *  four times as far as a bump does (contact-effects/), or the engine is over them. Half at 170 ft, a fifth at 550 ft. */
export const carry = (d) => 1 / (1 + Math.max(0, d - 12) / 40);

export function createSound(ctx, { car }) {
  let voices = null, on = null, played = 0;
  const log = [];
  return {
    /** `score` (sounds.mjs cue) at a point { x, z } of the street, or in the car (no point); `after` s from now; `gain` on top. */
    play(score, point = null, { after = 0, gain = 1 } = {}) {
      const audio = typeof ctx.audio === 'function' ? ctx.audio() : null, context = audio?.context ?? null;
      log.push(score.id); if (log.length > 40) log.shift();
      if (!context || !audio.output || context.state !== 'running' || audio.audible?.() === false) return;
      if (on !== context) { voices = createVoices(context, audio.output); on = context; }
      if (voices.info().live >= MOST) return;
      const c = car(), near = point && c ? carry(Math.hypot(point.x - c.x, point.z - c.z)) : 1;
      if (near * gain < 0.04) return;
      played++;
      voices.play({ ...score, level: score.level * near * gain }, context.currentTime + after);
    },
    info: () => ({ played, log: log.slice(-12) }),
  };
}
