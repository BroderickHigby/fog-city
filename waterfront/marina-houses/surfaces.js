import * as T from 'three';
import { roleAnisotropy } from '../look/texture-roles.mjs';
import { Builder } from '../marina-landmarks/geometry.js';

// Textured residential surfaces (roof tile, slate, garage doors).
// Maps: ./textures/<set>_{albedo|albedo-tint,normal,orm}.webp. ORM = R occlusion, G roughness, B metalness.
// Albedo is multiplied by the vertex colour the kit already writes (roofTile palette, slate, garage paint),
// so the 80 per-address colours keep working. `gain` brings the mean of the map back to 1; it is set when
// the maps arrive, so a surface keeps its flat game colour until then.
const URLS = {
  'roof-clay-barrel': [
    new URL('./textures/roof-clay-barrel_albedo-tint.webp', import.meta.url),
    new URL('./textures/roof-clay-barrel_normal.webp', import.meta.url),
    new URL('./textures/roof-clay-barrel_orm.webp', import.meta.url)],
  'roof-slate': [
    new URL('./textures/roof-slate_albedo-tint.webp', import.meta.url),
    new URL('./textures/roof-slate_normal.webp', import.meta.url),
    new URL('./textures/roof-slate_orm.webp', import.meta.url)],
  'garage-plank': [
    new URL('./textures/garage-plank_albedo.webp', import.meta.url),
    new URL('./textures/garage-plank_normal.webp', import.meta.url),
    new URL('./textures/garage-plank_orm.webp', import.meta.url)],
  'garage-sectional-raised': [
    new URL('./textures/garage-sectional-raised_albedo.webp', import.meta.url),
    new URL('./textures/garage-sectional-raised_normal.webp', import.meta.url),
    new URL('./textures/garage-sectional-raised_orm.webp', import.meta.url)],
  'garage-sectional-glazed': [
    new URL('./textures/garage-sectional-glazed_albedo.webp', import.meta.url),
    new URL('./textures/garage-sectional-glazed_normal.webp', import.meta.url),
    new URL('./textures/garage-sectional-glazed_orm.webp', import.meta.url)],
  'trim-painted-wood': [
    new URL('./textures/trim-painted-wood_albedo.webp', import.meta.url),
    new URL('./textures/trim-painted-wood_normal.webp', import.meta.url),
    new URL('./textures/trim-painted-wood_orm.webp', import.meta.url)],
};

// Kit key -> set, tile size in metres along U and V (V = 1 is the door height for doors), linear gain (sources.json).
export const SURFACES = {
  roofTile: { set: 'roof-clay-barrel', sizeM: 3.6, gain: [1.8061, 1.8189, 1.8185] },
  // vEave: the V of a course butt line in the map (sources.json layout.vEave); the eave line gets this V.
  roofSlate: { set: 'roof-slate', sizeM: 1.5, vEave: .0518, gain: [1.7385, 1.7367, 1.7349] },
  garage0: { set: 'garage-plank', sizeM: 2.44, unitM: .1525, perRepeat: 16, uOffset: .03125, gain: [1.61, 1.65, 1.81] },
  garage1: { set: 'garage-sectional-raised', sizeM: 2.44, unitM: .61, perRepeat: 4, uOffset: .125, gain: [1.51, 1.54, 1.64] },
  garage2: { set: 'garage-sectional-glazed', sizeM: 2.44, unitM: .61, perRepeat: 4, uOffset: .125, gain: [1.69, 1.72, 1.85] },
  // Casings, sills, belts and cornices: every triangle the house draws in its trim colour (see routeTrim).
  // box: world-metre box projection, grain (+U) along the longer side of each face. Gain = 1 / linear mean of the albedo.
  trim: { set: 'trim-painted-wood', sizeM: 1.0, box: true, gain: [1.2547, 1.2680, 1.3568] },
};

/** A Builder that also writes UVs: uv = ((p - o) . u, (p - o) . v) + uv0 for the frame set before each draw. */
export class UvBuilder extends Builder {
  uv = [];
  frame = { o: [0, 0, 0], u: [1, 0, 0], v: [0, 1, 0] };

  tri(a, b, c, col) {
    super.tri(a, b, c, col);
    if (this.frame.box) {
      // Box projection on the dominant axis of the face normal; U runs along the longer extent (wood grain).
      const n = [0, 1, 2].map((i) => { const j = (i + 1) % 3, k = (i + 2) % 3;
        return (b[j] - a[j]) * (c[k] - a[k]) - (b[k] - a[k]) * (c[j] - a[j]); });
      const d = n.map(Math.abs), k = d[0] >= d[1] && d[0] >= d[2] ? 0 : d[1] >= d[2] ? 1 : 2;
      let [i, j] = [[2, 1], [0, 2], [0, 1]][k];
      const ext = (q) => Math.max(a[q], b[q], c[q]) - Math.min(a[q], b[q], c[q]);
      if (ext(j) > ext(i)) [i, j] = [j, i];
      for (const p of [a, b, c]) this.uv.push(p[i] / this.frame.box, p[j] / this.frame.box);
      return;
    }
    const { o, u, v, uv0 = [0, 0] } = this.frame;
    for (const p of [a, b, c]) {
      const x = p[0] - o[0], y = p[1] - o[1], z = p[2] - o[2];
      this.uv.push(x * u[0] + y * u[1] + z * u[2] + uv0[0], x * v[0] + y * v[1] + z * v[2] + uv0[1]);
    }
  }

  geometry() {
    const g = super.geometry();
    g.setAttribute('uv', new T.Float32BufferAttribute(this.uv, 2));
    return g;
  }
}

/** Send every triangle the matte builder draws in `kit.trimColour` (the house's own trim array) to `kit.b.trim`. */
export function routeTrim(kit) {
  const matte = kit.b.matte, trim = kit.b.trim;
  if (!matte || !trim) return;
  trim.frame = { box: SURFACES.trim.sizeM };
  const tri = matte.tri.bind(matte);
  matte.tri = (a, b, c, col) => (col === kit.trimColour ? trim.tri(a, b, c, col) : tri(a, b, c, col));
}

/** Unit vector from a to b, divided by `size` (metres per UV unit). */
export function axis(a, b, size = 1) {
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l = Math.hypot(...d) * size;
  return d.map((x) => x / l);
}

/** One MeshStandardMaterial per kit key (all keys, or the ones named). Maps load in the browser only (the node specs build without them). */
export function surfaceMaterials(keys = Object.keys(SURFACES)) {
  const out = {};
  const browser = typeof document !== 'undefined';
  const loader = browser ? new T.TextureLoader() : null;
  for (const key of keys) {
    const s = SURFACES[key];
    const m = new T.MeshStandardMaterial({ vertexColors: true, roughness: .86, metalness: 0, envMapIntensity: .38 });
    m.name = 'residential:' + s.set;
    out[key] = m;
    if (!browser) continue;
    const [albedoUrl, normalUrl, ormUrl] = URLS[s.set];
    Promise.all([albedoUrl, normalUrl, ormUrl].map((u) => loader.loadAsync(u.href))).then(([albedo, normal, orm]) => {
      for (const t of [albedo, normal, orm]) { t.wrapS = t.wrapT = T.RepeatWrapping; t.anisotropy = roleAnisotropy('facade',8); }
      albedo.colorSpace = T.SRGBColorSpace;
      Object.assign(m, { map: albedo, normalMap: normal, roughnessMap: orm, metalnessMap: orm, aoMap: orm, roughness: 1, metalness: 1 });
      m.color.setRGB(...s.gain);
      m.needsUpdate = true;
    }).catch(() => {});
  }
  return out;
}
