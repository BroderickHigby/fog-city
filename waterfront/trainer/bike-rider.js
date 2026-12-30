// The rider on the player's bike: one of the game's crowd bodies in a cycling jacket and tights (the runners' Rocketbox
// figure), seated on the saddle with hands on the hoods, its pedal stroke baked once into a clip from the boarding
// rig's solver (as the Marina trail's cyclists are, marina-trail/bikes.js) to this bike's own saddle, bars and cranks.
// Plus an aero road helmet. loadBikeRider() → { group, pose(crank) }.
import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createGltfLoader } from '../../src/render/gltf-loader.ts';
import { snapshotPose, createRiderRig, solveFrame, eachVertex } from '../boarding/pose.mjs';
import jacket from '../promenade/runners/models/jacket-tights.glb?url';
import tee from '../promenade/runners/models/tee-tights.glb?url';
import singlet from '../promenade/runners/models/singlet-blue.glb?url';
/** The rider's kit: a runner's figure in tights (the closest the crowd has to a cycling kit). */
export const KITS = Object.freeze({ jacket, tee, singlet });
const kitUrl = () => KITS[new URLSearchParams(globalThis.location?.search ?? '').get('kit')] ?? KITS.tee;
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

/**
 * A road helmet, in the helmet's frame (x right, y up, -z ahead): a shell drawn round a front-to-back axis, so its
 * lines run from the brow to the tail as a helmet's vents and ribs do; the tail drawn out to a point at the back and
 * pulled down. shell(θ, φ): θ round the axis (0 = right, π/2 = top), φ from the tail (0) to the brow (π).
 */
const HELMET_SHAPE = Object.freeze({ a: 0.112, b: 0.122, c: 0.15, down: -0.055, back: 0.012 });
function shellPoint(th, ph, lift = 0, out = new T.Vector3()) {
  const { a, b, c, down, back } = HELMET_SHAPE;
  const tail = Math.max(0, 1 - ph / 1.0) ** 2;                    // 1 at the tail's point, 0 from φ = 1 on
  const narrow = 1 - 0.38 * tail;
  const r = 1 + lift;
  out.set(a * r * Math.sin(ph) * Math.cos(th) * narrow, b * r * Math.sin(ph) * Math.sin(th), c * r * Math.cos(ph));
  out.z += 0.04 * tail; out.y += -0.03 * tail + down; out.z += back;
  return out;
}
function surface(th0, th1, ph0, ph1, nt, np, lift = 0) {
  const pos = [], index = [], v = new T.Vector3();
  for (let j = 0; j <= np; j++) for (let i = 0; i <= nt; i++) { shellPoint(th0 + (th1 - th0) * i / nt, ph0 + (ph1 - ph0) * j / np, lift, v); pos.push(v.x, v.y, v.z); }
  for (let j = 0; j < np; j++) for (let i = 0; i < nt; i++) { const k = j * (nt + 1) + i; index.push(k, k + nt + 1, k + 1, k + 1, k + nt + 1, k + nt + 2); }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setIndex(index); g.computeVertexNormals();
  return g;
}
/** The vents: slots along the shell, three each side of the middle, dark and set just proud of it. */
const VENTS = Object.freeze([0.1, 0.3, 0.52].flatMap((d) => [Math.PI / 2 - d, Math.PI / 2 + d]));
function helmetParts() {
  const shell = surface(-0.14 * Math.PI, 1.14 * Math.PI, 0.02, Math.PI - 0.5, 40, 36);
  const vents = mergeGeometries(VENTS.map((th, k) => surface(th - 0.055, th + 0.055, k < 2 ? 0.55 : 0.75, k < 2 ? 2.35 : 2.15, 3, 18, 0.012)));
  // two stripes of colour along the ribs between the middle vents and the next
  const stripes = mergeGeometries([Math.PI / 2 - 0.2, Math.PI / 2 + 0.2].map((th) => surface(th - 0.022, th + 0.022, 0.3, 2.5, 2, 22, 0.008)));
  // the brow's edge and the rim: a darker band round the shell's lower edge
  const rim = mergeGeometries([surface(-0.14 * Math.PI, -0.1 * Math.PI, 0.02, Math.PI - 0.5, 2, 36, 0.004), surface(1.1 * Math.PI, 1.14 * Math.PI, 0.02, Math.PI - 0.5, 2, 36, 0.004), surface(-0.14 * Math.PI, 1.14 * Math.PI, Math.PI - 0.56, Math.PI - 0.5, 40, 2, 0.004)]);
  // the straps: from in front of and behind each ear down to a buckle under the jaw
  const strap = (from, to) => { const d = to.clone().sub(from), g = new T.BoxGeometry(0.012, d.length(), 0.003); g.translate(0, d.length() / 2, 0); g.lookAt(d); g.rotateX(Math.PI / 2); g.translate(from.x, from.y, from.z); return g; };
  const straps = [];
  for (const s of [-1, 1]) {
    const front = shellPoint(s > 0 ? -0.1 * Math.PI : 1.1 * Math.PI, 2.2), rear = shellPoint(s > 0 ? -0.1 * Math.PI : 1.1 * Math.PI, 1.25), ear = new T.Vector3(s * 0.078, -0.135, -0.02), chin = new T.Vector3(s * 0.03, -0.19, -0.075);
    straps.push(strap(front, ear), strap(rear, ear), strap(ear, chin));
  }
  // the fit dial at the back of the head, under the tail
  const dial = new T.CylinderGeometry(0.018, 0.018, 0.012, 14).rotateX(Math.PI / 2).translate(0, -0.1, 0.105);
  return { shell, vents, stripes, rim, straps: mergeGeometries([...straps, dial.toNonIndexed().index ? dial : dial]) };
}
let prototype;
function loadPrototype() {
  return (prototype ??= (async () => {
    const { scene: root, animations } = await createGltfLoader().loadAsync(kitUrl());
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
    return { root, clip: new T.AnimationClip('Pedal', 1, tracks) };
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
  const parts = helmetParts();
  const mats = {
    shell: new T.MeshPhysicalMaterial({ color: 0x1f2328, roughness: 0.42, clearcoat: 0.6, clearcoatRoughness: 0.3 }),
    vents: new T.MeshStandardMaterial({ color: 0x07080a, roughness: 0.9 }),
    stripes: new T.MeshPhysicalMaterial({ color: 0xc0362c, roughness: 0.35, clearcoat: 0.6 }),
    rim: new T.MeshStandardMaterial({ color: 0x0d0e10, roughness: 0.5 }),
    straps: new T.MeshStandardMaterial({ color: 0x141518, roughness: 0.8 }),
  };
  for (const k of Object.keys(parts)) { const m = new T.Mesh(parts[k], mats[k]); m.castShadow = k === 'shell'; lid.add(m); }
  group.add(lid);
  // the helmet goes on the skull: from the head bone (at the top of the neck) up along the neck's line
  const bone = body.getObjectByName('Bip01_Head'), neck = body.getObjectByName('Bip01_Neck');
  const at = new T.Vector3(), up = new T.Vector3(), fwd = new T.Vector3(), Y = new T.Vector3(0, 1, 0);
  return {
    group,
    /** crank angle (rad) as the bike model's pose takes it. */
    pose(crank) {
      mixer.setTime((((crank / (Math.PI * 2)) % 1) + 1) % 1);
      group.updateMatrixWorld(true);
      group.worldToLocal(bone.getWorldPosition(at));
      group.worldToLocal(neck.getWorldPosition(up));
      up.subVectors(at, up).normalize();
      fwd.set(0, 0, -1).addScaledVector(up, up.z).normalize();
      // (the neck leans far forward with the back; the head is raised to look up the road, so the skull's top is
      // above the neck's end rather than along its line)
      lid.position.copy(at).addScaledVector(up, HELMET.along).addScaledVector(Y, HELMET.up).addScaledVector(fwd, HELMET.ahead);
      lid.rotation.set(HELMET_PITCH, 0, 0);
    },
  };
}
/** The helmet's tilt (rad): the rider looks up the road with the back bent forward. */
const HELMET_PITCH = 0.18;
/** The helmet's place from the head bone: along the neck's line and forward of it (m). */
const HELMET = Object.freeze({ along: 0.05, up: 0.15, ahead: 0.01 });
