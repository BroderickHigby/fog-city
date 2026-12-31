// Per-pass instance culling for the stock WebGLRenderer. Render-only.
//
// An InstancedMesh draws the same instances in every pass, so a pooled or route-wide batch submits
// its far instances to the colour pass and its out-of-light instances to the shadow pass. Here each
// frame, at the start of the screen render (scene.onBeforeRender, after the scene's matrices and the
// sun have moved), registered owners get the frame's two volumes:
//  - colour: the camera frustum. While the road is wet enough for the road reflection
//    (waterfront/wet-pavement, fcWet at or above road-water.ts WATER_SKIP_BELOW) the frustum's top plane
//    is not used: what is above the view can show in the reflection, and keeps being drawn.
//  - shadow: the sun's shadow camera volume (the light's own box, not the camera's frustum): an
//    instance out of view can still shade the view, and one outside the light box never can.
// An owner writes the instances in the light box first, then the rest of those in view, and gives
// the mesh two counts: mesh.onBeforeShadow draws the first part, mesh.onBeforeRender all of it.
// A pass with no instances issues no draw (three skips a draw of 0 instances), and the mesh's
// bounding sphere is the union of what it holds, so three's own per-object tests still work.
//
// With any other shadow-casting light, or no shadow information, the shadow set is the colour set.
// A blended (transparent) mesh keeps its instances in their own order, since order changes how
// overlapping instances blend: it draws the instances in view or in the light box in both passes.
//
// Detail culling (passCullFor(scene, { detail: true })): for that one screen render, and restored
// right after it, a mesh smaller than a pixel on screen is left out (half a pixel for a material that
// glows or blends), and a mesh in the sun's light box whose shadow cannot reach the view casts none:
// its sphere swept away from the sun to the far side of the light box misses the camera frustum
// (tested without its top plane, so a reflection in the wet road keeps every shadow it shows).
// A large static mesh (a bridge approach, a cable car line, the kerbs of a district, a wing of the
// Ferry Building) is tested by the 64 m cells its triangles cover instead of by its one sphere: when
// no cell is in view (with its ground reflection) and none can shade the view (in the light box, and
// its swept sphere reaching the view as above), it is left out; when none can shade the view, it
// casts no shadow. A mesh whose world matrix or vertices keep changing is left to its sphere.
// Skinned meshes, meshes with frustum culling off, or with their own onBeforeRender (unless it is marked
// userData.passCullSafe: a hook that only matters when the mesh is drawn), are never touched.

import * as THREE from "three";
import { lookAround } from "./look-around.ts";
import { fcUniforms } from "./materials.ts";
import { WATER_SKIP_BELOW } from "./road-water.ts";

/** 0: wholly outside, 1: partly inside, 2: wholly inside. */
export type Inside = 0 | 1 | 2;

/** Sphere against the planes of a frustum (`skip`: a plane index to ignore). Conservative: never a false 0. */
export function classifySphere(planes: readonly THREE.Plane[], x: number, y: number, z: number, r: number, skip = -1): Inside {
  let inside: Inside = 2;
  for (let i = 0; i < planes.length; i++) {
    if (i === skip) continue;
    const p = planes[i]!, d = p.normal.x * x + p.normal.y * y + p.normal.z * z + p.constant;
    if (d < -r) return 0;
    if (d < r) inside = 1;
  }
  return inside;
}

/** Extra metres around an instance in the colour test. */
export const COLOR_MARGIN_M = 0.25;
/** The frustum's top plane (three's plane order: right, left, bottom, top, far, near). */
const TOP = 3;
/** Extra metres around an instance in the shadow test (filtering, bias). */
export const SHADOW_MARGIN_M = 0.5;

export type ShadowMode = "sun" | "same" | "none";

export interface PassViews {
  /** Counts the runs (one per screen render). */
  frame: number;
  camera: THREE.Camera;
  color: THREE.Frustum;
  /** "sun": `shadow` is the sun's light volume; "same": draw the colour set in the shadow pass; "none": no shadow pass. */
  shadowMode: ShadowMode;
  shadow: THREE.Frustum | null;
  /** Toward the sun (shadowMode "sun"). */
  sunDir: THREE.Vector3;
  /** Every test passes (the registry is switched off): owners draw all they have. */
  all: boolean;
  /** The road may reflect: the colour test leaves out the top plane. */
  reflection: boolean;
  /** The camera's world position, and pixels per unit of (diameter / distance) on screen. */
  eye: THREE.Vector3;
  pxk: number;
}

/** An instance (bounding sphere) against the colour view (without its top plane while the road may reflect). */
export function colorInside(views: PassViews, x: number, y: number, z: number, r: number): Inside {
  if (views.all) return 2;
  return classifySphere(views.color.planes, x, y, z, r + COLOR_MARGIN_M, views.reflection ? TOP : -1);
}

/** An instance (bounding sphere) against the shadow pass. */
export function shadowInside(views: PassViews, x: number, y: number, z: number, r: number): Inside {
  if (views.all) return 2;
  if (views.shadowMode === "none") return 0;
  if (views.shadowMode === "same" || !views.shadow) return colorInside(views, x, y, z, r);
  return classifySphere(views.shadow.planes, x, y, z, r + SHADOW_MARGIN_M);
}

/**
 * Instances smaller than this on screen (diameter in pixels) are left out of a pass (see screenPx and
 * shadowPx); a material that glows or blends keeps the lower INSTANCE_GLOW_PX.
 */
export const INSTANCE_PX = 0.5;
export const INSTANCE_GLOW_PX = 0.25;

/** A sphere's diameter on screen in pixels (Infinity with the eye inside it, or with the registry off). */
export function screenPx(views: PassViews, x: number, y: number, z: number, r: number): number {
  if (views.all) return Infinity;
  const e = views.eye, dx = x - e.x, dy = y - e.y, dz = z - e.z, d = Math.sqrt(dx * dx + dy * dy + dz * dz);
  return d <= r ? Infinity : (2 * r / d) * views.pxk;
}

/**
 * The largest its shadow can look on screen, in pixels: the shadow of a sphere of radius r is at most
 * r / sin(sun elevation) across, and it lies along the sphere swept away from the sun to the far side
 * of the light box, so it is seen from no nearer than that segment.
 */
export function shadowPx(views: PassViews, x: number, y: number, z: number, r: number): number {
  if (views.all) return Infinity;
  if (views.shadowMode !== "sun" || !views.shadow) return screenPx(views, x, y, z, r);
  const sun = views.sunDir, far = views.shadow.planes[4]!;
  const rs = r / Math.max(0.05, sun.y);
  _sa.set(x, y, z);
  const len = Math.max(0, far.distanceToPoint(_sa)) + r;
  // Nearest point of the segment from (x, y, z) along -sun, length len, to the eye.
  const e = views.eye, ex = e.x - x, ey = e.y - y, ez = e.z - z;
  const t = Math.min(len, Math.max(0, -(ex * sun.x + ey * sun.y + ez * sun.z)));
  const px = ex + sun.x * t, py = ey + sun.y * t, pz = ez + sun.z * t, d = Math.sqrt(px * px + py * py + pz * pz) - rs;
  return d <= 0 ? Infinity : (2 * rs / d) * views.pxk;
}
const _sa = new THREE.Vector3();

export interface PassCulled { flush(views: PassViews): void }

/** A blended material: its instances must keep their order. */
export const blends = (material: THREE.Material | THREE.Material[]): boolean => (Array.isArray(material) ? material : [material]).some((m) => m.transparent);

/**
 * Give `mesh` two instance counts: `shadow()` in the shadow pass, `color()` in every other pass.
 * The mesh's other hooks are kept and run first.
 */
export function splitCounts(mesh: THREE.InstancedMesh, color: () => number, shadow: () => number): void {
  const beforeRender = mesh.onBeforeRender, beforeShadow = mesh.onBeforeShadow;
  mesh.onBeforeRender = function (...args) { beforeRender.apply(this, args); mesh.count = color(); };
  mesh.onBeforeShadow = function (...args) { beforeShadow.apply(this, args); mesh.count = shadow(); };
  mesh.userData.passCullSplit = true;
}

/** The scene is walked for detail-culling candidates every this many screen renders (a new mesh waits at most this long to be culled). */
export const DETAIL_RELIST_RUNS = 120;
/** Below this projected diameter in pixels a mesh is left out of the screen render. */
export const SUBPIXEL_PX = 1;
/** The same for a material that glows, blends or is see-through. */
export const SUBPIXEL_GLOW_PX = 0.5;
/** Metres added to a caster's swept sphere in the shadow-reach test (filtering, bias). */
export const SHADOW_REACH_MARGIN_M = 2;

/** A material (or any of a list) that glows, blends or is see-through: it keeps the lower size thresholds. */
export const glowsOrBlends = (material: THREE.Material | THREE.Material[]): boolean => (Array.isArray(material) ? material : [material]).some(glows);
const glows = (m: THREE.Material): boolean => {
  const e = (m as THREE.MeshStandardMaterial).emissive, i = (m as THREE.MeshStandardMaterial).emissiveIntensity ?? 1;
  return m.transparent || m.blending === THREE.AdditiveBlending || !!(m as THREE.MeshStandardMaterial).emissiveMap || !!(e && (e.r + e.g + e.b) * i > 0.01);
};
const _c = new THREE.Vector3(), _e = new THREE.Vector3(), _p1 = new THREE.Vector3(), _m = new THREE.Matrix4();

/** A mesh this big (world radius, metres) with this many triangles is tested by its occupied cells. */
export const BIG_MESH_M = 40;
export const BIG_MESH_TRIANGLES = 1000;
/** Main-thread time per run for building cell sets, ms (a set is built in slices over several runs). */
export const CELL_BUILD_MS = 1.5;
/** Cell size for big meshes, metres. */
export const MESH_CELL_M = 64;

/**
 * For code that takes the numbers of shapes out of the page (waterfront/air-perf/geometry-release.js, on phones), and only
 * used where it sets `where`. `wanted` holds the lists that large meshes without cells still need, as of the last look at the
 * scene (`listedAt`, performance.now(): of a mesh that came later nothing is known yet). `where` tells how near the numbers of a
 * shape are: 0 in the page, and they leave it soon; 1 in the page; 2 they come back with a little work; 3 only the graphics
 * chip has them, and asking it makes the page wait for all drawing before. The lowest number gets its cells first.
 */
export const cellReads: { where: ((geometry: THREE.BufferGeometry) => number) | null; readonly wanted: WeakSet<object>; listedAt: number } = { where: null, wanted: new WeakSet(), listedAt: 0 };
/** The lists that the cells of a shape are made from. */
function eachRead(geometry: THREE.BufferGeometry | undefined, each: (list: object) => void): void {
  const position = geometry?.getAttribute("position"), index = geometry?.getIndex();
  if (position) each((position as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute ? (position as THREE.InterleavedBufferAttribute).data : position);
  if (index) each(index);
}

/** World boxes of the cells a mesh's vertices occupy (minX, minY, minZ, maxX, maxY, maxZ each). */
export interface MeshCells {
  boxes: Float32Array; count: number;
  /** Groups of up to 4 x 4 cells: their box (6 numbers), then the first cell and the cell count (8 numbers each). */
  groups: Float32Array; groupCount: number;
  matrix: Float64Array; shape: Shape; changes: number;
}
const cellCache = new WeakMap<THREE.Object3D, MeshCells | null>();

/**
 * What a mesh's cells were made from: the ids and versions of its positions and its triangles. A mesh can get
 * a whole new geometry (the lawns around the player are made anew as they move on), and every new one starts
 * at version 0: by the version alone the new lawn would be tested by the cells of the place before.
 */
interface Shape { position: number; version: number; index: number; indexVersion: number }
const shapeOf = (geometry: THREE.BufferGeometry): Shape => {
  const position = geometry.getAttribute("position") as Counted | undefined, index = geometry.getIndex() as Counted | null;
  return { position: position?.id ?? -1, version: position?.version ?? 0, index: index?.id ?? -1, indexVersion: index?.version ?? 0 };
};
/** (three numbers every attribute; its types do not say so) */
type Counted = THREE.BufferAttribute & { readonly id: number };

/** The mesh's cells if they are built and still match its world matrix and its shape; null if it is left to its sphere. */
function knownCells(mesh: THREE.Mesh): MeshCells | null | undefined {
  const known = cellCache.get(mesh);
  if (!known) return known;
  const position = mesh.geometry.getAttribute("position") as Counted | undefined, index = mesh.geometry.getIndex() as Counted | null, made = known.shape;
  if (made.position !== (position?.id ?? -1) || made.version !== (position?.version ?? 0) || made.index !== (index?.id ?? -1) || made.indexVersion !== (index?.version ?? 0)) return undefined;
  const e = mesh.matrixWorld.elements;
  const m = known.matrix;
  for (let i = 0; i < 16; i++) if (m[i] !== e[i]) return undefined;
  return known;
}

/**
 * Build a mesh's cells, yielding now and then so the work can be spread over frames. Each triangle
 * marks every cell its footprint (x, z box) overlaps, with its height range, clipped to the cell.
 * A mesh rebuilt more than three times (it moves, or its shape changes) is left to its sphere.
 */
function* buildCells(mesh: THREE.Mesh): Generator<void, MeshCells | null> {
  const geometry = mesh.geometry, position = geometry?.getAttribute("position");
  if (!position || (mesh as THREE.SkinnedMesh).isSkinnedMesh || geometry.morphAttributes.position) { cellCache.set(mesh, null); return null; }
  const changes = (cellCache.get(mesh)?.changes ?? -1) + 1;
  if (changes > 3) { cellCache.set(mesh, null); return null; }
  const e = Float64Array.from(mesh.matrixWorld.elements), shape = shapeOf(geometry);
  const matrix = new THREE.Matrix4().fromArray(e);
  const n = position.count, world = new Float32Array(n * 3), p = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    p.fromBufferAttribute(position, i).applyMatrix4(matrix).toArray(world, i * 3);
    if ((i & 8191) === 8191) yield;
  }
  const index = geometry.getIndex();
  const corners = index ? index.count : n;
  const cells = new Map<number, number>();
  const boxes: number[] = [];
  const C = MESH_CELL_M;
  for (let t = 0; t + 2 < corners; t += 3) {
    if ((t & 16383) === 16383) yield;
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
    for (let k = 0; k < 3; k++) {
      const v = (index ? index.getX(t + k) : t + k) * 3, x = world[v]!, y = world[v + 1]!, z = world[v + 2]!;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; if (z < z0) z0 = z; if (z > z1) z1 = z;
    }
    if (!(x1 >= x0 && z1 >= z0)) continue;
    for (let cx = Math.floor(x0 / C); cx <= Math.floor(x1 / C); cx++) for (let cz = Math.floor(z0 / C); cz <= Math.floor(z1 / C); cz++) {
      const ax = Math.max(x0, cx * C), bx = Math.min(x1, (cx + 1) * C), az = Math.max(z0, cz * C), bz = Math.min(z1, (cz + 1) * C);
      const key = (cx + 32768) * 65536 + (cz + 32768);
      const at = cells.get(key);
      if (at === undefined) { cells.set(key, boxes.length); boxes.push(ax, y0, az, bx, y1, bz); continue; }
      if (ax < boxes[at]!) boxes[at] = ax; if (y0 < boxes[at + 1]!) boxes[at + 1] = y0; if (az < boxes[at + 2]!) boxes[at + 2] = az;
      if (bx > boxes[at + 3]!) boxes[at + 3] = bx; if (y1 > boxes[at + 4]!) boxes[at + 4] = y1; if (bz > boxes[at + 5]!) boxes[at + 5] = bz;
    }
  }
  // Cells in groups of 4 x 4 (a group box first, then its cells), so a test skips a whole group at once.
  const byGroup = new Map<number, number[]>();
  for (const [key, at] of cells) {
    const gx = Math.floor(Math.floor(key / 65536) / 4), gz = Math.floor((key % 65536) / 4), g = gx * 65536 + gz;
    let list = byGroup.get(g);
    if (!list) byGroup.set(g, (list = []));
    list.push(at);
  }
  const sorted = new Float32Array(boxes.length), groups = new Float32Array(byGroup.size * 8);
  let placed = 0, k = 0;
  for (const list of byGroup.values()) {
    const g = k * 8;
    groups.set([Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity, placed, list.length], g);
    for (const at of list) {
      for (let j = 0; j < 6; j++) sorted[placed * 6 + j] = boxes[at + j]!;
      for (let j = 0; j < 3; j++) { groups[g + j] = Math.min(groups[g + j]!, boxes[at + j]!); groups[g + 3 + j] = Math.max(groups[g + 3 + j]!, boxes[at + 3 + j]!); }
      placed++;
    }
    k++;
  }
  const made: MeshCells = { boxes: sorted, count: placed, groups, groupCount: k, matrix: e, shape, changes };
  cellCache.set(mesh, made);
  return made;
}

/** The mesh's cells, built now if they are not (all at once: for tests and tools). */
export function meshCells(mesh: THREE.Mesh): MeshCells | null {
  const known = knownCells(mesh);
  if (known !== undefined) return known;
  const steps = buildCells(mesh);
  for (;;) { const r = steps.next(); if (r.done) return r.value; }
}

/**
 * True when some cell can shade the view: its box is in the light volume, and its bounding sphere
 * swept away from the sun to the light volume's far side meets the view (planes 0, 1, 2, 4, 5).
 */
export function cellsShadeView(cells: MeshCells, light: THREE.Frustum, sunDir: THREE.Vector3, view: readonly THREE.Plane[]): boolean {
  const b = cells.boxes, gr = cells.groups, far = light.planes[4]!;
  for (let g = 0; g < cells.groupCount; g++) {
    if (!boxMeets(gr, g * 8, light.planes, SHADOW_MARGIN_M, -1)) continue;
    for (let c = gr[g * 8 + 6]!, end = c + gr[g * 8 + 7]!; c < end; c++) {
      const o = c * 6;
      if (!boxMeets(b, o, light.planes, SHADOW_MARGIN_M, -1)) continue;
      _c.set((b[o]! + b[o + 3]!) / 2, (b[o + 1]! + b[o + 4]!) / 2, (b[o + 2]! + b[o + 5]!) / 2);
      const r = Math.hypot(b[o + 3]! - b[o]!, b[o + 4]! - b[o + 1]!, b[o + 5]! - b[o + 2]!) / 2;
      if (sweptMeets(_c, r, far, sunDir, view)) return true;
    }
  }
  return false;
}

/** A sphere swept from `c` away from the sun past the plane `far`, against the view planes other than the top one. */
function sweptMeets(c: THREE.Vector3, r: number, far: THREE.Plane, sunDir: THREE.Vector3, view: readonly THREE.Plane[]): boolean {
  _p1.copy(c).addScaledVector(sunDir, -(Math.max(0, far.distanceToPoint(c)) + r));
  const reach = r + SHADOW_REACH_MARGIN_M;
  for (let i = 0; i < 6; i++) {
    if (i === 3) continue;
    const p = view[i]!;
    if (Math.max(p.distanceToPoint(c), p.distanceToPoint(_p1)) < -reach) return false;
  }
  return true;
}

function boxMeets(b: Float32Array, o: number, planes: readonly THREE.Plane[], margin: number, skip: number): boolean {
  const x0 = b[o]! - margin, y0 = b[o + 1]! - margin, z0 = b[o + 2]! - margin, x1 = b[o + 3]! + margin, y1 = b[o + 4]! + margin, z1 = b[o + 5]! + margin;
  for (let i = 0; i < planes.length; i++) {
    if (i === skip) continue;
    const n = planes[i]!.normal;
    if (n.x * (n.x > 0 ? x1 : x0) + n.y * (n.y > 0 ? y1 : y0) + n.z * (n.z > 0 ? z1 : z0) + planes[i]!.constant < 0) return false;
  }
  return true;
}

/** True when a cell box (grown by `margin`) meets the planes (`skipTop`: without the top plane). */
export function cellsMeet(cells: MeshCells, planes: readonly THREE.Plane[], margin: number, skipTop = false): boolean {
  const skip = skipTop ? TOP : -1, gr = cells.groups;
  for (let g = 0; g < cells.groupCount; g++) {
    if (!boxMeets(gr, g * 8, planes, margin, skip)) continue;
    for (let c = gr[g * 8 + 6]!, end = c + gr[g * 8 + 7]!; c < end; c++) if (boxMeets(cells.boxes, c * 6, planes, margin, skip)) return true;
  }
  return false;
}

/**
 * How many canvas pixels stand for one pixel of the object choices here (small objects left out, near or far models).
 * 1 on a computer. A phone draws up to two pixels for one of the page's and keeps the objects of one
 * (waterfront/air-perf/handheld-frame.js).
 */
export const lookPixels = { perPixel: 1 };

/** A mesh that the detail pass looks at in every render. */
interface Candidate { mesh: THREE.Mesh; px: number; big: boolean; geometry: THREE.BufferGeometry; sphere: THREE.Sphere | null; e: number[] }
/** A large mesh without cells, or with those of another shape or place. */
const needsCells = (c: Candidate): boolean => c.big && !!c.mesh.parent && knownCells(c.mesh) === undefined;

/** Sub-pixel and shadow-reach culling for one screen render at a time (see the header). */
export class DetailCull {
  /** A multiplier on the sub-pixel sizes for every detail cull (2: meshes under 2 px leave; air-perf's Medium level). */
  static pxScale = 1;
  private candidates: Candidate[] = [];
  private refreshedAt = -Infinity;
  private hidden: THREE.Object3D[] = [];
  private unshadowed: THREE.Object3D[] = [];
  /** The candidate listing whose scan for cells to build found none. */
  private scanned = -Infinity;
  /** The cell set being built, a slice per run. */
  private building: { mesh: THREE.Mesh; geometry: THREE.BufferGeometry; steps: Generator<void, MeshCells | null> } | null = null;
  readonly stats = { candidates: 0, hidden: 0, unshadowed: 0, cellMeshes: 0 };

  run(scene: THREE.Object3D, views: PassViews, heightPx: number): void {
    this.restore();
    if (views.frame - this.refreshedAt >= DETAIL_RELIST_RUNS) {
      this.refreshedAt = views.frame;
      const list: Candidate[] = [];
      const plain = THREE.Object3D.prototype.onBeforeRender;
      scene.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh || (mesh as THREE.SkinnedMesh).isSkinnedMesh || !mesh.frustumCulled || (mesh.onBeforeRender !== plain && !mesh.userData.passCullSplit && !mesh.userData.passCullSafe)) return;
        const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        const g = mesh.geometry, triangles = g ? (g.index ? g.index.count : g.getAttribute("position")?.count ?? 0) / 3 : 0;
        const bounds = g?.boundingSphere;
        const big = !(mesh as THREE.InstancedMesh).isInstancedMesh && triangles >= BIG_MESH_TRIANGLES && !!bounds && bounds.radius * mesh.matrixWorld.getMaxScaleOnAxis() >= BIG_MESH_M;
        list.push({ mesh, px: materials.some(glows) ? SUBPIXEL_GLOW_PX : SUBPIXEL_PX, big, geometry: g, sphere: null, e: mesh.matrixWorld.elements });
      });
      this.candidates = list;
      this.stats.candidates = list.length;
      if (cellReads.where) {
        for (const c of list) if (needsCells(c)) eachRead(c.mesh.geometry, (read) => cellReads.wanted.add(read));
        cellReads.listedAt = performance.now();
      }
    }
    const camera = views.camera as THREE.PerspectiveCamera;
    if (!camera.isPerspectiveCamera) return;
    camera.getWorldPosition(_e);
    const k = heightPx / 2 / Math.tan((camera.fov * Math.PI) / 360) / (camera.zoom || 1);
    const planes = views.color.planes, sun = views.shadowMode === "sun" ? views.shadow : null;
    // Build cell sets a slice at a time (CELL_BUILD_MS per run), one mesh after another.
    const buildStart = performance.now();
    while (performance.now() - buildStart < CELL_BUILD_MS) {
      if (!this.building) {
        // A scan that finds nothing to build is not repeated before the candidates are listed again.
        const next = this.scanned === this.refreshedAt ? undefined : this.nextToBuild();
        if (!next) { this.scanned = this.refreshedAt; break; }
        this.building = { mesh: next.mesh, geometry: next.mesh.geometry, steps: buildCells(next.mesh) };
      }
      if (this.building.steps.next().done) {
        if (cellReads.where) eachRead(this.building.geometry, (read) => cellReads.wanted.delete(read));
        this.building = null; this.stats.cellMeshes++;
      }
    }
    const list = this.candidates;
    for (let i = 0; i < list.length; i++) {
      const c = list[i]!, mesh = c.mesh;
      if (!mesh.visible || !mesh.parent || (lookAround.size > 0 && lookAround.has(mesh))) continue;
      // An instanced mesh's own sphere; a geometry's, looked up again only when the mesh's geometry changes.
      let s: THREE.Sphere | null;
      if ((mesh as THREE.InstancedMesh).isInstancedMesh) s = (mesh as THREE.InstancedMesh).boundingSphere;
      else {
        if (c.geometry !== mesh.geometry || !c.sphere) { c.geometry = mesh.geometry; c.sphere = mesh.geometry.boundingSphere; }
        s = c.sphere;
      }
      if (!s) continue;
      const px = c.px * DetailCull.pxScale, big = c.big;
      // The world sphere (an affine world matrix: no divide; the largest axis scale).
      const e = c.e, sc = s.center;
      _c.set(e[0]! * sc.x + e[4]! * sc.y + e[8]! * sc.z + e[12]!, e[1]! * sc.x + e[5]! * sc.y + e[9]! * sc.z + e[13]!, e[2]! * sc.x + e[6]! * sc.y + e[10]! * sc.z + e[14]!);
      const r = s.radius * Math.sqrt(Math.max(e[0]! * e[0]! + e[1]! * e[1]! + e[2]! * e[2]!, e[4]! * e[4]! + e[5]! * e[5]! + e[6]! * e[6]!, e[8]! * e[8]! + e[9]! * e[9]! + e[10]! * e[10]!));
      if (big && views.shadowMode !== "same") {
        const cells = knownCells(mesh);
        if (cells) {
          const seen = cellsMeet(cells, planes, 0.5, views.reflection);
          const shades = !!sun && mesh.castShadow && cellsShadeView(cells, sun, views.sunDir, planes);
          if (!seen && !shades) { mesh.visible = false; this.hidden.push(mesh); continue; }
          if (sun && mesh.castShadow && !shades) { mesh.castShadow = false; this.unshadowed.push(mesh); }
          continue;
        }
      }
      if (classifySphere(planes, _c.x, _c.y, _c.z, r) > 0) {
        const d = _c.distanceTo(_e);
        if (d > r && (2 * r / d) * k < px) { mesh.visible = false; this.hidden.push(mesh); continue; }
      }
      if (!sun || !mesh.castShadow || classifySphere(sun.planes, _c.x, _c.y, _c.z, r + SHADOW_MARGIN_M) === 0) continue;
      // The sphere swept away from the sun to the far side of the light box, against the view without its top plane.
      if (!sweptMeets(_c, r, sun.planes[4]!, views.sunDir, planes)) { mesh.castShadow = false; this.unshadowed.push(mesh); }
    }
    this.stats.hidden = this.hidden.length;
    this.stats.unshadowed = this.unshadowed.length;
  }

  /** The large mesh that gets its cells next: the first one in the scene, or the one whose numbers are nearest (cellReads). */
  private nextToBuild(): Candidate | undefined {
    const { where } = cellReads;
    if (!where) return this.candidates.find(needsCells);
    let best: Candidate | undefined, least = Infinity;
    for (const c of this.candidates) {
      if (!needsCells(c)) continue;
      const far = where(c.mesh.geometry);
      if (far < least) { best = c; least = far; if (far <= 0) break; }
    }
    return best;
  }

  /** Put back what the last run changed. */
  restore(): void {
    for (const o of this.hidden) o.visible = true;
    for (const o of this.unshadowed) o.castShadow = true;
    this.hidden.length = 0;
    this.unshadowed.length = 0;
  }
}

export class PassCullRegistry {
  private readonly entries = new Set<PassCulled>();
  private readonly views: PassViews = { frame: 0, camera: new THREE.PerspectiveCamera(), color: new THREE.Frustum(), shadowMode: "same", shadow: null, sunDir: new THREE.Vector3(0, 1, 0), all: false, reflection: false, eye: new THREE.Vector3(), pxk: 1000 };
  /** Switched off: every owner draws everything and nothing is detail-culled (for A/B pictures and tests). */
  disabled = false;
  /** Sub-pixel and shadow-reach culling of the whole scene for each screen render (null: off). */
  detail: DetailCull | null = null;
  private lights: THREE.Light[] = [];
  private lightsAt = -Infinity;
  /** The views of the last run, or null before the first. */
  last: PassViews | null = null;

  add(entry: PassCulled): void { this.entries.add(entry); if (this.last) entry.flush(this.last); }
  remove(entry: PassCulled): void { this.entries.delete(entry); }
  get size(): number { return this.entries.size; }

  /** Work out the frame's views for `camera` and flush every owner. */
  run(renderer: { shadowMap?: { enabled: boolean }; domElement?: { height: number } } | null, scene: THREE.Object3D, camera: THREE.Camera): PassViews {
    const v = this.views;
    v.frame++;
    v.camera = camera;
    camera.updateMatrixWorld();
    _m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    v.color.setFromProjectionMatrix(_m, camera.coordinateSystem, (camera as { reversedDepth?: boolean }).reversedDepth);
    // The shadow-casting lights, looked up again every 120 runs.
    if (v.frame - this.lightsAt >= 120) {
      this.lightsAt = v.frame;
      const lights: THREE.Light[] = [];
      scene.traverse((o) => { if ((o as THREE.Light).isLight && o.castShadow) lights.push(o as THREE.Light); });
      this.lights = lights;
    }
    const casting = this.lights.filter((l) => l.visible && l.castShadow && l.parent);
    v.shadow = null;
    if (renderer?.shadowMap && !renderer.shadowMap.enabled) v.shadowMode = "none";
    else if (!casting.length) v.shadowMode = "none";
    else if (casting.length === 1 && (casting[0] as THREE.DirectionalLight).isDirectionalLight && (casting[0] as THREE.DirectionalLight).shadow) {
      const sun = casting[0] as THREE.DirectionalLight;
      // What the shadow map will compute for this render (the light and its target have their world matrices).
      sun.target.updateMatrixWorld();
      sun.shadow.updateMatrices(sun);
      v.shadow = sun.shadow.getFrustum();
      v.sunDir.setFromMatrixPosition(sun.matrixWorld).sub(_c.setFromMatrixPosition(sun.target.matrixWorld)).normalize();
      v.shadowMode = "sun";
    } else v.shadowMode = "same";
    v.all = this.disabled;
    v.reflection = fcUniforms.fcWet.value >= WATER_SKIP_BELOW;
    camera.getWorldPosition(v.eye);
    const lens = camera as THREE.PerspectiveCamera, heightPx = (renderer?.domElement?.height ?? 1080) / lookPixels.perPixel;
    v.pxk = lens.isPerspectiveCamera ? heightPx / 2 / Math.tan((lens.fov * Math.PI) / 360) / (lens.zoom || 1) : 1e6;
    for (const entry of this.entries) entry.flush(v);
    if (this.detail && !this.disabled) this.detail.run(scene, v, heightPx);
    this.last = v;
    return v;
  }
}

const registries = new WeakMap<THREE.Object3D, PassCullRegistry>();

/**
 * The registry of `scene`, made on first use: it flushes its owners at the start of each screen
 * render of the scene (scene.onBeforeRender, with no render target). Hooks set before or after it
 * are chained.
 */
export function passCullFor(scene: THREE.Scene, options: { detail?: boolean } = {}): PassCullRegistry {
  let registry = registries.get(scene);
  if (!registry) {
    const made = (registry = new PassCullRegistry());
    registries.set(scene, made);
    // (not enumerable: scene JSON stays as it was; the picture checks' page hold reads it, scripts/qa/waterfront/postcards/page-hold.js)
    Object.defineProperty(scene.userData, "fcPassCull", { value: made, configurable: true, enumerable: false });
    let screenCamera: THREE.Camera | null = null;
    type Hook = (this: THREE.Scene, ...args: unknown[]) => void;
    const before = scene.onBeforeRender as unknown as Hook, after = scene.onAfterRender as unknown as Hook;
    // three calls the scene's hooks as (renderer, scene, camera, renderTarget) and (renderer, scene, camera).
    (scene as unknown as { onBeforeRender: Hook }).onBeforeRender = function (...args: unknown[]) {
      const [renderer, , camera, renderTarget] = args as [THREE.WebGLRenderer, THREE.Scene, THREE.Camera, THREE.WebGLRenderTarget | null];
      if (renderTarget === null && camera && (camera as THREE.PerspectiveCamera).isPerspectiveCamera) {
        screenCamera = camera;
        // three counts frames once per render(), after building the draw list: the previous render's
        // shadow pass and this render's draw list share a frame number, so an instanced mesh drawn in
        // that shadow pass would skip this render's upload of the instances changed since (a frame
        // late on screen). A step of the counter here makes this render upload them.
        renderer.info.render.frame++;
        try { made.run(renderer, scene, camera); } catch (err) { console.warn("[pass-cull]", err); }
      }
      before.apply(this, args);
    };
    (scene as unknown as { onAfterRender: Hook }).onAfterRender = function (...args: unknown[]) {
      const [renderer, , camera] = args as [THREE.WebGLRenderer, THREE.Scene, THREE.Camera];
      after.apply(this, args);
      // The screen render ends (not a render nested in it, which has a target): detail culling is undone.
      if (camera === screenCamera && renderer.getRenderTarget() === null) made.detail?.restore();
    };
  }
  if (options.detail && !registry.detail) registry.detail = new DetailCull();
  return registry;
}

/** Add [from, to) to an attribute's pending update range, keeping one range (a range not yet uploaded is widened). */
export function markRange(a: THREE.BufferAttribute, from: number, to: number): void {
  if (to <= from) return;
  const r = a.updateRanges[0];
  if (!r) a.addUpdateRange(from, to - from);
  else {
    const end = Math.max(to, ...a.updateRanges.map((u) => u.start + u.count));
    r.start = Math.min(from, ...a.updateRanges.map((u) => u.start));
    r.count = end - r.start;
    a.updateRanges.length = 1;
  }
  a.needsUpdate = true;
}

/**
 * One list of instances shared by several InstancedMeshes (the parts of a model, or a tree's bark
 * and leaves), culled per instance and per pass. The owner writes the source (matrices per mesh,
 * colours per mesh that has them, one bounding sphere per instance), sets `count` and calls
 * changed(); flush(views) then writes what each pass draws into the meshes (flush(null): all of it).
 */
export class CulledSet implements PassCulled {
  readonly meshes: readonly THREE.InstancedMesh[];
  readonly capacity: number;
  readonly matrices: Float32Array[];
  readonly colors: Array<Float32Array | null>;
  readonly spheres: Float32Array;
  /** Source instances. */
  count = 0;
  colorCount = 0;
  shadowCount = 0;
  /**
   * The meshes' common world matrix when it may not be the identity (the spheres are then in the meshes'
   * own space and moved to the world for the tests); null: they sit at the origin with no transform.
   */
  transform: THREE.Matrix4 | null = null;
  /**
   * The size rule's threshold in pixels (null: INSTANCE_PX, or INSTANCE_GLOW_PX for a glowing or blending
   * material). 0 turns the size rule off: for parts that only read together (a figure's hands and shoes).
   */
  minPx: number | null = null;
  /** Only instances whose center stands this far from the eye on the ground (metres, live values): a level that fades (tree-fade.ts). */
  band: { readonly from: number; readonly to: number } | null = null;
  private split = false;
  private stale = true;
  private held: Int32Array;
  private next: Int32Array;
  private heldCount = 0;
  private readonly flags: Uint8Array;
  /** Owned mode (cullInstances): the owner's `count` is kept apart from what a pass draws. */
  private readonly owned: boolean;
  private drawing = -1;

  constructor(meshes: readonly THREE.InstancedMesh[], capacity: number, colored: readonly boolean[] = [], owned = false) {
    this.meshes = meshes;
    this.capacity = capacity;
    this.matrices = meshes.map(() => new Float32Array(capacity * 16));
    this.colors = meshes.map((m, k) => {
      if (!colored[k]) return null;
      if (!m.instanceColor) m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(m.instanceMatrix.count * 3), 3);
      return new Float32Array(capacity * 3);
    });
    this.spheres = new Float32Array(capacity * 4);
    this.held = new Int32Array(capacity);
    this.next = new Int32Array(capacity);
    this.flags = new Uint8Array(capacity);
    this.owned = owned;
    for (const mesh of meshes) {
      mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 0);
      mesh.frustumCulled = true;
      if (!owned) { splitCounts(mesh, () => (this.split ? this.colorCount : mesh.count), () => (this.split ? this.shadowCount : mesh.count)); continue; }
      // The owner reads and writes `count` as its number of instances; a pass sees what it draws.
      let own = mesh.count;
      Object.defineProperty(mesh, "count", {
        configurable: true,
        get: () => (this.drawing >= 0 ? this.drawing : own),
        set: (v: number) => { own = v; this.count = Math.min(v, this.capacity); this.changed(); },
      });
      this.count = Math.min(own, capacity);
      const before = mesh.onBeforeRender, after = mesh.onAfterRender, beforeShadow = mesh.onBeforeShadow, afterShadow = mesh.onAfterShadow;
      mesh.onBeforeRender = function (...args) { before.apply(this, args); set.drawing = set.colorCount; };
      mesh.onAfterRender = function (...args) { set.drawing = -1; after.apply(this, args); };
      mesh.onBeforeShadow = function (...args) { beforeShadow.apply(this, args); set.drawing = set.shadowCount; };
      mesh.onAfterShadow = function (...args) { set.drawing = -1; afterShadow.apply(this, args); };
      mesh.userData.passCullSplit = true;
    }
    const set = this;
  }

  setMatrix(mesh: number, i: number, m: THREE.Matrix4): void { m.toArray(this.matrices[mesh]!, i * 16); }
  setColor(mesh: number, i: number, c: THREE.Color): void { const a = this.colors[mesh]; if (a) c.toArray(a, i * 3); }
  setSphere(i: number, x: number, y: number, z: number, r: number): void {
    const s = this.spheres, q = i * 4;
    s[q] = x; s[q + 1] = y; s[q + 2] = z; s[q + 3] = r;
  }
  /** The source changed: rewrite everything at the next flush. */
  changed(): void { this.stale = true; }

  flush(views: PassViews | null): void {
    const n0 = Math.min(this.count, this.capacity), flags = this.flags, sp = this.spheres;
    const shadows = this.meshes.some((m) => m.castShadow);
    let n = 0, shadowCount = 0;
    const next = this.next;
    // Instance tests in world space (with the meshes' own world matrix when it is not the identity).
    const w = this.transform && !isIdentity(this.transform) ? this.transform : null;
    const ws = w ? w.getMaxScaleOnAxis() : 1, px = this.minPx ?? (this.meshes.some((m) => glowsOrBlends(m.material)) ? INSTANCE_GLOW_PX : INSTANCE_PX);
    const sphereAt = (i: number): number => {
      const q = i * 4;
      if (w) _sw.set(sp[q]!, sp[q + 1]!, sp[q + 2]!).applyMatrix4(w); else _sw.set(sp[q]!, sp[q + 1]!, sp[q + 2]!);
      return sp[q + 3]! * ws;
    };
    const band = views && !views.all ? this.band : null, eye = views?.eye;
    const inBand = (r: number): boolean => {
      if (!band) return true;
      const d = Math.hypot(_sw.x - eye!.x, _sw.z - eye!.z);
      return d + BAND_SLACK_M >= band.from && d - BAND_SLACK_M <= band.to && r > 0;
    };
    // In view and at least `px` pixels on screen; in the light box and its shadow at least `px` pixels.
    const seen = (v: PassViews, r: number): boolean => inBand(r) && colorInside(v, _sw.x, _sw.y, _sw.z, r) > 0 && screenPx(v, _sw.x, _sw.y, _sw.z, r) >= px;
    const shades = (v: PassViews, r: number): boolean => shadows && inBand(r) && shadowInside(v, _sw.x, _sw.y, _sw.z, r) > 0 && shadowPx(v, _sw.x, _sw.y, _sw.z, r) >= px;
    if (!views) {
      for (let i = 0; i < n0; i++) next[n++] = i;
      shadowCount = n;
    } else if (this.meshes.some((m) => blends(m.material))) {
      // Blended: the instances in either volume, in their own order, in both passes.
      for (let i = 0; i < n0; i++) {
        const r = sphereAt(i);
        if (seen(views, r) || shades(views, r)) next[n++] = i;
      }
      shadowCount = n;
    } else {
      for (let i = 0; i < n0; i++) {
        const r = sphereAt(i);
        flags[i] = (seen(views, r) ? 1 : 0) | (shades(views, r) ? 2 : 0);
      }
      for (let i = 0; i < n0; i++) if (flags[i]! & 2) next[n++] = i;
      shadowCount = n;
      for (let i = 0; i < n0; i++) if (flags[i] === 1) next[n++] = i;
    }
    let first = 0;
    if (!this.stale) { const same = Math.min(n, this.heldCount); while (first < same && next[first] === this.held[first]) first++; }
    if (first < n) {
      this.meshes.forEach((mesh, k) => {
        const src = this.matrices[k]!, dst = mesh.instanceMatrix.array as Float32Array, csrc = this.colors[k], cdst = mesh.instanceColor?.array as Float32Array | undefined;
        for (let p = first; p < n;) {
          const start = next[p]!;
          let len = 1;
          while (p + len < n && next[p + len] === start + len) len++;
          dst.set(src.subarray(start * 16, (start + len) * 16), p * 16);
          if (csrc && cdst) cdst.set(csrc.subarray(start * 3, (start + len) * 3), p * 3);
          p += len;
        }
        markRange(mesh.instanceMatrix, first * 16, n * 16);
        if (csrc && mesh.instanceColor) markRange(mesh.instanceColor, first * 3, n * 3);
      });
    }
    if (this.stale) {
      // Bounds of all the source instances (not only those drawn): three sorts a draw list by this sphere,
      // so culling must not move it, or meshes sharing a material could change places in the draw order.
      _box.makeEmpty();
      for (let i = 0; i < n0; i++) {
        const q = i * 4, r = sp[q + 3]!;
        _v.set(sp[q]! - r, sp[q + 1]! - r, sp[q + 2]! - r); _box.expandByPoint(_v);
        _v.set(sp[q]! + r, sp[q + 1]! + r, sp[q + 2]! + r); _box.expandByPoint(_v);
      }
      for (const mesh of this.meshes) {
        const s = mesh.boundingSphere ?? (mesh.boundingSphere = new THREE.Sphere());
        if (_box.isEmpty()) s.set(s.center.set(0, 0, 0), 0); else _box.getBoundingSphere(s);
        // The union of the spheres, in the meshes' own space (three applies their world matrix).
      }
    }
    if (first < n || n !== this.heldCount || this.stale) {
      const swap = this.held; this.held = next; this.next = swap;
      this.heldCount = n;
    }
    this.stale = false;
    this.split = !!views;
    this.colorCount = n; this.shadowCount = shadowCount;
    if (!this.owned) for (const mesh of this.meshes) mesh.count = n;
  }
}

/** A crown's center can stand this far from its trunk, which the shader measures. */
const BAND_SLACK_M = 1.5;
const _box = new THREE.Box3(), _v = new THREE.Vector3(), _sw = new THREE.Vector3();
const isIdentity = (m: THREE.Matrix4): boolean => { const e = m.elements; for (let i = 0; i < 16; i++) if (e[i] !== (i % 5 === 0 ? 1 : 0)) return false; return true; };

/**
 * Cull an owner's InstancedMesh per instance and per pass, without changing the owner: from now on its
 * getMatrixAt / setMatrixAt / getColorAt / setColorAt address an index-addressed source copy, `count`
 * reads and writes the owner's number of instances, and at each screen render the mesh's own arrays
 * get the culled list (in view or in the light box, and not smaller than INSTANCE_PX on screen). The
 * owner keeps its own distance rules. Not for a mesh with per-instance attributes on its geometry, or
 * one whose owner writes `instanceMatrix.array` directly. Returns false when it leaves the mesh alone.
 */
export function cullInstances(mesh: THREE.InstancedMesh, registry: Pick<PassCullRegistry, "add" | "remove">): boolean {
  if (mesh.userData.passCullOwned) return true;
  for (const a of Object.values(mesh.geometry.attributes)) if ((a as THREE.InstancedBufferAttribute).isInstancedBufferAttribute) return false;
  const capacity = mesh.instanceMatrix.count, n = mesh.count;
  const sourceMatrices = (mesh.instanceMatrix.array as Float32Array).slice(0, capacity * 16);
  const sourceColors = mesh.instanceColor ? (mesh.instanceColor.array as Float32Array).slice(0, capacity * 3) : null;
  const set = new CulledSet([mesh], capacity, [!!sourceColors], true);
  set.matrices[0]!.set(sourceMatrices);
  if (sourceColors) set.colors[0]!.set(sourceColors);
  set.transform = mesh.matrixWorld;
  const bounds = (i: number): void => {
    const g = mesh.geometry.boundingSphere ?? (mesh.geometry.computeBoundingSphere(), mesh.geometry.boundingSphere!);
    _m.fromArray(set.matrices[0]!, i * 16);
    _c.copy(g.center).applyMatrix4(_m);
    set.setSphere(i, _c.x, _c.y, _c.z, g.radius * _m.getMaxScaleOnAxis());
  };
  for (let i = 0; i < Math.min(n, capacity); i++) bounds(i);
  mesh.getMatrixAt = (i, out) => out.fromArray(set.matrices[0]!, i * 16);
  mesh.setMatrixAt = (i, m) => { if (i >= 0 && i < capacity) { m.toArray(set.matrices[0]!, i * 16); bounds(i); set.changed(); } return mesh; };
  mesh.getColorAt = (i, out) => { const c = set.colors[0]; if (c) out.fromArray(c, i * 3); else out.setRGB(1, 1, 1); return out; };
  mesh.setColorAt = (i, c) => {
    if (i < 0 || i >= capacity) return mesh;
    if (!set.colors[0]) {
      set.colors[0] = new Float32Array(capacity * 3).fill(1);
      if (!mesh.instanceColor) mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3).fill(1), 3);
    }
    c.toArray(set.colors[0]!, i * 3); set.changed();
    return mesh;
  };
  mesh.userData.passCullOwned = true;
  const entry: PassCulled & { name?: string } = { flush: (views) => { if (mesh.parent) set.flush(views); }, name: mesh.name };
  registry.add(entry);
  mesh.addEventListener("dispose", () => registry.remove(entry));
  return true;
}

/** The name the first users (piles, rocks, bollards, the Music Concourse) call it by: the same culling. */
export const cullStaticInstances = cullInstances;
