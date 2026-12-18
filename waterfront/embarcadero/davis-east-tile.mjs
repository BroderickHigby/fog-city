import { Vector3 } from 'three';

// DataSF footprint 201006.0004948, parcel 0168005, east-facing edge 42.
const south = [-340.67, -336.83], north = [-341.9, -344.27];
export const DAVIS_EAST = Object.freeze({
  tile: 't-1_-1', id: '201006.0004948', north, south, grade: 3.255,
  // North to south. The registered 2025 view shows dark glazed bays on each side of the broad square pier.
  groundLights: [[.12,3.06],[4.09,7.40]], glassDepth: .55, frameDepth: .485, groundHead: 3.48,
});

// Face 48 is the separate equipment bay at the north end of the same parcel.
// Stations run from its north corner towards the small glazed return on the south.
export const DAVIS_SERVICE = Object.freeze({
  edge: 48, north: [-348.88, -374.23], south: [-347.42, -365], grade: 3.22,
  equipment: [.16, 6.29], equipmentDepth: .185, equipmentHead: 2.98,
  doorEnd: 2.58, bladeNose: .153, dividerNose: .141,
  glazing: [6.84, 9.20], glassDepth: .145, glassHead: 3.22,
});

function wallTriangles(geometry, matrix, range, {north, south}) {
  const index = geometry.getIndex(), pos = geometry.getAttribute('position'), surface = geometry.getAttribute('_facade');
  const p = new Vector3(), matches = [], corners = new Map();
  const [, first, count] = range;
  for (let i = first; i + 2 < first + count; i += 3) {
    const keys = [];
    for (let j = i; j < i + 3; j++) {
      const vertex = index.getX(j);
      if (surface.getW(vertex) >= .5) break;
      p.fromBufferAttribute(pos, vertex).applyMatrix4(matrix);
      const end = Math.hypot(p.x - north[0], p.z - north[1]) < .032 ? 'north'
        : Math.hypot(p.x - south[0], p.z - south[1]) < .032 ? 'south' : null;
      const level = p.y >= 2.27 && p.y < 3.34 ? 'Foot' : Math.abs(p.y - 23.24) < .035 ? 'Cap' : null;
      if (!end || !level) break;
      const key = end + level;
      keys.push(key);
    }
    if (keys.length !== 3 || new Set(keys).size !== 3) continue;
    matches.push(i);
    keys.forEach((key,j) => corners.set(key, new Vector3().fromBufferAttribute(pos, index.getX(i+j)).applyMatrix4(matrix)));
  }
  if (matches.length !== 2 || corners.size !== 4) return null;
  return {matches, edge: Object.fromEntries(corners)};
}

function removeSurveyedWalls(tile, geometry, matrix) {
  if (tile !== DAVIS_EAST.tile) return null;
  const range = geometry.userData.fcBuildings?.find(([id]) => id === DAVIS_EAST.id);
  const index = geometry.getIndex();
  if (!range || !index || !geometry.hasAttribute('position') || !geometry.hasAttribute('_facade')) return null;
  const residential = wallTriangles(geometry, matrix, range, DAVIS_EAST);
  if (!residential) return null;
  const service = wallTriangles(geometry, matrix, range, DAVIS_SERVICE);
  for (const wall of [residential, service]) {
    if (!wall) continue;
    for (const first of wall.matches) {
      index.setX(first + 1, index.getX(first));
      index.setX(first + 2, index.getX(first));
    }
  }
  index.needsUpdate = true;
  return {...residential.edge, service: service?.edge};
}

export function createDavisEastTile(createFront) {
  const prepared = new WeakMap(), mounted = new Map();
  let night = 0;
  return {
    prepare(tile, geometry, matrix, group) {
      const edge = removeSurveyedWalls(tile, geometry, matrix);
      if (edge) prepared.set(group,edge);
    },
    mount(group) {
      const edge = prepared.get(group);
      if (!edge || mounted.has(group)) return;
      prepared.delete(group);
      const front = createFront(edge);
      mounted.set(group,front); group.add(front); front.userData.setNight(night);
    },
    setNight(value) {
      night=value;
      for (const front of mounted.values()) front.userData.setNight(value);
    },
    unload(group) {
      prepared.delete(group);
      const front = mounted.get(group);
      if (!front) return;
      mounted.delete(group); front.removeFromParent(); front.userData.dispose();
    },
  };
}
