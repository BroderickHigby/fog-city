// One animal of the wild surprises on the screen: its packed model (assets/creatures), its hide, and hands to pose it.
// Every bone rests with no turn of its own, so a pose is one direction or one turn per bone:
//   aim(name, x, y, z)     the bone points this way (the animal's frame: -z ahead, +y up, +x right); its children go along
//   turn(name, x, y, z)    small turns about its rest: x nods up, y looks left, z leans left (radians)
// Loaded the first time the player comes near (index.js), so nothing here is on the way to the first frame.
import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

const hides = new Map();
/** The animals' skin: colors (and roughness in their alpha) from the points, and one repeating picture of scales or fur. */
function hide(url, { bump = 1, wet = 0 } = {}) {
  const key = url + bump + ':' + wet;
  if (hides.has(key)) return hides.get(key);
  const map = new T.TextureLoader().load(url);
  map.wrapS = map.wrapT = T.RepeatWrapping; map.anisotropy = 4;
  const m = new T.MeshStandardMaterial({ vertexColors: true, normalMap: map, normalScale: new T.Vector2(bump, bump), roughness: 1, metalness: 0, name: 'wild hide' });
  m.onBeforeCompile = (s) => {
    s.uniforms.uWet = { value: wet }; // (not a number in the text: all animals then share one program)
    s.fragmentShader = ('uniform float uWet;\n' + s.fragmentShader)
      // (the packed colors are sRGB bytes: dark skin keeps its steps)
      .replace('#include <color_fragment>', 'diffuseColor.rgb *= pow(vColor.rgb, vec3(2.2));')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(vColor.a - uWet, .06, 1.);');
  };
  m.customProgramCacheKey = () => 'wild-hide';
  hides.set(key, m);
  return m;
}

const loads = new Map();
/** The model file, once: a lost download is asked for again the next time. */
function load(url) {
  if (!loads.has(url)) loads.set(url, new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(url).catch((e) => { loads.delete(url); throw e; }));
  return loads.get(url);
}

const V = new T.Vector3(), Q = new T.Quaternion(), P = new T.Quaternion(), E = new T.Euler();

export async function loadAnimal(url, skin, look = {}) {
  // (a second one of the same kind gets bones of its own)
  const gltf = await load(url), scene = gltf.scene.parent ? clone(gltf.scene) : gltf.scene;
  let mesh = null;
  scene.traverse((o) => { if (o.isSkinnedMesh) mesh = o; });
  mesh.material = hide(skin, look);
  mesh.frustumCulled = false; // (its box is the rest pose's; index.js hides the whole animal when it is far)
  mesh.castShadow = mesh.receiveShadow = true;
  const root = new T.Group(); root.name = 'wild ' + mesh.name; root.add(scene);
  const bones = new Map(mesh.skeleton.bones.map((b) => [b.name, b]));
  const rest = new Map(), at = new Map(), all = new Map();
  const place = (b) => { const p = b.parent?.isBone ? place(b.parent).clone() : new T.Vector3(); return p.add(b.position); };
  for (const [name, b] of bones) { at.set(name, place(b)); rest.set(name, b.position.clone()); all.set(name, new T.Quaternion()); }
  for (const [name, b] of bones) { const c = b.children.find((k) => k.isBone); b.userData.ahead = c ? at.get(c.name).clone().sub(at.get(name)).normalize() : null; }
  /** The turn of a bone in the animal's frame, from the parents posed before it. */
  const around = (b) => (b.parent?.isBone ? all.get(b.parent.name) : P.identity());
  return {
    root, mesh, bones, at, rest,
    /** The direction a bone points at rest (to its first child), or the one given to it. */
    aimed(name, x, y, z) { bones.get(name).userData.ahead = new T.Vector3(x, y, z).normalize(); },
    aim(name, x, y, z, lean = null) {
      const b = bones.get(name);
      Q.setFromUnitVectors(b.userData.ahead, V.set(x, y, z).normalize());
      if (lean) Q.multiply(lean);
      const up = around(b);
      b.quaternion.copy(up).invert().multiply(Q);
      all.get(name).copy(Q);
    },
    turn(name, x = 0, y = 0, z = 0) {
      const b = bones.get(name);
      b.quaternion.setFromEuler(E.set(x, y, z, 'YXZ'));
      all.get(name).copy(around(b)).multiply(b.quaternion);
    },
    /** A bone keeps its rest turn in the animal's frame, whatever its parents do (a flat foot). */
    level(name, x = 0, y = 0, z = 0) {
      const b = bones.get(name);
      Q.setFromEuler(E.set(x, y, z, 'YXZ'));
      b.quaternion.copy(around(b)).invert().multiply(Q);
      all.get(name).copy(Q);
    },
    /** Where a bone's joint is in the animal's frame, with the pose so far. */
    joint(name, out) {
      const b = bones.get(name);
      if (!b.parent?.isBone) return out.copy(b.position);
      const p = V2.pop() ?? new T.Vector3();
      this.joint(b.parent.name, p);
      out.copy(b.position).applyQuaternion(all.get(b.parent.name)).add(p);
      V2.push(p);
      return out;
    },
    dispose() { root.removeFromParent(); },
  };
}
const V2 = [];

/**
 * The knee of a leg from hip to ankle (upper and lower: the two bones' lengths), bent toward `pole`. All in one frame.
 * An ankle out of reach is pulled in. Returns the ankle's reach used.
 */
export function bend(hip, ankle, upper, lower, pole, knee) {
  const dx = ankle.x - hip.x, dy = ankle.y - hip.y, dz = ankle.z - hip.z;
  let d = Math.hypot(dx, dy, dz) || 1e-6;
  const most = (upper + lower) * 0.998;
  if (d > most) { const k = most / d; ankle.set(hip.x + dx * k, hip.y + dy * k, hip.z + dz * k); d = most; }
  d = Math.max(d, Math.abs(upper - lower) * 1.02);
  const ux = (ankle.x - hip.x) / d, uy = (ankle.y - hip.y) / d, uz = (ankle.z - hip.z) / d;
  const a = (upper * upper - lower * lower + d * d) / (2 * d), h = Math.sqrt(Math.max(0, upper * upper - a * a));
  const k = pole.x * ux + pole.y * uy + pole.z * uz;
  let px = pole.x - k * ux, py = pole.y - k * uy, pz = pole.z - k * uz;
  const n = Math.hypot(px, py, pz) || 1; px /= n; py /= n; pz /= n;
  knee.set(hip.x + ux * a + px * h, hip.y + uy * a + py * h, hip.z + uz * a + pz * h);
  return d;
}
