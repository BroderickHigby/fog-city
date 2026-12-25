// Graphics programs for what the first half minute of a drive shows and the start does not (first-stretch.mjs).
//
// A program costs a first visit some 50 ms at its first draw, whatever is drawn with it. Many things stand hidden until the
// player is near them or needs them: the full body of a rival's car, the gateway of a pier that shows from 300 yards on, the
// flame of the boost. three meets their paint at that moment. While the race counts each such paint is drawn once instead, with a
// stand-in of three points into a single pixel (shader-gate.js soonOut): the program depends on the paint, the kind of
// object and the names and layout of the shape's data, not on the shape.
import { BufferAttribute, BufferGeometry, Color, InstancedBufferAttribute, InstancedMesh, InterleavedBuffer, InterleavedBufferAttribute, Matrix4, Mesh, Points, SkinnedMesh, Sprite } from 'three';

/** Metres beside the way within which a hidden thing counts, and how many times its radius on top: a large one shows from farther. */
export const HIDDEN_M = 160, HIDDEN_LARGE = 6;

const short = (array, n) => {
  if (!ArrayBuffer.isView(array)) return null;
  const out = new array.constructor(n);
  out.set(array.subarray(0, Math.min(n, array.length)));
  return out;
};

/** Three points of a shape, its data under the same names and in the same layout; null: the shape itself has to do. */
export function threePoints(geometry) {
  if (geometry.isInstancedBufferGeometry || Object.keys(geometry.morphAttributes ?? {}).length) return null;
  const out = new BufferGeometry(), blocks = new Map();
  for (const [name, a] of Object.entries(geometry.attributes)) {
    let b;
    if (a.isInterleavedBufferAttribute) {
      let block = blocks.get(a.data);
      if (!block) {
        const array = short(a.data.array, a.data.stride * 3);
        if (!array || a.data.isInstancedInterleavedBuffer) return null;
        blocks.set(a.data, block = new InterleavedBuffer(array, a.data.stride));
      }
      b = new InterleavedBufferAttribute(block, a.itemSize, a.offset, a.normalized);
    } else {
      const array = short(a.array, a.itemSize * 3);
      if (!array) return null;
      b = a.isInstancedBufferAttribute ? new InstancedBufferAttribute(array, a.itemSize, a.normalized, a.meshPerAttribute) : new BufferAttribute(array, a.itemSize, a.normalized);
    }
    if (a.gpuType !== undefined) b.gpuType = a.gpuType;
    out.setAttribute(name, b);
  }
  if (geometry.index) out.setIndex(new BufferAttribute(new (geometry.index.array?.constructor === Uint32Array ? Uint32Array : Uint16Array)([0, 1, 2]), 1));
  return out;
}

/** A stand-in for this object in this paint. */
export function standInFor(o, material, shapes = new Map()) {
  if (o.isSprite) return new Sprite(material);
  let geometry = shapes.get(o.geometry);
  if (!geometry) shapes.set(o.geometry, geometry = threePoints(o.geometry) ?? o.geometry);
  const twin = o.isPoints ? new Points(geometry, material)
    : o.isInstancedMesh ? new InstancedMesh(geometry, material, 1) : o.isSkinnedMesh ? new SkinnedMesh(geometry, material) : new Mesh(geometry, material);
  if (o.isInstancedMesh) {
    twin.setMatrixAt(0, new Matrix4()); if (o.instanceColor) twin.setColorAt(0, new Color());
    // (a shape that bends, such as the walking dogs: an instanced mesh keeps its bends in a picture, and three draws none without)
    const bends = geometry.morphAttributes.position?.length;
    if (bends) { const pose = { morphTargetInfluences: new Array(bends).fill(0) }; if (o.morphTexture) twin.setMorphAt(0, pose); else twin.morphTargetInfluences = pose.morphTargetInfluences; }
  }
  if (o.isSkinnedMesh) twin.bind(o.skeleton, o.bindMatrix);
  if (o.customDepthMaterial) twin.customDepthMaterial = o.customDepthMaterial;
  twin.castShadow = o.castShadow; twin.receiveShadow = o.receiveShadow;
  return twin;
}

/** What makes two objects with the same paint use the same program. */
const kindOf = (o) => (o.isSprite ? 's' : o.isPoints ? 'p' : o.isInstancedMesh ? (o.instanceColor ? 'ic' : 'i') : o.isSkinnedMesh ? 'k' : 'm') + (o.castShadow ? '+' : '')
  + (o.isSprite ? '' : Object.entries(o.geometry.attributes).map(([name, a]) => name + a.itemSize).join());

/**
 * The paints of a scene, hidden things too, that have no stand-in yet: each [object, material] once, and null after every `rest`
 * objects (a scene has some 20,000). `away(object)`: metres to the way; `met`: the paints that were found before (it grows).
 */
export function* unseenPaints(scene, { met, away, within = HIDDEN_M, skip = null, rest = Infinity }) {
  const stack = [...scene.children];
  for (let n = 1; stack.length; n++) {
    if (n % rest === 0) yield null;
    const o = stack.pop();
    if (o === skip) continue;
    for (const child of o.children) stack.push(child);
    if (!o.material || !o.geometry?.attributes || !(o.isMesh || o.isPoints || o.isSprite) || o.isBatchedMesh) continue;
    const kind = kindOf(o);
    for (const material of [o.material].flat()) {
      let kinds = met.get(material);
      if (kinds?.has(kind) || material.visible === false || away(o) > within) continue;
      if (!kinds) met.set(material, kinds = new Set());
      kinds.add(kind);
      yield [o, material];
    }
  }
}
