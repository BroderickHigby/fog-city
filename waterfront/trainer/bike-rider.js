// The rider on the player's bike: one of the game's crowd bodies in a cycling jacket and tights (the runners' Rocketbox
// figure), seated on the saddle with hands on the hoods, its pedal stroke baked once into a clip from the boarding
// rig's solver (as the Marina trail's cyclists are, marina-trail/bikes.js) to this bike's own saddle, bars and cranks.
// Plus an aero road helmet and wrap glasses. loadBikeRider() → { group, pose(crank) }.
import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createGltfLoader } from '../../src/render/gltf-loader.ts';
import { snapshotPose, createRiderRig, solveFrame, eachVertex } from '../boarding/pose.mjs';
import kit from '../promenade/runners/models/jacket-tights.glb?url';
import { GEO } from './bike-model.js';

const V = (x, y, z) => new T.Vector3(x, y, z);
const STEPS = 24;
/** Where the hips sit over the saddle and how far the back bends forward (rad), on the hoods. */
export const SEAT = Object.freeze({ hips: V(0, 1.072, 0.25), lean: 1.18, nod: -0.9 });

/** Pedal axle centre (bike frame) for crank angle c (0 = right arm back, as the bike model's crankset turns). */
export function pedalAt(side, c, out = new T.Vector3()) {
  const s = side === 'R' ? 1 : -1;
  return out.set(s * 0.155, GEO.bb.y + s * GEO.crank * Math.sin(c), GEO.bb.z + s * GEO.crank * Math.cos(c));
}

function helmetGeometry() {
  // an aero road helmet: a smooth shell, long tail, vents along the top
  const shell = new T.SphereGeometry(1, 32, 20, 0, Math.PI * 2, 0, Math.PI * 0.62);
  shell.scale(0.108, 0.098, 0.142);
  shell.translate(0, -0.035, 0.012);
  const pos = shell.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const z = pos.getZ(i);
    if (z > 0.04) pos.setZ(i, z + (z - 0.04) * 0.55); // (the tail)
  }
  shell.computeVertexNormals();
  return shell;
}
let prototype;
function loadPrototype() {
  return (prototype ??= (async () => {
    const { scene: root, animations } = await createGltfLoader().loadAsync(kit);
    const idle = animations.find((a) => a.name === 'idle');
    if (idle) { const m = new T.AnimationMixer(root); m.clipAction(idle).play(); m.update(0); }
    const stand = snapshotPose(root);
    const rig = createRiderRig(root, { stand, seated: stand });
    const times = [], bodyPositions = [];
    const rotations = new Map(rig.list.filter(Boolean).map((b) => [b.name, []]));
    const hands = {}, feet = {};
    for (const [side, sign] of [['L', -1], ['R', 1]]) {
      hands[side] = { at: 'handlebar', w: 1, p: V(sign * 0.2, GEO.barY + 0.03, GEO.barZ - 0.115), x: V(0, -0.15, -1), y: V(sign * 0.25, -1, 0.1), curl: 0.75 };
      feet[side] = { ankle: V(), yaw: 0 };
    }
    let head = null;
    const pedal = new T.Vector3();
    for (let i = 0; i <= STEPS; i++) {
      const c = (i / STEPS) * Math.PI * 2;
      for (const side of ['L', 'R']) {
        pedalAt(side, c, pedal);
        // the ankle above and a little behind the pedal axle (the ball of the foot is over the axle)
        feet[side].ankle.set(pedal.x * 0.92, pedal.y + 0.088, pedal.z + 0.06);
      }
      solveFrame(rig, {
        seat: 0, openTop: true, yaw: 0,
        hips: SEAT.hips.clone().add(V(0.006 * Math.sin(c), 0, 0)),
        lean: SEAT.lean, twist: 0, side: 0.02 * Math.sin(c), nod: SEAT.nod, look: 0, splay: 0.6,
        hands, feet,
      });
      if (!i) {
        const box = new T.Box3();
        eachVertex(root, (v, b) => { if (b === 'Bip01_Head') box.expandByPoint(v); });
        head = box.getCenter(new T.Vector3());
        head.y = box.max.y - 0.088;
        head.z -= 0.005;
        root.getObjectByName('Bip01_Head').worldToLocal(head);
      }
      times.push(i / STEPS);
      bodyPositions.push(...root.position.toArray());
      for (const b of rig.list) if (b) rotations.get(b.name).push(...b.quaternion.toArray());
    }
    const tracks = [new T.VectorKeyframeTrack('.position', times, bodyPositions)];
    for (const [name, values] of rotations) {
      // (every bone, also those that hold still through the stroke: the clone starts from the standing pose)
      tracks.push(new T.QuaternionKeyframeTrack(name + '.quaternion', times, values));
    }
    root.traverse((o) => { if (o.isMesh) { o.frustumCulled = false; o.castShadow = true; o.receiveShadow = true; } });
    return { root, head, clip: new T.AnimationClip('Pedal', 1, tracks) };
  })().catch((e) => { prototype = undefined; throw e; }));
}

export async function loadBikeRider() {
  const { clone } = await import('three/addons/utils/SkeletonUtils.js');
  const proto = await loadPrototype();
  const group = new T.Group();
  group.name = 'trainer:rider';
  const body = clone(proto.root);
  group.add(body);
  const mixer = new T.AnimationMixer(body);
  mixer.clipAction(proto.clip).play();
  // helmet and glasses ride on the head bone's point
  const lid = new T.Group();
  const shellMat = new T.MeshPhysicalMaterial({ color: 0xeef0f2, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.1 });
  const ventMat = new T.MeshStandardMaterial({ color: 0x15171a, roughness: 0.6 });
  const shell = new T.Mesh(helmetGeometry(), shellMat); shell.castShadow = true; lid.add(shell);
  const vents = mergeGeometries([-0.05, -0.017, 0.017, 0.05].map((x) => new T.BoxGeometry(0.012, 0.008, 0.075).translate(x, 0.058 - Math.abs(x) * 0.25, -0.012)));
  lid.add(new T.Mesh(vents, ventMat));
  const glasses = new T.Mesh(new T.CylinderGeometry(0.094, 0.094, 0.022, 32, 1, true, -0.95, 1.9), new T.MeshPhysicalMaterial({ color: 0x6b4a2e, roughness: 0.08, metalness: 0.85, iridescence: 1, iridescenceIOR: 1.6, side: T.DoubleSide }));
  glasses.rotation.y = Math.PI;
  glasses.position.set(0, -0.092, -0.004);
  lid.add(glasses);
  group.add(lid);
  const bone = body.getObjectByName('Bip01_Head'), at = new T.Vector3();
  return {
    group,
    /** crank angle (rad) as the bike model's pose takes it. */
    pose(crank) {
      mixer.setTime((((crank / (Math.PI * 2)) % 1) + 1) % 1);
      group.updateMatrixWorld(true);
      bone.localToWorld(at.copy(proto.head));
      group.worldToLocal(at);
      lid.position.copy(at);
      lid.rotation.set(HELMET_PITCH, 0, 0);
    },
  };
}
/** The helmet's tilt (rad): the rider looks up the road with the back bent forward. */
const HELMET_PITCH = -0.12;
