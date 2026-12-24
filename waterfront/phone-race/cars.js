// The drawn cars of the small phone game: the player's open two-seater in full, and the rivals.
import * as T from 'three';
import { createGltfLoader } from '../../src/render/gltf-loader.ts';
import { partsOf } from '../race/pack-view.js';
import { placeVehicle } from '../vehicle-ground.mjs';
import { wheelRollSpeed, wheelSteer } from '../tire-feedback.mjs';
import { wheelTravel } from '../driving-pose.mjs';
import { createCaster } from './caster.js';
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

const WHEELS = ['FL', 'FR', 'RL', 'RR'];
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

/** The player's car, with its driver at the wheel. */
export async function createPlayerCar({ scene, renderer }, { url = playerUrl, driver = driverUrl, lift = .225, paint = null } = {}) {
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
  body.traverse((o) => {
    if (!o.isMesh) return;
    o.receiveShadow = !o.material.transparent;
    if (o.material.name === 'paint') { if (paint) o.material.color.set(paint); o.material.envMapIntensity = 1.7; }
  });
  // The wide cells of the tail light shine only while the car brakes; the thin bar above them is always on.
  let stop = null;
  model.traverse((o) => { if (o.material?.name === 'light_stop_cells') stop = o.material; });
  if (stop) stop.emissiveIntensity = 0;
  body.add(caster.mesh); caster.set(0, new T.Matrix4()); caster.count = 1;
  const shadow = contactShadow(2, 4.6);
  shadow.position.y = .02; chassis.add(shadow);
  // His hands are still, so with him in the car the steering wheel turns only a little; he looks into the curve.
  const wheel = model.getObjectByName('steering_wheel'), head = body.getObjectByName('driver_head'), arch = new T.Vector3();
  const perSteer = (wheel?.userData.radPerSteer ?? -.75) * (head ? .2 : 1);
  return {
    chassis, body, model, shadow,
    /** The car at pose c with its springs (as vehicle.js does it for the full game's cars). */
    place(c, springs, dt, braking = false) {
      if (stop) stop.emissiveIntensity = braking ? 2.4 : 0;
      const pose = placeVehicle(chassis, body, c, springs, null, lift);
      body.updateMatrix();
      wheels.forEach((w, i) => {
        if (!w) return;
        const inArch = arch.set(w.hub.position.x, w.y, w.hub.position.z).applyMatrix4(body.matrix).y, angle = wheelSteer(c.steer ?? 0, i);
        w.hub.position.y = w.y + wheelTravel(w.y + pose.wheels[i], inArch, body.matrix.elements[5]);
        w.hub.rotation.y = -angle;
        w.node.rotation.x = (w.node.rotation.x - wheelRollSpeed(c, i, angle) * dt / w.radius) % (2 * Math.PI);
      });
      if (wheel) wheel.rotation.z = perSteer * (c.steer ?? 0);
      if (head) head.rotation.y += (-.3 * (c.steer ?? 0) - head.rotation.y) * Math.min(1, dt * 5);
    },
  };
}
