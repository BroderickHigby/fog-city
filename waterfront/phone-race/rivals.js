// The drawn rivals of the small phone game. Every car of one model and one level of detail is drawn together: one
// instanced draw for each part, with the car's paint as the instance's color. The nearest two cars get the full model;
// wheels turn, somebody sits behind the wheel (looks/racer.js), and a soft shadow lies under each car, so that none of them floats.
import * as T from 'three';
import { partsOf } from '../race/pack-view.js';
import { placeVehicle } from '../vehicle-ground.mjs';
import { vehicleFamily, vehicleFamilyFar } from '../family-models.js';
import { createTileLoader } from '../../src/render/gltf-loader.ts';
import { CITY_ASSET_ROOT } from '../asset-root.mjs';
import { contactShadow } from './cars.js';
import { createCaster } from './caster.js';
import { createRacers } from './looks/racer.js';
import { rimShape } from './looks/rim-shape.mjs';
import { VIEW, inTheWay, levels } from './rivals-levels.mjs';

const LIFT_M = .205; // the drawn road lies this far above the ground the cars drive on (the same as the player's car)
const nearLoader = createTileLoader(), nearFiles = new Map();
/** The full model of a rival's car. */
export function rivalNear(id) {
  if (!nearFiles.has(id)) nearFiles.set(id, nearLoader.loadAsync(`${CITY_ASSET_ROOT}models/waterfront-fleet/${id}.lod0.glb`).then(({ scene }) => scene.getObjectByName(id) ?? scene));
  return nearFiles.get(id);
}

/** The finish of a rival, by the name of the part. */
function finish(source) {
  const m = source.clone();
  if (m.name === 'paint') { m.color.set('#ffffff'); m.envMapIntensity = 1.7; m.roughness = m.roughnessMap ? .5 : .3; m.metalness = m.metalnessMap ? m.metalness : .25; if (m.isMeshPhysicalMaterial) { m.clearcoat = 1; m.clearcoatRoughness = .05; } if (m.aoMapIntensity !== undefined) m.aoMapIntensity = .8; }
  else if (/glass/.test(m.name)) { m.color.set('#0b0f13'); m.transparent = true; m.opacity = .86; m.roughness = .04; m.metalness = 0; m.envMapIntensity = 1.5; }
  else if (m.name === 'rubber') { m.color.set('#141414'); m.roughness = .9; m.map = null; }
  else if (/^light_taillight/.test(m.name)) { m.emissive.set('#ff1508'); m.emissiveIntensity = .22; }
  else if (/^light_headlight/.test(m.name)) { m.emissive.set('#fff2dc'); m.emissiveIntensity = .8; }
  return m;
}

const ALLOY = new T.MeshStandardMaterial({ name: 'alloy', color: '#a4a8ad', metalness: .85, roughness: .3, envMapIntensity: 1.35, vertexColors: true }), WHEELS = ['FL', 'FR', 'RL', 'RR'];
/** A clean rim in the place of the model's own one. at: the wheel's place on the car, whose left side is at x < 0. */
function rimFor(geometry, at) {
  geometry.computeBoundingBox();
  const { min, max } = geometry.boundingBox, c = geometry.boundingBox.getCenter(new T.Vector3()), out = Math.sign(at.elements[12] + c.x * at.elements[0]) * Math.sign(at.elements[0]) || 1;
  const { index, ...rows } = rimShape({ radius: (max.y - min.y + max.z - min.z) / 4, from: min.x, to: max.x, out }), g = new T.BufferGeometry();
  for (const [name, list] of Object.entries(rows)) g.setAttribute(name, new T.BufferAttribute(Float32Array.from(list), 3));
  return g.setIndex(index).translate(0, c.y, c.z);
}

/** thrower: the model whose shape throws the shadow, or null. */
function createBatch(renderer, source, finished, shadows, thrower = null) {
  const group = new T.Group(), wheels = new Map(), m = new T.Matrix4(), turn = new T.Matrix4();
  group.name = 'phone-rivals:' + source.name;
  source.updateMatrixWorld(true);
  const back = source.matrixWorld.clone().invert();
  source.traverse((o) => { if (/^wheel_(FL|FR|RL|RR)$/.test(o.name)) o.traverse((part) => { if (part.isMesh) { const at = m.multiplyMatrices(back, part.matrixWorld); wheels.set(at.elements.map((v) => v.toFixed(3)).join(), { i: WHEELS.indexOf(o.name.slice(6)), steer: o.name[6] === 'F' }); } }); });
  const meshes = partsOf(source).map(({ geometry, material, at }) => {
    if (!finished.has(material)) finished.set(material, finish(material));
    const rim = material.name === 'alloy' && at.every((matrix) => wheels.has(matrix.elements.map((v) => v.toFixed(3)).join()));
    const mesh = new T.InstancedMesh(rim ? rimFor(geometry, at[0]) : geometry, rim ? ALLOY : finished.get(material), VIEW.most * at.length), paint = material.name === 'paint';
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
    if (paint) mesh.instanceColor = new T.InstancedBufferAttribute(new Float32Array(VIEW.most * at.length * 3), 3).setUsage(T.DynamicDrawUsage);
    mesh.count = 0; mesh.frustumCulled = false; mesh.castShadow = false; mesh.receiveShadow = shadows; group.add(mesh); // (createCaster: one shape throws the whole shadow)
    return { mesh, paint, at: at.map((matrix) => ({ matrix, wheel: wheels.get(matrix.elements.map((v) => v.toFixed(3)).join()) ?? null, side: matrix.elements[0] < 0 ? -1 : 1 })) };
  });
  const caster = thrower ? createCaster(renderer, thrower, VIEW.most) : null;
  if (caster) group.add(caster.mesh);
  let n = 0;
  return {
    group,
    begin() { n = 0; },
    /** world: the body, which moves on its springs. ground: the car without them: its wheels stay on the road, each `lifts[i]` higher. */
    add(world, ground, lifts, color, roll, steer) {
      if (n >= VIEW.most) return;
      caster?.set(n, world);
      for (const { mesh, at, paint } of meshes) at.forEach(({ matrix, wheel, side }, k) => {
        m.multiplyMatrices(wheel ? ground : world, matrix);
        if (wheel) { m.elements[13] += Math.max(-.1, Math.min(.1, lifts?.[wheel.i] ?? 0)); if (wheel.steer) m.multiply(turn.makeRotationY(-steer)); m.multiply(turn.makeRotationX(-roll * side)); }
        mesh.setMatrixAt(n * at.length + k, m); if (paint) mesh.setColorAt(n * at.length + k, color);
      });
      n++;
    },
    end() { if (caster) caster.count = n; for (const { mesh, at, paint } of meshes) { mesh.count = n * at.length; mesh.visible = n > 0; if (n) { mesh.instanceMatrix.needsUpdate = true; if (paint) mesh.instanceColor.needsUpdate = true; } } },
  };
}

/**
 * createRivals({ scene, renderer, entries, shadows, later }): { frame(list, viewer, dt), more, root(key), info() }; list: [{ key, entry, pose, susp }].
 * later: the website gets the full models behind the title: more(arrived) loads them and waits for arrived(meshes) after each
 * one. Until then the middle shape stands in. Without `later` everything is here at once, and `more` is null.
 */
export async function createRivals({ scene, renderer, entries, shadows = true, later = false }) {
  const finished = new Map(), files = new Map(), batches = [], cars = new Map();
  const put = (id, level, source, thrower) => {
    const batch = createBatch(renderer, source, finished, shadows, thrower);
    files.get(id)[level] = batch; scene.add(batch.group); batches.push(batch);
    return batch.group.children;
  };
  const near = async (id) => { const source = await rivalNear(id); return put(id, 'near', source, shadows ? await vehicleFamily(id) : null); }; // (a near car throws the shadow of the lighter shape)
  for (const id of new Set(entries.map((entry) => entry.model))) {
    files.set(id, {});
    if (!later) await near(id);
    const [mid, far] = await Promise.all([vehicleFamily(id), vehicleFamilyFar(id)]);
    put(id, 'mid', mid, shadows ? mid : null); put(id, 'far', far, null);
  }
  const more = later ? async (arrived) => { for (const id of files.keys()) await arrived(await near(id)); } : null;
  const dark = contactShadow(1.95, 4.5), under = new T.InstancedMesh(dark.geometry, dark.material, VIEW.most);
  under.name = 'phone-rivals:under'; under.renderOrder = dark.renderOrder; under.frustumCulled = false; under.count = 0; scene.add(under);
  const racers = createRacers(VIEW.most); racers.mesh.receiveShadow = shadows; scene.add(racers.mesh);
  const lift = new T.Matrix4().makeTranslation(0, .02, 0), m = new T.Matrix4();
  function carOf({ key, entry }) {
    let c = cars.get(key);
    if (!c) { const chassis = new T.Group(), body = new T.Group(); chassis.name = 'race-rival:' + key; chassis.add(body); scene.add(chassis); cars.set(key, c = { chassis, body, color: new T.Color(entry.paint), roll: 0, level: null, out: false }); }
    return c;
  }
  return {
    frame(list, viewer, dt = 0) {
      for (const b of batches) b.begin(); racers.begin();
      for (const c of cars.values()) c.chassis.visible = false;
      const away = list.map((it) => { // (null: not in the picture)
        const { pose } = it, x = pose.x - (viewer?.x ?? pose.x), z = pose.z - (viewer?.z ?? pose.z), d = Math.hypot(x, z);
        if (viewer?.dx === undefined) return d;
        const c = carOf(it), ahead = x * viewer.dx + z * viewer.dz; c.out = inTheWay(ahead, z * viewer.dx - x * viewer.dz, c.out);
        return c.out || ahead < -VIEW.behind ? null : d;
      }), level = levels(away);
      let n = 0;
      list.forEach((it, i) => {
        const c = carOf(it), p = it.pose;
        c.roll = (c.roll + (p.speed ?? 0) * dt / .34) % (2 * Math.PI); c.level = level[i];
        if (!level[i]) return;
        c.chassis.visible = true; placeVehicle(c.chassis, c.body, p, it.susp, null, LIFT_M); c.chassis.updateMatrixWorld(true);
        const shapes = files.get(it.entry.model); (shapes[level[i]] ?? shapes.mid).add(c.body.matrixWorld, c.chassis.matrixWorld, it.susp?.wheels, c.color, c.roll, p.steer ?? 0);
        if (level[i] !== 'far') racers.add(c.body.matrixWorld, it.entry.model, c.color);
        if (away[i] < 120 && n < VIEW.most) under.setMatrixAt(n++, m.multiplyMatrices(c.chassis.matrixWorld, lift));
      });
      under.count = n; under.visible = n > 0; under.instanceMatrix.needsUpdate = true;
      for (const b of batches) b.end(); racers.end();
    },
    more,
    root: (key) => cars.get(key)?.chassis ?? null,
    info: () => ({ cars: [...cars].map(([key, c]) => ({ key, level: c.level })) }),
  };
}
