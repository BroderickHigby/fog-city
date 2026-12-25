// Bushes seen close to: leaf sprays round a mound, for wild hills (twin-peaks/) and planted beds (city-parks/).
import * as T from 'three';
import { hash } from '../wild-hill/rules.mjs';

/**
 * A bush: `sprays` leaf sprays round a mound of radius 1.3 and height 1; the shader cuts each into leaves. With
 * `core` a dark dome fills it, for a place where no other mound stands inside (Twin Peaks has the scrub's own).
 */
export function bushGeometry(sprays = 300, core = false) {
  const position = [], normal = [], shade = [], spray = [];
  for (let i = 0; i < sprays; i++) {
    const a = i * 2.39996, v = (i + 0.5) / sprays, r = Math.sqrt(1 - v * v) * (0.86 + 0.3 * hash(i, 1, 21)), up = v * (0.8 + 0.34 * hash(i, 2, 21));
    // Lumpy, as several stems grow: the mound bulges five ways.
    const bulge = 0.84 + 0.16 * Math.sin(a * 5 + v * 4), c = [Math.cos(a) * r * 1.3 * bulge, up * bulge, Math.sin(a) * r * 1.3 * bulge], n = [Math.cos(a) * r, 0.35 + up, Math.sin(a) * r], l = Math.hypot(...n);
    const turn = hash(i, 3, 21) * 6.283, tip = [n[0] / l + Math.cos(turn) * 0.7, n[1] / l + 0.5, n[2] / l + Math.sin(turn) * 0.7], s = (0.14 + 0.06 * hash(i, 4, 21)) * Math.sqrt(300 / sprays);
    const across = [Math.cos(turn + 1.57) * s * 0.62, 0.3 * s * (hash(i, 5, 21) - 0.5), Math.sin(turn + 1.57) * s * 0.62];
    const at = (u, t) => c.map((q, k) => q + tip[k] * s * (t * 1.5 - 0.6) + across[k] * u);
    for (const [u, t] of [[-1, 0], [1, 0], [1, 1], [-1, 0], [1, 1], [-1, 1]]) { position.push(...at(u, t)); normal.push(...n.map((q) => q / l)); shade.push((0.45 + 0.65 * up) * (0.75 + 0.5 * hash(i, 6, 21))); spray.push(u, t); }
  }
  if (core) for (let k = 0; k < 9; k++) {
    const P = (a, v) => [Math.cos(a) * Math.sqrt(1 - v * v) * 1.02, v * 0.8, Math.sin(a) * Math.sqrt(1 - v * v) * 1.02], a = k / 9 * Math.PI * 2, b = (k + 1) / 9 * Math.PI * 2;
    for (const p of [P(a, 0), P(a, 0.6), P(b, 0), P(b, 0), P(a, 0.6), P(b, 0.6), P(a, 0.6), [0, 0.8, 0], P(b, 0.6)]) { position.push(...p); normal.push(p[0], 0.4 + p[1], p[2]); shade.push(0.22 + 0.3 * p[1]); spray.push(0, 0); }
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(position, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(normal, 3)); g.setAttribute('shade', new T.Float32BufferAttribute(shade, 1)); g.setAttribute('spray', new T.Float32BufferAttribute(spray, 2));
  return g;
}
/** Leaves for bushes seen out to `reach`: past it they draw in, so that a mound or the ground takes over. */
export function bushMaterial(reach, { gone = false } = {}) {
  const material = new T.MeshStandardMaterial({ name: 'landscape:bush', roughness: 1, metalness: 0, side: T.DoubleSide });
  material.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float shade;\nattribute vec2 spray;\nvarying float vShade;\nvarying vec2 vSpray;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vShade = shade; vSpray = spray;
        // Past the reach the leaves draw into the mound under them (golden-gate-set/planting.js), or, for a park, into the ground.
        transformed *= 1. - ${gone ? '1.' : '.3'} * smoothstep(${(reach * (gone ? 0.8 : 0.6)).toFixed(1)}, ${reach.toFixed(1)}, distance((modelMatrix * instanceMatrix * vec4(0., 0., 0., 1.)).xyz, cameraPosition));`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vShade;\nvarying vec2 vSpray;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        // Six pairs of small leaves up a stem. From far the gaps close, so a spray never flickers.
        float leafPixel = max(length(dFdx(vSpray)), length(dFdy(vSpray))), rowAt = vSpray.y * 6. - abs(vSpray.x) * .9;
        vec2 leaf = vec2((abs(vSpray.x) - .46) / .5, (fract(rowAt) - .5) / .4);
        float cut = length(leaf) - 1.;
        cut = max(min(cut, (abs(vSpray.x) - .07) * 6.), (abs(vSpray.x) - 1.25 * sqrt(max(0., 1. - vSpray.y))) * 2.);
        if (cut > smoothstep(.06, .3, leafPixel) * .9) discard;
        diffuseColor.rgb *= vShade * (.72 + .5 * fract(floor(rowAt) * .618 + step(0., vSpray.x) * .37)) * (1.12 - .3 * clamp(length(leaf), 0., 1.));`)
      .replace('#include <normal_fragment_begin>', 'float faceDirection = gl_FrontFacing ? 1. : -1.;\nvec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;');
  };
  material.customProgramCacheKey = () => 'landscape-bush-v1-' + reach + gone;
  return material;
}
