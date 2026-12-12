// A brief look at a passing vehicle or pedestrian without turning the walk animation or changing the
// person's path. All angles are local to the facing of the rendered body (which trails
// the simulation during turns). Right in the street frame is negative yaw in Three.
import { Quaternion, Vector3 } from 'three';

export function glanceYaw(w, heading, car, hornAge, y, player = null) {
  if (w.dodge || w.jog || w.hailActive || w.id % 4 === 1) return 0;
  // A passing player on the same level catches a walker's eye briefly.
  // Conversation partners keep their attention on each other.
  const passing = player && Math.abs(y - player.y) < 1.4 && w.mode === 'walk' &&
    (w.v > .2 || Math.abs(player.speed) > .2) && !w.chat && Math.hypot(player.x-w.x, player.z-w.z) < 3.4;
  const target = passing ? player : car;
  if (Math.abs(y - target.y) > 3) return 0;
  const dx = target.x - w.x, dz = target.z - w.z;
  const d = Math.hypot(dx, dz);
  const heard = hornAge >= .1 + (w.id % 13) * .02 && hornAge < 1 + (w.id % 5) * .1;
  // Stopped listeners already turn their whole body to face the horn.
  const listening = !passing && heard && w.v > .2;
  const range = passing ? 3.4 : listening ? 18 : 6 + (w.id % 5);
  if (d < .6 || d >= range || (!passing && !listening && (w.id % 2 || !(Math.abs(car.speed) > 4)))) return 0;
  const relative = Math.atan2(dx, -dz) - heading;
  const angle = Math.atan2(Math.sin(relative), Math.cos(relative));
  // Release the look as the target passes behind the shoulder.
  const weight = Math.min(1, (range - d) / 2, Math.max(0, (2.1 - Math.abs(angle)) / .6));
  return weight ? -Math.max(-.64, Math.min(.64, angle)) * weight : 0;
}

export function createGlances() {
  const rigs = new WeakMap(), posed = [];
  const up = new Vector3(), parent = new Quaternion(), turn = new Quaternion();
  return {
    // Undo the additive layer before the mixer evaluates the next frame, including
    // culled people and clips that don't have a head track.
    begin() {
      for (const rig of posed) rig.head.quaternion.copy(rig.original);
      posed.length = 0;
    },
    apply(root, target, dt, continuous) {
      if (!root) return;
      let rig = rigs.get(root);
      if (!rig) {
        if (!target) return;
        const head = root.getObjectByName('Bip01_Head');
        if (!head?.parent) return;
        rig = { head, original: new Quaternion(), yaw: 0 };
        rigs.set(root, rig);
      }
      if (!continuous) rig.yaw = 0;
      rig.yaw += (target - rig.yaw) * (1 - Math.exp(-9 * Math.max(0, dt)));
      if (Math.abs(rig.yaw) < .001) return;
      const { head } = rig;
      rig.original.copy(head.quaternion);
      head.parent.getWorldQuaternion(parent);
      up.set(0, 1, 0).applyQuaternion(parent.invert());
      head.quaternion.premultiply(turn.setFromAxisAngle(up, rig.yaw));
      posed.push(rig);
    },
  };
}
