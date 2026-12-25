// The drawn Mason St pavement west of the Marina Gate, made to match the corrected road graph
// (mason.mjs). The shipped tile glb bakes each street's ribbon from the DataSF line, so the
// Mason St ribbon runs into the warehouse and the street north of it is bare. At tile load this
// removes the baked ribbon of the two corrected edges and draws their ribbons on the corrected
// line, into the same road geometry (same material, draw call, conform and disposal).
//
// The new ribbon is built as pipeline/lib/mesh.ts roadMeshes builds every ribbon: the edge's
// width, points densified to 8 m, clipped to the tile, kerbs 0.15 m above the drawn ground,
// TEXCOORD_0 = (0 left kerb .. 1 right kerb, metres along the edge). Then it is draped on the
// terrain lattice by the streamer's own drapePavement, so it meets the neighbouring ribbons as
// they were drawn. Its colour is read from the removed ribbon.
//
// A baked triangle is removed only when all three corners sit on the old ribbon's own
// parametrisation (inside the ribbon, and their u and s are what that edge would give there).
// Overlapping ribbons of other streets carry their own s, so they stay.
import * as THREE from 'three';
import { drapeSteps } from '../../src/render/pavement-drape.ts';
import { heightOnField } from '../../src/sim/world.ts';
import { DATASF_BEFORE, masonCorrection } from './mason.mjs';

/** pipeline/lib/mesh.ts: ribbon sample spacing and the lift above the ground mesh. */
const MAX_STEP_M = 8;
const ROAD_LIFT_M = 0.15;
const TILE_M = 500;
const MASON_WIDTH_M = 11.4;
/** Match tolerances for a baked corner: along (m), across (fraction of the width), beyond the kerb (m). */
const S_TOL = 1.0, U_TOL = 0.12, KERB_TOL = 0.5;

export const CORRECTED_EDGES = Object.freeze(['c19523000', 'c19524000']);

function densify(points) {
  const out = [{ p: points[0], s: 0 }];
  let s = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const n = Math.max(1, Math.ceil(len / MAX_STEP_M));
    for (let k = 1; k <= n; k++) out.push({ p: [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n], s: s + (len * k) / n });
    s += len;
  }
  return out;
}

/** pipeline/lib/geom.ts clipSegment (Liang-Barsky). */
function clipSegment(a, b, box) {
  let t0 = 0, t1 = 1;
  const dx = b[0] - a[0], dz = b[1] - a[1];
  for (const [p, q] of [[-dx, a[0] - box[0]], [dx, box[2] - a[0]], [-dz, a[1] - box[1]], [dz, box[3] - a[1]]]) {
    if (p === 0) { if (q < 0) return null; continue; }
    const t = q / p;
    if (p < 0) { if (t > t1) return null; if (t > t0) t0 = t; }
    else { if (t < t0) return null; if (t < t1) t1 = t; }
  }
  return t0 <= t1 ? [t0, t1] : null;
}

/** pipeline/lib/mesh.ts clipRuns: the runs of the densified line inside the tile box. */
function clipRuns(pts, box) {
  const runs = [];
  let cur = null;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i], r = clipSegment(a.p, b.p, box);
    if (!r) { cur = null; continue; }
    const at = (t) => ({ p: [a.p[0] + (b.p[0] - a.p[0]) * t, a.p[1] + (b.p[1] - a.p[1]) * t], s: a.s + (b.s - a.s) * t });
    const start = at(r[0]), end = at(r[1]);
    if (!cur || r[0] > 0) { cur = [start]; runs.push(cur); }
    const last = cur[cur.length - 1];
    if (Math.hypot(end.p[0] - last.p[0], end.p[1] - last.p[1]) > 1e-6) cur.push(end);
    if (r[1] < 1) cur = null;
  }
  return runs.filter((r) => r.length >= 2);
}

const fieldAt = (fields, x, z) => fields.find((g) => x >= g.x0 && z >= g.z0 && x <= g.x0 + (g.nx - 1) * g.cellSizeM && z <= g.z0 + (g.nz - 1) * g.cellSizeM);
export function groundAt(fields, x, z) {
  const g = fieldAt(fields, x, z);
  return g ? heightOnField(g, x, z) : null;
}

/**
 * One edge's ribbon inside one tile box, world space: positions, uvs, triangles. As
 * pipeline/lib/mesh.ts roadMeshes, with the kerb heights from the given heightfields.
 */
export function ribbonTriangles(points, widthM, box, fields) {
  const half = widthM / 2, out = [];
  for (const run of clipRuns(densify(points), box)) {
    const left = [], right = [];
    for (let i = 0; i < run.length; i++) {
      const prev = run[Math.max(0, i - 1)].p, next = run[Math.min(run.length - 1, i + 1)].p;
      let dx = next[0] - prev[0], dz = next[1] - prev[1];
      const len = Math.hypot(dx, dz) || 1;
      dx /= len; dz /= len;
      const px = -dz, pz = dx, { p, s } = run[i], su = Math.round(s * 100) / 100;
      const lx = p[0] - px * half, lz = p[1] - pz * half, rx = p[0] + px * half, rz = p[1] + pz * half;
      const centre = groundAt(fields, p[0], p[1]) ?? 0;
      left.push({ x: lx, y: (groundAt(fields, lx, lz) ?? centre) + ROAD_LIFT_M, z: lz, u: 0, s: su });
      right.push({ x: rx, y: (groundAt(fields, rx, rz) ?? centre) + ROAD_LIFT_M, z: rz, u: 1, s: su });
    }
    for (let i = 1; i < run.length; i++) {
      out.push(faceUp([left[i - 1], right[i - 1], left[i]]));
      out.push(faceUp([right[i - 1], right[i], left[i]]));
    }
  }
  return out;
}

/** As pipeline MeshData.tri with normal (0, 1, 0): wind the triangle to face up. */
function faceUp([a, b, c]) {
  const cy = (b.z - a.z) * (c.x - a.x) - (b.x - a.x) * (c.z - a.z);
  return cy < 0 ? [a, c, b] : [a, b, c];
}

/** The pieces of a line, kept: start, direction, length, the way up to it. A line is never changed in place. */
const lines = new WeakMap();
function piecesOf(points) {
  let pieces = lines.get(points);
  if (pieces) return pieces;
  pieces = [];
  let s0 = 0;
  for (let i = 1; i < points.length; i++) {
    const [ax, az] = points[i - 1], [bx, bz] = points[i], dx = bx - ax, dz = bz - az, l = Math.hypot(dx, dz);
    pieces.push({ ax, az, dx, dz, l, s0, x0: Math.min(ax, bx), x1: Math.max(ax, bx), z0: Math.min(az, bz), z1: Math.max(az, bz) });
    s0 += l;
  }
  lines.set(points, pieces);
  return pieces;
}

/** Where (x, z) falls on a ribbon of half width `half` along `points`: {s, u, beyond} or null. */
export function ribbonCoordinates(points, half, x, z) {
  const pieces = piecesOf(points);
  let best = null, reach = Infinity; // (a piece whose box is further away than the nearest one so far cannot be nearer)
  for (let i = 0; i < pieces.length; i++) {
    const { ax, az, dx, dz, l, s0, x0, x1, z0, z1 } = pieces[i];
    if (x0 - x > reach || x - x1 > reach || z0 - z > reach || z - z1 > reach) continue;
    const t = ((x - ax) * dx + (z - az) * dz) / (l * l);
    const tc = Math.max(0, Math.min(1, t)), cx = ax + tc * dx, cz = az + tc * dz;
    const d = Math.hypot(x - cx, z - cz);
    if (!best || d < best.d) {
      const lateral = ((x - ax) * -dz + (z - az) * dx) / l;
      best = { d, s: s0 + t * l, u: 0.5 + lateral / (2 * half), along: t * l, length: l, first: i === 0, last: i === pieces.length - 1 };
      reach = d + 1e-6;
    }
  }
  if (!best) return null;
  // Past either end of the edge: no ribbon there.
  if ((best.first && best.along < -KERB_TOL) || (best.last && best.along > best.length + KERB_TOL)) return null;
  return { s: best.s, u: best.u, beyond: Math.abs(best.u - 0.5) * 2 * half - half };
}

/** Is a baked corner on the ribbon of half width `half` along `points`, with that ribbon's own u and s? */
export function onOldRibbon(points, half, x, z, u, s) {
  const c = ribbonCoordinates(points, half, x, z);
  return !!c && c.beyond <= KERB_TOL && Math.abs(c.s - s) <= S_TOL && Math.abs(c.u - u) <= U_TOL;
}

/** The corrected edge whose baked (DataSF) ribbon this triangle is part of, or null. Corners: world {x, z, u, s}. */
export function oldMasonEdge(corners) {
  return CORRECTED_EDGES.find((id) => corners.every((c) => onOldRibbon(DATASF_BEFORE[id].points, MASON_WIDTH_M / 2, c.x, c.z, c.u, c.s))) ?? null;
}

export const tileBox = (id) => {
  const m = /^(?:tile:)?t(-?\d+)_(-?\d+)$/.exec(id ?? '');
  return m ? [Number(m[1]) * TILE_M, Number(m[2]) * TILE_M, (Number(m[1]) + 1) * TILE_M, (Number(m[2]) + 1) * TILE_M] : null;
};

/**
 * Replace baked ribbons in one road geometry in place (world transform `matrixWorld`): a triangle whose
 * corners (world {x, z, u, s}) `isOld` accepts goes, and `ribbons()` (triangles as ribbonTriangles gives
 * them, or a generator that returns them) comes in, draped on `fields` exactly as the streamer drapes the baked ones.
 * Returns {removed, added} triangle counts; {removed: 0, added: 0} leaves it untouched.
 */
export function replaceRibbons(...args) {
  const steps = replaceRibbonSteps(...args);
  for (;;) { const { done, value } = steps.next(); if (done) return value; }
}

/** Corners read in one step. */
const STEP_CORNERS = 150;
/** Corners written in one step. */
const STEP_WRITES = 3000;
/** replaceRibbons in steps, for the streamer's frame budget. */
export function* replaceRibbonSteps(geometry, matrixWorld, fields, isOld, ribbons) {
  const pos = geometry.getAttribute('position'), uv = geometry.getAttribute('uv');
  const none = { removed: 0, added: 0 };
  if (!pos || !uv || geometry.groups.length || Object.keys(geometry.morphAttributes).length) return none;
  const index = geometry.getIndex();
  const start = geometry.drawRange.start, end = Math.min(index?.count ?? pos.count, start + geometry.drawRange.count);
  const v = new THREE.Vector3(), keep = [], sample = { color: null };
  let removed = 0;
  for (let t = start; t + 2 < end; t += 3) {
    if ((t - start) % STEP_CORNERS === 0 && t > start) yield;
    const ids = [0, 1, 2].map((k) => (index ? index.getX(t + k) : t + k));
    const corners = ids.map((i) => { v.fromBufferAttribute(pos, i).applyMatrix4(matrixWorld); return { x: v.x, z: v.z, u: uv.getX(i), s: uv.getY(i) }; });
    if (isOld(corners)) { removed++; sample.color ??= ids[0]; continue; }
    keep.push(ids);
  }
  if (!removed) return none;
  yield;
  const made = ribbons(), tris = Array.isArray(made) ? made : yield* made;
  const fresh = new THREE.BufferGeometry();
  fresh.setAttribute('position', new THREE.Float32BufferAttribute(tris.flatMap((tri) => tri.flatMap((p) => [p.x, p.y, p.z])), 3));
  fresh.setAttribute('uv', new THREE.Float32BufferAttribute(tris.flatMap((tri) => tri.flatMap((p) => [p.u, p.s])), 2));
  const draped = (yield* drapeSteps(fresh, new THREE.Matrix4(), fields)) ?? fresh;
  yield;
  const fp = draped.getAttribute('position'), fu = draped.getAttribute('uv');
  // Rebuild every attribute: kept triangles as they were, new ones in the mesh's own space.
  const inverse = matrixWorld.clone().invert(), count = keep.length * 3 + fp.count;
  const attributes = [];
  for (const [name, attr] of Object.entries(geometry.attributes)) {
    const asFloat = name === 'position';
    const Type = asFloat ? Float32Array : attr.array.constructor;
    const out = new THREE.BufferAttribute(new Type(count * attr.itemSize), attr.itemSize, asFloat ? false : attr.normalized);
    let n = 0;
    for (const ids of keep) {
      if (n && n % STEP_WRITES === 0) yield;
      for (const i of ids) { for (let k = 0; k < attr.itemSize; k++) out.setComponent(n, k, attr.getComponent(i, k)); n++; }
    }
    for (let i = 0; i < fp.count; i++, n++) {
      if (i && i % STEP_WRITES === 0) yield;
      if (name === 'position') { v.fromBufferAttribute(fp, i).applyMatrix4(inverse); out.setXYZ(n, v.x, v.y, v.z); }
      else if (name === 'uv') out.setXY(n, fu.getX(i), fu.getY(i));
      else for (let k = 0; k < attr.itemSize; k++) out.setComponent(n, k, attr.getComponent(sample.color, k));
    }
    attributes.push([name, out]);
    yield;
  }
  // (all at once, so that no half-made geometry is ever drawn)
  for (const [name, out] of attributes) geometry.setAttribute(name, out);
  geometry.setIndex(null);
  geometry.setDrawRange(0, Infinity);
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  fresh.dispose();
  if (draped !== fresh) draped.dispose();
  return { removed, added: fp.count / 3 };
}

/** Correct the Mason St ribbon in one road geometry in place (tile box `box`); as replaceRibbons. */
export function correctRoadGeometry(geometry, matrixWorld, box, fields) {
  const none = { removed: 0, added: 0 };
  // Once only: the new c19523000 ribbon starts on the old one's line, so a second pass would match it.
  if (geometry.userData.presidioMason) return none;
  const fix = masonCorrection();
  // Without the ground under the corrected line the new ribbon has no height: leave the tile as shipped.
  if (fix.line.some(([x, z]) => groundAt(fields, x, z) === null)) return none;
  const out = replaceRibbons(geometry, matrixWorld, fields, oldMasonEdge,
    () => CORRECTED_EDGES.flatMap((id) => ribbonTriangles(fix.points[id], MASON_WIDTH_M, box, fields)));
  if (out.removed) geometry.userData.presidioMason = out;
  return out;
}

/**
 * Apply the correction to one streamed tile group (`tile:<id>`, the TileStreamer's onReady
 * argument) before any other surface pass. `fields` are the collider heightfields the tile and
 * its neighbours were draped on. Tiles without the baked Mason St ribbon are not touched.
 */
export function correctPresidioTile(group, fields) {
  const box = tileBox(group?.name);
  const out = { tile: group?.name ?? null, removed: 0, added: 0 };
  // Only the tiles the corrected line or the old ribbon reach (t-10_-3 today).
  if (!box || box[0] > -4790 || box[2] < -4990 || box[1] > -1010 || box[3] < -1070) return out;
  group.updateMatrixWorld(true);
  group.traverse((o) => {
    // three's GLTFLoader names a one-primitive mesh after its glb node ("roads").
    if (!o.isMesh || (o.name !== 'roads' && o.parent?.name !== 'roads')) return;
    const r = correctRoadGeometry(o.geometry, o.matrixWorld, box, fields);
    out.removed += r.removed; out.added += r.added;
  });
  return out;
}
