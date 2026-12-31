// A Marina trail or bike lane cyclist thrown off their bicycle, as the web game draws one
// (waterfront/marina-trail/bikes.js createBicycle `points` and `fallen`, view.js update): the cab that
// touches a bicycle throws its rider off it (promenade/crowd.mjs meetPlayer, tumble.mjs knockOver, the
// game's own, run by the drive's crowd); the bicycle tips over onto its side and is pushed a little way
// on, the rider's body follows the fall's fourteen joints (promenade/tumble-body.js, the game's own, on
// a skeleton like the drawn one), the helmet stays on the head, and when the rider has walked back to
// it the bicycle stands up again and they ride on.
//
// The game poses the drawn body itself, in its page; the drive has no page, so each bike of the pool
// gets a skeleton of three's bones from the scene's record (export-scene.mjs exportTrailLife: the
// skin's joints, their rests and the pedalling's keys, game-trail-life.mjs cyclistRig), posed as the
// game's mixer poses the body (tools/cyclist-pose.mjs pedalLocals, which the trail tests hold to the
// game's bikes) under a group where the bike's group stands. On it, bikes.js's own lines, mirrored
// word for word under the drift guard: `points` reads the joints as drawn (readPoints, the game's),
// `fallen` turns the machine and poses the body and the helmet. trail-falls.spec-node.mjs holds both to
// the game's own bikes.
import { Bone, Group, Quaternion, Vector3 } from 'three';
import { createTumbleBody, readPoints } from '../../waterfront/promenade/tumble-body.js';
import { upright } from '../../waterfront/promenade/tumble.mjs';
import { pedalLocals } from '../tools/cyclist-pose.mjs';

/**
 * A fallen bike's numbers: [its place in the pool, the machine's tip about the bike's z, the
 * machine's place (x, y, z), the helmet's place (x, y, z) and turn (x, y, z, w), the body's joint
 * count n], then TRAIL_FALL_JOINT for each of its n joints in the skin's order: its place and turn
 * (x, y, z, w), the top's in the bike's frame, the others' in their parent's.
 */
export const TRAIL_FALL_HEAD = 13;
export const TRAIL_FALL_JOINT = 7;

/**
 * The pool's bikes as fallen riders draw them, from the record's `bodies` ([{ joints, pedal }], a
 * bike's body the place % 2'th, as bikes.js createBicycle `prototype` is `bodies[i % 2]`).
 * `riding(place, x, y, z, heading, phase)` for a bike drawn with its rider on it, `fallen(place, w,
 * x, y, z, heading, phase, dt)` for one whose rider `w` is in a fall (at the bike's place and turn,
 * its pedals stopped at `phase`), `points(place)` the rider's joints as last drawn, `pack(place, out)`.
 */
export function createTrailFalls(bodies) {
  const bikes = new Map();
  function bikeOf(place) {
    let b = bikes.get(place);
    if (b) return b;
    const body = bodies[place % bodies.length], group = new Group();
    const bones = body.joints.map((j) => { const bone = new Bone(); bone.name = j.name; return bone; });
    body.joints.forEach((j, i) => (j.parent < 0 ? group : bones[j.parent]).add(bones[i]));
    b = { place, body, group, bones, bone: bones[body.pedal.head.joint], head: new Vector3().fromArray(body.pedal.head.point),
      tumble: createTumbleBody(), rest: new Quaternion(), turn: new Quaternion(), headPoint: new Vector3(),
      helmet: { position: new Vector3(), quaternion: new Quaternion() }, machine: { tilt: 0, at: [0, 0, 0] },
      down: 0, saddled: false, drawn: null, fallen: false };
    bikes.set(place, b);
    return b;
  }
  /** The body on its bike as the mixer pedals it (bikes.js pose: `mixer.setTime(...)`), the bike where view.js stands it. */
  function ride(b) {
    const [x, y, z, heading, phase] = b.drawn;
    b.group.position.set(x, y, z);
    b.group.rotation.y = -heading;
    pedalLocals(b.body.pedal, b.body.joints, phase).forEach((l, i) => {
      const bone = b.bones[i];
      bone.position.fromArray(l.t); bone.quaternion.fromArray(l.r); bone.scale.fromArray(l.s);
    });
  }
  // (bikes.js createBicycle: `const { group, machine, helmet, bone, prototype.head } ...`, here the bike's own)
  function wearHelmet(b) {
    const { bone, group, headPoint, helmet } = b;
    bone.localToWorld(headPoint.copy(b.head));
    group.worldToLocal(headPoint);
    helmet.position.copy(headPoint);
  }
  return {
    riding(place, x, y, z, heading, phase) {
      const b = bikeOf(place);
      b.drawn = [x, y, z, heading, phase];
      // (bikes.js pose: back on the bicycle)
      if (b.saddled) { b.saddled = false; b.down = 0; b.tumble.restore(); b.machine.tilt = 0; b.machine.at = [0, 0, 0]; b.helmet.quaternion.identity(); }
      b.fallen = false;
    },
    fallen(place, w, x, y, z, heading, phase, dt) {
      const b = bikeOf(place), { group, bone, rest, turn, helmet } = b;
      b.drawn = [x, y, z, heading, phase];
      // (the body as the mixer left it, the last pose before the fall: what the tumble turns from)
      b.tumble.restore();
      ride(b);
      // bikes.js fallen, mirrored (drift-guard.spec-node.mjs):
      if (!b.saddled) { bone.getWorldQuaternion(rest).premultiply(group.getWorldQuaternion(turn).invert()); b.saddled = true; }
      const home = w.fall.phase === 'back' && Math.hypot(w.x - group.position.x, w.z - group.position.z) < 1.2;
      b.down = Math.max(0, Math.min(1, b.down + dt * (home ? -2.5 : 3)));
      const down = b.down, flat = down * down * (3 - 2 * down), [px, pz] = w.fall.push ?? [0, 0], yaw = group.rotation.y;
      b.machine.tilt = (place % 2 ? 1 : -1) * 1.45 * flat;
      // (pushed a little way on, in the group's own frame)
      b.machine.at = [(px * Math.cos(yaw) - pz * Math.sin(yaw)) * 1.3 * flat, 0.05 * flat, (px * Math.sin(yaw) + pz * Math.cos(yaw)) * 1.3 * flat];
      group.updateMatrixWorld(true);
      b.tumble.pose(group, w, w.fall.points ?? upright(w, y));
      wearHelmet(b);
      bone.getWorldQuaternion(helmet.quaternion).premultiply(group.getWorldQuaternion(turn).invert()).multiply(turn.copy(rest).invert());
      b.fallen = true;
    },
    /** bikes.js `points: () => readPoints(body)`: the rider's joints as the bike last drew them, or null. */
    points(place) {
      const b = bikes.get(place);
      if (!b?.drawn) return null;
      if (!b.fallen) ride(b);
      return readPoints(b.group);
    },
    /** The fallen bike at `place` as TRAIL_FALL_HEAD + TRAIL_FALL_JOINT a joint numbers, pushed onto `out`. */
    pack(place, out) {
      const b = bikes.get(place);
      if (!b?.fallen) return out;
      out.push(place, b.machine.tilt, ...b.machine.at, ...b.helmet.position.toArray(), ...b.helmet.quaternion.toArray(), b.bones.length);
      for (const bone of b.bones) out.push(...bone.position.toArray(), ...bone.quaternion.toArray());
      return out;
    },
    /** The bike at `place` for the tests: its group (the bike's frame), bones, machine and helmet. */
    bike: (place) => bikes.get(place) ?? null,
  };
}
