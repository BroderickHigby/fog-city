// When a voice speaks while the player drives, and which line it says (issue 573: "voices to explain the story ... every minute or so").
// Pure: it knows the time, who else talks and what the game does; it plays nothing. index.js feeds it and hands its lines to the player
// of the recordings (story-voices/).
//
// The story goes in order: the lines of the chapter that comes next, one after the other, with something light after every second one, and
// a word from the back seat when a rider is there. What just happened (a race won, a big jump) may cut the wait short.
import { STORY_VOICE_LINES } from './voice-lines.mjs';

export const TIMES = Object.freeze({
  first: 9,      // s of driving until the first line
  quiet: 47,     // s without any voice, then the next line: with the line itself, about one a minute
  rider: 27,     // s without any voice, then a rider on board has a word: the rides are short (short-rides.mjs), and two other lines come between two riders
  event: 25,     // s without a line of ours, then what has just happened may be spoken about
  after: 6,      // s of quiet after every other voice (a mission, a race, the radio)
  breath: 1.5,   // s at the wheel before anybody says anything
  keep: 12,      // s: later than that, what happened is old news
  same: 660,     // s before a light line may come again
  again: 90,     // s before the same kind of event is spoken about again
});
/** Kinds of event that weigh more push the others out. */
const WEIGHT = { 'race-won': 3, 'race-lost': 3, water: 2, crash: 1, jump: 1, fare: 1, fast: 0 };
const KEY = 'fogcity.storyVoices.v1';

export function createStoryVoices({ store = null, lines = STORY_VOICE_LINES, times = TIMES } = {}) {
  const groups = new Map();
  for (const l of lines) { const key = l.when === 'story' ? 'story:' + l.chapter : l.when; if (!groups.has(key)) groups.set(key, []); groups.get(key).push(l); }
  let heard = new Set();
  try { const kept = JSON.parse(store?.getItem(KEY) ?? 'null'); if (Array.isArray(kept)) heard = new Set(kept.filter((id) => lines.some((l) => l.id === id))); } catch { /* it begins again */ }
  const write = () => { try { store?.setItem(KEY, JSON.stringify([...heard])); } catch { /* this session only */ } };
  let clock = 0, silent = Infinity, mine = Infinity, since = 0, started = false, told = 0, between = 2, speaker = null, event = null;
  const cut = new Set(), last = new Map(), saidAt = new Map(); // (kind of event, and id of a line: when, by this clock)

  /** The first line of a group that can be heard and was not yet; for the light ones, by somebody else than the last speaker when there is one. */
  function unheard(key, has, mixed) {
    const left = (groups.get(key) ?? []).filter((l) => !heard.has(l.id) && has(l));
    return (mixed && left.find((l) => l.speaker !== speaker)) || left[0] || null;
  }
  /** A light line. When all were heard they begin again, but none within `same` seconds. */
  function light(key, has) {
    const line = unheard(key, has, true);
    if (line) return line;
    for (const l of groups.get(key) ?? []) if (has(l) && clock - (saidAt.get(l.id) ?? -Infinity) > times.same) heard.delete(l.id);
    return unheard(key, has, true);
  }

  function pick({ chapter, rider, has }) {
    if (event && mine >= times.event) {
      const line = light(event.kind, has);
      if (line) return line;
      event = null;
    }
    if (rider && started && silent >= times.rider && between >= 2) { const line = light('rider', (l) => l.speaker === rider && has(l)); if (line) return line; }
    if (started ? silent < times.quiet : since < times.first) return null;
    if (rider && between >= 2) { const line = light('rider', (l) => l.speaker === rider && has(l)); if (line) return line; }
    const story = chapter ? unheard('story:' + chapter, has, false) : null;
    return (told % 3 !== 2 && story) || light('free', has) || story;
  }
  return {
    /** Something happened that is worth a word: a key of EVENT_LINES. */
    happened(kind) {
      if (!groups.has(kind) || clock - (last.get(kind) ?? -Infinity) < times.again) return;
      if (event && WEIGHT[event.kind] > WEIGHT[kind]) return;
      event = { kind, at: clock };
    },
    /**
     * Each frame. `on`: the player drives, and may be spoken to; `talking`: any voice of the game is on the air; `chapter`: the story's
     * next one or null; `rider`: 'rider-1' ... or null; `has(line)`: can it be heard? Returns the line to say, or null. Ask said() next.
     */
    step({ dt, on, talking = false, chapter = null, rider = null, has = () => true }) {
      clock += dt; mine += dt;
      if (event && clock - event.at > times.keep) event = null;
      silent = talking ? 0 : silent + dt;
      since = on ? since + dt : 0;
      // (fresh out of a race, a mission or a menu: a breath first, but not the whole wait again)
      return on && !talking && since >= times.breath && silent >= times.after ? pick({ chapter, rider, has }) : null;
    },
    /** The line is on the air. */
    said(line) {
      heard.add(line.id); saidAt.set(line.id, clock); write();
      if (event && line.when === event.kind) { last.set(event.kind, clock); event = null; } else if (line.when === 'rider') between = 0; else { told++; between++; }
      started = true; silent = 0; mine = 0; speaker = line.speaker;
    },
    /** Another voice took the air from it: it comes again later, once. */
    cutOff(line) { if (cut.has(line.id)) return; cut.add(line.id); heard.delete(line.id); saidAt.delete(line.id); write(); },
    /** The story begins again: so do its lines. */
    again() { heard = new Set(); told = 0; write(); },
    info: () => ({ clock: Math.round(clock), silent: Number.isFinite(silent) ? Math.round(silent) : null, told, heard: heard.size, event: event?.kind ?? null, speaker }),
  };
}

/** What the car must do to be worth a word: s in the air, m/s of a crash, m/s and s of a flat-out stretch (1 s; 27 mph; 120 mph for 2 s). */
export const DEEDS = Object.freeze({ air: 1, crash: 12, fast: 53, fastFor: 2 });
/** Feed it the car each frame (the sim's: speed, grounded, airTicks, hits, impactSpeed): a kind of event, or null. */
export function createDeeds() {
  let air = 0, hits = null, fast = 0;
  return (car, dt) => {
    let kind = null;
    const n = car.hits ?? 0;
    if (car.grounded === false) air = car.airTicks === undefined ? air + dt : car.airTicks / 60;
    else { if (air >= DEEDS.air) kind = 'jump'; air = 0; }
    if (hits !== null && n > hits && (car.impactSpeed ?? 0) >= DEEDS.crash) kind = 'crash';
    hits = n;
    fast = Math.abs(car.speed) > DEEDS.fast ? fast + dt : 0; // (once for each stretch: -Infinity stays)
    if (!kind && fast >= DEEDS.fastFor) { kind = 'fast'; fast = -Infinity; }
    return kind;
  };
}
