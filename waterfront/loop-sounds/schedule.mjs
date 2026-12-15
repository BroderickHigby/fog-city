// When the loops' sounds play: the queue of cues, what holds them back, and the relic radar's ping.
// Pure: no WebAudio, no DOM, no clock of its own. index.js tells it the game's facts once a frame and plays
// what it hands back; the specs drive it with a fake clock.
//
// The rules, as a player meets them:
//   - In a hold (a race, a Playground run or its card, a menu, the start screen, photo mode, a hidden tab)
//     nothing sounds. A milestone (a rank, a gig, a district) waits for the hold to end, as its HUD note does;
//     a moment (a bank, a find) that a hold cuts into goes unheard; the chain's ticks never wait.
//   - While a voice line plays (Dax, Bay FM's host, a street shout) nothing sounds either: a cue waits for the
//     line to end, and goes if the line outlasts its patience (CUES[id].wait).
//   - Muted, or the game's sound not started yet: a cue is spent without a sound (a gamepad still feels it).
//   - At most one cue starts every RULES.spacing (120 ms), at most RULES.cap sound at once, and one big moment
//     at a time: a rank-up that comes with a bank waits for the bank's notes.
//   - The radar's ping sounds only while the radar shows a band, only when nothing else sounds or waits, and
//     more often as the car nears; a cue that starts over a ping cuts the ping short.
// Times: `now` is the audio clock (s); the waits count the sim's ticks (60 a second), so a paused game holds them.
// Nothing is allocated in a frame: the answer is one object, written again each time.
import { scoreOf } from './score.mjs';

export const RULES = Object.freeze({
  /** The least time between two cue starts (s). */
  spacing: 0.12,
  /** The most cues sounding at once. */
  cap: 3,
  /** A cue may be set to start this far ahead (s) on the audio clock, so the spacing holds at any frame rate. */
  lookahead: 0.3,
  /** The next big cue may start once this share of the last one has sounded. */
  overlap: 0.85,
  /** The most cues waiting at once (one more pushes out the least important). */
  slots: 8,
  /** The radar's ping, in ticks between two pings: at the radar's edge and right on top of a relic. */
  pingFar: 200, pingNear: 30, pingFarM: 300, pingNearM: 14,
});

const cue = (big, order, wait, hold, rumble = null) => Object.freeze({ big, order, wait, hold, rumble });
/**
 * The cues: `big` a moment that has the stage alone; `order` who goes first when several wait (lower first);
 * `wait` the ticks it may wait for a line to end (or for the stage); `hold` the ticks it may wait through a hold
 * (Infinity: as long as the hold lasts, like its HUD note); `rumble` the gamepad pulse that goes with it (pad.mjs).
 */
export const CUES = Object.freeze({
  bank: cue(true, 1, 120, 30, 'bank'),
  find: cue(true, 2, 120, 30, 'find'),
  set: cue(true, 2, 300, 30, 'find'),
  gig: cue(true, 3, 300, Infinity),
  district: cue(true, 4, 600, Infinity),
  rank: cue(true, 5, 900, Infinity, 'rank'),
  lift: cue(false, 6, 10, 0),
  tick: cue(false, 7, 10, 0),
  loss: cue(false, 8, 20, 0),
});

/** Ticks between two radar pings at `m` metres from the nearest relic. */
export function pingTicks(m, rules = RULES) {
  const d = Number.isFinite(m) ? m : rules.pingFarM;
  const k = Math.max(0, Math.min(1, (d - rules.pingNearM) / (rules.pingFarM - rules.pingNearM)));
  return Math.round(rules.pingNear + (rules.pingFar - rules.pingNear) * k ** 0.8);
}

export function createSchedule(rules = RULES) {
  const slots = Array.from({ length: rules.slots }, () => ({ id: '', p: 0, seq: 0, waited: 0, held: 0, felt: false, fresh: false, used: false }));
  const ends = new Float64Array(rules.cap); // when each sounding cue ends (s on the audio clock)
  let seq = 0, used = 0, lastAt = -Infinity, bigFree = -Infinity, pingUntil = -Infinity, sincePing = Infinity, lastBand = 0, nextAt = 0;
  const tally = () => { const o = { ping: 0 }; for (const id of Object.keys(CUES)) o[id] = 0; return o; };
  const played = tally(), spent = tally(), dropped = tally();
  let pingCuts = 0;
  /** What one frame says (the same object every frame): play[0 .. n) to start, feel[0 .. felt) to pulse, ping (a band) to sound. */
  const out = {
    n: 0, play: Array.from({ length: rules.slots }, () => ({ id: '', p: 0, at: 0 })),
    felt: 0, feel: Array.from({ length: rules.slots }, () => ''),
    ping: 0, pingAt: 0, cut: false,
  };

  function free(s) { s.used = false; s.id = ''; used--; }
  const before = (a, b) => CUES[a.id].order < CUES[b.id].order || (CUES[a.id].order === CUES[b.id].order && a.seq < b.seq);

  /** A moment happened: queue its cue. The same cue waiting already takes the larger number (one fanfare for two ranks). */
  function push(id, p = 0) {
    const c = CUES[id];
    if (!c) return false;
    let room = null, weakest = null;
    for (const s of slots) {
      if (!s.used) { room ??= s; continue; }
      if (s.id === id) { s.p = Math.max(s.p, p); return true; }
      if (!weakest || before(weakest, s)) weakest = s;
    }
    if (!room) {
      // (the queue is full: the least important waiting cue makes room, or this one goes)
      if (CUES[weakest.id].order <= c.order) { dropped[id]++; return false; }
      dropped[weakest.id]++;
      free(weakest);
      room = weakest;
    }
    room.id = id; room.p = p; room.seq = seq++; room.waited = 0; room.held = 0; room.felt = false; room.fresh = true; room.used = true;
    used++;
    return true;
  }

  function sounding(at) { let n = 0; for (let i = 0; i < ends.length; i++) if (ends[i] > at) n++; return n; }
  function sound(at, len) {
    let k = 0;
    for (let i = 1; i < ends.length; i++) if (ends[i] < ends[k]) k = i;
    ends[k] = at + len;
  }
  /** The waiting cue to start next (its time in nextAt): the first in order that may start within the lookahead. */
  function next(now) {
    let best = null;
    for (const s of slots) {
      if (!s.used) continue;
      let at = Math.max(now, lastAt + rules.spacing);
      if (CUES[s.id].big) at = Math.max(at, bigFree);
      if (at - now > rules.lookahead || sounding(at) >= rules.cap) continue;
      if (!best || before(s, best)) { best = s; nextAt = at; }
    }
    return best;
  }

  /**
   * One frame. `now` the audio clock (s); `ticks` sim ticks since the last frame; `facts` = { hold, line, silent,
   * band (the radar's, 0 when it does not show), metres (to the nearest relic) }. Returns `out`.
   */
  function frame(now, ticks, facts) {
    out.n = 0; out.felt = 0; out.ping = 0; out.cut = false;
    const hold = Boolean(facts.hold);
    // (the waits; a cue queued since the last frame begins to wait from the next one)
    for (const s of slots) {
      if (!s.used) continue;
      if (s.fresh) { s.fresh = false; continue; }
      if (hold) s.held += ticks; else s.waited += ticks;
      if (s.held > CUES[s.id].hold || s.waited > CUES[s.id].wait) { dropped[s.id]++; free(s); }
    }
    const band = facts.band > 0 && !hold ? facts.band : 0;
    if (band === 0) sincePing = Infinity; // (when the radar wakes, its first ping comes at once)
    else if (lastBand > 0) sincePing += ticks;
    lastBand = band;
    if (hold) return out;
    // (the moment shows: a gamepad feels it now, even when its sound must wait for a line or cannot be heard)
    for (const s of slots) {
      if (!s.used || s.felt) continue;
      s.felt = true;
      if (CUES[s.id].rumble) out.feel[out.felt++] = CUES[s.id].rumble;
    }
    const due = band > 0 && sincePing >= pingTicks(facts.metres, rules);
    if (facts.silent) {
      for (const s of slots) if (s.used) { spent[s.id]++; free(s); }
      if (due) { sincePing = 0; spent.ping++; }
      return out;
    }
    if (facts.line) return out;
    for (let guard = 0; guard < slots.length; guard++) {
      const s = next(now);
      if (!s) break;
      const at = nextAt, len = scoreOf(s.id, s.p).seconds;
      const e = out.play[out.n++];
      e.id = s.id; e.p = s.p; e.at = at;
      played[s.id]++;
      lastAt = at;
      sound(at, len);
      if (CUES[s.id].big) bigFree = at + len * rules.overlap;
      if (pingUntil > at) { out.cut = true; pingUntil = -Infinity; pingCuts++; }
      free(s);
    }
    // (the ping: only into a quiet moment, with nothing sounding and nothing waiting)
    if (due && used === 0 && sounding(now) === 0) {
      out.ping = band; out.pingAt = now;
      sincePing = 0;
      pingUntil = now + scoreOf('ping', band).seconds;
      played.ping++;
    }
    return out;
  }

  return {
    push,
    frame,
    /** How many cues wait. */
    waiting: () => used,
    /**
     * Would the radar's ping be due within `ahead` ticks, at `band` and `metres`? (index.js looks for a voice
     * line only when a cue waits or a ping is near: the look costs an allocation.)
     */
    pingSoon: (ahead, band, metres) => band > 0 && sincePing + ahead >= pingTicks(metres, rules),
    info: () => ({ waiting: slots.filter((s) => s.used).map((s) => s.id), played: { ...played }, spent: { ...spent }, dropped: { ...dropped }, pingCuts, sincePing: Number.isFinite(sincePing) ? sincePing : null }),
  };
}
