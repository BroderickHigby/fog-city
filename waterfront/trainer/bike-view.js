// The player's bike in the street: the bike model and its rider, put where the driven car is (its place on the
// ground, its heading and the grade), leaned into turns. Loaded only when the player first gets on the bike.
import * as T from 'three';
import { createBikeModel } from './bike-model.js';
import { loadBikeRider } from './bike-rider.js';

/** A bike without its rider: its lean on the road (rad) and how high its middle line lies there (m: on the end of the bar and a pedal). */
export const LIES = Object.freeze({ lean: 1.4, up: 0.16 });

export async function createBikeView(scene, { paint } = {}) {
  const root = new T.Group();
  root.name = 'trainer:bike-view';
  const lean = new T.Group(); // (leans about the line where the tyres touch the road)
  root.add(lean);
  const model = createBikeModel({ paint });
  lean.add(model.group);
  const shadow = model.group.getObjectByName('bike-shadow'); // (flat under the tyres: it would stand up beside a bike that lies)
  scene.add(root);
  let rider = null;
  loadBikeRider().then((r) => { rider = r; model.group.add(r.group); r.pose(0); }).catch((e) => console.warn('Bike rider unavailable', e));
  const at = new T.Vector3(), euler = new T.Euler(0, 0, 0, 'YXZ');
  return {
    root,
    setVisible(v) { root.visible = v; },
    setPaint: model.setPaint,
    setReflection: model.setReflection,
    /** `down`: its rider was thrown off, and it falls on its side (0 to 1). It lies on the road where the car is (the car's own roll says nothing about a bike), and its rider's figure is away: the one that tumbles is the player on foot (bail/). */
    update({ chassis, car, roll, crank, lean: angle, steer, screen, visible = true, down = 0 }) {
      root.visible = visible;
      if (!visible) return;
      if (chassis && !down) {
        // the cab's chassis carries the ground's height and grade at the car; the bike takes its place and pitch only
        chassis.updateMatrixWorld();
        chassis.getWorldPosition(at);
        euler.setFromQuaternion(chassis.getWorldQuaternion(new T.Quaternion()), 'YXZ');
        root.position.set(car.x, at.y - 0.02, car.z);
        root.rotation.set(euler.x, -car.heading, 0, 'YXZ');
      } else {
        root.position.set(car.x, car.y, car.z);
        root.rotation.set(car.pitch ?? 0, -car.heading, 0, 'YXZ');
      }
      lean.rotation.z = -(angle + (LIES.lean - angle) * down); // (a turn to the right, yawRate > 0, leans to the right: -Z roll)
      lean.position.y = LIES.up * down;
      model.pose({ roll, crank, steer });
      shadow.visible = !down;
      if (rider) rider.group.visible = !down;
      rider?.pose(crank);
      model.setScreen(screen);
    },
  };
}
