// Race Dax M5: when Dax speaks (race plan 2.8, the taunt system). A pure queue over sim ticks:
//  - at least `gap` s between two lines (any line, also the race reducer's own); a priority 3 line
//    (a result, a chase outcome) may cut in after `cutGap` s;
//  - each trigger has its cooldown (dax-lines.mjs) and a seeded shuffle bag: no line twice until its
//    bag is empty, and no line twice in one race;
//  - a request older than `stale` s is dropped (the moment has passed).
// No Math.random, no clock, no DOM.
import { DAX_LINES } from './dax-lines.mjs';

export const VOICE = Object.freeze({ gap: 6, cutGap: 1.2, stale: 2, hz: 60 });

export function createVoice(seed = 1) {
  return { seed: seed >>> 0, lastAt: -Infinity, lastTrigger: null, at: {}, bags: {}, used: [], heard: 0 };
}
/** A new race: lines may come again (the bags keep their places). */
export function newRace(v) { return { ...v, used: [] }; }
/** A line went out by another way (the race reducer's caption): it counts for the gap. */
export function heard(v, tick) { return { ...v, lastAt: tick, heard: v.heard + 1 }; }

function shuffled(n, seed) {
  const order = Array.from({ length: n }, (_, i) => i);
  let a = seed >>> 0;
  for (let i = n - 1; i > 0; i--) {
    a = (Math.imul(a ^ (a >>> 15), 2246822507) + 0x6d2b79f5) >>> 0;
    const j = a % (i + 1);
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order;
}
const hash = (s) => { let h = 2166136261; for (const ch of s) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return h >>> 0; };

/**
 * Does a line fit what happened? `cab`: the player drives a cab (his own supercar is none); `hit`: 'car' when he ran into a
 * car, so no line about a wall, a lamp post or a curb.
 */
export function lineFits(text, { cab = true, hit = null } = {}) {
  if (!cab && /\b(cab|cabbie|taxi)\b/i.test(text)) return false;
  return hit !== 'car' || !/\b(wall|lamp|pole|curb)\b/i.test(text);
}

/**
 * Ask for a line of `trigger` at `tick` (asked at `askedAt`, default now). Returns { voice, line }:
 * line is { trigger, id, text, priority } or null when the rules hold it back. `scene`: lineFits().
 */
export function request(v, trigger, tick, askedAt = tick, scene = undefined) {
  const def = DAX_LINES[trigger];
  if (!def) return { voice: v, line: null };
  const H = VOICE.hz;
  if (tick - askedAt > VOICE.stale * H) return { voice: v, line: null };
  const since = tick - v.lastAt;
  if (since < (def.priority >= 3 ? VOICE.cutGap : VOICE.gap) * H) return { voice: v, line: null };
  if (tick - (v.at[trigger] ?? -Infinity) < def.cooldown * H) return { voice: v, line: null };
  let bag = v.bags[trigger];
  if (!bag || bag.i >= bag.order.length) bag = { order: shuffled(def.lines.length, v.seed ^ hash(trigger) ^ (bag ? bag.round + 1 : 0)), i: 0, round: bag ? bag.round + 1 : 0 };
  // (none twice in one race: skip a used one; a bag of used lines says nothing)
  for (let k = bag.i; k < bag.order.length; k++) {
    const idx = bag.order[k], id = trigger + '-' + idx;
    if (v.used.includes(id) || !lineFits(def.lines[idx], scene)) continue;
    const order = bag.order.slice();
    [order[bag.i], order[k]] = [order[k], order[bag.i]];
    const voice = { ...v, lastAt: tick, lastTrigger: trigger, at: { ...v.at, [trigger]: tick }, bags: { ...v.bags, [trigger]: { ...bag, order, i: bag.i + 1 } }, used: [...v.used, id] };
    return { voice, line: { trigger, id, text: def.lines[idx], priority: def.priority } };
  }
  return { voice: { ...v, bags: { ...v.bags, [trigger]: bag } }, line: null };
}
