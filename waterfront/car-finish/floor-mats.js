// The carpet and the two floor mats of the supercar. Its floor is one flat gray sheet, close to the road's own gray, so
// with a door open it looked like a hole with the road under it. One small mesh with vertex colors: one draw, no picture.
import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** Metres in the car's own frame (-z is ahead). The sheet lies at .082, and a little higher at the front corners. */
export const FLOOR = Object.freeze({ sheet: .082, carpet: [.64, -.98, .74], mat: [.165, .605, -.88, -.2], trim: .028 });
const CARPET = 0x16161a, PILE = 0x0b0b0d, TRIM = 0xb06a34; // (the trim is the tan of the seats)

function slab(x0, x1, z0, z1, bottom, top, color) {
  const g = new T.BoxGeometry(x1 - x0, top - bottom, z1 - z0).translate((x0 + x1) / 2, (bottom + top) / 2, (z0 + z1) / 2);
  g.deleteAttribute('uv');
  const c = new T.Color(color), n = g.attributes.position.count;
  g.setAttribute('color', new T.BufferAttribute(Float32Array.from({ length: n * 3 }, (_, i) => [c.r, c.g, c.b][i % 3]), 3));
  return g;
}
export function floorMats() {
  const { sheet, carpet: [cx, cz0, cz1], mat: [x0, x1, z0, z1], trim } = FLOOR, parts = [slab(-cx, cx, cz0, cz1, sheet, sheet + .008, CARPET)];
  for (const s of [-1, 1]) {
    const [a, b] = s < 0 ? [-x1, -x0] : [x0, x1];
    parts.push(slab(a, b, z0, z1, sheet, sheet + .017, TRIM), slab(a + trim, b - trim, z0 + trim, z1 - trim, sheet, sheet + .023, PILE));
  }
  const geometry = mergeGeometries(parts);
  for (const g of parts) g.dispose();
  const mesh = new T.Mesh(geometry, new T.MeshStandardMaterial({ name: 'floor_mats', vertexColors: true, roughness: 1, metalness: 0 }));
  mesh.name = 'floor mats';
  mesh.receiveShadow = true;
  return mesh;
}
