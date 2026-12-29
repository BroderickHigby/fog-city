// The player's bike in the street: the bike model and its rider, put where the driven car is (its place on the
// ground, its heading and the grade), leaned into turns. Loaded only when the player first gets on the bike.
import * as T from 'three';
import { createBikeModel } from './bike-model.js';
import { loadBikeRider } from './bike-rider.js';

export async function createBikeView(scene, { paint } = {}) {
  const root = new T.Group();
  root.name = 'trainer:bike-view';
  const lean = new T.Group(); // (leans about the line where the tyres touch the road)
  root.add(lean);
  const model = createBikeModel({ paint });
  lean.add(model.group);
  scene.add(root);
  let rider = null;
  loadBikeRider().then((r) => { rider = r; model.group.add(r.group); r.pose(0); }).catch((e) => console.warn('Bike rider unavailable', e));
  const at = new T.Vector3(), euler = new T.Euler(0, 0, 0, 'YXZ');
  return {
    root,
    setVisible(v) { root.visible = v; },
    setPaint: model.setPaint,
    setReflection: model.setReflection,
    update({ chassis, car, roll, crank, lean: angle, steer, screen, visible = true }) {
      root.visible = visible;
      if (!visible) return;
      if (chassis) {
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
      lean.rotation.z = -angle; // (a turn to the right, yawRate > 0, leans to the right: -Z roll)
      model.pose({ roll, crank, steer });
      rider?.pose(crank);
      model.setScreen(screen);
    },
  };
}
