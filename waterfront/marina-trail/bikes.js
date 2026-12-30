import { createTumbleBody, readPoints } from '../promenade/tumble-body.js';
import { upright } from '../promenade/tumble.mjs';
import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createGltfLoader } from '../../src/render/gltf-loader.ts';
import { compactCrowdAvatar, onlyRead } from '../../src/render/crowd-avatar-compact.ts';
import { HAIR_ALPHA_CUT } from '../../src/render/player-body.ts';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import teal from '../promenade/runners/models/tee-teal.glb?url';
import orange from '../promenade/runners/models/tee-orange.glb?url';
import { snapshotPose, createRiderRig, solveFrame, eachVertex } from '../boarding/pose.mjs';

const UP = new T.Vector3(0, 1, 0),
  skin = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.67, metalness: 0.13 });
const wheelRadius = 0.345,
  crankRadius = 0.165,
  crankY = 0.32;
const point = (x, y, z) => new T.Vector3(x, y, z);
function colors(g, hex) {
  const c = new T.Color(hex),
    n = g.attributes.position.count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(a, i * 3);
  g.setAttribute('color', new T.BufferAttribute(a, 3));
  g.deleteAttribute('uv');
  return g;
}
function tube(a, b, r, c, sides = 8) {
  const dir = point(...b).sub(point(...a)),
    g = new T.CylinderGeometry(r, r, dir.length(), sides);
  g.applyQuaternion(new T.Quaternion().setFromUnitVectors(UP, dir.normalize()));
  g.translate(...a.map((v, i) => (v + b[i]) / 2));
  return colors(g, c);
}
function oval(x, y, z, sx, sy, sz, hex) {
  return colors(new T.SphereGeometry(1, 12, 8).scale(sx, sy, sz).translate(x, y, z), hex);
}
const ring = (radius, t, c) => colors(new T.TorusGeometry(radius, t, 6, 36).rotateY(Math.PI / 2), c);
function merge(parts) {
  const g = mergeGeometries(parts);
  parts.forEach((p) => p.dispose());
  return g;
}
function bicycleFrame(paint) {
  const steel = 0x9caaac,
    dark = 0x252d31;
  const hub = [0, crankY, 0.08],
    seat = [0, 0.88, 0.21],
    neck = [0, 0.87, -0.39];
  const parts = [
    tube(hub, seat, 0.026, paint),
    tube(hub, [0, 0.72, -0.36], 0.036, paint),
    tube(seat, neck, 0.027, paint),
    tube([0, 0.7, -0.36], neck, 0.031, paint),
    tube(seat, [0, 0.97, 0.24], 0.019, steel),
    oval(0, 0.974, 0.24, 0.093, 0.035, 0.148, dark),
    tube(neck, [0, 0.995, -0.405], 0.018, steel),
    tube([-0.295, 0.995, -0.435], [0.295, 0.995, -0.435], 0.016, dark),
  ];
  for (const sign of [-1, 1]) {
    const h = [0.075 * sign, wheelRadius, 0.56],
      f = [0.06 * sign, wheelRadius, -0.53];
    parts.push(
      tube(seat, h, 0.012, paint),
      tube(h, hub, 0.014, paint),
      tube([0.047 * sign, 0.77, -0.38], f, 0.017, steel),
      tube([sign * 0.205, 0.995, -0.435], [sign * 0.3, 0.987, -0.411], 0.019, dark),
    );
  }
  parts.push(
    tube([0.095, crankY + 0.07, 0.08], [0.095, wheelRadius + 0.027, 0.56], 0.006, dark),
    tube([0.095, crankY - 0.07, 0.08], [0.095, wheelRadius - 0.027, 0.56], 0.006, dark),
  );
  return merge(parts);
}
const frames = [0x295b74, 0xca7146, 0x15958b].map(bicycleFrame);
const wheel = merge([
  ring(0.323, 0.022, 0x20282b),
  ring(0.298, 0.011, 0xb4c0bc),
  ...Array.from({ length: 16 }, (_, i) => {
    const theta = (i * Math.PI) / 8;
    return tube(
      [i % 2 ? 0.04 : -0.04, 0, 0],
      [0, Math.sin(theta) * 0.292, Math.cos(theta) * 0.292],
      0.0034,
      0x849294,
      4,
    );
  }),
  tube([-0.06, 0, 0], [0.06, 0, 0], 0.025, 0x68797d),
]);
const cranks = merge([
  ring(0.079, 0.007, 0x828e90).translate(0.09, 0, 0),
  tube([-0.11, 0, 0], [-0.11, 0, -crankRadius], 0.016, 0x6d777a),
  tube([0.11, 0, 0], [0.11, 0, crankRadius], 0.016, 0x6d777a),
]);
const pedal = colors(new T.BoxGeometry(0.105, 0.024, 0.065), 0x273036);
const helmets = [0xd9dfd0, 0xa64c37].map((paint) =>
  merge([
    oval(0, -0.024, 0, 0.101, 0.061, 0.126, 0x43474a),
    oval(0, -0.006, -0.004, 0.105, 0.07, 0.135, paint),
    ...[-0.045, 0, 0.045].map((x) => oval(x, 0.055 - Math.abs(x) * 0.18, -0.018, 0.009, 0.004, 0.053, 0x40494a)),
    ...[-1, 1].map((sign) => tube([sign * 0.09, -0.035, 0.03], [sign * 0.066, -0.135, -0.034], 0.004, 0x393b38)),
  ]),
);
// Tight tire contact shadows also work in the low-quality lighting mode.
let shadowMaterial;
function contactShadow() {
  if (!shadowMaterial) {
    const canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');
    for (const [x, y, width, length, opacity] of [
      [32, 64, 24, 56, 0.12],
      [32, 22, 10, 14, 0.38],
      [32, 106, 10, 14, 0.38],
    ]) {
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(width, length);
      const shade = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
      shade.addColorStop(0, 'rgba(24,28,30,' + opacity + ')');
      shade.addColorStop(1, 'rgba(24,28,30,0)');
      ctx.fillStyle = shade;
      ctx.fillRect(-1, -1, 2, 2);
      ctx.restore();
    }
    const texture = new T.CanvasTexture(canvas);
    texture.colorSpace = T.SRGBColorSpace;
    shadowMaterial = new T.MeshBasicMaterial({
      map: texture,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
  }
  const mesh = new T.Mesh(new T.PlaneGeometry(0.62, 1.68), shadowMaterial);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = 0.012;
  return mesh;
}
let prototypes;
export function loadCyclists() {
  return (prototypes ??= Promise.all(
    [teal, orange].map(async (url) => {
      const { scene: root, animations } = await createGltfLoader().register(onlyRead).loadAsync(url);
      const idle = animations.find((a) => a.name === 'idle');
      if (idle) {
        const m = new T.AnimationMixer(root);
        m.clipAction(idle).play();
        m.update(0);
      }
      const stand = snapshotPose(root),
        rig = createRiderRig(root, { stand, seated: stand });
      const times = [],
        bodyPositions = [],
        rotations = new Map(rig.list.filter(Boolean).map((b) => [b.name, []]));
      const bars = {},
        feet = {};
      for (const [side, sign] of [
        ['L', -1],
        ['R', 1],
      ]) {
        bars[side] = {
          at: 'handlebar',
          w: 1,
          p: point(sign * 0.245, 1.01, -0.423),
          x: point(0, -0.32, -1),
          y: point(0, -1, 0.32),
          curl: 0.7,
        };
        feet[side] = { ankle: point(0, 0, 0), yaw: 0 };
      }
      let head;
      for (let i = 0; i <= 20; i++) {
        const phase = (i * Math.PI) / 10;
        for (const [side, sign] of [
          ['L', -1],
          ['R', 1],
        ])
          feet[side].ankle.set(
            sign * 0.17,
            crankY + 0.095 - sign * crankRadius * Math.sin(phase),
            0.12 + sign * crankRadius * Math.cos(phase),
          );
        solveFrame(rig, {
          seat: 0,
          openTop: true,
          yaw: 0,
          hips: point(0.008 * Math.sin(phase), 1.03, 0.205),
          lean: 0.37,
          twist: 0,
          side: 0.018 * Math.sin(phase),
          nod: -0.17,
          look: 0,
          hands: bars,
          feet,
        });
        if (!i) {
          const box = new T.Box3();
          eachVertex(root, (v, b) => {
            if (b === 'Bip01_Head') box.expandByPoint(v);
          });
          head = box.getCenter(new T.Vector3());
          head.y = box.max.y - 0.061;
          head.z -= 0.025;
          // Keep the shell attached when the rider leans into a pedal stroke.
          root.getObjectByName('Bip01_Head').worldToLocal(head);
        }
        times.push(i / 20);
        bodyPositions.push(...root.position.toArray());
        for (const b of rig.list) if (b) rotations.get(b.name).push(...b.quaternion.toArray());
      }
      const tracks = [new T.VectorKeyframeTrack('.position', times, bodyPositions)];
      for (const [name, values] of rotations) {
        if (values.some((v, i) => Math.abs(v - values[i % 4]) > 1e-5))
          tracks.push(new T.QuaternionKeyframeTrack(name + '.quaternion', times, values));
      }
      // One skin with one program, the walkers' own: hair, face and body as three stopped the picture for 0.3 to 0.6 s at a
      // race start (Mac, 2026-12-25). The authored parts still work when a file cannot be joined.
      try { await compactCrowdAvatar(root, { alphaTest: HAIR_ALPHA_CUT, side: T.FrontSide }); } catch { /* keep the authored parts */ }
      root.traverse((o) => {
        if (o.isMesh) {
          o.frustumCulled = false;
          o.receiveShadow = true;
          o.castShadow = true;
        }
      });
      return { root, head, clip: new T.AnimationClip('Pedal', 1, tracks) };
    }),
  ).catch((error) => {
    prototypes = undefined;
    throw error;
  }));
}
export function createBicycle(i, prototype) {
  const group = new T.Group(), machine = new T.Group();
  group.add(machine);
  group.name = 'waterfront:cyclist-' + i;
  const mesh = (geo, parent = machine) => {
    const m = new T.Mesh(geo, skin);
    m.receiveShadow = true;
    parent.add(m);
    return m;
  };
  group.add(contactShadow());
  mesh(frames[i % frames.length]).castShadow = true;
  const wheels = [mesh(wheel), mesh(wheel)];
  wheels[0].position.set(0, wheelRadius, -0.53);
  wheels[1].position.set(0, wheelRadius, 0.56);
  const arms = mesh(cranks);
  arms.position.set(0, crankY, 0.08);
  const platforms = [mesh(pedal), mesh(pedal)];
  const body = clone(prototype.root);
  group.add(body);
  const helmet = mesh(helmets[i % 2], group);
  const bone = body.getObjectByName('Bip01_Head'),
    headPoint = new T.Vector3();
  const mixer = new T.AnimationMixer(body);
  mixer.clipAction(prototype.clip).play();
  const tumble = createTumbleBody(), rest = new T.Quaternion(), turn = new T.Quaternion();
  let down = 0, saddled = false;
  function wearHelmet() {
    bone.localToWorld(headPoint.copy(prototype.head));
    group.worldToLocal(headPoint);
    helmet.position.copy(headPoint);
  }
  return {
    group,
    /** The rider's joints as drawn (promenade/tumble.mjs). */
    points: () => readPoints(body),
    /** Off the bicycle (promenade/tumble.mjs): the rider falls, gets up and walks back to it; it lies on its side until then. */
    fallen(w, y, dt) {
      if (!saddled) { bone.getWorldQuaternion(rest).premultiply(group.getWorldQuaternion(turn).invert()); saddled = true; }
      const home = w.fall.phase === 'back' && Math.hypot(w.x - group.position.x, w.z - group.position.z) < 1.2;
      down = Math.max(0, Math.min(1, down + dt * (home ? -2.5 : 3)));
      const flat = down * down * (3 - 2 * down), [px, pz] = w.fall.push ?? [0, 0], yaw = group.rotation.y;
      machine.rotation.z = (i % 2 ? 1 : -1) * 1.45 * flat;
      // (pushed a little way on, in the group's own frame)
      machine.position.set((px * Math.cos(yaw) - pz * Math.sin(yaw)) * 1.3 * flat, 0.05 * flat, (px * Math.sin(yaw) + pz * Math.cos(yaw)) * 1.3 * flat);
      group.updateMatrixWorld(true);
      tumble.pose(body, w, w.fall.points ?? upright(w, y));
      wearHelmet();
      bone.getWorldQuaternion(helmet.quaternion).premultiply(group.getWorldQuaternion(turn).invert()).multiply(turn.copy(rest).invert());
    },
    pose(phase, roll) {
      if (saddled) { saddled = false; down = 0; tumble.restore(); machine.rotation.z = 0; machine.position.set(0, 0, 0); helmet.quaternion.identity(); }
      mixer.setTime((((phase / (2 * Math.PI)) % 1) + 1) % 1);
      wearHelmet();
      for (const w of wheels) w.rotation.x = roll;
      arms.rotation.x = phase;
      for (let n = 0; n < 2; n++) {
        const side = n ? 1 : -1;
        platforms[n].position.set(
          side * 0.163,
          crankY - side * crankRadius * Math.sin(phase),
          0.08 + side * crankRadius * Math.cos(phase),
        );
      }
    },
  };
}
