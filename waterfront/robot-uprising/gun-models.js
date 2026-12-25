// The guns, all of our own design, built in code: the owner's ray gun (ray-model.js), and two of a few shapes each. Muzzle along -z,
// the grip at the origin, metres. No real maker's gun: the pistol's frame is one block with a lit cell, the shotgun has a round drum.
import * as T from 'three';
import { createRayModel, BORE, TIP } from './ray-model.js';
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
export const MUZZLE = Object.freeze({ ray: [0, BORE, TIP], pistol: [0, .045, -.24], shotgun: [0, .058, -.66] });

/** Where the left hand holds a long gun, and where the ray gun's energy cell goes in, from the grip. */
export const FOREGRIP = Object.freeze({ ray: [0, -.03, -.201], shotgun: [0, -.01, -.34] }), CELLPORT = Object.freeze([0, -.24, -.33]);

export function createGuns() {
  // (the lit cells are vertex colors over 1: they stay bright with no light of their own)
  const material = new T.MeshStandardMaterial({ vertexColors: true, metalness: .6, roughness: .36 }), group = new T.Group(), guns = {};
  const at = Object.fromEntries(Object.entries(MUZZLE).map(([k, p]) => [k, new T.Vector3(...p)])), grips = Object.fromEntries(Object.entries(FOREGRIP).map(([k, p]) => [k, new T.Vector3(...p)])), port = new T.Vector3(...CELLPORT);
  const ray = createRayModel(); ray.shell.name = 'uprising:ray'; ray.shell.visible = false;
  group.name = 'uprising:gun'; group.visible = false;
  for (const [id, make] of Object.entries(SHAPES)) {
    const mesh = new T.Mesh(mergeGeometries(make()), material);
    mesh.name = 'uprising:' + id; mesh.visible = false; mesh.castShadow = true; mesh.frustumCulled = false; group.add(mesh); guns[id] = mesh;
  }
  group.add(ray.shell); guns.ray = ray.shell;
  return {
    group,
    show(id) { for (const k in guns) guns[k].visible = k === id; group.visible = Boolean(guns[id]); },
    muzzle: (id, out) => group.localToWorld(out.copy(at[id])),
    /** Where the left hand goes, in the world: the fore grip, or at a reload the cell on its way out and in. */
    left(id, reload, out) {
      if (!grips[id]) return null;
      out.copy(grips[id]); const k = reload === null ? 0 : Math.min(1, reload / .16, (1 - reload) / .16);
      if (k > 0) out.lerp(end.copy(port).addScaledVector(DOWN, .09 + slide(reload) * .22), k * k * (3 - 2 * k));
      return group.localToWorld(out);
    },
    /** Each frame, the light in the coil. reload: 0..1 through the change of the cell, or null. share: what is left in it. heat: 0..1 after a shot. */
    frame(reload, share, heat) { ray.charge(reload !== null && reload < .8 ? 0 : .2 + .45 * share + heat); },
    dispose() { group.removeFromParent(); for (const k in SHAPES) guns[k].geometry.dispose(); ray.dispose(); material.dispose(); },
  };
}
const end = new T.Vector3(), DOWN = new T.Vector3(0, -1, 0);
/** How far the cell is out (0..1) at `t` of the change: out, away, a new one in. */
const slide = (t) => { const k = t < .5 ? (t - .14) / .28 : (.86 - t) / .26, c = Math.max(0, Math.min(1, k)); return c * c * (3 - 2 * c); };
