// Surveyed footprint 201006.0001038 includes the two-story postal front, the lower
// sorting hall and its narrow 1918 south addition. Their original baked cap is one plane.
import { BufferAttribute, Vector3 } from 'three';
import { AGRICULTURE } from './agriculture-site.mjs';

const pitchDepth = 8, hipRun = 7.94, eave = 11.43;
const rise = AGRICULTURE.topY - eave;
const alongX = (AGRICULTURE.b[0] - AGRICULTURE.a[0]) / AGRICULTURE.length;
const alongZ = (AGRICULTURE.b[1] - AGRICULTURE.a[1]) / AGRICULTURE.length;

function station(p) { return (p.x - AGRICULTURE.a[0]) * alongX + (p.z - AGRICULTURE.a[1]) * alongZ; }
function depth(p) { return (p.x - AGRICULTURE.a[0]) * alongZ - (p.z - AGRICULTURE.a[1]) * alongX; }
const hipPlanes = [
  p => eave + rise * depth(p) / pitchDepth,
  p => eave + rise * (2 * pitchDepth - depth(p)) / pitchDepth,
  p => eave + rise * station(p) / hipRun,
  p => eave + rise * (AGRICULTURE.length - station(p)) / hipRun,
];
const hallTop = 10.6, annexNorth = 40.664, annexMid = (annexNorth + AGRICULTURE.length) / 2;
const hallPlanes = [() => hallTop];
// The southern strip projects past the one-story sorting hall to 48.81 m. Its relative
// scale follows the documented secondary hipped volume; eave heights are estimates.
const annexBase = p => hallTop + .65 * (station(p) - annexNorth) / (AGRICULTURE.length - annexNorth);
const annexPlanes = [
  p => annexBase(p) + .35 * (station(p) - annexNorth),
  p => annexBase(p) + .35 * (AGRICULTURE.length - station(p)),
  p => annexBase(p) + .35 * (depth(p) - 16),
  p => annexBase(p) + .35 * (48.81 - depth(p)),
];

// Keep the positive side of a plane, carrying original barycentric weights for every material channel.
function clip(poly, distance) {
  const kept = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length], da = distance(a.p), db = distance(b.p);
    if (da >= 0) kept.push(a);
    if ((da > 0 && db < 0) || (da < 0 && db > 0)) {
      const t = da / (da - db);
      kept.push({p: a.p.clone().lerp(b.p, t), w: a.w.map((v, j) => v + (b.w[j] - v) * t)});
    }
  }
  return kept;
}

export function fitAgricultureRoof(geo, matrix, range) {
  const index = geo.getIndex(), pos = geo.getAttribute('position'), facade = geo.getAttribute('_facade');
  const [, first, count] = range, inverse = matrix.clone().invert();
  const newVertices = [], addedIndices = [];
  function append(poly, ids) {
    if (poly.length < 3) return;
    const start = pos.count + newVertices.length;
    for (const v of poly) newVertices.push({local: v.p.clone().applyMatrix4(inverse), w: v.w, ids});
    for (let i = 1; i + 1 < poly.length; i++) addedIndices.push(start, start + i, start + i + 1);
  }
  for (let at = first; at < first + count; at += 3) {
    const ids = [index.getX(at), index.getX(at + 1), index.getX(at + 2)];
    if (ids[0] === ids[1] || ids[1] === ids[2]) continue;
    const tri = ids.map((id, j) => ({
      p: new Vector3().fromBufferAttribute(pos, id).applyMatrix4(matrix),
      w: [+(j === 0), +(j === 1), +(j === 2)],
    }));
    if (Math.max(...tri.map(v => v.p.y)) < hallTop) continue;
    const isRoof = facade.getW(ids[0]) >= .5;
    function fit(poly, planes) {
      if (!poly.length) return;
      if (isRoof) {
        // A triangle stretched across two hips stays below both of the authored pitches.
        poly = poly.map(v => ({
          ...v, p: new Vector3(v.p.x, Math.min(v.p.y, ...planes.map(height => height(v.p))), v.p.z),
        }));
      } else {
        // Clipping (instead of scaling the wall) preserves native masonry UVs and windows.
        for (const height of planes) poly = clip(poly, p => height(p) - p.y);
      }
      append(poly, ids);
    }
    const front = clip(tri, p => 16 - depth(p));
    fit(clip(front, p => 8 - depth(p)), hipPlanes);
    fit(clip(front, p => depth(p) - 8), hipPlanes);
    const back = clip(tri, p => depth(p) - 16);
    fit(clip(back, p => annexNorth - station(p)), hallPlanes);
    const annex = clip(back, p => station(p) - annexNorth);
    // Break up native triangles at the south wing's ridge and its two hipped ends.
    for (const half of [clip(annex, p => annexMid - station(p)), clip(annex, p => station(p) - annexMid)]) {
      fit(clip(half, p => 22 - depth(p)), annexPlanes);
      fit(clip(clip(half, p => depth(p) - 22), p => 42.81 - depth(p)), annexPlanes);
      fit(clip(half, p => depth(p) - 42.81), annexPlanes);
    }
    index.setX(at + 1, ids[0]);
    index.setX(at + 2, ids[0]);
  }
  if (!newVertices.length) return;
  // Preserve existing vertices. Insert new triangles inside this parcel’s range and
  // advance the start of each subsequent parcel without changing what it contains.
  for (const [name, old] of Object.entries(geo.attributes)) {
    const Type = name === 'position' ? Float32Array : old.array.constructor;
    const output = new BufferAttribute(new Type((pos.count + newVertices.length) * old.itemSize), old.itemSize, old.normalized);
    for (let i = 0; i < pos.count; i++) {
      for (let c = 0; c < old.itemSize; c++) output.setComponent(i, c, old.getComponent(i, c));
    }
    for (const [j, v] of newVertices.entries()) {
      const into = pos.count + j;
      if (name === 'position') output.setXYZ(into, v.local.x, v.local.y, v.local.z);
      else for (let c = 0; c < old.itemSize; c++) {
        const val = v.w.reduce((sum, w, k) => sum + w * old.getComponent(v.ids[k], c), 0);
        output.setComponent(into, c, val);
      }
    }
    geo.setAttribute(name, output);
  }
  const next = [...index.array.slice(0, first + count), ...addedIndices, ...index.array.slice(first + count)];
  geo.setIndex(next);
  geo.userData.fcBuildings = geo.userData.fcBuildings.map(([id, start, size]) => [
    id, start >= first + count ? start + addedIndices.length : start, id === AGRICULTURE.id ? size + addedIndices.length : size,
  ]);
}
