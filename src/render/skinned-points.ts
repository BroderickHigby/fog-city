// Posed positions of a skinned mesh's vertices, on the processor. three's SkinnedMesh.getVertexPosition
// multiplies the bone matrices again for every vertex (up to four products each); here each bone's
// matrix is made once per call and used for all the vertices, which gives the same positions.
import * as THREE from "three";

/** The vertices to pose, with what the skinning needs of each: made once, for as long as the geometry is unchanged. */
export interface SkinPoints {
  readonly count: number;
  /** x, y, z per vertex, as authored. */
  readonly position: Float64Array;
  /** Four bones and four weights per vertex. */
  readonly bone: Uint16Array;
  readonly weight: Float64Array;
  /** The bones these vertices use. */
  readonly used: readonly number[];
}

/**
 * The points of `indices`. Vertices that share a position and a skin (the
 * two sides of a texture seam) are kept once: they are posed to the same place.
 */
export function skinPoints(geometry: THREE.BufferGeometry, indices: readonly number[]): SkinPoints {
  const position = geometry.getAttribute("position"), bones = geometry.getAttribute("skinIndex"), weights = geometry.getAttribute("skinWeight");
  const total = indices.length;
  const at = new Float64Array(total * 3), bone = new Uint16Array(total * 4), weight = new Float64Array(total * 4);
  const seen = new Set<string>(), used = new Set<number>();
  let count = 0;
  for (let n = 0; n < total; n++) {
    const i = indices[n]!, p = count * 3, s = count * 4;
    at[p] = position.getX(i); at[p + 1] = position.getY(i); at[p + 2] = position.getZ(i);
    let name = `${at[p]},${at[p + 1]},${at[p + 2]}`;
    for (let k = 0; k < 4; k++) {
      weight[s + k] = weights.getComponent(i, k);
      bone[s + k] = weight[s + k] === 0 ? 0 : bones.getComponent(i, k);
      name += `,${bone[s + k]},${weight[s + k]}`;
    }
    if (seen.has(name)) continue;
    seen.add(name);
    for (let k = 0; k < 4; k++) if (weight[s + k] !== 0) used.add(bone[s + k]!);
    count++;
  }
  return { count, position: at.slice(0, count * 3), bone: bone.slice(0, count * 4), weight: weight.slice(0, count * 4), used: [...used] };
}

const matrices: THREE.Matrix4[] = [];
const last = new THREE.Matrix4();

/**
 * The points posed by the mesh's skeleton as it stands now, written to `out` (x, y, z each): in the
 * mesh's own space, or in the world with `world`. Returns `out`, or a larger array when it was too small.
 */
export function posePoints(mesh: THREE.SkinnedMesh, points: SkinPoints, out: Float64Array, world = false): Float64Array {
  if (out.length < points.count * 3) out = new Float64Array(points.count * 3);
  const { bones, boneInverses } = mesh.skeleton;
  for (const b of points.used) (matrices[b] ??= new THREE.Matrix4()).multiplyMatrices(bones[b]!.matrixWorld, boneInverses[b]!).multiply(mesh.bindMatrix);
  // (the weights of a vertex need not add up to exactly 1, so the way back from the bones' space is a step of its own, as in three)
  last.copy(mesh.bindMatrixInverse);
  if (world) last.premultiply(mesh.matrixWorld);
  const l = last.elements, { position, bone, weight } = points;
  for (let i = 0; i < points.count; i++) {
    const p = i * 3, s = i * 4, x = position[p]!, y = position[p + 1]!, z = position[p + 2]!;
    let X = 0, Y = 0, Z = 0;
    for (let k = 0; k < 4; k++) {
      const w = weight[s + k]!;
      if (w === 0) continue;
      const m = matrices[bone[s + k]!]!.elements;
      X += w * (m[0]! * x + m[4]! * y + m[8]! * z + m[12]!);
      Y += w * (m[1]! * x + m[5]! * y + m[9]! * z + m[13]!);
      Z += w * (m[2]! * x + m[6]! * y + m[10]! * z + m[14]!);
    }
    out[p] = l[0]! * X + l[4]! * Y + l[8]! * Z + l[12]!;
    out[p + 1] = l[1]! * X + l[5]! * Y + l[9]! * Z + l[13]!;
    out[p + 2] = l[2]! * X + l[6]! * Y + l[10]! * Z + l[14]!;
  }
  return out;
}

/** Can the fast way pose this mesh? (Not with morph targets, which three adds before the skin.) */
export const canPose = (mesh: THREE.SkinnedMesh): boolean => {
  const { attributes, morphAttributes } = mesh.geometry;
  return Boolean(mesh.skeleton && attributes.position && attributes.skinIndex && attributes.skinWeight && !morphAttributes.position);
};

/**
 * three measures a skinned mesh's sphere from every posed vertex the first time a camera looks for it,
 * so each new passenger or rider cost milliseconds in the frame it appeared. Same sphere, less work.
 */
export function installFastSkinnedSphere(): void {
  const proto = THREE.SkinnedMesh.prototype, slow = proto.computeBoundingSphere;
  const point = new THREE.Vector3(), base = new THREE.Vector3(), sum = new THREE.Vector3();
  proto.computeBoundingSphere = function (this: THREE.SkinnedMesh) {
    if (!canPose(this)) return slow.call(this);
    const { bones, boneInverses } = this.skeleton, { position, skinIndex, skinWeight } = this.geometry.attributes;
    for (let b = 0; b < bones.length; b++) (matrices[b] ??= new THREE.Matrix4()).multiplyMatrices(bones[b]!.matrixWorld, boneInverses[b]!).multiply(this.bindMatrix);
    const sphere = (this.boundingSphere ??= new THREE.Sphere());
    sphere.makeEmpty();
    for (let i = 0; i < position!.count; i++) {
      base.set(position!.getX(i), position!.getY(i), position!.getZ(i));
      sum.set(0, 0, 0);
      for (let k = 0; k < 4; k++) {
        const w = skinWeight!.getComponent(i, k);
        if (w === 0) continue;
        const m = matrices[skinIndex!.getComponent(i, k)]!.elements;
        sum.x += w * (m[0]! * base.x + m[4]! * base.y + m[8]! * base.z + m[12]!);
        sum.y += w * (m[1]! * base.x + m[5]! * base.y + m[9]! * base.z + m[13]!);
        sum.z += w * (m[2]! * base.x + m[6]! * base.y + m[10]! * base.z + m[14]!);
      }
      sphere.expandByPoint(point.copy(sum).applyMatrix4(this.bindMatrixInverse));
    }
  };
}
