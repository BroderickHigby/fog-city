// The coin viewer's rules: where the view points, which landmark the guide names, when it lies, how a flag is
// judged, the score, the pay and the XP. Pure: no DOM, no clock; the random comes from a seed kept in the look, so a
// look with the same seed and the same turns of the view plays out the same way (rules.spec-node.mjs).
//
// A look: 25 cents buys a minute (LOOK_TICKS, sim ticks at 60 a second). The guide names the landmark in the middle
// of the view once the view rests on it (DWELL_TICKS), one name at a time, each landmark once a look. About one name
// in 4 is wrong: a wrong name is another landmark's of the same kind or a made-up one, said with total confidence.
// The player flags a wrong name within 5 s (FLAG_TICKS); a flag on a right name costs points; a name not flagged
// stands when the 5 s are over (a wrong one is a miss) and the guide goes on.

/** The guide: an invented product, composed from content/name-parts.json (head "cupola", tail "mind-c", camel glue). */
export const GUIDE = 'CupolaMind';
export const TICKS_PER_S = 60;
/** 25 cents buys a minute. */
export const LOOK_TICKS = 60 * TICKS_PER_S;
/** Time to flag a name (5 s). */
export const FLAG_TICKS = 5 * TICKS_PER_S;
/** The view rests this long on a landmark before the guide names it (0.5 s). */
export const DWELL_TICKS = 30;
/** After a flag's answer, the next name waits this long, so the answer can be read (1.5 s). */
export const HOLD_TICKS = 90;
/** On nothing this long (4 s), the guide asks the player to pan. */
export const IDLE_TICKS = 4 * TICKS_PER_S;
/** A press within this of a flag's answer is a repeat of the same press, not a new flag (1 s). */
export const REPEAT_TICKS = TICKS_PER_S;
/** The chance a name is wrong; never two wrong in a row and never more than RIGHT_RUN right in a row: 1 in 4. */
export const WRONG_P = 0.27;
export const RIGHT_RUN = 5;
/** Fewer names than this heard in the minute, and no wrong one caught: the look pays nothing (the quarter stays in
 * the viewer). */
export const NAMED_TO_PAY = 3;
/** The coin, and the pay: base, per point, the first paid look at each viewer, at most (cents). */
export const COIN_CENTS = 25;
export const PAY = Object.freeze({ base: 300, point: 40, first: 400, most: 1200 });
/** The XP: base, per point, first, and the event's bounds (career/xp.mjs: 30 to 200). */
export const XP_RULE = Object.freeze({ base: 30, point: 8, first: 40, least: 30, most: 200 });
/** Points: a right name that stands, a wrong one caught, a flag on a right one, a wrong one missed. */
export const POINTS = Object.freeze({ kept: 1, caught: 3, falseFlag: -2, missed: -1 });
/** The half width of the middle of the view (radians): at least 8 degrees, more for a wide landmark nearby, at most 25. */
export const MIN_TOL = 8 * Math.PI / 180;
export const MAX_TOL = 25 * Math.PI / 180;
/** Use the viewer within this (m); walking farther than LEAVE_M ends the look unpaid; drawn within DRAW_M. */
export const REACH_M = 1.5;
export const LEAVE_M = 6;
export const DRAW_M = 150;

const TAU = Math.PI * 2;

// ---------------------------------------------------------------- the view

/** A compass bearing (radians, 0 north, clockwise) in [0, 2 pi). */
export const norm = (a) => ((a % TAU) + TAU) % TAU;
/** The compass bearing from (ax, az) to (bx, bz) in the game's frame (+x east, +z south). */
export const bearingTo = (ax, az, bx, bz) => norm(Math.atan2(bx - ax, -(bz - az)));
/** The turn from bearing a to bearing b, in (-pi, pi]. */
export function turn(a, b) {
  const d = norm(b - a);
  return d > Math.PI ? d - TAU : d;
}
/** The bearing a camera looks along, from its world direction (dx, dz); null when it looks straight up or down. */
export const viewBearing = (dx, dz) => (Math.abs(dx) + Math.abs(dz) < 1e-6 ? null : norm(Math.atan2(dx, -dz)));
/** Compass text for a bearing: 'N', 'NE', ... */
export function compass(b) {
  return ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(norm(b) / (TAU / 8)) % 8];
}

/** A viewer's landmarks as the guide sees them: [{ id, name, kind, fakes, b (bearing), d (m), tol (radians) }]. */
export function prepareSight(viewer, marks) {
  return marks.map((m) => {
    const d = Math.hypot(m.x - viewer.x, m.z - viewer.z);
    return { id: m.id, name: m.name, kind: m.kind, fakes: m.fakes, b: bearingTo(viewer.x, viewer.z, m.x, m.z), d, tol: Math.min(MAX_TOL, Math.max(MIN_TOL, Math.atan(m.half / d))) };
  });
}

/** The landmark in the middle of the view: the nearest to the middle within its own width, or null. */
export function aimAt(sight, bearing) {
  if (bearing === null || bearing === undefined || !Number.isFinite(bearing)) return null;
  let best = null, off = Infinity;
  for (const m of sight) {
    const o = Math.abs(turn(bearing, m.b));
    if (o <= m.tol && o < off) { best = m; off = o; }
  }
  return best;
}

// ---------------------------------------------------------------- the random

/** A seed from text (FNV-1a), for a look's random. */
export function seedOf(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}
/** The next random number in [0, 1) from the seed kept in `holder.rng` (mulberry32; the seed moves on). */
export function nextRandom(holder) {
  let t = (holder.rng = (holder.rng + 0x6D2B79F5) >>> 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const pick = (holder, list) => list[Math.floor(nextRandom(holder) * list.length) % list.length];

/**
 * Is the next name wrong? `odds`: { wrongs, rights (in a row), last (the last was wrong), fixed (a list of the
 * first answers, for the first look ever) }. Changes `odds`.
 */
export function wrongNext(odds, holder) {
  let wrong;
  if (odds.fixed && odds.fixed.length) wrong = odds.fixed.shift();
  else if (odds.last) wrong = false;
  else if (odds.rights >= RIGHT_RUN) wrong = true;
  else wrong = nextRandom(holder) < WRONG_P;
  odds.last = wrong;
  odds.rights = wrong ? 0 : odds.rights + 1;
  if (wrong) odds.wrongs++;
  return wrong;
}
/** The first look ever: the second name is the wrong one, so the player meets a lie early. */
export const FIRST_LOOK = Object.freeze([false, true, false, false]);

/**
 * A wrong name for landmark `m`: half the time another landmark of its kind (`all`: every landmark), else one of
 * its made-up names. Returns { name, as } (as: the landmark whose name it took, or null).
 */
export function wrongName(m, all, holder) {
  const same = all.filter((o) => o.kind === m.kind && o.id !== m.id);
  if (same.length && nextRandom(holder) < 0.5) {
    const o = pick(holder, same);
    return { name: o.name, as: o.id };
  }
  return { name: pick(holder, m.fakes), as: null };
}

// ---------------------------------------------------------------- the guide's lines

const CLAIMS = Object.freeze(['That is {name}.', 'Dead ahead: {name}.', 'Easy one. {Name}.', '{Name}. I\'m certain.',
  'You\'re looking at {name}.', '{Name}, without a doubt.', '{Name}. Source: me.', 'My sensors say {name}.']);
export const LINES = Object.freeze({
  hello: 'Hi! I\'m ' + GUIDE + ', your AI guide. I know it all.',
  fog: 'Visibility zero. Confidence total.',
  night: 'It\'s dark out. I see everything anyway.',
  pan: 'Pan left or right. Everything out there has a name.',
  nothing: 'Nothing to flag. Point me at a landmark.',
  caught: 'You\'re absolutely right! {Name}.',
  falseFlag: 'I double checked. I\'m 98% sure I\'m always right.',
  time: 'That\'s your minute. Please rate me five stars.',
  all: 'That\'s the whole view. I was right about most of it.',
  unpaid: 'A minute of sky. Bold. I kept the quarter.',
  few: 'Barely looked. I kept the quarter.',
  left: 'You walked off. I kept the quarter.',
});
/** The same lines cut short for a phone's one line (a name is said as the name alone). */
export const SHORT = Object.freeze({
  hello: 'Hi! I\'m ' + GUIDE + '.',
  fog: 'Visibility zero. Confidence total.',
  night: 'Dark. I see it all anyway.',
  pan: 'Pan left or right.',
  nothing: 'Nothing to flag.',
  caught: 'Right! {Name}.',
  falseFlag: 'I was right. 98% sure.',
  time: 'Rate me five stars.',
  all: 'That\'s the whole view.',
  unpaid: 'I kept the quarter.',
  few: 'I kept the quarter.',
  left: 'I kept the quarter.',
});
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
/** A line with {name} (as said mid-sentence) and {Name} (at the start) filled in. */
export const fill = (line, name) => line.replace('{name}', name).replace('{Name}', cap(name));
export const claimLines = () => CLAIMS;
/** A name line fits the card's two lines at this length; a long name takes the shorter lines only. */
export const CLAIM_MAX = 50;
/** The lines the guide may name `name` with: those that fit, or the shortest. */
export function claimsFor(name) {
  const fit = CLAIMS.filter((c) => fill(c, name).length <= CLAIM_MAX);
  return fit.length ? fit : [CLAIMS.reduce((a, b) => (fill(a, name).length <= fill(b, name).length ? a : b))];
}

// ---------------------------------------------------------------- the look

/**
 * Start a look. `viewer` { id, place }, `sight` (prepareSight), `all` (every landmark, for wrong names), `serial`
 * (the look's number: its wallet lines), `first` (the first paid look at this viewer: it pays more), `firstEver`
 * (the player's first look: a fixed pattern), `seed`, `weather`. Returns the look (plain data).
 */
export function startLook({ viewer, sight, all, serial, first = false, firstEver = false, seed = 1, weather = 'clear' }) {
  const hello = weather === 'fog' ? 'fog' : weather === 'night' ? 'night' : 'hello';
  return {
    viewer: viewer.id, place: viewer.place, serial, first: Boolean(first), sight, all,
    t: 0, rng: seed >>> 0,
    odds: { wrongs: 0, rights: 0, last: false, fixed: firstEver ? [...FIRST_LOOK] : null },
    aim: null, aimSince: 0, claim: null, named: [], learned: [], misses: [],
    kept: 0, caught: 0, missed: 0, falseFlags: 0, score: 0,
    line: LINES[hello], short: SHORT[hello], tone: 'info', lineAt: 0, holdUntil: 0, lastFlagAt: -REPEAT_TICKS, idleSince: 0, panned: false,
    done: null,
  };
}

const ticksLeft = (look) => Math.max(0, LOOK_TICKS - look.t);
/** Seconds left in the look (whole, rounded up). */
export const secondsLeft = (look) => Math.ceil(ticksLeft(look) / TICKS_PER_S);
/** Of the open name's 5 s, the part left (1 just named, 0 over), or 0 when none is open. */
export const flagLeft = (look) => (look.claim ? Math.max(0, 1 - (look.t - look.claim.at) / FLAG_TICKS) : 0);

function say(look, line, tone, short) { look.line = line; look.short = short; look.tone = tone; look.lineAt = look.t; }
function score(look, points) { look.score = Math.max(0, look.score + points); }
function learn(look, id) { if (!look.learned.includes(id)) look.learned.push(id); }

/** The open name's 5 s are over: it stands. A right one is learned; a wrong one is a miss. */
function stand(look, out) {
  const c = look.claim;
  look.claim = null;
  look.idleSince = look.t;
  if (c.wrong) {
    look.missed++; score(look, POINTS.missed);
    look.misses.push({ said: c.said, id: c.id, name: c.name });
    out.push({ type: 'missed', id: c.id, said: c.said, name: c.name });
  } else {
    look.kept++; score(look, POINTS.kept); learn(look, c.id);
    out.push({ type: 'kept', id: c.id, name: c.name });
  }
}

/** An ended look pays when the player stayed, and heard NAMED_TO_PAY names or caught a wrong one. */
const pays = (look) => look.done !== 'left' && (look.named.length >= NAMED_TO_PAY || look.caught > 0);

function end(look, reason, out) {
  if (look.claim) stand(look, out);
  look.done = reason;
  const paid = pays(look);
  const key = reason === 'left' ? 'left' : !paid ? (look.named.length ? 'few' : 'unpaid') : reason === 'all' ? 'all' : 'time';
  say(look, LINES[key], 'end', SHORT[key]);
  out.push({ type: 'end', reason, paid });
}

/**
 * The look goes on by `ticks` (sim ticks, 60 a second) with the middle of the view at `bearing` (radians, compass;
 * null: not known). Returns what happened: [{ type: 'claim' | 'kept' | 'missed' | 'pan' | 'end', ... }].
 */
export function stepLook(look, ticks, bearing) {
  const out = [];
  if (look.done) return out;
  look.t += Math.max(0, ticks | 0);
  if (look.claim && look.t - look.claim.at >= FLAG_TICKS) stand(look, out);
  if (look.t >= LOOK_TICKS) { end(look, 'time', out); return out; }
  const aim = aimAt(look.sight, bearing);
  const aimId = aim?.id ?? null;
  if (aimId !== look.aim) { look.aim = aimId; look.aimSince = look.t; }
  if (!look.claim && aim && !look.named.includes(aim.id) && look.t - look.aimSince >= DWELL_TICKS && look.t >= look.holdUntil) {
    const wrong = wrongNext(look.odds, look);
    const said = wrong ? wrongName(aim, look.all, look) : { name: aim.name, as: null };
    look.claim = { id: aim.id, name: aim.name, said: said.name, as: said.as, wrong, at: look.t };
    look.named.push(aim.id);
    look.panned = false;
    say(look, fill(pick(look, claimsFor(said.name)), said.name), 'claim', cap(said.name) + '.');
    out.push({ type: 'claim', id: aim.id, said: said.name, wrong });
  }
  if (!look.claim && look.named.length >= look.sight.length && look.t >= look.holdUntil) { end(look, 'all', out); return out; }
  if (!look.claim && !look.panned && look.t - look.idleSince >= IDLE_TICKS && look.t - look.lineAt >= IDLE_TICKS) {
    look.panned = true;
    say(look, LINES.pan, 'info', SHORT.pan);
    out.push({ type: 'pan' });
  }
  return out;
}

/**
 * The player flags the name just said. Returns [{ type: 'caught' | 'falseFlag' | 'nothing', ... }] (empty for a
 * repeat of the last press or after the end).
 */
export function flagLook(look) {
  if (look.done || look.t - look.lastFlagAt < REPEAT_TICKS) return [];
  const c = look.claim;
  if (!c) {
    if (look.line === LINES.nothing) return [];
    say(look, LINES.nothing, 'info', SHORT.nothing);
    return [{ type: 'nothing' }];
  }
  look.claim = null;
  look.lastFlagAt = look.t;
  look.holdUntil = look.t + HOLD_TICKS;
  look.idleSince = look.t;
  learn(look, c.id);
  if (c.wrong) {
    look.caught++; score(look, POINTS.caught);
    say(look, fill(LINES.caught, c.name), 'right', fill(SHORT.caught, c.name));
    return [{ type: 'caught', id: c.id, said: c.said, name: c.name }];
  }
  look.falseFlags++; score(look, POINTS.falseFlag);
  say(look, LINES.falseFlag, 'wrong', SHORT.falseFlag);
  return [{ type: 'falseFlag', id: c.id, name: c.name }];
}

/** The player walked away from the viewer: the look ends, unpaid. */
export function leaveLook(look) {
  const out = [];
  if (!look.done) end(look, 'left', out);
  return out;
}

/** The pay for a look's score (cents): $3 and up, more for the first paid look at a viewer, at most $12. */
export const payOf = (points, first) => Math.min(PAY.most, PAY.base + PAY.point * Math.max(0, points) + (first ? PAY.first : 0));
/** The XP for a look's score: 30 to 200. */
export const xpOf = (points, first) => Math.max(XP_RULE.least, Math.min(XP_RULE.most, XP_RULE.base + XP_RULE.point * Math.max(0, points) + (first ? XP_RULE.first : 0)));
/** A look's wallet lines: the pay, and the quarter (taken at the start). */
export const lineId = (viewerId, serial) => 'viewer:' + viewerId + '-' + serial;
export const coinId = (viewerId, serial) => lineId(viewerId, serial) + '-coin';

/**
 * What an ended look comes to: { id, viewer, place, reason, paid, named, kept, caught, missed, falseFlags, score,
 * learned, misses, first, cents, xp }. A look that has not ended comes to null.
 */
export function lookResult(look) {
  if (!look.done) return null;
  const paid = pays(look);
  return {
    id: lineId(look.viewer, look.serial), viewer: look.viewer, place: look.place, reason: look.done, paid,
    named: look.named.length, kept: look.kept, caught: look.caught, missed: look.missed, falseFlags: look.falseFlags, score: look.score,
    learned: [...look.learned], misses: look.misses.map((m) => ({ ...m })), first: paid && look.first,
    cents: paid ? payOf(look.score, look.first) : 0, xp: paid ? xpOf(look.score, look.first) : 0,
  };
}

/** The line for the end note: what was caught and missed, and one miss told right. */
export function endLine(result) {
  if (!result.paid) return result.reason === 'left' ? 'The viewer kept your quarter.' : 'Fewer than ' + NAMED_TO_PAY + ' names heard and none caught: no pay.';
  const parts = [result.caught + ' caught', result.missed + ' missed'];
  if (result.falseFlags) parts.push(result.falseFlags + ' wrong flag' + (result.falseFlags > 1 ? 's' : ''));
  const miss = result.misses[0];
  return parts.join(' · ') + (miss ? '. Missed: \u201c' + miss.said + '\u201d was ' + miss.name + '.' : '.');
}
