// A jumping jack for any Rocketbox body: the arms go out to the sides and over the head while the feet hop apart, and
// back. Every arm bone is aimed by where it is in the body's own frame (x to the side, y up, the face to -z), not turned
// from the rest pose: the rest pose of the arms differs from outfit to outfit, and a turn from it put some hands
// behind the back (owner's play notes, 2026-12-24).
import { AnimationClip, AnimationMixer, Quaternion, QuaternionKeyframeTrack, Vector3, VectorKeyframeTrack } from 'three';

const STEPS = 32, TAU = Math.PI * 2;
/** Arm angle from straight down (rad), hands together at `open` 0 and over the head at 1; the bend of the elbow is on top. */
const ARM = { closed: .2, open: 2.72 }, SHRUG = .3, LEGS = .3, HOP_M = .1;
const FORWARD = new Vector3(0, 0, -1), SIDE = new Vector3(1, 0, 0);

/** How far open the body is (0 to 1), how high it hops and how much the knees give, at `phase` 0..1. */
export function jackAt(phase) {
  const open = .5 - .5 * Math.cos(phase * TAU), air = Math.sin(phase * TAU) ** 2;
  return { open, hop: HOP_M * air, knee: .05 + .2 * (1 - air) };
}

/**
 * Bake the clip on `body` (a clone of a GLTF scene with an idle clip). `standing`: on a bench, the arms only, no hop and
 * no legs apart. The body keeps the clip's first pose.
 */
export function bakeJack(body, animations, { standing = false } = {}) {
  const idle = animations.find((c) => c.name === 'idle');
  if (idle) { const mixer = new AnimationMixer(body); mixer.clipAction(idle).play(); mixer.update(0); }
  body.updateMatrixWorld(true);
  const get = (name) => body.getObjectByName('Bip01_' + name);
  const at = (bone) => body.worldToLocal(bone.getWorldPosition(new Vector3()));
  const frame = body.getWorldQuaternion(new Quaternion()), parent = new Quaternion(), swing = new Quaternion();
  const sides = ['L', 'R'].map((s) => {
    const part = Object.fromEntries(['Clavicle', 'UpperArm', 'Forearm', 'Hand', 'Thigh', 'Calf', 'Foot'].map((n) => [n, get(s + '_' + n)]));
    return { ...part, side: Math.sign(at(part.UpperArm).x) || 1 };
  });
  const moved = sides.flatMap((s) => [s.Clavicle, s.UpperArm, s.Forearm, s.Thigh, s.Calf, s.Foot]);
  const rest = new Map(moved.map((b) => [b, b.quaternion.clone()]));
  const direction = (bone, child) => at(child).sub(at(bone)).normalize();
  /** Turn `bone` by `q`, a turn in the body's frame. */
  function turn(bone, q) {
    bone.parent.getWorldQuaternion(parent).premultiply(swing.copy(frame).invert()); // parent in the body's frame
    bone.quaternion.premultiply(parent.clone().invert().multiply(q).multiply(parent));
    bone.updateMatrixWorld(true);
  }
  /** Aim `bone` at `angle` from straight down, out to its side and a little ahead of the body: first level with the side, then round. */
  function aim(bone, child, side, angle) {
    const down = new Vector3(side * Math.sin(.12), -Math.cos(.12), -.1).normalize();
    turn(bone, new Quaternion().setFromUnitVectors(direction(bone, child), down));
    turn(bone, new Quaternion().setFromAxisAngle(FORWARD, -side * (angle - .12)));
  }
  const baseY = body.position.y, ankle = () => Math.min(...sides.map((s) => s.Foot.getWorldPosition(new Vector3()).y));
  const sole = ankle();
  const times = [], positions = [], values = new Map(moved.map((b) => [b, []])), last = new Map();
  for (let i = 0; i <= STEPS; i++) {
    const { open, hop, knee } = jackAt(i / STEPS);
    body.position.y = baseY;
    for (const [bone, q] of rest) bone.quaternion.copy(q);
    body.updateMatrixWorld(true);
    for (const s of sides) {
      const angle = ARM.closed + (ARM.open - ARM.closed) * open, bend = .18 + .22 * open;
      turn(s.Clavicle, new Quaternion().setFromAxisAngle(FORWARD, -s.side * SHRUG * open));
      aim(s.UpperArm, s.Forearm, s.side, angle - bend * .3);
      aim(s.Forearm, s.Hand, s.side, angle + bend * open);
      if (!standing) {
        turn(s.Thigh, new Quaternion().setFromAxisAngle(FORWARD, -s.side * LEGS * open));
        turn(s.Foot, new Quaternion().setFromAxisAngle(FORWARD, s.side * LEGS * open));
      }
      const give = standing ? knee * .4 : knee;
      turn(s.Thigh, new Quaternion().setFromAxisAngle(SIDE, give));
      turn(s.Calf, new Quaternion().setFromAxisAngle(SIDE, -2 * give));
      turn(s.Foot, new Quaternion().setFromAxisAngle(SIDE, give));
    }
    positions.push(body.position.x, baseY + sole - ankle() + (standing ? 0 : hop), body.position.z);
    for (const [bone, list] of values) {
      // (the short way round between keys)
      const q = bone.quaternion.clone(), before = last.get(bone);
      if (before && before.dot(q) < 0) q.set(-q.x, -q.y, -q.z, -q.w);
      last.set(bone, q); list.push(...q.toArray());
    }
    times.push(i / STEPS);
  }
  return new AnimationClip('jumping-jack', 1, [new VectorKeyframeTrack('.position', times, positions),
    ...[...values].map(([bone, list]) => new QuaternionKeyframeTrack(bone.name + '.quaternion', times, list))]);
}
