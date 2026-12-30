// Depth on the car itself: soft shade where less of the sky reaches the body. Behind the wheels, in the air intakes,
// under the tail and the mirrors, between the seats and low on the flanks. The sun's shadow map draws hard shadows
// only, so without this a deep intake was as bright as the door beside it.
//
// Worked out once for each model, from its own triangles (30 to 60 ms on a Mac, in slices of SLICE, so that no frame
// waits for it; the car shows without the shade until then): they fill a coarse grid, the
// grid is blurred to three sizes, and each vertex looks along its normal at three distances (a cone). It is one byte
// for a vertex and no picture, no draw and no file to download, and it fits every car.
import * as T from 'three';
import { pageQuality } from '../load-time/quality.js';
import { fcUniforms } from '../../src/render/materials.ts';

const flag = typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('bodyShade');
/** Not on Low (phones). */
export const bodyShadeOn = flag !== '0' && pageQuality.level !== 'low';

/** Grid cell, m. */
const CELL = 0.04;
/** The cone: how far out along the normal (cells), half width of the blur there (cells), weight. A flat panel does not touch it. */
const CONE = [[2.6, 1, 1.5], [5, 2, 2.2], [9, 4, 2.6]];
/** Height under which the road takes the light of the low sky, m, and how much of it at most. */
const ROAD = Object.freeze({ high: 0.62, most: 0.36 });

/** The materials that take the shade. Lamps, glass and lettering keep their own light. */
export const SHADED = new Set(['paint', 'carbon', 'trim_black', 'trim_gloss', 'underbody', 'interior', 'upholstery', 'stripe', 'graphite']);
const CLEAR = /glass|lens|light_|lamp|plate|screen|decal/;

/** One pass of a box blur along each axis, in place of `from`. */
function blurred(from, nx, ny, nz, r) {
  let a = from, b = new Float32Array(from.length);
  for (const [n, step, m, sm, k, sk] of [[nx, 1, ny, nx, nz, nx * ny], [ny, nx, nx, 1, nz, nx * ny], [nz, nx * ny, nx, 1, ny, nx]]) {
    for (let j = 0; j < m; j++) for (let l = 0; l < k; l++) {
      const o = j * sm + l * sk; let sum = 0;
      for (let i = 0; i < r && i < n; i++) sum += a[o + i * step];
      for (let i = 0; i < n; i++) {
        if (i + r < n) sum += a[o + (i + r) * step];
        if (i - r - 1 >= 0) sum -= a[o + (i - r - 1) * step];
        b[o + i * step] = sum / (2 * r + 1);
      }
    }
    const t = a === from ? new Float32Array(from.length) : a; a = b; b = t;
  }
  return a;
}

/** Longest piece of work without a pause, ms. */
const SLICE = 3;
const pause = () => new Promise((go) => setTimeout(go, 0));
/** What was worked out, by model file: one list for each shaded mesh, in the order of the model. */
const known = new Map();

/** Gives every shaded mesh of `model` the attribute fcShade: 0 open sky, 1 no sky at all. The car stands on y = 0. `key`: the model's file, for the next car of
 *  the same one. Resolves with the number of vertices. */
export async function shadeCar(model, key = null) {
  let since = performance.now();
  const rest = async () => { if (performance.now() - since > SLICE) { await pause(); since = performance.now(); } };
  model.updateWorldMatrix(true, true);
  const inverse = new T.Matrix4().copy(model.matrixWorld).invert(), walls = [], shaded = [];
  model.traverse((o) => {
    if (!o.isMesh || o.isSkinnedMesh || Array.isArray(o.material) || !o.geometry.attributes.normal) return;
    const name = o.material.name, part = { o, matrix: new T.Matrix4().multiplyMatrices(inverse, o.matrixWorld), spots: null };
    if (!CLEAR.test(name)) walls.push(part);
    if (SHADED.has(name)) shaded.push(part);
  });
  if (!walls.length) return 0;
  const give = (lists) => shaded.reduce((sum, { o }, i) => {
    if (lists[i]?.length !== o.geometry.attributes.normal.count) return sum;
    o.geometry.setAttribute('fcShade', new T.BufferAttribute(lists[i], 1, true));
    return sum + lists[i].length;
  }, 0);
  if (key && known.has(key)) return give(await known.get(key));
  const work = workOut(walls, shaded, rest);
  if (key) { known.set(key, work); work.catch(() => known.delete(key)); }
  return give(await work);
}

async function workOut(walls, shaded, rest) {
  const box = new T.Box3(), p = new T.Vector3(), q = new T.Vector3(), a = new T.Vector3(), b = new T.Vector3(), c = new T.Vector3();
  for (const part of new Set([...walls, ...shaded])) {
    const at = part.o.geometry.attributes.position, spots = part.spots = new Float32Array(at.count * 3);
    await rest();
    for (let i = 0; i < at.count; i++) { p.fromBufferAttribute(at, i).applyMatrix4(part.matrix); p.toArray(spots, i * 3); box.expandByPoint(p); }
  }
  const pad = 10, x0 = box.min.x / CELL - pad, y0 = box.min.y / CELL - pad, z0 = box.min.z / CELL - pad;
  const nx = Math.ceil(box.max.x / CELL - x0) + pad, ny = Math.ceil(box.max.y / CELL - y0) + pad, nz = Math.ceil(box.max.z / CELL - z0) + pad;
  const grid = new Float32Array(nx * ny * nz);
  for (const { o, spots } of walls) {
    const index = o.geometry.index, count = index ? index.count : spots.length / 3;
    for (let i = 0; i < count; i += 3) {
      if (i % 768 === 0) await rest();
      const [i0, i1, i2] = index ? [index.getX(i), index.getX(i + 1), index.getX(i + 2)] : [i, i + 1, i + 2];
      a.fromArray(spots, i0 * 3); b.fromArray(spots, i1 * 3); c.fromArray(spots, i2 * 3);
      const steps = Math.max(1, Math.ceil(Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)) / CELL * 1.5));
      for (let u = 0; u <= steps; u++) for (let v = 0; v <= steps - u; v++) {
        const s = u / steps, t = v / steps, r = 1 - s - t;
        const x = Math.floor((a.x * r + b.x * s + c.x * t) / CELL - x0), y = Math.floor((a.y * r + b.y * s + c.y * t) / CELL - y0), z = Math.floor((a.z * r + b.z * s + c.z * t) / CELL - z0);
        grid[x + nx * (y + ny * z)] = 1;
      }
    }
  }
  const levels = [];
  for (const [, r] of CONE) { await rest(); levels.push(blurred(grid, nx, ny, nz, r)); }
  const look = (g, x, y, z) => {
    const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z);
    if (i < 0 || j < 0 || k < 0 || i >= nx - 1 || j >= ny - 1 || k >= nz - 1) return 0;
    const u = x - i, v = y - j, w = z - k, n = i + nx * (j + ny * k), up = nx, on = nx * ny;
    const row = (m) => g[m] * (1 - u) + g[m + 1] * u;
    return (row(n) * (1 - v) + row(n + up) * v) * (1 - w) + (row(n + on) * (1 - v) + row(n + on + up) * v) * w;
  };
  const lists = [], turn = new T.Matrix3();
  for (const { o, matrix, spots } of shaded) {
    const normal = o.geometry.attributes.normal, out = new Uint8Array(normal.count);
    turn.getNormalMatrix(matrix);
    for (let i = 0; i < normal.count; i++) {
      if (i % 256 === 0) await rest();
      q.fromBufferAttribute(normal, i).applyMatrix3(turn).normalize();
      const x = spots[i * 3], y = spots[i * 3 + 1], z = spots[i * 3 + 2];
      let open = 1;
      CONE.forEach(([far, , weight], n) => { open *= Math.max(0, 1 - weight * look(levels[n], x / CELL - x0 - .5 + q.x * far, y / CELL - y0 - .5 + q.y * far, z / CELL - z0 - .5 + q.z * far)); });
      const low = Math.max(0, 1 - Math.max(0, y) / ROAD.high);
      open *= 1 - ROAD.most * low * (.5 - .5 * q.y) * 1.4;
      out[i] = Math.round(255 * (1 - Math.min(1, Math.max(0, open))));
    }
    lists.push(out);
  }
  return lists;
}

/** Makes one material read the shade. A mesh without the attribute reads 0, which is open sky. Idempotent; keeps a patch made before it. */
export function bodyShade(material) {
  if (!bodyShadeOn || material.userData.fcBodyShade) return material;
  material.userData.fcBodyShade = true;
  const own = Object.hasOwn(material, 'onBeforeCompile'), before = material.onBeforeCompile;
  const oldKey = Object.hasOwn(material, 'customProgramCacheKey') ? material.customProgramCacheKey() : '';
  material.onBeforeCompile = function (shader, renderer) {
    if (own) before.call(this, shader, renderer);
    shader.uniforms.fcShadeNight = fcUniforms.fcNight;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float fcShade;\nvarying float vFcShade;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFcShade = fcShade;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vFcShade;\nuniform float fcShadeNight;')
      .replace('#include <aomap_fragment>', /* glsl */ `#include <aomap_fragment>
{
  // (at night the light comes from the lamps and shops all round, not from above: half the shade)
  float fcOpen = 1.0 - vFcShade * (1.0 - 0.55 * fcShadeNight);
  // (the sky's light goes, and most of what the coat mirrors there; of the sun and the lamps only a part, for the shadow map has them)
  reflectedLight.indirectDiffuse *= fcOpen;
  reflectedLight.indirectSpecular *= mix(0.15, 1.0, fcOpen);
  reflectedLight.directDiffuse *= mix(0.68, 1.0, fcOpen);
  reflectedLight.directSpecular *= mix(0.4, 1.0, fcOpen);
#ifdef USE_CLEARCOAT
  clearcoatSpecularIndirect *= mix(0.15, 1.0, fcOpen);
  clearcoatSpecularDirect *= mix(0.4, 1.0, fcOpen);
#endif
}`);
  };
  material.customProgramCacheKey = () => oldKey + '|body-shade-1';
  return material;
}
