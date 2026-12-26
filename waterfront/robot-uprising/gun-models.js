// The guns, all of our own design. The ray gun is a model with worn metal (public/models/robot-uprising/raygun.glb, dressed by
// heavy-model.js); until it is there, the owner's first one, built in code (ray-model.js), is in his hands. The other two are a few
// shapes each. Muzzle along -z, the grip at the origin, metres. No real maker's gun: the pistol's frame is one block with a lit cell, the shotgun has a round drum.
import * as T from 'three';
import { createRayModel, BORE, TIP } from './ray-model.js';
import { RAY_HANDS } from './ray-hands.mjs';
import { HEAVY_HANDS } from './heavy-hands.mjs';
import { dressHeavy } from './heavy-model.js';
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

/** Where the left hand holds a long gun, and the middle of the ray gun's drum, from the grip. */
export const FOREGRIP = Object.freeze({ ray: [0, -.03, -.201], shotgun: [0, -.01, -.34] }), DRUM = Object.freeze([0, -.106, -.370]);

/** Where the heavy gun is held against the body (HOLD in pose.js): only what differs. */
const HEAVY = Object.freeze({ ...HEAVY_HANDS, hold: Object.freeze({ aim: { ahead: .375 } }) });
// (first person: held out farther, so that his hands and not his collar are in the picture)
const HEAVY_EYES = Object.freeze({ ...HEAVY_HANDS, hold: Object.freeze({ aim: { ahead: .58 } }) });

/** load(): resolves to the ray gun's glTF ({scene}) with the nodes `muzzle`, `cellport` and a drum `cell` that comes off, or to null. */
export function createGuns({ load = null } = {}) {
  // (the lit cells are vertex colors over 1: they stay bright with no light of their own)
  const material = new T.MeshStandardMaterial({ vertexColors: true, metalness: .6, roughness: .36 }), group = new T.Group(), guns = {};
  const at = Object.fromEntries(Object.entries(MUZZLE).map(([k, p]) => [k, new T.Vector3(...p)])), grips = Object.fromEntries(Object.entries(FOREGRIP).map(([k, p]) => [k, new T.Vector3(...p)])), drum = new T.Vector3(...DRUM);
  let ray = createRayModel(), heavy = null, ready = null, shown = null, inEyes = false;
  ray.shell.name = 'uprising:ray'; ray.shell.visible = false;
  group.name = 'uprising:gun'; group.visible = false;
  for (const [id, make] of Object.entries(SHAPES)) {
    const mesh = new T.Mesh(mergeGeometries(make()), material);
    mesh.name = 'uprising:' + id; mesh.visible = false; mesh.castShadow = true; mesh.frustumCulled = false; group.add(mesh); guns[id] = mesh;
  }
  group.add(ray.shell); guns.ray = ray.shell;
  return {
    group,
    /** Fetches the ray gun's model, once: resolves to true when it has taken the simple one's place. */
    fetch: () => (ready ??= load ? Promise.resolve().then(load).then(wear).catch((error) => { console.warn('The ray gun model is not there; the simple one stays', error); return false; }) : Promise.resolve(false)),
    show(id) { shown = id; for (const k in guns) guns[k].visible = k === id; group.visible = Boolean(guns[id]); },
    muzzle: (id, out) => group.localToWorld(out.copy(at[id])),
    /** Where the left hand goes on a gun without fitted hands, in the world: the fore grip. */
    left: (id, reload, out) => (grips[id] ? group.localToWorld(out.copy(grips[id])) : null),
    /** The hands fitted to this gun (ray-hands.mjs), or null. */
    hands: (id) => (id === 'ray' ? (heavy ? (inEyes ? HEAVY_EYES : HEAVY) : RAY_HANDS) : null),
    /** First person or not. */
    eyes(on) { inEyes = on; },
    /** The drum's middle in the world, and how far the left hand has gone from the fore grip to it at `reload` of a charge (0..1). */
    cellAt(reload, out) { if (heavy) heavy.cellAt(out); else group.localToWorld(out.copy(drum)); const k = reload === null ? 0 : Math.max(0, Math.min(1, reload / .13, (1 - reload) / .12)); return k * k * (3 - 2 * k); },
    /** Each frame, the light in the coil. reload: 0..1 through the change of the cell, or null. share: what is left in it. heat: 0..1 after a shot. */
    frame(reload, share, heat) { heavy?.change(reload); ray.charge(reload !== null && reload < .8 ? 0 : .2 + .45 * share + heat); },
    dispose() { group.removeFromParent(); for (const k in SHAPES) guns[k].geometry.dispose(); ray.dispose(); material.dispose(); },
  };
  function wear(gltf) {
    if (!gltf) return false;
    const next = dressHeavy(gltf.scene), old = ray;
    next.shell.name = 'uprising:ray'; next.shell.visible = shown === 'ray'; at.ray.copy(next.muzzle);
    group.remove(old.shell); old.dispose(); group.add(next.shell); guns.ray = next.shell; ray = heavy = next;
    return true;
  }
}
