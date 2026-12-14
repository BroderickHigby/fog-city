// Lamp lenses drawn on the existing lens geometry. A shader patch adds the moulded optics a
// real lens has: pillow cells on the tail and reverse lenses, horizontal ribs on the red
// reflector panel, and a bright filament core when the stop lamp is lit. It needs no UVs and
// no new mesh: the pattern comes from the lens's own model-frame position.
import * as T from 'three';

export const MAX_BULBS = 6;
const FAR = new T.Vector4(1e4, 1e4, 1e4, 1e-3);

const KINDS = {
  led: {cell:.006, core:[.82,.93,1], peak:[.97,.99,1]},
  guide: {cell:.004, core:[0,0,0], peak:[0,0,0]},
  stop: {cell:.007, core:[0,0,0], peak:[0,0,0]},
  // red stop/tail lens over a reflector
  tail: { cell: 0.016, low: 0.7, high: 1.08, seamRough: 0.26, core: [0.85, 0.045, 0.02], peak: [0.42, 0.16, 0.1] },
  // clear reverse lens over a chrome reflector
  reverse: { cell: 0.011, low: 0.78, high: 1.06, seamRough: 0.2, core: [0.7, 0.64, 0.54], peak: [0.3, 0.3, 0.28] },
  // fluted clear glass over a sealed-beam reflector
  head: { cell: 0.013, low: 0.78, high: 1.05, seamRough: 0.2, core: [0.7, 0.64, 0.54], peak: [0.3, 0.3, 0.28] },
  // ribbed red retro-reflector (no lamp behind it)
  reflector: { cell: 0.0075, low: 0.55, high: 1.3, seamRough: 0.38, core: [0, 0, 0], peak: [0, 0, 0] },
};

// The crossover's clear cover sits over two projectors and a pair of
// wraparound guides per side. Their centres travel with the authored cab.
export function fitHeadlight(material, points, led) {
  const bulbs = (led ? [1] : [-1, 1]).flatMap(side => points.map(([x, y, z, r]) => new T.Vector4(side * x, y, z, r)));
  material.color.setRGB(.46, .48, .50);
  material.metalness = .48;
  material.roughness = .16;
  return patchLens(material, led ? 'led' : 'head', { bulbs });
}

/**
 * Patch a MeshStandardMaterial so it draws a moulded lens. `toModel` maps the mesh's local
 * frame to the vehicle's model frame (metres), so cells keep their size on quantized meshes.
 * `bulbs` are model-frame Vector4s (x, y, z, radius). Returns the uniforms to drive:
 * `uCore` (0..1) adds the hot filament core.
 */
export function patchLens(material, kind, { toModel = new T.Matrix4(), bulbs = [] } = {}) {
  const k = KINDS[kind];
  const list = Array.from({ length: MAX_BULBS }, (_, i) => (bulbs[i] ? bulbs[i].clone() : FAR.clone()));
  const uniforms = {
    uCore: { value: 0 },
    uCell: { value: k.cell },
    uLensToModel: { value: toModel.clone() },
    uBulbs: { value: list },
    uCoreTint: { value: new T.Vector3(...k.core) },
    uPeakTint: { value: new T.Vector3(...k.peak) },
  };
  // Plain data, so a material.clone() (which copies userData but not onBeforeCompile) can be
  // patched again with relens().
  material.userData.lensSpec = { kind, toModel: toModel.toArray(), bulbs: list.map((b) => b.toArray()) };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nuniform mat4 uLensToModel;\nvarying vec3 vLensPos;\nvarying vec3 vLensNormal;',
      )
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvLensPos = (uLensToModel * vec4(position, 1.0)).xyz;\nvLensNormal = mat3(uLensToModel) * normal;',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uCore;
uniform float uCell;
uniform vec4 uBulbs[${MAX_BULBS}];
uniform vec3 uCoreTint;
uniform vec3 uPeakTint;
varying vec3 vLensPos;
varying vec3 vLensNormal;`,
      )
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n' + lensChunk(kind, k));
  };
  material.customProgramCacheKey = () => 'fc-lens-' + kind;
  material.needsUpdate = true;
  return uniforms;
}

/** Patch a clone of a lens material the same way as its source. Returns null if it had no lens. */
export function relens(material) {
  const spec = material.userData.lensSpec;
  if (!spec) return null;
  return patchLens(material, spec.kind, {
    toModel: new T.Matrix4().fromArray(spec.toModel),
    bulbs: spec.bulbs.map((b) => new T.Vector4().fromArray(b)),
  });
}

function lensChunk(kind, k) {
  if (kind === 'led') {
    // The guide crosses the top of each 38 mm dome, a few millimetres
    // nearer the nose. Separate it in depth so the light pipe stays lit.
    return `{
      vec3 p = vec3(abs(vLensPos.x), vLensPos.yz);
      vec3 a = p - uBulbs[0].xyz;
      vec3 b = p - uBulbs[1].xyz;
      vec3 offset = dot(a,a) < dot(b,b) ? a : b;
      float radius = length(offset.xy);
      float aa = max(.0006, .55 * fwidth(radius));
      float dome = smoothstep(.0002, .002, offset.z) * (1.0 - smoothstep(.020, .022, radius));
      float beam = 1.0 - smoothstep(.010 - aa, .010 + aa, radius);
      float rim = 1.0 - smoothstep(.001, .0018 + aa, abs(radius - .016));
      float line = (p.x - .48 * p.z) / uCell;
      float ribs = cos(line * 6.2831853) * (1.0 - smoothstep(.18, .55, fwidth(line)));
      diffuseColor.rgb *= mix(.68 + .18 * ribs, .06 + .4 * rim, dome);
      roughnessFactor = mix(.14, .075, dome);
      vec3 guide = uCoreTint * (2.6 + .6 * ribs + .55 * uCore);
      vec3 projector = uCoreTint * (.45 * rim + .065 * beam) + uPeakTint * beam * 6.0 * uCore;
      totalEmissiveRadiance = mix(guide, projector, dome);
    }`;
  }
  if (kind === 'guide' || kind === 'stop') {
    // Prisms stay continuous across the curved polycarbonate face. Fade the
    // microstructure before it becomes subpixel in a moving chase camera.
    return `{
      float across = (abs(vLensPos.x) + .45 * (2.35 - vLensPos.z)) / uCell;
      float aa = 1.0 - smoothstep(.18, .55, fwidth(across));
      float facet = .5 + .5 * aa * cos(across * 6.2831853);
      diffuseColor.rgb *= .79 + .32 * facet;
      roughnessFactor = clamp(roughnessFactor + .065 * (1.0 - facet), .10, .45);
      ${kind === 'guide' ? 'totalEmissiveRadiance *= .94 + .10 * facet;' : `
      float x = abs(vLensPos.x);
      float cell = x < .16 ? x / .0307 : (x - .406 - .01475) / .035 + .5;
      float chamber = .5 - .5 * cos(cell * 6.2831853);
      chamber = mix(chamber, .5, smoothstep(.2,.62,fwidth(cell)));
      totalEmissiveRadiance *= (.42 + .73 * chamber) * (.83 + .30 * facet);
      `}

    }`;
  }
  const ribbed = kind === 'reflector';
  return `{
  vec3 ln = normalize(vLensNormal);
  vec3 an = abs(ln);
  // the lens plane: rear and front faces use x-y, the wrap-round sides use z-y
  vec2 lc = an.z >= an.x ? vLensPos.xy : vLensPos.zy;
  vec2 cell = lc / uCell;
  ${kind === 'head' ? 'cell *= vec2(1.30, 0.48);' : ''}
  vec2 w = fwidth(cell);
  float aa = 1.0 - smoothstep(0.22, 0.6, max(w.x, w.y));
  ${
    ribbed
      ? `float rib = 0.5 + 0.5 * cos(cell.y * 6.28318);
  float pillow = mix(0.5, rib, aa);
  float dome = pillow;`
      : `vec2 f = fract(cell) - 0.5;
  float pillow = mix(0.82, 1.0 - smoothstep(0.34, 0.5, max(abs(f.x), abs(f.y))), aa);
  float dome = mix(0.63, 1.0 - 2.2 * dot(f, f), aa);`
  }
  // each moulded cell catches the light a little differently
  float jitter = fract(sin(dot(floor(cell), vec2(12.9898, 78.233))) * 43758.5453);
  diffuseColor.rgb *= mix(${k.low.toFixed(3)}, ${k.high.toFixed(3)}, pillow) * (0.9 + 0.16 * dome) * (1.0 + (jitter - 0.5) * 0.18 * aa);
  roughnessFactor = mix(${k.seamRough.toFixed(3)}, roughnessFactor, pillow);
  float near = 0.0;
  ${kind === 'head' ? 'vec2 reflector = vec2(10.0);' : ''}
  for (int i = 0; i < ${MAX_BULBS}; i++) {
    vec3 d = (vLensPos - uBulbs[i].xyz) / uBulbs[i].w;
    near = max(near, exp(-dot(d, d) * 1.3));
    ${kind === 'head' ? 'if (dot(d.xy, d.xy) < dot(reflector, reflector)) reflector = d.xy;' : ''}
  }
  ${kind === 'head' ? `
    // The concave reflector throws a bright crescent beneath the bulb and retains a dark upper rim.
    float bowl = length(reflector * vec2(0.72, 0.92));
    float ring = 1.0 - smoothstep(0.05, 0.35, abs(bowl - 0.85));
    float lower = 1.0 - smoothstep(-0.65, 0.35, reflector.y);
    diffuseColor.rgb *= 0.55 + 0.3 * lower + 0.22 * dome + 0.63 * ring * lower;
    totalEmissiveRadiance += uCore * vec3(0.48, 0.36, 0.20) * ring * lower;
  ` : ''}
  totalEmissiveRadiance *= (0.5 + 0.5 * near) * (0.78 + 0.22 * dome) * mix(0.76, 1.0, pillow);
  // the lit filament: brighter red round the bulb, a small near-white centre
  float n2 = near * near;
  totalEmissiveRadiance += uCore * (n2 * (0.6 + 0.4 * dome) * uCoreTint + n2 * n2 * n2 * uPeakTint);
}`;
}

/**
 * Bulbs for a lens mesh: one per separate lens section (the gaps between sections are the
 * housing walls). Works on any indexed or plain geometry; positions go through `toModel`.
 */
export function lensBulbs(geometry, toModel, keepTriangle = () => true) {
  const pos = geometry.attributes.position,
    index = geometry.index;
  const count = index ? index.count : pos.count;
  const a = new T.Vector3(),
    b = new T.Vector3(),
    c = new T.Vector3(),
    n = new T.Vector3(),
    e1 = new T.Vector3(),
    e2 = new T.Vector3();
  const spans = [];
  for (let t = 0; t < count; t += 3) {
    const ia = index ? index.getX(t) : t,
      ib = index ? index.getX(t + 1) : t + 1,
      ic = index ? index.getX(t + 2) : t + 2;
    a.fromBufferAttribute(pos, ia).applyMatrix4(toModel);
    b.fromBufferAttribute(pos, ib).applyMatrix4(toModel);
    c.fromBufferAttribute(pos, ic).applyMatrix4(toModel);
    if (!keepTriangle(a, b, c)) continue;
    n.crossVectors(e1.subVectors(b, a), e2.subVectors(c, a));
    const area = n.length() / 2;
    if (area < 1e-7) continue;
    n.normalize();
    const rear = Math.abs(n.z) >= Math.abs(n.x);
    const u = (p) => (rear ? p.x : p.z);
    spans.push({
      key: (a.x + b.x + c.x > 0 ? 'R' : 'L') + (rear ? (n.z > 0 ? '+z' : '-z') : '|x'),
      lo: Math.min(u(a), u(b), u(c)),
      hi: Math.max(u(a), u(b), u(c)),
      area,
      centre: new T.Vector3().add(a).add(b).add(c).multiplyScalar(1 / 3),
      normal: n.clone(),
      rear,
    });
  }
  const groups = new Map();
  for (const s of spans) (groups.get(s.key) ?? groups.set(s.key, []).get(s.key)).push(s);
  const sections = [];
  for (const list of groups.values()) {
    list.sort((p, q) => p.lo - q.lo);
    let cur = null;
    for (const s of list) {
      if (cur && s.lo <= cur.hi + 0.004) {
        cur.hi = Math.max(cur.hi, s.hi);
        cur.items.push(s);
      } else sections.push((cur = { lo: s.lo, hi: s.hi, items: [s], rear: s.rear }));
    }
  }
  const total = sections.reduce((sum, s) => sum + s.items.reduce((m, i) => m + i.area, 0), 0);
  return sections
    .map((s) => {
      const area = s.items.reduce((m, i) => m + i.area, 0);
      const centre = new T.Vector3(),
        normal = new T.Vector3();
      let ylo = Infinity,
        yhi = -Infinity;
      for (const i of s.items) {
        centre.addScaledVector(i.centre, i.area / area);
        normal.addScaledVector(i.normal, i.area);
        ylo = Math.min(ylo, i.centre.y);
        yhi = Math.max(yhi, i.centre.y);
      }
      const mid = (s.lo + s.hi) / 2;
      if (s.rear) centre.x = mid;
      else centre.z = mid;
      return { centre, normal: normal.normalize(), half: Math.max(0.03, (s.hi - s.lo) / 2), area, share: area / total };
    })
    .filter((s) => s.share > 0.06)
    .sort((p, q) => q.area - p.area);
}
