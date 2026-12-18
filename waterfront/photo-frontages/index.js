import assets from './assets.json' with { type: 'json' };
import { Color } from 'three';
import { prismTriangles } from './prisms.mjs';

export function getPhotoFrontage(id) {
  return assets[id];
}

export function addPhotoFrontage(shell, detail, lot, asset) {
  // The parcel shell and existing collider own the building volume. These surfaces
  // share the normal block batches, distance culling, weather and glass lighting.
  function world([x,y,z]) {
    const along = lot.width / 2 - x * lot.width / asset.width;
    return [lot.x+lot.ux*along+lot.nx*z, lot.base+y*lot.height/asset.height,
            lot.z+lot.uz*along+lot.nz*z];
  }
  const palette = Object.fromEntries(Object.entries(asset.materials).map(([key, m]) =>
    [key, {surface:m.surface, color: new Color(m.color).toArray()}]));
  for (const part of asset.prisms) {
    const {surface,color} = palette[part.material];
    const batch = (part.detail ? detail : shell)[surface];
    const start = batch.triangles;
    for (const [a,b,c] of prismTriangles(part)) batch.tri(world(a),world(b),world(c),color);
    const [x,y] = part.xy[0];
    batch.recordRoom?.(start,world(asset.rooms[part.room] ?? [x,y,part.z[1]]));
  }
}
