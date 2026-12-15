// The player cab's exterior finish: the values the cab's own GLB materials get in vehicle.js, kept
// here as plain data so Node can check them (vehicle.js itself imports Vite-only asset URLs).
//
// Paint. A car's finish is two layers: a pigmented base coat that scatters light softly, and a clear
// lacquer over it that reflects like glass (index 1.5, 4 % head-on, a mirror at grazing angles). A
// new car's lacquer is polished to a roughness of a few hundredths, so the sky and the street read
// crisply in the deck and doors; the base under it is much rougher (0.3 to 0.5), a soft glow of
// colour round each highlight. The cab had both layers at a similar middling roughness (base 0.29,
// lacquer 0.12, which three samples from a blurred mip of the reflection: about 5.5 of 7), the
// single soft sheen that reads as plastic. A lacquer at three's floor (0.0525 plus the surface's own
// curvature term) samples the sharpest mip of the cab's 512 px reflection. Only uniform values
// change: the paint's program (clear coat, and the stock taxi's thin film in progress/apply-loadout.js)
// stays the one it was.
export const PAINT_FINISH = Object.freeze({
  // A touch of metal keeps the stock gold's warm specular (the livery's ORM map has blue = 1 on the paint).
  metalness: 0.16,
  // Scales the livery's roughness channel (about 0.78 on the panels): a base coat near 0.33.
  roughness: 0.42,
  // A full lacquer layer (three's Burley clear coat takes its share of the light from the base).
  clearcoat: 1,
  // At three's floor: the sharpest mip of the 128 px reflection cube (no extra sparkle: the floor and
  // the curvature term keep the sun's glint a few pixels wide on the moving car).
  clearcoatRoughness: 0.05,
});

/** three's lowest roughness (lights_physical_fragment: the base mip of a 256 px cube). */
export const THREE_MIN_ROUGHNESS = 0.0525;

/** Give the cab's `paint` material (a MeshPhysicalMaterial from the GLB's clear coat) its two layers. */
export function finishPaint(material) {
  material.metalness = PAINT_FINISH.metalness;
  material.roughness = PAINT_FINISH.roughness;
  material.clearcoat = PAINT_FINISH.clearcoat;
  material.clearcoatRoughness = PAINT_FINISH.clearcoatRoughness;
  return material;
}

// Wheels under their arches. A wheel tucked into its wheel well sees the well's dark lining and the
// car above, not the sky: the tread's crown gets a sliver of sky through the outboard gap, a tread
// face at hub height about half, the outer face's rim edge loses only what the fender lip takes. The
// sun's share is the shadow map's; this is the sky's share (three's indirect diffuse and the
// reflection: the alloy's upper spokes mirrored bright sky inside a dark arch). The wheels' baked
// ambient occlusion spins with the wheel, so it cannot hold this.
//
// Everything comes from the wheel's own model matrix: its origin is the hub (cab contract: wheels
// spin about local +X with the origin at the hub), so the offset from the hub in world axes, less its
// part along the axle, gives the height round the wheel whatever the spin. No uniform, no per-frame
// work. Up is the world's: a tumbling car is a moment, not a look.
export const ARCH_SHADE = Object.freeze({
  // occluded share of the sky on the tread: 0 at the contact patch side, `crown` at the top
  crown: 0.8, treadFrom: -0.7, treadTo: 0.85,
  // on the outer face (sidewall and alloy face): the fender lip's share at the top, near the rim edge
  face: 0.35, faceFrom: -0.2, faceTo: 1.0, faceInner: 0.08, faceOuter: 0.3,
});
export const ARCH_MATERIALS = Object.freeze(['tyre', 'rim']);
export const ARCH_CACHE_KEY = 'fc-wheel-arch-v1';

const archVertex = /* glsl */ `#include <begin_vertex>
{
  // (the wheel's origin is its hub: offsets in world axes, without the part along the axle)
  vec3 fcArm = mat3(modelMatrix) * transformed;
  vec3 fcAxle = modelMatrix[0].xyz * inversesqrt(max(dot(modelMatrix[0].xyz, modelMatrix[0].xyz), 1e-12));
  vec3 fcRadial = fcArm - dot(fcArm, fcAxle) * fcAxle;
  float fcRadius = length(fcRadial);
  vec3 fcNormal = mat3(modelMatrix) * objectNormal;
  float fcSide = abs(dot(fcNormal, fcAxle)) * inversesqrt(max(dot(fcNormal, fcNormal), 1e-12));
  vFcArch = vec3(fcRadial.y / max(fcRadius, 0.02), fcSide, fcRadius);
}`;

const s = ARCH_SHADE, f = (v) => v.toFixed(3);
const archFragment = /* glsl */ `#include <aomap_fragment>
{
  // vFcArch: x up round the wheel (-1 contact patch .. 1 crown), y how much the surface faces along the axle, z metres from the axle
  float fcTread = ${f(s.crown)} * smoothstep(${f(s.treadFrom)}, ${f(s.treadTo)}, vFcArch.x);
  float fcLip = ${f(s.face)} * smoothstep(${f(s.faceFrom)}, ${f(s.faceTo)}, vFcArch.x) * smoothstep(${f(s.faceInner)}, ${f(s.faceOuter)}, vFcArch.z);
  float fcSky = 1.0 - mix(fcTread, fcLip, smoothstep(0.35, 0.9, vFcArch.y));
  reflectedLight.indirectDiffuse *= fcSky;
  reflectedLight.indirectSpecular *= fcSky;
}`;

/** Patch a cab wheel material (`tyre` or `rim`) so the sky's light falls off under its arch. Idempotent. */
export function shadeWheelArch(material) {
  if (material.userData.fcArch) return material;
  material.userData.fcArch = true;
  const before = material.onBeforeCompile;
  material.onBeforeCompile = function (shader, renderer) {
    before?.call(this, shader, renderer);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vFcArch;')
      .replace('#include <begin_vertex>', archVertex);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vFcArch;')
      .replace('#include <aomap_fragment>', archFragment);
  };
  material.customProgramCacheKey = () => ARCH_CACHE_KEY;
  material.needsUpdate = true;
  return material;
}

/**
 * The materials of `model` to shade under the arches: `tyre` and `rim` where every mesh that uses
 * them sits under a `wheel_*` node (the sedan's rubber and trim also dress its bumpers, so they stay).
 */
export function wheelArchMaterials(model) {
  const inWheel = new Map();
  model.traverse((o) => {
    if (!o.isMesh) return;
    let wheel = false;
    for (let p = o; p && !wheel; p = p.parent) wheel = /^wheel_/.test(p.name);
    for (const material of [o.material].flat()) {
      if (!ARCH_MATERIALS.includes(material?.name)) continue;
      inWheel.set(material, (inWheel.get(material) ?? true) && wheel);
    }
  });
  return [...inWheel].filter(([, only]) => only).map(([material]) => material);
}

/** The arch falloff in JS, the same numbers as the shader (for tests and tuning). */
export function archSky(up, side, radius) {
  const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const tread = s.crown * smooth(s.treadFrom, s.treadTo, up);
  const lip = s.face * smooth(s.faceFrom, s.faceTo, up) * smooth(s.faceInner, s.faceOuter, radius);
  const w = smooth(0.35, 0.9, side);
  return 1 - (tread + (lip - tread) * w);
}
