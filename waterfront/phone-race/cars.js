// The drawn cars of the small phone game: the player's open two-seater in full, and the rivals.
import * as T from 'three';
import { createGltfLoader } from '../../src/render/gltf-loader.ts';
import { partsOf } from '../race/pack-view.js';
import { placeVehicle } from '../vehicle-ground.mjs';
import { wheelRollSpeed, wheelSteer } from '../tire-feedback.mjs';
import { wheelTravel } from '../driving-pose.mjs';
import { createCaster } from './caster.js';
import { coatMaterial, glowOf, oneShape } from './one-shape.js';
import { bend, putDents, roomForDents } from './dents.js';
import { fitPlate } from '../car-finish/california-plate.js';
import { CITY_ASSET_ROOT } from '../asset-root.mjs';
import playerUrl from './car/foschia-spider.glb?url';
import driverUrl from './car/foschia-driver.glb?url';
import shadowUrl from '../assets/cab/cab-contact-shadow.png?url';

/**
 * Make the pictures of these models at most `px` wide, before they are first drawn. The street fleet's are up to
 * 2,048 px: 120 MB on the graphics chip for the rivals of one race, which a phone never shows that large.
 */
export async function shrinkPictures(models, px = 512) {
  const wide = new Map();
  for (const model of models) model.traverse((it) => {
    for (const texture of Object.values(it.material ?? {})) if (texture?.isTexture && texture.source.data?.width > px) wide.set(texture.source, (wide.get(texture.source) ?? new Set()).add(texture));
  });
  await Promise.all([...wide].map(async ([source, textures]) => {
    const { data } = source, { width, height } = data;
    source.data = await createImageBitmap(data, { resizeWidth: px, resizeHeight: Math.max(1, Math.round(px * height / width)), resizeQuality: 'high', premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
    data.close?.();
    for (const texture of textures) texture.needsUpdate = true;
  }));
}

const WHEELS = ['FL', 'FR', 'RL', 'RR'], AXLES = [[0, 1], [2, 3]];
export const PLAYER_RIG = Object.freeze({ boom: .9, rise: .74, aim: 1.02 });

let shadowMap = null;
/** The soft dark patch under a car: one picture for all of them. */
export const shadowPicture = (anisotropy) => (shadowMap ??= Object.assign(new T.TextureLoader().load(shadowUrl), { anisotropy }));

/**
 * The soft dark patch on the road under a car of this size, in metres. The picture is dark on 60 % of its width and 83 % of
 * its length, and fades out from there: so the car stands in it, also in the shade of a house.
 */
export function contactShadow(width, length) {
  const material = new T.MeshBasicMaterial({ name: 'phone-car-shadow', color: 0, alphaMap: shadowPicture(4), transparent: true, opacity: .8, depthWrite: false });
  // The road is drawn up to some centimeters higher or lower than the plane that the car stands on. This patch counts as 4 %
  // nearer to the camera than it is: that is 9 cm of height for the camera behind the car, at every distance.
  material.onBeforeCompile = (shader) => { shader.vertexShader = shader.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n{ float nearer = mvPosition.z * .96; gl_Position.z = - ( projectionMatrix[ 2 ][ 2 ] * nearer + projectionMatrix[ 3 ][ 2 ] ) / nearer * gl_Position.w; }'); };
  material.customProgramCacheKey = () => 'phone-car-shadow';
  return Object.assign(new T.Mesh(new T.PlaneGeometry(width / .6, length / .83).rotateX(-Math.PI / 2), material), { name: 'phone-car-shadow', renderOrder: 5 });
}

/** The player's car, with its driver at the wheel. `more(paint)`: other parts of its body, as oneShape takes them, in the car's own space. */
export async function createPlayerCar({ scene, renderer }, { url = playerUrl, driver = driverUrl, lift = .225, paint = null, more = null } = {}) {
  const loader = createGltfLoader(renderer), { scene: model } = await loader.loadAsync(url), chassis = new T.Group(), body = new T.Group();
  chassis.name = 'player-car'; chassis.add(body); body.add(model); scene.add(chassis);
  if (driver) body.add((await loader.loadAsync(driver)).scene);
  const caster = createCaster(renderer, body); // (its wheels stand still in the shadow)
  const wheels = WHEELS.map((id) => {
    const node = model.getObjectByName('wheel_' + id);
    if (!node) return null;
    const hub = new T.Group();
    hub.position.copy(node.position); body.add(hub); hub.add(node); node.position.set(0, 0, 0); // (a wheel stays in its arch when the body leans)
    return { hub, node, y: hub.position.y, front: id[0] === 'F', radius: node.userData.radius ?? .34, roll: 0 };
  });
  // 26 meshes, 13 draws: the parts of the body without a picture are one shape (one-shape.js), and so are those of the
  // steering wheel; the two wheels of an axle are drawn together, the right one turned round. What a hit bends has dents (dents.js).
  const coat = coatMaterial(), plain = (o) => o.isMesh && !o.material.map && !o.material.transparent, half = new T.Matrix4().makeRotationY(Math.PI), m = new T.Matrix4();
  const drawn = (geometry, material, count, parent) => { const mesh = new T.InstancedMesh(geometry, material, count); mesh.name = 'player-car:' + material.name; mesh.frustumCulled = false; for (let i = 0; i < count; i++) mesh.setMatrixAt(i, m.identity()); parent.add(mesh); return mesh; };
  const bent = []; let brakes = 0; // (the wide cells of the tail light shine only while the car brakes; the thin bar above them is always on)
  const within = (node) => { // the parts of one node: [{ geometry, material, at }], and nothing of its own children's children that moves
    node.updateMatrixWorld(true); const back = node.matrixWorld.clone().invert(), parts = [];
    for (const o of node.isMesh ? [node, ...node.children] : node.children) if (o.isMesh) parts.push({ mesh: o, geometry: o.geometry, material: o.material, at: new T.Matrix4().multiplyMatrices(back, o.matrixWorld) });
    return parts;
  };
  for (const name of ['body', 'steering_wheel']) {
    const node = model.getObjectByName(name), parts = node ? within(node).filter((it) => plain(it.mesh)) : [];
    if (name === 'body' && more) parts.push(...more(paint ? new T.Color(paint) : node.children.find((o) => o.material?.name === 'paint').material.color));
    if (parts.length < 2) continue;
    for (const { mesh, material } of parts) { if (/^light_stop/.test(material.name)) brakes = glowOf({ color: material.color, emissive: material.emissive, emissiveIntensity: 2.4 }); mesh?.removeFromParent(); }
    const mesh = roomForDents(drawn(oneShape(parts), coat, 1, node)); if (name === 'body') bent.push(mesh);
  }
  for (const o of [...model.getObjectByName('body').children]) if (o.isMesh && /^(paint|plate)$/.test(o.material.name)) {
    const mesh = roomForDents(drawn(o.geometry, bend(o.material, { paint: o.material.name === 'paint' }), 1, o.parent)); mesh.setMatrixAt(0, o.matrix); bent.push(mesh); o.removeFromParent();
    if (o.material.name === 'plate') fitPlate(mesh); // (a California plate, drawn by the page: no download)
  }
  const axles = AXLES.map((pair) => pair.map((i) => wheels[i])).filter(([l, r]) => l && r).map((pair) => {
    const [parts] = pair.map(({ node }) => { const all = within(node); for (const { mesh } of all) mesh.removeFromParent(); return all; }), solid = parts.filter((it) => plain(it.mesh)), rest = parts.filter((it) => !plain(it.mesh));
    return { pair, meshes: [...(solid.length ? [roomForDents(drawn(oneShape(solid), coat, 2, body))] : []), ...rest.map((it) => drawn(it.geometry, it.material, 2, body))] };
  });
  for (const { meshes } of axles) for (const mesh of meshes) mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
  body.traverse((o) => {
    if (!o.isMesh) return;
    o.receiveShadow = !o.material.transparent;
    if (o.material.name === 'paint') { if (paint) o.material.color.set(paint); o.material.envMapIntensity = 1.7; }
  });
  body.add(caster.mesh); caster.set(0, new T.Matrix4()); caster.count = 1;
  const shadow = contactShadow(2, 4.6);
  shadow.position.y = .02; chassis.add(shadow);
  // His hands are still, so with him in the car the steering wheel turns only a little; he looks into the curve.
  const wheel = model.getObjectByName('steering_wheel'), head = body.getObjectByName('driver_head'), arch = new T.Vector3();
  const perSteer = (wheel?.userData.radPerSteer ?? -.75) * (head ? .2 : 1);
  return {
    chassis, body, model, shadow, coat,
    /** The color of its paint. */
    paint: bent.find((it) => it.material.name === 'paint').material.color,
    /** Its dents from now on: what crash.dents gives. */
    dents(list) { for (const mesh of bent) putDents(mesh, 0, list); },
    /** The car at pose c with its springs (as vehicle.js does it for the full game's cars). */
    place(c, springs, dt, braking = false) {
      coat.braking.value = braking ? brakes : 0;
      const pose = placeVehicle(chassis, body, c, springs, null, lift);
      body.updateMatrix();
      wheels.forEach((w, i) => {
        if (!w) return;
        const inArch = arch.set(w.hub.position.x, w.y, w.hub.position.z).applyMatrix4(body.matrix).y, angle = wheelSteer(c.steer ?? 0, i);
        w.hub.position.y = w.y + wheelTravel(w.y + pose.wheels[i], inArch, body.matrix.elements[5]);
        w.hub.rotation.y = -angle;
        w.node.rotation.x = (w.node.rotation.x - wheelRollSpeed(c, i, angle) * dt / w.radius) % (2 * Math.PI);
      });
      for (const { pair, meshes } of axles) for (const mesh of meshes) {
        pair.forEach(({ hub, node }, i) => { hub.updateMatrix(); node.updateMatrix(); m.multiplyMatrices(hub.matrix, node.matrix); mesh.setMatrixAt(i, i ? m.multiply(half) : m); });
        mesh.instanceMatrix.needsUpdate = true;
      }
      if (wheel) wheel.rotation.z = perSteer * (c.steer ?? 0);
      if (head) head.rotation.y += (-.3 * (c.steer ?? 0) - head.rotation.y) * Math.min(1, dt * 5);
    },
  };
}
