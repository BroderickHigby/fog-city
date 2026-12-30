// Flow, the chain: style moves in a row raise a multiplier, and the pot they fill is banked as tips or lost.
// Pure: no DOM, no clock; the timer is in sim ticks (60 a second). moves.mjs says what the car did; this
// file says what it is worth.
//
// The rules, as a player meets them:
//   - A move starts a chain or keeps it alive: it puts CHAIN.window ticks back on the clock.
//   - The multiplier rises with the number of moves (x2 from 2, x3 from 5, x4 from 9, x5 from 14: the fare
//     combo's steps and one more). A move adds its points times the multiplier it brings the chain to, so
//     the pot on the HUD is exactly what a bank pays: 100 points are $1.
//   - The same move again in one chain is worth less each time (CHAIN.repeat), so variety pays.
//   - A move that grows (a drift held longer, more air, more speed) pays the difference to its next tier
//     and fills the clock, but is still one move.
//   - While a move is in progress (in the air, in a slide, at 60 mph or more) the clock stands.

export const CHAIN = Object.freeze({
  /** [moves, multiplier], highest first. */
  steps: Object.freeze([[14, 5], [9, 4], [5, 3], [2, 2]]),
  /** Ticks on the clock after a move, by multiplier (index 1 to 5): a longer chain leaves less time. */
  window: Object.freeze([0, 480, 480, 420, 360, 300]),
  /** The share of its points a move is worth the 1st, 2nd, 3rd, 4th and every later time in one chain. */
  repeat: Object.freeze([1, 0.8, 0.65, 0.5, 0.4]),
  /** Tips: cents for a point, and the most one chain pays (the pay scale: a great chain is under $100). */
  cents: 1, cap: 9900,
});

/** The moves: their tiers (label and points; a tier's points include the tiers under it) and how to do one. */
export const MOVES = Object.freeze({
  near: Object.freeze({
    name: 'Near miss', how: 'Pass a moving car within three feet without touching it.',
    tiers: Object.freeze([{ label: 'Near miss', points: 150 }, { label: 'Close shave', points: 250 }]),
  }),
  thread: Object.freeze({
    name: 'Threading', how: 'A near miss on each side at the same moment.',
    tiers: Object.freeze([{ label: 'Threaded the gap', points: 250 }]),
  }),
  // Synergies (issue 852): a near miss in a drift or in the air is worth more than the two moves apart.
  nearDrift: Object.freeze({
    name: 'Drift-by', how: 'A near miss while you are drifting.',
    tiers: Object.freeze([{ label: 'Drift-by', points: 400 }, { label: 'Drift-by shave', points: 600 }]),
  }),
  nearAir: Object.freeze({
    name: 'Fly-by', how: 'A near miss while you are in the air off a crest.',
    tiers: Object.freeze([{ label: 'Fly-by', points: 500 }, { label: 'Fly-by shave', points: 750 }]),
  }),
  drift: Object.freeze({
    name: 'Drift', how: 'Slide round a corner on the handbrake (Drift on a phone) and hold it. Longer pays more.', grows: true,
    tiers: Object.freeze([{ label: 'Drift', points: 100 }, { label: 'Long drift', points: 200 }, { label: 'Monster drift', points: 400 }]),
  }),
  air: Object.freeze({
    name: 'Air', how: 'Take a hill crest at speed. Longer in the air pays more.', grows: true,
    tiers: Object.freeze([{ label: 'Air', points: 100 }, { label: 'Big air', points: 250 }, { label: 'Huge air', points: 500 }]),
  }),
  landing: Object.freeze({
    name: 'Clean landing', how: 'Come down soft and straight after air.',
    tiers: Object.freeze([{ label: 'Clean landing', points: 75 }]),
  }),
  speed: Object.freeze({
    name: 'Speed', how: 'Hold 60 mph, then 80, then 100.', grows: true,
    tiers: Object.freeze([{ label: '60 mph', points: 50 }, { label: '80 mph', points: 150 }, { label: 'Flat out', points: 300 }]),
  }),
});
/** The order the moves are listed in (the panel page, the record). */
export const MOVE_TYPES = Object.freeze(Object.keys(MOVES));

/** The multiplier for a chain of `moves` moves. */
export function multiplier(moves) {
  for (const [n, m] of CHAIN.steps) if (moves >= n) return m;
  return 1;
}
/** The moves the next multiplier needs, or 0 at the top. */
export function nextStep(moves) {
  let next = 0;
  for (const [n] of CHAIN.steps) if (n > moves) next = n;
  return next;
}
/** Tips for a pot of points, in cents. */
export const tipsFor = (points) => Math.min(CHAIN.cap, Math.max(0, Math.round(points * CHAIN.cents)));

const zeros = () => { const o = {}; for (const t of MOVE_TYPES) o[t] = 0; return o; };

export function createChain() {
  return {
    live: false,
    points: 0, moves: 0, multiplier: 1,
    left: 0, window: 0, age: 0,
    counts: zeros(),
    // (the newest move of each type: the tier it has reached and the share it is paid at)
    tier: zeros(), share: zeros(),
    // (the last move, for the HUD: its type, tier, label, what it added, and whether the multiplier rose with it)
    lastType: '', lastTier: 0, last: '', gain: 0, stepped: false,
    // (the best single move, by its points before the multiplier)
    top: '', topPoints: 0,
  };
}

/** Empty the chain in place (after a bank or a bust). */
export function resetChain(c) {
  c.live = false;
  c.points = 0; c.moves = 0; c.multiplier = 1;
  c.left = 0; c.window = 0; c.age = 0;
  for (const t of MOVE_TYPES) { c.counts[t] = 0; c.tier[t] = 0; c.share[t] = 0; }
  c.lastType = ''; c.lastTier = 0; c.last = ''; c.gain = 0; c.stepped = false;
  c.top = ''; c.topPoints = 0;
  return c;
}

/**
 * A move happened: `type` (a key of MOVES) at `tier` (1 or more). Starts the chain if none is alive.
 * Returns the points it added to the pot (0: no such move).
 */
export function addMove(c, type, tier = 1) {
  const move = MOVES[type];
  if (!move) return 0;
  const t = Math.max(1, Math.min(move.tiers.length, Math.round(tier)));
  // (the next tier of the move in progress: the same move, grown)
  const grown = Boolean(move.grows) && c.live && t > 1 && c.tier[type] === t - 1;
  let base = move.tiers[t - 1].points;
  if (grown) base -= move.tiers[t - 2].points;
  else {
    c.share[type] = CHAIN.repeat[Math.min(c.counts[type], CHAIN.repeat.length - 1)];
    c.counts[type] += 1;
    c.moves += 1;
    if (!c.live) { c.live = true; c.age = 0; }
  }
  const before = c.multiplier;
  c.multiplier = multiplier(c.moves);
  const gain = Math.round(base * c.share[type]) * c.multiplier;
  c.points += gain;
  c.tier[type] = t;
  c.window = CHAIN.window[c.multiplier];
  c.left = c.window;
  c.lastType = type; c.lastTier = t; c.last = move.tiers[t - 1].label; c.gain = gain; c.stepped = c.multiplier > before;
  if (move.tiers[t - 1].points > c.topPoints) { c.topPoints = move.tiers[t - 1].points; c.top = move.tiers[t - 1].label; }
  return gain;
}

/** Run the clock by `ticks`; `held` (a move in progress) stops it. True when the time is up. */
export function tickChain(c, ticks, held = false) {
  if (!c.live) return false;
  c.age += ticks;
  if (held) return false;
  c.left -= ticks;
  if (c.left > 0) return false;
  c.left = 0;
  return true;
}

/** What the chain is worth now, as the `flow` event tells it: { points, cents, moves, chain, top, counts }. */
export function settle(c) {
  const counts = {};
  for (const t of MOVE_TYPES) if (c.counts[t] > 0) counts[t] = c.counts[t];
  return { points: c.points, cents: tipsFor(c.points), moves: c.moves, chain: c.multiplier, top: c.top, counts };
}
