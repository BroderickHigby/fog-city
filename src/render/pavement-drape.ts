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

/** One piece's corners as they are laid (LAID numbers each), and whether each leaves the plane of its source triangle, or has no height. */
let piece = new Float64Array(32 * LAID), marks = new Uint8Array(32);
const MOVED = 1, NOWHERE = 2;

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
  const inverse = matrixWorld.clone().invert(), world = new THREE.Vector3();
  // Source triangles (their three vertices), where the corners of each begin in what is laid, and the laid corners themselves, in a list that grows.
  const sources = new Uint32Array(count), offsets = new Uint32Array(count / 3 + 1);
  let laid = new Float64Array(2 * count * LAID), length = 0;
  const room = (more: number): void => { if (length + more > laid.length) { const old = laid; laid = new Float64Array(Math.max(2 * old.length, length + more)); laid.set(old); } };
  // (`length` is set in these small functions only, never in the steps themselves: phone-race/late-values.spec-node.mjs)
  const backTo = (first: number): void => { length = first; room(3 * LAID); };
  const keep = (p: V, a: number, b: number): void => { laid[length] = p.x; laid[length + 1] = p.y; laid[length + 2] = p.z; laid[length + 3] = a; laid[length + 4] = b; length += LAID; };
  const at = (id: number): V => { world.fromBufferAttribute(position, id).applyMatrix4(matrixWorld); return { x: world.x, y: world.y, z: world.z }; };
  /** How far a corner stands above the ground, NaN where no field holds it. */
  const liftOf = (p: V): number => {
    for (const { field, x1, z1 } of boxed) if (p.x >= field.x0 - EPS && p.z >= field.z0 - EPS && p.x <= x1 + EPS && p.z <= z1 + EPS) {
      return p.y - heightOnField(field, Math.max(field.x0, Math.min(x1, p.x)), Math.max(field.z0, Math.min(z1, p.z)));
    }
    return NaN;
  };
  const low = (lift: number): boolean => lift >= -.2 && lift <= 1; // (and it is a number)
  let changed = false, outputCount = 0;
  for (let start = 0; start < count; start += 3) {
    if (start && start % (3 * STEP_TRIANGLES) === 0) yield;
    const ia = index ? index.getX(start) : start, ib = index ? index.getX(start + 1) : start + 1, ic = index ? index.getX(start + 2) : start + 2;
    for (const i of [ia, ib, ic]) if (!Number.isInteger(i) || i < 0 || i >= position.count) return null;
    const A = at(ia), B = at(ib), C = at(ic);
    for (const p of [A, B, C]) if (!Number.isFinite(p.x) || !Number.isFinite(p.y) || !Number.isFinite(p.z)) return null;
    const signedArea = area(A, B, C);
    const first = length;
    let repaired = false;
    if (Math.abs(signedArea) > EPS) {
      const ha = liftOf(A), hb = low(ha) ? liftOf(B) : NaN, hc = low(hb) ? liftOf(C) : NaN;
      if (low(hc)) {
        const la = Math.max(MIN_LIFT, ha), lb = Math.max(MIN_LIFT, hb), lc = Math.max(MIN_LIFT, hc);
        const x0 = Math.min(A.x, B.x, C.x), z0 = Math.min(A.z, B.z, C.z), x1 = Math.max(A.x, B.x, C.x), z1 = Math.max(A.z, B.z, C.z);
        const whole = [A.x, A.z, B.x, B.z, C.x, C.z];
        let covered = 0, modified = false, overflow = false;
        for (const { field: f, x1: fx1, z1: fz1 } of boxed) {
          if (fx1 < x0 || f.x0 > x1 || fz1 < z0 || f.z0 > z1) continue;
          const s = f.cellSizeM, ix0 = Math.max(0, Math.floor((x0 - f.x0) / s)), iz0 = Math.max(0, Math.floor((z0 - f.z0) / s));
          const ix1 = Math.min(f.nx - 2, Math.floor((x1 - f.x0) / s)), iz1 = Math.min(f.nz - 2, Math.floor((z1 - f.z0) / s));
          if ((ix1 - ix0 + 1) * (iz1 - iz0 + 1) > MAX_PIECES) { overflow = true; break; }
          const lay = (poly: number[]): void => {
            const corners = poly.length / 2;
            if (corners > marks.length) { piece = new Float64Array(2 * corners * LAID); marks = new Uint8Array(2 * corners); }
            // Every corner of the piece once: its place on the ground, and its weights in the source triangle.
            for (let k = 0, to = 0; k < corners; k++, to += LAID) {
              const x = poly[2 * k]!, z = poly[2 * k + 1]!;
              const a = ((B.x - x) * (C.z - z) - (B.z - z) * (C.x - x)) / signedArea, b = ((C.x - x) * (A.z - z) - (C.z - z) * (A.x - x)) / signedArea, c = 1 - a - b;
              const y = heightOnField(f, Math.max(f.x0, Math.min(fx1, x)), Math.max(f.z0, Math.min(fz1, z))) + a * la + b * lb + c * lc;
              marks[k] = !Number.isFinite(y) ? NOWHERE : Math.abs(y - a * A.y - b * B.y - c * C.y) > HEIGHT_EPS ? MOVED : 0;
              piece[to] = x; piece[to + 1] = y; piece[to + 2] = z; piece[to + 3] = a; piece[to + 4] = b;
            }
            room(3 * (corners - 2) * LAID);
            const px = poly[0]!, pz = poly[1]!;
            for (let k = 1; k + 1 < corners; k++) {
              const size = Math.abs((poly[2 * k]! - px) * (poly[2 * k + 3]! - pz) - (poly[2 * k + 1]! - pz) * (poly[2 * k + 2]! - px));
              if (size < EPS) continue;
              covered += size;
              const seen = marks[0]! | marks[k]! | marks[k + 1]!;
              if (seen & MOVED) modified = true;
              if (seen & NOWHERE) overflow = true;
              for (let n = 0; n < LAID; n++) laid[length + n] = piece[n]!;
              for (let n = 0, from = k * LAID; n < 2 * LAID; n++) laid[length + LAID + n] = piece[from + n]!; // (this corner and the next)
              length += 3 * LAID;
            }
            if (length - first > MAX_PIECES * 3 * LAID) overflow = true;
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
      backTo(first);
      keep(A, 1, 0); keep(B, 0, 1); keep(C, 0, 0);
    }
    outputCount = length / LAID;
    if (outputCount > MAX_VERTICES) return null;
    sources[start] = ia; sources[start + 1] = ib; sources[start + 2] = ic; offsets[start / 3 + 1] = outputCount;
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
    const size = attr.itemSize, own = attr instanceof THREE.BufferAttribute && !(attr instanceof THREE.Float16BufferAttribute) ? attr.array : null;
    const plain = own && !attr.normalized ? own : null, bytes = own && attr.normalized && own instanceof Uint8Array ? own : null, to = result.array;
    const e = inverse.elements;
    for (let n = 0, vertex = 0; n < count; n += 3) {
      const ia = sources[n]!, ib = sources[n + 1]!, ic = sources[n + 2]!, end = offsets[n / 3 + 1]!;
      // (paint: mostly one color for all three corners, and so for all that is laid between them)
      let one = bytes !== null;
      for (let k = 0; one && k < size; k++) one = bytes![ia * size + k] === bytes![ib * size + k] && bytes![ia * size + k] === bytes![ic * size + k];
      for (; vertex < end; vertex++) {
        const at = vertex * LAID;
        if (name === "position") {
          const x = laid[at]!, y = laid[at + 1]!, z = laid[at + 2]!, w = 1 / (e[3]! * x + e[7]! * y + e[11]! * z + e[15]!);
          to[vertex * 3] = (e[0]! * x + e[4]! * y + e[8]! * z + e[12]!) * w;
          to[vertex * 3 + 1] = (e[1]! * x + e[5]! * y + e[9]! * z + e[13]!) * w;
          to[vertex * 3 + 2] = (e[2]! * x + e[6]! * y + e[10]! * z + e[14]!) * w;
        } else if (one) for (let k = 0; k < size; k++) to[vertex * size + k] = bytes![ia * size + k]!;
        else {
          const a = laid[at + 3]!, b = laid[at + 4]!, c = 1 - a - b;
          if (plain) for (let k = 0; k < size; k++) to[vertex * size + k] = a * plain[ia * size + k]! + b * plain[ib * size + k]! + c * plain[ic * size + k]!;
          else if (bytes) for (let k = 0; k < size; k++) to[vertex * size + k] = Math.round((a * (bytes[ia * size + k]! / 255) + b * (bytes[ib * size + k]! / 255) + c * (bytes[ic * size + k]! / 255)) * 255);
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
