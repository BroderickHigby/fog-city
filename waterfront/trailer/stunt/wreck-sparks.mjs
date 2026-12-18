// The stunt layer's wreck sparks (trailer only, &stunt=1; wreck test 2 verdict note 5). Pure: no three.js.
// The landing tunes' look (stunt-fx.js STUNT_FX.sparks, drawn by its camera-facing ribbons): short bright streaks off the
// contact point, thrown back and up (in the world they keep a little of the car's speed, so they trail behind it), a
// narrow fan, white-yellow cooling to orange, gone in 0.2 to 0.4 s. Off the kerb at the clip, the trip, each hard hit and
// while a face of the body slides on the road. The v1 wreck (wreck-fx.js, no `parts`) keeps its own 1 px lines.
import { seeded } from '../wreck.mjs';
import { STUNT_FX } from './stunt-fx.js';

/** How many a beat: the clip, the trip, a hit (by its speed), a slide step (by its scrape, every `every` s). */
export const WRECK_SPARKS = Object.freeze({ clip: 45, trip: 30, hitPer: 12, every: 0.05, slidePer: 7 });

/**
 * sim: simulateWreck(); place(a, c) -> { x, y (the road), z, heading }. Returns stunt-fx spark records
 * [{ t0, p: [x, y, z], v: [vx, vy, vz], life }], sorted by t0; the same every take (seeded).
 */
export function wreckSparks(sim, place, seed = 2812) {
  const rand = seeded(seed ^ 0x5a7c), S = STUNT_FX.sparks, out = [];
  const speedAt = (t) => { let best = sim.frames[0]; for (const f of sim.frames) { if (f.t > t) break; best = f; } return best?.v ?? 10; };
  const emit = (t, a, c, n, spreadA = 1.2, spreadC = 1) => {
    const v = speedAt(t);
    for (let k = 0; k < Math.min(S.most, n); k++) {
      const p = place(a + (rand() - 0.5) * spreadA, c + (rand() - 0.5) * spreadC);
      const fx = Math.sin(p.heading), fz = -Math.cos(p.heading), rx = Math.cos(p.heading), rz = Math.sin(p.heading);
      const along = v * (1 - (S.back[0] + rand() * (S.back[1] - S.back[0]))), side = (rand() - 0.5) * S.side, up = S.up[0] + rand() * (S.up[1] - S.up[0]);
      out.push({ t0: t + rand() * 0.04, p: [p.x, p.y + 0.06, p.z], v: [fx * along + rx * side, up, fz * along + rz * side], life: S.life[0] + rand() * (S.life[1] - S.life[0]) });
    }
  };
  const W = WRECK_SPARKS;
  for (const e of sim.events) {
    if (e.kind === 'clip') emit(e.t, e.a + 1.5, e.c + 0.4, W.clip, 1.6, 0.8);
    if (e.kind === 'trip') emit(e.t, e.a, e.c, W.trip);
    if (e.kind === 'hit') emit(e.t, e.a, e.c, Math.round(W.hitPer * Math.max(1, e.speed)), 1.6, 1.4);
  }
  let last = -1;
  for (const f of sim.frames) {
    if (f.phase !== 'roll' || !(f.scrape > 0.3) || f.t - last < W.every) continue;
    last = f.t;
    emit(f.t, f.a, f.c, Math.round(f.scrape * W.slidePer), 1.6, 1.2);
  }
  return out.sort((x, y) => x.t0 - y.t0);
}
