// Close-up concrete on Coit Tower: the board grain of the 1933 formwork, small pits and hairline
// cracks. The drawn 1024 x 2048 maps of the model (assets/blender/models/coit_tower.py) hold the
// pours, flutes and stains at 3 cm a pixel; this adds a tiling 256 px detail (about 6 mm a pixel)
// to the tower's two concrete materials, in colour and as a small bump, full at 5 m and gone by
// 60 m. No file: the detail is drawn here, once, from a fixed seed.
// The tower's materials are found by their colour map (texture name coit-board-formed-*), so the
// other light_tower_flood materials in the city (City Hall, the bridge) are never touched.
import * as T from 'three';

export const DETAIL_SIZE = 256;
/** Detail tiles across the model's UVs (u = angle round the tower, v = height / 64 m): one tile per
 *  flute (1.44 m) round the tower and 43 up it (1.49 m), so five form boards of 0.3 m fit a tile. */
export const DETAIL_REPEAT = [24, 43];
export const DETAIL_NEAR = 12, DETAIL_FAR = 60;

function rand(seed) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t ^= t + Math.imul(t ^ (t >>> 7), 61 | t); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** Height field 0..1 (0.5 is the plain face), periodic, rows bottom-up. */
export function detailHeights(n = DETAIL_SIZE, seed = 1933) {
  const r = rand(seed), h = new Float32Array(n * n).fill(.5);
  const wrap = (i) => ((i % n) + n) % n;
  // Board grain: each 0.3 m board has its own streaky grain along its length (horizontal).
  const boards = 5, bh = n / boards;
  for (let b = 0; b < boards; b++) {
    const phase = r() * 6.28, f1 = 2 + Math.floor(r() * 3), lean = (r() - .5) * .6;
    const rows = Array.from({length: Math.ceil(bh)}, () => (r() - .5) * .12);
    for (let y = Math.floor(b * bh); y < Math.floor((b + 1) * bh); y++) {
      const ry = rows[y - Math.floor(b * bh)] ?? 0;
      for (let x = 0; x < n; x++) {
        const t = x / n * 6.2832;
        h[y * n + x] += ry * (.6 + .4 * Math.sin(t * f1 + phase + y * lean * .05)) + .04 * Math.sin(t * 9 + y * .7 + phase);
      }
    }
    // The joint between boards: a faint ridge with a dark line.
    const y0 = Math.floor(b * bh);
    for (let x = 0; x < n; x++) { h[y0 * n + x] -= .16; h[wrap(y0 + 1) * n + x] += .06; }
  }
  // Pits: small round holes from air in the pour.
  for (let k = 0; k < 420; k++) {
    const cx = r() * n, cy = r() * n, rad = .6 + r() * r() * 2.2, depth = .18 + r() * .3;
    for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
      const d = Math.hypot(dx, dy) / rad;
      if (d < 1) h[wrap(Math.round(cy) + dy) * n + wrap(Math.round(cx) + dx)] -= depth * (1 - d * d);
    }
  }
  // Hairline cracks: a few thin wandering lines, mostly upward.
  for (let k = 0; k < 7; k++) {
    let x = r() * n, y = r() * n, a = Math.PI / 2 + (r() - .5) * 1.4;
    const len = 30 + r() * 90;
    for (let s = 0; s < len; s++) {
      h[wrap(Math.round(y)) * n + wrap(Math.round(x))] -= .22;
      a += (r() - .5) * .5; x += Math.cos(a); y += Math.sin(a);
    }
  }
  for (let i = 0; i < h.length; i++) h[i] = Math.min(1, Math.max(0, h[i]));
  return h;
}

export function detailTexture() {
  const n = DETAIL_SIZE, h = detailHeights(n), data = new Uint8Array(n * n * 4);
  for (let i = 0; i < h.length; i++) { const v = Math.round(h[i] * 255); data.set([v, v, v, 255], i * 4); }
  const tex = new T.DataTexture(data, n, n, T.RGBAFormat);
  tex.wrapS = tex.wrapT = T.RepeatWrapping;
  tex.magFilter = T.LinearFilter; tex.minFilter = T.LinearMipmapLinearFilter; tex.generateMipmaps = true;
  tex.anisotropy = 8; tex.needsUpdate = true; tex.name = 'coit-concrete-detail';
  return tex;
}

/** Is this one of the tower's concrete materials? */
export function isTowerConcrete(material) {
  return !!material?.map && /^coit-board-formed/.test(material.map.name ?? '');
}

/** Add the detail to one material (colour and bump, faded by distance); lower its sheen. */
export function addDetail(material, texture) {
  if (material.userData.coitDetail) return false;
  material.userData.coitDetail = true;
  material.roughness = Math.max(material.roughness ?? 1, .97);
  material.envMapIntensity = Math.min(material.envMapIntensity ?? 1, .55);
  const previous = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    previous?.call(material, shader, renderer);
    shader.uniforms.coitDetail = {value: texture};
    shader.fragmentShader = shader.fragmentShader
      // After the last pars include, so vMapUv and vViewPosition are declared.
      .replace('#include <clipping_planes_pars_fragment>', `#include <clipping_planes_pars_fragment>
uniform sampler2D coitDetail;
float coitFade() { return 1.0 - smoothstep(${DETAIL_NEAR.toFixed(1)}, ${DETAIL_FAR.toFixed(1)}, length(vViewPosition)); }
float coitHeight() {
#ifdef USE_MAP
  return texture2D(coitDetail, vMapUv * vec2(${DETAIL_REPEAT[0].toFixed(1)}, ${DETAIL_REPEAT[1].toFixed(1)})).r;
#else
  return 0.5;
#endif
}
vec3 coitBump(vec3 p, vec3 n, float hb) {
  vec3 sx = dFdx(p), sy = dFdy(p), r1 = cross(sy, n), r2 = cross(n, sx);
  float det = dot(sx, r1) * (gl_FrontFacing ? 1.0 : -1.0);
  vec3 grad = sign(det) * (dFdx(hb) * r1 + dFdy(hb) * r2);
  return normalize(abs(det) * n - grad);
}`)
      .replace('#include <map_fragment>', `#include <map_fragment>
float coitF = coitFade(), coitH = coitHeight();
diffuseColor.rgb *= mix(1.0, 0.8 + 0.4 * coitH, coitF);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
normal = coitBump(-vViewPosition, normal, (coitH - 0.5) * 0.012 * coitF);`);
  };
  const key = material.customProgramCacheKey?.bind(material);
  material.customProgramCacheKey = () => (key ? key() : '') + '|coit-detail';
  material.needsUpdate = true;
  return true;
}

let shared = null; // the one detail picture
const concreteIn = (root) => {
  const found = new Set();
  root.traverse((o) => {
    if (!o.isMesh) return;
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) if (isTowerConcrete(m)) found.add(m);
  });
  return found;
};

/** city.js, for each landmark before its first draw: added later, the tower's two programs are made twice, and each new one
 *  stops the page (0.13 s on a Mac's first visit). */
export function dressCoitTower(model) {
  if (model.name !== 'landmark:coit-tower') return 0;
  let n = 0;
  for (const m of concreteIn(model)) if (addDetail(m, shared ??= detailTexture())) n++;
  return n;
}

/**
 * The same for a tower that came another way: watch the scene until its model has streamed in.
 * Returns { done, materials }.
 */
export function addTowerDetail(scene, {every = 2000, tries = 90} = {}) {
  const state = {done: false, materials: []};
  if (typeof document === 'undefined') return state;
  let left = tries;
  const look = () => {
    const found = concreteIn(scene);
    for (const m of found) { addDetail(m, shared ??= detailTexture()); if (!state.materials.includes(m)) state.materials.push(m); }
    state.done = state.materials.length >= 2;
    if (!state.done && --left > 0) setTimeout(look, every);
  };
  setTimeout(look, every);
  return state;
}
