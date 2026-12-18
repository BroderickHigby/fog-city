// Golden Gate Park trees: which model stands at each canopy sample of ../golden-gate-park/trees.json,
// how tall, and how wide its crown is. Pure, deterministic (a hash of the sample id), no three.js;
// used by groves.js (the drawn trees) and make-mask.mjs (the worn ground and litter under them).
//
// The canopy samples carry a crown class (0 broadleaf-textured canopy, 1 conifer canopy, 2 the
// Conservatory palms, drawn elsewhere) and a height read from the canopy survey. The park's forest
// along John F. Kennedy Drive is mostly blue gum eucalyptus, Monterey cypress and Monterey pine with
// broadleaf groups; their crowns stand well above the survey's mean heights, so each species is
// scaled into its usual range.
import { inBowl } from '../ggp-concourse/layout.mjs';
import { TRUNK } from '../street-canopy/trunks.mjs';

// Same horizontal stretch for placing and drawing each tree.
const SPREAD = { eucalyptus: 1.15, cypress: 1.3, pine: 1.2, round: 1.35, spreading: 1.3 };
export function groveSpread(t) {
  return SPREAD[t.species] * (0.9 + 0.2 * ((t.seed % 89) / 89));
}

// Native root flare over the hero model's height, across all three levels.
// The blue gums also scatter strips of bark around their bases.
const GUM_RATIO = [.117, .129, .113];
const ROOT_RATIO = { cypress: TRUNK.cypress / 10.5, pine: TRUNK.pine / 10.5,
  round: TRUNK.round / 6.6, spreading: TRUNK.spreading / 6.6 };

export const SPECIES = Object.freeze(['eucalyptus', 'cypress', 'pine', 'round', 'spreading']);
/** Height range (m) and the factor on the survey height, per species. */
const HEIGHT = { eucalyptus: [26, 44, 2.1], cypress: [15, 32, 1.65], pine: [16, 34, 1.7], round: [10, 22, 1.3], spreading: [10, 21, 1.25] };
/** Crown radius as a share of the height (the shade and litter under it). */
export const CROWN = Object.freeze({ eucalyptus: 0.24, cypress: 0.3, pine: 0.25, round: 0.36, spreading: 0.4 });

export function groveTrunkRadius(t) {
  const ratio = t.species === 'eucalyptus' ? GUM_RATIO[t.seed % GUM_RATIO.length] : ROOT_RATIO[t.species];
  return t.height * ratio * groveSpread(t);
}

export function hash(n, salt = 0) {
  let h = Math.imul((n | 0) ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(salt + 0x632be59b, 0xc2b2ae35);
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12; h = Math.imul(h, 0x297a2d39); h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}
function species(id, type) {
  const r = hash(id, 1);
  if (type === 1) return r < 0.55 ? 'cypress' : 'pine';
  return r < 0.36 ? 'eucalyptus' : r < 0.6 ? 'round' : r < 0.84 ? 'spreading' : r < 0.92 ? 'cypress' : 'pine';
}

/**
 * Grove infill (grove-infill.json, made by make-mask.mjs): the canopy survey samples one crown in
 * several in the dense groves, so a companion tree or two stands beside each sample there, kept off
 * the paths, the drives and the other trunks. [[x, z, species index, height, seed], ...]
 */
export function infillTrees(list) {
  return list.map(([x, z, s, height, seed], i) => ({ id: -1 - i, x, z, species: SPECIES[s], height, crown: Math.round(CROWN[SPECIES[s]] * height * 10) / 10, seed }));
}

/**
 * The planted trees: [{ id, x, z, species, height, crown (radius m), seed }]. `clear(x, z)` (optional)
 * returns false where a trunk may not stand (a drive and its sidewalks).
 */
export function plantPark(samples, clear = null, infill = [], clearTreeSite = null) {
  const out = [];
  for (const [id, x, z, type, h] of samples) {
    if (type === 2 || inBowl(x, z)) continue;
    if (clear && !clear(x, z)) continue;
    const sp = species(id, type), [lo, hi, k] = HEIGHT[sp];
    const height = Math.min(hi, Math.max(lo, h * k * (0.9 + 0.2 * hash(id, 2))));
    out.push({ id, x, z, species: sp, height: Math.round(height * 10) / 10, crown: Math.round(CROWN[sp] * height * 10) / 10, seed: Math.floor(hash(id, 3) * 1e6) });
  }
  // The baked park drives omit bordering streets such as Lincoln Way. Check
  // both samples and companions against the city's streets at their final size.
  const trees = infill.length ? out.concat(infillTrees(infill)) : out;
  return clearTreeSite ? trees.filter(t => clearTreeSite(t.x, t.z, t.height, 0, groveTrunkRadius(t))) : trees;
}

/**
 * Companion trees for the dense groves (the bake): beside each sample with `dense` or more samples
 * within 30 m, one or two more of the grove's mix, `ok(x, z)` false where a trunk may not stand.
 */
export function groveInfill(trees, ok) {
  const cell = 30, grid = new Map(), keyOf = (x, z) => Math.floor(x / cell) + ',' + Math.floor(z / cell);
  const add = (t) => { const k = keyOf(t.x, t.z); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(t); };
  trees.forEach(add);
  const near = (x, z, r) => { let n = 0, min = Infinity; for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const t of grid.get((Math.floor(x / cell) + i) + ',' + (Math.floor(z / cell) + j)) ?? []) { const d = Math.hypot(t.x - x, t.z - z); if (d < r) n++; min = Math.min(min, d); } return { n, min }; };
  const out = [];
  for (const t of trees) {
    const dense = near(t.x, t.z, 30).n - 1;
    const want = dense >= 9 ? 2 : dense >= 4 ? 1 : 0;
    for (let k = 0, made = 0; k < 6 && made < want; k++) {
      const a = hash(t.id, 10 + k) * Math.PI * 2, r = t.crown * (1.25 + 0.7 * hash(t.id, 20 + k)) + 2;
      const x = Math.round(t.x + Math.cos(a) * r), z = Math.round(t.z + Math.sin(a) * r);
      if (inBowl(x, z) || !ok(x, z) || near(x, z, 30).min < 4.5) continue;
      const sp = hash(t.id, 30 + k) < 0.6 ? t.species : species(t.id * 7 + k, t.species === 'cypress' || t.species === 'pine' ? 1 : 0);
      const height = Math.round(t.height * (0.68 + 0.27 * hash(t.id, 40 + k)));
      const c = { id: 0, x: Math.round(x * 10) / 10, z: Math.round(z * 10) / 10, species: sp, height, crown: CROWN[sp] * height, seed: Math.floor(hash(t.id, 50 + k) * 1e4) };
      out.push([c.x, c.z, SPECIES.indexOf(sp), c.height, c.seed]); add(c); made++;
    }
  }
  return out;
}
