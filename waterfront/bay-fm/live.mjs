// Bay FM plays on while it is off, like a real station (idea from earthonline, Dec 2026: "each station keeps
// its place when you switch away, so tuning back in joins the music in progress"). Pure: no DOM.

/**
 * Where to join the song when the radio comes back on after `awaySeconds` off.
 * @returns {{ at: number } | { next: true }} a time in the same song, or the next song when this one has ended.
 */
export function joinInProgress(position, duration, awaySeconds, buffered = null) {
  const away = Number.isFinite(awaySeconds) && awaySeconds > 0 ? awaySeconds : 0;
  const pausedAt = Number.isFinite(position) && position > 0 ? position : 0;
  const at = pausedAt + away;
  // MP3 MediaSource reports Infinity until the download finishes. Only seek within buffered audio.
  if (!Number.isFinite(duration) || duration <= 0) {
    for (let i = 0; i < (buffered?.length ?? 0); i++) {
      if (at >= buffered.start(i) && at < buffered.end(i)) return { at };
    }
    return { at: pausedAt };
  }
  // (the last few seconds are the fade; a song that would end in them is over)
  return at < duration - 3 ? { at } : { next: true };
}
