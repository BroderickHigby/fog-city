// Repair coarse, ground-level road ribbons once at tile admission. Their 8 m samples can
// bridge a 10 m terrain peak: splitting on the terrain lattice keeps paving above that peak.
import * as THREE from "three";
import { heightOnField, type Heightfield as Lattice } from "../sim/world.ts";

/** `sizes`: per 5 m cell of a 2.5 m field, the side of the largest triangles that lie on its surface (in cells). */
type Heightfield = Lattice & { sizes?: ArrayLike<number> | null };

const EPS = 1e-7;
const HEIGHT_EPS = .002;
const MIN_LIFT = .02;
/** Ground this close to one plane is paved with one piece, metres (far less than MIN_LIFT: the ground never shows through). */
const PLANE_EPS = .004;
/** The largest piece, in cells of the field: a power of two. */
const LARGEST = 16;
const MAX_PIECES = 1000;
const MAX_VERTICES = 600_000;
/** A corner of a source triangle. */
type V = { x: number; z: number; y: number };
/** A source triangle's vertices. */
type Source = { ids: [number, number, number] };
/** Numbers per laid corner: x, y, z and its weights in the source triangle. */
const LAID = 5;
type BoxedField = { field: Heightfield; x1: number; z1: number };

/** The part of a polygon (x, z, x, z, ...) where ax * x + az * z >= c; the same list when all of it is. */
function clip(poly: number[], ax: number, az: number, c: number): number[] {
  let least = Infinity, most = -Infinity;
  for (let i = 0; i < poly.length; i += 2) {
    const d = ax * poly[i]! + az * poly[i + 1]! - c;
    if (d < least) least = d;
    if (d > most) most = d;
  }
  if (least >= -EPS) return poly;
  if (most <= EPS) return NONE;
  const out: number[] = [];
  let px = poly[poly.length - 2]!, pz = poly[poly.length - 1]!, dp = ax * px + az * pz - c;
  for (let i = 0; i < poly.length; i += 2) {
    const qx = poly[i]!, qz = poly[i + 1]!, dq = ax * qx + az * qz - c;
    if (dp > EPS && dq < -EPS || dp < -EPS && dq > EPS) {
      const t = dp / (dp - dq);
      out.push(px + (qx - px) * t, pz + (qz - pz) * t);
    }
    if (dq >= -EPS) out.push(qx, qz);
    px = qx; pz = qz; dp = dq;
  }
  return out;
}
const NONE: number[] = [];

/** Whether the field's samples i0..i1, k0..k1 lie on one plane. */
function isPlane(f: Heightfield, i0: number, k0: number, i1: number, k1: number): boolean {
  const { heights, nx } = f, h = heights[k0 * nx + i0]!;
  const gx = i1 > i0 ? (heights[k0 * nx + i1]! - h) / (i1 - i0) : 0, gz = k1 > k0 ? (heights[k1 * nx + i0]! - h) / (k1 - k0) : 0;
  // (from the far corner back: a hillside or a crown is found out at the first sample)
  for (let k = k1; k >= k0; k--) for (let i = i1; i >= i0; i--) if (Math.abs(heights[k * nx + i]! - h - (i - i0) * gx - (k - k0) * gz) > PLANE_EPS) return false;
  return true;
}

/**
 * Cut a polygon of the block of `size` cells at (ix, iz) into pieces that each lie on one plane of the ground: as large
 * as the ground allows, at least the two triangles of a cell. A 2.5 m field can say where larger triangles lie on the same surface (`sizes`, by 5 m cell).
 */
function cut(f: Heightfield, part: number[], ix: number, iz: number, size: number, lay: (piece: number[]) => void): void {
  const s = f.cellSizeM, x = f.x0 + ix * s, z = f.z0 + iz * s;
  part = clip(clip(clip(clip(part, 1, 0, x), 0, 1, z), -1, 0, -x - size * s), 0, -1, -z - size * s);
  if (part.length < 6) return;
  if (size > 1) {
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (let i = 0; i < part.length; i += 2) {
      const px = part[i]!, pz = part[i + 1]!;
      if (px < x0) x0 = px; if (px > x1) x1 = px; if (pz < z0) z0 = pz; if (pz > z1) z1 = pz;
    }
    const i0 = Math.max(0, Math.floor((x0 - f.x0) / s + EPS)), i1 = Math.min(f.nx - 1, Math.ceil((x1 - f.x0) / s - EPS));
    const k0 = Math.max(0, Math.floor((z0 - f.z0) / s + EPS)), k1 = Math.min(f.nz - 1, Math.ceil((z1 - f.z0) / s - EPS));
    if (isPlane(f, i0, k0, i1, k1)) { lay(part); return; }
    if (size > 4 || f.sizes?.[(iz >> 1) * ((f.nx - 1) / 2) + (ix >> 1)] !== size) {
      const half = size / 2;
      for (let i = ix; i < ix + size; i += half) for (let k = iz; k < iz + size; k += half) {
        if (i <= i1 && i + half >= i0 && k <= k1 && k + half >= k0) cut(f, part, i, k, half, lay);
      }
      return;
    }
  }
  const across = x + z + size * s; // (the cell's own diagonal, as heightOnField has it)
  for (const piece of [clip(part, -1, -1, -across), clip(part, 1, 1, across)]) if (piece.length >= 6) lay(piece);
}

function area(a: V, b: V, c: V): number { return (b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x); }

/**
 * Return owned replacement geometry only when ground-level paving needs repair. Input
 * geometry is never changed or disposed. Bridges, walls, missing terrain and unsupported
 * morph geometry stay as supplied. Attributes are interpolated in their original triangle;
 * indexed input becomes non-indexed so material groups and discontinuous paint stay intact.
 */
export function drapePavement(geometry: THREE.BufferGeometry, matrixWorld: THREE.Matrix4,
  fields: readonly Heightfield[]): THREE.BufferGeometry | null {
  const steps = drapeSteps(geometry, matrixWorld, fields);
  for (;;) { const r = steps.next(); if (r.done) return r.value; }
}

/** Triangles (then corners) between two yields: under a millisecond each on a fast computer. */
const STEP_TRIANGLES = 200, STEP_CORNERS = 1500;

/** The same in steps, for a tile that arrives while the player drives. */
export function* drapeSteps(geometry: THREE.BufferGeometry, matrixWorld: THREE.Matrix4,
  fields: readonly Heightfield[]): Generator<void, THREE.BufferGeometry | null, void> {
  const position = geometry.getAttribute("position"), index = geometry.getIndex();
  const count = index?.count ?? position?.count ?? 0;
  if (!position || position.itemSize !== 3 || !count || count % 3 || count > MAX_VERTICES ||
    !matrixWorld.elements.every(Number.isFinite) || Math.abs(matrixWorld.determinant()) < EPS ||
    Object.values(geometry.morphAttributes).some(attributes => attributes?.length)) return null;
  const attributes = Object.entries(geometry.attributes);
  if (attributes.some(([, attr]) => attr.count !== position.count || (attr as THREE.InstancedBufferAttribute).isInstancedBufferAttribute)) return null;
  const boxed: BoxedField[] = fields.filter(f => Number.isFinite(f.x0) && Number.isFinite(f.z0) &&
    Number.isFinite(f.cellSizeM) && f.cellSizeM > 0 && Number.isInteger(f.nx) && Number.isInteger(f.nz) && f.nx > 1 && f.nz > 1)
    .map(field => ({ field, x1: field.x0 + (field.nx - 1) * field.cellSizeM, z1: field.z0 + (field.nz - 1) * field.cellSizeM }));
  if (!boxed.length) return null;
  const groupBounds = geometry.groups.flatMap(g => [g.start, Math.min(count, g.start + g.count)]);
  const drawEnd = Math.min(count, geometry.drawRange.start + geometry.drawRange.count);
  if ([geometry.drawRange.start, drawEnd, ...groupBounds].some(n => !Number.isInteger(n) || n < 0 || n > count || n % 3)) return null;
  const inverse = matrixWorld.clone().invert(), world = new THREE.Vector3(), sources: Source[] = [], offsets = [0], laid: number[] = [];
  let changed = false, outputCount = 0;
  for (let start = 0; start < count; start += 3) {
    if (start && start % (3 * STEP_TRIANGLES) === 0) yield;
    const ids = [0, 1, 2].map(k => index ? index.getX(start + k) : start + k) as [number, number, number];
    if (ids.some(i => !Number.isInteger(i) || i < 0 || i >= position.count)) return null;
    const original: V[] = ids.map((id) => {
      world.fromBufferAttribute(position, id).applyMatrix4(matrixWorld);
      return { x: world.x, y: world.y, z: world.z };
    });
    if (original.some(p => !Number.isFinite(p.x) || !Number.isFinite(p.y) || !Number.isFinite(p.z))) return null;
    const signedArea = area(original[0]!, original[1]!, original[2]!);
    const first = laid.length;
    let repaired = false;
    if (Math.abs(signedArea) > EPS) {
      const lifts = original.map(p => {
        const f = boxed.find(({ field, x1, z1 }) => p.x >= field.x0 - EPS && p.z >= field.z0 - EPS && p.x <= x1 + EPS && p.z <= z1 + EPS);
        return f ? p.y - heightOnField(f.field, Math.max(f.field.x0, Math.min(f.x1, p.x)), Math.max(f.field.z0, Math.min(f.z1, p.z))) : NaN;
      });
      if (lifts.every(lift => Number.isFinite(lift) && lift >= -.2 && lift <= 1)) {
        const [A, B, C] = original as [V, V, V], [la, lb, lc] = lifts.map(h => Math.max(MIN_LIFT, h)) as [number, number, number];
        const x0 = Math.min(A.x, B.x, C.x), z0 = Math.min(A.z, B.z, C.z), x1 = Math.max(A.x, B.x, C.x), z1 = Math.max(A.z, B.z, C.z);
        const whole = [A.x, A.z, B.x, B.z, C.x, C.z];
        let covered = 0, modified = false, overflow = false;
        for (const { field: f, x1: fx1, z1: fz1 } of boxed) {
          if (fx1 < x0 || f.x0 > x1 || fz1 < z0 || f.z0 > z1) continue;
          const s = f.cellSizeM, ix0 = Math.max(0, Math.floor((x0 - f.x0) / s)), iz0 = Math.max(0, Math.floor((z0 - f.z0) / s));
          const ix1 = Math.min(f.nx - 2, Math.floor((x1 - f.x0) / s)), iz1 = Math.min(f.nz - 2, Math.floor((z1 - f.z0) / s));
          if ((ix1 - ix0 + 1) * (iz1 - iz0 + 1) > MAX_PIECES) { overflow = true; break; }
          const corner = (x: number, z: number): void => {
            const a = ((B.x - x) * (C.z - z) - (B.z - z) * (C.x - x)) / signedArea, b = ((C.x - x) * (A.z - z) - (C.z - z) * (A.x - x)) / signedArea, c = 1 - a - b;
            const y = heightOnField(f, Math.max(f.x0, Math.min(fx1, x)), Math.max(f.z0, Math.min(fz1, z))) + a * la + b * lb + c * lc;
            if (!Number.isFinite(y)) overflow = true;
            if (Math.abs(y - a * A.y - b * B.y - c * C.y) > HEIGHT_EPS) modified = true;
            laid.push(x, y, z, a, b);
          };
          const lay = (piece: number[]): void => {
            const px = piece[0]!, pz = piece[1]!;
            for (let i = 2; i + 3 < piece.length; i += 2) {
              const qx = piece[i]!, qz = piece[i + 1]!, rx = piece[i + 2]!, rz = piece[i + 3]!;
              const size = Math.abs((qx - px) * (rz - pz) - (qz - pz) * (rx - px));
              if (size < EPS) continue;
              covered += size;
              corner(px, pz); corner(qx, qz); corner(rx, rz);
            }
            if (laid.length - first > MAX_PIECES * 3 * LAID) overflow = true;
          };
          const inside = clip(clip(clip(clip(whole, 1, 0, f.x0), 0, 1, f.z0), -1, 0, -fx1), 0, -1, -fz1);
          for (let ix = ix0 - ix0 % LARGEST; ix <= ix1 && !overflow; ix += LARGEST) for (let iz = iz0 - iz0 % LARGEST; iz <= iz1 && !overflow; iz += LARGEST) cut(f, inside, ix, iz, LARGEST, lay);
        }
        // Never replace a triangle by partial coverage (or by overlapping terrain fields).
        repaired = !overflow && modified && Math.abs(covered - Math.abs(signedArea)) <= Math.max(EPS, Math.abs(signedArea) * 1e-6);
      }
    }
    if (repaired) changed = true;
    else {
      laid.length = first;
      original.forEach((p, k) => laid.push(p.x, p.y, p.z, k === 0 ? 1 : 0, k === 1 ? 1 : 0));
    }
    outputCount = laid.length / LAID;
    if (outputCount > MAX_VERTICES) return null;
    sources.push({ ids }); offsets.push(outputCount);
  }
  if (!changed) return null;
  const out = new THREE.BufferGeometry(); out.name = geometry.name; out.userData = { ...geometry.userData };
  for (const [name, attr] of attributes) {
    const asFloat = name === "position" || attr instanceof THREE.Float16BufferAttribute;
    const ArrayType = asFloat ? Float32Array : attr.array.constructor as { new(length: number): THREE.TypedArray };
    const result = new THREE.BufferAttribute(new ArrayType(outputCount * attr.itemSize), attr.itemSize, asFloat ? false : attr.normalized);
    result.name = attr.name;
    if (attr instanceof THREE.BufferAttribute) { result.setUsage(attr.usage); result.gpuType = attr.gpuType; }
    else result.setUsage(attr.data.usage);
    const size = attr.itemSize, plain = attr instanceof THREE.BufferAttribute && !attr.normalized && !(attr instanceof THREE.Float16BufferAttribute) ? attr.array : null;
    for (let n = 0, vertex = 0; n < sources.length; n++) {
      const { ids: [ia, ib, ic] } = sources[n]!, end = offsets[n + 1]!;
      for (; vertex < end; vertex++) {
        const at = vertex * LAID;
        if (name === "position") { world.set(laid[at]!, laid[at + 1]!, laid[at + 2]!).applyMatrix4(inverse); result.setXYZ(vertex, world.x, world.y, world.z); }
        else {
          const a = laid[at + 3]!, b = laid[at + 4]!, c = 1 - a - b;
          if (plain) for (let k = 0; k < size; k++) result.array[vertex * size + k] = a * plain[ia * size + k]! + b * plain[ib * size + k]! + c * plain[ic * size + k]!;
          else for (let k = 0; k < size; k++) result.setComponent(vertex, k, a * attr.getComponent(ia, k) + b * attr.getComponent(ib, k) + c * attr.getComponent(ic, k));
          if (name === "normal") { world.fromBufferAttribute(result, vertex).normalize(); result.setXYZ(vertex, world.x, world.y, world.z); }
        }
        if (vertex % STEP_CORNERS === STEP_CORNERS - 1) yield;
      }
    }
    out.setAttribute(name, result);
  }
  for (const g of geometry.groups) {
    const start = offsets[g.start / 3]!, end = offsets[Math.min(count, g.start + g.count) / 3]!;
    out.addGroup(start, end - start, g.materialIndex);
  }
  out.setDrawRange(offsets[geometry.drawRange.start / 3]!, offsets[drawEnd / 3]! - offsets[geometry.drawRange.start / 3]!);
  out.computeBoundingBox(); out.computeBoundingSphere();
  return out;
}
