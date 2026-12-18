import { BufferAttribute, Vector3 } from 'three';
import { harborDiningFootObstacles } from './harbor-dining-foot.mjs';

export const anglerRegistration = 'sf-6867ddcff061';

const parcel = '201006.0006618';
const ends = [[131.72, 261.75], [140.97, 271.26]];
const lintelY = 8.73, footY = 3.19, roofY = 25.45;

// Only the two street-face triangles span these surveyed corners and heights.
// The GLB welds their lower corners to the end walls, so move copies of the
// street vertices and keep the original end walls and office texture mapping.
export function openAnglerGroundFloor(tileId, geometry, matrix) {
  if (tileId !== 't0_0') return false;
  const range = geometry.userData.fcBuildings?.find(([id]) => id === parcel);
  const index = geometry.getIndex(), position = geometry.getAttribute('position');
  const facade = geometry.getAttribute('_facade');
  if (!range || !index || !position || !facade) return false;

  const [, first, count] = range, bottom = [], tops = [];
  let triangles = 0;
  const point = new Vector3();
  for (let start = first; start < first + count; start += 3) {
    const corners = [];
    for (let slot = start; slot < start + 3; slot++) {
      const vertex = index.getX(slot);
      if (facade.getW(vertex) >= 0.5) break;
      point.fromBufferAttribute(position, vertex).applyMatrix4(matrix);
      const end = ends.findIndex(([x,z]) => Math.hypot(point.x-x, point.z-z) < 0.04);
      const high = Math.abs(point.y-roofY) < 0.04;
      if (end === -1 || (!high && point.y > footY+0.04)) break;
      corners.push({ slot, vertex, end, high });
    }
    if (corners.length !== 3 || new Set(corners.map(c => c.vertex)).size !== 3 ||
        new Set(corners.map(c => c.end)).size !== 2 ||
        new Set(corners.map(c => c.high)).size !== 2) continue;
    triangles++;
    for (const corner of corners) {
      if (corner.high) tops[corner.end] = corner.vertex;
      else bottom.push(corner);
    }
  }
  if (triangles !== 2 || ![0, 1].every(end =>
    Number.isInteger(tops[end]) && bottom.some(c => c.end === end))) return false;

  const cuts = new Map();
  for (const {vertex, end} of bottom) {
    if (cuts.has(vertex)) continue;
    const top = tops[end];
    const loY = point.fromBufferAttribute(position, vertex).applyMatrix4(matrix).y;
    const hiY = point.fromBufferAttribute(position, top).applyMatrix4(matrix).y;
    cuts.set(vertex, {vertex, top, fraction:(lintelY-loY)/(hiY-loY), index:position.count+cuts.size});
  }
  for (const [name, attr] of Object.entries(geometry.attributes)) {
    // Quantized GLB positions have a padded fourth component. Expand just this
    // attribute to floats so the lintel and its interpolated UV meet at 8.73 m.
    const Type = name === 'position' ? Float32Array : attr.array.constructor;
    const array = new Type((position.count + cuts.size) * attr.itemSize);
    if (attr.isInterleavedBufferAttribute) {
      const {array:source, stride} = attr.data;
      for (let i = 0; i < attr.count; i++) {
        const start = i*stride + attr.offset;
        for (let c = 0; c < attr.itemSize; c++) array[i*attr.itemSize+c] = source[start+c];
      }
    } else array.set(attr.array);
    const extended = new BufferAttribute(array, attr.itemSize, attr.normalized);
    const integer = !attr.normalized && !(array instanceof Float32Array || array instanceof Float64Array);
    for (const cut of cuts.values()) {
      for (let component = 0; component < attr.itemSize; component++) {
        const a = attr.getComponent(cut.vertex, component), b = attr.getComponent(cut.top, component);
        const value = a + (b-a) * cut.fraction;
        extended.setComponent(cut.index, component, integer ? Math.round(value) : value);
      }
    }
    geometry.setAttribute(name, extended);
  }
  for (const {slot, vertex} of bottom) index.setX(slot, cuts.get(vertex).index);
  index.needsUpdate = true;
  return true;
}

export function createAnglerTile(createFront) {
  const prepared = new WeakSet();
  let active, night = 0;
  return {
    prepare(id, geometry, matrix, group) {
      if (openAnglerGroundFloor(id, geometry, matrix)) prepared.add(group);
    },
    mount(group) {
      if (!prepared.delete(group)) return;
      active = createFront();
      group.add(active);
      active.userData.setNight(night);
    },
    footObstacles(point) {
      return active?.parent?.visible ? harborDiningFootObstacles(point) : [];
    },
    setNight(value) {
      night = value;
      active?.userData.setNight(value);
    },
    unload(group) {
      if (!active || active.parent !== group) return;
      active.removeFromParent();
      active.userData.dispose();
      active = undefined;
    },
  };
}
