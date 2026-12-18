// The stunt layer's wreck debris (trailer only, &stunt=1; stunt test 1 verdict, wreck items 1 and 2). Pure: no three.js.
// Small irregular pieces, about three times as many as the v1 debris: glass (many small bright bits), black trim, grey
// plastic, his pink paint, lamp lens, one door mirror off each side and one hubcap. No bumper: the drawn car keeps its own.
// Final takes (wreck test 2 verdict notes 1 to 3): the paint chips and the mirrors in his pink (race DAX_PAINT, not a
// dark red), the mirrors with their glass; lamp lens bits small (2 to 4 cm), dark, `LENS_MOST` at most; the hubcap a
// silver-painted plastic (as a metal it mirrored the sunset sky: a copper ball).
// Each piece flies, tumbles, lands, hops once, skids and settles flat (closed form in shot time: the same t, the same place).
import { seeded } from '../wreck.mjs';

const G = 9.81;
/** His paint (race/index.js DAX_PAINT '#d4127a'): the paint chips and the mirror housings. */
export const DAX_PINK = 0xd4127a;
/** Lamp lens bits in a whole wreck: at most this many (the rest of the throw's lens picks are glass). */
export const LENS_MOST = 8;

/** The kinds: size [lo, hi] m (the piece's longest side), flatness (height over length), look. */
export const DEBRIS_KINDS = Object.freeze([
  { name: 'glass', size: [0.015, 0.045], flat: 0.25, color: 0xdcebf5, rough: 0.04, metal: 0.6, glass: true },
  { name: 'trim', size: [0.05, 0.12], flat: 0.3, color: 0x111316, rough: 0.6, metal: 0.05 },
  { name: 'plastic', size: [0.05, 0.12], flat: 0.35, color: 0x4b4f55, rough: 0.55, metal: 0.0 },
  { name: 'paint', size: [0.05, 0.12], flat: 0.12, color: DAX_PINK, rough: 0.34, metal: 0.16, clearcoat: 0.6, lift: 0.22 },
  { name: 'lens', size: [0.02, 0.04], flat: 0.3, color: 0x5a1410, rough: 0.3, metal: 0.0 },
  { name: 'mirror', size: [0.16, 0.16], flat: 0.6, color: DAX_PINK, rough: 0.32, metal: 0.16, clearcoat: 0.6, lift: 0.22, mirror: true },
  { name: 'hubcap', size: [0.3, 0.3], flat: 0.12, color: 0x75797e, rough: 0.55, metal: 0.3, env: 0.2, disc: true },
]);
export const KIND = Object.freeze(Object.fromEntries(DEBRIS_KINDS.map((k, i) => [k.name, i])));
/** Share of each small kind in a throw (the rest of a throw's pieces). */
const MIX = [['glass', 0.4], ['trim', 0.2], ['plastic', 0.15], ['paint', 0.2], ['lens', 0.05]];

/**
 * sim: simulateWreck(); place(a, c) -> { x, y (the road), z, heading }. Returns { pieces, mirrorsAt: [left t, right t] }.
 * A piece: { kind, t0, p0, road, v, spin, mu, s (its size), h (its half height), seedRot }.
 */
export function debrisPlan(sim, place, seed = 2812) {
  const rand = seeded(seed ^ 0xdeb5);
  const pieces = [];
  const dirOf = (a) => { const p = place(a, 0); return [Math.sin(p.heading), -Math.cos(p.heading), Math.cos(p.heading), Math.sin(p.heading)]; };
  let lenses = 0;
  // (a lens pick past LENS_MOST is a glass bit: the same draws from the seed, so the other pieces are as before)
  const pick = () => { let r = rand(); for (const [n, w] of MIX) { if ((r -= w) <= 0) return n === 'lens' && ++lenses > LENS_MOST ? KIND.glass : KIND[n]; } return KIND.glass; };
  const add = (e, kind, power, spread = 2) => {
    const [fx, fz, rx, rz] = dirOf(e.a), K = DEBRIS_KINDS[kind];
    const along = (e.speed ?? 10) * (0.25 + 0.55 * rand()) * power, side = (rand() - 0.5) * 7 * power, up = 0.8 + rand() * 4 * power;
    const da = (rand() - 0.5) * spread, dc = (rand() - 0.5) * spread;
    const p = place(e.a + da, e.c + dc);
    const s = K.size[0] + (K.size[1] - K.size[0]) * rand();
    pieces.push({ kind, t0: e.t + rand() * 0.03, p0: [p.x, p.y + 0.3 + rand() * 0.6, p.z], road: p.y, v: [fx * along + rx * side, up, fz * along + rz * side],
      spin: [(rand() - 0.5) * 40, (rand() - 0.5) * 40, (rand() - 0.5) * 40], mu: 0.4 + rand() * 0.35, s, h: s * K.flat / 2, seedRot: rand() * Math.PI * 2 });
  };
  // the v1 numbers of pieces a throw (clip 6, trip 8, a hit 4 + 2 per m/s), three times
  for (const e of sim.events) {
    const n = e.kind === 'clip' ? 6 : e.kind === 'trip' ? 8 : e.kind === 'hit' ? Math.round(4 + e.speed * 2) : 0;
    const power = e.kind === 'trip' ? 1 : e.kind === 'clip' ? 0.8 : 0.7;
    for (let k = 0; k < n * 3; k++) add(e, pick(), power);
  }
  // the windscreen: a shower of glass bits at the first hard hit on a side or the roof (wreck-stunt.js glassGoesAt)
  const hits = sim.events.filter((e) => e.kind === 'hit');
  const glassHit = hits.find((e) => e.face !== 'wheels');
  if (glassHit) for (let k = 0; k < 90; k++) add(glassHit, KIND.glass, 0.55, 1.4);
  // one door mirror off each side and one hubcap, at the first hits after the trip
  const after = hits.filter((e) => e.t > (sim.tripAt ?? 0) + 0.2);
  const mirrorsAt = [after[0]?.t ?? null, after[2]?.t ?? null];
  if (after[0]) add(after[0], KIND.mirror, 1.1, 1);
  if (after[2]) add(after[2], KIND.mirror, 0.9, 1);
  if (after[1]) add(after[1], KIND.hubcap, 1, 1);
  return { pieces, mirrorsAt };
}

/**
 * A piece at shot time t: { x, y, z, rot: [x, y, z], k } (k: 1 once it has landed). It flies and tumbles, lands, hops
 * once (a third of the speed it landed with), skids to rest and lies flat, turned only about the up axis.
 */
export function debrisAt(p, t) {
  const dt = t - p.t0;
  const lift = Math.max(0, p.p0[1] - p.road);
  const tLand = (p.v[1] + Math.sqrt(p.v[1] * p.v[1] + 2 * G * lift)) / G;
  if (dt <= tLand) {
    return { x: p.p0[0] + p.v[0] * dt, y: p.p0[1] + p.v[1] * dt - G * dt * dt / 2, z: p.p0[2] + p.v[2] * dt, rot: p.spin.map((w, i) => p.seedRot * (i + 1) + w * dt), k: 0 };
  }
  const hv = Math.hypot(p.v[0], p.v[2]) || 1, nx = p.v[0] / hv, nz = p.v[2] / hv;
  const lx = p.p0[0] + p.v[0] * tLand, lz = p.p0[2] + p.v[2] * tLand, rest = p.road + p.h + 0.005;
  // the hop
  const vImpact = G * tLand - p.v[1], hopV = Math.min(2.2, 0.3 * vImpact), hopT = (2 * hopV) / G, hopH = hv * 0.5;
  const u = dt - tLand;
  const flat = p.spin.map((w, i) => (i === 1 ? p.seedRot + w * (tLand + hopT) * 0.4 : Math.round((p.seedRot * (i + 1) + w * tLand) / Math.PI) * Math.PI));
  if (u <= hopT) {
    const k = u / hopT;
    const rot = p.spin.map((w, i) => {
      const at = p.seedRot * (i + 1) + w * tLand + w * 0.35 * u; // (the hop keeps a little of the tumble, then lies flat)
      return at + (flat[i] - at) * k * k;
    });
    return { x: lx + nx * hopH * u, y: rest + hopV * u - G * u * u / 2, z: lz + nz * hopH * u, rot, k: 1 };
  }
  const vs = hopH * 0.8, stop = vs / (p.mu * G), w = Math.min(u - hopT, stop);
  const d = hopH * hopT + vs * w - p.mu * G * w * w / 2;
  return { x: lx + nx * d, y: rest, z: lz + nz * d, rot: flat, k: 1 };
}
