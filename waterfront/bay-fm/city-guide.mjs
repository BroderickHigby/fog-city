// Bay FM is the city guide: when the cab drives into a place, the host tells one true
// fact about what is right there. This module only decides WHICH line is due; the radio
// host (radio-host.mjs) plays it. No clock, DOM or audio here, so node can test the rules.
export const LINE_GAP_SECONDS = 120;     // quiet time between the end of one line and the next (owner, 2026-12-24: the facts come too often)
export const GENERAL_GAP_SECONDS = 240;  // a general line fills a stretch this long with no sight
export const FIRST_GENERAL_SECONDS = 40; // the first ident, if the ride starts away from any sight
const WORDS_PER_SECOND = 2.7;

/** A spoken length for a line with no recording: about 2.7 words a second plus a breath. */
export function estimateSeconds(text) {
  const words = String(text).trim().split(/\s+/).filter(Boolean).length;
  return Math.round((words / WORDS_PER_SECOND + .6) * 10) / 10;
}

/** The nearest place the player is inside and has not heard this session. */
export function nearestUnplayed(places, heard, x, z) {
  let best = null, nearest = Infinity;
  for (const place of places) {
    if (heard.has(place.id)) continue;
    const distance = Math.hypot(x - place.x, z - place.z);
    if (distance > place.radius || distance >= nearest) continue;
    best = place;
    nearest = distance;
  }
  return best;
}

export function createCityGuide({ places, general = [], lineGap = LINE_GAP_SECONDS,
  generalGap = GENERAL_GAP_SECONDS, firstGeneral = FIRST_GENERAL_SECONDS, generalCursor = 0 }) {
  const heard = new Set();
  const order = [];
  let cursor = Math.max(0, generalCursor | 0);
  let busyUntil = -Infinity;   // a line is on air until this time
  let quietUntil = -Infinity;  // no new line starts before this time
  let generalAt = null;        // when the next general line is due

  // weather: the game's weather id. A general line with `when` plays only in that weather.
  function nextGeneral(weather) {
    for (let step = 0; step < general.length; step++) {
      const line = general[(cursor + step) % general.length];
      if (!line.when || line.when === 'any' || line.when === weather) return line;
    }
    return null;
  }
  /** The line that should start now, or null. `driving` is false while the player is on foot. */
  function next({ x, z, driving, weather, now }) {
    if (generalAt === null) generalAt = now + firstGeneral;
    if (!driving || now < busyUntil || now < quietUntil) return null;
    const place = nearestUnplayed(places, heard, x, z);
    if (place) return { kind: 'place', line: place };
    if (now < generalAt) return null;
    const line = nextGeneral(weather);
    return line ? { kind: 'general', line } : null;
  }
  /** Call when a line really starts. `seconds` is its spoken length. */
  function began(kind, line, now, seconds) {
    busyUntil = now + seconds;
    quietUntil = busyUntil + lineGap;
    generalAt = busyUntil + generalGap;
    order.push(line.id);
    if (kind === 'place') heard.add(line.id);
    else cursor = (general.indexOf(line) + 1) % Math.max(1, general.length);
  }
  /** A line that was cut off (mute, skip) frees the air but keeps the gap. */
  function stopped(now) {
    if (now < busyUntil) { busyUntil = now; quietUntil = now + lineGap; generalAt = now + generalGap; }
  }
  /** Something else failed (a clip would not load): look again after a short wait. */
  function retryAfter(now, seconds) { quietUntil = Math.max(quietUntil, now + seconds); }
  return { next, began, stopped, retryAfter,
    status: () => ({ played: [...order], heard: heard.size, generalCursor: cursor }) };
}
