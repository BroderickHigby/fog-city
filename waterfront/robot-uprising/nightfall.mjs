// When Robot night comes by itself: a clock of played time, the dark, the robots, the light again. Pure, stepped at DT.

export const NIGHT = Object.freeze({
  every: 30 * 60, spread: 60, // s of play from one night to the next, give or take
  dusk: 6,                    // s from the first sound to the first robot (the sky takes 2.5 s of it)
  long: 180,                  // s of robots
  dawn: 4,                    // s in which the sky is light again
  later: 20,                  // s of quiet play after something that kept it waiting, before it begins
});
const seconds = (n) => (Number.isFinite(n) && n >= 0 ? n : null);
const due = (random) => NIGHT.every + (random() * 2 - 1) * NIGHT.spread;

/** `kept`: what keep() gave on an earlier visit: played time counts on. */
export function createNightfall(random = Math.random, kept = null) {
  const d = seconds(kept?.due), p = seconds(kept?.played);
  return { phase: 'day', t: 0, played: p ?? 0, due: d !== null && d <= NIGHT.every + NIGHT.spread ? d : due(random), wait: 0, nights: seconds(kept?.nights) ?? 0, events: [] };
}
export const keep = (s) => ({ played: Math.round(s.played), due: Math.round(s.due), nights: s.nights });
export const isNight = (s) => s.phase === 'dusk' || s.phase === 'night';
/** Seconds of robots that are left, or null. */
export const left = (s) => (s.phase === 'night' ? Math.max(0, NIGHT.long - s.t) : null);

/** Begins now (from the map, or because it is time). False when one is on. */
export function begin(s, by = 'clock') { if (s.phase !== 'day') return false; s.phase = 'dusk'; s.t = 0; s.events.push({ type: 'dusk', by }); return true; }
/** Ends before its time: the robots won, a race began, he turned guns off. */
export function finish(s, random, how = 'over') {
  if (!isNight(s)) return false;
  const ran = s.phase === 'night'; s.phase = 'dawn'; s.t = 0; s.played = 0; s.due = due(random); if (ran) s.nights++;
  s.events.push({ type: 'dawn', how, ran }); return true;
}

/** One fixed step. playing: he plays (no menu, no pause); blocked: a race, a mission, a rider in the car, a tram... */
export function stepNightfall(s, dt, { playing = true, blocked = false } = {}, random = Math.random) {
  if (!playing) return;
  s.t += dt;
  if (s.phase === 'day') {
    s.played += dt;
    // (it does not jump at him in the second when the race ends)
    s.wait = blocked ? NIGHT.later : Math.max(0, s.wait - dt);
    if (s.played >= s.due && !blocked && !s.wait) begin(s);
  } else if (s.phase === 'dusk') { if (blocked) finish(s, random, 'blocked'); else if (s.t >= NIGHT.dusk) { s.phase = 'night'; s.t = 0; s.events.push({ type: 'rise' }); } }
  else if (s.phase === 'night') { if (blocked) finish(s, random, 'blocked'); else if (s.t >= NIGHT.long) finish(s, random, 'time'); }
  else if (s.t >= NIGHT.dawn) { s.phase = 'day'; s.t = 0; s.events.push({ type: 'day' }); }
}
