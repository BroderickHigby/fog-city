// The city's street lamp posts: cobra-head lamps on every lit street, near the camera.
//
// night-lights/ draws the light of these lamps (heads, pools, cones); this layer draws the posts, so a street has
// lamps by day and a light at night has a lamp under it. The cab meets the posts as it meets the guided route's
// (roadside.js): slowly, one stops it; faster, one breaks and falls, and its light goes out.
//
// Two instanced tiers, planned again when the camera has moved REPLAN_M:
// - to `near` m: the guided route's lamp model (street-lamp-models.js: its 590-triangle version and its textures,
//   nothing more to download), casting shadows. Until the model is in, the far shape stands in.
// - to `far` m: a 46-triangle post, with no texture.
// Both are culled per instance and per pass (src/render/pass-cull.ts). Low quality draws a shorter range.
// ?cityLamps=0 draws none, and the cab meets none.
import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { cullInstances, passCullFor } from '../../src/render/pass-cull.ts';
import { PROP_SPECS } from '../../src/sim/props.ts';
import { createLampPosts } from './posts.mjs';

export const RANGE = Object.freeze({ low: { near: 70, far: 190 }, high: { near: 130, far: 340 } });
const REPLAN_M = 8, REST_ANGLE = Math.PI * 0.49;
/** The paving is read at posts this near (m); farther off, a post stands CURB_M over the road. */
const PAVING_M = 90, CURB_M = 0.2;
const METAL = '#8b9496';

/** The far post: a tapered shaft, an arm toward the road (local -z) and a flat head, about 46 triangles. */
export function farPostGeometry() {
  const shaft = new T.CylinderGeometry(0.085, 0.13, 6.85, 5, 1, true).translate(0, 3.425, 0);
  const arm = new T.CylinderGeometry(0.05, 0.06, 1.5, 4, 1, true).rotateX(-Math.PI / 2 + 0.17).translate(0, 6.95, -0.7);
  const head = new T.BoxGeometry(0.34, 0.14, 0.8).translate(0, 7.05, -1.72);
  const parts = [shaft, arm, head], merged = mergeGeometries(parts.map((g) => g.toNonIndexed()));
  for (const g of parts) g.dispose();
  merged.computeBoundingSphere();
  return merged;
}

/** North Beach: the lamp posts of Columbus Avenue wear painted bands in green, white and red. */
const onColumbus = (roads) => (l) => l.bands ??= roads.edges[l.edge]?.name === 'Columbus Ave' && l.z < -150 && l.z > -960;
export function bandGeometry() {
  const rings = ['#1f6b43', '#d9d6cb', '#a8322c'].map((color, i) => {
    const g = new T.CylinderGeometry(0.128, 0.128, 0.42, 12, 1, true).translate(0, 3.42 - i * 0.42, 0), c = new T.Color(color);
    return g.setAttribute('color', new T.Float32BufferAttribute(Array.from({ length: g.attributes.position.count }, () => [c.r, c.g, c.b]).flat(), 3));
  });
  const merged = mergeGeometries(rings);
  for (const g of rings) g.dispose();
  return merged;
}

/**
 * `surface(x, z)`: the paving's height, or null where none is drawn; `ground(x, z)`: the road's.
 * `model`: a promise of the route's lamp parts [{ name, geometry, material }], or of null.
 */
export function createCityLamps(scene, { roads, world, ground, surface = () => null, fixtures = [], model = null, low = false, shadows = true }) {
  const posts = createLampPosts({ roads, world, fixtures });
  const range = RANGE[low ? 'low' : 'high'], group = new T.Group();
  group.name = 'city-lamps';
  scene.add(group);
  const passCull = scene.isScene ? passCullFor(scene) : null;
  const farParts = [{ name: 'far', geometry: farPostGeometry(), material: new T.MeshStandardMaterial({ name: 'city-lamp-far', color: METAL, metalness: 0.45, roughness: 0.5 }) }];
  const bandParts = [{ name: 'bands', geometry: bandGeometry(), material: new T.MeshStandardMaterial({ name: 'city-lamp-bands', vertexColors: true, roughness: 0.6 }) }], banded = onColumbus(roads);
  let nearParts = null, light = null, disposed = false, dirty = true, startArea = Boolean(world.startArea);
  let lastX = Infinity, lastZ = Infinity, shown = { near: 0, far: 0 };
  const fallen = new Set(), moving = new Set();

  function part({ name, geometry, material }, tier, count) {
    const mesh = new T.InstancedMesh(geometry, material, count);
    mesh.name = `city-lamps-${name}`;
    mesh.count = 0;
    mesh.castShadow = shadows && tier === 'near' && name === 'foot';
    mesh.receiveShadow = true;
    group.add(mesh);
    if (passCull) cullInstances(mesh, passCull);
    return mesh;
  }
  const build = (parts, tier, count) => parts.map((p) => part(p, tier, count));
  const tiers = { near: [], far: build(farParts, 'far', 192), bands: low ? [] : build(bandParts, 'bands', 48) };
  Promise.resolve(model).then((parts) => {
    if (!parts?.length || disposed) return;
    nearParts = parts;
    tiers.near = build(parts, 'near', 64);
    dirty = true;
  });

  const matrix = new T.Matrix4(), q = new T.Quaternion(), tip = new T.Quaternion(), up = new T.Vector3(0, 1, 0), at = new T.Vector3(), one = new T.Vector3(1, 1, 1);
  function pose(l, d2) {
    let y = d2 < PAVING_M * PAVING_M ? surface(l.x, l.z) : null;
    if (!Number.isFinite(y)) {
      if (l.top === undefined) { const g = ground(l.x, l.z); l.top = (Number.isFinite(g) ? g : l.y) + CURB_M; }
      y = l.top;
    }
    q.setFromAxisAngle(up, Math.atan2(l.nx, l.nz)); // the arm (local -z) reaches over the road
    if (l.fall) q.premultiply(tip.setFromAxisAngle(l.fall.axis, l.fall.angle));
    return matrix.compose(at.set(l.x, y, l.z), q, one);
  }
  function fill(tier, list, eye) {
    const meshes = tiers[tier];
    if (meshes.length && list.length > meshes[0].instanceMatrix.count) {
      for (const mesh of meshes) { group.remove(mesh); mesh.dispose(); }
      tiers[tier] = build({ near: nearParts, far: farParts, bands: bandParts }[tier], tier, Math.ceil(list.length * 1.5));
    }
    list.forEach((l, i) => {
      pose(l, (l.x - eye.x) ** 2 + (l.z - eye.z) ** 2);
      for (const mesh of tiers[tier]) mesh.setMatrixAt(i, matrix);
    });
    for (const mesh of tiers[tier]) { mesh.count = list.length; mesh.instanceMatrix.needsUpdate = true; mesh.computeBoundingSphere(); }
    shown[tier] = list.length;
  }
  function write(eye) {
    const near = [], far = [], r2 = tiers.near.length ? range.near ** 2 : 0;
    for (const l of posts.near(eye.x, eye.z, range.far)) ((l.x - eye.x) ** 2 + (l.z - eye.z) ** 2 < r2 ? near : far).push(l);
    fill('near', near, eye);
    fill('far', far, eye);
    fill('bands', [...near, ...far].filter(banded), eye);
    lastX = eye.x; lastZ = eye.z; dirty = false;
  }

  const layer = {
    group,
    /** night-lights/index.js, whose lights follow the posts. */
    lights(next) { light = next; },
    standing: posts.standing,
    /** The posts within `r` m of the cab, as breakable props (breakable-props.mjs). */
    obstacles: (car, r) => posts.near(car.x, car.z, r).map((l) => ({ id: `city-lamp:${l.edge}:${l.i}`, kind: 'lamp', x: l.x, z: l.z, ...PROP_SPECS.lamp, lamp: l })),
    /** The cab broke this one: it falls along (dx, dz) and its light goes out. */
    topple({ lamp: l }, dx, dz) {
      if (!l || !Math.hypot(dx, dz)) return false;
      if (l.fall) return true;
      l.fall = { axis: new T.Vector3(dz, 0, -dx).normalize(), age: 0, angle: 0 };
      l.out = true;
      fallen.add(l); moving.add(l);
      light?.relight([l]);
      return true;
    },
    /** One step of the falling posts (the roadside's update). */
    step(dt) {
      for (const l of moving) {
        l.fall.age += dt;
        l.fall.angle = Math.min(REST_ANGLE, 0.6 * l.fall.age + 2.25 * l.fall.age ** 2); // (as falling-lamps.js)
        if (l.fall.angle === REST_ANGLE) moving.delete(l);
        dirty = true;
      }
    },
    /** A new shift: every post stands and burns again. */
    reset() {
      if (!fallen.size) return;
      const list = [...fallen];
      for (const l of list) { l.fall = null; l.out = false; }
      fallen.clear(); moving.clear(); dirty = true;
      light?.relight(list);
    },
    /** Once a frame, with the camera's position. */
    update(eye) {
      if (disposed) return;
      if (startArea && !world.startArea) { startArea = false; posts.recheck(); light?.relight(); dirty = true; }
      if (dirty || (eye.x - lastX) ** 2 + (eye.z - lastZ) ** 2 > REPLAN_M ** 2) write(eye);
    },
    info: () => ({ ...shown, fallen: fallen.size, model: Boolean(nearParts) }),
    dispose() {
      disposed = true;
      for (const mesh of [...tiers.near, ...tiers.far, ...tiers.bands]) mesh.dispose();
      bandParts[0].geometry.dispose(); bandParts[0].material.dispose();
      farParts[0].geometry.dispose(); farParts[0].material.dispose();
      scene.remove(group);
    },
  };
  return layer;
}
