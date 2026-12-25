// License plates, and which surf wagon carries boards. The fleet's files hold one plate picture each, so nearly
// every street showed the same two numbers. Here the page draws one small sheet of 32 invented plates (nothing to
// download), and the metal parts' shader puts plate number n of the sheet over the plate in the car's own picture.
// n comes from the car's id, so a car keeps its plate at every distance and when it is shoved.
//
// Instanced cars carry n in their instance color, as a tint too weak to see (plateColor); a car with a material of
// its own carries it in a uniform. No extra draw. Not on Low (phones): the cars keep the plates of their files.
import * as T from 'three';
import { pageQuality } from '../load-time/quality.js';
import { drawScript } from './california-plate.js';
import { boardColor, hasBoards, PLATES, plateOf, REGISTRATIONS } from './car-number.mjs';

export * from './car-number.mjs';
const COLUMNS = 4, ROWS = PLATES / COLUMNS;
export const platesOn = pageQuality.level !== 'low' && typeof document !== 'undefined'
  && new URLSearchParams(globalThis.location?.search ?? '').get('plates') !== '0';

/** What a mesh of the wagon's roof is: 'board' (the colored one), 'rack' (the bars and the sand board), or null. */
export function boardRole(mesh) {
  if (!/^surf-wagon[_ ]roof[_ ]equipment$/.test(mesh.parent?.name ?? '')) return null;
  const { r, g } = mesh.material.color;
  return g > .6 && r < .3 ? 'board' : 'rack';
}

const found = new WeakMap(); // geometry -> its two plate boxes, or null
/**
 * Where a fleet mesh's plates lie in its picture: [[u0, v0, u1, v1], ...] for its two plates, or null. A plate is two
 * triangles, some 30 x 15 cm, upright at the very front or back of the car. `mesh` stands in its family's own frame.
 */
export function plateBoxes(mesh) {
  const { geometry, material } = mesh;
  if (material?.name !== 'metal' || !material.map || !geometry.attributes.uv || !geometry.index) return null;
  if (found.has(geometry)) return found.get(geometry);
  const { position, uv } = geometry.attributes, index = geometry.index, faces = new Map(), at = new T.Vector3();
  const box = new T.Box3(), size = new T.Vector3();
  mesh.updateWorldMatrix(true, false);
  for (let i = 0; i < index.count; i += 3) {
    const b = [1, 1, 0, 0];
    box.makeEmpty();
    for (let k = i; k < i + 3; k++) {
      const c = index.getX(k), u = uv.getX(c), v = uv.getY(c);
      box.expandByPoint(at.fromBufferAttribute(position, c).applyMatrix4(mesh.matrixWorld));
      b[0] = Math.min(b[0], u); b[1] = Math.min(b[1], v); b[2] = Math.max(b[2], u); b[3] = Math.max(b[3], v);
    }
    box.getSize(size);
    if (size.x < .25 || size.x > .6 || size.y < .1 || size.y > .25 || size.z > .05 || Math.min(Math.abs(box.min.z), Math.abs(box.max.z)) < 1.7) continue;
    const long = Math.max(b[2] - b[0], b[3] - b[1]) / Math.min(b[2] - b[0], b[3] - b[1]);
    if (!(long > 1.5 && long < 2.6)) continue;
    const key = b.map((n) => Math.round(n * 500)).join();
    faces.set(key, [...(faces.get(key) ?? []), b]);
  }
  const plates = [...faces.values()].filter((f) => f.length === 2).map((f) => f[0]);
  found.set(geometry, plates.length === 2 ? plates : null);
  return found.get(geometry);
}
/** The instance color that carries plate n. */
export const plateColor = (n, out = new T.Color()) => out.setRGB(1 - n / 1024, 1, 1);

let sheet = null;
function plateSheet() {
  if (sheet) return sheet;
  const W = pageQuality.level === 'medium' ? 128 : 256, H = W / 2;
  const canvas = document.createElement('canvas');
  canvas.width = W * COLUMNS; canvas.height = H * ROWS;
  const g = canvas.getContext('2d');
  g.textAlign = 'center'; g.textBaseline = 'middle';
  REGISTRATIONS.forEach((text, i) => {
    // (every fifth plate is one of the older, dark ones)
    const old = i % 5 === 4, x = (i % COLUMNS) * W, y = Math.floor(i / COLUMNS) * H, ink = old ? '#e6b93c' : ['#17233f', '#1d1b1b'][i % 2];
    g.fillStyle = old ? '#14233f' : ['#ece9dd', '#e4dfc9'][(i >> 1) % 2];
    g.fillRect(x, y, W, H);
    g.strokeStyle = ink; g.lineWidth = W * .012;
    g.strokeRect(x + W * .022, y + W * .022, W * .956, H - W * .044);
    g.fillStyle = ink;
    g.font = `700 ${W * .235}px "Arial Narrow", "Helvetica Neue", Arial, sans-serif`;
    g.fillText(text, x + W / 2, y + H * .57, W * .86);
    g.save(); g.translate(x, y); drawScript(g, W, H, old ? ink : undefined); g.restore();
    for (const [u, v] of [[.12, .15], [.88, .15], [.12, .87], [.88, .87]]) { g.beginPath(); g.arc(x + u * W, y + v * H, W * .014, 0, 7); g.fillStyle = '#55524a'; g.fill(); }
  });
  sheet = new T.CanvasTexture(canvas);
  sheet.name = 'car:plates';
  sheet.colorSpace = T.SRGBColorSpace;
  sheet.flipY = false;
  sheet.anisotropy = 8;
  return sheet;
}

/** A copy of a fleet metal material that shows plate `n`, or the plate of each instance's color when n is null. `at`: plateBoxes(). */
export function plateMaterial(source, at, n = null) {
  const material = source.clone();
  const before = source.onBeforeCompile, own = Object.hasOwn(source, 'onBeforeCompile'), oldKey = own ? source.customProgramCacheKey() : '';
  const [a, b] = at;
  const uniforms = { fcPlates: { value: plateSheet() }, fcPlateBox: { value: [new T.Vector4(...a), new T.Vector4(...b)] }, fcPlateId: { value: n ?? 0 } };
  material.userData.fcPlate = uniforms.fcPlateId;
  material.onBeforeCompile = function (shader, renderer) {
    if (own) before.call(this, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float fcPlateId;\nvarying float vPlate;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
      vPlate = fcPlateId;
      #ifdef USE_INSTANCING_COLOR
        vPlate = floor((1.0 - instanceColor.r) * 1024.0 + 0.5);
      #endif`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D fcPlates;\nuniform vec4 fcPlateBox[2];\nvarying float vPlate;\nfloat fcOnPlate = 0.0;')
      .replace('#include <color_fragment>', `#include <color_fragment>
      for (int i = 0; i < 2; i++) {
        vec2 size = fcPlateBox[i].zw - fcPlateBox[i].xy, at = (vMapUv - fcPlateBox[i].xy) / size;
        bool upright = size.y > size.x; // (upright in the picture: turned a quarter to the right; lying: upside down)
        vec2 st = upright ? vec2(at.y, 1.0 - at.x) : 1.0 - at, cells = vec2(${COLUMNS}.0, ${ROWS}.0);
        vec2 dx = dFdx(st) / cells, dy = dFdy(st) / cells;
        if (min(at.x, at.y) >= 0.0 && max(at.x, at.y) <= 1.0) {
          float n = floor(vPlate + 0.5);
          vec2 cell = vec2(mod(n, cells.x), floor(n / cells.x));
          diffuseColor.rgb = textureGrad(fcPlates, (cell + clamp(st, 0.01, 0.99)) / cells, dx, dy).rgb * 0.75;
          fcOnPlate = 1.0;
        }
      }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.45, fcOnPlate);')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor *= 1.0 - fcOnPlate;')
      // (the picture's normals still hold the old number)
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nif (fcOnPlate > 0.5) normal = nonPerturbedNormal;');
  };
  material.customProgramCacheKey = () => oldKey + '|plates-1';
  return material;
}

/**
 * Give a cloned fleet car (not an instanced one) the plate and the roof of car `id`. Returns a function that turns it
 * into another car. Boards: a wagon that has none hides them.
 */
export function dressCar(root, id) {
  const plates = [], boards = [];
  root.traverse((o) => {
    if (!o.isMesh) return;
    const board = boardRole(o), at = platesOn && !board ? plateBoxes(o) : null;
    if (at) plates.push(o.material = plateMaterial(o.material, at, 0));
    if (board === 'board') o.material = o.material.clone();
    if (board) boards.push({ mesh: o, colored: board === 'board' });
  });
  const set = (car) => {
    for (const material of plates) material.userData.fcPlate.value = plateOf(car);
    for (const { mesh, colored } of boards) {
      mesh.visible = hasBoards(car);
      if (colored) mesh.material.color.setRGB(...boardColor(car));
    }
  };
  set(id);
  return set;
}
