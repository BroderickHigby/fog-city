// The drawn cars of the small phone game: the player's open two-seater in full, and the rivals.
import * as T from 'three';
import { createGltfLoader } from '../../src/render/gltf-loader.ts';
import { partsOf } from '../race/pack-view.js';
import { placeVehicle } from '../vehicle-ground.mjs';
import { wheelRollSpeed, wheelSteer } from '../tire-feedback.mjs';
import { wheelTravel } from '../driving-pose.mjs';
import { CITY_ASSET_ROOT } from '../asset-root.mjs';
import playerUrl from './car/foschia-spider.glb?url';
import shadowUrl from '../assets/cab/cab-contact-shadow.png?url';

const WHEELS = ['FL', 'FR', 'RL', 'RR'];
export const PLAYER_RIG = Object.freeze({ boom: .9, rise: .74, aim: 1.02 });

function contactShadow(anisotropy, width = 2.5, length = 5.1) {
  const alphaMap = new T.TextureLoader().load(shadowUrl);
  alphaMap.anisotropy = anisotropy;
  const mesh = new T.Mesh(new T.PlaneGeometry(width, length), new T.MeshBasicMaterial({ color: 0, alphaMap, transparent: true, opacity: .72, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -12 }));
  mesh.rotation.x = -Math.PI / 2; mesh.renderOrder = 5;
  return mesh;
}

/** The player's car. */
export async function createPlayerCar({ scene, renderer }, { url = playerUrl, lift = .225, paint = null } = {}) {
  const { scene: model } = await createGltfLoader(renderer).loadAsync(url), chassis = new T.Group(), body = new T.Group();
  chassis.name = 'player-car'; chassis.add(body); body.add(model); scene.add(chassis);
  const wheels = WHEELS.map((id) => {
    const node = model.getObjectByName('wheel_' + id);
    if (!node) return null;
    const hub = new T.Group();
    hub.position.copy(node.position); chassis.add(hub); hub.add(node); node.position.set(0, 0, 0);
    return { hub, node, y: hub.position.y, front: id[0] === 'F', radius: node.userData.radius ?? .34, roll: 0 };
  });
  model.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = !o.material.transparent; o.receiveShadow = !o.material.transparent;
    if (o.material.name === 'paint') { if (paint) o.material.color.set(paint); o.material.envMapIntensity = 1.7; }
  });
  // The wide cells of the tail light shine only while the car brakes; the thin bar above them is always on.
  let stop = null;
  model.traverse((o) => { if (o.material?.name === 'light_stop_cells') stop = o.material; });
  if (stop) stop.emissiveIntensity = 0;
  const shadow = contactShadow(4);
  shadow.position.y = .02; chassis.add(shadow);
  const wheel = model.getObjectByName('steering_wheel'), arch = new T.Vector3();
  return {
    chassis, model, shadow,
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
      if (wheel) wheel.rotation.z = (wheel.userData.radPerSteer ?? -.75) * (c.steer ?? 0);
    },
  };
}
