// The mixer's look, the pure part (waterfront/mixer): what each guest wears and plays, the sight cones (each ray stops at
// the first tall prop it meets, so a cone never shows sight through the tent or a hedge), the cones' colors by how
// much the guest has noticed, the vest colors. crowd.js draws with these; look.spec-node.mjs checks them.
// Pure: no DOM, no three.js.
import { COVER } from './place.mjs';
import { HALF_CONE } from './guests.mjs';
import { NAMES } from './lines.mjs';

/** Rays across a cone (CONE_RAYS - 1 slices of the 60 degrees). */
export const CONE_RAYS = 9;

/** Fleece vest colors (guests.mjs VESTS of them): navy, charcoal, heather gray, olive, black, burgundy. No logos. */
export const VEST_COLORS = Object.freeze(['#2b3a55', '#45494f', '#8e9298', '#5b6446', '#232427', '#6b2d37']);

/**
 * The guests' bodies are the game's vertex-animated humanoids (public/models/humanoid-vat.json, drawn by crowd.js):
 * one instanced draw for the whole party. These are the mixer's own outfits and two extra body shapes, added to the
 * humanoid metadata before it is turned into textures (addLooks). Every investor wears a fleece vest (the "outer"
 * slot: VEST_COLORS) over a pale shirt, khakis or dark jeans, and the party's teal lanyard; the host wears none.
 */
export const LANYARD = '#2f9c8a';
const SHIRTS = ['#9fbad6', '#ecebe6', '#c4d4e6', '#efede6', '#b7cbe0', '#d9dadc'];
const PANTS = ['#b8a27c', '#2e3a50', '#3f4248', '#a8946e', '#283246', '#b4a07a'];
const SHOES = [['#e9e6df', '#f4f1ea'], ['#6b4a33', '#3a2f28'], ['#ecebe6', '#f6f3ec'], ['#9b9a96', '#efede8'], ['#f0eee8', '#ffffff'], ['#5e4330', '#2e2620']];
export const OUTFITS = Object.freeze(Object.fromEntries(VEST_COLORS.map((outer, i) => ['mixer_vest_' + i, Object.freeze({
  top: SHIRTS[i], bottom: PANTS[i], shoes: SHOES[i][0], outer, accent: LANYARD, sole: SHOES[i][1],
})])));
/** The two extra shapes (long hair, softer build), next to the humanoid line's own founder and partner. */
export const SHAPES = Object.freeze([
  Object.freeze({ id: 'mixer_founder_long', label: 'Mixer: founder shape, long hair, fleece vest, lanyard', model: 'adult', child: false,
    weights: Object.freeze({ build_slim: 0.45, curvy: 0.5, hair_long: 1, vest: 1, lanyard: 1 }), heightScale: Object.freeze([0.9, 1]), outfits: Object.freeze(['mixer_vest_0']) }),
  Object.freeze({ id: 'mixer_partner_long', label: 'Mixer: partner shape, long hair, fleece vest', model: 'adult', child: false,
    weights: Object.freeze({ build_broad: 0.2, build_heavy: 0.2, older: 0.5, curvy: 0.4, hair_long: 0.8, vest: 1, lanyard: 1 }), heightScale: Object.freeze([0.9, 1]),
    outfits: Object.freeze(['mixer_vest_1']), hair: Object.freeze(['grey', 'white']) }),
]);
const PARTNERS = /partner|GP|LP|fund-of-funds/;
const FOUNDER_HAIR = ['black', 'dark_brown', 'brown', 'auburn', 'blonde', 'dark_brown'];
const PARTNER_HAIR = ['grey', 'white', 'grey', 'dark_brown'];
const HEIGHTS = { founder: [0.95, 1.05], partner: [0.96, 1.06], attendee: [0.88, 0.98], mixer_founder_long: [0.9, 1], mixer_partner_long: [0.9, 1] };
/** A small whole-number mix, for looks that stay the same while a party lasts. */
const mix = (...k) => { let h = 2166136261; for (const v of k) { h ^= v & 0xffff; h = Math.imul(h, 16777619) >>> 0; h ^= h >>> 13; } return h >>> 0; };

/** Adds the mixer's outfits and shapes to a copy of the humanoid metadata (the one crowd.js turns into textures). */
export function addLooks(meta) {
  meta.palette.outfits = { ...meta.palette.outfits, ...OUTFITS };
  const have = new Set(meta.variants.map((v) => v.id));
  meta.variants = [...meta.variants, ...SHAPES.filter((v) => !have.has(v.id)).map((v) => ({ ...v, weights: { ...v.weights } }))];
  return meta;
}

/**
 * A guest's look (guests.mjs guest: kind, role, name, body, vest): { variant, outfit, hair, skin, height }. Partners,
 * GPs and LPs are the older, stockier shape in grey or white; the rest are the slim founder shape; a first name from
 * the second half of lines.mjs NAMES gets the long-hair shape. The two guests that share a body index (guests.mjs
 * BODIES) differ in vest, so they never look alike. The host wears the event's red, no vest.
 */
export function lookOf(g) {
  const longHair = NAMES.indexOf(g.name) >= NAMES.length / 2;
  const k = mix(g.body + 1, g.vest + 2, (g.name ?? '').length, (g.role ?? '').length);
  if (g.kind === 'host' || g.vest < 0) return { variant: 'attendee', outfit: 'conference_red', hair: 'dark_brown', skin: k % 6, height: 0.94 };
  const partner = PARTNERS.test(g.role ?? '');
  const variant = partner ? (longHair ? 'mixer_partner_long' : 'partner') : longHair ? 'mixer_founder_long' : 'founder';
  const hair = partner ? PARTNER_HAIR[(k >>> 4) % PARTNER_HAIR.length] : FOUNDER_HAIR[(k >>> 4) % FOUNDER_HAIR.length];
  const [h0, h1] = HEIGHTS[variant];
  return { variant, outfit: 'mixer_vest_' + (g.vest % VEST_COLORS.length), hair, skin: (g.body + (g.vest >= 3 ? 3 : 0) + (k >>> 9)) % 6, height: +(h0 + (h1 - h0) * (((k >>> 12) % 100) / 99)).toFixed(3) };
}

/** The humanoid clip for a guest's view (guests.mjs guestView): walk when moving, talk while chatting or pitching, else idle. */
export function clipOf(view) {
  if (view.anim === 'walk' || view.anim === 'run') return 'walk';
  return view.anim === 'chat' ? 'talk' : 'idle';
}

/** The walk clip's playback rate at `v` m/s for a body `height` times the standard (the clip covers `walkMps`): capped. */
export const STRIDE_MAX = 3.2;
export function strideRate(v, height = 1, walkMps = 1.287) {
  return Math.max(0, Math.min(STRIDE_MAX, v / (walkMps * height)));
}

/** A chaser's eager forward lean (radians): none at a walk, up to 0.14 at a chase. */
export function leanOf(v) {
  return Math.max(0, Math.min(0.14, (v - 2.2) * 0.03));
}

/** Where the segment (ax, az)-(bx, bz) first enters prop `p`, as a share of its length; null when it misses. */
export function entryOf(p, ax, az, bx, bz) {
  if (p.shape === 'disc') {
    const dx = bx - ax, dz = bz - az, fx = ax - p.x, fz = az - p.z;
    const a = dx * dx + dz * dz, b = 2 * (fx * dx + fz * dz), c = fx * fx + fz * fz - p.r * p.r;
    if (c <= 0) return 0;
    const disc = b * b - 4 * a * c;
    if (disc < 0 || a === 0) return null;
    const t = (-b - Math.sqrt(disc)) / (2 * a);
    return t >= 0 && t <= 1 ? t : null;
  }
  const cs = Math.cos(p.a), sn = Math.sin(p.a);
  const lu = (x, z) => (x - p.x) * cs + (z - p.z) * sn, lv = (x, z) => -(x - p.x) * sn + (z - p.z) * cs;
  const au = lu(ax, az), av = lv(ax, az), du = lu(bx, bz) - au, dv = lv(bx, bz) - av;
  let t0 = 0, t1 = 1;
  for (const [o, d, h] of [[au, du, p.hu], [av, dv, p.hv]]) {
    if (Math.abs(d) < 1e-12) { if (o < -h || o > h) return null; continue; }
    let ta = (-h - o) / d, tb = (h - o) / d;
    if (ta > tb) { const q = ta; ta = tb; tb = q; }
    if (ta > t0) t0 = ta;
    if (tb < t1) t1 = tb;
    if (t0 > t1) return null;
  }
  return t0;
}

/** How far a ray from (x, z) along compass bearing `b` reaches before a tall prop, up to `len` metres. */
export function reachOf(x, z, b, len) {
  if (!(len > 0)) return 0;
  const ex = x + Math.sin(b) * len, ez = z - Math.cos(b) * len;
  let t = 1;
  for (const p of COVER) {
    // (a cheap miss first: the prop's circle off the ray's box)
    const r = p.shape === 'disc' ? p.r : Math.hypot(p.hu, p.hv);
    if (p.x + r < Math.min(x, ex) || p.x - r > Math.max(x, ex) || p.z + r < Math.min(z, ez) || p.z - r > Math.max(z, ez)) continue;
    const e = entryOf(p, x, z, ex, ez);
    if (e !== null && e < t) t = e;
  }
  return t * len;
}

/**
 * A guest's cone: the reach of each of its CONE_RAYS rays (metres) into `out`, from the left edge to the right, for
 * a guest at (x, z) facing `h` who sees `len` metres. Returns `out`.
 */
export function coneReach(x, z, h, len, out = new Float32Array(CONE_RAYS)) {
  for (let i = 0; i < CONE_RAYS; i++) out[i] = reachOf(x, z, h - HALF_CONE + (2 * HALF_CONE * i) / (CONE_RAYS - 1), len);
  return out;
}

/**
 * A cone's colors: [r, g, b, alpha at the guest, alpha at the rim]. Calm: a pale fog white; noticing: toward amber as
 * `aware` grows to 1; after the player ("!"): red.
 */
export function coneTone(mark, aware, out = [0, 0, 0, 0, 0]) {
  if (mark === '!') { out[0] = 1; out[1] = 0.34; out[2] = 0.28; out[3] = 0.42; out[4] = 0.1; return out; }
  const u = Math.max(0, Math.min(1, aware));
  out[0] = 0.86 + 0.14 * u; out[1] = 0.92 - 0.16 * u; out[2] = 1 - 0.7 * u; out[3] = 0.2 + 0.2 * u; out[4] = 0.03 + 0.07 * u;
  return out;
}

/** The shortest turn from angle a to b (radians), for easing a heading between two sim steps. */
export function turnBetween(a, b) {
  let d = (b - a) % (2 * Math.PI);
  if (d > Math.PI) d -= 2 * Math.PI;
  if (d < -Math.PI) d += 2 * Math.PI;
  return d;
}

/**
 * Heights on a lattice over `box` ([x0, x1, z0, z1]) every `cell` metres, read back bilinearly: the guests' feet and
 * the cones' rims on the gently sloped lawn without asking the city's ground a hundred times a frame. Outside the
 * box it is `ground` itself. Returns { at(x, z), samples }.
 */
export function heightGrid(ground, box, cell = 2) {
  const [x0, x1, z0, z1] = box, nx = Math.ceil((x1 - x0) / cell) + 1, nz = Math.ceil((z1 - z0) / cell) + 1;
  const h = new Float32Array(nx * nz);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) h[j * nx + i] = ground(x0 + i * cell, z0 + j * cell);
  return {
    samples: nx * nz,
    at(x, z) {
      const u = (x - x0) / cell, v = (z - z0) / cell;
      if (!(u >= 0 && v >= 0 && u < nx - 1 && v < nz - 1)) return ground(x, z);
      const i = u | 0, j = v | 0, fu = u - i, fv = v - j, k = j * nx + i;
      const a = h[k] + (h[k + 1] - h[k]) * fu, b = h[k + nx] + (h[k + nx + 1] - h[k + nx]) * fu;
      return a + (b - a) * fv;
    },
  };
}

/** The cone's rays as offsets from the heading: cos and sin of each (the rims are written with these, not 18 trig calls). */
export const RAY_COS = Float64Array.from({ length: CONE_RAYS }, (_, r) => Math.cos(-HALF_CONE + (2 * HALF_CONE * r) / (CONE_RAYS - 1)));
export const RAY_SIN = Float64Array.from({ length: CONE_RAYS }, (_, r) => Math.sin(-HALF_CONE + (2 * HALF_CONE * r) / (CONE_RAYS - 1)));
