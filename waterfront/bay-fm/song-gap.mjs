// The radio lowers the engine while music plays (car-sound.mjs `radioAudible`). Between two songs, and
// while a song loads, the player is silent for a moment: the engine must not jump up by 12 dB and down again.
/** Seconds that a song may take to come before the car gets its full level back. */
export const SONG_GAP_SECONDS = 12;

/** `now` gives seconds. heard({ on, playing, blocked }): is there music, or music on its way? */
export function createSongGap(now) {
  let quietSince = null;
  return {
    /** Another song starts to load: it gets the whole time again. */
    restart() { quietSince = null; },
    heard({ on, playing, blocked }) {
      if (!on || blocked) { quietSince = null; return false; }
      if (playing) { quietSince = null; return true; }
      quietSince ??= now();
      return now() - quietSince < SONG_GAP_SECONDS;
    },
  };
}
