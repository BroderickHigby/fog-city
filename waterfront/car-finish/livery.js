// The race liveries on the cars' paint (race/liveries.mjs): stripes in a second color and white discs with the number on
// both flanks, on the roof and at the back. The paint's own shader draws them, from where a point lies on the car: no
// extra draw, no picture to download (the page draws the numbers once on one small sheet), and they lie under the
// scratches. An instanced car carries its driver in its instance color (liveryColor). Not on Low (phones).
import * as T from 'three';
import { shineOn } from './street-shine.js';
import { LIVERIES, LIVERY_COUNT, liveryOf, PATTERNS, placesOf } from '../race/liveries.mjs';

export const liveriesOn = shineOn && typeof document !== 'undefined'
  && new URLSearchParams(globalThis.location?.search ?? '').get('liveries') !== '0';
const COLUMNS = 8, ROWS = Math.ceil(LIVERY_COUNT / COLUMNS), CELL = 128;

let sheet = null;
/** Every number once, white on black; one byte a point. */
function numberSheet() {
  if (sheet) return sheet;
  const canvas = document.createElement('canvas');
  canvas.width = CELL * COLUMNS; canvas.height = CELL * ROWS;
  const g = canvas.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, canvas.width, canvas.height);
  g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
  for (const { index, number } of Object.values(LIVERIES)) {
    g.font = `800 ${CELL * (number > 9 ? .68 : .84)}px "Arial Narrow", "Helvetica Neue", Arial, sans-serif`;
    g.fillText(String(number), (index % COLUMNS + .5) * CELL, (Math.floor(index / COLUMNS) + .53) * CELL, CELL * .8);
  }
  sheet = new T.CanvasTexture(canvas);
  sheet.name = 'car:race-numbers';
  sheet.format = T.RedFormat;
  sheet.flipY = false;
  sheet.anisotropy = 8;
  return sheet;
}

let tables = null;
const table = () => tables ??= {
  plan: Array.from({ length: LIVERY_COUNT }, (_, i) => { const l = Object.values(LIVERIES)[i], c = new T.Color(l.ink); return new T.Vector4(c.r, c.g, c.b, PATTERNS.indexOf(l.pattern)); }),
};

/** The instance color of a pack car: its paint, and its driver's livery in whole twos over the red. */
export function liveryColor(paint, key) {
  const color = new T.Color(paint), l = liveryOf(key);
  if (l && liveriesOn) color.r += 2 * (l.index + 1);
  return color;
}

const VERTEX_PARS = /* glsl */ `
uniform mat4 lvToCar;
uniform float lvCar;             // the livery plus one; 0: plain paint
uniform vec4 lvPlan[${LIVERY_COUNT}]; // second color, pattern
varying vec3 vLv;
flat varying float vLvCar;
flat varying vec4 vLvPlan;
`;
const FRAGMENT_PARS = /* glsl */ `
uniform sampler2D lvNumbers;
uniform vec4 lvDoor, lvRear;
uniform vec3 lvTop;
uniform float lvSill;
varying vec3 vLv;
flat varying float vLvCar;
flat varying vec4 vLvPlan;
float lvDisc = 0.0;
float lvIn(float d, float w) { return 1.0 - smoothstep(-w, w, d); }        // inside where d < 0
float lvLine(float x, float half_, float w) { return lvIn(abs(x) - half_, w); }
`;
const FRAGMENT = /* glsl */ `
#include <color_fragment>
if (vLvCar > 0.5) {
  vec3 p = vLv;
  vec3 fw = fwidth(p) * 0.75 + 1e-4;
  float flank = lvIn(lvDoor.w - abs(p.x), fw.x), ink = 0.0;
  int style = int(vLvPlan.w + 0.5);
  if (style == 0) ink = lvLine(abs(p.x) - 0.2, 0.1, fw.x);
  else if (style == 1) ink = max(lvLine(p.x, 0.24, fw.x), lvLine(abs(p.x) - 0.33, 0.025, fw.x));
  else if (style == 2) ink = max(lvLine(p.x + 0.36, 0.17, fw.x), lvLine(p.x + 0.13, 0.025, fw.x));
  else if (style == 3) {
    float s = p.z - (p.y - 0.5) * 0.75 - lvDoor.x - lvDoor.z;  // slanted: leans to the back as it goes up
    float w = fw.z + fw.y;
    ink = flank * max(lvLine(s - 0.32, 0.13, w), max(lvLine(s - 0.58, 0.07, w), lvLine(s - 0.75, 0.035, w)));
  }
  else if (style == 4) ink = flank * max(lvLine(p.y - lvSill, 0.1, fw.y), lvLine(p.y - lvSill - 0.15, 0.02, fw.y));
  else if (style == 5) ink = lvIn(lvDoor.x + lvDoor.z + 0.35 + (p.y - 0.5) * 0.6 - p.z, fw.z + fw.y);
  else {
    vec2 q = vec2(p.z, p.y - lvSill) / 0.11;
    vec2 e = max(fw.zy / 0.11, 1e-3);
    vec2 tri = (abs(fract((q - 0.5 * e) * 0.5) - 0.5) - abs(fract((q + 0.5 * e) * 0.5) - 0.5)) * 2.0 / e; // (a filtered checkerboard)
    ink = flank * lvLine(p.y - lvSill, 0.11, fw.y) * (0.5 - 0.5 * tri.x * tri.y);
  }
  vec3 dirt = vec3(1.0); // (the car's own picture lies over the second color too: seams, dust, and on the far body the wheels and windows)
  #ifdef USE_MAP
    dirt = vec3(dot(sampledDiffuseColor.rgb, vec3(0.3333)));
  #endif
  vec3 painted = mix(diffuseColor.rgb, vLvPlan.rgb * dirt, ink);
  // the discs: each one is a flat picture thrown on the car from one side
  vec2 at = vec2(9.0);
  float r = 1.0;
  if (p.z > lvRear.w && length((p.xy - lvRear.xy) / lvRear.z) < 1.2) { r = lvRear.z; at = vec2(p.x - lvRear.x, p.y - lvRear.y) / r; }
  else if (p.y > lvTop.z) { r = lvTop.y; at = vec2(p.x, lvTop.x - p.z) / r; }
  else if (abs(p.x) > lvDoor.w) { r = lvDoor.z; at = vec2(-sign(p.x) * (p.z - lvDoor.x), p.y - lvDoor.y) / r; }
  float n = vLvCar - 1.0, edge = max(fw.x, max(fw.y, fw.z)) / r, d = length(at);
  if (d < 1.2) {
    lvDisc = lvIn(d - 1.0, edge);
    vec2 cells = vec2(${COLUMNS}.0, ${ROWS}.0), st = clamp(vec2(at.x, -at.y) * 0.62 + 0.5, 0.01, 0.99);
    vec2 cell = vec2(mod(n, cells.x), floor(n / cells.x));
    float size = max(length(dFdx(vLv)), length(dFdy(vLv))) * 0.62 / r;
    float digit = textureGrad(lvNumbers, (cell + st) / cells, vec2(size, 0.0) / cells, vec2(0.0, size) / cells).r;
    vec3 disc = mix(vec3(0.86, 0.86, 0.84), vec3(0.012), max(smoothstep(0.3, 0.7, digit), lvLine(d - 0.93, 0.025, edge)));
    painted = mix(painted, disc * dirt, lvDisc);
  }
  diffuseColor.rgb = painted;
}`;

/**
 * Let one paint material show a livery. `toCar`: the matrix from the mesh's frame to the car's (fixed), or with `world`
 * from the world to the car's (kept up by the car's view). `model`: whose places the discs take. Idempotent.
 */
export function liveryPaint(material, { model, toCar, world = false }) {
  if (!liveriesOn || material.userData.fcLivery) return material;
  const places = placesOf(model), before = material.onBeforeCompile, own = Object.hasOwn(material, 'onBeforeCompile'), oldKey = own ? material.customProgramCacheKey() : '';
  const uniforms = {
    lvToCar: { value: toCar }, lvCar: { value: 0 }, lvPlan: { value: table().plan }, lvNumbers: { value: numberSheet() },
    lvDoor: { value: new T.Vector4(...places.door) }, lvTop: { value: new T.Vector3(...places.top) }, lvRear: { value: new T.Vector4(...places.rear) }, lvSill: { value: places.sill },
  };
  material.userData.fcLivery = uniforms.lvCar;
  material.onBeforeCompile = function (shader, renderer) {
    if (own) before.call(this, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>' + VERTEX_PARS)
      .replace('#include <color_vertex>', `#include <color_vertex>
      vLvCar = lvCar;
      #ifdef USE_INSTANCING_COLOR
        vLvCar = floor(instanceColor.r * 0.5);
        if (vLvCar > 0.5) vColor.r *= (instanceColor.r - 2.0 * vLvCar) / instanceColor.r;
      #endif
      vLvPlan = lvPlan[int(max(vLvCar - 1.0, 0.0))];`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
      vLv = (lvToCar * ${world ? 'modelMatrix * ' : ''}vec4(transformed, 1.0)).xyz;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>' + FRAGMENT_PARS)
      .replace('#include <color_fragment>', FRAGMENT)
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor *= 1.0 - lvDisc;')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.35, lvDisc);')
      // (a number board glows a little in the dark, as the lit ones of night races do)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * lvDisc * fcNight * 0.22;');
  };
  material.customProgramCacheKey = () => oldKey + '|livery-1' + (world ? '-world' : '');
  material.needsUpdate = true;
  return material;
}
/** Show the livery of a race key on a paint made by liveryPaint; null: plain paint. */
export function setLivery(material, key) {
  if (material.userData.fcLivery) material.userData.fcLivery.value = key ? (liveryOf(key)?.index ?? -1) + 1 : 0;
}
/** Make the paint of a cloned fleet car (each paint mesh with a material of its own) ready for liveries. Returns set(key). */
export function liveryBody(root, model) {
  const paints = [];
  if (liveriesOn) {
    root.updateMatrixWorld(true);
    const inverse = root.matrixWorld.clone().invert();
    root.traverse((o) => { if (o.isMesh && o.material.name === 'paint') paints.push(liveryPaint(o.material, { model, toCar: new T.Matrix4().multiplyMatrices(inverse, o.matrixWorld) })); });
  }
  return (key) => { for (const m of paints) setLivery(m, key); };
}
