// Rocketbox head pivots sit at the base of the skull. Fit the visible hair once
// in bind space, then carry the ear plane through the same bone as the skin.
import { Matrix4, Vector3 } from 'three';

export const BAND_HEIGHT = 0.14;
export const SHELL_EDGE = 0.126;

// Compress only the new disco hair along the headband and cups. Each dancer
// wardrobe caches one geometry per rig, so this runs once per cut.
const pressed = new WeakSet();
export function pressHair(mesh, start) {
  const p = mesh.geometry.attributes.position;
  if (p.count === start || pressed.has(mesh.geometry)) return;
  const i = mesh.skeleton.bones.findIndex(b => b.name === 'Bip01_Head');
  if (i < 0) return;
  const center = new Vector3().setFromMatrixPosition(mesh.skeleton.boneInverses[i].clone().invert());
  for (let j = start; j < p.count; j++) {
    const depth = (p.getZ(j) - center.z) / .08;
    const crown = Math.max(0, p.getY(j) - center.y - .135);
    const press = (.32 - .9 * crown) * Math.exp(-depth * depth);
    p.setX(j, p.getX(j) * (1 - press) + center.x * press);
    p.setY(j, p.getY(j) - .18 * crown);
  }
  pressed.add(mesh.geometry);
}

/** The crowd GLBs share a metre-scale bind frame looking down -Z. */
export function headphoneMount(body) {
  const head = body.getObjectByName('Bip01_Head');
  if (!head) return null;
  let inverse;
  body.traverse(o => {
    if (o.isSkinnedMesh) inverse ??= o.skeleton.boneInverses[o.skeleton.bones.indexOf(head)];
  });
  if (!inverse) return null;
  // The ear centres are ~83 mm above the pivot, slightly behind it.
  const center = new Vector3().setFromMatrixPosition(inverse.clone().invert());
  center.y += .083;
  center.z += .002;
  let crown = .11, halfWidth = .088;
  body.traverse(o => {
    if (!o.isSkinnedMesh) return;
    const p = o.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) {
      if (Math.abs(p.getZ(i) - center.z) > .024) continue;
      const dx = Math.abs(p.getX(i) - center.x), dy = p.getY(i) - center.y;
      if (dx > .2 || dy < -.03) continue;
      if (dy < .033) halfWidth = Math.max(halfWidth, dx);
      if (dx < .05) crown = Math.max(crown, dy);
    }
  });
  const width = Math.min(.15, halfWidth + .024) / SHELL_EDGE;
  const mount = new Matrix4().makeScale(width, 1, 1).setPosition(center).premultiply(inverse);
  return (parent, out) => {
    // Shoe planting can move the root after the dance pose has been solved.
    head.updateWorldMatrix(true, false);
    out.copy(parent.matrixWorld).invert().multiply(head.matrixWorld).multiply(mount);
    return (crown + .005) / BAND_HEIGHT;
  };
}

// In the instanced tier the ear centres are (±.98, .02, .05) on the
// ellipsoid in figures.js. Keep the pads there with either hair volume.
export function figureHeadphones(out, m, at, X, Y, Z) {
  const h = m.d.headR, k = m.d.H / 1.72;
  const x = h * (m.look.print ? 1.68 : 1.19) / SHELL_EDGE;
  const center = i => at[i] + h * (.02 * 1.04 * Y[i] + .05 * .98 * Z[i]);
  out.set(X[0] * x, Y[0] * k, Z[0] * k, center(0),
    X[1] * x, Y[1] * k, Z[1] * k, center(1),
    X[2] * x, Y[2] * k, Z[2] * k, center(2), 0, 0, 0, 1);
  return (m.look.print ? .216 : .131) / BAND_HEIGHT;
}
