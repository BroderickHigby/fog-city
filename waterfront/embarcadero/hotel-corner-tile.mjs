import { Vector3 } from 'three';

const PARCEL = '201006.0001079';
const RING = [
  [66.88, 207.19], [69.75, 207.43], [72.48, 205.85], [73.38, 202.34],
  [72.47, 200.11], [70.55, 198.71], [66.55, 198.44],
];

// The two cap triangles straddling the rear chord share this original vertex inside
// the hotel's flat roof. Their union is a quad. Retaining its landward half yields
// the exact corner opening using existing roof vertices and their original UVs.
const CAP_SUPPORT = [28.41, 188.87];
const surveyPoints = [...RING, CAP_SUPPORT];
const flatCap = 23.22;
const nearPoint = (x, z, [px, pz]) => Math.hypot(px - x, pz - z) < .04;

// The surveyed ring is six exterior chords between the two straight street elevations.
// Match their complete low/high triangle pairs before making any cut to the tile.
export function cutHotelCorner(tileId, geometry, matrix) {
  if (tileId !== 't0_0') return false;
  const range = geometry.userData.fcBuildings?.find(([id]) => id === PARCEL);
  const indices = geometry.getIndex(), points = geometry.getAttribute('position');
  const facade = geometry.getAttribute('_facade');
  if (!range || !indices || !points || !facade) return false;
  const [, first, count] = range;
  const matches = Array.from({length: RING.length - 1}, () => []);
  const p = new Vector3();
  const capInside = [], capAcross = [], capIds = new Map();
  for (let at = first; at + 2 < first + count; at += 3) {
    const firstId = indices.getX(at);
    if (facade.getW(firstId) >= .5) {
      const corners = [];
      for (let i = at; i < at + 3; i++) {
        const id = indices.getX(i);
        p.fromBufferAttribute(points, id).applyMatrix4(matrix);
        corners.push(Math.abs(p.y - flatCap) < .05 ?
          surveyPoints.findIndex(pt => nearPoint(p.x, p.z, pt)) : -1);
      }
      if (corners.includes(-1)) continue;
      if (!corners.includes(RING.length)) capInside.push(at);
      else if (corners.includes(2) && (corners.includes(0) || corners.includes(6))) {
        capAcross.push(at);
        corners.forEach((corner, i) => capIds.set(corner, indices.getX(at + i)));
      }
      continue;
    }
    let start = Infinity, end = -1, low = Infinity, high = -Infinity;
    for (let i = at; i < at + 3; i++) {
      const index = indices.getX(i);
      if (facade.getW(index) >= .5) { start = -1; break; }
      p.fromBufferAttribute(points, index).applyMatrix4(matrix);
      const point = RING.findIndex(pt => nearPoint(p.x, p.z, pt));
      if (point < 0) { start = -1; break; }
      start = Math.min(start, point); end = Math.max(end, point);
      low = Math.min(low, p.y); high = Math.max(high, p.y);
    }
    if (start >= 0 && end === start + 1 && low <= 3.35 && Math.abs(high - 23.22) < .05)
      matches[start].push(at);
  }
  if (matches.some(pair => pair.length !== 2) || capInside.length !== 4 || capAcross.length !== 2 ||
      ![0, 2, 6, RING.length].every(key => capIds.has(key))) return false;
  for (const at of [...matches.flat(), ...capInside, capAcross[1]]) {
    const tip = indices.getX(at);
    indices.setX(at + 1, tip);
    indices.setX(at + 2, tip);
  }
  // [16, 1, 10] in the source footprint preserves the cap's upward winding.
  for (const [i, corner] of [6, RING.length, 0].entries()) indices.setX(capAcross[0]+i, capIds.get(corner));
  indices.needsUpdate = true;
  return true;
}

export function createHotelCornerTile(createFront) {
  const prepared = new WeakSet();
  let active, night = 0;
  return {
    prepare(tileId, geometry, matrix, group) {
      if (cutHotelCorner(tileId, geometry, matrix)) prepared.add(group);
    },
    mount(group) {
      if (!prepared.delete(group)) return;
      active = createFront();
      group.add(active);
      active.userData.setNight(night);
    },
    setNight(value) {
      night = value;
      active?.userData.setNight(value);
    },
    unload(group) {
      if (active?.parent !== group) return;
      active.removeFromParent();
      active.userData.dispose();
      active = undefined;
    },
  };
}
