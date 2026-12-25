// The square of soil around each street tree. The trunks came straight out of the concrete.
//
// One mesh holds the wells near the camera (one draw call). It is written again when the camera has moved
// STEP_M or when sidewalks stream in. Every corner takes its height from the drawn paving, also over the fold
// between the raised strip and the paving behind it, so a well never floats or sinks on a hill.
import * as T from 'three';

/** Half a well's side; the clean paving between a well and the curb line (the curb stone) or a wall; the smallest half side. Meters. */
export const HALF_M = 0.6, CURB_CLEAR_M = 0.2, WALL_CLEAR_M = 0.1, MIN_HALF_M = 0.32;
export const REACH_M = 110, MAX_WELLS = 320;
const STEP_M = 14, LOOK_FRAMES = 24, LIFT_M = 0.012, MOUND_M = 0.045, ALONG = 3, ACROSS = 4, VERTS = ALONG * ACROSS;

/**
 * The well of a trunk, or null when it does not stand in a sidewalk or has no room.
 * `paving(x, z)`: { y, seg, out, end } or null (sidewalk-back.mjs). Returns { half, points: [{ x, y, z, u, v }] }.
 */
export function wellAt(paving, x, z) {
  const at = paving(x, z);
  if (!at) return null;
  const { seg, out, end } = at, half = Math.min(HALF_M, out - CURB_CLEAR_M, end - WALL_CLEAR_M - out);
  if (half < MIN_HALF_M) return null;
  const ax = seg.dx / seg.len, az = seg.dz / seg.len, l = Math.hypot(seg.a.nx, seg.a.nz) || 1, nx = seg.a.nx / l, nz = seg.a.nz / l;
  // a row of corners on the fold, where the strip ends, keeps the soil on both planes
  const fold = seg.width - out, rows = [-half, ...(Math.abs(fold) < half - 0.05 ? (fold < 0 ? [fold, half / 2] : [-half / 2, fold]) : [-half / 3, half / 3]), half];
  const points = [];
  for (const v of rows) for (const u of [-half, 0, half]) {
    const px = x + ax * u + nx * v, pz = z + az * u + nz * v, top = paving(px, pz);
    if (!top) return null; // (the end of a strip)
    const edge = Math.max(Math.abs(u), Math.abs(v)) > half - 1e-6;
    points.push({ x: px, y: top.y + LIFT_M + (edge ? 0 : MOUND_M), z: pz, u, v });
  }
  return { half, points };
}

function soil() {
  const mat = new T.MeshStandardMaterial({ name: 'street-tree-wells', roughness: 0.96, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, side: T.DoubleSide });
  mat.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 well; varying vec3 vWell; varying vec2 vWellXZ;')
      // (wrapped: noise on a distance of kilometers loses its digits)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWell = well; vWellXZ = position.xz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', /* glsl */ `#include <common>
      varying vec3 vWell; varying vec2 vWellXZ;
      float wellHash(vec2 p) { p = fract(mod(p, 512.0) * vec2(0.12334, 0.45621)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
      float wellNoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(wellHash(i), wellHash(i + vec2(1, 0)), f.x), mix(wellHash(i + vec2(0, 1)), wellHash(i + 1.0), f.x), f.y); }`)
      .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
      {
        float px = max(length(fwidth(vWell.xy)), 1e-4), near = 1.0 - smoothstep(0.01, 0.05, px);
        float rim = vWell.z - max(abs(vWell.x), abs(vWell.y)), broad = wellNoise(vWellXZ * 2.3);
        vec3 earth = mix(vec3(0.062, 0.044, 0.030), vec3(0.125, 0.092, 0.062), broad);
        // bark chips and small stones
        vec2 chip = mat2(0.8, 0.6, -0.6, 0.8) * vWellXZ;
        float bits = wellNoise(chip * vec2(34.0, 71.0)), stones = wellNoise(vWellXZ * 58.0 + 9.0);
        earth *= 1.0 + near * ((bits - 0.5) * 1.1 + 0.9 * smoothstep(0.80, 0.90, stones));
        // weeds along the edge in some wells
        float weeds = smoothstep(0.55, 0.75, wellNoise(vWellXZ * 5.1 + 3.0)) * (1.0 - smoothstep(0.05, 0.28, rim)) * step(0.45, broad);
        earth = mix(earth, vec3(0.075, 0.115, 0.030) * (0.6 + 0.8 * bits), 0.8 * weeds);
        // the shade under the lip of the paving
        earth *= 0.55 + 0.45 * smoothstep(0.0, 0.05, rim);
        diffuseColor.rgb = earth;
      }`);
  };
  mat.customProgramCacheKey = () => 'street-tree-wells-v1';
  return mat;
}

/** `trunks(x, z, reach)`: nearest first; `paving(x, z)`; `version()`: changes when sidewalks stream in or out. */
export function createTreeWells(scene, { trunks, paving, version }) {
  const geometry = new T.BufferGeometry(), n = MAX_WELLS * VERTS;
  const attribute = (name) => { const a = new T.BufferAttribute(new Float32Array(n * 3), 3); a.setUsage(T.DynamicDrawUsage); geometry.setAttribute(name, a); return a; };
  const position = attribute('position'), normal = attribute('normal'), well = attribute('well'), index = [];
  for (let w = 0; w < MAX_WELLS; w++) for (let r = 0; r < ACROSS - 1; r++) for (let c = 0; c < ALONG - 1; c++) {
    const i = w * VERTS + r * ALONG + c;
    index.push(i, i + ALONG, i + 1, i + 1, i + ALONG, i + ALONG + 1);
  }
  geometry.setIndex(index);
  geometry.setDrawRange(0, 0);
  geometry.boundingSphere = new T.Sphere(new T.Vector3(), REACH_M + STEP_M + 40);
  for (let i = 0; i < n; i++) normal.setY(i, 1);
  const mesh = new T.Mesh(geometry, soil());
  mesh.name = 'street-tree-wells'; mesh.receiveShadow = true; mesh.matrixAutoUpdate = false; mesh.visible = false;
  scene.add(mesh);
  let lastX = Infinity, lastZ = Infinity, seen = null, wait = 0, count = 0;
  function write(x, y, z) {
    count = 0;
    for (const trunk of trunks(x, z, REACH_M)) {
      const site = wellAt(paving, trunk.x, trunk.z);
      if (!site) continue;
      site.points.forEach((p, k) => { const i = count * VERTS + k; position.setXYZ(i, p.x, p.y, p.z); well.setXYZ(i, p.u, p.v, site.half); });
      if (++count === MAX_WELLS) break;
    }
    position.needsUpdate = well.needsUpdate = true;
    geometry.setDrawRange(0, count * (ALONG - 1) * (ACROSS - 1) * 6);
    geometry.boundingSphere.center.set(x, y, z);
    mesh.visible = count > 0;
  }
  return {
    update(camera) {
      wait--;
      const moved = Math.hypot(camera.x - lastX, camera.z - lastZ), now = version();
      // Trees and sidewalks arrive a little after the camera: look again, in half a second, when either has changed.
      if (moved < REACH_M / 2 && (wait > 0 || (moved < STEP_M && now === seen))) return;
      wait = LOOK_FRAMES; seen = now; lastX = camera.x; lastZ = camera.z;
      write(camera.x, camera.y, camera.z);
    },
    info: () => ({ wells: count }),
  };
}
