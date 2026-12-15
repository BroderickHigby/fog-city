// Small, legible taxi details: a roof light with a diffuser face and its fleet number on the
// ends, and the same number in black vinyl on the trunk lid and both rear quarters. No
// company name, no brand: "TAXI" and an invented fleet number only.
import * as T from 'three';
import { roleAnisotropy } from '../look/texture-roles.mjs';
import { DecalGeometry } from 'three/addons/geometries/DecalGeometry.js';

export const FLEET_NUMBER = '417';
const INK = '#171b1d';
const FONT = '"Helvetica Neue", Helvetica, Arial, sans-serif';

function canvasTexture(w, h, draw) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  draw(canvas.getContext('2d'), w, h);
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = roleAnisotropy('prop',4);
  return map;
}

// The diffuser: warm white, a little darker at the top and bottom edges where the lamp
// behind it does not reach, with a thin amber band.
function diffuser(ctx, w, h) {
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, '#e6d3a6');
  g.addColorStop(0.18, '#f7ecd0');
  g.addColorStop(0.82, '#f7ecd0');
  g.addColorStop(1, '#dcc597');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#d9962c';
  ctx.fillRect(0, h * 0.9, w, h * 0.04);
}

function faceTexture() {
  return canvasTexture(512, 144, (ctx, w, h) => {
    diffuser(ctx, w, h);
    ctx.fillStyle = INK;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.font = `bold 104px ${FONT}`;
    ctx.letterSpacing = '10px';
    ctx.fillText('TAXI', w / 2 + 5, h * 0.79);
  });
}

function endTexture() {
  return canvasTexture(192, 152, (ctx, w, h) => {
    diffuser(ctx, w, h);
    ctx.fillStyle = INK;
    ctx.textAlign = 'center';
    ctx.font = `bold 88px ${FONT}`;
    ctx.fillText(FLEET_NUMBER, w / 2, h * 0.76);
  });
}

/**
 * Restyle vehicle.js's roof sign in place (same box, same size and position). Returns a
 * function that sets how brightly the lamp inside lights the diffuser (0..1).
 */
export function styleRoofSign(sign) {
  const face = faceTexture(),
    end = endTexture();
  const lit = (map) =>
    new T.MeshStandardMaterial({
      map,
      emissiveMap: map,
      emissive: 0xfff1d6,
      emissiveIntensity: 0,
      roughness: 0.38,
      metalness: 0,
    });
  const faceMat = lit(face),
    endMat = lit(end);
  const top = new T.MeshStandardMaterial({ color: '#efe0bb', roughness: 0.42 });
  const base = new T.MeshStandardMaterial({ color: '#1d2124', roughness: 0.6, metalness: 0.2 });
  const previous = sign.material;
  // BoxGeometry faces: +x, -x, +y, -y, +z, -z
  sign.material = [endMat, endMat, top, base, faceMat, faceMat];
  for (const m of [previous].flat()) {
    m.map?.dispose();
    m.dispose();
  }
  return (level) => {
    faceMat.emissiveIntensity = endMat.emissiveIntensity = 0.8 * level;
    top.emissive.setRGB(0.95, 0.86, 0.68).multiplyScalar(0.18 * level);
  };
}

function vinyl(text, px) {
  const width = Math.ceil(px * 0.62 * text.length + px * 0.3);
  const map = canvasTexture(width, Math.ceil(px * 1.25), (ctx, w, h) => {
    ctx.fillStyle = INK;
    ctx.textAlign = 'center';
    ctx.font = `bold ${px}px ${FONT}`;
    ctx.fillText(text, w / 2, h * 0.82);
  });
  return { map, aspect: width / Math.ceil(px * 1.25) };
}

/**
 * Fleet numbers as decals on the cab's own paint mesh (the body, not the rear door). Each
 * decal follows the panel's curvature. Positions are in the cab.glb model frame.
 */
export function addFleetNumbers(model) {
  model.updateMatrixWorld(true);
  const toModel = new T.Matrix4().copy(model.matrixWorld).invert();
  let paint = null;
  model.traverse((o) => {
    if (paint || !o.isMesh || o.material.name !== 'paint') return;
    let p = o;
    while (p && p !== model && p.name !== 'body') p = p.parent;
    if (p?.name === 'body') paint = o;
  });
  if (!paint) return [];
  const probe = new T.Mesh(paint.geometry);
  probe.matrixWorld.multiplyMatrices(toModel, paint.matrixWorld);
  const number = vinyl(FLEET_NUMBER, 120);
  const material = (map) =>
    new T.MeshStandardMaterial({
      map,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
      roughness: 0.3,
      metalness: 0,
    });
  const placements = [
    // trunk lid, right of the plate pocket
    { at: model.getObjectByName('cab')?.userData?.lampPoints?.tailNumber ?? [0.47, 0.69, 2.5], rot: [0, 0, 0], h: 0.052 },
    // rear quarters: behind the rear door's dogleg (z 1.13), ahead of the fuel door (z 1.86),
    // above the wheel arch
    { at: [0.98, 0.85, 1.5], rot: [0, Math.PI / 2, 0], h: 0.046 },
    { at: [-0.98, 0.85, 1.5], rot: [0, -Math.PI / 2, 0], h: 0.046 },
  ];
  const decals = [];
  for (const { at, rot, h } of placements) {
    const geometry = new DecalGeometry(
      probe,
      new T.Vector3(...at),
      new T.Euler(...rot),
      new T.Vector3(h * number.aspect, h, 0.4),
    );
    if (!geometry.attributes.position?.count) continue;
    const mesh = new T.Mesh(geometry, material(number.map));
    mesh.name = 'fleet-number';
    mesh.renderOrder = 1;
    model.add(mesh);
    decals.push(mesh);
  }
  return decals;
}
