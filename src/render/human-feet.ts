// Render-only contact correction on the authored skeleton. The public body root remains at
// its supplied support height; a child receives only the clearance its posed shoes need.
import * as THREE from "three";
import { posePoints, skinPoints, type SkinPoints } from "./skinned-points.ts";

const CLEARANCE_M = 0.004;
const MAX_CORRECTION_M = 0.25;
const TOE_YAW_RAD = 8 * Math.PI / 180;
const FLOOR_CELL_M = 0.025;
const SMOOTH_M = 0.002;
export type HumanSupportHeight = (x: number, referenceY: number, z: number) => number | undefined;
interface ShoeMesh { mesh: THREE.SkinnedMesh; points: SkinPoints }
interface Shoe { bone: THREE.Object3D; toe: THREE.Object3D; meshes: ShoeMesh[] }

/** The shoes of each geometry, by side and bone order: every clone of a body shares its geometry, so they are found once. */
const known = new WeakMap<THREE.BufferGeometry, Map<string, { position: unknown; count: number; points: SkinPoints | null }>>();
function shoePoints(mesh: THREE.SkinnedMesh, side: string): SkinPoints | null {
  const { geometry } = mesh, position = geometry.getAttribute("position");
  const indices = geometry.getAttribute("skinIndex"), weights = geometry.getAttribute("skinWeight");
  if (!indices || !weights) return null; // (face shapes are left out: they do not move a shoe)
  const list = mesh.skeleton.bones.flatMap((b, i) => b.name.startsWith(`Bip01_${side}_`) && /_Foot$|_Toe/.test(b.name) ? [i] : []);
  const key = `${side}:${list.join()}`;
  let sides = known.get(geometry);
  if (!sides) known.set(geometry, sides = new Map());
  const kept = sides.get(key);
  if (kept && kept.position === position && kept.count === position.count) return kept.points;
  const bones = new Set(list), candidates: number[] = [];
  for (let i = 0; i < indices.count; i++) {
    let weight = 0;
    for (let k = 0; k < 4; k++) if (bones.has(indices.getComponent(i, k))) weight += weights.getComponent(i, k);
    if (weight < 0.5) continue;
    candidates.push(i);
  }
  // Include every strongly shoe-weighted vertex. A rest-pose hull misses vertices when
  // toe joints bend or clips blend, which is exactly when a shoe used to cut the floor.
  // Membership is cached once; runtime never scans the full body geometry.
  const points = candidates.length ? skinPoints(geometry, candidates) : null;
  sides.set(key, { position, count: position.count, points });
  return points;
}

let posed: Float64Array = new Float64Array(0);

/** Contact vertices from the actual weighted shoes, posed independently on every clone. */
export class HumanFeet {
  private readonly shoes: Shoe[] = [];
  private readonly point = new THREE.Vector3();
  private readonly direction = new THREE.Vector3();
  private readonly axis = new THREE.Vector3();
  private readonly inverse = new THREE.Matrix4();
  private readonly rootRotation = new THREE.Quaternion();
  private readonly inverseRootRotation = new THREE.Quaternion();
  private readonly parentRotation = new THREE.Quaternion();
  private readonly rotation = new THREE.Quaternion();
  private readonly correction = new THREE.Quaternion();
  private readonly baseY: number;
  private readonly root: THREE.Object3D;
  private readonly content: THREE.Object3D;

  constructor(root: THREE.Object3D, content: THREE.Object3D) {
    this.root = root;
    this.content = content;
    this.baseY = content.position.y;
    root.updateMatrixWorld(true);
    for (const side of ["L", "R"]) {
      const bone = content.getObjectByName(`Bip01_${side}_Foot`);
      const toe = content.getObjectByName(`Bip01_${side}_Toe0`);
      if (!bone || !toe) continue;
      const meshes: ShoeMesh[] = [];
      content.traverse(object => {
        const mesh = object as THREE.SkinnedMesh;
        if (!mesh.isSkinnedMesh) return;
        const points = shoePoints(mesh, side);
        if (points) meshes.push({ mesh, points });
      });
      if (meshes.length) this.shoes.push({ bone, toe, meshes });
    }
  }

  // One support query per 2.5 cm cell under the shoe, not one per shoe vertex (several hundred): the floor
  // under a vertex is read from its cell's query (air-perf 4: up to 5 % of a crowded frame at CPU x3).
  private readonly floors = new Map<number, number | undefined>();

  // The corners of the smooth piece of floor under the shoe, from probe().
  private readonly corner = [0, 0, 0, 0];

  /** True when the floor under a shoe is one smooth piece: five support queries then stand for about fifty. A curb
   *  or a step under any part of the shoe puts the middle off the average of the corners. */
  private probe(support: HumanSupportHeight, referenceY: number, x0: number, x1: number, z0: number, z1: number): boolean {
    const c = this.corner;
    for (let i = 0; i < 4; i++) {
      const y = support(i & 1 ? x1 : x0, referenceY, i & 2 ? z1 : z0);
      if (y === undefined || !Number.isFinite(y)) return false;
      c[i] = y;
    }
    const middle = support((x0 + x1) / 2, referenceY, (z0 + z1) / 2);
    if (middle === undefined || !Number.isFinite(middle)) return false;
    const [a, b, d, e] = c as [number, number, number, number];
    return Math.abs(a + e - b - d) < 2 * SMOOTH_M && Math.abs((a + b + d + e) / 4 - middle) < SMOOTH_M;
  }

  private low(shoe: Shoe, support?: HumanSupportHeight): number {
    let height = Infinity;
    const floors = this.floors, c = this.corner;
    floors.clear();
    const referenceY = this.root.matrixWorld.elements[13]!;
    for (const { mesh, points } of shoe.meshes) {
      posed = posePoints(mesh, points, posed, true);
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      if (support) for (let i = 0; i < points.count; i++) {
        const x = posed[i * 3]!, z = posed[i * 3 + 2]!;
        if (x < x0) x0 = x; if (x > x1) x1 = x;
        if (z < z0) z0 = z; if (z > z1) z1 = z;
      }
      const smooth = support !== undefined && x1 > x0 && z1 > z0 && this.probe(support, referenceY, x0, x1, z0, z1);
      for (let i = 0; i < points.count; i++) {
        this.point.set(posed[i * 3]!, posed[i * 3 + 1]!, posed[i * 3 + 2]!);
        let floor: number | undefined;
        if (smooth) {
          const u = (this.point.x - x0) / (x1 - x0), v = (this.point.z - z0) / (z1 - z0);
          floor = (c[0]! * (1 - u) + c[1]! * u) * (1 - v) + (c[2]! * (1 - u) + c[3]! * u) * v;
        } else if (support) {
          const cx = Math.round(this.point.x / FLOOR_CELL_M), cz = Math.round(this.point.z / FLOOR_CELL_M);
          const key = cx * 1_000_003 + cz;
          if (floors.has(key)) floor = floors.get(key);
          else { floor = support(cx * FLOOR_CELL_M, referenceY, cz * FLOOR_CELL_M); floors.set(key, floor); }
        }
        if (floor !== undefined && Number.isFinite(floor)) height = Math.min(height, this.point.y - floor);
        else {
          this.point.applyMatrix4(this.inverse);
          height = Math.min(height, this.point.y);
        }
      }
    }
    return height;
  }

  /** The height the content stands at with no correction. */
  get standY(): number { return this.baseY; }

  /** How far each posed shoe (left, right) is over its own floor, m: below zero it is in the ground. World matrices must be up to date. */
  gaps(support?: HumanSupportHeight): number[] {
    this.inverse.copy(this.root.matrixWorld).invert();
    return this.shoes.map(shoe => this.low(shoe, support));
  }

  update(running: boolean, support?: HumanSupportHeight): void {
    this.content.position.y = this.baseY;
    this.root.updateMatrixWorld(true);
    this.inverse.copy(this.root.matrixWorld).invert();
    if (running) {
      this.root.getWorldQuaternion(this.rootRotation);
      this.inverseRootRotation.copy(this.rootRotation).invert();
      this.axis.set(0, 1, 0).applyQuaternion(this.rootRotation);
      for (const shoe of this.shoes) {
        const low = this.low(shoe, support);
        if (low >= 0.12) continue;
        shoe.toe.getWorldPosition(this.direction);
        shoe.bone.getWorldPosition(this.point);
        this.direction.sub(this.point).applyQuaternion(this.inverseRootRotation);
        // A lifted heel naturally points down and sometimes behind. Correct only the planted
        // shoe's sideways yaw, leaving its pitch, the shin, knee and airborne heel kick intact.
        if (this.direction.z >= -0.05) continue;
        const yaw = Math.atan2(this.direction.x, -this.direction.z);
        const target = Math.max(-TOE_YAW_RAD, Math.min(TOE_YAW_RAD, yaw));
        const u = Math.max(0, Math.min(1, (0.12 - low) / 0.08));
        const weight = u * u * (3 - 2 * u);
        if (Math.abs(yaw - target) < 1e-5) continue;
        this.correction.setFromAxisAngle(this.axis, (yaw - target) * weight);
        shoe.bone.getWorldQuaternion(this.rotation).premultiply(this.correction);
        shoe.bone.parent!.getWorldQuaternion(this.parentRotation);
        shoe.bone.quaternion.copy(this.parentRotation.invert().multiply(this.rotation));
        shoe.bone.updateMatrixWorld(true);
      }
    }
    let low = Infinity;
    for (const shoe of this.shoes) low = Math.min(low, this.low(shoe, support));
    if (Number.isFinite(low) && low < CLEARANCE_M) {
      this.content.position.y += Math.min(MAX_CORRECTION_M, CLEARANCE_M - low);
      this.content.updateMatrixWorld(true);
    }
  }
}
