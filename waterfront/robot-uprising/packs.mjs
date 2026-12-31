// Battery packs for the ray gun: they float over the streets round the player while a fight is on. Walk or drive through one
// and the gun is full. Pure and seeded: no three.js, DOM, clock or Math.random.
import { carGap } from './uprising.mjs';
import { random } from './waves.mjs';

export const PACK = Object.freeze({
  many: 4, apart: 14,           // how many float at once, and the least room between two (m)
  far: 80, lose: 91,            // m from the player: the farthest one is put, and where one is given up: beyond 300 feet it helps nobody, and another one takes its place
  help: 40,                     // with an empty gun one is this near
  again: 4,                     // s until another one takes the place of one that was taken
  foot: 1.25, car: .9,          // how near counts as through it (m; to the car's body)
  up: 1.05,                     // its middle over the ground
});
export const createPacks = (seed = 1) => ({ list: [], wait: 0, serial: 0, rng: seed | 0, events: [] });
/** One tick. ctx: {player {x, y, z}, car or null, fight, empty (the gun), spot(random) -> {x, y, z} on a street near the player, or null}. events: {type: 'taken', pack}. */
export function stepPacks(p, dt, ctx) {
  const { player, car } = ctx, d = (k) => Math.hypot(k.x - player.x, k.z - player.z);
  if (!ctx.fight) { p.list.length = 0; p.wait = 0; return; }
  for (let i = p.list.length - 1; i >= 0; i--) {
    const k = p.list[i]; k.t += dt;
    if (d(k) > PACK.lose) { p.list.splice(i, 1); continue; }
    if (Math.abs(k.y - player.y) < 2.5 && (car ? carGap(car, k.x, k.z) < PACK.car : d(k) < PACK.foot)) { p.list.splice(i, 1); p.wait = PACK.again; p.events.push({ type: 'taken', pack: k }); }
  }
  p.wait = Math.max(0, p.wait - dt);
  const help = ctx.empty && !p.list.some((k) => d(k) < PACK.help);
  if (!help && (p.wait > 0 || p.list.length >= PACK.many) && p.list.length >= PACK.many - 1) return;
  // (a few tries a tick)
  let best = null;
  for (let i = 0; i < 4; i++) {
    const s = ctx.spot(() => random(p)); if (!s) continue;
    const m = d(s); if (m > PACK.far || m < 6 || p.list.some((k) => Math.hypot(k.x - s.x, k.z - s.z) <= PACK.apart)) continue;
    if (!best || m < d(best)) best = s;
    if (!help) break;
  }
  if (!best || (help && p.list.length >= PACK.many && d(best) > PACK.help)) return;
  if (p.list.length >= PACK.many) p.list.splice(p.list.reduce((far, k, i) => (d(k) > d(p.list[far]) ? i : far), 0), 1);
  p.list.push({ id: p.serial++, x: best.x, y: best.y, z: best.z, t: 0 });
}
