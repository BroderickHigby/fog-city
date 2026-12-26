// Live multiplayer, tag: what one driver needs to know now. Pure: the room's view of the game (server/multiplayer/tag.mjs)
// and the cars' places come in; who to chase or flee, how far and which way come out.

const TURN = Math.PI * 2;
/** Which way `to` lies from a car ({ x, z, heading }), radians clockwise from straight ahead, in (-PI, PI]. */
export function bearing(car, to) {
  const a = Math.atan2(to.x - car.x, -(to.z - car.z)) - car.heading;
  return a - TURN * Math.ceil(a / TURN - 0.5);
}
export const playing = (view, me) => (view.phase === 'wait' || view.phase === 'on') && view.in.some(([slot]) => slot === me);
/** 95_400 -> "1:36": the seconds left, rounded up. */
export const clock = (ms) => { const s = Math.max(0, Math.ceil(ms / 1000)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };

/**
 * me: this player's slot; car: their car; others: [{ slot, name, x, z }] with a known place; now: the room's clock.
 * Returns null when this player is not in a running game, else { it (this player is), left, wait (ms until "it" can
 * tag), free (ms), target: { slot, name, metres, turn } | null }: the nearest to chase, or the one to flee.
 */
export function tagCue({ view, me, car, others, now }) {
  if (view.phase !== 'on' || !playing(view, me) || !car) return null;
  const it = view.it === me, members = new Set(view.in.map(([slot]) => slot));
  let target = null;
  for (const o of others) {
    if (it ? !members.has(o.slot) : o.slot !== view.it) continue;
    const m = Math.hypot(o.x - car.x, o.z - car.z);
    if (!target || m < target.metres) target = { slot: o.slot, name: o.name, metres: m, turn: bearing(car, o) };
  }
  const kept = view.in.find(([slot]) => slot === me)[1];
  return { it, left: view.until - now, wait: Math.max(0, view.from - now), free: kept + (it ? 0 : Math.max(0, Math.min(now, view.until) - view.now)), target };
}
