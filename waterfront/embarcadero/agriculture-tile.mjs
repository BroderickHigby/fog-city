import { Vector3 } from 'three';
import { fitAgricultureRoof } from './agriculture-roof.mjs';
import { AGRICULTURE } from './agriculture-site.mjs';

// Both authored GLB and collider fallback carry the parcel's indexed triangle range.
// The roof spans many edges; a wall consists of two triangles between its surveyed endpoints.
export function cutAgricultureWall(tileId, geometry, matrix) {
  if (tileId !== AGRICULTURE.tile) return false;
  const range = geometry.userData.fcBuildings?.find(([id]) => id === AGRICULTURE.id);
  const index = geometry.getIndex(), position = geometry.getAttribute('position');
  const surfaces = geometry.getAttribute('_facade');
  if (!range || !index || !position || !surfaces) return false;
  const [, first, count] = range, matching = [], point = new Vector3();
  for (let at = first; at + 2 < first + count; at += 3) {
    let endpoints = 0, low = Infinity, high = -Infinity;
    for (let offset = 0; offset < 3; offset++) {
      const id = index.getX(at + offset);
      if (surfaces.getW(id) >= .5) { endpoints = 0; break; }
      point.fromBufferAttribute(position, id).applyMatrix4(matrix);
      if (Math.hypot(point.x - AGRICULTURE.a[0], point.z - AGRICULTURE.a[1]) < .04) endpoints |= 1;
      else if (Math.hypot(point.x - AGRICULTURE.b[0], point.z - AGRICULTURE.b[1]) < .04) endpoints |= 2;
      else { endpoints = 0; break; }
      low = Math.min(low, point.y);
      high = Math.max(high, point.y);
    }
    if (endpoints === 3 && low <= AGRICULTURE.baseY + .05 && Math.abs(high - AGRICULTURE.topY) < .05) matching.push(at);
  }
  // Preserve the whole native shell if the source geometry changes under this registration.
  if (matching.length !== 2) return false;
  for (const at of matching) {
    const vertex = index.getX(at);
    index.setX(at + 1, vertex);
    index.setX(at + 2, vertex);
  }
  fitAgricultureRoof(geometry, matrix, range);
  index.needsUpdate = true;
  return true;
}

export function createAgricultureTile(createFront) {
  const cutTiles = new WeakSet();
  let active = null, night = 0;
  return {
    prepare(tileId, geometry, matrix, group, detailSources) {
      if (!cutAgricultureWall(tileId, geometry, matrix)) return;
      cutTiles.add(group);
      // Building relief uses this local record's polygon only as support for generic
      // flat-roof HVAC. Our hipped roof has none. Keep the survey for driving and walking.
      const parcel = detailSources.get(AGRICULTURE.id);
      if (parcel) detailSources.set(AGRICULTURE.id, { ...parcel, footprint: [] });
    },
    mount(group) {
      if (!cutTiles.delete(group)) return;
      active = createFront();
      group.add(active);
      active.userData.setNight?.(night);
    },
    setNight(value) {
      night = value;
      active?.userData.setNight?.(value);
    },
    unload(group) {
      if (!active || active.parent !== group) return;
      active.removeFromParent();
      active.userData.dispose();
      active = null;
    },
  };
}
