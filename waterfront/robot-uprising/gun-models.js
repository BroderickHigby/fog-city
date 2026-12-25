// Fixed fittings share a mesh. The glowing coil draws separately. Muzzle along -z, the grip at
// the origin. No real maker's gun: the pistol's frame is one block with a lit cell, the shotgun has a round drum, the ray gun a charged coil.
import { createRayModel, BORE, TIP } from './ray-model.js';
import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const STEEL = [.30, .32, .35], DARK = [.055, .06, .068], BRASS = [.55, .36, .13], GLOW_ORANGE = [2.4, .8, .15];
function piece(g, tint, x, y, z, rx = 0) {
  g = g.index ? g.toNonIndexed() : g; g.deleteAttribute('uv');
  g.rotateX(rx).translate(x, y, z);
  const n = g.attributes.position.count, c = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.set(tint, i * 3);
  g.setAttribute('color', new T.BufferAttribute(c, 3));
  return g;
}
const box = (w, h, d) => new T.BoxGeometry(w, h, d), tube = (r, l, n = 12) => new T.CylinderGeometry(r, r, l, n).rotateX(Math.PI / 2);
const SHAPES = {
  pistol: () => [piece(box(.034, .12, .046), DARK, 0, -.045, .012, .22), piece(box(.036, .052, .235), STEEL, 0, .04, -.075), piece(tube(.013, .05), DARK, 0, .045, -.21), piece(box(.038, .012, .09), GLOW_ORANGE, 0, .030, -.10),
    piece(box(.012, .016, .02), DARK, 0, .074, .03), piece(box(.008, .016, .014), BRASS, 0, .074, -.17), piece(box(.012, .035, .008), DARK, 0, -.002, -.045)],
  shotgun: () => [piece(box(.04, .12, .05), DARK, 0, -.045, .012, .3), piece(box(.05, .075, .26), STEEL, 0, .04, -.08), piece(tube(.020, .46), DARK, 0, .058, -.42), piece(tube(.016, .38), STEEL, 0, .018, -.38), piece(tube(.052, .07, 16), BRASS, 0, -.02, -.13),
    piece(box(.05, .045, .15), DARK, 0, .015, -.36), piece(box(.04, .085, .22), DARK, 0, .015, .15, -.12), piece(box(.052, .01, .1), GLOW_ORANGE, 0, .062, -.08)],
};
export const MUZZLE = Object.freeze({ pistol: [0, .045, -.24], shotgun: [0, .058, -.66], arc: [0, BORE, TIP] });

export function createGuns() {
  // (the lit cells are vertex colors over 1: they stay bright with no light of their own)
  const material = new T.MeshStandardMaterial({ vertexColors: true, metalness: .6, roughness: .36 }), group = new T.Group(), guns = {};
  group.name = 'uprising:gun'; group.visible = false;
  for (const [id, make] of Object.entries(SHAPES)) {
    const mesh = new T.Mesh(mergeGeometries(make()), material);
    mesh.name = 'uprising:' + id; mesh.visible = false; mesh.castShadow = true; mesh.frustumCulled = false; group.add(mesh); guns[id] = mesh;
  }
  const ray = createRayModel();
  guns.arc = ray.shell; ray.shell.visible = false; group.add(ray.shell);
  return { group, charge: ray.charge, show(id) { for (const k in guns) guns[k].visible = k === id; group.visible = Boolean(guns[id]); }, muzzle(id, out) { return group.localToWorld(out.fromArray(MUZZLE[id])); },
    dispose() { group.removeFromParent(); for (const k in SHAPES) guns[k].geometry.dispose(); ray.dispose(); material.dispose(); } };
}
