// One budget for every spoken line in the game: Bay FM host breaks (station chatter,
// art and place notes) and the street shouts from people who step out of the cab's way.
// Rules (owner, 2026-11-28): at most one line every 90 seconds, never two in a row from
// the same group, and no line at all while the player is on foot.
export const VOICE_GAP_SECONDS = 90;
// A Bay FM place fact may follow another place fact: each place plays once per session, so two
// in a row are never the same line. The 90 s gap still applies to them.
export const REPEATABLE_GROUPS = Object.freeze(['place']);

export function createVoiceBudget({ clock, gap = VOICE_GAP_SECONDS, repeatable = REPEATABLE_GROUPS } = {}) {
  let lastAt = -Infinity, lastGroup = null, onFoot = false, spoken = 0;
  const now = () => clock();
  function may(group) {
    if (onFoot) return false;
    if (group === lastGroup && !repeatable.includes(group)) return false;
    return now() - lastAt >= gap;
  }
  function spoke(group) {
    lastAt = now();
    lastGroup = group;
    spoken++;
  }
  return {
    may,
    spoke,
    setOnFoot(value) { onFoot = Boolean(value); },
    get onFoot() { return onFoot; },
    info: () => ({ lastGroup, secondsSinceLast: Number.isFinite(lastAt) ? now() - lastAt : null, onFoot, spoken, gap }),
  };
}

/** A budget that allows everything: the default when a caller gives none. */
export const OPEN_BUDGET = Object.freeze({ may: () => true, spoke() {}, setOnFoot() {}, onFoot: false, info: () => null });
