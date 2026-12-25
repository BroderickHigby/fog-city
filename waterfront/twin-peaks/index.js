// Twin Peaks close to: a wild hill (wild-hill/index.js) with the radio mast at the lookout. The scrub mounds and the
// ground's colors are golden-gate-set's. `?twinPeaks=0` turns it off.
import data from './hill.json' with { type: 'json' };
import * as rules from './plan.mjs';
import { maskReader } from './mask.mjs';
import { RADIO_HOUSE, RADIO_ROOF_M } from './site.mjs';
import { createWildHill, trailSteps as steps } from '../wild-hill/index.js';
import { readPicture } from '../wild-hill/picture.js';
import { rgb } from '../alamo-square/mesher.js';
import { PAT } from '../alamo-square/materials.js';
import { COL } from '../alamo-square/park-kit.js';

export { bankGeometry, clumpGeometry, rockGeometry, trailGeometry } from '../wild-hill/index.js';
export const trailSteps = (ground) => steps(rules.TRAILS, ground);

/** The radio house at the lookout, its fence of panels and an 80-foot lattice mast with drum aerials. */
function radioStation(m, ring, ground) {
  const n = ring.length, cx = ring.reduce((s, p) => s + p[0], 0) / n, cz = ring.reduce((s, p) => s + p[1], 0) / n;
  const low = Math.min(...ring.map((p) => ground(...p))) - 0.6, top = Math.max(...ring.map((p) => ground(...p))) + RADIO_ROOF_M - 0.6;
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % n], out = [b[1] - a[1], 0, a[0] - b[0]], mid = [(a[0] + b[0]) / 2 - cx, (a[1] + b[1]) / 2 - cz], s = out[0] * mid[0] + out[2] * mid[1] < 0 ? -1 : 1;
    const dir = out.map((v) => v * s);
    m.paint.quadFacing([a[0], low, a[1]], [b[0], low, b[1]], [b[0], top, b[1]], [a[0], top, a[1]], COL.stucco, dir, PAT.stone);
    m.paint.quadFacing([a[0], top - 0.25, a[1]], [b[0], top - 0.25, b[1]], [b[0], top + 0.05, b[1]], [a[0], top + 0.05, a[1]].map((v) => v), COL.roofEdge, dir);
    m.paint.tri([a[0], top, a[1]], [b[0], top, b[1]], [cx, top, cz], COL.roofEdge); m.paint.tri([b[0], top, b[1]], [a[0], top, a[1]], [cx, top, cz], COL.roofEdge);
    if (Math.hypot(b[0] - a[0], b[1] - a[1]) > 6) {
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]), u = [(b[0] - a[0]) / l, (b[1] - a[1]) / l], o = [dir[0] / l * 0.05, dir[2] / l * 0.05], y = Math.max(ground(...a), ground(...b));
      const p = (d, h) => [a[0] + u[0] * d + o[0], y + h, a[1] + u[1] * d + o[1]];
      m.paint.quadFacing(p(l / 2 - 0.55, 0), p(l / 2 + 0.55, 0), p(l / 2 + 0.55, 2.1), p(l / 2 - 0.55, 2.1), COL.door, dir);
    }
  });
  const H = 25, red = rgb('#b5432e'), white = rgb('#dedbd2'), leg = (k, y) => { const w = 0.85 - 0.6 * y / H; return [cx + [w, w, -w, -w][k], top + y, cz + [w, -w, -w, w][k]]; };
  const bar = (a, b, r, col) => {
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l = Math.hypot(...d), u = Math.abs(d[1]) > l * 0.7 ? [1, 0, 0] : [0, 1, 0];
    const s = [d[1] * u[2] - d[2] * u[1], d[2] * u[0] - d[0] * u[2], d[0] * u[1] - d[1] * u[0]], sl = Math.hypot(...s), v = s.map((c) => c / sl), w = [d[1] * v[2] - d[2] * v[1], d[2] * v[0] - d[0] * v[2], d[0] * v[1] - d[1] * v[0]].map((c) => c / l);
    for (let i = 0; i < 4; i++) {
      const c = [[1, 1], [-1, 1], [-1, -1], [1, -1]], P = (p, [e, f]) => p.map((q, j) => q + (v[j] * e + w[j] * f) * r), e = c[i], f = c[(i + 1) % 4];
      m.metal.quadFacing(P(a, e), P(b, e), P(b, f), P(a, f), col, [0, 1, 2].map((j) => v[j] * (e[0] + f[0]) + w[j] * (e[1] + f[1])));
    }
  };
  for (let y = 0; y < H; y += 2.5) {
    const col = Math.floor(y / 5) % 2 ? white : red;
    for (let k = 0; k < 4; k++) {
      const j = (k + 1) % 4;
      bar(leg(k, y), leg(k, y + 2.5), 0.05, col); bar(leg(k, y), leg(j, y), 0.03, col);
      bar(y / 2.5 % 2 ? leg(k, y) : leg(j, y), y / 2.5 % 2 ? leg(j, y + 2.5) : leg(k, y + 2.5), 0.025, col);
    }
  }
  for (const [y, a] of [[9, 0.6], [13, 2.4], [16.5, 4.4], [20, 1.5]]) {
    const x = cx + Math.cos(a) * 1.1, z = cz + Math.sin(a) * 1.1;
    m.metal.lathe(x, z, [[0, top + y - 0.7], [0.42, top + y - 0.7], [0.5, top + y], [0.42, top + y + 0.7], [0, top + y + 0.7]], white, 10);
    bar([cx, top + y, cz], [x, top + y, z], 0.05, COL.iron);
  }
  for (const k of [0, 2]) bar(leg(k, H), [leg(k, H)[0], top + H + 4, leg(k, H)[2]], 0.03, white);
}

export function createTwinPeaks(scene, ground, { radioRing, ...options } = {}) {
  return createWildHill(scene, ground, {
    name: 'Twin Peaks', id: 'twin-peaks', off: 'twinPeaks', outline: rules.OUTLINE, bounds: rules.BOUNDS, trails: rules.TRAILS, rocks: data.rocks, banks: data.banks, rules,
    mask: () => readPicture(new URL('../golden-gate-set/sutro-ground.png', import.meta.url).href).then((image) => maskReader(image.data, image.width)),
    bushes: () => import('../golden-gate-set/sutro-forest-data.mjs').then((forest) => forest.default.scrub),
    *extra(m) { const ring = radioRing?.(); if (ring) radioStation(m, ring, ground); },
  }, options);
}
export { RADIO_HOUSE };
