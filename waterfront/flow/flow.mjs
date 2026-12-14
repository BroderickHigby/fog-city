// Flow, the whole rule: the detector (moves.mjs) and the chain (chain.mjs) under what the game is doing.
// Pure: one call per drawn frame, sim ticks in, happenings out. index.js pays, tells and draws them.
//
//   - Live only in free roam (`roam`). When free roam ends (a rider gets in, a race or a run starts, the
//     player steps out) a live chain is banked.
//   - The clock runs out or the car stands: banked. So pulling over is the way to bank by hand.
//   - A hard hit: the chain is lost. So is a car that was put somewhere else (the reset key, the water).
//   - A person touched: the chain is lost and flow is off for FLOW.off ticks. People are never a target.
//   - Off the street (where people walk) nothing counts: the caller says where the car is (street.mjs).
//   - A pause (the menu) holds everything. A trip taken from the menu banks the chain: it was no crash.
import { createDetector, detect, resetDetector } from './moves.mjs';
import { addMove, createChain, resetChain, settle, tickChain } from './chain.mjs';

export const FLOW = Object.freeze({
  /** A person was touched: no flow for this many ticks (20 s). */
  off: 1200,
});

const HAPPENINGS = 16;

export function createFlow() {
  return {
    detector: createDetector(), chain: createChain(),
    roam: false, paused: false, off: 0,
    out: [], used: 0,
    pool: Array.from({ length: HAPPENINGS }, () => ({ kind: '', why: '', type: '', tier: 0, label: '', gain: 0, stepped: false, started: false, points: 0, moves: 0, multiplier: 1, result: null })),
  };
}

function take(flow, kind, why = '') {
  // (more than the pool in one frame cannot happen: the detector hands out 12 events at most)
  const h = flow.pool[Math.min(flow.used++, HAPPENINGS - 1)];
  h.kind = kind; h.why = why; h.result = null;
  flow.out.push(h);
  return h;
}

function end(flow, kind, why) {
  const c = flow.chain;
  const h = take(flow, kind, why);
  h.points = c.points; h.moves = c.moves; h.multiplier = c.multiplier;
  if (kind === 'bank') h.result = settle(c);
  resetChain(c);
}

/**
 * One frame. car: the sim's car; bodies[0 .. count): the traffic near it (moves.mjs detect); ticks: sim ticks
 * since the last call; roam: state.roam; paused: a menu holds the game; street: the car is on the street.
 * Returns this frame's happenings (the same array and objects every call, so read them now):
 *   { kind: 'move', type, tier, label, gain, stepped (the multiplier rose), started (the chain began) }
 *   { kind: 'bank', why: 'clock' | 'stop' | 'roam' | 'travel', result: { points, cents, moves, chain, top, counts } }
 *   { kind: 'bust', why: 'crash' | 'bump' | 'reset', points, moves, multiplier }   (what was lost)
 *   { kind: 'off' }                                                               (a person was touched: flow is off)
 *   { kind: 'street' }            (a move in progress left the street and counts no further; the chain lives on)
 */
export function stepFlow(flow, car, bodies, count, ticks, roam, paused = false, street = true) {
  const out = flow.out;
  out.length = 0; flow.used = 0;
  if (paused) { flow.paused = true; return out; }
  const chain = flow.chain, detector = flow.detector;
  if (!roam || !car) {
    if (chain.live) end(flow, 'bank', 'roam');
    flow.roam = false; flow.paused = false;
    if (flow.off > 0) flow.off = Math.max(0, flow.off - ticks);
    return out;
  }
  // (free roam begins: nothing from before it counts)
  if (!flow.roam) { flow.roam = true; resetDetector(detector); }
  if (flow.off > 0) {
    flow.off = Math.max(0, flow.off - ticks);
    if (flow.off === 0) resetDetector(detector);
  }
  const events = detect(detector, car, bodies, count, ticks, street);
  let moved = false;
  for (let i = 0; i < events.length; i++) {
    const e = events[i];
    if (e.type === 'reset') {
      if (chain.live) { if (flow.paused) end(flow, 'bank', 'travel'); else end(flow, 'bust', 'reset'); }
    } else if (e.type === 'crash') {
      if (chain.live) end(flow, 'bust', 'crash');
    } else if (e.type === 'bump') {
      if (chain.live) end(flow, 'bust', 'bump');
      if (flow.off <= 0) take(flow, 'off');
      flow.off = FLOW.off;
    } else if (e.type === 'stop') {
      if (chain.live) end(flow, 'bank', 'stop');
    } else if (e.type === 'offstreet') {
      if (chain.live && flow.off <= 0) take(flow, 'street');
    } else if (e.type !== 'scrape' && flow.off <= 0) {
      const started = !chain.live;
      const gain = addMove(chain, e.type, e.tier);
      if (gain > 0) {
        moved = true;
        const h = take(flow, 'move');
        h.type = chain.lastType; h.tier = chain.lastTier; h.label = chain.last; h.gain = gain; h.stepped = chain.stepped; h.started = started;
        h.points = chain.points; h.moves = chain.moves; h.multiplier = chain.multiplier;
      }
    }
  }
  // (a move in this frame has just filled the clock: it runs from the next one)
  if (chain.live && !moved && tickChain(chain, ticks, detector.held)) end(flow, 'bank', 'clock');
  flow.paused = false;
  return out;
}
