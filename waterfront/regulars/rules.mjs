// The regulars, the rules: which fare a regular rides, which regular, the beats of a ride (the lines, the choice,
// the reply), the pieces a line is shown in, the tip, the XP and the ending. Pure: no DOM, no clock, no
// Math.random (a fare's luck comes from its trip id). The cast and the words are cast.mjs.
//
// Which fare (chooseRegular): a fare the player drives (never Ride along or the autopilot), never a new player's
// first fare (the game teaches the fare then). Once a regular has ridden, at least TUNE.minGap plain fares come
// between two regulars (at most one in three fares); then the odds rise (TUNE.odds). A record that has met no
// regular yet meets one soon: half the time on the first fare it sees (or a new player's second), always by the
// third (TUNE.firstOdds).
// Which regular: the one who has waited longest (one never met first, in cast order), never the last one again;
// when only the last one has a story open, after TUNE.aloneGap plain fares. Three start; one more joins each time a
// story ends (cast.mjs joins), so three stories are open at a time.
// A ride (createRide, stepRide): the rider gets in; TUNE.askAfter ticks later (after the fare shift's own toast,
// as fare-requests/ waits) the first line; the choice once the ride is TUNE.askShare along (or TUNE.askLate after);
// the reply; a hook line if the ride is not nearly over; the outro (or the ending) in the drop-off note. The clocks
// run on sim ticks and only while the player is at the wheel of the cab (live): a menu, a walk or another car
// holds them. No answer in TUNE.wait ticks (20 s), or none by the drop-off: the quiet answer (cast.mjs QUIET).

import { CAST, RIDES, KEYS, QUIET, regularOf, lineText, mostOf } from './cast.mjs';

export const TUNE = Object.freeze({
  minGap: 2,
  /** The chance a fare is a regular's, by the plain fares since the last regular: 0, 1, 2, 3 or more. */
  odds: Object.freeze([0, 0, 0.6, 1]),
  /** The first regular of a record, by the plain fares it has seen: 0, 1, 2 or more. */
  firstOdds: Object.freeze([0.5, 0.5, 1]),
  aloneGap: 4,
  /** The shortest ride (m) a regular takes: four lines and a question need about 25 seconds. */
  shortest: 500,
  askAfter: 270,
  pause: 75,
  askShare: 0.3,
  askLate: 420,
  wait: 1200,
  hookBefore: 0.88,
  /** The longest piece of a line on one card (characters): two rows on a desktop, one on a phone or a short window. */
  wide: 70,
  narrow: 34,
  /** The tip of a quiet answer (no answer given), by ride. */
  quietTip: Object.freeze([300, 300, 300, 800]),
  /** The XP of each ride (career/xp.mjs keeps 40 to 300). */
  xp: Object.freeze([60, 80, 110, 250]),
});

/** A small string hash (FNV-1a, as fare-requests/ and sticky/ use): the same trip always rolls the same. */
export function hash(text) {
  let h = 0x811c9dc5;
  const s = String(text);
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}
/** A number in [0, 1) from a trip id and a salt. */
export const roll = (tripId, salt) => (hash(tripId + '#' + salt) % 1000) / 1000;

// ------------------------------------------------------------------------------------------- who rides
/** How many regulars have reached an ending (any round): each one lets one more regular join. */
export function endedCount(states) {
  let n = 0;
  for (const r of CAST) if ((states?.[r.id]?.endings?.length ?? 0) > 0) n++;
  return n;
}
/** Has this regular joined (cast.mjs joins: the stories that must have ended first)? */
export const hasJoined = (r, states) => Boolean(r) && r.joins <= endedCount(states);

/**
 * The regulars with a story open now: joined, and fewer than four rides done in this round.
 * `states`: { [id]: { step, round, at, endings } } (record.mjs). Returns [{ id, order, at, step }] in cast order.
 */
export function openCast(states) {
  const ended = endedCount(states);
  const out = [];
  CAST.forEach((r, order) => {
    const s = states?.[r.id];
    if (r.joins <= ended && (s?.step ?? 0) < RIDES) out.push({ id: r.id, order, at: s?.at ?? 0, step: s?.step ?? 0 });
  });
  return out;
}

/**
 * The regular who rides this fare, or { id: null, why }.
 * facts: { tripId, driven (the player drives: not Ride along, not the autopilot), firstFare (a new player's very
 * first fare), gap (plain fares since the last regular, or since the record began), met (a regular has ridden
 * before), metres (from the pickup to the drop-off), last (the last regular's id), open (openCast()), forced (a test's next(id)) }.
 */
export function chooseRegular({ tripId = null, driven = true, firstFare = false, gap = 0, met = false, last = null, open = [], forced = null, metres = Infinity } = {}) {
  if (!tripId) return { id: null, why: 'no trip' };
  if (!driven) return { id: null, why: 'the game drives' };
  if (forced) return open.some((o) => o.id === forced) ? { id: forced, why: 'asked for' } : { id: null, why: 'no story open for ' + forced };
  if (firstFare) return { id: null, why: 'first fare' };
  if (metres < TUNE.shortest) return { id: null, why: 'a short ride' };
  if (!open.length) return { id: null, why: 'no story open' };
  const g = Math.max(0, Math.floor(gap) || 0);
  const odds = met ? TUNE.odds[Math.min(g, TUNE.odds.length - 1)] : TUNE.firstOdds[Math.min(g, TUNE.firstOdds.length - 1)];
  if (roll(tripId, 'regular') >= odds) return { id: null, why: met && g < TUNE.minGap ? 'too soon' : 'not this fare' };
  let pool = open.filter((o) => o.id !== last);
  if (!pool.length) {
    if (g < TUNE.aloneGap) return { id: null, why: 'the last one rests' };
    pool = open;
  }
  let best = pool[0];
  for (const o of pool) if (o.at < best.at || (o.at === best.at && o.order < best.order)) best = o;
  return { id: best.id, why: 'their turn' };
}

// ------------------------------------------------------------------------------------------- a ride's words
/** The ending a story reaches by its four answers: the answer given most (a tie: the fourth). Null before. */
export function endingOf(answers) {
  return answers?.length >= RIDES ? mostOf(answers.slice(0, RIDES)) : null;
}
/** The tip (cents) for ride `step` (1 to 4) of regular `r`, answer `index` (0 or 1); a quiet answer pays TUNE.quietTip. */
export function tipOf(r, step, index, quiet = false) {
  const rd = r?.rides?.[step - 1];
  if (!rd) return 0;
  if (quiet) return TUNE.quietTip[step - 1] ?? 0;
  return rd.answers[index]?.tip ?? 0;
}
export const xpOf = (step) => TUNE.xp[step - 1] ?? TUNE.xp[0];
/** The ride's title for the event, the note and the XP log: "Wen · ride 2 of 4", "Wen · One thing, done well". */
export function titleOf(r, step, ending = null, round = 0) {
  if (!r) return '';
  if (step >= RIDES && ending) return r.name + ' · ' + ending.title;
  return r.name + ' · ride ' + step + ' of ' + RIDES + (round > 0 ? ' · again' : '');
}

// ------------------------------------------------------------------------------------------- lines in pieces
const SENTENCE = /[^.!?]+(?:[.!?]+["'”’)]*|$)/g;
/**
 * A line cut into the pieces one card shows, each at most `max` characters: whole sentences where they fit, a
 * long sentence in even parts at spaces (each but its last ends with " …").
 */
export function chunks(text, max = TUNE.wide) {
  const t = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (!t) return [];
  if (t.length <= max) return [t];
  const out = [];
  let cur = '';
  for (const raw of t.match(SENTENCE) ?? [t]) {
    const s = raw.trim();
    if (!s) continue;
    if (s.length > max) {
      if (cur) { out.push(cur); cur = ''; }
      out.push(...splitSentence(s, max));
    } else if (!cur) cur = s;
    else if (cur.length + 1 + s.length <= max) cur += ' ' + s;
    else { out.push(cur); cur = s; }
  }
  if (cur) out.push(cur);
  return out;
}
function splitSentence(s, max) {
  const words = s.split(' ');
  const room = max - 2; // (" …")
  const parts = Math.max(2, Math.ceil(s.length / room));
  const even = s.length / parts;
  const out = [];
  let cur = '';
  for (const w of words) {
    const next = cur ? cur + ' ' + w : w;
    if (cur && (next.length > room || (cur.length >= even && out.length < parts - 1))) { out.push(cur + ' …'); cur = w; }
    else cur = next;
  }
  if (cur) out.push(cur);
  return out;
}
/** How long a piece of a line stays (sim ticks): 1.5 s and a little for each character, 2.5 s to 6 s. */
export const pieceTicks = (piece) => Math.max(150, Math.min(360, Math.round(90 + 3.4 * String(piece ?? '').length)));

/** How far along the fare is (0 to 1): the share of the planned way driven, or of the straight way closed, the more. */
export function progressOf(fare, car) {
  if (!fare?.pickup || !fare?.drop || !car) return 0;
  const planned = Math.abs((fare.drop.s ?? 0) - (fare.pickup.s ?? 0));
  const straight = Math.hypot(fare.drop.x - fare.pickup.x, fare.drop.z - fare.pickup.z);
  const along = planned > 1 ? (fare.metres ?? 0) / planned : 0;
  const closer = straight > 1 ? 1 - Math.hypot(fare.drop.x - car.x, fare.drop.z - car.z) / straight : 0;
  const p = Math.max(along, closer);
  return Number.isFinite(p) ? Math.max(0, Math.min(1, p)) : 0;
}

// ------------------------------------------------------------------------------------------- a ride, beat by beat
/**
 * A regular's ride, from the booking on. `answers`: the answers of the rides before in this round (['a', 'b']);
 * `n`: the ride's number over every round (the wallet line 'regular:<id>:<n>'). Starts in phase 'wait' (on the way
 * to the rider); boardRide() when they get in. Changed in place by stepRide and answerRide.
 */
export function createRide({ id, step, round = 0, answers = [], tripId = null, n = step }) {
  const r = regularOf(id);
  if (!r || !(step >= 1 && step <= RIDES)) return null;
  return {
    id, step, round, n, tripId, prior: answers.slice(0, step - 1),
    phase: 'wait', // wait, board, open, pause, ask, reply, rest, hook, idle, done
    t: 0, since: 0, text: null, parts: [], part: 0, partT: 0, max: TUNE.wide,
    answer: null, quiet: false, waited: 0, rev: 0, heard: 0, over: false, // over: the cab is at the drop (arriveRide)
  };
}
/** The phases in which a line of the rider is up. */
const LINES = new Set(['open', 'reply', 'hook']);
const scriptOf = (x) => regularOf(x.id).rides[x.step - 1];
function enter(x, phase) { x.phase = phase; x.since = 0; x.rev++; }
function say(x, phase, text) {
  enter(x, phase);
  x.text = text; x.parts = chunks(text, x.max); x.part = 0; x.partT = 0;
  if (phase === 'open' || phase === 'hook') x.heard++;
}
/** The rider is aboard: the clocks start. */
export function boardRide(x) {
  if (!x || x.phase !== 'wait') return false;
  enter(x, 'board');
  x.t = 0;
  return true;
}

/**
 * One frame of the ride. `p`: progressOf(); `live`: the player is at the wheel of the cab and nothing holds the HUD;
 * `max`: the longest piece the card shows now (TUNE.wide or TUNE.narrow); `ticks`: sim ticks since the last frame.
 * Returns true when the card's words changed.
 */
export function stepRide(x, { p = 0, live = true, max = 0 } = {}, ticks = 0) {
  if (!x || x.phase === 'done' || x.phase === 'wait') return false;
  const rev = x.rev;
  if (max > 0 && max !== x.max) {
    x.max = max;
    if (x.text) { x.parts = chunks(x.text, max); x.part = Math.min(x.part, x.parts.length - 1); x.partT = 0; }
    x.rev++;
  }
  if (!live || !(ticks > 0)) return x.rev !== rev;
  x.t += ticks; x.since += ticks;
  const rd = scriptOf(x);
  switch (x.phase) {
    case 'board':
      if (x.t >= TUNE.askAfter) say(x, 'open', lineText(rd.open, x.prior));
      break;
    case 'open': case 'reply': case 'hook':
      x.partT += ticks;
      if (x.partT >= pieceTicks(x.parts[x.part])) {
        if (x.part < x.parts.length - 1) { x.part++; x.partT = 0; x.rev++; }
        else enter(x, x.over ? 'idle' : x.phase === 'open' ? 'pause' : x.phase === 'reply' ? 'rest' : 'idle');
      }
      break;
    case 'pause': {
      // (a narrow card has no room for the question over the answers: it shows the question first, long enough to read)
      const least = x.max < TUNE.wide ? Math.max(TUNE.pause, pieceTicks(rd.ask)) : TUNE.pause;
      if ((x.since >= least && p >= TUNE.askShare) || x.since >= Math.max(least, TUNE.askLate)) enter(x, 'ask');
      break;
    }
    case 'ask':
      x.waited += ticks;
      if (x.waited >= TUNE.wait) answerRide(x, QUIET, true);
      break;
    case 'rest':
      if (x.since >= TUNE.pause) {
        if (rd.hook && p < TUNE.hookBefore) say(x, 'hook', lineText(rd.hook, x.prior));
        else enter(x, 'idle');
      }
      break;
    default: break;
  }
  return x.rev !== rev;
}

/** The cab is at the drop: the rider gets out. A question nobody answered goes at once, and nothing new is said; a line that is up stays. */
export function arriveRide(x) {
  if (!x || x.over || x.phase === 'done' || x.phase === 'wait') return false;
  x.over = true;
  if (!LINES.has(x.phase)) enter(x, 'idle');
  return true;
}

/** The player answers (index 0 or 1) while the choice is up. `quiet`: no answer came (the time ran out). */
export function answerRide(x, index, quiet = false) {
  if (!x || x.phase !== 'ask' || x.answer !== null || (index !== 0 && index !== 1)) return false;
  x.answer = index;
  x.quiet = Boolean(quiet);
  say(x, 'reply', scriptOf(x).answers[index].reply);
  return true;
}

/**
 * The drop-off: the ride is over. An answer not given is the quiet one. Returns what the ride came to:
 * { id, step, round, n, choice ('a' or 'b'), quiet, answers (this round's, with this one), ending (null, 'a' or
 * 'b'), endingTitle, cents, xp, title, outro (the line for the note) }.
 */
export function finishRide(x) {
  if (!x) return null;
  if (x.answer === null) { x.answer = QUIET; x.quiet = true; }
  x.phase = 'done';
  x.rev++;
  const r = regularOf(x.id), rd = scriptOf(x);
  const choice = KEYS[x.answer];
  const answers = [...x.prior, choice];
  const ending = x.step === RIDES ? endingOf(answers) : null;
  const end = ending ? rd.endings[ending] : null;
  return {
    id: x.id, step: x.step, round: x.round, n: x.n, choice, quiet: x.quiet, answers, ending, endingTitle: end?.title ?? null,
    cents: tipOf(r, x.step, x.answer, x.quiet), xp: xpOf(x.step), title: titleOf(r, x.step, end, x.round),
    outro: end ? end.line : lineText(rd.outro, answers, choice),
  };
}

/**
 * What the card shows for a ride now: { mode: 'wait' | 'line' | 'ask' | 'idle', name, tone, shape, glyph, text,
 * sub (a second, quiet line or ''), answers ([two texts] while asking), share (the choice's time left, 0 to 1),
 * question (true: the line is the question, shown before the answers on a narrow card) }.
 * Between the beats the last piece stays up; after the last beat the card shows the name and the ride's number.
 */
export function cardOf(x) {
  const r = x && regularOf(x.id);
  if (!r || (x.over && !LINES.has(x.phase))) return null;
  const base = { name: r.name, tone: r.tone, shape: r.shape, glyph: r.glyph, answers: null, share: 1, question: false };
  const rideNo = 'Ride ' + x.step + ' of ' + RIDES;
  switch (x.phase) {
    case 'wait':
      return { ...base, mode: 'wait', text: r.name + ' is waiting', sub: (x.step === 1 && x.round === 0 ? 'New regular · ' : rideNo + ' · ') + r.who };
    case 'open': case 'reply': case 'hook':
      return { ...base, mode: 'line', text: x.parts[x.part] ?? '', sub: '' };
    case 'pause':
      if (x.max < TUNE.wide) return { ...base, mode: 'line', text: scriptOf(x).ask, sub: '', question: true };
      return { ...base, mode: 'line', text: x.parts.at(-1) ?? '', sub: '' };
    case 'rest':
      return { ...base, mode: 'line', text: x.parts.at(-1) ?? '', sub: '' };
    case 'ask': {
      const rd = scriptOf(x);
      return { ...base, mode: 'ask', text: rd.ask, sub: '', answers: [rd.answers[0].text, rd.answers[1].text], share: Math.max(0, 1 - x.waited / TUNE.wait) };
    }
    case 'done': return null;
    default:
      return { ...base, mode: 'idle', text: r.name, sub: rideNo };
  }
}
