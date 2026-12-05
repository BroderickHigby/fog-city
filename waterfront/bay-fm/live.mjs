// Bay FM plays on while it is off, like a real station (idea from earthonline, Dec 2026: "each station keeps
// its place when you switch away, so tuning back in joins the music in progress"). Pure: no DOM.

/**
 * Where to join the song when the radio comes back on after `awaySeconds` off.
 * @returns {{ at: number } | { next: true }} a time in the same song, or the next song when this one has ended.
 */
export function joinInProgress(position, duration, awaySeconds) {
  const away = Number.isFinite(awaySeconds) && awaySeconds > 0 ? awaySeconds : 0;
  const at = (Number.isFinite(position) && position > 0 ? position : 0) + away;
  // (a stream whose length is not known yet: pick up where it was)
  if (!Number.isFinite(duration) || duration <= 0) return { at: position > 0 ? position : 0 };
  // (the last few seconds are the fade; a song that would end in them is over)
  return at < duration - 3 ? { at } : { next: true };
}
