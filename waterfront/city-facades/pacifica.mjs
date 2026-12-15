// DataSF 1804001, Pacifica Apartments on La Playa. One 1958 three-storey
// footprint with 14 projecting bays. The finishes are an interpretation.
import { Color, Vector3 } from 'three';
import { facadeGrid } from '../../src/render/tile-geometry.ts';

const tile = 't-21_7', building = '201006.0002818';
// The existing home shader uses < .44 for dark trim, < .55 for stucco
// and < .72 for square-headed windows. Retain its night and room lighting.
const stuccoSeed = .37;
const plaster = new Color(0xd7cdbb);
const bayPaint = [0x8fa6ab, 0xb8c2b5, 0x9eb5b3, 0xc6b199].map(rgb => new Color(rgb));
// Paint groups and window reveals run north to south along the surveyed wall.
const bays = [
  [0, .15], [0, .15], [1, .13], [1, .13], [2, .16], [2, .16], [3, .12],
  [3, .12], [1, .15], [2, .13], [2, .13], [0, .16], [0, .16], [1, .14],
];

// The compressed mesh shares vertical edges. The fallback has separate
// copies with the same wall U. Keep both copies together at every corner.
function wallCorners(geometry, matrix, first, count) {
  const index = geometry.getIndex();
  const { position, uv, _facade: facade } = geometry.attributes;
  if (!position || !uv || !facade || !index || !geometry.hasAttribute('color')) return null;
  if (first < 0 || first + count > index.count) return null;
  const byU = new Map();
  for (let i = first; i < first + count; i++) {
    const vertex = index.getX(i);
    if (facade.getW(vertex) >= .5) continue; // roof
    const u = uv.getX(vertex);
    if (!byU.has(u)) {
      const {x, z} = new Vector3().fromBufferAttribute(position, vertex).applyMatrix4(matrix);
      byU.set(u, {u, x, z, vertices: new Set(), paint: plaster});
    }
    byU.get(u).vertices.add(vertex);
  }
  const corners = [...byU.values()].sort((a,b) => a.u - b.u);
  // Check the actual facade before editing any UV. Each bay has a front,
  // a return on either side of the recess and the back of the recess.
  const start = corners[0];
  if (corners.length !== 4 * bays.length + 3 || Math.hypot(start.x + 10202.09, start.z - 3715.98) > .06) return null;
  for (let i = 0; i < bays.length * 4; i += 4) {
    const [a,b,c,d] = corners.slice(i, i + 4);
    if (b.z - a.z < 3.3 || b.z - a.z > 3.7 || c.x - b.x < .9 || d.z <= c.z) return null;
  }
  return corners;
}

export function createPacificaFacade() {
  const prepared = new WeakMap();
  return {
    prepare(id, geometry, matrix, group) {
      if (id !== tile) return;
      const range = geometry.userData.fcBuildings?.find(([key]) => key === building);
      if (!range) return;
      const corners = wallCorners(geometry, matrix, range[1], range[2]);
      if (!corners) return;
      const { uv, _facade: facade } = geometry.attributes;
      const vertex = corners[0].vertices.values().next().value;
      const { colW } = facadeGrid(facade.getX(vertex) * 8, facade.getY(vertex));
      // Center one wide picture window per projection. Short returns and
      // narrow reveals stay inside the opaque part of the same window grid.
      let column = 0;
      bays.forEach(([paint, inset], i) => {
        const [a,b,c,d] = corners.slice(i * 4, i * 4 + 4);
        a.paint = b.paint = bayPaint[paint];
        a.u = column + inset;
        column++;
        b.u = column - inset;
        if (d.z - c.z < 2.6) {
          c.u = column - .04;
          d.u = column + .04;
        } else {
          c.u = column;
          column += Math.round((d.z - c.z) / colW);
          d.u = column;
        }
      });
      // Fit the three remaining walls to whole window columns as well.
      for (let i = bays.length * 4; i < corners.length; i++) {
        const a = corners[i-1], b = corners[i];
        column += Math.round(Math.hypot(b.x-a.x, b.z-a.z) / colW);
        b.u = column;
      }
      for (const c of corners) for (const v of c.vertices) uv.setX(v, c.u * colW);
      uv.needsUpdate = true;
      prepared.set(group, { geometry, corners });
    },
    // The streamer generates these attributes after preparing the UV grid.
    // Use its existing residential stucco, square openings and divided sash.
    // Paint belongs in interpolated color so shared returns have no diagonal
    // seam from switching the shader's flat frontage value between triangles.
    mount(group) {
      const record = prepared.get(group);
      if (!record) return;
      prepared.delete(group);
      const { color, _building: identity, _frontage: frontage } = record.geometry.attributes;
      for (const c of record.corners) for (const v of c.vertices) {
        identity.setX(v, stuccoSeed);
        frontage.setXYZW(v, 0, 0, 0, 0);
        color.setXYZ(v, c.paint.r, c.paint.g, c.paint.b);
      }
      for (const attribute of [color, identity, frontage]) attribute.needsUpdate = true;
    },
  };
}
