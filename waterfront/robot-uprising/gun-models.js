// The guns, all of our own design. The ray gun is a model (public file, see README.md); the others are built from a few
// shapes each and drawn as one mesh a gun. Muzzle along -z, the grip at the origin, metres. No real maker's gun: the
// pistol's frame is one block with a lit cell, the shotgun has
// a round drum, the arc gun two prongs.
import * as T from 'three';
import { RAY_HANDS } from './ray-hands.mjs';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const STEEL = [.30, .32, .35], DARK = [.055, .06, .068], BRASS = [.55, .36, .13], GLOW_ORANGE = [2.4, .8, .15], GLOW_BLUE = [.35, 1.4, 2.8];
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
  // (what is in the hands until the ray gun's model is there: its outline and its light)
  ray: () => [piece(box(.036, .12, .05), DARK, 0, -.045, .012, .26), piece(tube(.045, .26, 16), STEEL, 0, .05, -.05), piece(tube(.036, .16, 16), GLOW_BLUE, 0, .05, -.24), piece(tube(.048, .02, 16), DARK, 0, .05, -.17), piece(tube(.048, .02, 16), DARK, 0, .05, -.32),
    piece(box(.034, .11, .045), DARK, 0, -.03, -.34), ...[0, 1, 2].map((i) => piece(new T.TorusGeometry(.042 - i * .007, .007, 6, 18), STEEL, 0, .05, -.43 - i * .05)), piece(tube(.012, .22), GLOW_BLUE, 0, .05, -.48), piece(tube(.018, .03), GLOW_ORANGE, 0, .05, -.595), piece(box(.03, .09, .03), DARK, 0, .03, .255), piece(tube(.012, .2, 8), STEEL, 0, .06, .16)],
  pistol: () => [piece(box(.034, .12, .046), DARK, 0, -.045, .012, .22), piece(box(.036, .052, .235), STEEL, 0, .04, -.075), piece(tube(.013, .05), DARK, 0, .045, -.21), piece(box(.038, .012, .09), GLOW_ORANGE, 0, .030, -.10),
    piece(box(.012, .016, .02), DARK, 0, .074, .03), piece(box(.008, .016, .014), BRASS, 0, .074, -.17), piece(box(.012, .035, .008), DARK, 0, -.002, -.045)],
  shotgun: () => [piece(box(.04, .12, .05), DARK, 0, -.045, .012, .3), piece(box(.05, .075, .26), STEEL, 0, .04, -.08), piece(tube(.020, .46), DARK, 0, .058, -.42), piece(tube(.016, .38), STEEL, 0, .018, -.38), piece(tube(.052, .07, 16), BRASS, 0, -.02, -.13),
    piece(box(.05, .045, .15), DARK, 0, .015, -.36), piece(box(.04, .085, .22), DARK, 0, .015, .15, -.12), piece(box(.052, .01, .1), GLOW_ORANGE, 0, .062, -.08)],
  arc: () => [piece(box(.036, .12, .046), DARK, 0, -.045, .012, .22), piece(box(.055, .08, .24), STEEL, 0, .04, -.08), piece(tube(.030, .16, 16), GLOW_BLUE, 0, .045, -.22), piece(box(.012, .02, .26), BRASS, .036, .045, -.32), piece(box(.012, .02, .26), BRASS, -.036, .045, -.32),
    piece(tube(.040, .02, 16), DARK, 0, .045, -.15), piece(tube(.040, .02, 16), DARK, 0, .045, -.30), piece(box(.03, .06, .16), DARK, 0, .02, .1)],
};
export const MUZZLE = Object.freeze({ ray: [0, .05, -.62], pistol: [0, .045, -.24], shotgun: [0, .058, -.66], arc: [0, .045, -.46] });

/** Where the left hand holds a long gun, and where the ray gun's energy cell goes in, from the grip. */
export const FOREGRIP = Object.freeze({ ray: [0, -.03, -.34], shotgun: [0, -.01, -.34] }), CELLPORT = Object.freeze([0, -.02, -.16]);

/** load(): resolves to the ray gun's glTF ({scene}) with nodes `muzzle`, `foregrip`, `cellport` and a `cell` that comes off, or to null. */
export function createGuns({ load = null } = {}) {
  // (the lit cells are vertex colors over 1: they stay bright with no light of their own)
  const material = new T.MeshStandardMaterial({ vertexColors: true, metalness: .6, roughness: .36 }), group = new T.Group(), guns = {};
  const at = Object.fromEntries(Object.entries(MUZZLE).map(([k, p]) => [k, new T.Vector3(...p)])), grips = Object.fromEntries(Object.entries(FOREGRIP).map(([k, p]) => [k, new T.Vector3(...p)])), port = new T.Vector3(...CELLPORT);
  let cell = null, home = null, glows = [], shown = null, ready = null;
  group.name = 'uprising:gun'; group.visible = false;
  for (const [id, make] of Object.entries(SHAPES)) {
    const mesh = new T.Mesh(mergeGeometries(make()), material);
    mesh.name = 'uprising:' + id; mesh.visible = false; mesh.castShadow = true; mesh.frustumCulled = false; group.add(mesh); guns[id] = mesh;
  }
  const api = {
    group,
    /** Fetches the ray gun's model, once: resolves to true when it is in the hands' place. */
    fetch: () => (ready ??= load ? Promise.resolve(load()).then(wear).catch((error) => { console.warn('The ray gun model is not there; its simple shape stays', error); return false; }) : Promise.resolve(false)),
    show(id) { shown = id; for (const k in guns) guns[k].visible = k === id; group.visible = Boolean(guns[id]); },
    muzzle: (id, out) => group.localToWorld(out.copy(at[id])),
    /** Where the left hand goes, in the world: the fore grip, or at a reload the cell on its way out and in. */
    left(id, reload, out) {
      if (!grips[id]) return null;
      out.copy(grips[id]); const k = reload === null ? 0 : Math.min(1, reload / .16, (1 - reload) / .16);
      if (k > 0) out.lerp(end.copy(port).addScaledVector(DOWN, .09 + slide(reload) * .22), k * k * (3 - 2 * k));
      return group.localToWorld(out);
    },
    /** The fitted hands of this gun (ray-hands.mjs), and its cell (world place in `out`; how far the left hand has gone from the fore grip to it, 0..1). */
    hands: (id) => (id === 'ray' && cell ? RAY_HANDS : null),
    cellAt(reload, out) { cell.updateWorldMatrix(true, false); out.setFromMatrixPosition(cell.matrixWorld); const k = reload === null ? 0 : Math.max(0, Math.min(1, reload / .13, (1 - reload) / .12)); return k * k * (3 - 2 * k); },
    /** Each frame. reload: 0..1 through the change of the cell, or null. share: what is left in it. heat: 0..1 after a shot. */
    frame(reload, share, heat) {
      if (cell) { const k = reload === null ? 0 : slide(reload); cell.position.copy(home).addScaledVector(OUT, k * .2); cell.visible = !(reload > .46 && reload < .56); }
      for (const m of glows) m.emissiveIntensity = m.userData.glow * (reload !== null && reload < .8 ? .12 : .55 + .45 * share + heat * 1.3);
    },
    dispose() { group.removeFromParent(); group.traverse((x) => { x.geometry?.dispose(); }); material.dispose(); },
  };
  function wear(gltf) {
    if (!gltf) return false;
    const model = gltf.scene, node = (n, out) => { const o = model.getObjectByName(n); if (o) model.worldToLocal(o.getWorldPosition(out)); };
    model.updateMatrixWorld(true); node('muzzle', at.ray); node('foregrip', grips.ray); node('cellport', port);
    cell = model.getObjectByName('cell') ?? null; home = cell?.position.clone();
    model.traverse((x) => {
      if (!x.isMesh) return;
      x.castShadow = true; x.frustumCulled = false;
      if (x.material.emissiveIntensity && (x.material.emissiveMap || x.material.emissive.getHex()) && !glows.includes(x.material)) { x.material.userData.glow = x.material.emissiveIntensity; glows.push(x.material); }
    });
    group.remove(guns.ray); guns.ray.geometry.dispose(); guns.ray = model; model.name = 'uprising:ray'; model.visible = shown === 'ray'; group.add(model);
    return true;
  }
  return api;
}
const end = new T.Vector3(), DOWN = new T.Vector3(0, -1, 0), OUT = new T.Vector3(0, -.99, -.16);
/** How far the cell is out (0..1) at `t` of the change: out, away, a new one in. */
const slide = (t) => { const k = t < .5 ? (t - .14) / .28 : (.86 - t) / .26, c = Math.max(0, Math.min(1, k)); return c * c * (3 - 2 * c); };
