// Material roles for the street fleet's family models. The family GLBs name materials by
// palette colour, not by part ("glass.013" is a bumper, the windows are "metal.026"), so each
// material gets a role from where it sits and what colour it is, then a truer finish.
// Pure three.js, no DOM: fleet.spec-node.mjs runs it in Node.
import * as T from 'three';
import { streetShine } from '../car-finish/street-shine.js';

/** Cast wheels: bright metal, darker in the gaps. The files' near-white, half-metal finish read as flat plastic. */
export const ALLOY = Object.freeze({ color: Object.freeze([.8, .81, .83]), metalness: .7, roughness: .3 });
export const PLAIN_FINISH = Object.freeze({ roughness: .22, metalness: .36 });

// All views of a street car should reflect the same light when the driver gets in.
// The roughness map scales the base finish. The clear coat adds a sharper reflection.
export function fleetPaint(source) {
  const paint = source.clone();
  // The mapped bodies already encode roughness and metal content. The
  // texture-free starters need a tight highlight in a single layer.
  paint.roughness = paint.roughnessMap ? .28 : PLAIN_FINISH.roughness;
  if (!paint.metalnessMap) paint.metalness = PLAIN_FINISH.metalness;
  if (paint.isMeshPhysicalMaterial) {
    paint.ior = 1.56;
    paint.clearcoatRoughness = .08;
  }
  return streetShine(paint); // (the street sliding over the clear coat; not on Low)
}

const done = new WeakSet();
export const isRefined = (mat) => done.has(mat);
const lum = (c) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;

function inWheel(o) {
  for (let p = o; p; p = p.parent) if (/^wheel/.test(p.name)) return true;
  return false;
}

/** Role of each material in one family model, by triangle-weighted vote. */
export function classifyFamily(root, heightM) {
  root.updateMatrixWorld(true);
  const toRoot = new T.Matrix4().copy(root.matrixWorld).invert();
  const votes = new Map();
  const box = new T.Box3(),
    m = new T.Matrix4();
  root.traverse((o) => {
    if (!o.isMesh) return;
    const mat = o.material,
      name = mat.name;
    box.setFromBufferAttribute(o.geometry.attributes.position).applyMatrix4(m.multiplyMatrices(toRoot, o.matrixWorld));
    const c = mat.color,
      l = lum(c);
    let role;
    if (name.startsWith('light_taillight')) role = 'tail';
    else if (name.startsWith('light_headlight')) role = 'head';
    else if (name === 'paint') role = 'paint';
    else if (root.userData.authored) role = name === 'fleet_glass' ? 'glass' : name;
    else if (inWheel(o)) role = l < 0.1 ? 'tyre' : 'rim';
    else if (c.b >= c.r && l > 0.28 && box.min.y > 0.42 * heightM && box.max.y - box.min.y > 0.08) role = 'glass';
    else role = 'trim';
    const tris = (o.geometry.index?.count ?? o.geometry.attributes.position.count) / 3;
    const v = votes.get(mat) ?? votes.set(mat, {}).get(mat);
    v[role] = (v[role] ?? 0) + tris;
  });
  const roles = new Map();
  for (const [mat, v] of votes) roles.set(mat, Object.entries(v).sort((a, b) => b[1] - a[1])[0][0]);
  return roles;
}

const desaturate = (c, amount) => {
  const l = lum(c);
  return c.setRGB(c.r + (l - c.r) * amount, c.g + (l - c.g) * amount, c.b + (l - c.b) * amount);
};

/** Give one shared family material the finish of its role. Idempotent. */
export function refineMaterial(mat, role, env) {
  if (done.has(mat)) return;
  done.add(mat);
  mat.userData.fcRole = role;
  const reflect = (k) => {
    if (!env) return;
    mat.envMap = env;
    mat.envMapIntensity = k;
  };
  switch (role) {
    case 'glass':
      if (mat.name === 'fleet_glass') { reflect(.37); break; }
      // tinted laminated glass: dark, glossy, reflecting the sky at grazing angles
      mat.color.setRGB(0.016, 0.021, 0.027);
      mat.metalness = 0;
      mat.roughness = 0.05;
      reflect(1.1);
      break;
    case 'rim':
      desaturate(mat.color, 0.85).multiplyScalar(0.95);
      mat.metalness = 0.85;
      mat.roughness = 0.3;
      reflect(0.8);
      break;
    case 'alloy':
      mat.color.setRGB(...ALLOY.color);
      mat.metalness = ALLOY.metalness;
      mat.roughness = ALLOY.roughness;
      reflect(0.8);
      break;
    case 'tyre':
      mat.color.setRGB(0.028, 0.028, 0.03);
      mat.metalness = 0;
      mat.roughness = 0.92;
      break;
    case 'trim': {
      // unpainted plastic and rubber: the palette's blue cast read as purple metal
      const light = lum(mat.color) > 0.5;
      desaturate(mat.color, 0.8).multiplyScalar(light ? 0.92 : 0.5);
      mat.metalness = light ? 0.2 : 0.08;
      mat.roughness = light ? 0.4 : 0.58;
      break;
    }
    case 'tail':
      mat.color.setRGB(0.3, 0.012, 0.008);
      mat.metalness = 0.06;
      mat.roughness = 0.15;
      mat.emissiveIntensity = 0; // parked: switched off
      break;
    case 'head':
      mat.color.setRGB(0.74, 0.75, 0.72);
      mat.metalness = 0.35;
      mat.roughness = 0.08;
      mat.emissive.setRGB(1, 0.9, 0.72);
      mat.emissiveIntensity = 0;
      reflect(0.9);
      break;
    default:
      return;
  }
  mat.needsUpdate = true;
}
