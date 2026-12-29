// The Mission's dressing as plain numbers (issue #725): awnings over the taco shops, the taco signs in their
// windows and the papel picado across 24th and Mission streets. Pure and deterministic: the spec checks these
// shapes against the walls, the kerbs and the street, and index.js turns them into three meshes.
import { AWNING, AWNING_STRIPES, PICADO, PICADO_COLORS } from './site.mjs';

const hash = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };
const rgb = (hex) => [((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255];

/** A shop's frame: f out of the shop, r along the wall, w the wall point under the door. */
export function shopFrame(s) {
  const fx = Math.sin(s.heading), fz = -Math.cos(s.heading);
  return { fx, fz, rx: -fz, rz: fx, wx: s.x - fx * 0.3, wz: s.z - fz * 0.3, y: s.y };
}

/**
 * The awning over a shop's door as coloured quads: the sloping cloth in stripes, the valance hanging at its front and
 * the two side cheeks. Each quad is four [x, y, z] corners and a colour.
 */
export function awningQuads(s) {
  const { fx, fz, rx, rz, wx, wz, y } = shopFrame(s), stripes = AWNING_STRIPES[hash(s.id) % AWNING_STRIPES.length];
  const depth = s.depth ?? AWNING.depth, half = s.width / 2, top = y + AWNING.top, low = top - AWNING.drop, foot = low - AWNING.valance;
  const n = Math.max(5, Math.round(s.width / 0.32)), quads = [];
  const at = (u, out, h) => [wx + rx * u + fx * out, h, wz + rz * u + fz * out];
  for (let k = 0; k < n; k++) {
    const u0 = -half + (k / n) * s.width, u1 = -half + ((k + 1) / n) * s.width, c = rgb(stripes[k % stripes.length]);
    quads.push({ p: [at(u0, 0.02, top), at(u1, 0.02, top), at(u1, depth, low), at(u0, depth, low)], c });
    // the valance: a scalloped edge would cost more triangles; a plain band in the stripe's own colour, a little darker
    quads.push({ p: [at(u0, depth, low), at(u1, depth, low), at(u1, depth, foot), at(u0, depth, foot)], c: c.map((v) => v * 0.82) });
  }
  const cheek = rgb(stripes[0]).map((v) => v * 0.7);
  for (const u of [-half, half]) quads.push({ p: [at(u, 0.02, top), at(u, depth, low), at(u, depth, foot), at(u, 0.02, top)], c: cheek });
  return quads;
}

/** Where the lit taco sign hangs in a shop's window: centre, facing (heading) and size. Bars keep their own neon. */
export function tacoSign(s) {
  if (s.category === 'bar') return null;
  const { fx, fz, rx, rz, wx, wz, y } = shopFrame(s);
  return { x: wx - rx * 0.95 + fx * 0.05, y: y + 1.78, z: wz - rz * 0.95 + fz * 0.05, heading: s.heading, w: 0.62, h: 0.36 };
}

/** A point on a strand, t from 0 (end a) to 1 (end b): a parabola close to the hanging curve. */
export function strandPoint(st, t) {
  const sag = PICADO.sag * 4 * t * (1 - t);
  return [st.a[0] + (st.b[0] - st.a[0]) * t, st.a[1] + (st.b[1] - st.a[1]) * t - sag, st.a[2] + (st.b[2] - st.a[2]) * t];
}

/**
 * The flags of one strand: each a cut paper rectangle with a notch in its foot, hanging from the string, turned a little
 * by the wind (fixed per flag). Returns { p: five corners [TL, TR, BR, notch, BL], c } per flag.
 */
export function strandFlags(st, index = 0) {
  const dx = st.b[0] - st.a[0], dz = st.b[2] - st.a[2], L = Math.hypot(dx, dz), ux = dx / L, uz = dz / L;
  const n = Math.floor(L / PICADO.flagGap), [w, h] = PICADO.flag, flags = [];
  const start = hash('picado' + index) % PICADO_COLORS.length;
  for (let k = 1; k < n; k++) {
    const t = k / n, [cx, cy, cz] = strandPoint(st, t), seed = hash(index + ':' + k);
    // the wind turns the flag about the string: its foot swings along the street (the string's normal)
    const swing = ((seed % 1000) / 1000 - 0.5) * 0.7, sn = Math.sin(swing) * h, cs = Math.cos(swing) * h;
    const p = (u, down) => [cx + ux * u - uz * sn * down, cy - cs * down, cz + uz * u + ux * sn * down];
    flags.push({ p: [p(-w / 2, 0), p(w / 2, 0), p(w / 2, 1), p(0, 0.8), p(-w / 2, 1)], c: rgb(PICADO_COLORS[(start + k) % PICADO_COLORS.length]) });
  }
  return flags;
}

/** The lowest point of a strand's flags (their notched feet included). */
export function lowestFlag(st, index = 0) {
  let low = Infinity;
  for (const f of strandFlags(st, index)) for (const q of f.p) low = Math.min(low, q[1]);
  return low;
}
